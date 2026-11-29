// Framework-neutral PAY402 engine.
//
// For each request to a priced route it decides one of:
//  - allow: the request was paid with `X-PAY402: <intentId>` (redeemed once
//    with 100Pay) or with an x402 `PAYMENT-SIGNATURE` (verified and settled
//    by the facilitator before the handler runs);
//  - respond 402: unpaid. The response carries an x402 v2 PaymentRequired
//    (header + body) with USDC-on-Base requirements when x402 payouts are on
//    (payTo.base in code, or the USDC wallet linked in the 100Pay dashboard),
//    and a `pay402` extension with a 100Pay payment intent (1-hour checkout
//    link, status URL, quotes) for agents without a crypto wallet;
//  - skip: not a priced route.

import { Pay402Client, Pay402ApiError, IntentView, SyncResult, SDK_VERSION } from "./client";
import type {
  HttpMethod,
  Pay402Config,
  Pay402Decision,
  Pay402IntentInfo,
  Pay402Request,
  Pay402Route,
  PaymentRequired,
  PaymentRequirements,
  Price,
  PriceContext,
} from "./types";
import {
  CompiledPath,
  compilePath,
  escapeHtml,
  fromBase64Json,
  matchPath,
  normalizeDecimal,
  normalizeMethod,
  normalizePath,
  sha256Hex,
  stableStringify,
  toAtomicUnits,
  toBase64Json,
} from "./util";

export const BASE_NETWORK = "eip155:8453";
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const DEFAULT_FACILITATOR = "https://facilitator.100pay.co";
const USD_PEGGED = new Set(["USD", "USDC", "USDT"]);
const INTENT_CACHE_MS = 60_000;
const INTENT_CACHE_MAX = 1000;

export const PAY402_INFO_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["intentId", "checkoutUrl", "statusUrl", "expiresAt"],
  properties: {
    version: { type: "integer" },
    intentId: { type: "string", description: "Send as the X-PAY402 header after paying" },
    status: { type: "string" },
    checkoutUrl: { type: "string", format: "uri", description: "100Pay checkout page (valid 1 hour)" },
    statusUrl: { type: "string", format: "uri", description: "Poll until paid is true" },
    expiresAt: { type: "string", format: "date-time" },
    amount: { type: "object" },
    quotes: { type: "array" },
    retry: { type: "object" },
    seller: { type: "object" },
    mcp: { type: "object" },
    appLinks: { type: "object" },
  },
} as const;

interface CompiledRoute {
  route: Pay402Route;
  method: HttpMethod;
  path: CompiledPath;
}

interface ResolvedPrice {
  amount: string;
  currency: string;
  dynamic: boolean;
  queryHash: string | null;
  bodyHash: string | null;
}

export class Pay402Engine {
  readonly client: Pay402Client;
  private readonly routes: CompiledRoute[];
  private readonly log: Pick<Console, "info" | "warn" | "error">;
  private readonly fetchImpl: typeof fetch;
  private readonly facilitatorUrl: string;
  private readonly intentCache = new Map<string, { intent: IntentView; at: number }>();
  private syncPromise: Promise<SyncResult> | null = null;
  sellerSlug: string | null = null;
  lastSync: SyncResult | null = null;
  /** x402 payout address learned from 100Pay (sync and intent responses). */
  private remotePayTo: string | null = null;

  constructor(readonly config: Pay402Config) {
    if (!config || typeof config !== "object") throw new Error("pay402: config is required");
    if (!config.service?.name || !config.service?.baseUrl) {
      throw new Error("pay402: service.name and service.baseUrl are required");
    }
    if (!Array.isArray(config.routes) || !config.routes.length) {
      throw new Error("pay402: at least one route is required");
    }
    if (config.payTo?.base && !/^0x[a-fA-F0-9]{40}$/.test(config.payTo.base)) {
      throw new Error("pay402: payTo.base must be an EVM address");
    }
    this.log = config.logger || console;
    this.fetchImpl = config.fetch || fetch;
    this.client = new Pay402Client({
      secretKey: config.secretKey,
      apiBase: config.apiBase,
      fetch: config.fetch,
    });
    this.facilitatorUrl = String(config.facilitator?.url || DEFAULT_FACILITATOR).replace(/\/+$/, "");
    this.routes = config.routes
      .map((route) => {
        if (!route.name) throw new Error(`pay402: route ${route.method} ${route.path} needs a name`);
        if (!route.price) throw new Error(`pay402: route ${route.method} ${route.path} needs a price`);
        return { route, method: normalizeMethod(route.method), path: compilePath(route.path) };
      })
      .sort((a, b) => b.path.specificity - a.path.specificity);
  }

  // ─── Catalog sync ─────────────────────────────────────────────────────────

  catalogPayload() {
    return {
      service: this.config.service,
      endpoints: this.routes.map(({ route, method, path }) => {
        const price = typeof route.price === "function" ? null : route.price;
        return {
          method,
          path: path.pattern,
          name: route.name,
          description: route.description || "",
          pricing: price
            ? {
                type: "fixed",
                amount: normalizeDecimal(price.amount, `${method} ${path.pattern} price`),
                currency: String(price.currency || "USD").toUpperCase(),
              }
            : {
                type: "dynamic",
                currency: String(route.priceRange?.currency || "USD").toUpperCase(),
                min: route.priceRange?.min !== undefined ? String(route.priceRange.min) : null,
                max: route.priceRange?.max !== undefined ? String(route.priceRange.max) : null,
              },
          inputSchema: route.inputSchema || null,
          outputSchema: route.outputSchema || null,
          mimeType: route.mimeType || "application/json",
        };
      }),
      mode: "replace" as const,
      sdkVersion: SDK_VERSION,
      // Only an address set in code is sent; otherwise the USDC wallet linked
      // in the 100Pay dashboard stays in charge of x402 payouts.
      ...(this.config.payTo?.base ? { payTo: { base: this.config.payTo.base } } : {}),
      ...(typeof this.config.acceptPay === "boolean" ? { acceptPay: this.config.acceptPay } : {}),
    };
  }

  /** Upload the route catalog to 100Pay (idempotent; unchanged catalogs are no-ops). */
  async sync(): Promise<SyncResult> {
    const result = await this.client.sync(this.catalogPayload());
    this.lastSync = result;
    this.sellerSlug = result.seller?.slug || null;
    this.rememberPayTo(result.seller?.payTo);
    const verb = result.unchanged ? "unchanged" : "synced";
    this.log.info(
      `PAY402 ${verb} ${result.service?.endpointCount ?? this.routes.length} endpoints → seller "${this.sellerSlug}" (${result.seller?.marketplaceUrl || "marketplace"})`
    );
    for (const warning of result.warnings || []) this.log.warn(`PAY402: ${warning}`);
    return result;
  }

  /** Sync once in the background with backoff; never throws. */
  syncInBackground(): Promise<SyncResult | null> {
    if (!this.syncPromise) {
      this.syncPromise = (async () => {
        let lastError: unknown;
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            return await this.sync();
          } catch (error) {
            lastError = error;
            if (error instanceof Pay402ApiError && error.status < 500 && error.status !== 429) break;
            await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
          }
        }
        this.syncPromise = null;
        throw lastError;
      })();
    }
    return this.syncPromise.catch((error) => {
      this.log.error(`PAY402: catalog sync failed: ${error instanceof Error ? error.message : error}`);
      return null;
    });
  }

  // ─── Request handling ─────────────────────────────────────────────────────

  match(method: string, path: string): { compiled: CompiledRoute; params: Record<string, string> } | null {
    const upper = String(method || "").toUpperCase();
    for (const compiled of this.routes) {
      if (compiled.method !== upper) continue;
      const params = matchPath(compiled.path, path);
      if (params) return { compiled, params };
    }
    return null;
  }

  private async resolvePrice(
    route: Pay402Route,
    req: Pay402Request,
    params: Record<string, string>
  ): Promise<ResolvedPrice> {
    const dynamic = typeof route.price === "function";
    let price: Price;
    if (typeof route.price === "function") {
      const ctx: PriceContext = {
        method: normalizeMethod(req.method),
        path: normalizePath(req.path),
        params,
        query: req.query || {},
        body: req.body,
        headers: req.headers,
      };
      price = await route.price(ctx);
    } else {
      price = route.price;
    }
    const amount = normalizeDecimal(price?.amount as string, "price amount");
    if (!/[1-9]/.test(amount)) throw new Error("price must be greater than zero");
    return {
      amount,
      currency: String(price.currency || "USD").toUpperCase(),
      dynamic,
      queryHash: dynamic ? await sha256Hex(stableStringify(req.query || {})) : null,
      bodyHash: dynamic ? await sha256Hex(stableStringify(req.body ?? null)) : null,
    };
  }

  /** Keep the payout address 100Pay reports (null when x402 payouts are off). */
  private rememberPayTo(payTo: { base?: string | null } | undefined): void {
    if (!payTo || !("base" in payTo)) return;
    const base = payTo.base;
    this.remotePayTo = typeof base === "string" && /^0x[a-fA-F0-9]{40}$/.test(base) ? base : null;
  }

  /**
   * Base address for x402 payouts: `config.payTo.base` when set in code,
   * otherwise the 100Pay USDC wallet linked in the dashboard (learned at sync
   * and refreshed with every payment intent).
   */
  payToBase(): string | null {
    return this.config.payTo?.base || this.remotePayTo;
  }

  x402Requirements(price: { amount: string; currency: string }): PaymentRequirements | null {
    const payTo = this.payToBase();
    if (!payTo || !USD_PEGGED.has(price.currency)) return null;
    return {
      scheme: "exact",
      network: BASE_NETWORK,
      amount: toAtomicUnits(price.amount, 6),
      asset: BASE_USDC,
      payTo,
      maxTimeoutSeconds: this.config.maxTimeoutSeconds ?? 300,
      extra: { name: "USD Coin", version: "2" },
    };
  }

  async handle(req: Pay402Request): Promise<Pay402Decision> {
    const method = String(req.method || "").toUpperCase();
    if (method === "OPTIONS" || method === "HEAD") return { type: "skip" };
    const matched = this.match(method, req.path);
    if (!matched) return { type: "skip" };
    const { compiled, params } = matched;

    // Domain-ownership probe from 100Pay: answer without creating an intent.
    if (req.header("x-pay402-probe")) {
      return {
        type: "respond",
        status: 402,
        headers: { "cache-control": "no-store" },
        body: { pay402Probe: true, seller: this.sellerSlug, service: this.config.service.key || "default" },
      };
    }

    let price: ResolvedPrice;
    try {
      price = await this.resolvePrice(compiled.route, req, params);
    } catch (error) {
      // Never fall back to a free call.
      this.log.error(
        `PAY402: price for ${method} ${compiled.path.pattern} failed: ${error instanceof Error ? error.message : error}`
      );
      return {
        type: "respond",
        status: 500,
        headers: { "cache-control": "no-store" },
        body: { error: "Could not compute the price for this request" },
      };
    }

    let reason: string | undefined;

    const intentHeader = req.header("x-pay402")?.trim();
    if (intentHeader) {
      try {
        const result = await this.client.redeem(intentHeader, {
          method,
          path: normalizePath(req.path),
          amount: price.amount,
          currency: price.currency,
          queryHash: price.queryHash,
          bodyHash: price.bodyHash,
        });
        if (result.ok) {
          return {
            type: "allow",
            paidWith: {
              rail: "pay402",
              intentId: result.intentId,
              symbol: result.paidWith?.symbol ?? null,
              amount: result.paidWith?.amount ?? null,
            },
            headers: { "x-pay402-receipt": result.intentId },
          };
        }
        if (result.status === "pending" && result.intent) {
          return this.paymentRequired(req, compiled.route, price, result.intent, "Payment not completed yet");
        }
        reason = `X-PAY402 ${result.status}${result.reason ? `: ${result.reason}` : ""}`;
      } catch (error) {
        this.log.error(`PAY402: redeem failed: ${error instanceof Error ? error.message : error}`);
        return {
          type: "respond",
          status: 503,
          headers: { "retry-after": "3", "cache-control": "no-store" },
          body: { error: "Could not verify the payment with 100Pay. Retry shortly with the same X-PAY402 header." },
        };
      }
    }

    const requirements = this.x402Requirements(price);
    const signature = req.header("payment-signature");
    if (signature) {
      if (!requirements) {
        reason = "x402 payments are not accepted for this endpoint";
      } else {
        const outcome = await this.settleX402(signature, requirements);
        if (outcome.ok) {
          return {
            type: "allow",
            paidWith: {
              rail: "x402",
              transaction: outcome.settlement.transaction,
              network: outcome.settlement.network,
              payer: outcome.settlement.payer,
            },
            headers: { "payment-response": toBase64Json(outcome.settlement) },
          };
        }
        reason = outcome.reason;
      }
    }

    return this.unpaid(req, compiled.route, price, reason);
  }

  // ─── x402 ─────────────────────────────────────────────────────────────────

  private async facilitator(path: "/verify" | "/settle", body: unknown): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await this.fetchImpl(`${this.facilitatorUrl}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(this.config.facilitator?.headers || {}) },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok && path === "/verify" && json?.isValid === undefined) {
        throw new Error(`facilitator ${path} returned ${response.status}`);
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  private async settleX402(
    header: string,
    requirements: PaymentRequirements
  ): Promise<{ ok: true; settlement: any } | { ok: false; reason: string }> {
    let payload: any;
    try {
      payload = fromBase64Json(header);
    } catch {
      return { ok: false, reason: "PAYMENT-SIGNATURE is not valid base64 JSON" };
    }
    const accepted = payload?.accepted || {};
    const matches =
      payload?.x402Version === 2 &&
      accepted.scheme === requirements.scheme &&
      accepted.network === requirements.network &&
      String(accepted.asset || "").toLowerCase() === requirements.asset.toLowerCase() &&
      String(accepted.payTo || "").toLowerCase() === requirements.payTo.toLowerCase() &&
      String(accepted.amount) === requirements.amount;
    if (!matches) return { ok: false, reason: "payment does not match this endpoint's requirements" };

    const body = { x402Version: 2, paymentPayload: payload, paymentRequirements: requirements };
    try {
      const verification = await this.facilitator("/verify", body);
      if (!verification?.isValid) {
        return { ok: false, reason: `payment invalid: ${verification?.invalidReason || "rejected"}` };
      }
      const settlement = await this.facilitator("/settle", body);
      if (!settlement?.success) {
        return { ok: false, reason: `settlement failed: ${settlement?.errorReason || "unknown"}` };
      }
      return { ok: true, settlement };
    } catch (error) {
      this.log.error(`PAY402: facilitator error: ${error instanceof Error ? error.message : error}`);
      return { ok: false, reason: "payment facilitator unavailable" };
    }
  }

  // ─── 402 responses ────────────────────────────────────────────────────────

  private async unpaid(
    req: Pay402Request,
    route: Pay402Route,
    price: ResolvedPrice,
    reason?: string
  ): Promise<Pay402Decision> {
    const payerEmail = req.header("x-pay402-payer-email")?.trim() || null;
    const path = normalizePath(req.path);
    const cacheKey = [req.method, path, price.amount, price.currency, price.queryHash, price.bodyHash, payerEmail, req.ip].join("|");
    const now = Date.now();
    let intent: IntentView | null = null;

    const cached = this.intentCache.get(cacheKey);
    if (cached && now - cached.at < INTENT_CACHE_MS && Date.parse(cached.intent.expiresAt) - now > 120_000) {
      intent = cached.intent;
    } else {
      try {
        intent = await this.client.createIntent({
          method: String(req.method).toUpperCase(),
          endpointPath: this.match(req.method, req.path)!.compiled.path.pattern,
          path,
          url: req.url,
          amount: price.amount,
          currency: price.currency,
          queryHash: price.queryHash,
          bodyHash: price.bodyHash,
          payerEmail,
        });
        this.rememberPayTo(intent.payTo);
        this.intentCache.set(cacheKey, { intent, at: now });
        if (this.intentCache.size > INTENT_CACHE_MAX) {
          this.intentCache.delete(this.intentCache.keys().next().value as string);
        }
      } catch (error) {
        this.log.error(`PAY402: could not create a payment intent: ${error instanceof Error ? error.message : error}`);
      }
    }

    if (!intent && !this.x402Requirements(price)) {
      return {
        type: "respond",
        status: 503,
        headers: { "retry-after": "5", "cache-control": "no-store" },
        body: { error: "Payment service temporarily unavailable. Retry shortly." },
      };
    }
    return this.paymentRequired(req, route, price, intent, reason);
  }

  private paymentRequired(
    req: Pay402Request,
    route: Pay402Route,
    price: { amount: string; currency: string },
    intent: IntentView | null,
    reason?: string
  ): Pay402Decision {
    const requirements = this.x402Requirements(price);
    const paymentRequired: PaymentRequired = {
      x402Version: 2,
      error: reason || "Payment required",
      resource: {
        url: req.url,
        description: route.description || route.name,
        mimeType: route.mimeType || "application/json",
      },
      accepts: requirements ? [requirements] : [],
      ...(intent ? { extensions: { pay402: { info: toInfo(intent), schema: PAY402_INFO_SCHEMA } } } : {}),
    };
    const message = instructionsFor(route, price, intent, Boolean(requirements));
    return {
      type: "respond",
      status: 402,
      headers: {
        "payment-required": toBase64Json(paymentRequired),
        "cache-control": "no-store",
        ...(intent ? { "x-pay402-intent": intent.intentId } : {}),
      },
      body: { ...paymentRequired, message },
      html: paywallHtml(route, price, intent, message),
    };
  }
}

function toInfo(intent: IntentView): Pay402IntentInfo {
  return {
    version: 1,
    intentId: intent.intentId,
    status: intent.status,
    checkoutUrl: intent.checkoutUrl,
    statusUrl: intent.statusUrl,
    expiresAt: intent.expiresAt,
    amount: intent.amount,
    quotes: intent.quotes,
    retry: { header: "X-PAY402", value: intent.intentId },
    seller: intent.seller,
    mcp: intent.mcp,
    appLinks: intent.appLinks,
    emailed: intent.emailed,
  };
}

function instructionsFor(
  route: Pay402Route,
  price: { amount: string; currency: string },
  intent: IntentView | null,
  x402: boolean
): string {
  const parts: string[] = [];
  if (intent?.instructions) {
    parts.push(intent.instructions);
  } else {
    parts.push(`Payment required: "${route.name}" costs ${price.amount} ${price.currency}.`);
  }
  if (x402) {
    parts.push(
      `x402 clients: pay the USDC requirement in "accepts" (Base) and retry with the PAYMENT-SIGNATURE header.`
    );
  }
  if (intent && !intent.emailed) {
    parts.push(
      `Tip: send the header "X-PAY402-Payer-Email: <your user's email>" and 100Pay will email them the payment link.`
    );
  }
  return parts.join(" ");
}

function paywallHtml(
  route: Pay402Route,
  price: { amount: string; currency: string },
  intent: IntentView | null,
  message: string
): string {
  const button = intent
    ? `<a class="btn" href="${escapeHtml(intent.checkoutUrl)}">Pay with 100Pay</a>
       <p class="muted">Link valid until ${escapeHtml(new Date(intent.expiresAt).toUTCString())}. Then retry this request with the header <code>X-PAY402: ${escapeHtml(intent.intentId)}</code>.</p>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Payment required</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:64px auto;padding:0 16px;color:#111;background:#fff}
.btn{display:inline-block;background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600}
.muted{color:#555;font-size:14px}code{background:#f3f4f6;padding:2px 4px;border-radius:4px}
@media (prefers-color-scheme:dark){body{background:#0b0b0f;color:#eee}.muted{color:#aaa}code{background:#1f2937}}</style></head>
<body><h1>402 · Payment required</h1>
<p><strong>${escapeHtml(route.name)}</strong> costs <strong>${escapeHtml(`${price.amount} ${price.currency}`)}</strong>.</p>
${button}
<p class="muted">${escapeHtml(message)}</p>
<p class="muted">Powered by <a href="https://100pay.co/pay402">PAY402 by 100Pay</a></p></body></html>`;
}
