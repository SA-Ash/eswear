import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { RETURN_TRACKING } from "./return-tracking";
import { ReturnDoc, ReturnDocSchema } from "./return.schema";
import { ReturnsController } from "./returns.controller";
import { ReturnsJobs } from "./returns.jobs";
import { ReturnsService } from "./returns.service";

/** Returns (global, in CoreModule). The tracking webhook reaches it through RETURN_TRACKING. */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: ReturnDoc.name, schema: ReturnDocSchema }])],
  providers: [ReturnsService, { provide: RETURN_TRACKING, useExisting: ReturnsService }],
  exports: [MongooseModule, ReturnsService, RETURN_TRACKING],
})
export class ReturnsModule {}

/** API: `/v1/me/orders/:id/returns`, `/v1/me/returns`. */
@Module({ controllers: [ReturnsController] })
export class ReturnsHttpModule {}

/** Worker: `shipments.create` / `return-pickup`. */
@Module({ providers: [ReturnsJobs] })
export class ReturnsWorkerModule {}
