import { UserNotificationPreferences } from "./user-notification-preferences";
import type { UsersService } from "./users.service";

jest.mock("../notifications/templates", () => ({
  TEMPLATES: {
    "otp.signup": { category: "transactional" },
    "refill.reminder": { category: "transactional", preference: "refillReminders" },
    "journal.digest": { category: "marketing", preference: "journal" },
  },
}));

describe("UserNotificationPreferences", () => {
  const prefs = { refillReminders: false, backInStock: true, journal: true };
  const users = { notificationPrefs: jest.fn(async () => prefs) } as unknown as UsersService;
  const subject = new UserNotificationPreferences(users);

  it("follows the template's preference switch", async () => {
    await expect(subject.allows("u1", "refill.reminder")).resolves.toBe(false);
    await expect(subject.allows("u1", "journal.digest")).resolves.toBe(true);
  });

  it("always allows templates without a preference", async () => {
    await expect(subject.allows("u1", "otp.signup")).resolves.toBe(true);
  });
});
