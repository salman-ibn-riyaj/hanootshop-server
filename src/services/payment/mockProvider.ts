import type { PaymentProvider } from "./paymentProvider.js";

export const mockProvider: PaymentProvider = {
  async initiate(order) { return { redirectUrl: `/payments/mock/${order.orderNo}`, status: "pending" }; },
  async verify(payload) {
    if (typeof payload === "object" && payload !== null && "action" in payload && payload.action === "success") return { success: true, transactionId: "MOCK-PAID" };
    return { success: false };
  },
  async refund() { return { success: true }; },
};
