import { MiddlewareConsumer, Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UsersModule } from './users/users.module';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerMiddleware } from './middleware/logger/logger.middleware';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ThrottlerModule } from '@nestjs/throttler';

import { join } from 'path';
import { AIModule } from './ai/ai.module';
import { MonopolyModule } from './monopoly/monopoly.module';
import { BilliardModule } from './billiard/billiard.module';
import { PoolModule } from './pool/pool.module';
import { CaroModule } from './caro/caro.module';
import { PrisonModule } from './prison/prison.module';
import { XiangqiModule } from './xiangqi/xiangqi.module';
import { ChessModule } from './chess/chess.module';
import { GiuthanhModule } from './giuthanh/giuthanh.module';
import { TienLenModule } from './tienlen/tienlen.module';
import { SacMauModule } from './sacmau/sacmau.module';
import { PhaoTetModule } from './phaotet/phaotet.module';
import { LotoModule } from './loto/loto.module';
import { PokerModule } from './poker/poker.module';
import { CaNguaModule } from './cangua/cangua.module';
import { MaSoiModule } from './masoi/masoi.module';
import { VeDoanModule } from './vedoan/vedoan.module';
import { FeedbackModule } from './feedback/feedback.module';
import { PartyModule } from './party/party.module';
import { CallModule } from './call/call.module';
import { FriendsModule } from './friends/friends.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Mặc định 120 request / phút / IP cho controller nào gắn ThrottlerGuard;
    // từng route có thể siết chặt hơn bằng @Throttle (xem auth.controller)
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
      errorMessage: 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút',
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        uri: config.get<string>('MONGODB_URI'),
      }),
      inject: [ConfigService],
    }),
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'uploads'),

      serveRoot: '/uploads',
    }),
    UsersModule,
    AuthModule,
    ChatModule,
    AIModule,
    MonopolyModule,
    BilliardModule,
    PoolModule,
    CaroModule,
    PrisonModule,
    XiangqiModule,
    ChessModule,
    GiuthanhModule,
    TienLenModule,
    SacMauModule,
    PhaoTetModule,
    LotoModule,
    PokerModule,
    CaNguaModule,
    MaSoiModule,
    VeDoanModule,
    PartyModule,
    CallModule,
    FriendsModule,
    FeedbackModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LoggerMiddleware).forRoutes('*');
  }
}
