import { Module } from "@nestjs/common";
import { ImagesProcessor } from "./images.processor";

/** Worker side of uploads: the `images.process` queue. */
@Module({ providers: [ImagesProcessor] })
export class ImagesModule {}
