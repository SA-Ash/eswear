import { Injectable } from "@nestjs/common";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";

export interface RevalidateJob {
  paths: string[];
}

/** Paths that show catalog data (prices, stock, sale banner). */
export const catalogPaths = (slugs: string[] = []) => ["/", "/shop", ...slugs.map((s) => `/products/${s}`)];

/**
 * Asks the Next.js app to rebuild cached pages (queue `next.revalidate`, so a
 * slow or down web app never blocks the caller). Call whenever something on a
 * public page changes.
 */
@Injectable()
export class RevalidationService {
  constructor(private readonly queues: QueueService) {}

  async revalidate(paths: string[]): Promise<void> {
    const unique = [...new Set(paths)].sort();
    if (!unique.length) return;
    // Same set of paths within the same second → one job.
    const bucket = Math.floor(Date.now() / 1000);
    await this.queues.add(QueueName.NextRevalidate, "revalidate", { paths: unique } satisfies RevalidateJob, {
      jobId: `revalidate__${bucket}__${Buffer.from(unique.join("|")).toString("base64url").slice(0, 80)}`,
    });
  }
}
