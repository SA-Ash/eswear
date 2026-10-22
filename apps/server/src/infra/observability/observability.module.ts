import { Global, Module } from "@nestjs/common";
import { AlertsService } from "./alerts.service";
import { OpsJobs } from "./ops.jobs";
import { ReadinessMonitor } from "./readiness-monitor.service";

/** Ops alerts for API and worker (global, in CoreModule). */
@Global()
@Module({ providers: [AlertsService], exports: [AlertsService] })
export class ObservabilityModule {}

/** Worker: readiness monitor and event-driven alerts. */
@Module({ providers: [ReadinessMonitor, OpsJobs], exports: [ReadinessMonitor] })
export class ObservabilityWorkerModule {}
