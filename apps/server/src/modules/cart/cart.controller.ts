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
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import {
  AddAllToCartResultSchema,
  CartCountSchema,
  CartCouponSchema,
  CartItemInputSchema,
  CartItemUpdateSchema,
  CartQuerySchema,
  CartSchema,
  SharedWishlistSchema,
  WishlistAddSchema,
  WishlistItemSchema,
  WishlistNotifySchema,
  WishlistSchema,
  WishlistShareSchema,
} from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { CartWishlistService } from "./cart-wishlist.service";
import { CartService } from "./cart.service";
import { WishlistService } from "./wishlist.service";

class CartDto extends createZodDto(CartSchema) {}
class CartQueryDto extends createZodDto(CartQuerySchema) {}
class CartCountDto extends createZodDto(CartCountSchema) {}
class CartItemInputDto extends createZodDto(CartItemInputSchema) {}
class CartItemUpdateDto extends createZodDto(CartItemUpdateSchema) {}
class CartCouponDto extends createZodDto(CartCouponSchema) {}
class WishlistDto extends createZodDto(WishlistSchema) {}
class WishlistItemDto extends createZodDto(WishlistItemSchema) {}
class WishlistAddDto extends createZodDto(WishlistAddSchema) {}
class WishlistNotifyDto extends createZodDto(WishlistNotifySchema) {}
class WishlistShareDto extends createZodDto(WishlistShareSchema) {}
class SharedWishlistDto extends createZodDto(SharedWishlistSchema) {}
class AddAllToCartResultDto extends createZodDto(AddAllToCartResultSchema) {}

/** Screen 04. Every response is the whole cart with a fresh quote. */
@ApiTags("cart")
@ApiCookieAuth("es_at")
@Controller("cart")
@UseGuards(SessionGuard)
export class CartController {
  constructor(
    private readonly cart: CartService,
    private readonly both: CartWishlistService,
  ) {}

  /** `?delivery=express&paymentMethod=cod` prices the cart the way checkout will charge it. */
  @Get()
  @ZodResponse({ type: CartDto })
  get(@CurrentUser() user: AuthUser, @Query() q: CartQueryDto) {
    return this.cart.get(user.id, q);
  }

  /** Header badge. */
  @Get("count")
  @ZodResponse({ type: CartCountDto })
  async count(@CurrentUser() user: AuthUser) {
    return { count: await this.cart.count(user.id) };
  }

  /** Adding an identical item (same type, picks and frequency) increases its quantity. */
  @Post("items")
  @ZodResponse({ status: HttpStatus.CREATED, type: CartDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 60, name: "cart-write" })
  add(@CurrentUser() user: AuthUser, @Body() body: CartItemInputDto) {
    return this.cart.addItem(user.id, body);
  }

  @Patch("items/:id")
  @ZodResponse({ type: CartDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 60, name: "cart-write" })
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: CartItemUpdateDto) {
    return this.cart.updateItem(user.id, id, body);
  }

  @Delete("items/:id")
  @ZodResponse({ type: CartDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 60, name: "cart-write" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.cart.removeItem(user.id, id);
  }

  @Post("items/:id/move-to-wishlist")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: CartDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 60, name: "cart-write" })
  moveToWishlist(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.both.moveToWishlist(user.id, id);
  }

  @Post("coupon")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 20, windowSec: 600, name: "cart-coupon" })
  @ZodResponse({ type: CartDto })
  setCoupon(@CurrentUser() user: AuthUser, @Body() body: CartCouponDto) {
    return this.cart.setCoupon(user.id, body.code);
  }

  @Delete("coupon")
  @ZodResponse({ type: CartDto })
  removeCoupon(@CurrentUser() user: AuthUser) {
    return this.cart.removeCoupon(user.id);
  }
}

/** Screen 03b. */
@ApiTags("wishlist")
@ApiCookieAuth("es_at")
@Controller("me/wishlist")
@UseGuards(SessionGuard)
export class WishlistController {
  constructor(
    private readonly wishlist: WishlistService,
    private readonly both: CartWishlistService,
  ) {}

  @Get()
  @ZodResponse({ type: WishlistDto })
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.wishlist.list(user.id) };
  }

  /** Saving the same SKU again is a no-op (returns the existing item). */
  @Post()
  @ZodResponse({ status: HttpStatus.CREATED, type: WishlistItemDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 60, name: "wishlist-write" })
  async add(@CurrentUser() user: AuthUser, @Body() body: WishlistAddDto) {
    return (await this.wishlist.add(user.id, body.sku)).item;
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @RateLimit({ key: "user", limit: 60, windowSec: 60, name: "wishlist-write" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.wishlist.remove(user.id, id);
  }

  /** "Notify me when it's back" (`enabled: false` turns it off). */
  @Post(":id/notify")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: WishlistItemDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 60, name: "wishlist-write" })
  notify(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: WishlistNotifyDto) {
    return this.wishlist.setNotify(user.id, id, body.enabled);
  }

  @Post("add-all-to-cart")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: AddAllToCartResultDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 60, name: "wishlist-write" })
  addAll(@CurrentUser() user: AuthUser) {
    return this.both.addAllToCart(user.id);
  }

  /** Read-only link for friends: `/wishlists/shared/{token}`. */
  @Post("share")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: WishlistShareDto })
  @RateLimit({ key: "user", limit: 10, windowSec: 3600, name: "wishlist-share" })
  share(@CurrentUser() user: AuthUser) {
    return this.wishlist.share(user.id);
  }
}

@ApiTags("wishlist")
@Controller("wishlists/shared")
export class SharedWishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get(":token")
  @RateLimit({ key: "ip", limit: 60, windowSec: 60, name: "shared-wishlist" })
  @ZodResponse({ type: SharedWishlistDto })
  shared(@Param("token") token: string) {
    return this.wishlist.shared(token);
  }
}
