import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'src/users/entities/user.entity';
import {
  DauTriGateway,
  DuaXeGateway,
  DuoiHinhGateway,
  KeLacGateway,
  NoiChuGateway,
} from './party.games';

/** Các game nhóm online dùng chung khung party: Nối Chữ Bom, Đấu Trí Siêu Tốc, Ai Là Kẻ Lạc?, Đua Xe Đồ Chơi 3D, Đuổi Hình Bắt Chữ */
@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('JWT_SECRET'),
      }),
    }),
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
  ],
  providers: [
    NoiChuGateway,
    DauTriGateway,
    KeLacGateway,
    DuaXeGateway,
    DuoiHinhGateway,
  ],
})
export class PartyModule {}
