import { Global, Module } from "@nestjs/common";
import { UploadsService } from "./uploads.service";

/** UploadsService for every process (reviews check photo uploads too). */
@Global()
@Module({ providers: [UploadsService], exports: [UploadsService] })
export class UploadsCoreModule {}
