import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { ZodValidationException } from "nestjs-zod";
import { ZodError } from "zod";
import { type ApiError, ErrorCode } from "@eswear/shared";
import { captureError } from "../../infra/observability/sentry";
import { AppException } from "./app.exception";

const STATUS_CODES: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: ErrorCode.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ErrorCode.NOT_FOUND,
  [HttpStatus.CONFLICT]: ErrorCode.CONFLICT,
  [HttpStatus.PAYLOAD_TOO_LARGE]: ErrorCode.PAYLOAD_TOO_LARGE,
  [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RATE_LIMITED,
  [HttpStatus.SERVICE_UNAVAILABLE]: ErrorCode.SERVICE_UNAVAILABLE,
};

/** Zod issues → `{ "address.pin": "Invalid PIN" }`. */
export function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    fields[key] ??= issue.message;
  }
  return fields;
}

/** Converts anything thrown into the API error shape `{ code, message, fields? }`. */
export function toApiError(exception: unknown): { status: number; body: ApiError } {
  if (exception instanceof AppException) {
    return { status: exception.getStatus(), body: exception.getResponse() as ApiError };
  }
  if (exception instanceof ZodValidationException) {
    const zodError = exception.getZodError();
    return {
      status: HttpStatus.BAD_REQUEST,
      body: {
        code: ErrorCode.VALIDATION_FAILED,
        message: "Some fields are invalid",
        ...(zodError instanceof ZodError ? { fields: zodFields(zodError) } : {}),
      },
    };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const res = exception.getResponse();
    const message =
      typeof res === "string"
        ? res
        : typeof (res as { message?: unknown }).message === "string"
          ? (res as { message: string }).message
          : exception.message;
    return {
      status,
      body: {
        code: STATUS_CODES[status] ?? (status >= 500 ? ErrorCode.INTERNAL : ErrorCode.BAD_REQUEST),
        message,
      },
    };
  }
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { code: ErrorCode.INTERNAL, message: "Something went wrong. Please try again." },
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("Exceptions");

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const { status, body } = toApiError(exception);
    if (status >= 500) {
      this.logger.error(
        exception instanceof Error ? (exception.stack ?? exception.message) : String(exception),
      );
      // Unhandled server errors only: AppExceptions and 4xx are expected outcomes.
      const req = http.getRequest<Request | undefined>();
      captureError(exception, {
        route: req
          ? `${req.method} ${(req.route as { path?: string } | undefined)?.path ?? req.path}`
          : undefined,
        requestId: req ? String((req as Request & { id?: unknown }).id ?? "") || undefined : undefined,
        code: body.code,
      });
    }
    if (res.headersSent) return;
    res.status(status).json(body);
  }
}
