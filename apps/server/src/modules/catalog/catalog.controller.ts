import { Controller, Get, Param, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { ProductDetailSchema, ProductListQuerySchema, ProductListSchema } from "@eswear/shared";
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
