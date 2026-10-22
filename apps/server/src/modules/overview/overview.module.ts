import { Module } from "@nestjs/common";
import { OverviewController } from "./overview.controller";
import { OverviewService } from "./overview.service";

/** API: `/v1/me/overview` (reads the global data modules). */
@Module({ controllers: [OverviewController], providers: [OverviewService] })
export class OverviewHttpModule {}
