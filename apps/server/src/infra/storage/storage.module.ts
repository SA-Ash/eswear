import { Global, Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { LocalStorage } from "./local.storage";
import { S3Storage } from "./s3.storage";
import { StorageService } from "./storage.types";

/** Inject `StorageService`; the driver comes from STORAGE_DRIVER. */
@Global()
@Module({
  providers: [
    {
      provide: StorageService,
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) =>
        cfg.STORAGE_DRIVER === "s3" ? new S3Storage(cfg) : new LocalStorage(cfg),
    },
  ],
  exports: [StorageService],
})
export class StorageModule {}
