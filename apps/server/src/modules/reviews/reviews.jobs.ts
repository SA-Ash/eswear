import { Injectable } from "@nestjs/common";
import type { Job } from "bullmq";
import type { OutboxEventMap } from "@eswear/shared";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { QueueProcessor } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import { ReviewsService } from "./reviews.service";

/** Worker: product ratings follow approvals, edits and deletions. */
@Injectable()
export class ReviewsJobs {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly queues: QueueService,
  ) {}

  @OutboxHandler("ReviewChanged")
  async onChanged(payload: OutboxEventMap["ReviewChanged"]): Promise<void> {
    await this.queues.add(QueueName.RatingsRecompute, "recompute", { productId: payload.productId });
  }

  @QueueProcessor(QueueName.RatingsRecompute)
  async recompute(job: Job<{ productId: string }>): Promise<void> {
    await this.reviews.recompute(job.data.productId);
  }
}
