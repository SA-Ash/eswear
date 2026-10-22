import { Global, Module } from "@nestjs/common";
import { QueueService } from "./queue.service";

/** `QueueService` for enqueueing; the worker adds `WorkerHostService` on top. */
@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueueModule {}
