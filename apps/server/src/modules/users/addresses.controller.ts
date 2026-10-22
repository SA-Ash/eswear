import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import { type Address, AddressInputSchema, AddressSchema, AddressUpdateSchema } from "@eswear/shared";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { AddressesService } from "./addresses.service";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";

class AddressDto extends createZodDto(AddressSchema) {}
class AddressListDto extends createZodDto(z.object({ items: z.array(AddressSchema) })) {}
class AddressInputDto extends createZodDto(AddressInputSchema) {}
class AddressUpdateDto extends createZodDto(AddressUpdateSchema) {}

/** Address book (A6, 04b, 06e). The default address is listed first. */
@ApiTags("addresses")
@ApiCookieAuth("es_at")
@Controller("me/addresses")
@UseGuards(SessionGuard)
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  @ZodResponse({ type: AddressListDto })
  async list(@CurrentUser() user: AuthUser): Promise<{ items: Address[] }> {
    return { items: await this.addresses.list(user.id) };
  }

  /** The first address becomes the default; `isDefault: true` moves the default here. Max 10. */
  @Post()
  @ZodResponse({ status: HttpStatus.CREATED, type: AddressDto })
  @RateLimit({ key: "user", limit: 30, windowSec: 3600, name: "addresses" })
  create(@CurrentUser() user: AuthUser, @Body() body: AddressInputDto): Promise<Address> {
    return this.addresses.create(user.id, body);
  }

  @Patch(":id")
  @ZodResponse({ type: AddressDto })
  @RateLimit({ key: "user", limit: 30, windowSec: 3600, name: "addresses" })
  update(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: AddressUpdateDto,
  ): Promise<Address> {
    return this.addresses.update(user.id, id, body);
  }

  /** Deleting the default makes the oldest remaining address the default. */
  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @RateLimit({ key: "user", limit: 30, windowSec: 3600, name: "addresses" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<void> {
    return this.addresses.remove(user.id, id);
  }

  @Post(":id/default")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: AddressDto })
  @RateLimit({ key: "user", limit: 30, windowSec: 3600, name: "addresses" })
  setDefault(@CurrentUser() user: AuthUser, @Param("id") id: string): Promise<Address> {
    return this.addresses.setDefault(user.id, id);
  }
}
