import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { AIService } from './ai.service';

interface AIMessagePayload {
  conversationId: string;
  content: string;
}

interface JwtPayload {
  sub?: string;
  _id?: string;
  userId?: string;
}

interface SocketAuth {
  token?: unknown;
}

@WebSocketGateway({
  cors: {
    origin: [process.env.WEB_URL ?? ''],
    credentials: true,
  },
})
export class AIGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly aiService: AIService,
    private readonly jwtService: JwtService,
  ) {}

  handleConnection(client: Socket): void {
    console.log(`[AIGateway] Connected: ${client.id}`);
  }

  handleDisconnect(client: Socket): void {
    console.log(`[AIGateway] Disconnected: ${client.id}`);
  }

  @SubscribeMessage('aiMessage')
  async handleAIMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: AIMessagePayload,
  ): Promise<void> {
    try {
      const userId = await this.getUserId(client);

      if (!userId) {
        client.emit('aiMessageError', {
          message: 'Unauthorized',
        });
        return;
      }

      const { conversationId, content } = payload;

      if (!conversationId || !content?.trim()) {
        client.emit('aiMessageError', {
          message: 'conversationId and content are required',
        });
        return;
      }

      client.emit('aiMessageStart', {
        conversationId,
      });

      const savedAiMessage = await this.aiService.streamMessage(
        userId,
        conversationId,
        content.trim(),
        (chunk: string) => {
          client.emit('aiMessageChunk', {
            conversationId,
            chunk,
          });
        },
      );

      console.log('[AIGateway] AI message completed:', conversationId);

      client.emit('aiMessageComplete', {
        conversationId,
        message: savedAiMessage,
      });
    } catch (error: unknown) {
      console.error('[AIGateway] AI message error:', error);

      // không gửi nguyên văn lỗi của nhà cung cấp về trình duyệt (chi tiết đã ghi log)
      const raw = error instanceof Error ? error.message : '';
      const message = /chưa được cấu hình|not configured/i.test(raw)
        ? 'Trợ lý này chưa được cấu hình trên máy chủ.'
        : /error 402|insufficient.balance/i.test(raw)
          ? 'Trợ lý này tạm hết hạn mức sử dụng, thử lại sau nhé.'
          : /not found/i.test(raw)
            ? 'Không tìm thấy cuộc trò chuyện.'
            : 'Trợ lý AI đang bận hoặc gặp lỗi, thử lại sau nhé.';

      client.emit('aiMessageError', {
        conversationId: payload?.conversationId,
        message,
      });
    }
  }

  private async getUserId(client: Socket): Promise<string | null> {
    const auth = client.handshake.auth as SocketAuth;

    if (typeof auth.token !== 'string' || !auth.token) {
      return null;
    }

    const token = auth.token.replace(/^Bearer\s+/i, '');

    try {
      const decoded: unknown = await this.jwtService.verifyAsync(token);

      if (typeof decoded !== 'object' || decoded === null) {
        return null;
      }

      const payload = decoded as JwtPayload;

      return payload.sub ?? payload._id ?? payload.userId ?? null;
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'JWT verification failed';

      console.error('[AIGateway] JWT verification error:', message);

      return null;
    }
  }
}
