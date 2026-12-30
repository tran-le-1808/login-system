import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PendingRegistrationDocument = HydratedDocument<PendingRegistration>;

/**
 * Đăng ký đang chờ xác minh email. CHƯA phải tài khoản: chỉ khi nhập đúng mã
 * thì mới tạo User. Hết hạn thì MongoDB tự xoá.
 */
@Schema({ timestamps: true })
export class PendingRegistration {
  /**
   * Mã phiên đăng ký, chỉ trình duyệt đã điền form biết. Mã trong mail chỉ dùng được
   * với đúng phiên này, nên người khác không thể chen mật khẩu của họ vào email của bạn.
   */
  @Prop({ required: true, unique: true })
  registrationId!: string;

  @Prop({ required: true, index: true })
  email!: string;

  @Prop({ required: true })
  name!: string;

  /** Đã băm bcrypt */
  @Prop({ required: true })
  password!: string;

  @Prop({ required: true })
  codeHash!: string;

  @Prop({ default: 0 })
  attempts!: number;

  @Prop({ default: 0 })
  resends!: number;

  @Prop({ required: true })
  lastSentAt!: Date;

  @Prop({ required: true, expires: 0 })
  expiresAt!: Date;
}

export const PendingRegistrationSchema =
  SchemaFactory.createForClass(PendingRegistration);
