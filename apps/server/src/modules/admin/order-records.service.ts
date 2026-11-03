import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { ErrorCode, formatINR, paise } from "@eswear/shared";
import { csvObjects, toCsv } from "../../common/csv/csv";
import { AppException } from "../../common/errors/app.exception";
import { OrderDoc, type OrderRecord } from "../orders/order.schema";
import { OrderArchive } from "./order-archive.schema";
import type { StaffUser } from "./staff.service";

/** Most rows one export / one import call handles (the portal sends imports in batches). */
export const EXPORT_MAX = 10_000;
export const IMPORT_MAX = 500;

/** Header names (normalised) that hold the order number. */
const NUMBER_COLUMNS = ["order_number", "number", "order_no", "order", "channel_order_id", "order_id"];
const norm = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

const ist = (d: Date | undefined | null) =>
  d
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(d)
    : "";

export interface ImportResult {
  rows: number;
  /** Rows attached to an order we have (same number). */
  matched: string[];
  /** Rows kept in the archive (no such order here). */
  archived: string[];
  skipped: { row: number; reason: string }[];
}

/** Admin: order history as CSV (download) and CSV import from other systems. */
@Injectable()
export class OrderRecordsService {
  constructor(
    @InjectModel(OrderDoc.name) private readonly orders: Model<OrderDoc>,
    @InjectModel(OrderArchive.name) private readonly archive: Model<OrderArchive>,
  ) {}

  /** Every order matching `filter` as CSV. Money columns only for super admins. */
  async exportCsv(by: StaffUser, filter: Record<string, unknown>): Promise<string> {
    const money = by.role === "super_admin";
    const rows = await this.orders
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(EXPORT_MAX)
      .lean<OrderRecord[]>();
    const columns = [
      "order_number",
      "placed_at",
      "status",
      "customer_name",
      "phone",
      "email",
      "address",
      "city",
      "state",
      "pincode",
      "items",
      "pieces",
      ...(money ? ["payment_method", "total", "refunded"] : []),
      "delivery_eta",
      "awb",
      "courier",
      "shipment_status",
      "delivered_at",
      "imported_from",
    ];
    return toCsv(
      columns,
      rows.map((o) => ({
        order_number: o.number,
        placed_at: ist(o.placedAt ?? o.createdAt),
        status: o.status,
        customer_name: o.shippingAddress?.name,
        phone: o.contact.phone,
        email: o.contact.email,
        address: [o.shippingAddress?.line1, o.shippingAddress?.line2].filter(Boolean).join(", "),
        city: o.shippingAddress?.city,
        state: o.shippingAddress?.state,
        pincode: o.shippingAddress?.pin,
        items: o.items
          .map((l) => `${l.qty} x ${l.title} (${l.picks.map((p) => p.sku).join(" + ")})`)
          .join("; "),
        pieces: o.items.reduce((n, l) => n + l.pairs, 0),
        payment_method: o.payment.method,
        total: formatINR(paise(o.totals.total)),
        refunded: formatINR(paise(o.totals.refunded ?? 0)),
        delivery_eta: o.delivery.etaLabel,
        awb: o.shipment?.awb,
        courier: o.shipment?.courier,
        shipment_status: o.shipment?.status,
        delivered_at: ist(o.deliveredAt),
        imported_from: (o.imported ?? []).map((i) => i.source).join(", "),
      })),
    );
  }

  /** Imported rows with no order here, newest first. */
  async listArchive(q: { source?: string; page: number; pageSize: number }) {
    const filter = q.source ? { source: q.source } : {};
    const [items, total] = await Promise.all([
      this.archive
        .find(filter)
        .sort({ importedAt: -1, number: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean(),
      this.archive.countDocuments(filter),
    ]);
    return {
      items: items.map((a) => ({
        id: a._id.toString(),
        source: a.source,
        number: a.number,
        fields: a.fields,
        importedAt: a.importedAt,
      })),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }

  async archiveCsv(source?: string): Promise<string> {
    const rows = await this.archive
      .find(source ? { source } : {})
      .sort({ number: 1 })
      .limit(EXPORT_MAX)
      .lean();
    const extra = [...new Set(rows.flatMap((r) => Object.keys(r.fields)))];
    return toCsv(
      ["source", "imported_at", ...extra],
      rows.map((r) => ({ source: r.source, imported_at: ist(r.importedAt), ...r.fields })),
    );
  }

  /**
   * Imports CSV rows (with a header and an order-number column). A row whose
   * number matches one of our orders is attached to it (`imported`, one entry per
   * source: re-importing replaces it); any other row goes to `order_archive`.
   * Our own order data (status, items, money) is never changed.
   */
  async importCsv(by: StaffUser, source: string, csv: string): Promise<ImportResult> {
    const rows = csvObjects(csv);
    if (!rows.length)
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "The file has no rows under its header",
      );
    if (rows.length > IMPORT_MAX)
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        `At most ${IMPORT_MAX} rows per upload`,
      );
    const numberKey = Object.keys(rows[0]!).find((k) => NUMBER_COLUMNS.includes(norm(k)));
    if (!numberKey)
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "No order number column. Name one of the columns order_number (or channel_order_id).",
      );
    const result: ImportResult = { rows: rows.length, matched: [], archived: [], skipped: [] };
    const now = new Date();
    for (const [i, fields] of rows.entries()) {
      const number = fields[numberKey]!.trim();
      if (!number) {
        result.skipped.push({ row: i + 2, reason: "no order number" });
        continue;
      }
      const entry = { source, importedAt: now, fields };
      const existing = await this.orders.findOne({ number: number.toUpperCase() }, { _id: 1 }).lean();
      if (existing) {
        await this.orders.updateOne({ _id: existing._id }, { $pull: { imported: { source } } });
        await this.orders.updateOne({ _id: existing._id }, { $push: { imported: entry } });
        result.matched.push(number.toUpperCase());
      } else {
        await this.archive.updateOne(
          { source, number },
          { $set: { fields, importedAt: now, importedBy: by.email } },
          { upsert: true },
        );
        result.archived.push(number);
      }
    }
    return result;
  }
}
