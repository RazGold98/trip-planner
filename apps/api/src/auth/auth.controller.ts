import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { readAppConfig } from '../config/app.config';
import { AuthService } from './auth.service';
import { AuthTokenResponse } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

export const REGISTRATION_CLOSED_MESSAGE = 'Registration is closed';

/** Login and register are rate limited per IP (AUTH_RATE_LIMIT_PER_MINUTE, default 10). */
@Controller('auth')
@UseGuards(ThrottlerGuard)
@SkipThrottle({ destinations: true, descriptions: true, details: true, photos: true })
export class AuthController {
  private readonly allowRegistration: boolean;

  constructor(
    private readonly authService: AuthService,
    config: ConfigService,
  ) {
    this.allowRegistration = readAppConfig(config).allowRegistration;
  }

  @Post('register')
  register(@Body() dto: RegisterDto): Promise<AuthTokenResponse> {
    // ALLOW_REGISTRATION=false closes sign-up; existing users can still log in.
    if (!this.allowRegistration) {
      throw new ForbiddenException(REGISTRATION_CLOSED_MESSAGE);
    }
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto): Promise<AuthTokenResponse> {
    return this.authService.login(dto);
  }
}
