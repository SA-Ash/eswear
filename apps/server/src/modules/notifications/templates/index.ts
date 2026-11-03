import {
  orderCancelled,
  type OrderCancelledData,
  orderConfirmed,
  orderDelivered,
  orderInternal,
  type NewOrderInternalData,
  type OrderMessageData,
  orderOutForDelivery,
  orderShipped,
  returnPickupScheduled,
  returnRefunded,
  returnRequested,
  type ReturnMessageData,
} from "./orders";
import {
  otpContact,
  type OtpData,
  otpLogin,
  otpReset,
  otpSignup,
  otpStaffEmailCurrent,
  otpStaffEmailNew,
  otpStaffLogin,
} from "./otp";
import {
  contactInternal,
  type ContactInternalData,
  contactReceived,
  type ContactReceivedData,
  newsletterConfirm,
  type NewsletterConfirmData,
} from "./support";
import { accountDeleted, type AccountDeletedData } from "./privacy";
import { opsAlert, type OpsAlertData } from "./ops";
import {
  staffAccessRequest,
  type StaffAccessRequestData,
  staffEmailChanged,
  type StaffEmailChangedData,
} from "./staff";
import { backInStock, type BackInStockData } from "./stock";
import { refillPaymentFailed, refillReminder, type RefillMessageData } from "./refill";
import type { NotificationTemplate } from "./template.types";

/** Template registry: key → template, with its data type in TemplateData. */
export interface TemplateData {
  "otp.signup": OtpData;
  "otp.reset": OtpData;
  "otp.contact": OtpData;
  "otp.login": OtpData;
  "otp.staff_login": OtpData;
  "otp.staff_email_current": OtpData;
  "otp.staff_email_new": OtpData;
  "order.confirmed": OrderMessageData;
  "order.shipped": OrderMessageData;
  "order.out_for_delivery": OrderMessageData;
  "order.delivered": OrderMessageData;
  "order.cancelled": OrderCancelledData;
  "order.internal": NewOrderInternalData;
  "return.requested": ReturnMessageData;
  "return.pickup_scheduled": ReturnMessageData;
  "return.refunded": ReturnMessageData;
  "refill.reminder": RefillMessageData;
  "refill.payment_failed": RefillMessageData;
  "contact.received": ContactReceivedData;
  "contact.internal": ContactInternalData;
  "newsletter.confirm": NewsletterConfirmData;
  "stock.back_in_stock": BackInStockData;
  "ops.alert": OpsAlertData;
  "staff.access_request": StaffAccessRequestData;
  "staff.email_changed": StaffEmailChangedData;
  "account.deleted": AccountDeletedData;
}

export type TemplateKey = keyof TemplateData;

export const TEMPLATES: { [K in TemplateKey]: NotificationTemplate<TemplateData[K]> } = {
  "otp.signup": otpSignup,
  "otp.reset": otpReset,
  "otp.contact": otpContact,
  "otp.login": otpLogin,
  "otp.staff_login": otpStaffLogin,
  "otp.staff_email_current": otpStaffEmailCurrent,
  "otp.staff_email_new": otpStaffEmailNew,
  "order.confirmed": orderConfirmed,
  "order.shipped": orderShipped,
  "order.out_for_delivery": orderOutForDelivery,
  "order.delivered": orderDelivered,
  "order.cancelled": orderCancelled,
  "order.internal": orderInternal,
  "return.requested": returnRequested,
  "return.pickup_scheduled": returnPickupScheduled,
  "return.refunded": returnRefunded,
  "refill.reminder": refillReminder,
  "refill.payment_failed": refillPaymentFailed,
  "contact.received": contactReceived,
  "contact.internal": contactInternal,
  "newsletter.confirm": newsletterConfirm,
  "stock.back_in_stock": backInStock,
  "ops.alert": opsAlert,
  "staff.access_request": staffAccessRequest,
  "staff.email_changed": staffEmailChanged,
  "account.deleted": accountDeleted,
};

export type { OrderMessageData, RefillMessageData, ReturnMessageData };
