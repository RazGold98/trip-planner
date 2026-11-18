import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

/**
 * No MinLength here on purpose: a short wrong password should get the
 * same 401 as any other wrong password, not a 400 that reveals the policy.
 */
export class LoginDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}
