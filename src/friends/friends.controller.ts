import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IsMongoId } from 'class-validator';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import type { RequestWithUser } from 'src/auth/interfaces/request-with-user.interface';
import { FriendsService } from './friends.service';

class SendFriendRequestDto {
  @IsMongoId()
  userId: string;
}

@Controller('friends')
@UseGuards(JwtAuthGuard, ThrottlerGuard)
export class FriendsController {
  constructor(private readonly friends: FriendsService) {}

  @Get()
  list(@Req() req: RequestWithUser) {
    return this.friends.listFriends(String(req.user._id));
  }

  @Get('requests')
  requests(@Req() req: RequestWithUser) {
    return this.friends.listRequests(String(req.user._id));
  }

  @Get('status/:userId')
  status(@Req() req: RequestWithUser, @Param('userId') userId: string) {
    return this.friends.status(String(req.user._id), userId);
  }

  @Post('requests')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  send(@Req() req: RequestWithUser, @Body() body: SendFriendRequestDto) {
    return this.friends.sendRequest(String(req.user._id), body.userId);
  }

  @Post('requests/:id/accept')
  accept(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.friends.accept(String(req.user._id), id);
  }

  @Delete('requests/:id')
  remove(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.friends.removeRequest(String(req.user._id), id);
  }

  @Delete(':userId')
  unfriend(@Req() req: RequestWithUser, @Param('userId') userId: string) {
    return this.friends.unfriend(String(req.user._id), userId);
  }
}
