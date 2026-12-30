import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomInt } from 'crypto';

import { UsersService } from '../users/users.service';
import { RegisterDto } from './dtos/register.dto';
import { LoginDto } from './dtos/login.dto';
import { comparePasswords, hashPassword } from 'src/helpers/bcrypt.helper';
import { ConfigService } from '@nestjs/config';
import { User, UserDocument } from 'src/users/entities/user.entity';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MailService } from 'src/common/mail/mail.service';
import {
  PendingRegistration,
  PendingRegistrationDocument,
} from './entities/pending-registration.entity';

const RESET_TTL_MS = 30 * 60 * 1000; // link đặt lại mật khẩu sống 30 phút
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_WAIT_MS = 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_RESENDS = 3;
const MAX_PENDING_PER_EMAIL = 5;
/** Đuôi .invalid không bao giờ là tên miền thật. Frontend dựa vào đuôi này để ẩn email khách. */
const GUEST_EMAIL_DOMAIN = 'guest.invalid';

const newCode = () => String(randomInt(1_000_000)).padStart(6, '0');
const isDuplicateKey = (e: unknown) => (e as { code?: number })?.code === 11000;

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
    @InjectModel(PendingRegistration.name)
    private readonly pendingModel: Model<PendingRegistrationDocument>,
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

  /** Bước 1: lưu đăng ký chờ và gửi mã 6 số. Chưa có User nào được tạo. */
  async register(data: RegisterDto) {
    const email = data.email.trim().toLowerCase();
    if (await this.userModel.exists(emailQuery(email))) {
      throw new BadRequestException('Email này đã được đăng ký');
    }
    const open = await this.pendingModel.countDocuments({
      email,
      expiresAt: { $gt: new Date() },
    });
    if (open >= MAX_PENDING_PER_EMAIL) {
      throw new HttpException(
        'Email này vừa yêu cầu quá nhiều mã, hãy thử lại sau ít phút',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = newCode();
    const pending = await this.pendingModel.create({
      registrationId: randomBytes(24).toString('hex'),
      email,
      name: data.name.trim(),
      password: await hashPassword(data.password),
      codeHash: sha256(code),
      lastSentAt: new Date(),
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    try {
      await this.sendCode(pending, code);
    } catch (e) {
      await this.pendingModel.deleteOne({ _id: pending._id });
      throw e;
    }
    return this.pendingInfo(pending);
  }

  async resendCode(registrationId: string) {
    const now = Date.now();
    const code = newCode();
    // Điều kiện nằm trong câu update để bấm liên tục cũng chỉ gửi một mail.
    // Không đặt lại attempts: gửi lại mã không cho thêm lượt đoán.
    const pending = await this.pendingModel.findOneAndUpdate(
      {
        registrationId,
        expiresAt: { $gt: new Date(now) },
        attempts: { $lt: MAX_CODE_ATTEMPTS },
        resends: { $lt: MAX_RESENDS },
        lastSentAt: { $lte: new Date(now - RESEND_WAIT_MS) },
      },
      {
        $set: {
          codeHash: sha256(code),
          lastSentAt: new Date(now),
          expiresAt: new Date(now + CODE_TTL_MS),
        },
        $inc: { resends: 1 },
      },
      { new: true },
    );
    if (!pending) {
      throw new BadRequestException(
        'Chưa thể gửi lại mã. Hãy chờ một phút, hoặc đăng ký lại từ đầu.',
      );
    }
    await this.sendCode(pending, code);
    return this.pendingInfo(pending);
  }

  /** Bước 2: đúng mã thì tạo tài khoản và đăng nhập luôn. */
  async verifyRegistration(registrationId: string, code: string) {
    // Trừ lượt trước khi so mã, để gửi song song cũng không vượt được giới hạn
    const pending = await this.pendingModel.findOneAndUpdate(
      {
        registrationId,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: MAX_CODE_ATTEMPTS },
      },
      { $inc: { attempts: 1 } },
      { new: true },
    );
    if (!pending) {
      throw new BadRequestException(
        'Mã đã hết hạn hoặc nhập sai quá nhiều lần, hãy đăng ký lại',
      );
    }
    if (pending.codeHash !== sha256(code)) {
      const left = MAX_CODE_ATTEMPTS - pending.attempts;
      throw new BadRequestException(
        left > 0
          ? `Mã xác minh không đúng, còn ${left} lần thử`
          : 'Bạn đã nhập sai quá nhiều lần, hãy đăng ký lại',
      );
    }

    const { email, name, password } = pending;
    if (await this.userModel.exists(emailQuery(email))) {
      throw new BadRequestException('Email này đã được đăng ký');
    }
    let user: UserDocument;
    try {
      user = await this.usersService.create({ email, name, password });
    } catch (e) {
      if (isDuplicateKey(e)) {
        throw new BadRequestException('Email này đã được đăng ký');
      }
      throw e;
    }
    await this.pendingModel.deleteMany({ email });
    return { user: user.toJSON(), ...this.issueTokens(user) };
  }

  /** Cùng mã thiết bị thì vào lại đúng tài khoản khách cũ, chưa có thì tạo mới. */
  async guestLogin(deviceId: string) {
    const guestDeviceHash = sha256(deviceId.toLowerCase());
    let user = await this.userModel.findOne({ guestDeviceHash });
    if (!user) {
      const tag = randomBytes(6).toString('hex');
      try {
        user = await this.usersService.create({
          name: `Khách ${tag.slice(0, 5).toUpperCase()}`,
          email: `guest-${tag}@${GUEST_EMAIL_DOMAIN}`,
          // Mật khẩu ngẫu nhiên không ai biết: khách không đăng nhập bằng email được
          password: await hashPassword(randomBytes(32).toString('hex')),
          isGuest: true,
          guestDeviceHash,
        });
      } catch (e) {
        // Hai request cùng lúc từ một máy: request kia đã tạo xong
        if (isDuplicateKey(e)) {
          user = await this.userModel.findOne({ guestDeviceHash });
        }
        if (!user) throw e;
      }
    }
    return { user: user.toJSON(), ...this.issueTokens(user) };
  }

  private pendingInfo(p: PendingRegistrationDocument) {
    return {
      registrationId: p.registrationId,
      email: p.email,
      resendAfter: RESEND_WAIT_MS / 1000,
    };
  }

  private async sendCode(p: PendingRegistrationDocument, code: string) {
    // Thiếu SMTP thì MailService chỉ in ra log: tiện khi dev, nhưng trên
    // production người dùng sẽ chờ một mail không bao giờ tới.
    if (!this.mail.enabled && process.env.NODE_ENV === 'production') {
      this.logger.error('Chưa cấu hình SMTP nên không thể gửi mã đăng ký');
      throw new ServiceUnavailableException(
        'Hệ thống chưa gửi được email, vui lòng thử lại sau',
      );
    }
    try {
      await this.mail.send(
        p.email,
        `${code} là mã xác minh Chat Zone của bạn`,
        `<p>Chào ${escapeHtml(p.name)},</p>
<p>Mã xác minh để tạo tài khoản Chat Zone:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p>
<p>Mã có hiệu lực trong 10 phút. Nếu bạn không đăng ký, hãy bỏ qua email này.</p>`,
        `Chào ${p.name},\n\nMã xác minh Chat Zone: ${code}\nMã có hiệu lực trong 10 phút.\n\nNếu bạn không đăng ký, hãy bỏ qua email này.`,
      );
    } catch (e) {
      this.logger.error(`Gửi mã đăng ký thất bại: ${String(e)}`);
      throw new ServiceUnavailableException(
        'Không gửi được email xác minh, hãy kiểm tra lại địa chỉ hoặc thử lại sau',
      );
    }
  }

  async login(data: LoginDto) {
    const user = await this.userModel
      .findOne(emailQuery(data.email))
      .select('+password')
      .exec();

    if (!user) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }

    const { password, ...userResponse } = user.toObject();

    const isMatch = await comparePasswords(data.password, password);

    if (!isMatch) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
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
    if (!user || user.isGuest) return generic;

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
