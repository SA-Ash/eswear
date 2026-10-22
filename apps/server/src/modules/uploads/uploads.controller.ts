import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { ErrorCode, PresignResponseSchema, PresignSchema } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { LocalStorage } from "../../infra/storage/local.storage";
import { StorageService } from "../../infra/storage/storage.types";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { UploadsService } from "./uploads.service";

class PresignDto extends createZodDto(PresignSchema) {}
class PresignResponseDto extends createZodDto(PresignResponseSchema) {}

const keyOf = (param: string | string[]) => (Array.isArray(param) ? param.join("/") : param);

@ApiTags("uploads")
@Controller("uploads")
export class UploadsController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly storage: StorageService,
  ) {}

  /** Step 1 of any upload: get a URL, PUT the file there, then send `key` to the endpoint that uses it. */
  @Post("presign")
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @RateLimit({ key: "user", limit: 30, windowSec: 3600, name: "presign" })
  @ZodResponse({ type: PresignResponseDto })
  presign(@CurrentUser() user: AuthUser, @Body() body: PresignDto) {
    return this.uploads.presign(user.id, body.kind, body.contentType, body.size);
  }

  // ── Local driver only (dev/tests): stands in for the S3 presigned URLs ──

  @Put("local/*key")
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async localPut(
    @Param("key") param: string | string[],
    @Query() q: Record<string, string>,
    @Req() req: Request,
  ): Promise<{ ok: true }> {
    const local = this.local();
    const key = keyOf(param);
    if (!local.verify("PUT", key, q)) throw forbidden();
    if (req.headers["content-type"] !== q.ct) throw forbidden("Content-Type doesn't match the signed upload");
    const expected = Number(q.size);
    const body = await readBody(req, expected);
    if (body.length !== expected) throw forbidden("File size doesn't match the signed upload");
    await local.put(key, body, q.ct!);
    return { ok: true };
  }

  @Get("local/*key")
  @ApiExcludeEndpoint()
  async localGet(
    @Param("key") param: string | string[],
    @Query() q: Record<string, string>,
    @Res() res: Response,
  ) {
    const local = this.local();
    const key = keyOf(param);
    if (!local.verify("GET", key, q)) throw forbidden();
    const obj = await local.head(key);
    if (!obj) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Not found");
    res.setHeader("Content-Type", obj.contentType ?? "application/octet-stream");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(await local.get(key));
  }

  private local(): LocalStorage {
    if (!(this.storage instanceof LocalStorage))
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Not found");
    return this.storage;
  }
}

const forbidden = (message = "Upload link is invalid or expired") =>
  new AppException(ErrorCode.FORBIDDEN, HttpStatus.FORBIDDEN, message);

/** Reads at most `limit` bytes (+1 to detect oversize) from the request stream. */
function readBody(req: Request, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        req.destroy();
        resolve(Buffer.alloc(limit + 1));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
