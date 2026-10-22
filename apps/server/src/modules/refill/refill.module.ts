import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { RefillController } from "./refill.controller";
import { RefillJobs } from "./refill.jobs";
import {
  MandateDoc,
  MandateDocSchema,
  RefillBoxDoc,
  RefillBoxDocSchema,
  RefillPlanDoc,
  RefillPlanDocSchema,
} from "./refill.schema";
import { RefillEngine } from "./refill.engine";
import { RefillService } from "./refill.service";

/** Refill plans, boxes and mandates (global, in CoreModule). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RefillPlanDoc.name, schema: RefillPlanDocSchema },
      { name: RefillBoxDoc.name, schema: RefillBoxDocSchema },
      { name: MandateDoc.name, schema: MandateDocSchema },
    ]),
  ],
  providers: [RefillService, RefillEngine],
  exports: [RefillService, RefillEngine],
})
export class RefillModule {}

/** API: `/v1/me/refill/*`. */
@Module({ controllers: [RefillController] })
export class RefillHttpModule {}

/** Worker: plan creation on OrderPaid (T16 adds the engine). */
@Module({ providers: [RefillJobs] })
export class RefillWorkerModule {}
