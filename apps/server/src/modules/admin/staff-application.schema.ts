import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/** unverified (email link not opened) → documents (uploading) → pending (review) → approved | declined. */
export const APPLICATION_STATUSES = ["unverified", "documents", "pending", "approved", "declined"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const DOCUMENT_TYPES = ["id_proof", "address_proof", "other"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Self-registration only ever gives this role (admin / super admin are never applied for). */
export const APPLICATION_ROLE = "sales" as const;

@Schema({ _id: true, versionKey: false })
export class ApplicationDocument {
  _id: Types.ObjectId;

  @Prop({ required: true, enum: DOCUMENT_TYPES })
  type: DocumentType;

  /** Private storage key (`staff-applications/<id>/…`); read only through the admin portal. */
  @Prop({ required: true })
  key: string;

  @Prop({ required: true })
  fileName: string;

  @Prop({ required: true })
  contentType: string;

  @Prop({ required: true })
  size: number;

  @Prop({ required: true, default: () => new Date() })
  uploadedAt: Date;
}
const ApplicationDocumentSchema = SchemaFactory.createForClass(ApplicationDocument);

/**
 * `staff_applications`: people applying for a Sales account on the admin
 * portal (/admin/apply). No staff account exists until an admin or super
 * admin approves; the password they chose is kept hashed until then.
 * Indexes (migration): { status, createdAt: -1 } · email unique while open.
 */
@Schema({ collection: "staff_applications", versionKey: false, timestamps: true })
export class StaffApplication {
  @Prop({ required: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true })
  phone: string;

  /** What they'll do / why they're applying. */
  @Prop({ default: "" })
  about: string;

  @Prop({ required: true })
  passwordHash: string;

  @Prop({ required: true, enum: APPLICATION_STATUSES, default: "unverified" })
  status: ApplicationStatus;

  @Prop()
  emailVerifiedAt?: Date;

  @Prop({ type: [ApplicationDocumentSchema], default: [] })
  documents: ApplicationDocument[];

  @Prop()
  submittedAt?: Date;

  @Prop({ type: Types.ObjectId })
  decidedBy?: Types.ObjectId;

  @Prop()
  decidedByEmail?: string;

  @Prop()
  decidedAt?: Date;

  /** Shown to the applicant when declined. */
  @Prop()
  declineReason?: string;

  /** The staff account created on approval. */
  @Prop({ type: Types.ObjectId })
  staffId?: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}
export type StaffApplicationRecord = StaffApplication & { _id: Types.ObjectId };
export const StaffApplicationSchema = SchemaFactory.createForClass(StaffApplication);
