import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

@Schema({
  timestamps: true,
})
export class User {
  @Prop({
    required: true,
  })
  name!: string;

  @Prop({
    required: true,
    unique: true,
  })
  email!: string;

  /** select:false — không bao giờ trả về trừ khi gọi .select('+password') */
  @Prop({
    required: true,
    select: false,
  })
  password!: string;

  @Prop({
    required: false,
  })
  avatar?: string;

  /** Tài khoản khách: không có email thật, vào lại bằng mã thiết bị */
  @Prop({ default: false })
  isGuest!: boolean;

  /** sha256 của mã thiết bị (mã gốc chỉ nằm trong localStorage của khách) */
  @Prop({ select: false, unique: true, sparse: true })
  guestDeviceHash?: string;

  /** sha256 của token đặt lại mật khẩu (không lưu token gốc) */
  @Prop({ select: false })
  resetPasswordTokenHash?: string;

  @Prop({ select: false })
  resetPasswordExpires?: Date;

  /** Lần đổi/đặt lại mật khẩu gần nhất — refresh token cấp trước mốc này bị từ chối */
  @Prop()
  passwordChangedAt?: Date;

  /** Danh sách bạn bè (hai chiều: A có B thì B có A) */
  @Prop({ type: [{ type: Types.ObjectId, ref: 'User' }], default: [] })
  friends!: Types.ObjectId[];
}

export const UserSchema = SchemaFactory.createForClass(User);

// Phòng hờ: dù document nào lỡ chọn password / token thì toJSON cũng không lộ ra
UserSchema.set('toJSON', {
  transform: (_doc, ret) => {
    const r = ret as Partial<User>;
    delete r.password;
    delete r.resetPasswordTokenHash;
    delete r.resetPasswordExpires;
    delete r.guestDeviceHash;
    return r;
  },
});
