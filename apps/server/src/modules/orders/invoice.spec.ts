import { financialYear } from "./invoice.service";
import { orderStatusForCourier } from "./fulfilment.service";

describe("invoice numbering", () => {
  it("uses the Indian financial year (April–March, IST)", () => {
    expect(financialYear(new Date("2026-10-22T10:00:00Z"))).toBe("26-27");
    expect(financialYear(new Date("2027-03-31T18:00:00Z"))).toBe("26-27"); // 23:30 IST, 31 Mar
    expect(financialYear(new Date("2027-03-31T18:31:00Z"))).toBe("27-28"); // 00:01 IST, 1 Apr
  });
});

describe("courier status mapping", () => {
  it("maps Shiprocket statuses to order statuses", () => {
    expect(orderStatusForCourier("PICKED UP")).toBe("shipped");
    expect(orderStatusForCourier("In Transit")).toBe("shipped");
    expect(orderStatusForCourier("OUT FOR DELIVERY")).toBe("out_for_delivery");
    expect(orderStatusForCourier("Delivered")).toBe("delivered");
    expect(orderStatusForCourier("PICKUP SCHEDULED")).toBeNull();
  });
});
