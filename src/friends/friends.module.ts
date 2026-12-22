import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from 'src/users/entities/user.entity';
import { ChatModule } from 'src/chat/chat.module';
import { FriendRequest, FriendRequestSchema } from './friend-request.entity';
import { FriendsService } from './friends.service';
import { FriendsController } from './friends.controller';

/** Kết bạn: gửi / nhận / huỷ lời mời, danh sách bạn kèm trạng thái online */
@Module({
  imports: [
    ChatModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: FriendRequest.name, schema: FriendRequestSchema },
    ]),
  ],
  controllers: [FriendsController],
  providers: [FriendsService],
})
export class FriendsModule {}
