import { IsUUID } from 'class-validator';

export class GuestLoginDto {
  /** UUID ngẫu nhiên trình duyệt tự sinh và giữ trong localStorage */
  @IsUUID('4')
  deviceId: string;
}
