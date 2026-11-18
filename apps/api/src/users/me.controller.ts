import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('me')
export class MeController {
  @UseGuards(JwtAuthGuard)
  @Get()
  me(@CurrentUser() user: AuthUser): AuthUser {
    return { id: user.id, email: user.email };
  }
}
