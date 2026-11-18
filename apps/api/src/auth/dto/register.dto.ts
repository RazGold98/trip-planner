import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  // bcrypt only uses the first 72 bytes; reject longer passwords instead of silently truncating.
  @MaxLength(72)
  password: string;
}
