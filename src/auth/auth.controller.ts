import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

import { AuthService } from './auth.service';

import { JwtAuthGuard } from './guards/jwt-auth.guard';
import {
  RegisterDto,
  ResendCodeDto,
  VerifyRegistrationDto,
} from './dtos/register.dto';
import { GuestLoginDto } from './dtos/guest-login.dto';
import { LoginDto } from './dtos/login.dto';
import {
  ForgotPasswordDto,
  RefreshTokenDto,
  ResetPasswordDto,
} from './dtos/password-reset.dto';

const MIN = 60_000;

@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /** Bước 1: gửi mã về email, chưa tạo tài khoản */
  @Post('register')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * MIN } })
  register(@Body() body: RegisterDto) {
    return this.authService.register(body);
  }

  /** Bước 2: đúng mã thì mới tạo tài khoản */
  @Post('register/verify')
  @Throttle({ default: { limit: 15, ttl: 10 * MIN } })
  verifyRegistration(@Body() body: VerifyRegistrationDto) {
    return this.authService.verifyRegistration(body.registrationId, body.code);
  }

  @Post('register/resend')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 10 * MIN } })
  resendCode(@Body() body: ResendCodeDto) {
    return this.authService.resendCode(body.registrationId);
  }

  @Post('guest')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 10 * MIN } })
  guest(@Body() body: GuestLoginDto) {
    return this.authService.guestLogin(body.deviceId);
  }

  // 10 lần / 15 phút / IP — chặn dò mật khẩu
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 15 * MIN } })
  login(@Body() body: LoginDto) {
    return this.authService.login(body);
  }

  @Post('refresh-token')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: MIN } })
  refresh(@Body() body: RefreshTokenDto) {
    return this.authService.refresh(body.refreshToken);
  }

  @Post('forgot-password')
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 15 * MIN } })
  forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 15 * MIN } })
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.token, body.password);
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  profile(
    @Req()
    req: Request & {
      user: {
        _id: string;
      };
    },
  ) {
    return this.authService.getProfile(req.user?._id);
  }
}
