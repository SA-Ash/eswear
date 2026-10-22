import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { Counter, CounterSchema } from "./counter.schema";
import { CountersService } from "./counters.service";
import { MongoTx } from "./mongo-tx.service";

/**
 * MongoDB via Mongoose. Indexes and collections are created by migrations
 * (`pnpm migrate`), never by Mongoose, so autoIndex/autoCreate are off.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) => ({
        uri: cfg.MONGO_URL,
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: cfg.isTest ? 5000 : 10000,
      }),
    }),
    MongooseModule.forFeature([{ name: Counter.name, schema: CounterSchema }]),
  ],
  providers: [MongoTx, CountersService],
  exports: [MongooseModule, MongoTx, CountersService],
})
export class MongoModule {}
