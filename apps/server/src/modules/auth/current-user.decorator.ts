import { createParamDecorator, type ExecutionContext } from "@nestjs/common";

/** What guards put on `req.user` (from the access token, no DB lookup). */
export interface AuthUser {
  id: string;
  email?: string;
  phone?: string;
  firstName?: string;
}

/** `@CurrentUser() user: AuthUser` (with SessionGuard) or `AuthUser | undefined` (OptionalSessionGuard). */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | undefined =>
    ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user,
);
