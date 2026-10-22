import { Injectable } from "@nestjs/common";
import type { NotificationPreferences } from "../notifications/notification-preferences";
import { TEMPLATES, type TemplateKey } from "../notifications/templates";
import { UsersService } from "./users.service";

/** Non-critical messages whose template names a preference are skipped when the user turned it off. */
@Injectable()
export class UserNotificationPreferences implements NotificationPreferences {
  constructor(private readonly users: UsersService) {}

  async allows(userId: string, template: string): Promise<boolean> {
    const pref = TEMPLATES[template as TemplateKey]?.preference;
    if (!pref) return true;
    return (await this.users.notificationPrefs(userId))[pref];
  }
}
