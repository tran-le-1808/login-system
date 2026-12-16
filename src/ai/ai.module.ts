// src/ai/ai.module.ts

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { AIController } from './ai.controller';
import { AIGateway } from './ai.gateway';
import { AIService } from './ai.service';

import { DeepSeekProvider } from './providers/deepseek.provider';
import { GeminiProvider } from './providers/gemini.provider';

import { AIProvider } from './providers/ai.provider';
import type { AIBotProvider } from './schemas/ai-message.schema';
import {
  Conversation,
  ConversationSchema,
} from 'src/chat/entities/conversation.entity';
import { Message, MessageSchema } from 'src/chat/entities/message.entity';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],

      inject: [ConfigService],

      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),

        signOptions: {
          expiresIn: '1d',
        },
      }),
    }),
    MongooseModule.forFeature([
      {
        name: Conversation.name,
        schema: ConversationSchema,
      },
      {
        name: Message.name,
        schema: MessageSchema,
      },
    ]),
  ],

  controllers: [AIController],

  providers: [
    AIGateway,
    AIService,

    GeminiProvider,
    DeepSeekProvider,

    {
      provide: 'AI_PROVIDERS',
      inject: [GeminiProvider, DeepSeekProvider],

      useFactory: (
        gemini: GeminiProvider,
        deepseek: DeepSeekProvider,
      ): Record<AIBotProvider, AIProvider> => ({ gemini, deepseek }),
    },
  ],

  exports: [AIService],
})
export class AIModule {}
