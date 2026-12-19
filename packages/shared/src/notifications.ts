import { z } from 'zod';
import { isValidTimezone } from './quiet-hours.js';

export const timezoneSchema = z
  .string()
  .trim()
  .max(64)
  .refine(isValidTimezone, 'Неизвестный часовой пояс');

export const notificationSettingsSchema = z.object({
  telegram: z.object({
    linked: z.boolean(),
    username: z.string().nullable(),
    firstName: z.string().nullable(),
    linkedAt: z.string().nullable(),
  }),
  notifyNewOrders: z.boolean(),
  notifyLowStock: z.boolean(),
  notifyBadReviews: z.boolean(),
  timezone: z.string(),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

/** Partial update: only the fields that are sent change. */
export const updateNotificationSettingsSchema = z
  .object({
    notifyNewOrders: z.boolean(),
    notifyLowStock: z.boolean(),
    notifyBadReviews: z.boolean(),
    timezone: timezoneSchema,
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Нечего менять');
export type UpdateNotificationSettingsInput = z.infer<typeof updateNotificationSettingsSchema>;

export const telegramLinkResponseSchema = z.object({
  /** Deep link: opens the bot with a one-time start parameter. */
  url: z.string(),
  expiresAt: z.string(),
});
export type TelegramLinkResponse = z.infer<typeof telegramLinkResponseSchema>;
