import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, mongo, type Model, Types } from "mongoose";
import {
  ErrorCode,
  type Page,
  type ReviewInput,
  type ReviewSummary,
  type ReviewView,
  REVIEWS_PAGE_SIZE,
} from "@eswear/shared";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { AppException } from "../../common/errors/app.exception";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import { StorageService } from "../../infra/storage/storage.types";
import { CatalogCache } from "../catalog/catalog-cache.service";
import { CatalogService } from "../catalog/catalog.service";
import type { ProductRecord } from "../catalog/product.schema";
import { catalogPaths, RevalidationService } from "../catalog/revalidation.service";
import { OrdersService } from "../orders/orders.service";
import { UploadsService } from "../uploads/uploads.service";
import { AddressesService } from "../users/addresses.service";
import { UsersService } from "../users/users.service";
import { ReviewDoc, type ReviewRecord, ReviewReport, ReviewVote } from "./review.schema";

export interface ReviewPhotoJob {
  kind: "review_photo";
  reviewId: string;
  key: string;
}

type ListQuery = {
  product?: string;
  rating?: number;
  size?: string;
  inseam?: number;
  photos?: boolean;
  sort: "recent" | "helpful" | "highest" | "lowest";
  page: number;
};

const SORTS: Record<ListQuery["sort"], Record<string, 1 | -1>> = {
  recent: { createdAt: -1 },
  helpful: { helpfulCount: -1, createdAt: -1 },
  highest: { rating: -1, createdAt: -1 },
  lowest: { rating: 1, createdAt: -1 },
};

/**
 * Reviews (T17). New and edited reviews are published at once
 * (REVIEWS_AUTO_APPROVE); with it off they're `pending` until approved. `products.rating` is always recomputed from approved reviews
 * (`ratings.recompute`), never written anywhere else.
 */
@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    @InjectModel(ReviewDoc.name) private readonly reviews: Model<ReviewDoc>,
    @InjectModel(ReviewVote.name) private readonly votes: Model<ReviewVote>,
    @InjectModel(ReviewReport.name) private readonly reports: Model<ReviewReport>,
    private readonly catalog: CatalogService,
    private readonly cache: CatalogCache,
    private readonly revalidation: RevalidationService,
    private readonly orders: OrdersService,
    private readonly users: UsersService,
    private readonly addresses: AddressesService,
    private readonly uploads: UploadsService,
    private readonly storage: StorageService,
    private readonly queues: QueueService,
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** POST /reviews: creates or replaces the user's review of the product (pending again). */
  async submit(
    userId: string,
    input: Omit<ReviewInput, "photoKeys"> & { photoKeys: string[] },
  ): Promise<ReviewView> {
    const product = await this.product(input.product);
    if (product.kind !== "brief" || !product.colors.some((c) => c.id === input.bought.color)) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "Choose the colour you bought",
        { "bought.color": "Not a colour of this style" },
      );
    }
    for (const key of input.photoKeys) {
      if (!(await this.uploads.checkUploaded(userId, "review_photo", key))) {
        throw new AppException(
          ErrorCode.VALIDATION_FAILED,
          HttpStatus.BAD_REQUEST,
          "Upload the photos first",
          { photoKeys: "Upload not found" },
        );
      }
    }
    const user = await this.users.getById(userId);
    const city = input.city || (await this.addresses.getDefault(userId))?.city || "";
    const displayName = `${user.firstName || "SWEAR customer"}${user.lastName ? ` ${user.lastName[0]}.` : ""}`;
    const verified = await this.orders.hasDeliveredProduct(userId, product._id.toString());
    const autoApprove = this.cfg.REVIEWS_AUTO_APPROVE;

    const review = await this.tx.run(async (session) => {
      const doc = await this.reviews
        .findOneAndUpdate(
          { userId: new Types.ObjectId(userId), productId: product._id },
          {
            $set: {
              ...(autoApprove ? { status: "approved", approvedAt: new Date() } : { status: "pending" }),
              verified,
              rating: input.rating,
              fit: input.fit,
              title: input.title,
              body: input.body,
              bought: input.bought,
              author: { displayName, city },
              // New photos replace the old ones once processed.
              ...(input.photoKeys.length ? { photos: [] } : {}),
            },
            $unset: autoApprove ? { rejectedReason: 1 } : { approvedAt: 1, rejectedReason: 1 },
            $setOnInsert: { helpfulCount: 0, reportCount: 0 },
          },
          { upsert: true, returnDocument: "after", session },
        )
        .lean<ReviewRecord>();
      // Updates the rating and the pages (an edited review leaves them until approved, when moderated).
      await this.outbox.add(session, {
        type: "ReviewChanged",
        payload: { reviewId: doc!._id.toString(), productId: product._id.toString() },
      });
      return doc!;
    });
    for (const key of input.photoKeys) {
      await this.queues.add(
        QueueName.ImagesProcess,
        "review_photo",
        { kind: "review_photo", reviewId: review._id.toString(), key } satisfies ReviewPhotoJob,
        {
          jobId: `review__${key.split("/").pop()}`,
        },
      );
    }
    return (await this.views([review]))[0]!;
  }

  /** Approved reviews, 10 per page. */
  async list(q: ListQuery): Promise<Page<ReviewView>> {
    const filter: Record<string, unknown> = { status: "approved" };
    if (q.product) filter.productId = (await this.product(q.product))._id;
    if (q.rating) filter.rating = q.rating;
    if (q.size) filter["bought.size"] = q.size;
    if (q.inseam) filter["bought.inseam"] = q.inseam;
    if (q.photos) filter["photos.0"] = { $exists: true };
    const [rows, total] = await Promise.all([
      this.reviews
        .find(filter)
        .sort(SORTS[q.sort])
        .skip((q.page - 1) * REVIEWS_PAGE_SIZE)
        .limit(REVIEWS_PAGE_SIZE)
        .lean<ReviewRecord[]>(),
      this.reviews.countDocuments(filter),
    ]);
    return { items: await this.views(rows), page: q.page, pageSize: REVIEWS_PAGE_SIZE, total };
  }

  /** Average, count, star histogram and true-to-size %, for a product or all of them (cached). */
  summary(product?: string): Promise<ReviewSummary> {
    return this.cache.wrap(`reviews:summary:${product ?? "all"}`, async () => {
      const match: Record<string, unknown> = { status: "approved" };
      if (product) match.productId = (await this.product(product))._id;
      return summarize(
        await this.reviews.find(match, { rating: 1, fit: 1 }).lean<Pick<ReviewRecord, "rating" | "fit">[]>(),
      );
    });
  }

  /** Home carousel: 6 approved reviews with text, highest rated then newest (cached). */
  top(): Promise<ReviewView[]> {
    return this.cache.wrap("reviews:top", async () => {
      const rows = await this.reviews
        .find({ status: "approved", body: { $ne: "" } })
        .sort({ rating: -1, createdAt: -1 })
        .limit(6)
        .lean<ReviewRecord[]>();
      return this.views(rows);
    });
  }

  /** The user's own reviews, any status (to edit or delete). */
  async mine(userId: string): Promise<ReviewView[]> {
    return this.views(
      await this.reviews
        .find({ userId: new Types.ObjectId(userId) })
        .sort({ createdAt: -1 })
        .lean<ReviewRecord[]>(),
    );
  }

  async remove(userId: string, reviewId: string): Promise<void> {
    await this.tx.run(async (session) => {
      const doc = await this.reviews
        .findOneAndDelete({ _id: oid(reviewId), userId: new Types.ObjectId(userId) }, { session })
        .lean<ReviewRecord>();
      if (!doc) throw notFound();
      await this.outbox.add(session, {
        type: "ReviewChanged",
        payload: { reviewId, productId: doc.productId.toString() },
      });
    });
  }

  /** Once per user; not on your own review. Returns the new count. */
  async helpful(userId: string, reviewId: string): Promise<{ helpfulCount: number }> {
    const review = await this.approved(reviewId);
    if (review.userId.toString() === userId) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "You can't mark your own review as helpful",
      );
    }
    if (await this.once(this.votes, { reviewId: review._id, userId: new Types.ObjectId(userId) })) {
      await this.reviews.updateOne({ _id: review._id }, { $inc: { helpfulCount: 1 } });
    }
    return {
      helpfulCount: (await this.reviews.findById(review._id, { helpfulCount: 1 }).lean<ReviewRecord>())!
        .helpfulCount,
    };
  }

  async report(userId: string, reviewId: string, reason: string): Promise<{ reported: true }> {
    const review = await this.approved(reviewId);
    if (await this.once(this.reports, { reviewId: review._id, userId: new Types.ObjectId(userId), reason })) {
      await this.reviews.updateOne({ _id: review._id }, { $inc: { reportCount: 1 } });
    }
    return { reported: true };
  }

  // ── Moderation (scripts/moderate-reviews until an admin portal exists) ──

  pending(limit = 50) {
    return this.reviews
      .find({ status: "pending" })
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean<ReviewRecord[]>();
  }

  async approve(reviewId: string): Promise<void> {
    await this.moderate(reviewId, { status: "approved", approvedAt: new Date() });
  }

  async reject(reviewId: string, reason: string): Promise<void> {
    await this.moderate(reviewId, { status: "rejected", rejectedReason: reason });
  }

  /** `ratings.recompute`: the product's rating from its approved reviews, then caches and pages. */
  async recompute(productId: string): Promise<void> {
    const rows = await this.reviews
      .find({ productId: new Types.ObjectId(productId), status: "approved" }, { rating: 1, fit: 1 })
      .lean<Pick<ReviewRecord, "rating" | "fit">[]>();
    await this.catalog.setRating(productId, summarize(rows));
    await this.cache.invalidate();
    await this.revalidation.revalidate([
      ...catalogPaths(await this.catalog.slugsFor([productId])),
      "/reviews",
    ]);
  }

  /** `images.process` / `review_photo` (worker) stores the processed photo on the review. */
  async attachPhoto(reviewId: string, photo: { key: string; width: number; height: number }): Promise<void> {
    await this.reviews.updateOne(
      { _id: oid(reviewId), "photos.key": { $ne: photo.key } },
      { $push: { photos: photo } },
    );
    await this.cache.invalidate();
  }

  private async moderate(reviewId: string, set: Record<string, unknown>) {
    await this.tx.run(async (session: ClientSession) => {
      const doc = await this.reviews
        .findOneAndUpdate({ _id: oid(reviewId) }, { $set: set }, { session, returnDocument: "after" })
        .lean<ReviewRecord>();
      if (!doc) throw notFound();
      await this.outbox.add(session, {
        type: "ReviewChanged",
        payload: { reviewId, productId: doc.productId.toString() },
      });
    });
  }

  private async approved(reviewId: string) {
    const review = await this.reviews
      .findOne({ _id: oid(reviewId), status: "approved" })
      .lean<ReviewRecord>();
    if (!review) throw notFound();
    return review;
  }

  /** Inserts a unique row; false if this user already did it. */
  private async once(
    model: Model<ReviewVote> | Model<ReviewReport>,
    doc: Record<string, unknown>,
  ): Promise<boolean> {
    try {
      await (model as unknown as { create(d: Record<string, unknown>): Promise<unknown> }).create(doc);
      return true;
    } catch (err) {
      if (err instanceof mongo.MongoServerError && err.code === 11000) return false;
      throw err;
    }
  }

  private async product(slugOrId: string): Promise<ProductRecord> {
    const p = Types.ObjectId.isValid(slugOrId)
      ? (await this.catalog.productsByIds([slugOrId]))[0]
      : await this.catalog.findBySlug(slugOrId);
    if (!p) throw new AppException(ErrorCode.PRODUCT_NOT_FOUND, HttpStatus.NOT_FOUND, "Product not found");
    return p;
  }

  private async views(rows: ReviewRecord[]): Promise<ReviewView[]> {
    const products = new Map(
      (await this.catalog.productsByIds([...new Set(rows.map((r) => r.productId.toString()))])).map((p) => [
        p._id.toString(),
        p,
      ]),
    );
    return Promise.all(
      rows.map(async (r) => {
        const p = products.get(r.productId.toString());
        return {
          id: r._id.toString(),
          productId: r.productId.toString(),
          slug: p?.slug ?? "",
          productName: p?.name ?? "",
          rating: r.rating,
          title: r.title,
          body: r.body,
          fit: r.fit,
          bought: {
            ...r.bought,
            colorName: p?.colors.find((c) => c.id === r.bought.color)?.name ?? r.bought.color,
          },
          photos: await Promise.all(
            r.photos.map(async (ph) => ({
              url: await this.storage.signedGetUrl(ph.key),
              width: ph.width,
              height: ph.height,
            })),
          ),
          author: r.author,
          verified: r.verified,
          helpfulCount: r.helpfulCount,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        };
      }),
    );
  }
}

export function summarize(rows: { rating: number; fit: string }[]): ReviewSummary {
  const histogram = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as ReviewSummary["histogram"];
  for (const r of rows) histogram[r.rating as 1 | 2 | 3 | 4 | 5]++;
  const count = rows.length;
  const avg = count ? Math.round((rows.reduce((n, r) => n + r.rating, 0) / count) * 10) / 10 : 0;
  const trueToSizePct = count
    ? Math.round((rows.filter((r) => r.fit === "true").length * 100) / count)
    : null;
  return { avg, count, histogram, trueToSizePct };
}

function oid(id: string) {
  if (!Types.ObjectId.isValid(id)) throw notFound();
  return new Types.ObjectId(id);
}

const notFound = () => new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Review not found");
