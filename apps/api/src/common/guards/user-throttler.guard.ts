import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limit per signed-in user (req.user.id from JwtStrategy) instead of per IP. Must run after
 * JwtAuthGuard so req.user is set; falls back to the IP otherwise.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const id = (req.user as { id?: string } | undefined)?.id;
    return id ? `user:${id}` : String(req.ip ?? 'unknown');
  }
}
