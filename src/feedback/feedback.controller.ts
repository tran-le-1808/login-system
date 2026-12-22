import { ThrottlerGuard } from '@nestjs/throttler';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import type { RequestWithUser } from 'src/auth/interfaces/request-with-user.interface';
import { FeedbackService } from './feedback.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

@Controller('feedback')
@UseGuards(ThrottlerGuard)
@UseGuards(JwtAuthGuard)
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(
    @Req() req: RequestWithUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.feedback.list(
      String(req.user._id),
      Number(page) || 1,
      Number(limit) || 20,
    );
  }

  @Post()
  create(@Req() req: RequestWithUser, @Body() dto: CreateFeedbackDto) {
    return this.feedback.create(String(req.user._id), dto);
  }

  @Post(':id/like')
  like(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.feedback.toggleLike(String(req.user._id), id);
  }

  @Delete(':id')
  remove(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.feedback.remove(String(req.user._id), id);
  }
}
