import { Inject, Injectable } from "@nestjs/common";
import { formatINR, paise } from "@eswear/shared";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import type { Channel } from "../notifications/notification.types";
import { NotificationsService } from "../notifications/notifications.service";
import type { OrderMessageData, TemplateKey } from "../notifications/templates";
import { UsersService } from "../users/users.service";
import type { OrderRecord } from "./order.schema";

type OrderTemplate =
  "order.confirmed" | "order.shipped" | "order.out_for_delivery" | "order.delivered" | "order.cancelled";

export const itemsSummary = (order: Pick<OrderRecord, "items">) => {
  const [first, ...rest] = order.items;
  if (!first) return "";
  return `${first.qty > 1 ? `${first.qty} × ` : ""}${first.title}${rest.length ? ` + ${rest.length} more` : ""}`;
};

/**
 * Sends order / return messages: email (if we have one), WhatsApp (when MSG91
 * WhatsApp is set up), else SMS (when its DLT template exists). Also tells the
 * sales inbox about each paid order.
 */
@Injectable()
export class OrderNotifier {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly users: UsersService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  orderUrl(order: Pick<OrderRecord, "_id">) {
    return `${this.cfg.WEB_URL.replace(/\/$/, "")}/account/orders/${order._id.toString()}`;
  }

  async orderMessage(order: OrderRecord, template: OrderTemplate): Promise<void> {
    const user = await this.users.findById(order.userId.toString());
    const data: OrderMessageData = {
      firstName: user?.firstName ?? "",
      orderNumber: order.number,
      itemsSummary: itemsSummary(order),
      total: formatINR(paise(order.totals.total)),
      etaLabel: order.delivery.etaLabel,
      courier: order.shipment?.courier ?? null,
      trackingUrl: order.shipment?.trackingUrl ?? null,
      orderUrl: this.orderUrl(order),
    };
    await this.send(
      template,
      order,
      template === "order.cancelled"
        ? {
            ...data,
            // Prepaid: everything paid goes back. COD: nothing was collected.
            refund: order.payment.method === "cod" ? null : formatINR(paise(order.totals.total)),
          }
        : data,
    );
  }

  /** "New order" email to the sales inbox (CONTACT_INBOX), after payment. */
  async salesAlert(order: OrderRecord): Promise<void> {
    const a = order.shippingAddress;
    await this.notifications.send({
      to: { email: this.cfg.CONTACT_INBOX },
      template: "order.internal",
      channels: ["email"],
      data: {
        orderNumber: order.number,
        total: formatINR(paise(order.totals.total)),
        payment: order.payment.display,
        lines: order.items.map((l) => `${l.qty > 1 ? `${l.qty} × ` : ""}${l.title} · ${l.detail}`),
        customer: a.name,
        phone: order.contact.phone,
        email: order.contact.email,
        address: [a.line1, a.line2, `${a.city}, ${a.state} ${a.pin}`].filter(Boolean).join(", "),
        eta: order.delivery.etaLabel,
      },
    });
  }

  /** Generic send with the channel rules; used for returns too. */
  async send<K extends TemplateKey>(
    template: K,
    order: OrderRecord,
    data: Parameters<NotificationsService["send"]>[0]["data"] & object,
  ) {
    const channels: Channel[] = [];
    const email = order.contact.email ?? (await this.users.findById(order.userId.toString()))?.email;
    if (email) channels.push("email");
    // WhatsApp first once MSG91 WhatsApp is live (approved templates); then SMS
    // is only a fallback. Real SMS needs a DLT template; dev providers print anything.
    const whatsapp = this.cfg.WHATSAPP_PROVIDER === "msg91";
    if (whatsapp) channels.push("whatsapp");
    else if (this.cfg.SMS_PROVIDER !== "msg91" || this.cfg.MSG91_TEMPLATE_IDS[template]) channels.push("sms");
    if (!channels.length) return;
    await this.notifications.send({
      userId: order.userId.toString(),
      to: { email: email ?? undefined, phone: order.contact.phone },
      template,
      channels,
      data: data as never,
    });
  }
}
