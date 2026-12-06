export type PaymentInitiation = {
  redirectUrl?: string;
  status: "pending" | "paid" | "failed" | "cancelled";
};

export interface PaymentProvider {
  initiate(order: { id: string; orderNo: string; total: string }): Promise<PaymentInitiation>;
  verify(payload: unknown): Promise<{ success: boolean; transactionId?: string }>;
  refund(payment: { id: string; amount: string }): Promise<{ success: boolean }>;
}
