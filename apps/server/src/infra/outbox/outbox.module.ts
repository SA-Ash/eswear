import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { OutboxEventDoc, OutboxEventSchema } from "./outbox-event.schema";
import { OutboxService } from "./outbox.service";

/** `OutboxService` for writers (API and worker). The relay lives in WorkerModule. */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: OutboxEventDoc.name, schema: OutboxEventSchema }])],
  providers: [OutboxService],
  exports: [OutboxService, MongooseModule],
})
export class OutboxModule {}
