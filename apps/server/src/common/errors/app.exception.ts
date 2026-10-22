import { HttpException, HttpStatus } from "@nestjs/common";
import { type ApiError, ErrorCode } from "@eswear/shared";

/**
 * The only exception business code should throw.
 *
 *   throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Order not found");
 */
export class AppException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    status: HttpStatus,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super({ code, message, ...(fields ? { fields } : {}) } satisfies ApiError, status);
  }
}

export { ErrorCode, HttpStatus };
