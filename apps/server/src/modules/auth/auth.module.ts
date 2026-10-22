import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { GOOGLE_VERIFIER, GoogleIdTokenVerifier } from "./google.verifier";
import { OtpService } from "./otp.service";
import { RefreshTokenDoc, RefreshTokenSchema } from "./refresh-token.schema";
import { OptionalSessionGuard, SessionGuard } from "./session.guard";
import { SessionsService } from "./sessions.service";
import { TokensService } from "./tokens.service";

/** Global so any module can use SessionGuard / OptionalSessionGuard / SessionsService. */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: RefreshTokenDoc.name, schema: RefreshTokenSchema }])],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    TokensService,
    SessionsService,
    SessionGuard,
    OptionalSessionGuard,
    { provide: GOOGLE_VERIFIER, useClass: GoogleIdTokenVerifier },
  ],
  exports: [AuthService, TokensService, SessionsService, SessionGuard, OptionalSessionGuard],
})
export class AuthModule {}
