import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { ContentController } from "./content.controller";
import {
  ContactMessageDoc,
  ContactMessageDocSchema,
  FaqDoc,
  FaqDocSchema,
  LabReportDoc,
  LabReportDocSchema,
  LabResultDoc,
  LabResultDocSchema,
  NewsletterSubscriberDoc,
  NewsletterSubscriberDocSchema,
  TipDoc,
  TipDocSchema,
} from "./content.schema";
import { ContentService } from "./content.service";
import { SupportService } from "./support.service";

/** Content, support and search (global, in CoreModule; the seed script uses it). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TipDoc.name, schema: TipDocSchema },
      { name: FaqDoc.name, schema: FaqDocSchema },
      { name: LabResultDoc.name, schema: LabResultDocSchema },
      { name: LabReportDoc.name, schema: LabReportDocSchema },
      { name: ContactMessageDoc.name, schema: ContactMessageDocSchema },
      { name: NewsletterSubscriberDoc.name, schema: NewsletterSubscriberDocSchema },
    ]),
  ],
  providers: [ContentService, SupportService],
  exports: [ContentService, SupportService],
})
export class ContentModule {}

/** HTTP API. */
@Module({ controllers: [ContentController] })
export class ContentHttpModule {}
