// src/ai/ai.service.ts

import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import type { AIMessage, AIProvider } from './providers/ai.provider';
import {
  AI_BOTS,
  AI_BOT_IDS,
  botOf,
  type AIBotProvider,
} from './schemas/ai-message.schema';
import {
  Conversation,
  ConversationDocument,
} from 'src/chat/entities/conversation.entity';
import {
  Message,
  MessageDocument,
  MessageType,
} from 'src/chat/entities/message.entity';
import { CreateConversationDto } from './dtos/create-conversation.dto';
import { AIProviderType } from './schemas/ai-conversation.schema';

@Injectable()
export class AIService {
  private readonly MAX_HISTORY = 20;

  constructor(
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,

    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,

    @Inject('AI_PROVIDERS')
    private readonly providers: Record<AIBotProvider, AIProvider>,
  ) {}

  /**
   * CREATE AI CONVERSATION
   */
  async createConversation(userId: string, dto: CreateConversationDto) {
    const provider: AIBotProvider =
      dto.provider === AIProviderType.DEEPSEEK ? 'deepseek' : 'gemini';
    const botId = AI_BOTS[provider];
    const conversation = await this.conversationModel.create({
      participants: [userId, botId],
      isGroup: false,
      groupName: '',
      groupAvatar: '',
      groupDescription: '',
      adminId: userId,
      moderators: [],
      lastMessage: '',
      lastMessageAt: null,
      participantsSettings: [
        {
          userId,
          pinned: false,
          muted: false,
          hidden: false,
          blocked: false,
          deleted: false,
          lastSeenAt: new Date(),
          unreadCount: 0,
        },
        {
          userId: botId,
          pinned: false,
          muted: false,
          hidden: false,
          blocked: false,
          deleted: false,
          lastSeenAt: new Date(),
          unreadCount: 0,
        },
      ],
      allowSendMessage: true,
      allowSendMedia: false,
      allowMemberInvite: false,
    });

    return {
      _id: conversation._id.toString(),
      conversationId: conversation._id.toString(),
      participants: conversation.participants,
      title: dto.title || 'AI Assistant',
      provider,
      model: this.getCurrentModel(provider),
    };
  }

  /**
   * GET USER AI CONVERSATIONS
   */
  async getConversations(userId: string, provider: AIBotProvider = 'gemini') {
    return this.conversationModel
      .find({
        participants: {
          $all: [userId, AI_BOTS[provider]],
        },
      })
      .sort({
        lastMessageAt: -1,
      })
      .lean();
  }

  /**
   * GET MESSAGES
   */
  async getMessages(
    userId: string,
    conversationId: string,
    before?: string,
    limit = 20,
  ) {
    await this.validateConversation(userId, conversationId);

    const query: FilterQuery<MessageDocument> = {
      conversationId,
      deleted: false,
    };

    if (before) {
      query.createdAt = {
        $lt: new Date(before),
      };
    }

    const messages = await this.messageModel
      .find(query)
      .sort({
        createdAt: -1,
      })
      .limit(limit + 1)
      .lean();

    const hasMore = messages.length > limit;
    const slicedMessages = hasMore ? messages.slice(0, limit) : messages;

    // Get cursor from the oldest item before reversing
    const nextCursor =
      slicedMessages.length > 0
        ? slicedMessages[slicedMessages.length - 1].createdAt
        : null;

    const result = slicedMessages.reverse();

    return {
      messages: result,
      hasMore,
      nextCursor,
    };
  }

  /**
   * SEND AI MESSAGE - NON STREAM
   */
  async sendMessage(userId: string, conversationId: string, content: string) {
    const provider = await this.validateConversation(userId, conversationId);
    const botId = AI_BOTS[provider];

    // 1. Lưu tin nhắn người dùng
    const userMessage = await this.messageModel.create({
      conversationId,
      senderId: userId,
      text: content,
      type: MessageType.TEXT,
      attachments: [],
      seen: true,
      deleted: false,
      replyTo: null,
    });

    await this.updateConversation(conversationId, content);

    // 2. Lấy ngữ cảnh và gọi AI
    const messages = await this.buildAIContext(conversationId, botId);

    const response = await this.providers[provider].chat(messages, {
      temperature: 0.7,
      maxTokens: 2048,
    });

    // 3. Lưu tin nhắn AI
    const aiMessage = await this.messageModel.create({
      conversationId,
      senderId: botId,
      text: response,
      type: MessageType.TEXT,
      attachments: [],
      seen: true,
      deleted: false,
      replyTo: null,
    });

    await this.updateConversation(conversationId, response);

    // 4. Trả về cả tin nhắn User và AI
    return {
      userMessage,
      aiMessage,
    };
  }

  /**
   * STREAM AI MESSAGE
   */
  async streamMessage(
    userId: string,
    conversationId: string,
    content: string,
    onChunk: (chunk: string) => void,
  ) {
    const provider = await this.validateConversation(userId, conversationId);
    const botId = AI_BOTS[provider];

    await this.messageModel.create({
      conversationId,
      senderId: userId,
      text: content,
      type: MessageType.TEXT,
      attachments: [],
      seen: true,
      deleted: false,
      replyTo: null,
    });

    await this.updateConversation(conversationId, content);

    const messages = await this.buildAIContext(conversationId, botId);

    let fullResponse = '';

    await this.providers[provider].stream(
      messages,
      (chunk) => {
        fullResponse += chunk;
        onChunk(chunk);
      },
      {
        temperature: 0.7,
        maxTokens: 2048,
      },
    );

    const aiMessage = await this.messageModel.create({
      conversationId,
      senderId: botId,
      text: fullResponse,
      type: MessageType.TEXT,
      attachments: [],
      seen: true,
      deleted: false,
      replyTo: null,
    });

    await this.updateConversation(conversationId, fullResponse);

    return aiMessage;
  }

  /**
   * BUILD AI CONTEXT
   */
  private async buildAIContext(
    conversationId: string,
    botId: string,
  ): Promise<AIMessage[]> {
    const dbMessages = await this.messageModel
      .find({
        conversationId,
        deleted: false,
      })
      .sort({
        createdAt: -1,
      })
      .limit(this.MAX_HISTORY)
      .lean();

    const chronologicalMessages = [...dbMessages].reverse();

    const context: AIMessage[] = [
      {
        role: 'system',
        content: `
You are a helpful AI assistant inside a chat application.

Rules:
- Answer clearly and concisely.
- Use Markdown when useful.
- If the user asks for code, provide clean and production-ready code.
- If you are unsure, say that you are unsure.
- Do not invent facts.
- The user may communicate in Vietnamese or English.
- Respond in the same language as the user.
        `.trim(),
      },
    ];

    for (const message of chronologicalMessages) {
      if (!message.text) {
        continue;
      }

      context.push({
        role: message.senderId === botId ? 'assistant' : 'user',
        content: message.text,
      });
    }

    return context;
  }

  /**
   * VALIDATE CONVERSATION
   */
  /** Kiểm tra quyền & trả về nhà cung cấp AI của hội thoại (theo bot tham gia) */
  private async validateConversation(
    userId: string,
    conversationId: string,
  ): Promise<AIBotProvider> {
    const conversation = await this.conversationModel.findOne({
      _id: conversationId,
      participants: userId,
    });
    const provider = conversation
      ? botOf(conversation.participants.filter((p) => AI_BOT_IDS.includes(p)))
      : null;

    if (!conversation || !provider) {
      throw new NotFoundException('AI conversation not found');
    }

    return provider;
  }

  /**
   * UPDATE LAST MESSAGE
   */
  private async updateConversation(conversationId: string, message: string) {
    await this.conversationModel.updateOne(
      {
        _id: conversationId,
      },
      {
        $set: {
          lastMessage:
            message.length > 200 ? `${message.substring(0, 200)}...` : message,
          lastMessageAt: new Date(),
        },
      },
    );
  }

  private getCurrentModel(provider: AIBotProvider) {
    return provider === 'deepseek'
      ? process.env.DEEPSEEK_MODEL || 'deepseek-flash'
      : process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  }
}
