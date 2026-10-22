import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { NOTIFICATION_PREFERENCES } from "../notifications/notification-preferences";
import { AddressesService } from "./addresses.service";
import { UserNotificationPreferences } from "./user-notification-preferences";
import { User, UserSchema } from "./user.schema";
import { UsersService } from "./users.service";

/**
 * User data, shared by the API and the worker (imported by CoreModule).
 * HTTP routes live in MeModule.
 */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: User.name, schema: UserSchema }])],
  providers: [
    UsersService,
    AddressesService,
    UserNotificationPreferences,
    { provide: NOTIFICATION_PREFERENCES, useExisting: UserNotificationPreferences },
  ],
  exports: [UsersService, AddressesService, NOTIFICATION_PREFERENCES],
})
export class UsersModule {}
