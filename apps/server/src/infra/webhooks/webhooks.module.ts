import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { WebhookEventDoc, WebhookEventSchema } from "./webhook-event.schema";
import { WebhookIntakeService } from "./webhook-intake.service";

@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: WebhookEventDoc.name, schema: WebhookEventSchema }])],
  providers: [WebhookIntakeService],
  exports: [WebhookIntakeService],
})
export class WebhooksModule {}
