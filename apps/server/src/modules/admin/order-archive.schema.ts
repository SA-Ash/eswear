import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";

/**
 * `order_archive`: imported order history that has no order in our database
 * (e.g. orders from an old system). Index (migration): { source, number } unique.
 */
@Schema({ collection: "order_archive", versionKey: false })
export class OrderArchive {
  @Prop({ required: true })
  source: string;

  @Prop({ required: true })
  number: string;

  /** The row as imported (column → value). */
  @Prop({ type: Object, required: true })
  fields: Record<string, string>;

  @Prop({ required: true })
  importedAt: Date;

  @Prop()
  importedBy?: string;
}

export const OrderArchiveSchema = SchemaFactory.createForClass(OrderArchive);
