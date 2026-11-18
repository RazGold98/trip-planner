import { JwtService } from '@nestjs/jwt';
import { compare, hash, hashSync } from 'bcryptjs';
import { UserDocument } from '../users/user.schema';
import { UsersService } from '../users/users.service';
import { AuthTokenResponse, JwtPayload } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';

const DUMMY_HASH = hashSync('dummy-password-for-timing', 10);

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthTokenResponse> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await hash(dto.password, 10);

    let user: UserDocument;
    try {
      user = await this.usersService.create(dto.email, passwordHash);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }

    const payload: JwtPayload = { sub: user.id as string, email: user.email };
    return { accessToken: await this.jwtService.signAsync(payload) };
  }

  async login(dto: LoginDto): Promise<AuthTokenResponse> {
    const user = await this.usersService.findByEmail(dto.email);
    const isValid = await compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !isValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const payload: JwtPayload = { sub: user.id as string, email: user.email };
    return { accessToken: await this.jwtService.signAsync(payload) };
  }
}
