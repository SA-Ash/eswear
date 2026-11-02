import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { type StaffUser, StaffService } from "./staff.service";

const SUPER_ONLY = Symbol("SUPER_ONLY");

/** Money and staff management: super admins only (403 for admins). */
export const SuperAdminOnly = () => SetMetadata(SUPER_ONLY, true);

type StaffRequest = Request & { staff?: StaffUser };

/** Portal session required on every admin route; `@SuperAdminOnly()` narrows it further. */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    private readonly staff: StaffService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<StaffRequest>();
    req.staff = await this.staff.fromRequest(req);
    const superOnly = this.reflector.getAllAndOverride<boolean>(SUPER_ONLY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (superOnly && req.staff.role !== "super_admin") {
      throw new AppException(ErrorCode.FORBIDDEN, HttpStatus.FORBIDDEN, "Only a super admin can do this");
    }
    return true;
  }
}

export const CurrentStaff = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<StaffRequest>().staff!,
);
