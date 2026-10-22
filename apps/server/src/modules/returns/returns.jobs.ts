import { Injectable } from "@nestjs/common";
import type { Job } from "bullmq";
import { QueueProcessor } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import { ReturnsService } from "./returns.service";

/** Worker: reverse pickup booking. */
@Injectable()
export class ReturnsJobs {
  constructor(private readonly returns: ReturnsService) {}

  @QueueProcessor(QueueName.ShipmentsCreate, "return-pickup")
  async pickup(job: Job<{ returnId: string }>): Promise<void> {
    await this.returns.schedulePickup(job.data.returnId);
  }
}
