import { Inject, Injectable } from "@nestjs/common";
import PDFDocument from "pdfkit";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { CountersService } from "../../infra/mongo/counters.service";
import { StorageService } from "../../infra/storage/storage.types";
import type { OrderRecord } from "./order.schema";
import { OrdersService } from "./orders.service";

/** Indian financial year of a date, e.g. 2026-10-22 → "26-27". */
export function financialYear(d: Date): string {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

/**
 * GST document numbers: one series per financial year, ≤ 16 characters
 * (GST rule). Invoices `SW/26-27/00001`, credit notes `CN/26-27/00001`.
 */
export async function nextDocumentNumber(counters: CountersService, kind: "SW" | "CN", at = new Date()) {
  const fy = financialYear(at);
  const seq = await counters.next(`${kind === "SW" ? "invoice" : "credit-note"}-${fy}`);
  return `${kind}/${fy}/${String(seq).padStart(5, "0")}`;
}

const rs = (paise: number) =>
  `Rs. ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Tax invoice PDF → storage; `order.invoice = { number, key }`. Idempotent per order. */
@Injectable()
export class InvoiceService {
  constructor(
    private readonly orders: OrdersService,
    private readonly counters: CountersService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async generate(orderId: string): Promise<{ number: string; key: string }> {
    const order = await this.orders.get(orderId);
    if (!order) throw new Error(`Order ${orderId} not found`);
    if (order.invoice) return order.invoice;
    // Number first (and saved) so a retry after a crash reuses it: no gaps from retries.
    const number =
      order.invoiceNumber ?? (await nextDocumentNumber(this.counters, "SW", order.placedAt ?? new Date()));
    if (!order.invoiceNumber) await this.orders.update(null, order._id, { invoiceNumber: number });
    const key = `invoices/${order.number}.pdf`;
    await this.storage.put(key, await this.render(order, number), "application/pdf");
    const invoice = { number, key };
    await this.orders.update(null, order._id, { invoice });
    return invoice;
  }

  private render(order: OrderRecord, number: string): Promise<Buffer> {
    const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Tax invoice ${number}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

    const intraState = order.shippingAddress.state === this.cfg.INVOICE_SELLER_STATE;
    const date = (order.placedAt ?? order.createdAt).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
    });
    const a = order.shippingAddress;

    doc
      .fontSize(18)
      .text("SWEAR", { continued: true })
      .fontSize(10)
      .text("   Tax invoice", { baseline: "alphabetic" });
    doc.moveDown(0.5).fontSize(9).fillColor("#444");
    doc
      .text(this.cfg.INVOICE_SELLER_NAME)
      .text(this.cfg.INVOICE_SELLER_ADDRESS)
      .text(`GSTIN ${this.cfg.INVOICE_SELLER_GSTIN}`);
    doc.moveDown().fillColor("#000").fontSize(10);
    doc.text(`Invoice ${number}    Date ${date}    Order ${order.number}`);
    doc.text(`Place of supply: ${a.state}`);
    doc.moveDown().fontSize(9).text("Bill / ship to", { underline: true });
    doc.text(a.name).text(a.line1).text(a.line2).text(`${a.city}, ${a.state} ${a.pin}`).text(a.phone);
    doc.moveDown();

    const cols = [48, 230, 290, 320, 390, 430, 500];
    const row = (cells: string[], bold = false) => {
      const y = doc.y;
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
      cells.forEach((c, i) => doc.text(c, cols[i]!, y, { width: (cols[i + 1] ?? 560) - cols[i]! - 4 }));
      doc.moveDown(0.6);
    };
    row(["Item", "HSN", "Qty", "Taxable", "GST %", "Tax", "Amount"], true);
    for (const l of order.items) {
      row([
        `${l.title} (${l.detail || l.name})`,
        l.gst.hsn,
        String(l.qty * l.pairs),
        rs(l.gst.taxable),
        `${l.gst.ratePercent}%`,
        rs(l.gst.tax),
        rs(l.total),
      ]);
    }
    const fees = order.totals.delivery + order.totals.codFee;
    if (fees) {
      const itemsTaxable = order.items.reduce((n, l) => n + l.gst.taxable, 0);
      const itemsTax = order.items.reduce((n, l) => n + l.gst.tax, 0);
      row([
        "Delivery & handling",
        "9968",
        "1",
        rs(order.totals.gst.taxable - itemsTaxable),
        "",
        rs(order.totals.gst.tax - itemsTax),
        rs(fees),
      ]);
    }
    doc.moveDown();
    const tax = order.totals.gst.tax;
    doc.font("Helvetica").fontSize(9);
    doc.text(`Taxable value: ${rs(order.totals.gst.taxable)}`, 330);
    if (intraState)
      doc.text(`CGST: ${rs(Math.floor(tax / 2))}    SGST: ${rs(tax - Math.floor(tax / 2))}`, 330);
    else doc.text(`IGST: ${rs(tax)}`, 330);
    if (order.totals.storeCredit) doc.text(`Paid with store credit: ${rs(order.totals.storeCredit)}`, 330);
    doc
      .font("Helvetica-Bold")
      .text(`Invoice total: ${rs(order.totals.total + order.totals.storeCredit)}`, 330);
    doc
      .font("Helvetica")
      .moveDown(2)
      .fontSize(7)
      .fillColor("#666")
      .text("Prices are inclusive of GST. This is a computer-generated invoice.", 48);
    doc.end();
    return done;
  }
}
