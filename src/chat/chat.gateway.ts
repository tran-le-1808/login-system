import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';

import { Server, Socket } from 'socket.io';

import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';

import { Model, Types } from 'mongoose';
import {
  Conversation,
  ConversationDocument,
} from './entities/conversation.entity';
import { User, UserDocument } from 'src/users/entities/user.entity';

type ChatSocketUser = { userId: string; name: string };

const PARTICIPANT_CACHE_MS = 60_000;

@WebSocketGateway({
  cors: {
    origin: [process.env.WEB_URL],
    credentials: true,
  },
})
export class ChatGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  /** userId → các socket đang mở (một người có thể mở nhiều tab / thiết bị) */
  private onlineUsers = new Map<string, Set<string>>();

  /** conversationId → participants, cache ngắn để sự kiện "đang nhập" không truy vấn DB liên tục */
  private participantCache = new Map<string, { ids: string[]; at: number }>();

  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(Conversation.name)
    private conversationModel: Model<ConversationDocument>,
    @InjectModel(User.name)
    private userModel: Model<UserDocument>,
  ) {}

  // ===================================================== AUTH
  /** Lấy người dùng từ JWT trong handshake — không tin userId client tự gửi */
  private async getUser(client: Socket): Promise<ChatSocketUser | null> {
    const data = client.data as { chatUser?: ChatSocketUser };
    if (data.chatUser) return data.chatUser;
    const auth = client.handshake.auth as { token?: unknown };
    if (typeof auth.token !== 'string' || !auth.token) return null;
    try {
      const decoded = await this.jwtService.verifyAsync<{ sub?: string }>(
        auth.token.replace(/^Bearer\s+/i, ''),
      );
      if (!decoded.sub || !Types.ObjectId.isValid(decoded.sub)) return null;
      const user = await this.userModel
        .findById(decoded.sub)
        .select('_id name')
        .lean();
      if (!user) return null;
      data.chatUser = { userId: String(user._id), name: user.name };
      return data.chatUser;
    } catch {
      return null;
    }
  }

  private async participantsOf(conversationId: string): Promise<string[]> {
    if (!Types.ObjectId.isValid(conversationId)) return [];
    const hit = this.participantCache.get(conversationId);
    if (hit && Date.now() - hit.at < PARTICIPANT_CACHE_MS) return hit.ids;
    const conv = await this.conversationModel
      .findById(conversationId)
      .select('participants')
      .lean();
    const ids = (conv?.participants ?? []).map(String);
    this.participantCache.set(conversationId, { ids, at: Date.now() });
    return ids;
  }

  // ===================================================== PRESENCE
  handleDisconnect(client: Socket) {
    const user = (client.data as { chatUser?: ChatSocketUser }).chatUser;
    if (!user) return;
    const sockets = this.onlineUsers.get(user.userId);
    if (!sockets) return;
    sockets.delete(client.id);
    if (sockets.size === 0) {
      this.onlineUsers.delete(user.userId);
      this.server?.emit('userOffline', user.userId);
    }
  }

  @SubscribeMessage('join')
  async handleJoin(@ConnectedSocket() client: Socket) {
    const user = await this.getUser(client);
    if (!user) return;

    let sockets = this.onlineUsers.get(user.userId);
    const wasOffline = !sockets;
    if (!sockets) {
      sockets = new Set();
      this.onlineUsers.set(user.userId, sockets);
    }
    sockets.add(client.id);

    await client.join(user.userId);

    if (wasOffline) this.server?.emit('userOnline', user.userId);

    client.emit('onlineUsers', Array.from(this.onlineUsers.keys()));
  }

  /** Chỉ thành viên của hội thoại mới được vào phòng nhận tin */
  @SubscribeMessage('joinConversation')
  async handleJoinConversation(
    @MessageBody() conversationId: string,
    @ConnectedSocket() client: Socket,
  ) {
    if (typeof conversationId !== 'string') return;
    const user = await this.getUser(client);
    if (!user) return;
    // tin mới vừa tạo nhóm → bỏ cache để thấy thành viên mới
    this.participantCache.delete(conversationId);
    const ids = await this.participantsOf(conversationId);
    if (!ids.includes(user.userId)) return;
    await client.join(conversationId);
  }

  // ===================================================== TYPING
  /** Client gửi { conversationId, isTyping } — tối đa vài giây một lần khi đang gõ */
  @SubscribeMessage('typing')
  async handleTyping(
    @MessageBody() data: { conversationId?: unknown; isTyping?: unknown },
    @ConnectedSocket() client: Socket,
  ) {
    if (!data || typeof data.conversationId !== 'string') return;
    const user = await this.getUser(client);
    if (!user) return;
    const ids = await this.participantsOf(data.conversationId);
    if (!ids.includes(user.userId)) return;
    const payload = {
      conversationId: data.conversationId,
      userId: user.userId,
      name: user.name,
      isTyping: data.isTyping === true,
    };
    for (const id of ids) {
      if (id !== user.userId) this.server?.to(id).emit('typing', payload);
    }
  }

  isUserOnline(userId: string) {
    return this.onlineUsers.has(userId);
  }

  onlineUserIds() {
    return Array.from(this.onlineUsers.keys());
  }

  /** Cho module khác (ví dụ bạn bè) gửi sự kiện tới một người */
  emitToUser(userId: string, event: string, payload: unknown) {
    this.server?.to(userId).emit(event, payload);
  }
}
