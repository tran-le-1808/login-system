import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password: string;
}

export class ResendCodeDto {
  @Matches(/^[a-f0-9]{48}$/)
  registrationId: string;
}

export class VerifyRegistrationDto extends ResendCodeDto {
  @Matches(/^\d{6}$/, { message: 'Mã xác minh gồm 6 chữ số' })
  code: string;
}
