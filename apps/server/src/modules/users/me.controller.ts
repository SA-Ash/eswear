import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { createZodDto, ZodResponse } from "nestjs-zod";
import {
  ChangePasswordSchema,
  ContactOtpSendSchema,
  ContactVerifySchema,
  Msg91ContactSchema,
  DeleteAccountResultSchema,
  DeleteAccountSchema,
  FitUpdateSchema,
  type Me,
  MeSchema,
  NotificationPrefsUpdateSchema,
  OtpSendResponseSchema,
  ProfileUpdateSchema,
} from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { AuthService } from "../auth/auth.service";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { SessionsService } from "../auth/sessions.service";
import { AvatarService } from "../uploads/avatar.service";
import { PrivacyService } from "./privacy.service";
import { UsersService } from "./users.service";

class MeDto extends createZodDto(MeSchema) {}
class ProfileUpdateDto extends createZodDto(ProfileUpdateSchema) {}
class FitUpdateDto extends createZodDto(FitUpdateSchema) {}
class NotificationPrefsUpdateDto extends createZodDto(NotificationPrefsUpdateSchema) {}
class ChangePasswordDto extends createZodDto(ChangePasswordSchema) {}
class ContactOtpSendDto extends createZodDto(ContactOtpSendSchema) {}
class ContactVerifyDto extends createZodDto(ContactVerifySchema) {}
class Msg91ContactDto extends createZodDto(Msg91ContactSchema) {}
class OtpSendResponseDto extends createZodDto(OtpSendResponseSchema) {}
class DeleteAccountDto extends createZodDto(DeleteAccountSchema) {}
class DeleteAccountResultDto extends createZodDto(DeleteAccountResultSchema) {}

@ApiTags("me")
@ApiCookieAuth("es_at")
@Controller("me")
@UseGuards(SessionGuard)
export class MeController {
  constructor(
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly avatars: AvatarService,
    private readonly privacy: PrivacyService,
    private readonly sessions: SessionsService,
  ) {}

  /** The signed-in user: header (name, initials), account pages, fit, preferences. */
  @Get()
  @ZodResponse({ type: MeDto })
  async me(@CurrentUser() user: AuthUser): Promise<Me> {
    return this.users.toMe(await this.users.getById(user.id));
  }

  /**
   * Name, date of birth, email (phone sign-ups without a verified email) and
   * avatar. A new `avatarKey` is processed in the background; `avatarUrl`
   * changes once it's ready (a few seconds).
   */
  @Patch("profile")
  // Can change the email and the avatar.
  @RateLimit({ key: "user", limit: 20, windowSec: 3600, name: "profile-update" })
  @ZodResponse({ type: MeDto })
  async updateProfile(@CurrentUser() user: AuthUser, @Body() body: ProfileUpdateDto): Promise<Me> {
    const { avatarKey, ...fields } = body;
    let record = await this.users.updateProfile(user.id, fields);
    if (avatarKey !== undefined) {
      await this.avatars.set(user.id, avatarKey);
      record = await this.users.getById(user.id);
    }
    return this.users.toMe(record);
  }

  /** Size, inseam and where the phone is carried (A5b); `null` clears a field. */
  @Patch("fit")
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "fit-update" })
  @ZodResponse({ type: MeDto })
  async updateFit(@CurrentUser() user: AuthUser, @Body() body: FitUpdateDto): Promise<Me> {
    return this.users.toMe(await this.users.updateFit(user.id, body));
  }

  @Patch("notification-prefs")
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "prefs-update" })
  @ZodResponse({ type: MeDto })
  async updatePrefs(@CurrentUser() user: AuthUser, @Body() body: NotificationPrefsUpdateDto): Promise<Me> {
    return this.users.toMe(await this.users.updateNotificationPrefs(user.id, body));
  }

  /** Checkout: send a code to a mobile number / email the account doesn't have yet. */
  @Post("contact/otp")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 10, windowSec: 3600, name: "contact-otp" })
  @ZodResponse({ type: OtpSendResponseDto })
  sendContactOtp(@CurrentUser() user: AuthUser, @Body() body: ContactOtpSendDto) {
    return this.auth.sendContactOtp(user.id, body.target, body.via);
  }

  /** The code from `contact/otp`: saves the email / mobile number on the account, verified. */
  @Post("contact/verify")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 20, windowSec: 3600, name: "contact-verify" })
  @ZodResponse({ type: MeDto })
  async verifyContact(@CurrentUser() user: AuthUser, @Body() body: ContactVerifyDto): Promise<Me> {
    return this.users.toMe(await this.auth.verifyContact(user.id, body.target, body.code));
  }

  /** Checkout, MSG91 OTP Widget: saves the mobile number MSG91 verified on the account. */
  @Post("contact/msg91")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 20, windowSec: 3600, name: "contact-verify" })
  @ZodResponse({ type: MeDto })
  async verifyContactMsg91(@CurrentUser() user: AuthUser, @Body() body: Msg91ContactDto): Promise<Me> {
    return this.users.toMe(await this.auth.verifyContactWithMsg91(user.id, body.accessToken));
  }

  /** Changes (or, for Google-only accounts, sets) the password. Other devices are logged out. */
  @Post("password")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @RateLimit({ key: "user", limit: 5, windowSec: 15 * 60, name: "change-password" })
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.changePassword(user, body.currentPassword, body.newPassword, req, res);
  }

  /** DPDP: a JSON copy of everything we hold about the account. */
  @Get("export")
  @Header("Content-Type", "application/json; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="swear-my-data.json"')
  @Header("Cache-Control", "no-store")
  @RateLimit({ key: "user", limit: 5, windowSec: 3600, name: "data-export" })
  exportData(@CurrentUser() user: AuthUser) {
    return this.privacy.export(user.id);
  }

  /**
   * DPDP: deletes the account. `{ confirm: "DELETE" }`, plus `password` when
   * the account has one. 409 ACCOUNT_DELETE_BLOCKED while an order is on its
   * way or a return is open. Signs out everywhere.
   */
  @Delete()
  @RateLimit({ key: "user", limit: 5, windowSec: 15 * 60, name: "delete-account" })
  @ZodResponse({ type: DeleteAccountResultDto })
  async deleteAccount(
    @CurrentUser() user: AuthUser,
    @Body() body: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.privacy.delete(user.id, body.password);
    this.sessions.clearCookies(res);
    return { deleted: true as const };
  }
}
