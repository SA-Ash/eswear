import { Module } from "@nestjs/common";
import { AvatarService } from "./avatar.service";
import { UploadsController } from "./uploads.controller";

/** Presigned uploads (API). Image processing runs in the worker (ImagesModule). */
@Module({
  controllers: [UploadsController],
  providers: [AvatarService],
  exports: [AvatarService],
})
export class UploadsModule {}
