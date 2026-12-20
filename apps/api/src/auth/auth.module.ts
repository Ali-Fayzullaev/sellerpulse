import { Module } from '@nestjs/common';
import { AccessTokenService } from './access-token.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { MeController } from './me.controller.js';
import { PasswordService } from './password.service.js';

@Module({
  controllers: [AuthController, MeController],
  providers: [AuthService, AccessTokenService, PasswordService, AuthGuard],
  exports: [AccessTokenService, AuthGuard, PasswordService],
})
export class AuthModule {}
