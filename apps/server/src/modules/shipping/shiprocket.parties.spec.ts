import { shiprocketParties } from "./shiprocket.provider";

const address = {
  name: "Ravi Kumar",
  phone: "+919876543210",
  line1: "12 MG Road",
  line2: "",
  city: "Hyderabad",
  state: "Telangana",
  pin: "500011",
};

describe("shiprocketParties", () => {
  it("one party when the buyer and the delivery phone match", () => {
    const p = shiprocketParties({ address, buyerPhone: "+919876543210" });
    expect(p).toMatchObject({ billing_phone: "9876543210", shipping_is_billing: true });
    expect(p).not.toHaveProperty("shipping_phone");
  });

  it("tracking updates go to the buyer; the courier calls the delivery phone", () => {
    const p = shiprocketParties({ address, buyerPhone: "+919000000001" });
    expect(p).toMatchObject({
      billing_phone: "9000000001",
      shipping_is_billing: false,
      shipping_phone: "9876543210",
      shipping_customer_name: "Ravi",
      shipping_last_name: "Kumar",
      shipping_pincode: "500011",
    });
  });

  it("falls back to the address phone", () => {
    expect(shiprocketParties({ address })).toMatchObject({
      billing_phone: "9876543210",
      shipping_is_billing: true,
    });
  });
});
