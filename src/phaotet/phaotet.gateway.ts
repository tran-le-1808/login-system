import { Logger, OnModuleDestroy } from '@nestjs/common';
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
import { PhaoTetRoomService, type ActBody } from './phaotet-room.service';
import { PT_MAX_PLAYERS } from './phaotet.types';
import type { PTBotLevel } from './shared/bot';
import type {
  AckResponse,
  PublicRoom,
  Room,
  RoomChatMessage,
  PTRoomSettings,
  PTSnapshot,
} from './phaotet.types';

const LOBBY_GRACE_MS = 15_000;
const GAME_GRACE_MS = 60_000;
const MAX_CHAT_LENGTH = 300;
const CHAT_WINDOW_MS = 5000;
const CHAT_MAX_IN_WINDOW = 6;
const MOVE_MIN_INTERVAL_MS = 150;
const BOT_DELAY_MS = [700, 1300];
/** Ghép nhanh: đủ 4 người thì vào ngay; chờ lâu thì thêm máy cho đủ bàn */
const QUICK_FILL_MS = 8000;
const QUICK_ALONE_MS = 15000;
const QUICK_SWEEP_MS = 1500;

interface SocketUser {
  userId: string;
  name: string;
  avatar?: string;
}
interface JoinResult {
  room: PublicRoom;
  snapshot: PTSnapshot | null;
  chat: RoomChatMessage[];
}
interface QueueEntry {
  user: SocketUser;
  socketId: string;
  since: number;
}

const roomKey = (code: string) => `pt:${code}`;
const AUTH = { ok: false, error: 'Bạn cần đăng nhập' } as const;

/**
 * PHÁO TẾT ONLINE — server có thẩm quyền: chia bài, lượt, thời gian can, đồng hồ, điểm.
 * Mỗi người chỉ nhận thông tin của mình (pt:state gửi riêng từng socket). Máy do server đánh / Can.
 * Giao thức phòng (pt:join / room / chat / ready / settings / start / reset…) giống Caro để dùng chung RoomContext.
 */
@WebSocketGateway({
  cors: { origin: [process.env.WEB_URL ?? ''], credentials: true },
})
export class PhaoTetGateway implements OnGatewayDisconnect, OnModuleDestroy {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger('PhaoTet');
  private disconnectTimers = new Map<string, NodeJS.Timeout>();
  private turnTimers = new Map<string, NodeJS.Timeout>();
  /** Thời gian máy "nghĩ" (ms) — test có thể rút ngắn */
  botDelay: [number, number] = [BOT_DELAY_MS[0], BOT_DELAY_MS[1]];
  private lastMove = new Map<string, number>();
  private chatTimes = new Map<string, number[]>();
  private queue: QueueEntry[] = [];
  private sweeper: NodeJS.Timeout;

  constructor(
    private readonly rooms: PhaoTetRoomService,
    private readonly jwtService: JwtService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {
    this.sweeper = setInterval(() => this.sweepQueue(), QUICK_SWEEP_MS);
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
    for (const t of [
      ...this.turnTimers.values(),
      ...this.disconnectTimers.values(),
    ])
      clearTimeout(t);
  }

  // ===================================================== AUTH & TIỆN ÍCH
  private async getUser(client: Socket): Promise<SocketUser | null> {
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

  private broadcastRoom(room: Room) {
    this.server
      .to(roomKey(room.code))
      .emit('pt:room', this.rooms.toPublic(room));
  }
  /** Gửi trạng thái riêng cho từng người (ẩn bài người khác) */
  private broadcastState(room: Room) {
    for (const p of room.players) {
      if (!p.socketId || p.botLevel) continue;
      this.server
        .to(p.socketId)
        .emit('pt:state', this.rooms.snapshotFor(room, p.userId));
    }
  }
  private notice(room: Room, text: string) {
    this.server.to(roomKey(room.code)).emit('pt:notice', { text });
  }
  private joinResult(room: Room, userId: string): JoinResult {
    return {
      room: this.rooms.toPublic(room),
      snapshot: this.rooms.snapshotFor(room, userId),
      chat: room.chat,
    };
  }

  // ===================================================== LƯỢT & MÁY
  private clearTurn(code: string) {
    const t = this.turnTimers.get(code);
    if (t) clearTimeout(t);
    this.turnTimers.delete(code);
  }

  /** Hẹn việc kế tiếp: máy đi / máy Can / hết thời gian can / người hết giờ */
  private schedule(room: Room) {
    this.clearTurn(room.code);
    const m = room.match;
    const plan = m ? this.rooms.plan(room, this.botDelay) : null;
    if (!m || !plan) return;
    const seq = m.seq;
    this.turnTimers.set(
      room.code,
      setTimeout(() => {
        this.turnTimers.delete(room.code);
        const cur = this.rooms.get(room.code);
        if (!cur?.match || cur.match !== m || cur.match.seq !== seq) return;
        if (plan.run()) this.afterChange(cur);
        else this.schedule(cur);
      }, plan.wait),
    );
  }

  private afterChange(room: Room) {
    if (room.status === 'finished' && room.match) {
      this.clearTurn(room.code);
      const m = room.match;
      const s = m.state;
      if (s.winner !== null)
        this.notice(room, `🏆 ${m.names[s.winner]} trụ lại cuối cùng — thắng!`);
      this.broadcastRoom(room);
    }
    this.broadcastState(room);
    this.schedule(room);
  }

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
    if (room.hostId === user.userId) this.rooms.transferHost(room);
    this.notice(
      room,
      room.status === 'playing'
        ? `📴 ${user.name} mất kết nối — hết giờ sẽ tự bốc bài`
        : `📴 ${user.name} mất kết nối`,
    );
    this.broadcastRoom(room);
    this.broadcastState(room);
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

  private removeFromRoom(room: Room, userId: string, reason: string) {
    const player = this.rooms.findPlayer(room, userId);
    if (!player) return;
    // đang đánh: máy đánh thay cho hết ván
    this.rooms.replaceWithBot(room, userId);
    if (player.socketId)
      this.server.in(player.socketId).socketsLeave(roomKey(room.code));
    this.clearDisconnectTimer(userId);
    if (this.rooms.removeUser(room, userId)) {
      this.clearTurn(room.code);
      return;
    }
    this.notice(room, `${player.name} ${reason}`);
    this.broadcastRoom(room);
    this.broadcastState(room);
    this.schedule(room);
  }

  // ===================================================== SẢNH & PHÒNG
  @SubscribeMessage('pt:list')
  async handleList(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse<PublicRoom[]>> {
    if (!(await this.getUser(client))) return AUTH;
    return { ok: true, data: this.rooms.listPublic() };
  }

  @SubscribeMessage('pt:myRoom')
  async handleMyRoom(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse<PublicRoom | null>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const room = this.rooms.getRoomOfUser(user.userId);
    return { ok: true, data: room ? this.rooms.toPublic(room) : null };
  }

  @SubscribeMessage('pt:create')
  async handleCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() body?: Partial<PTRoomSettings> & { bots?: number },
  ): Promise<AckResponse<JoinResult>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    this.leaveQueue(user.userId);
    const current = this.rooms.getRoomOfUser(user.userId);
    if (current) this.removeFromRoom(current, user.userId, 'đã rời phòng');
    const room = this.rooms.create(
      { ...user, socketId: client.id },
      { ...(body ?? {}), quick: false },
    );
    const bots = Math.min(4, Math.max(0, Number(body?.bots) || 0));
    for (let i = 0; i < bots; i++) this.rooms.addBot(room, 'normal');
    await client.join(roomKey(room.code));
    return { ok: true, data: this.joinResult(room, user.userId) };
  }

  @SubscribeMessage('pt:join')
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
      this.broadcastState(room);
      return { ok: true, data: this.joinResult(room, user.userId) };
    }
    if (room.status !== 'lobby')
      return { ok: false, error: 'Phòng đang trong ván' };
    if (room.players.length >= PT_MAX_PLAYERS)
      return { ok: false, error: 'Phòng đã đủ 5 người' };
    const other = this.rooms.getRoomOfUser(user.userId);
    if (other) this.removeFromRoom(other, user.userId, 'đã rời phòng');
    this.leaveQueue(user.userId);
    this.rooms.addPlayer(room, { ...user, socketId: client.id });
    await client.join(roomKey(room.code));
    this.notice(room, `👋 ${user.name} đã vào phòng`);
    this.broadcastRoom(room);
    return { ok: true, data: this.joinResult(room, user.userId) };
  }

  @SubscribeMessage('pt:leave')
  async handleLeave(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return { ok: false };
    const room = this.rooms.getRoomOfUser(user.userId);
    if (room) this.removeFromRoom(room, user.userId, 'đã rời phòng');
    return { ok: true };
  }

  @SubscribeMessage('pt:kick')
  async handleKick(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId?: string },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (
      !user ||
      !room ||
      room.hostId !== user.userId ||
      room.status !== 'lobby'
    )
      return {
        ok: false,
        error: 'Chỉ chủ phòng mới được mời ra (khi chưa đánh)',
      };
    const target =
      body?.userId && body.userId !== user.userId
        ? this.rooms.findPlayer(room, body.userId)
        : null;
    if (!target) return { ok: false, error: 'Người chơi không hợp lệ' };
    if (target.botLevel) {
      this.rooms.removeUser(room, target.userId);
      this.broadcastRoom(room);
      return { ok: true };
    }
    if (target.socketId)
      this.server.to(target.socketId).emit('pt:kicked', { code: room.code });
    this.removeFromRoom(room, target.userId, 'đã bị chủ phòng mời ra');
    return { ok: true };
  }

  @SubscribeMessage('pt:bot:add')
  async handleAddBot(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { level?: string },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (
      !user ||
      !room ||
      room.hostId !== user.userId ||
      room.status !== 'lobby'
    )
      return { ok: false, error: 'Chỉ chủ phòng mới được thêm máy' };
    const level: PTBotLevel =
      body?.level === 'easy' || body?.level === 'hard' ? body.level : 'normal';
    if (!this.rooms.addBot(room, level))
      return { ok: false, error: 'Phòng đã đủ 5 người' };
    this.broadcastRoom(room);
    return { ok: true };
  }

  @SubscribeMessage('pt:ready')
  async handleReady(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { ready?: boolean },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    const p = room && user && this.rooms.findPlayer(room, user.userId);
    if (!room || !p || room.status !== 'lobby') return { ok: false };
    p.ready = !!body?.ready;
    this.broadcastRoom(room);
    return { ok: true };
  }

  @SubscribeMessage('pt:seat')
  handleSeat(): AckResponse {
    return { ok: false, error: 'Không đổi chỗ được' };
  }

  @SubscribeMessage('pt:settings')
  async handleSettings(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: Partial<PTRoomSettings>,
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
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

  private beginMatch(room: Room) {
    this.rooms.startGame(room);
    this.logger.log(
      `[${room.code}] Ván ${room.games} (${room.players.length} người)`,
    );
    const m = room.match!;
    this.notice(room, `🧨 Chia bài! ${m.names[m.state.turn]} đi trước`);
    this.broadcastRoom(room);
    this.afterChange(room);
  }

  @SubscribeMessage('pt:start')
  async handleStart(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room || room.hostId !== user.userId)
      return { ok: false, error: 'Chỉ chủ phòng mới được bắt đầu' };
    if (room.status === 'playing')
      return { ok: false, error: 'Ván đã bắt đầu' };
    if (room.players.length < 2)
      return { ok: false, error: 'Cần ít nhất 2 người (có thể thêm máy)' };
    if (
      room.players.some(
        (p) =>
          !p.botLevel && p.userId !== room.hostId && (!p.ready || !p.connected),
      )
    )
      return { ok: false, error: 'Còn người chưa sẵn sàng' };
    this.beginMatch(room);
    return { ok: true };
  }

  /** Chia ván mới (người nhất ván trước đi trước) */
  @SubscribeMessage('pt:next')
  async handleNext(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room || !this.rooms.findPlayer(room, user.userId))
      return { ok: false, error: 'Bạn không ở trong phòng' };
    if (room.status !== 'finished')
      return { ok: false, error: 'Ván chưa kết thúc' };
    if (room.players.length < 2)
      return { ok: false, error: 'Cần ít nhất 2 người' };
    this.beginMatch(room);
    return { ok: true };
  }

  @SubscribeMessage('pt:reset')
  async handleReset(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room || room.hostId !== user.userId)
      return { ok: false, error: 'Chỉ chủ phòng mới được về phòng chờ' };
    if (room.status === 'playing')
      return { ok: false, error: 'Ván đang diễn ra' };
    this.clearTurn(room.code);
    this.rooms.resetToLobby(room);
    this.broadcastRoom(room);
    return { ok: true };
  }

  @SubscribeMessage('pt:finish')
  handleFinish(): AckResponse {
    return { ok: true };
  }

  // ===================================================== CHAT
  @SubscribeMessage('pt:chat')
  async handleChat(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { text?: string },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    const player = room && user && this.rooms.findPlayer(room, user.userId);
    if (!user || !room || !player) return { ok: false };
    const text =
      typeof body?.text === 'string'
        ? body.text.trim().slice(0, MAX_CHAT_LENGTH)
        : '';
    if (!text) return { ok: false };
    const now = Date.now();
    const recent = (this.chatTimes.get(user.userId) ?? []).filter(
      (t) => now - t < CHAT_WINDOW_MS,
    );
    if (recent.length >= CHAT_MAX_IN_WINDOW)
      return { ok: false, error: 'Bạn gửi tin nhắn quá nhanh' };
    this.chatTimes.set(user.userId, [...recent, now]);
    const m = this.rooms.addChat(room, {
      userId: user.userId,
      name: user.name,
      avatar: user.avatar,
      seat: player.seat,
      text,
    });
    this.server.to(roomKey(room.code)).emit('pt:chat', m);
    return { ok: true };
  }

  // ===================================================== VÁN BÀI
  @SubscribeMessage('pt:sync')
  async handleSync(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse<PTSnapshot | null>> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room) return { ok: false, error: 'Bạn không ở trong phòng' };
    return { ok: true, data: this.rooms.snapshotFor(room, user.userId) };
  }

  private async act(
    client: Socket,
    body: ActBody,
  ): Promise<AckResponse<PTSnapshot | null>> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room) return { ok: false, error: 'Bạn không ở trong phòng' };
    const now = Date.now();
    if (now - (this.lastMove.get(client.id) ?? 0) < MOVE_MIN_INTERVAL_MS)
      return { ok: false, error: 'Thao tác quá nhanh' };
    this.lastMove.set(client.id, now);
    const r = this.rooms.act(room, user.userId, body);
    if (!r.ok)
      return {
        ok: false,
        error: r.error,
        data: this.rooms.snapshotFor(room, user.userId),
      };
    this.afterChange(room);
    return { ok: true };
  }

  @SubscribeMessage('pt:play')
  handlePlay(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { cards?: unknown; target?: unknown; named?: unknown; seq?: unknown },
  ) {
    return this.act(client, {
      kind: 'play',
      cards: body?.cards,
      target: body?.target,
      named: body?.named,
      seq: body?.seq,
    });
  }

  @SubscribeMessage('pt:can')
  handleCan(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { reactId?: unknown },
  ) {
    return this.act(client, { kind: 'can', reactId: body?.reactId });
  }

  @SubscribeMessage('pt:draw')
  handleDraw(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { seq?: unknown },
  ) {
    return this.act(client, { kind: 'draw', seq: body?.seq });
  }

  @SubscribeMessage('pt:give')
  handleGive(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { card?: unknown; seq?: unknown },
  ) {
    return this.act(client, { kind: 'give', card: body?.card, seq: body?.seq });
  }

  @SubscribeMessage('pt:pick')
  handlePick(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { card?: unknown; seq?: unknown },
  ) {
    return this.act(client, { kind: 'pick', card: body?.card, seq: body?.seq });
  }

  @SubscribeMessage('pt:hide')
  handleHide(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { depth?: unknown; seq?: unknown },
  ) {
    return this.act(client, {
      kind: 'hide',
      depth: body?.depth,
      seq: body?.seq,
    });
  }

  // ===================================================== GHÉP NHANH
  private leaveQueue(userId: string) {
    this.queue = this.queue.filter((e) => e.user.userId !== userId);
  }

  @SubscribeMessage('pt:quick')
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

  @SubscribeMessage('pt:quick:cancel')
  async handleQuickCancel(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (user) this.leaveQueue(user.userId);
    return { ok: true };
  }

  /** Ai chờ trước vào trước (không xét trình độ); đủ 4 vào ngay, chờ lâu thì thêm máy */
  private sweepQueue() {
    const now = Date.now();
    let q = this.queue.filter(
      (e) => this.server?.sockets.sockets.get(e.socketId)?.connected,
    );
    q.sort((a, b) => a.since - b.since);
    while (q.length) {
      const waited = now - q[0].since;
      const take =
        q.length >= 4
          ? 4
          : q.length >= 2 && waited >= QUICK_FILL_MS
            ? q.length
            : waited >= QUICK_ALONE_MS
              ? 1
              : 0;
      if (!take) break;
      const group = q.slice(0, take);
      q = q.slice(take);
      void this.createQuick(group);
    }
    this.queue = q;
  }

  private async createQuick(group: QueueEntry[]) {
    const [a, ...rest] = group;
    const room = this.rooms.create(
      { ...a.user, socketId: a.socketId },
      { turnSeconds: 30, isPrivate: true, quick: true },
    );
    for (const e of rest)
      this.rooms.addPlayer(room, { ...e.user, socketId: e.socketId });
    while (room.players.length < 4) this.rooms.addBot(room, 'normal');
    for (const e of group) {
      const s = this.server.sockets.sockets.get(e.socketId);
      if (s) await s.join(roomKey(room.code));
    }
    this.beginMatch(room);
    for (const e of group)
      this.server.to(e.socketId).emit('pt:matched', { code: room.code });
  }
}
