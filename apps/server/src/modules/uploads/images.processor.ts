import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import sharp from "sharp";
import { QueueProcessor } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import { StorageService } from "../../infra/storage/storage.types";
import { UsersService } from "../users/users.service";
import { ReviewsService, type ReviewPhotoJob } from "../reviews/reviews.service";
import type { AvatarJob } from "./avatar.service";

export const AVATAR_SIZE = 256;

/** `images.process` (worker): resizes uploads. Idempotent: output keys are derived from the input. */
@Injectable()
export class ImagesProcessor {
  private readonly logger = new Logger(ImagesProcessor.name);

  constructor(
    private readonly storage: StorageService,
    private readonly users: UsersService,
    private readonly reviews: ReviewsService,
  ) {}

  /** Review photos: up to 1600 px on the long side, WebP, EXIF stripped. */
  @QueueProcessor(QueueName.ImagesProcess, "review_photo")
  async reviewPhoto(job: Job<ReviewPhotoJob>): Promise<void> {
    const { reviewId, key } = job.data;
    const out = `reviews/${reviewId}/${key
      .split("/")
      .pop()!
      .replace(/\.[a-z]+$/, "")}.webp`;
    let meta: { width: number; height: number };
    if (!(await this.storage.head(out))) {
      const { data, info } = await sharp(await this.storage.get(key), { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      await this.storage.put(out, data, "image/webp");
      meta = { width: info.width, height: info.height };
    } else {
      const m = await sharp(await this.storage.get(out)).metadata();
      meta = { width: m.width ?? 0, height: m.height ?? 0 };
    }
    await this.reviews.attachPhoto(reviewId, { key: out, ...meta });
    await this.storage.delete(key).catch(() => {});
  }

  @QueueProcessor(QueueName.ImagesProcess, "avatar")
  async avatar(job: Job<AvatarJob>): Promise<void> {
    const { userId, key } = job.data;
    const name = key
      .split("/")
      .pop()!
      .replace(/\.[a-z]+$/, "");
    const out = `avatars/${userId}/${name}.webp`;

    if (!(await this.storage.head(out))) {
      const original = await this.storage.get(key);
      // rotate() applies EXIF orientation (phone photos); metadata is dropped.
      const webp = await sharp(original, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", position: "attention" })
        .webp({ quality: 82 })
        .toBuffer();
      await this.storage.put(out, webp, "image/webp");
    }
    const { previous } = await this.users.setAvatarKey(userId, out);
    if (previous && previous !== out) await this.storage.delete(previous).catch(() => {});
    await this.storage.delete(key).catch(() => {});
    this.logger.log({ userId, key: out }, "Avatar processed");
  }
}
