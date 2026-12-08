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
import { GiuthanhRoomService } from './giuthanh-room.service';
import type { AckResponse, GtRoom, PublicGtRoom } from './giuthanh.types';

const LOBBY_GRACE_MS = 15_000;
const GAME_GRACE_MS = 45_000;
/** Giới hạn lệnh của khách (chống spam): tối đa CMD_MAX lệnh / CMD_WINDOW_MS */
const CMD_WINDOW_MS = 1000;
const CMD_MAX = 20;

interface SocketUser {
  userId: string;
  name: string;
  avatar?: string;
}
interface JoinResult {
  room: PublicGtRoom;
  snapshot: unknown;
}
interface QueueEntry {
  user: SocketUser;
  socketId: string;
}

const roomKey = (code: string) => `gt:${code}`;
const AUTH = { ok: false, error: 'Bạn cần đăng nhập' } as const;

/**
 * GIỮ THÀNH NGÀN NĂM — ĐẤU TAY ĐÔI.
 * Chủ phòng chạy mô phỏng trận (engine tất định), gửi trạng thái ~15 lần/giây (`gt:state`);
 * khách gửi lệnh (`gt:cmd`) — server chỉ chuyển tiếp, giữ bản trạng thái mới nhất để vào lại,
 * và xử thua người mất kết nối quá lâu.
 */
@WebSocketGateway({
  cors: { origin: [process.env.WEB_URL ?? ''], credentials: true },
})
export class GiuthanhGateway implements OnGatewayDisconnect, OnModuleDestroy {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger('GiuThanh');
  private disconnectTimers = new Map<string, NodeJS.Timeout>();
  private cmdTimes = new Map<string, number[]>();
  private queue: QueueEntry[] = [];

  constructor(
    private readonly rooms: GiuthanhRoomService,
    private readonly jwtService: JwtService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  onModuleDestroy() {
    for (const t of this.disconnectTimers.values()) clearTimeout(t);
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

  private broadcastRoom(room: GtRoom) {
    this.server
      .to(roomKey(room.code))
      .emit('gt:room', this.rooms.toPublic(room));
  }
  private notice(room: GtRoom, text: string) {
    this.server.to(roomKey(room.code)).emit('gt:notice', { text });
  }
  private joinResult(room: GtRoom): JoinResult {
    return { room: this.rooms.toPublic(room), snapshot: room.snapshot };
  }
  private startMatch(room: GtRoom) {
    this.rooms.start(room);
    this.broadcastRoom(room);
    this.server
      .to(roomKey(room.code))
      .emit('gt:start', this.rooms.toPublic(room));
  }
  private endMatch(room: GtRoom, winnerId: string | null, reason: string) {
    this.rooms.finish(room, winnerId);
    this.server
      .to(roomKey(room.code))
      .emit('gt:end', { winnerId, reason, room: this.rooms.toPublic(room) });
    this.broadcastRoom(room);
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
    const playing = room.status === 'playing';
    this.notice(
      room,
      playing
        ? `📴 ${user.name} mất kết nối — chờ kết nối lại (${GAME_GRACE_MS / 1000} giây)`
        : `📴 ${user.name} mất kết nối`,
    );
    this.broadcastRoom(room);
    this.clearDisconnectTimer(user.userId);
    this.disconnectTimers.set(
      user.userId,
      setTimeout(
        () => {
          this.disconnectTimers.delete(user.userId);
          const cur = this.rooms.get(room.code);
          const p = cur && this.rooms.findPlayer(cur, user.userId);
          if (cur && p && !p.connected)
            this.removeFromRoom(cur, user.userId, 'mất kết nối quá lâu');
        },
        playing ? GAME_GRACE_MS : LOBBY_GRACE_MS,
      ),
    );
  }

  private clearDisconnectTimer(userId: string) {
    const t = this.disconnectTimers.get(userId);
    if (t) clearTimeout(t);
    this.disconnectTimers.delete(userId);
  }

  /** Rời phòng; đang đánh thì người còn lại thắng */
  private removeFromRoom(room: GtRoom, userId: string, reason: string) {
    const player = this.rooms.findPlayer(room, userId);
    if (!player) return;
    if (room.status === 'playing') {
      const other = room.players.find((p) => p.userId !== userId);
      this.endMatch(room, other?.userId ?? null, `${player.name} ${reason}`);
    }
    if (player.socketId)
      this.server.in(player.socketId).socketsLeave(roomKey(room.code));
    this.clearDisconnectTimer(userId);
    this.cmdTimes.delete(userId);
    const remaining = room.players.filter((p) => p.userId !== userId);
    if (this.rooms.removeUser(room, userId)) {
      // phòng ghép nhanh giải tán: báo người còn lại
      for (const p of remaining)
        if (p.socketId) {
          this.server.to(p.socketId).emit('gt:closed', {
            reason: `${player.name} ${reason}`,
          });
          this.server.in(p.socketId).socketsLeave(roomKey(room.code));
        }
      return;
    }
    this.notice(room, `${player.name} ${reason}`);
    this.broadcastRoom(room);
  }

  // ===================================================== PHÒNG
  @SubscribeMessage('gt:myRoom')
  async handleMyRoom(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse<JoinResult | null>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const room = this.rooms.getRoomOfUser(user.userId);
    if (!room) return { ok: true, data: null };
    return this.rejoin(client, user, room);
  }

  private async rejoin(
    client: Socket,
    user: SocketUser,
    room: GtRoom,
  ): Promise<AckResponse<JoinResult>> {
    const p = this.rooms.findPlayer(room, user.userId);
    if (!p) return { ok: false, error: 'Bạn không ở trong phòng này' };
    this.clearDisconnectTimer(user.userId);
    const was = !p.connected;
    p.connected = true;
    p.socketId = client.id;
    p.name = user.name;
    p.avatar = user.avatar;
    await client.join(roomKey(room.code));
    if (was) this.notice(room, `🔌 ${user.name} đã kết nối lại`);
    this.broadcastRoom(room);
    return { ok: true, data: this.joinResult(room) };
  }

  @SubscribeMessage('gt:create')
  async handleCreate(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse<JoinResult>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    this.leaveQueue(user.userId);
    const current = this.rooms.getRoomOfUser(user.userId);
    if (current) this.removeFromRoom(current, user.userId, 'đã rời phòng');
    const room = this.rooms.create({ ...user, socketId: client.id });
    await client.join(roomKey(room.code));
    return { ok: true, data: this.joinResult(room) };
  }

  @SubscribeMessage('gt:join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { code?: string },
  ): Promise<AckResponse<JoinResult>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const room = this.rooms.get(this.rooms.normalizeCode(body?.code));
    if (!room) return { ok: false, error: 'Không tìm thấy phòng với mã này' };
    if (this.rooms.findPlayer(room, user.userId))
      return this.rejoin(client, user, room);
    if (room.status !== 'lobby')
      return { ok: false, error: 'Phòng đang trong trận đấu' };
    const other = this.rooms.getRoomOfUser(user.userId);
    if (other) this.removeFromRoom(other, user.userId, 'đã rời phòng');
    this.leaveQueue(user.userId);
    if (!this.rooms.addPlayer(room, { ...user, socketId: client.id }))
      return { ok: false, error: 'Phòng đã đủ 2 người' };
    await client.join(roomKey(room.code));
    this.notice(room, `👋 ${user.name} đã vào phòng`);
    this.broadcastRoom(room);
    return { ok: true, data: this.joinResult(room) };
  }

  @SubscribeMessage('gt:leave')
  async handleLeave(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    this.leaveQueue(user.userId);
    const room = this.rooms.getRoomOfUser(user.userId);
    if (room) this.removeFromRoom(room, user.userId, 'đã rời trận');
    return { ok: true };
  }

  @SubscribeMessage('gt:ready')
  async handleReady(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { ready?: boolean },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room) return { ok: false };
    if (!this.rooms.setReady(room, user.userId, !!body?.ready))
      return { ok: false };
    this.broadcastRoom(room);
    return { ok: true };
  }

  @SubscribeMessage('gt:start')
  async handleStart(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room) return { ok: false };
    if (room.hostId !== user.userId)
      return { ok: false, error: 'Chỉ chủ phòng được bắt đầu' };
    if (room.status === 'playing') return { ok: false };
    // đánh lại ngay sau trận: khách không cần bấm sẵn sàng lần nữa
    if (room.status === 'finished') {
      this.rooms.resetToLobby(room);
      const g = this.rooms.guest(room);
      if (g) g.ready = true;
    }
    const blocker = this.rooms.startBlocker(room);
    if (blocker) return { ok: false, error: blocker };
    this.startMatch(room);
    return { ok: true };
  }

  // ===================================================== GHÉP NHANH
  private leaveQueue(userId: string) {
    this.queue = this.queue.filter((q) => q.user.userId !== userId);
  }

  @SubscribeMessage('gt:quick')
  async handleQuick(@ConnectedSocket() client: Socket): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const current = this.rooms.getRoomOfUser(user.userId);
    if (current) this.removeFromRoom(current, user.userId, 'đã rời phòng');
    this.leaveQueue(user.userId);
    // bỏ các mục đã mất kết nối
    this.queue = this.queue.filter((q) =>
      this.server.sockets.sockets.has(q.socketId),
    );
    const other = this.queue.shift();
    if (!other) {
      this.queue.push({ user, socketId: client.id });
      return { ok: true };
    }
    const room = this.rooms.create(
      { ...other.user, socketId: other.socketId },
      true,
    );
    this.rooms.addPlayer(room, { ...user, socketId: client.id });
    this.server.in(other.socketId).socketsJoin(roomKey(room.code));
    await client.join(roomKey(room.code));
    this.startMatch(room);
    return { ok: true };
  }

  @SubscribeMessage('gt:quick:cancel')
  async handleQuickCancel(
    @ConnectedSocket() client: Socket,
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (user) this.leaveQueue(user.userId);
    return { ok: true };
  }

  // ===================================================== TRẬN ĐẤU
  /** Chủ phòng gửi trạng thái trận -> lưu lại + chuyển cho khách */
  @SubscribeMessage('gt:state')
  async handleState(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ) {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room || room.status !== 'playing') return;
    if (room.hostId !== user.userId || typeof body !== 'object' || !body)
      return;
    room.snapshot = body;
    const g = this.rooms.guest(room);
    if (g?.socketId) this.server.to(g.socketId).volatile.emit('gt:state', body);
  }

  /** Khách gửi lệnh (luyện quân, xây tháp…) -> chuyển cho chủ phòng */
  @SubscribeMessage('gt:cmd')
  async handleCmd(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room || room.status !== 'playing') return { ok: false };
    if (room.hostId === user.userId || typeof body !== 'object' || !body)
      return { ok: false };
    const now = Date.now();
    const times = (this.cmdTimes.get(user.userId) ?? []).filter(
      (t) => now - t < CMD_WINDOW_MS,
    );
    if (times.length >= CMD_MAX)
      return { ok: false, error: 'Thao tác quá nhanh' };
    times.push(now);
    this.cmdTimes.set(user.userId, times);
    const host = this.rooms.host(room);
    if (!host?.socketId)
      return { ok: false, error: 'Đối thủ đang mất kết nối' };
    this.server.to(host.socketId).emit('gt:cmd', body);
    return { ok: true };
  }

  /** Chủ phòng báo trận kết thúc: winner = 'host' | 'guest' | null (hoà) */
  @SubscribeMessage('gt:over')
  async handleOver(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { winner?: unknown; reason?: unknown },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    const room = user && this.rooms.getRoomOfUser(user.userId);
    if (!user || !room || room.status !== 'playing') return { ok: false };
    if (room.hostId !== user.userId) return { ok: false };
    const winnerId =
      body?.winner === 'host'
        ? room.hostId
        : body?.winner === 'guest'
          ? (this.rooms.guest(room)?.userId ?? null)
          : null;
    const reason =
      typeof body?.reason === 'string' ? body.reason.slice(0, 120) : '';
    this.endMatch(room, winnerId, reason);
    this.logger.debug(`Phòng ${room.code} kết thúc`);
    return { ok: true };
  }
}
