import { Resend } from "resend";
import { env } from "../../config/env.js";

export async function sendOrderConfirmation(to: string, orderNo: string, total: number) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return;
  const resend = new Resend(env.RESEND_API_KEY);
  await resend.emails.send({
    from: env.EMAIL_FROM,
    to,
    subject: `Your Hanoot Shop order ${orderNo}`,
    text: `Thank you for your order. Order number: ${orderNo}. Total: ৳${total.toFixed(2)}.`,
  });
}
