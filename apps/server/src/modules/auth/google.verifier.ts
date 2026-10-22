import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";

export interface GoogleIdentity {
  sub: string;
  email?: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
}

export interface GoogleVerifier {
  /** Verifies a Google Identity Services ID token (signature, audience, expiry). */
  verify(idToken: string): Promise<GoogleIdentity>;
}

export const GOOGLE_VERIFIER = Symbol("GOOGLE_VERIFIER");

@Injectable()
export class GoogleIdTokenVerifier implements GoogleVerifier {
  private readonly client = new OAuth2Client();

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async verify(idToken: string): Promise<GoogleIdentity> {
    const audience = this.cfg.GOOGLE_OAUTH_CLIENT_ID;
    if (!audience) {
      throw new AppException(
        ErrorCode.SERVICE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        "Google sign-in isn't set up yet",
      );
    }
    let payload;
    try {
      payload = (await this.client.verifyIdToken({ idToken, audience })).getPayload();
    } catch {
      payload = undefined;
    }
    if (!payload?.sub) {
      throw new AppException(
        ErrorCode.GOOGLE_TOKEN_INVALID,
        HttpStatus.UNAUTHORIZED,
        "Google sign-in failed. Try again.",
      );
    }
    return {
      sub: payload.sub,
      email: payload.email?.toLowerCase(),
      emailVerified: payload.email_verified === true,
      firstName: payload.given_name ?? "",
      lastName: payload.family_name ?? "",
    };
  }
}
