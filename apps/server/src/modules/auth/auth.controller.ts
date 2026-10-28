import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res } from "@nestjs/common";
import { ApiNoContentResponse, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { createZodDto, ZodResponse } from "nestjs-zod";
import {
  type AuthResponse,
  AuthResponseSchema,
  ForgotPasswordSchema,
  GoogleLoginSchema,
  LoginSchema,
  LoginOtpSchema,
  Msg91LoginSchema,
  OtpSendResponseSchema,
  OtpSendSchema,
  OtpVerifyResponseSchema,
  OtpVerifySchema,
  ResetPasswordSchema,
  SignupSchema,
} from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { AuthService, toAuthUser } from "./auth.service";
import { SessionsService } from "./sessions.service";

class OtpSendDto extends createZodDto(OtpSendSchema) {}
class OtpSendResponseDto extends createZodDto(OtpSendResponseSchema) {}
class OtpVerifyDto extends createZodDto(OtpVerifySchema) {}
class OtpVerifyResponseDto extends createZodDto(OtpVerifyResponseSchema) {}
class SignupDto extends createZodDto(SignupSchema) {}
class LoginDto extends createZodDto(LoginSchema) {}
class LoginOtpDto extends createZodDto(LoginOtpSchema) {}
class Msg91LoginDto extends createZodDto(Msg91LoginSchema) {}
class GoogleLoginDto extends createZodDto(GoogleLoginSchema) {}
class ForgotPasswordDto extends createZodDto(ForgotPasswordSchema) {}
class ResetPasswordDto extends createZodDto(ResetPasswordSchema) {}
class AuthResponseDto extends createZodDto(AuthResponseSchema) {}

const HOUR = 3600;

/**
 * Sign-up, log-in, password reset and sessions. Successful logins set
 * httpOnly cookies `es_at` (15 min access) and `es_rt` (refresh, rotated).
 * Per-target limits (OTP sends, password attempts) live in the services so
 * they apply to the normalized email/phone.
 */
@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  /** Sends a 6-digit code by email, SMS or WhatsApp (sign-up A1/A2, reset A8). */
  @Post("otp/send")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 20, windowSec: HOUR, name: "otp-send" })
  @ZodResponse({ type: OtpSendResponseDto })
  sendOtp(@Body() body: OtpSendDto) {
    return this.auth.sendOtp(body.purpose, body.target, body.via);
  }

  /** Checks the code; returns a single-use token for /signup or /password/reset. */
  @Post("otp/verify")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: HOUR, name: "otp-verify" })
  @ZodResponse({ type: OtpVerifyResponseDto })
  verifyOtp(@Body() body: OtpVerifyDto) {
    return this.auth.verifyOtp(body.purpose, body.target, body.code);
  }

  /** Creates the account (after OTP) and logs in. */
  @Post("signup")
  @RateLimit({ key: "ip", limit: 10, windowSec: HOUR, name: "signup" })
  @ZodResponse({ status: HttpStatus.CREATED, type: AuthResponseDto })
  async signup(
    @Body() body: SignupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.auth.signup(body);
    await this.sessions.start(toAuthUser(result.user), body.keepLoggedIn, req, res);
    return this.auth.response(result);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: 15 * 60, name: "login" })
  @ZodResponse({ type: AuthResponseDto })
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.auth.login(body.identifier, body.password);
    await this.sessions.start(toAuthUser(result.user), body.keepLoggedIn, req, res);
    return this.auth.response(result);
  }

  /** Passwordless: log in with the code sent to the account's phone / email (otp/send, purpose "login"). */
  @Post("login/otp")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: 15 * 60, name: "login" })
  @ZodResponse({ type: AuthResponseDto })
  async loginWithOtp(
    @Body() body: LoginOtpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.auth.loginWithOtp(body.target, body.code);
    await this.sessions.start(toAuthUser(result.user), body.keepLoggedIn, req, res);
    return this.auth.response(result);
  }

  /** MSG91 OTP Widget: log in (or sign up) the number MSG91 verified. `isNew` → onboarding. */
  @Post("msg91")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: 15 * 60, name: "login" })
  @ZodResponse({ type: AuthResponseDto })
  async loginWithMsg91(
    @Body() body: Msg91LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.auth.loginWithMsg91(body.accessToken);
    await this.sessions.start(toAuthUser(result.user), body.keepLoggedIn, req, res);
    return this.auth.response(result);
  }

  /** "Continue with Google": a Google Identity Services ID token. Creates or links the account. */
  @Post("google")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: 15 * 60, name: "login" })
  @ZodResponse({ type: AuthResponseDto })
  async google(
    @Body() body: GoogleLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const result = await this.auth.google(body.idToken);
    await this.sessions.start(toAuthUser(result.user), body.keepLoggedIn, req, res);
    return this.auth.response(result);
  }

  /** Same as otp/send with purpose `reset`; always succeeds for a well-formed target. */
  @Post("password/forgot")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 20, windowSec: HOUR, name: "otp-send" })
  @ZodResponse({ type: OtpSendResponseDto })
  forgot(@Body() body: ForgotPasswordDto) {
    return this.auth.sendOtp("reset", body.target, body.via);
  }

  /** Sets a new password and logs out every device. Log in again afterwards. */
  @Post("password/reset")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @RateLimit({ key: "ip", limit: 10, windowSec: HOUR, name: "password-reset" })
  async reset(@Body() body: ResetPasswordDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    const userId = await this.auth.resetPassword(body.resetToken, body.password);
    await this.sessions.revokeAll(userId);
    this.sessions.clearCookies(res);
  }

  /** Rotates the refresh cookie and issues a new access cookie. Call on 401 SESSION_EXPIRED. */
  @Post("refresh")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @RateLimit({ key: "ip", limit: 120, windowSec: 15 * 60, name: "refresh" })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.refresh(req, res, (id) => this.auth.loadAuthUser(id));
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.logout(req, res);
  }
}
