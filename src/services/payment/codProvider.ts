import type { PaymentProvider } from "./paymentProvider";

export const codProvider: PaymentProvider = {
  async initiate() { return { status: "pending" }; },
  async verify() { return { success: true }; },
  async refund() { return { success: true }; },
};
