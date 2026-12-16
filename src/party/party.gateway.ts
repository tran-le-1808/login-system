import { Logger, OnModuleDestroy, Type } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Server, Socket } from 'socket.io';
import { User, UserDocument } from 'src/users/entities/user.entity';
import { getIceServers } from '../realtime/ice-servers';
import { PartyRoomService } from './party-room.service';
import type {
  AckResponse,
  BaseState,
  PartyEngine,
  PartyRoom,
  PartyStateMsg,
  PublicRoom,
  RoomChatMessage,
} from './party.types';

const LOBBY_GRACE_MS = 15_000;
const GAME_GRACE_MS = 45_000;
const MAX_CHAT_LENGTH = 160;
const CHAT_WINDOW_MS = 5000;
const CHAT_MAX_IN_WINDOW = 8;
const ACT_WINDOW_MS = 1000;
const ACT_MAX_IN_WINDOW = 25;
const QUICK_SWEEP_MS = 1500;

interface SocketUser {
  userId: string;
  name: string;
  avatar?: string;
}
interface JoinResult {
  room: PublicRoom;
  snapshot: PartyStateMsg | null;
  chat: RoomChatMessage[];
}
interface QueueEntry {
  user: SocketUser;
  socketId: string;
  since: number;
}

export interface PartyGatewayConfig<S extends BaseState, St extends object> {
  /** tiền tố sự kiện socket, vd. "nb" -> nb:join, nb:state… */
  prefix: string;
  /** tên hiện trong log máy chủ */
  label: string;
  engine: PartyEngine<S, St>;
  /** Ghép nhanh: bàn tối đa / đủ bao nhiêu người thì mở ngay / chờ bao lâu thì mở với ít người hơn */
  quick: { size: number; startAt: number; fillMs: number };
  /** số hành động tối đa mỗi giây của một người (game thời gian thực cần cao hơn) */
  actPerSec?: number;
}

export type PartyGatewayInstance<
  S extends BaseState,
  St extends object,
> = OnGatewayDisconnect &
  OnModuleDestroy & {
    server: Server;
    rooms: PartyRoomService<S, St>;
  };

const AUTH = { ok: false, error: 'Bạn cần đăng nhập' } as const;

/**
 * Tạo gateway cho một game nhóm từ engine luật chơi.
 * Giao thức phòng (P:join / room / chat / ready / settings / start / next / reset / kick / leave / voice…)
 * giống Vẽ Đoán & Caro để client dùng chung RoomContext + VoiceContext.
 * Riêng của game: P:act {type, payload} -> engine.act; server gửi P:state (trạng thái riêng từng người)
 * và P:fx (hiệu ứng tức thời, vd. đang gõ).
 */
export function createPartyGateway<S extends BaseState, St extends object>(
  cfg: PartyGatewayConfig<S, St>,
): Type<PartyGatewayInstance<S, St>> {
  const P = cfg.prefix;
  const roomKey = (code: string) => `${P}:${code}`;

  @WebSocketGateway({
    cors: { origin: [process.env.WEB_URL ?? ''], credentials: true },
  })
  class PartyGateway implements OnGatewayDisconnect, OnModuleDestroy {
    @WebSocketServer()
    server!: Server;

    readonly rooms = new PartyRoomService<S, St>(cfg.engine);
    private readonly logger = new Logger(cfg.label);
    private disconnectTimers = new Map<string, NodeJS.Timeout>();
    private phaseTimers = new Map<string, NodeJS.Timeout>();
    private chatTimes = new Map<string, number[]>();
    private actTimes = new Map<string, number[]>();
    private queue: QueueEntry[] = [];
    private sweeper: NodeJS.Timeout;

    constructor(
      readonly jwtService: JwtService,
      @InjectModel(User.name) readonly userModel: Model<UserDocument>,
    ) {
      this.sweeper = setInterval(() => this.sweepQueue(), QUICK_SWEEP_MS);
    }

    onModuleDestroy() {
      clearInterval(this.sweeper);
      for (const t of this.phaseTimers.values()) clearTimeout(t);
      for (const t of this.disconnectTimers.values()) clearTimeout(t);
    }

    // ===================================================== AUTH & TIỆN ÍCH
    async getUser(client: Socket): Promise<SocketUser | null> {
      const cached = (client.data as { monoUser?: SocketUser }).monoUser;
      if (cached) return cached;
      const auth = client.handshake.auth as { token?: unknown };
      if (typeof auth.token !== 'string' || !auth.token) return null;
      try {
        const decoded = await this.jwtService.verifyAsync<{
          sub?: string;
          _id?: string;
          userId?: string;
        }>(auth.token.replace(/^Bearer\s+/i, ''));
        const userId = decoded.sub ?? decoded._id ?? decoded.userId;
        if (!userId) return null;
        const user = await this.userModel
          .findById(userId)
          .select('_id name avatar')
          .lean();
        if (!user) return null;
        const u: SocketUser = {
          userId: String(user._id),
          name: user.name,
          avatar: user.avatar,
        };
        (client.data as { monoUser?: SocketUser }).monoUser = u;
        return u;
      } catch {
        return null;
      }
    }

    private async ctx(client: Socket) {
      const user = await this.getUser(client);
      const room = user ? this.rooms.getRoomOfUser(user.userId) : undefined;
      return { user, room };
    }

    private stateFor(room: PartyRoom<S, St>, userId: string): PartyStateMsg {
      return {
        games: room.games,
        serverNow: this.rooms.now(),
        view: this.rooms.viewFor(room, userId),
      };
    }
    private broadcastRoom(room: PartyRoom<S, St>) {
      this.server
        .to(roomKey(room.code))
        .emit(`${P}:room`, this.rooms.toPublic(room));
    }
    private broadcastState(room: PartyRoom<S, St>) {
      if (!room.match) return;
      for (const p of room.players) {
        if (!p.socketId) continue;
        this.server
          .to(p.socketId)
          .emit(`${P}:state`, this.stateFor(room, p.userId));
      }
    }
    private system(room: PartyRoom<S, St>, text: string) {
      const m = this.rooms.addChat(room, {
        userId: 'system',
        name: '',
        seat: -1,
        text,
        kind: 'system',
      });
      this.server.to(roomKey(room.code)).emit(`${P}:chat`, m);
    }
    private notice(room: PartyRoom<S, St>, text: string) {
      this.server.to(roomKey(room.code)).emit(`${P}:notice`, { text });
    }
    private joinResult(room: PartyRoom<S, St>, userId: string): JoinResult {
      return {
        room: this.rooms.toPublic(room),
        snapshot: room.match ? this.stateFor(room, userId) : null,
        chat: room.chat,
      };
    }

    // ===================================================== ĐỒNG HỒ
    private clearTimer(code: string) {
      const t = this.phaseTimers.get(code);
      if (t) clearTimeout(t);
      this.phaseTimers.delete(code);
    }

    private schedule(room: PartyRoom<S, St>) {
      this.clearTimer(room.code);
      const at = this.rooms.deadline(room);
      if (at === null) return;
      const code = room.code;
      this.phaseTimers.set(
        code,
        setTimeout(
          () => {
            this.phaseTimers.delete(code);
            const cur = this.rooms.get(code);
            if (!cur) return;
            this.rooms.tick(cur);
            this.afterChange(cur);
          },
          Math.max(0, at - this.rooms.now()) + 30,
        ),
      );
    }

    /** Sau mỗi thay đổi: đẩy tin hệ thống, gửi trạng thái, hẹn giờ, báo hết ván */
    private afterChange(room: PartyRoom<S, St>) {
      for (const line of this.rooms.drainLog(room)) this.system(room, line);
      this.broadcastState(room);
      this.schedule(room);
      // ván vừa kết thúc -> báo trạng thái phòng (client hiện nút chơi lại / về phòng chờ)
      if (this.lastStatus.get(room.code) !== room.status) {
        this.lastStatus.set(room.code, room.status);
        this.broadcastRoom(room);
      }
    }
    private lastStatus = new Map<string, string>();

    // ===================================================== KẾT NỐI
    handleDisconnect(client: Socket) {
      const user = (client.data as { monoUser?: SocketUser }).monoUser;
      if (!user) return;
      this.leaveQueue(user.userId);
      const room = this.rooms.getRoomOfUser(user.userId);
      if (!room) return;
      const player = this.rooms.findPlayer(room, user.userId);
      if (!player || player.socketId !== client.id) return;
      player.connected = false;
      player.socketId = null;
      this.leaveVoice(room, user.userId);
      this.notice(room, `📴 ${user.name} mất kết nối`);
      this.broadcastRoom(room);
      if (room.status === 'playing') {
        this.rooms.tick(room);
        this.afterChange(room);
      }
      const grace = room.status === 'playing' ? GAME_GRACE_MS : LOBBY_GRACE_MS;
      this.clearDisconnectTimer(user.userId);
      this.disconnectTimers.set(
        user.userId,
        setTimeout(() => {
          this.disconnectTimers.delete(user.userId);
          const cur = this.rooms.get(room.code);
          const p = cur && this.rooms.findPlayer(cur, user.userId);
          if (cur && p && !p.connected)
            this.removeFromRoom(cur, user.userId, 'mất kết nối quá lâu');
        }, grace),
      );
    }

    private clearDisconnectTimer(userId: string) {
      const t = this.disconnectTimers.get(userId);
      if (t) clearTimeout(t);
      this.disconnectTimers.delete(userId);
    }

    private removeFromRoom(
      room: PartyRoom<S, St>,
      userId: string,
      reason: string,
    ) {
      const player = this.rooms.findPlayer(room, userId);
      if (!player) return;
      this.leaveVoice(room, userId);
      if (player.socketId)
        this.server.in(player.socketId).socketsLeave(roomKey(room.code));
      this.clearDisconnectTimer(userId);
      const status = room.status;
      if (this.rooms.removeUser(room, userId)) {
        this.clearTimer(room.code);
        this.lastStatus.delete(room.code);
        return;
      }
      this.notice(room, `${player.name} ${reason}`);
      this.broadcastRoom(room);
      if (status === 'playing') this.afterChange(room);
    }

    // ===================================================== SẢNH & PHÒNG
    @SubscribeMessage(`${P}:list`)
    async handleList(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse<PublicRoom[]>> {
      if (!(await this.getUser(client))) return AUTH;
      return { ok: true, data: this.rooms.listPublic() };
    }

    @SubscribeMessage(`${P}:myRoom`)
    async handleMyRoom(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse<PublicRoom | null>> {
      const { user, room } = await this.ctx(client);
      if (!user) return AUTH;
      return { ok: true, data: room ? this.rooms.toPublic(room) : null };
    }

    @SubscribeMessage(`${P}:create`)
    async handleCreate(
      @ConnectedSocket() client: Socket,
      @MessageBody() body?: Record<string, unknown>,
    ): Promise<AckResponse<JoinResult>> {
      const user = await this.getUser(client);
      if (!user) return AUTH;
      this.leaveQueue(user.userId);
      const current = this.rooms.getRoomOfUser(user.userId);
      if (current) this.removeFromRoom(current, user.userId, 'đã rời phòng');
      const room = this.rooms.create(
        { ...user, socketId: client.id },
        { ...(body && typeof body === 'object' ? body : {}), quick: false },
      );
      await client.join(roomKey(room.code));
      return { ok: true, data: this.joinResult(room, user.userId) };
    }

    @SubscribeMessage(`${P}:join`)
    async handleJoin(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { code?: string },
    ): Promise<AckResponse<JoinResult>> {
      const user = await this.getUser(client);
      if (!user) return AUTH;
      const room = this.rooms.get(this.rooms.normalizeCode(body?.code));
      if (!room) return { ok: false, error: 'Không tìm thấy phòng với mã này' };
      const existing = this.rooms.findPlayer(room, user.userId);
      if (existing) {
        this.clearDisconnectTimer(user.userId);
        const was = !existing.connected;
        existing.connected = true;
        existing.socketId = client.id;
        existing.name = user.name;
        existing.avatar = user.avatar;
        await client.join(roomKey(room.code));
        if (was) this.notice(room, `🔌 ${user.name} đã kết nối lại`);
        this.broadcastRoom(room);
        if (room.status === 'playing') {
          this.rooms.tick(room);
          this.afterChange(room);
        }
        return { ok: true, data: this.joinResult(room, user.userId) };
      }
      const max = cfg.engine.maxPlayers;
      if (room.players.length >= max)
        return { ok: false, error: `Phòng đã đủ ${max} người` };
      const other = this.rooms.getRoomOfUser(user.userId);
      if (other) this.removeFromRoom(other, user.userId, 'đã rời phòng');
      this.leaveQueue(user.userId);
      this.rooms.addPlayer(room, { ...user, socketId: client.id });
      await client.join(roomKey(room.code));
      this.system(room, `👋 ${user.name} đã vào phòng`);
      this.broadcastRoom(room);
      if (room.match) this.afterChange(room);
      return { ok: true, data: this.joinResult(room, user.userId) };
    }

    @SubscribeMessage(`${P}:leave`)
    async handleLeave(@ConnectedSocket() client: Socket): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user) return { ok: false };
      if (room) this.removeFromRoom(room, user.userId, 'đã rời phòng');
      return { ok: true };
    }

    @SubscribeMessage(`${P}:kick`)
    async handleKick(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { userId?: string },
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room || room.hostId !== user.userId)
        return { ok: false, error: 'Chỉ chủ phòng mới được mời ra' };
      const target =
        body?.userId && body.userId !== user.userId
          ? this.rooms.findPlayer(room, body.userId)
          : null;
      if (!target) return { ok: false, error: 'Người chơi không hợp lệ' };
      if (target.socketId)
        this.server.to(target.socketId).emit(`${P}:kicked`, {
          code: room.code,
        });
      this.removeFromRoom(room, target.userId, 'đã bị chủ phòng mời ra');
      return { ok: true };
    }

    @SubscribeMessage(`${P}:ready`)
    async handleReady(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { ready?: boolean },
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      const p = room && user && this.rooms.findPlayer(room, user.userId);
      if (!room || !p || room.status !== 'lobby') return { ok: false };
      p.ready = !!body?.ready;
      this.broadcastRoom(room);
      return { ok: true };
    }

    @SubscribeMessage(`${P}:seat`)
    handleSeat(): AckResponse {
      return { ok: false, error: 'Không đổi chỗ được' };
    }

    @SubscribeMessage(`${P}:settings`)
    async handleSettings(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: Record<string, unknown>,
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (
        !user ||
        !room ||
        room.hostId !== user.userId ||
        room.status !== 'lobby'
      )
        return { ok: false, error: 'Chỉ chủ phòng mới được đổi cài đặt' };
      this.rooms.updateSettings(room, body ?? {});
      this.broadcastRoom(room);
      return { ok: true };
    }

    private beginMatch(room: PartyRoom<S, St>) {
      if (!this.rooms.startGame(room)) return false;
      this.logger.log(
        `[${room.code}] Ván ${room.games} (${room.players.length} người)`,
      );
      this.broadcastRoom(room);
      this.afterChange(room);
      return true;
    }

    @SubscribeMessage(`${P}:start`)
    async handleStart(@ConnectedSocket() client: Socket): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room || room.hostId !== user.userId)
        return { ok: false, error: 'Chỉ chủ phòng mới được bắt đầu' };
      if (room.status === 'playing')
        return { ok: false, error: 'Ván đã bắt đầu' };
      const min = cfg.engine.minPlayers;
      if (room.players.length < min)
        return { ok: false, error: `Cần ít nhất ${min} người` };
      if (
        room.players.some(
          (p) => p.userId !== room.hostId && (!p.ready || !p.connected),
        )
      )
        return { ok: false, error: 'Còn người chưa sẵn sàng' };
      this.beginMatch(room);
      return { ok: true };
    }

    /** Chơi lại ván mới (ai trong phòng cũng bấm được khi ván đã xong) */
    @SubscribeMessage(`${P}:next`)
    async handleNext(@ConnectedSocket() client: Socket): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room)
        return { ok: false, error: 'Bạn không ở trong phòng' };
      if (room.status !== 'finished')
        return { ok: false, error: 'Ván chưa kết thúc' };
      const min = cfg.engine.minPlayers;
      if (room.players.length < min)
        return { ok: false, error: `Cần ít nhất ${min} người` };
      this.beginMatch(room);
      return { ok: true };
    }

    @SubscribeMessage(`${P}:reset`)
    async handleReset(@ConnectedSocket() client: Socket): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room || room.hostId !== user.userId)
        return { ok: false, error: 'Chỉ chủ phòng mới được về phòng chờ' };
      if (room.status === 'playing')
        return { ok: false, error: 'Ván đang diễn ra' };
      this.clearTimer(room.code);
      this.rooms.resetToLobby(room);
      this.broadcastRoom(room);
      return { ok: true };
    }

    @SubscribeMessage(`${P}:finish`)
    handleFinish(): AckResponse {
      return { ok: true };
    }

    // ===================================================== CHAT
    @SubscribeMessage(`${P}:chat`)
    async handleChat(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { text?: string },
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      const player = room && user && this.rooms.findPlayer(room, user.userId);
      if (!user || !room || !player) return { ok: false };
      const text =
        typeof body?.text === 'string'
          ? body.text.trim().slice(0, MAX_CHAT_LENGTH)
          : '';
      if (!text) return { ok: false };
      if (
        !this.allow(
          this.chatTimes,
          user.userId,
          CHAT_WINDOW_MS,
          CHAT_MAX_IN_WINDOW,
        )
      )
        return { ok: false, error: 'Bạn gửi quá nhanh' };
      const blocked =
        room.match && room.status === 'playing'
          ? cfg.engine.filterChat?.(room.match, user.userId, text)
          : null;
      if (blocked) return { ok: false, error: blocked };
      const m = this.rooms.addChat(room, {
        userId: user.userId,
        name: user.name,
        avatar: user.avatar,
        seat: player.seat,
        text,
        kind: 'chat',
      });
      this.server.to(roomKey(room.code)).emit(`${P}:chat`, m);
      return { ok: true };
    }

    private allow(
      store: Map<string, number[]>,
      userId: string,
      windowMs: number,
      max: number,
    ) {
      const now = Date.now();
      const recent = (store.get(userId) ?? []).filter(
        (t) => now - t < windowMs,
      );
      if (recent.length >= max) return false;
      store.set(userId, [...recent, now]);
      return true;
    }

    // ===================================================== HÀNH ĐỘNG TRONG VÁN
    @SubscribeMessage(`${P}:sync`)
    async handleSync(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse<PartyStateMsg | null>> {
      const { user, room } = await this.ctx(client);
      if (!user || !room)
        return { ok: false, error: 'Bạn không ở trong phòng' };
      return {
        ok: true,
        data: room.match ? this.stateFor(room, user.userId) : null,
      };
    }

    @SubscribeMessage(`${P}:act`)
    async handleAct(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { type?: unknown; payload?: unknown },
    ): Promise<AckResponse<unknown>> {
      const { user, room } = await this.ctx(client);
      if (!user || !room)
        return { ok: false, error: 'Bạn không ở trong phòng' };
      if (
        !this.allow(
          this.actTimes,
          user.userId,
          ACT_WINDOW_MS,
          cfg.actPerSec ?? ACT_MAX_IN_WINDOW,
        )
      )
        return { ok: false, error: 'Thao tác quá nhanh' };
      const r = this.rooms.act(room, user.userId, body?.type, body?.payload);
      if (r.error) return { ok: false, error: r.error };
      if (r.quiet) {
        // chỉ là hiệu ứng tức thời (vd. đang gõ): gửi cho người khác, không gửi lại cả trạng thái
        if (r.data !== undefined)
          client
            .to(roomKey(room.code))
            .emit(`${P}:fx`, { from: user.userId, data: r.data });
        return { ok: true };
      }
      this.afterChange(room);
      return { ok: true, data: r.data };
    }

    // ===================================================== VOICE (WebRTC mesh — server chỉ chuyển tín hiệu)
    private voiceUsers(room: PartyRoom<S, St>) {
      return Object.entries(room.voice).map(([userId, v]) => ({
        userId,
        muted: v.muted,
      }));
    }
    private broadcastVoice(room: PartyRoom<S, St>) {
      this.server
        .to(roomKey(room.code))
        .emit(`${P}:voice:users`, { users: this.voiceUsers(room) });
    }
    private leaveVoice(room: PartyRoom<S, St>, userId: string) {
      if (!room.voice[userId]) return;
      delete room.voice[userId];
      this.server.to(roomKey(room.code)).emit(`${P}:voice:left`, { userId });
      this.broadcastVoice(room);
    }

    @SubscribeMessage(`${P}:voice:config`)
    async handleVoiceConfig(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse<{ iceServers: ReturnType<typeof getIceServers> }>> {
      if (!(await this.getUser(client))) return AUTH;
      return { ok: true, data: { iceServers: getIceServers() } };
    }

    @SubscribeMessage(`${P}:voice:join`)
    async handleVoiceJoin(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { muted?: boolean },
    ): Promise<AckResponse<{ peers: string[] }>> {
      const { user, room } = await this.ctx(client);
      if (!user || !room || !this.rooms.findPlayer(room, user.userId))
        return { ok: false, error: 'Bạn không ở trong phòng' };
      const peers = Object.keys(room.voice).filter((id) => id !== user.userId);
      room.voice[user.userId] = { muted: !!body?.muted };
      this.broadcastVoice(room);
      return { ok: true, data: { peers } };
    }

    @SubscribeMessage(`${P}:voice:leave`)
    async handleVoiceLeave(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room) return { ok: false };
      this.leaveVoice(room, user.userId);
      return { ok: true };
    }

    @SubscribeMessage(`${P}:voice:mute`)
    async handleVoiceMute(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { muted?: boolean },
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room || !room.voice[user.userId]) return { ok: false };
      room.voice[user.userId].muted = !!body?.muted;
      this.broadcastVoice(room);
      return { ok: true };
    }

    @SubscribeMessage(`${P}:voice:list`)
    async handleVoiceList(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse<{ users: { userId: string; muted: boolean }[] }>> {
      const { user, room } = await this.ctx(client);
      if (!user || !room) return { ok: false };
      return { ok: true, data: { users: this.voiceUsers(room) } };
    }

    @SubscribeMessage(`${P}:voice:signal`)
    async handleVoiceSignal(
      @ConnectedSocket() client: Socket,
      @MessageBody() body: { to?: string; data?: unknown },
    ): Promise<AckResponse> {
      const { user, room } = await this.ctx(client);
      if (!user || !room || typeof body?.to !== 'string') return { ok: false };
      if (!room.voice[user.userId] || !room.voice[body.to])
        return { ok: false };
      const target = this.rooms.findPlayer(room, body.to);
      if (!target?.socketId) return { ok: false };
      this.server
        .to(target.socketId)
        .emit(`${P}:voice:signal`, { from: user.userId, data: body.data });
      return { ok: true };
    }

    // ===================================================== GHÉP NHANH
    private leaveQueue(userId: string) {
      this.queue = this.queue.filter((e) => e.user.userId !== userId);
    }

    @SubscribeMessage(`${P}:quick`)
    async handleQuick(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse<{ waiting: number }>> {
      const user = await this.getUser(client);
      if (!user) return AUTH;
      const current = this.rooms.getRoomOfUser(user.userId);
      if (current) this.removeFromRoom(current, user.userId, 'đã rời phòng');
      this.leaveQueue(user.userId);
      this.queue.push({ user, socketId: client.id, since: Date.now() });
      this.sweepQueue();
      return { ok: true, data: { waiting: this.queue.length } };
    }

    @SubscribeMessage(`${P}:quick:cancel`)
    async handleQuickCancel(
      @ConnectedSocket() client: Socket,
    ): Promise<AckResponse> {
      const user = await this.getUser(client);
      if (user) this.leaveQueue(user.userId);
      return { ok: true };
    }

    /**
     * Ghép nhanh (chỉ người thật): ưu tiên vào bàn ghép nhanh đang chơi còn chỗ;
     * không có thì đủ `startAt` người là mở bàn, hoặc đủ tối thiểu mà đã chờ lâu.
     */
    sweepQueue() {
      const now = Date.now();
      const { size, startAt, fillMs } = cfg.quick;
      const min = cfg.engine.minPlayers;
      let q = this.queue.filter(
        (e) => this.server?.sockets.sockets.get(e.socketId)?.connected,
      );
      q.sort((a, b) => a.since - b.since);
      const open = this.rooms
        .all()
        .filter(
          (r) =>
            r.settings.quick &&
            r.status === 'playing' &&
            r.players.length < size,
        );
      for (const r of open) {
        while (q.length && r.players.length < size) {
          const e = q.shift()!;
          void this.addToQuick(r, e);
        }
      }
      while (q.length) {
        const waited = now - q[0].since;
        const take =
          q.length >= startAt
            ? Math.min(size, q.length)
            : q.length >= min && waited >= fillMs
              ? q.length
              : 0;
        if (!take) break;
        const group = q.slice(0, take);
        q = q.slice(take);
        void this.createQuick(group);
      }
      this.queue = q;
    }

    private async addToQuick(room: PartyRoom<S, St>, e: QueueEntry) {
      this.rooms.addPlayer(room, { ...e.user, socketId: e.socketId });
      const s = this.server.sockets.sockets.get(e.socketId);
      if (s) await s.join(roomKey(room.code));
      this.system(room, `👋 ${e.user.name} đã vào phòng`);
      this.broadcastRoom(room);
      this.afterChange(room);
      this.server.to(e.socketId).emit(`${P}:matched`, { code: room.code });
    }

    private async createQuick(group: QueueEntry[]) {
      const [a, ...rest] = group;
      const room = this.rooms.create(
        { ...a.user, socketId: a.socketId },
        { isPrivate: true, quick: true },
      );
      for (const e of rest)
        this.rooms.addPlayer(room, { ...e.user, socketId: e.socketId });
      for (const e of group) {
        const s = this.server.sockets.sockets.get(e.socketId);
        if (s) await s.join(roomKey(room.code));
      }
      this.beginMatch(room);
      for (const e of group)
        this.server.to(e.socketId).emit(`${P}:matched`, { code: room.code });
    }
  }

  Object.defineProperty(PartyGateway, 'name', {
    value: `${cfg.label.replace(/\W/g, '')}Gateway`,
  });
  return PartyGateway;
}
