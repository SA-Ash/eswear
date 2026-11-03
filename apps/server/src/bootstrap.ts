import { type INestApplication, RequestMethod } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { cleanupOpenApiDoc } from "nestjs-zod";
import { mongoSanitize } from "./common/http/mongo-sanitize";
import { APP_CONFIG, type AppConfig } from "./config/app-config";

export const API_PREFIX = "v1";
export const BODY_LIMIT = "100kb";

/** Builds the OpenAPI document from controller + zod DTO metadata. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("ØSwear API")
    .setDescription("Storefront and customer portal API for eswear.in")
    .setVersion("1")
    .addCookieAuth("es_at")
    .build();
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
}

/**
 * Everything the HTTP app needs beyond its modules. Used by main.api.ts and
 * by createTestApp() so tests run the exact same pipeline.
 * The app must be created with `{ rawBody: true, bufferLogs: true }`.
 */
export function configureApp(app: NestExpressApplication): AppConfig {
  const cfg = app.get<AppConfig>(APP_CONFIG);
  app.useLogger(app.get(Logger));
  // Hop count or a list of trusted ranges (env TRUST_PROXY; see env.schema.ts).
  app.set("trust proxy", /^\d+$/.test(cfg.TRUST_PROXY) ? Number(cfg.TRUST_PROXY) : cfg.TRUST_PROXY);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser("json", { limit: BODY_LIMIT });
  app.useBodyParser("urlencoded", { limit: BODY_LIMIT, extended: false });
  // NoSQL injection: no `$operator` / dotted keys reach a handler (webhooks verify raw bodies).
  app.use(mongoSanitize({ skip: (path) => path.startsWith(`/${API_PREFIX}/webhooks/`) }));
  app.setGlobalPrefix(API_PREFIX, {
    exclude: [
      { path: "health", method: RequestMethod.GET },
      { path: "ready", method: RequestMethod.GET },
    ],
  });
  app.enableShutdownHooks();
  if (cfg.openApiUi) {
    SwaggerModule.setup("docs", app, () => buildOpenApiDocument(app), {
      jsonDocumentUrl: "docs/openapi.json",
    });
  }
  return cfg;
}
