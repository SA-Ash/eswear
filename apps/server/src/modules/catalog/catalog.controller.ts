import { Controller, Get, HttpStatus, Param, Query, Res } from "@nestjs/common";
import { ApiExcludeController, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { ErrorCode, ProductDetailSchema, ProductListQuerySchema, ProductListSchema } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../../infra/storage/storage.types";
import { CatalogService } from "./catalog.service";

class ProductListQueryDto extends createZodDto(ProductListQuerySchema) {}
class ProductListDto extends createZodDto(ProductListSchema) {}
class ProductDetailDto extends createZodDto(ProductDetailSchema) {}

/** Public catalog (screens 01, 02, 03, 03c). MRP only; prices after discounts come from pricing (T09). */
@ApiTags("catalog")
@Controller("products")
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @ZodResponse({ type: ProductListDto })
  async list(@Query() query: ProductListQueryDto) {
    return { items: await this.catalog.list(query) };
  }

  @Get(":slug")
  @ZodResponse({ type: ProductDetailDto })
  detail(@Param("slug") slug: string) {
    return this.catalog.detail(slug);
  }
}

/**
 * Product photos uploaded in the admin portal (`catalog/…` in storage), served
 * publicly with a year-long cache: keys are random and never reused, so a
 * changed photo is a new URL. Nothing outside `catalog/` is reachable here.
 */
@ApiExcludeController()
@Controller("media")
export class MediaController {
  constructor(private readonly storage: StorageService) {}

  @Get("catalog/*path")
  async catalogImage(@Param("path") path: string | string[], @Res() res: Response) {
    const rel = Array.isArray(path) ? path.join("/") : path;
    if (!/^[a-f0-9]{24}\/[a-f0-9-]{36}\.webp$/.test(rel)) throw notFound();
    const key = `catalog/${rel}`;
    if (!(await this.storage.head(key))) throw notFound();
    res.setHeader("Content-Type", "image/webp");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(await this.storage.get(key));
  }
}

const notFound = () => new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Not found");
