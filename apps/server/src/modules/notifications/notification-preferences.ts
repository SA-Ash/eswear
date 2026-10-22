import type { Channel } from "./notification.types";

/**
 * Decides whether a non-critical message may go to a user on a channel.
 * Implemented by UserNotificationPreferences (users module, `users.notificationPrefs`).
 */
export interface NotificationPreferences {
  allows(userId: string, template: string, channel: Channel): Promise<boolean>;
}

export const NOTIFICATION_PREFERENCES = Symbol("NOTIFICATION_PREFERENCES");
