import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { IdempotencyInterceptor } from "./idempotency.interceptor";
import { IdempotencyKeyDoc, IdempotencyKeySchema } from "./idempotency-key.schema";

@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: IdempotencyKeyDoc.name, schema: IdempotencyKeySchema }])],
  providers: [IdempotencyInterceptor],
  exports: [IdempotencyInterceptor, MongooseModule],
})
export class IdempotencyModule {}
