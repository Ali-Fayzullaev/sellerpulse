import { Controller, Get, Inject, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { PrismaClient } from '@sellerpulse/db';
import type { MeResponse } from '@sellerpulse/shared';
import { PRISMA } from '../core/tokens.js';
import { AuthGuard, CurrentUserId } from './auth.guard.js';

@Controller('me')
@UseGuards(AuthGuard)
export class MeController {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  @Get()
  async me(@CurrentUserId() userId: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, timezone: true },
    });
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
