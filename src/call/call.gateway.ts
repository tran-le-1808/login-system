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
import {
  Conversation,
  ConversationDocument,
} from 'src/chat/entities/conversation.entity';
import { MessageType } from 'src/chat/entities/message.entity';
import { ChatService } from 'src/chat/chat.service';
import { getIceServers } from '../realtime/ice-servers';
import { CallService, formatDuration } from './call.service';
import type { AckResponse, Call, CallKind, PublicCall } from './call.types';

/** đổ chuông tối đa bao lâu */
export const RING_MS = 45_000;
/** mất kết nối giữa cuộc gọi: chờ chừng này rồi mới cho rời */
export const DROP_GRACE_MS = 12_000;
const MAX_SIGNAL_LEN = 40_000;

interface SocketUser {
  userId: string;
  name: string;
  avatar?: string;
}
interface JoinData {
  call: PublicCall;
  /** những người đang trong cuộc gọi (người mới vào sẽ chủ động gửi offer tới họ) */
  peers: string[];
  iceServers: ReturnType<typeof getIceServers>;
}

const userRoom = (id: string) => `cu:${id}`;
const AUTH = { ok: false, error: 'Bạn cần đăng nhập' } as const;

/**
 * GỌI THOẠI / GỌI VIDEO trong hội thoại (1-1 và nhóm tới 8 người, WebRTC mesh).
 * Máy chủ chỉ: xác thực, kiểm tra thành viên hội thoại, đổ chuông, chuyển tín hiệu WebRTC,
 * báo bật/tắt mic & camera, và ghi tin nhắn nhật ký cuộc gọi (thời lượng / cuộc gọi nhỡ).
 */
@WebSocketGateway({
  cors: { origin: [process.env.WEB_URL ?? ''], credentials: true },
})
export class CallGateway implements OnGatewayDisconnect, OnModuleDestroy {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger('Call');
  private ringTimers = new Map<string, NodeJS.Timeout>();
  private dropTimers = new Map<string, NodeJS.Timeout>();
  private names = new Map<string, string>();

  constructor(
    readonly calls: CallService,
    private readonly chat: ChatService,
    private readonly jwtService: JwtService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,
  ) {}

  onModuleDestroy() {
    for (const t of this.ringTimers.values()) clearTimeout(t);
    for (const t of this.dropTimers.values()) clearTimeout(t);
  }

  // ===================================================== AUTH
  async getUser(client: Socket): Promise<SocketUser | null> {
    const cached = (client.data as { callUser?: SocketUser }).callUser;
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
      (client.data as { callUser?: SocketUser }).callUser = u;
      this.names.set(u.userId, u.name);
      return u;
    } catch {
      return null;
    }
  }

  private pub(call: Call) {
    return this.calls.toPublic(call, this.names.get(call.callerId) ?? '');
  }
  /** gửi cho mọi liên quan: người trong cuộc gọi + người được mời */
  private toAll(call: Call, event: string, payload: unknown) {
    const ids = new Set([
      ...call.invited,
      ...call.members.map((m) => m.userId),
      call.callerId,
    ]);
    for (const id of ids) this.server.to(userRoom(id)).emit(event, payload);
  }
  private toMembers(
    call: Call,
    event: string,
    payload: unknown,
    except?: string,
  ) {
    for (const m of call.members)
      if (m.userId !== except) this.server.to(m.socketId).emit(event, payload);
  }

  // ===================================================== VÒNG ĐỜI CUỘC GỌI
  private clearRing(id: string) {
    const t = this.ringTimers.get(id);
    if (t) clearTimeout(t);
    this.ringTimers.delete(id);
  }

  /** Kết thúc: báo mọi người, ghi tin nhắn nhật ký vào hội thoại */
  private async finish(call: Call, reason: 'ended' | 'missed' | 'declined') {
    this.clearRing(call.id);
    this.toAll(call, 'call:ended', { callId: call.id, reason });
    const video = call.kind === 'video';
    const dur = this.calls.duration(call);
    const text =
      call.connectedAt !== null
        ? `${video ? '🎥 Cuộc gọi video' : '📞 Cuộc gọi thoại'} · ${formatDuration(dur)}`
        : reason === 'declined'
          ? `${video ? '🎥' : '📞'} Cuộc gọi ${video ? 'video' : 'thoại'} bị từ chối`
          : `📵 Cuộc gọi ${video ? 'video' : 'thoại'} nhỡ`;
    try {
      await this.chat.sendMessage({
        senderId: call.callerId,
        conversationId: call.conversationId,
        text,
        type: MessageType.CALL,
      });
    } catch (e) {
      this.logger.warn(`Không ghi được nhật ký cuộc gọi: ${String(e)}`);
    }
  }

  private async membership(conversationId: unknown, userId: string) {
    if (
      typeof conversationId !== 'string' ||
      !/^[a-f0-9]{24}$/i.test(conversationId)
    )
      return null;
    const conv = await this.conversationModel
      .findById(conversationId)
      .select('participants isGroup participantsSettings')
      .lean();
    if (!conv || !conv.participants.map(String).includes(userId)) return null;
    return conv;
  }

  private joinData(call: Call, peers: string[]): JoinData {
    return { call: this.pub(call), peers, iceServers: getIceServers() };
  }

  // ===================================================== SỰ KIỆN
  /** Máy khách đăng ký nhận cuộc gọi (gọi lại mỗi lần socket kết nối) */
  @SubscribeMessage('call:hello')
  async handleHello(
    @ConnectedSocket() client: Socket,
  ): Promise<
    AckResponse<{ ringing: PublicCall[]; current: PublicCall | null }>
  > {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    await client.join(userRoom(user.userId));
    const t = this.dropTimers.get(user.userId);
    if (t) clearTimeout(t);
    this.dropTimers.delete(user.userId);
    const current = this.calls.callOfUser(user.userId);
    const ringing: PublicCall[] = [];
    for (const c of this.callsInviting(user.userId)) ringing.push(this.pub(c));
    return {
      ok: true,
      data: { ringing, current: current ? this.pub(current) : null },
    };
  }

  private *callsInviting(userId: string) {
    // cuộc gọi đang đổ chuông tới người này (chưa vào, chưa từ chối)
    for (const id of this.ringTimers.keys()) {
      const c = this.calls.get(id);
      if (
        c &&
        c.invited.includes(userId) &&
        !c.declined.includes(userId) &&
        !c.members.some((m) => m.userId === userId)
      )
        yield c;
    }
  }

  @SubscribeMessage('call:start')
  async handleStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { conversationId?: unknown; kind?: unknown },
  ): Promise<AckResponse<JoinData>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const kind: CallKind = body?.kind === 'video' ? 'video' : 'audio';
    const conv = await this.membership(body?.conversationId, user.userId);
    if (!conv)
      return { ok: false, error: 'Bạn không thuộc cuộc trò chuyện này' };
    const blocked = (conv.participantsSettings ?? []).some((s) => s.blocked);
    if (!conv.isGroup && blocked)
      return {
        ok: false,
        error: 'Không thể gọi trong cuộc trò chuyện đã chặn',
      };
    const mine = this.calls.callOfUser(user.userId);
    if (mine && mine.conversationId !== String(conv._id))
      return { ok: false, error: 'Bạn đang ở trong một cuộc gọi khác' };
    // hội thoại đã có cuộc gọi: vào luôn
    const existing = this.calls.ofConversation(String(conv._id));
    if (existing) return this.doJoin(client, user, existing);
    const others = conv.participants
      .map(String)
      .filter((u) => u !== user.userId);
    if (!conv.isGroup && others[0] && this.calls.callOfUser(others[0]))
      return { ok: false, error: 'Người này đang trong một cuộc gọi khác' };
    await client.join(userRoom(user.userId));
    const call = this.calls.create({
      conversationId: String(conv._id),
      isGroup: !!conv.isGroup,
      kind,
      caller: {
        userId: user.userId,
        name: user.name,
        avatar: user.avatar,
        socketId: client.id,
      },
      invited: conv.participants.map(String),
    });
    this.logger.log(
      `[${call.id.slice(0, 8)}] ${user.name} gọi ${kind} (${call.invited.length} người được mời)`,
    );
    for (const id of call.invited)
      this.server.to(userRoom(id)).emit('call:incoming', this.pub(call));
    this.ringTimers.set(
      call.id,
      setTimeout(() => {
        this.ringTimers.delete(call.id);
        const cur = this.calls.get(call.id);
        if (cur && this.calls.ringTimeout(cur)) void this.finish(cur, 'missed');
        else if (cur) this.toAll(cur, 'call:ring-stop', { callId: cur.id });
      }, RING_MS),
    );
    return { ok: true, data: this.joinData(call, []) };
  }

  private doJoin(
    client: Socket,
    user: SocketUser,
    call: Call,
  ): AckResponse<JoinData> {
    const other = this.calls.callOfUser(user.userId);
    if (other && other.id !== call.id)
      return { ok: false, error: 'Bạn đang ở trong một cuộc gọi khác' };
    const r = this.calls.join(call, {
      userId: user.userId,
      name: user.name,
      avatar: user.avatar,
      socketId: client.id,
    });
    if (!r.ok) return { ok: false, error: r.error };
    // máy khác của chính người này: ngừng đổ chuông
    this.server
      .to(userRoom(user.userId))
      .except(client.id)
      .emit('call:handled', { callId: call.id });
    // 1-1 đã có người nghe: ngừng đổ chuông
    if (!call.isGroup) this.clearRing(call.id);
    this.toAll(call, 'call:update', this.pub(call));
    this.toMembers(
      call,
      'call:peer-joined',
      { userId: user.userId },
      user.userId,
    );
    return {
      ok: true,
      data: this.joinData(
        call,
        r.peers.map((p) => p.userId),
      ),
    };
  }

  @SubscribeMessage('call:accept')
  async handleAccept(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { callId?: unknown },
  ): Promise<AckResponse<JoinData>> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const call =
      typeof body?.callId === 'string'
        ? this.calls.get(body.callId)
        : undefined;
    if (!call) return { ok: false, error: 'Cuộc gọi đã kết thúc' };
    if (!call.invited.includes(user.userId) && call.callerId !== user.userId)
      return { ok: false, error: 'Bạn không được mời vào cuộc gọi này' };
    await client.join(userRoom(user.userId));
    return this.doJoin(client, user, call);
  }

  @SubscribeMessage('call:decline')
  async handleDecline(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { callId?: unknown },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const call =
      typeof body?.callId === 'string'
        ? this.calls.get(body.callId)
        : undefined;
    if (!call) return { ok: true };
    const ended = this.calls.decline(call, user.userId);
    this.server
      .to(userRoom(user.userId))
      .emit('call:handled', { callId: call.id });
    if (ended) await this.finish(call, 'declined');
    else this.toAll(call, 'call:update', this.pub(call));
    return { ok: true };
  }

  @SubscribeMessage('call:leave')
  async handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { callId?: unknown },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const call =
      typeof body?.callId === 'string'
        ? this.calls.get(body.callId)
        : undefined;
    if (!call) return { ok: true };
    await this.removeMember(call, user.userId);
    return { ok: true };
  }

  private async removeMember(call: Call, userId: string) {
    if (!call.members.some((m) => m.userId === userId)) return;
    const missedBeforeAnswer = call.connectedAt === null;
    const ended = this.calls.leave(call, userId);
    this.toMembers(call, 'call:peer-left', { userId });
    if (ended) await this.finish(call, missedBeforeAnswer ? 'missed' : 'ended');
    else this.toAll(call, 'call:update', this.pub(call));
  }

  /** Chuyển tín hiệu WebRTC (offer / answer / ICE) tới đúng người trong cuộc gọi */
  @SubscribeMessage('call:signal')
  async handleSignal(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { callId?: unknown; to?: unknown; data?: unknown },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const call =
      typeof body?.callId === 'string'
        ? this.calls.get(body.callId)
        : undefined;
    if (
      !call ||
      !call.members.some(
        (m) => m.userId === user.userId && m.socketId === client.id,
      )
    )
      return { ok: false };
    const target = call.members.find((m) => m.userId === body?.to);
    if (!target) return { ok: false };
    let size = 0;
    try {
      size = JSON.stringify(body.data ?? null).length;
    } catch {
      return { ok: false };
    }
    if (size > MAX_SIGNAL_LEN) return { ok: false };
    this.server.to(target.socketId).emit('call:signal', {
      callId: call.id,
      from: user.userId,
      data: body.data,
    });
    return { ok: true };
  }

  @SubscribeMessage('call:media')
  async handleMedia(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { callId?: unknown; mic?: unknown; cam?: unknown; screen?: unknown },
  ): Promise<AckResponse> {
    const user = await this.getUser(client);
    if (!user) return AUTH;
    const call =
      typeof body?.callId === 'string'
        ? this.calls.get(body.callId)
        : undefined;
    if (!call || !this.calls.setMedia(call, user.userId, body ?? {}))
      return { ok: false };
    this.toMembers(call, 'call:update', this.pub(call));
    return { ok: true };
  }

  /** Mất kết nối giữa cuộc gọi: chờ một lúc, quay lại kịp (call:hello + call:accept) thì vẫn ở trong */
  handleDisconnect(client: Socket) {
    const user = (client.data as { callUser?: SocketUser }).callUser;
    if (!user) return;
    const call = this.calls.callOfSocket(client.id);
    if (!call) return;
    const prev = this.dropTimers.get(user.userId);
    if (prev) clearTimeout(prev);
    this.dropTimers.set(
      user.userId,
      setTimeout(() => {
        this.dropTimers.delete(user.userId);
        const cur = this.calls.get(call.id);
        const m = cur?.members.find((x) => x.userId === user.userId);
        // vẫn là socket cũ (chưa vào lại bằng socket mới) thì cho rời
        if (cur && m && m.socketId === client.id)
          void this.removeMember(cur, user.userId);
      }, DROP_GRACE_MS),
    );
  }
}
