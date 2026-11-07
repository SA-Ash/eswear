import { Module } from "@nestjs/common";
import { UploadsModule } from "../uploads/uploads.module";
import { AddressesController } from "./addresses.controller";
import { MeController } from "./me.controller";
import { PrivacyService } from "./privacy.service";

/** `/v1/me/*` routes (profile, fit, preferences, password, addresses, data export, deletion). */
@Module({
  imports: [UploadsModule],
  controllers: [MeController, AddressesController],
  providers: [PrivacyService],
  exports: [PrivacyService],
})
export class MeModule {}
