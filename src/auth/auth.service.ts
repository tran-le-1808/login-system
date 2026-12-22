import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';

import { UsersService } from '../users/users.service';
import { RegisterDto } from './dtos/register.dto';
import { LoginDto } from './dtos/login.dto';
import { comparePasswords, hashPassword } from 'src/helpers/bcrypt.helper';
import { ConfigService } from '@nestjs/config';
import { User, UserDocument } from 'src/users/entities/user.entity';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MailService } from 'src/common/mail/mail.service';

const RESET_TTL_MS = 30 * 60 * 1000; // link đặt lại mật khẩu sống 30 phút

/** Khớp email chính xác nhưng không phân biệt hoa thường (tài khoản cũ có thể lưu chữ hoa) */
const emailQuery = (email: string) => ({
  email: new RegExp(
    `^${email.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
    'i',
  ),
});

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mail: MailService,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
  ) {}

  private issueTokens(user: { _id: unknown; email: string }) {
    const payload = { sub: String(user._id), email: user.email };
    const token = this.jwtService.sign(payload);
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      expiresIn: '30d',
    });
    return { token, refreshToken };
  }

  async register(data: RegisterDto) {
    const email = data.email.trim().toLowerCase();
    const existingUser = await this.userModel.exists(emailQuery(email));

    if (existingUser) {
      throw new BadRequestException('Email already exists');
    }

    const hashedPassword = await hashPassword(data.password);

    const user = await this.usersService.create({
      ...data,
      email,
      password: hashedPassword,
    });

    return {
      user: user.toJSON(),
      ...this.issueTokens(user),
    };
  }

  async login(data: LoginDto) {
    const user = await this.userModel
      .findOne(emailQuery(data.email))
      .select('+password')
      .exec();

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const { password, ...userResponse } = user.toObject();

    const isMatch = await comparePasswords(data.password, password);

    if (!isMatch) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return {
      user: userResponse,
      ...this.issueTokens(user),
    };
  }

  /** Đổi refresh token (30 ngày) lấy access token mới. Trả về đúng dạng frontend mong đợi. */
  async refresh(refreshToken: string) {
    let payload: { sub: string; email: string; iat?: number };
    try {
      payload = await this.jwtService.verifyAsync(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh token không hợp lệ');
    }
    const user = await this.userModel
      .findById(payload.sub)
      .select('_id email passwordChangedAt')
      .lean();
    if (!user) throw new UnauthorizedException('Refresh token không hợp lệ');
    // Đổi mật khẩu thì mọi refresh token cũ hết hiệu lực
    if (
      user.passwordChangedAt &&
      (payload.iat ?? 0) <
        Math.floor(new Date(user.passwordChangedAt).getTime() / 1000)
    ) {
      throw new UnauthorizedException('Phiên đã hết hạn, hãy đăng nhập lại');
    }
    const { token, refreshToken: next } = this.issueTokens(user);
    return { accessToken: token, refreshToken: next };
  }

  /** Luôn trả cùng một câu, kể cả khi email không tồn tại (không để lộ ai có tài khoản). */
  async forgotPassword(emailRaw: string) {
    const generic = {
      message:
        'Nếu email này đã đăng ký, chúng tôi đã gửi link đặt lại mật khẩu. Hãy kiểm tra hộp thư (cả mục Spam).',
    };
    const user = await this.userModel.findOne(emailQuery(emailRaw));
    if (!user) return generic;

    const token = randomBytes(32).toString('hex');
    user.resetPasswordTokenHash = sha256(token);
    user.resetPasswordExpires = new Date(Date.now() + RESET_TTL_MS);
    await user.save();

    const webUrl = (
      this.configService.get<string>('WEB_URL') ?? 'http://localhost:3001'
    ).replace(/\/$/, '');
    const link = `${webUrl}/reset-password?token=${token}`;
    const name = escapeHtml(user.name ?? '');

    try {
      await this.mail.send(
        user.email,
        'Đặt lại mật khẩu Chat Zone',
        `<p>Chào ${name},</p>
<p>Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu cho tài khoản Chat Zone.</p>
<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none">Đặt lại mật khẩu</a></p>
<p>Link có hiệu lực trong 30 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>`,
        `Chào ${user.name},\n\nMở link sau để đặt lại mật khẩu (hiệu lực 30 phút):\n${link}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.`,
      );
    } catch (e) {
      this.logger.error(`Gửi mail đặt lại mật khẩu thất bại: ${String(e)}`);
    }
    return generic;
  }

  async resetPassword(token: string, newPassword: string) {
    const user = await this.userModel.findOne({
      resetPasswordTokenHash: sha256(token),
      resetPasswordExpires: { $gt: new Date() },
    });
    if (!user) {
      throw new BadRequestException(
        'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
      );
    }
    user.password = await hashPassword(newPassword);
    user.passwordChangedAt = new Date();
    user.resetPasswordTokenHash = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();
    return { message: 'Đặt lại mật khẩu thành công, hãy đăng nhập lại' };
  }

  async getProfile(id: string): Promise<UserDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.userModel.findById(id).exec();
  }
}
