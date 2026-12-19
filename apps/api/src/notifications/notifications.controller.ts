import { Body, Controller, Delete, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import {
  updateNotificationSettingsSchema,
  type NotificationSettings,
  type TelegramLinkResponse,
  type UpdateNotificationSettingsInput,
} from '@sellerpulse/shared';
import { AuthGuard, CurrentUserId } from '../auth/auth.guard.js';
import { ZodValidationPipe } from '../core/zod-validation.pipe.js';
import { NotificationsService } from './notifications.service.js';

@Controller()
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('settings/notifications')
  settings(@CurrentUserId() userId: string): Promise<NotificationSettings> {
    return this.notifications.settings(userId);
  }

  @Patch('settings/notifications')
  update(
    @CurrentUserId() userId: string,
    @Body(new ZodValidationPipe(updateNotificationSettingsSchema))
    body: UpdateNotificationSettingsInput,
  ): Promise<NotificationSettings> {
    return this.notifications.update(userId, body);
  }

  @Post('telegram/link')
  @HttpCode(201)
  link(@CurrentUserId() userId: string): Promise<TelegramLinkResponse> {
    return this.notifications.createLink(userId);
  }

  @Delete('telegram/link')
  @HttpCode(204)
  unlink(@CurrentUserId() userId: string): Promise<void> {
    return this.notifications.unlink(userId);
  }
}
