import type { PaymentProvider } from "./paymentProvider.js";

export const sslcommerzProvider: PaymentProvider = {
  async initiate() {
    // TODO: Integrate SSLCommerz hosted checkout using SSLCOMMERZ_STORE_ID/PASSWORD.
    throw new Error("SSLCommerz is not configured");
  },
  async verify() {
    // TODO: Validate SSLCommerz IPN hash and transaction status.
    throw new Error("SSLCommerz verification is not configured");
  },
  async refund() {
    // TODO: Call SSLCommerz refund API.
    throw new Error("SSLCommerz refund is not configured");
  },
};
