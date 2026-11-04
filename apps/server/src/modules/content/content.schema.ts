import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import type { Types } from "mongoose";

/** `tips` (06d Exposure tips). Indexes: slug unique · { published, category, featured, order } · text(title, summary). */
@Schema({ collection: "tips", versionKey: false, timestamps: true })
export class TipDoc {
  @Prop({ required: true })
  slug: string;

  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  summary: string;

  @Prop({ type: [String], default: [] })
  body: string[];

  @Prop({ required: true })
  category: "at_work" | "at_night" | "on_the_move";

  @Prop({ default: 2 })
  readMinutes: number;

  @Prop({ default: false })
  featured: boolean;

  @Prop({ default: 100 })
  order: number;

  @Prop({ default: true })
  published: boolean;
}
export type TipRecord = TipDoc & { _id: Types.ObjectId };
export const TipDocSchema = SchemaFactory.createForClass(TipDoc);

/** `faqs`. Index: { page, order } · text(question, answer). */
@Schema({ collection: "faqs", versionKey: false })
export class FaqDoc {
  @Prop({ required: true })
  page: "science" | "general";

  @Prop({ required: true })
  question: string;

  @Prop({ required: true })
  answer: string;

  @Prop({ default: 100 })
  order: number;
}
export type FaqRecord = FaqDoc & { _id: Types.ObjectId };
export const FaqDocSchema = SchemaFactory.createForClass(FaqDoc);

/** `lab_results`: the Science page table (CSIR-NPL report figures). */
@Schema({ collection: "lab_results", versionKey: false })
export class LabResultDoc {
  @Prop({ required: true })
  band: string;

  @Prop({ required: true })
  frequencyLabel: string;

  @Prop({ required: true })
  attenuationDb: number;

  @Prop({ required: true })
  blockedPct: number;

  @Prop({ required: true })
  condition: "new" | "after_100_washes";

  @Prop({ default: 100 })
  order: number;
}
export const LabResultDocSchema = SchemaFactory.createForClass(LabResultDoc);

/** `lab_reports`: downloadable test reports (PDF in storage). */
@Schema({ collection: "lab_reports", versionKey: false })
export class LabReportDoc {
  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  standard: string;

  @Prop({ required: true })
  lab: string;

  @Prop({ required: true })
  fileKey: string;

  @Prop({ required: true })
  publishedAt: Date;
}
export type LabReportRecord = LabReportDoc & { _id: Types.ObjectId };
export const LabReportDocSchema = SchemaFactory.createForClass(LabReportDoc);

/** `contact_messages`. */
@Schema({
  collection: "contact_messages",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class ContactMessageDoc {
  @Prop({ type: Object })
  userId?: Types.ObjectId;

  @Prop({ required: true })
  firstName: string;

  @Prop({ default: "" })
  lastName: string;

  @Prop({ required: true })
  email: string;

  @Prop()
  phone?: string;

  @Prop({ required: true })
  message: string;

  /** new → replied (a staff answer was emailed) → closed; or spam. */
  @Prop({ default: "new" })
  status: ContactStatus;

  /** Staff answers, emailed to the customer (admin portal → Queries). */
  @Prop({ type: [Object], default: [] })
  replies: { message: string; byEmail: string; byName: string; at: Date }[];

  createdAt: Date;
}
export const CONTACT_STATUSES = ["new", "replied", "closed", "spam"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export const ContactMessageDocSchema = SchemaFactory.createForClass(ContactMessageDoc);

/** `newsletter_subscribers`: double opt-in. Indexes: email unique · token unique. */
@Schema({ collection: "newsletter_subscribers", versionKey: false, timestamps: true })
export class NewsletterSubscriberDoc {
  @Prop({ required: true })
  email: string;

  @Prop({ default: "footer" })
  source: string;

  /** Confirm / unsubscribe links. */
  @Prop({ required: true })
  token: string;

  /** Set when the confirmation link is clicked (consent). */
  @Prop()
  consentAt?: Date;

  @Prop()
  unsubscribedAt?: Date;
}
export type NewsletterSubscriberRecord = NewsletterSubscriberDoc & { _id: Types.ObjectId };
export const NewsletterSubscriberDocSchema = SchemaFactory.createForClass(NewsletterSubscriberDoc);
