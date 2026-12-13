import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'src/users/entities/user.entity';
import {
  Conversation,
  ConversationSchema,
} from 'src/chat/entities/conversation.entity';
import { ChatModule } from 'src/chat/chat.module';
import { CallGateway } from './call.gateway';
import { CallService } from './call.service';

/** Gọi thoại / gọi video trong hội thoại (WebRTC, máy chủ chuyển tín hiệu) */
@Module({
  imports: [
    ChatModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
      }),
    }),
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Conversation.name, schema: ConversationSchema },
    ]),
  ],
  providers: [CallGateway, CallService],
})
export class CallModule {}
