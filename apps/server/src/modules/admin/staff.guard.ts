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
import type { StaffRole } from "./staff.schema";
import { type StaffUser, StaffService } from "./staff.service";

/** Higher roles can do everything lower ones can, never the other way round. */
export const ROLE_RANK: Record<StaffRole, number> = { sales: 1, admin: 2, super_admin: 3 };
export const atLeast = (role: StaffRole, min: StaffRole) => ROLE_RANK[role] >= ROLE_RANK[min];

const MIN_ROLE = Symbol("MIN_ROLE");

/** The lowest role allowed on a route / controller (the handler's wins over the class's). */
export const MinRole = (role: StaffRole) => SetMetadata(MIN_ROLE, role);
/** Money and staff management: super admins only. */
export const SuperAdminOnly = () => MinRole("super_admin");
/** Catalog, stock, reviews, shipments: admins and super admins (not sales). */
export const AdminOnly = () => MinRole("admin");

type StaffRequest = Request & { staff?: StaffUser };

/**
 * Portal session required on every admin route. Without `@MinRole` a route is
 * for admins and up (so anything new is closed to sales until opened on purpose).
 */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    private readonly staff: StaffService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<StaffRequest>();
    req.staff = await this.staff.fromRequest(req);
    const min =
      this.reflector.getAllAndOverride<StaffRole | undefined>(MIN_ROLE, [ctx.getHandler(), ctx.getClass()]) ??
      "admin";
    if (!atLeast(req.staff.role, min)) {
      throw new AppException(
        ErrorCode.FORBIDDEN,
        HttpStatus.FORBIDDEN,
        min === "super_admin" ? "Only a super admin can do this" : "Only an admin or super admin can do this",
      );
    }
    return true;
  }
}

export const CurrentStaff = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<StaffRequest>().staff!,
);
