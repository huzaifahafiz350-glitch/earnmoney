import { HttpError } from "../util";

/**
 * UddoktaPay integration (https://uddoktapay.readme.io).
 *  - Create charge: POST {base}/api/checkout-v2  (header RT-UDDOKTAPAY-API-KEY)
 *  - Verify:        POST {base}/api/verify-payment { invoice_id } → status COMPLETED | PENDING | ERROR
 *  - Webhook:       carries RT-UDDOKTAPAY-API-KEY header; we compare it AND re-verify server-to-server.
 * Query parameters on the return URL are never treated as proof of payment.
 */
export type UddoktaVerify = {
  full_name?: string;
  email?: string;
  amount: string;
  fee?: string;
  charged_amount?: string;
  invoice_id: string;
  metadata?: Record<string, unknown>;
  payment_method?: string;
  sender_number?: string;
  transaction_id?: string;
  date?: string;
  status: "COMPLETED" | "PENDING" | "ERROR" | string;
  message?: string;
};

export class UddoktaPay {
  constructor(private baseUrl: string, private apiKey: string, private fetcher: typeof fetch = fetch) {
    if (!/^https:\/\//.test(baseUrl)) throw new HttpError(500, "gateway_misconfigured", "Gateway base URL must be https");
  }

  private headers() {
    return { "Content-Type": "application/json", Accept: "application/json", "RT-UDDOKTAPAY-API-KEY": this.apiKey };
  }

  async createCharge(input: {
    fullName: string; email: string; amountTaka: string; metadata: Record<string, string>;
    redirectUrl: string; cancelUrl: string; webhookUrl: string;
  }): Promise<string> {
    const res = await this.fetcher(`${this.baseUrl.replace(/\/$/, "")}/api/checkout-v2`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        full_name: input.fullName, email: input.email, amount: input.amountTaka, metadata: input.metadata,
        redirect_url: input.redirectUrl, return_type: "GET", cancel_url: input.cancelUrl, webhook_url: input.webhookUrl,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; payment_url?: string };
    if (!res.ok || !data.status || !data.payment_url) {
      throw new HttpError(502, "gateway_error", data.message ?? "Payment gateway is unavailable. Please try again.");
    }
    return data.payment_url;
  }

  async verify(invoiceId: string): Promise<UddoktaVerify> {
    const res = await this.fetcher(`${this.baseUrl.replace(/\/$/, "")}/api/verify-payment`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ invoice_id: invoiceId }),
    });
    const data = (await res.json().catch(() => null)) as UddoktaVerify | null;
    if (!res.ok || !data) throw new HttpError(502, "gateway_error", "Could not verify payment with the gateway");
    return data;
  }
}
