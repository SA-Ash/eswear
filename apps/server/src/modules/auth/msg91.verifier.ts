import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { ErrorCode, parseTarget } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";

export interface Msg91Verifier {
  /**
   * Confirms an MSG91 OTP Widget access token with MSG91 and returns the
   * mobile number it proves (E.164). Throws if MSG91 doesn't confirm it.
   */
  verify(accessToken: string): Promise<{ phone: string }>;
}

export const MSG91_VERIFIER = Symbol("MSG91_VERIFIER");

const VERIFY_URL = "https://control.msg91.com/api/v5/widget/verifyAccessToken";

/**
 * MSG91 OTP Widget, server side: the browser verifies the code with MSG91 and
 * gets an access token; we confirm it here with the (secret) auth key. The
 * number logged in is the one MSG91 returns, never one the browser sends.
 */
@Injectable()
export class Msg91WidgetVerifier implements Msg91Verifier {
  private readonly logger = new Logger(Msg91WidgetVerifier.name);

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async verify(accessToken: string): Promise<{ phone: string }> {
    if (!this.cfg.MSG91_AUTH_KEY) {
      throw new AppException(
        ErrorCode.SERVICE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        "SMS sign-in isn't set up yet",
      );
    }
    let body: Record<string, unknown>;
    try {
      const res = await fetch(VERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({ authkey: this.cfg.MSG91_AUTH_KEY, "access-token": accessToken }),
        signal: AbortSignal.timeout(10_000),
      });
      body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    } catch (err) {
      this.logger.error({ err }, "MSG91 verifyAccessToken unreachable");
      throw new AppException(
        ErrorCode.SERVICE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        "Couldn't verify the code right now. Try again.",
      );
    }
    // MSG91 can answer HTTP 200 with an error body: judge by the body.
    const ok = body.type === "success" || body.status === "success" || body.success === true;
    const phone = ok ? phoneIn(body) : null;
    if (!phone) {
      // Field names only (no token / values) to adapt to MSG91's shape if needed.
      this.logger.warn(
        {
          keys: Object.keys(body),
          type: body.type,
          code: body.code,
          dataKeys: isObj(body.data) ? Object.keys(body.data) : undefined,
        },
        ok ? "MSG91 verified the token but returned no mobile number" : "MSG91 rejected the access token",
      );
      throw new AppException(
        ErrorCode.OTP_INVALID,
        HttpStatus.BAD_REQUEST,
        "That code couldn't be verified. Request a new one.",
      );
    }
    return { phone };
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** The verified identifier, wherever MSG91 puts it (message / data.* / top level). */
function phoneIn(body: Record<string, unknown>): string | null {
  const data = isObj(body.data) ? body.data : {};
  const candidates = [body.message, body.identifier, body.mobile, data.identifier, data.mobile, data.message];
  for (const c of candidates) {
    if (typeof c !== "string" && typeof c !== "number") continue;
    const t = parseTarget(String(c).replace(/^(\d{12})$/, "+$1"));
    if (t?.kind === "phone") return t.value;
  }
  return null;
}
