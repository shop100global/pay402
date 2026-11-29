// Thin client for the 100Pay PAY402 seller API. Never logs the key.

import { randomId } from "./util";
import type { Pay402IntentInfo } from "./types";

export const SDK_VERSION = "3.0.0";
export const DEFAULT_API_BASE = "https://api.100pay.co/api/v1";

export class Pay402ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
    this.name = "Pay402ApiError";
  }
}

export interface IntentView extends Omit<Pay402IntentInfo, "version"> {
  paid: boolean;
  amountUsd: string;
  instructions: string;
  deduped?: boolean;
  /** Where x402 (USDC on Base) payments go: the seller's 100Pay USDC wallet linked in the dashboard. */
  payTo?: { base: string | null };
}

export interface RedeemResult {
  ok: boolean;
  status: "redeemed" | "pending" | "expired" | "consumed" | "mismatch" | "not_found";
  intentId: string;
  reason?: string;
  intent?: IntentView;
  paidWith?: { rail: string | null; symbol: string | null; amount: string | null };
}

export interface SyncResult {
  seller: {
    slug: string;
    payId: string | null;
    verified: boolean;
    marketplaceUrl: string;
    catalogUrl: string;
    /** x402 payout address on Base (the 100Pay USDC wallet linked in the dashboard), if any. */
    payTo?: { base: string | null };
  };
  service: { id: string; slug: string; endpointCount: number; marketplaceUrl: string };
  created: number;
  updated: number;
  deactivated: number;
  unchanged: boolean;
  warnings: string[];
}

interface ClientOptions {
  secretKey: string;
  apiBase?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class Pay402Client {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: ClientOptions) {
    if (!options.secretKey) throw new Error("pay402: secretKey is required");
    this.base = String(options.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");
    this.fetchImpl = options.fetch || fetch;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  private authHeaders(): Record<string, string> {
    const key = this.options.secretKey;
    return key.startsWith("p402_sk_") ? { "x-pay402-key": key } : { "api-key": key };
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
    retries = method === "GET" ? 2 : 0
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImpl(`${this.base}${path}`, {
          method,
          headers: {
            accept: "application/json",
            "user-agent": `@100pay-hq/pay402/${SDK_VERSION}`,
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
            ...this.authHeaders(),
            ...extraHeaders,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
        const text = await response.text();
        let json: any = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        if (!response.ok) {
          const message =
            (json?.error && (json.error.message || json.error)) ||
            `100Pay API ${method} ${path} failed (${response.status})`;
          throw new Pay402ApiError(String(message), response.status, json?.error?.code);
        }
        return (json?.data ?? json) as T;
      } catch (error) {
        lastError = error;
        const retryable =
          !(error instanceof Pay402ApiError) || error.status >= 500 || error.status === 429;
        if (!retryable || attempt === retries) break;
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  sync(body: unknown): Promise<SyncResult> {
    return this.request("POST", "/pay402/services/sync", body);
  }

  createIntent(body: {
    method: string;
    endpointPath: string;
    path: string;
    url: string;
    amount: string;
    currency: string;
    queryHash?: string | null;
    bodyHash?: string | null;
    payerEmail?: string | null;
  }): Promise<IntentView> {
    return this.request("POST", "/pay402/intents", body);
  }

  redeem(
    intentId: string,
    body: {
      method: string;
      path: string;
      amount: string;
      currency: string;
      queryHash?: string | null;
      bodyHash?: string | null;
    }
  ): Promise<RedeemResult> {
    // Unique per incoming request: a lost response can be retried safely,
    // but a second request can never reuse the first one's redemption.
    return this.request("POST", `/pay402/intents/${encodeURIComponent(intentId)}/redeem`, body, {
      "idempotency-key": `${intentId}:${randomId()}`,
    }, 1);
  }

  getSellerIntent(intentId: string): Promise<IntentView> {
    return this.request("GET", `/pay402/seller/intents/${encodeURIComponent(intentId)}`);
  }

  getProfile(): Promise<unknown> {
    return this.request("GET", "/pay402/seller/profile");
  }
}
