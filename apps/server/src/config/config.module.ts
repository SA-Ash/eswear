import { Global, Inject, Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig, loadConfig } from "./app-config";

/** Inject the typed config: `constructor(@InjectConfig() private cfg: AppConfig)`. */
export const InjectConfig = () => Inject(APP_CONFIG);

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: (): AppConfig => loadConfig() }],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
