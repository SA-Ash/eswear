import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import {
  ReviewDoc,
  ReviewDocSchema,
  ReviewReport,
  ReviewReportSchema,
  ReviewVote,
  ReviewVoteSchema,
} from "./review.schema";
import { ReviewsController } from "./reviews.controller";
import { ReviewsJobs } from "./reviews.jobs";
import { ReviewsService } from "./reviews.service";

/** Reviews (global, in CoreModule: the image processor and scripts use it too). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ReviewDoc.name, schema: ReviewDocSchema },
      { name: ReviewVote.name, schema: ReviewVoteSchema },
      { name: ReviewReport.name, schema: ReviewReportSchema },
    ]),
  ],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}

/** API: `/v1/reviews`, `/v1/me/reviews`. */
@Module({ controllers: [ReviewsController] })
export class ReviewsHttpModule {}

/** Worker: `ratings.recompute`. */
@Module({ providers: [ReviewsJobs] })
export class ReviewsWorkerModule {}
