// @100pay-hq/pay402 v3 — sell API calls to AI agents.
//
//   import { createPay402 } from "@100pay-hq/pay402";
//   const pay402 = createPay402({ secretKey, service, routes, payTo });
//   app.use(express.json());
//   app.use(pay402.express());          // Express
//   export const GET = pay402.next(fn);  // Next.js App Router / fetch runtimes

import { Pay402Engine } from "./engine";
import { expressMiddleware } from "./adapters/express";
import { withFetch, FetchHandler } from "./adapters/fetch";
import type { Pay402Config, Pay402Request, Pay402Route, Price } from "./types";

export * from "./types";
export { Pay402Engine, BASE_NETWORK, BASE_USDC, DEFAULT_FACILITATOR, PAY402_INFO_SCHEMA } from "./engine";
export { Pay402Client, Pay402ApiError, SDK_VERSION } from "./client";
export type { IntentView, RedeemResult, SyncResult } from "./client";
export { toPay402Request } from "./adapters/express";
export { fromFetchRequest } from "./adapters/fetch";
export { catalogHandler, catalogRoute, fetchCatalog, renderCatalogHtml } from "./catalog";

export interface Pay402 {
  engine: Pay402Engine;
  /** Upload the catalog to 100Pay now (also runs automatically on first adapter use). */
  sync(): ReturnType<Pay402Engine["sync"]>;
  /** Express/Connect middleware. */
  express(): ReturnType<typeof expressMiddleware>;
  /** Wrap a Next.js App Router route handler. */
  next<Args extends unknown[]>(handler: FetchHandler<Args>): (request: Request, ...rest: Args) => Promise<Response>;
  /** Wrap any fetch-style handler (Hono, Bun, Workers). */
  fetch<Args extends unknown[]>(handler: FetchHandler<Args>): (request: Request, ...rest: Args) => Promise<Response>;
  /** Low-level: decide what to do with a request. */
  handle(request: Pay402Request): ReturnType<Pay402Engine["handle"]>;
}

export function createPay402(config: Pay402Config): Pay402 {
  const engine = new Pay402Engine(config);
  let started = false;
  const ensureSync = () => {
    if (started || config.syncOnStart === false) return;
    started = true;
    void engine.syncInBackground();
  };
  return {
    engine,
    sync: () => engine.sync(),
    express() {
      ensureSync();
      return expressMiddleware(engine);
    },
    next(handler) {
      ensureSync();
      return withFetch(engine, handler);
    },
    fetch(handler) {
      ensureSync();
      return withFetch(engine, handler);
    },
    handle: (request) => engine.handle(request),
  };
}

// ─── v2 compatibility ───────────────────────────────────────────────────────

interface LegacyRoute {
  name: string;
  description?: string;
  path: string;
  method: string;
  price:
    | { amount: string | number; currency?: string }
    | ((ctx: {
        body: unknown;
        route: { params: Record<string, string>; query: Record<string, unknown>; path: string; method: string; originalUrl: string };
        headers: Record<string, string>;
      }) => Promise<{ amount: string | number; currency?: string }> | { amount: string | number; currency?: string });
}

interface LegacyConfig {
  _100PayApiKey?: string;
  secretKey?: string;
  wallet?: string;
  facilitator?: { url?: string };
  routes: LegacyRoute[];
  /** v3 fields the v2 config never had; set them to keep listing in the marketplace */
  service?: Pay402Config["service"];
  baseUrl?: string;
  serviceName?: string;
  [key: string]: unknown;
}

/**
 * @deprecated v2 API. Use createPay402(). Payments now use 100Pay payment
 * intents (`X-PAY402: pi_…`) and x402 v2; NanoApps upload is gone (the
 * catalog syncs to the 100Pay marketplace instead).
 */
export function withPay402(legacy: LegacyConfig) {
  // eslint-disable-next-line no-console
  console.warn(
    "[pay402] withPay402() is deprecated and will be removed in v4. Use createPay402() — see MIGRATION.md."
  );
  const baseUrl = legacy.service?.baseUrl || legacy.baseUrl || process.env.PAY402_BASE_URL;
  if (!baseUrl) {
    throw new Error("pay402 v3: set service.baseUrl (or PAY402_BASE_URL) so agents know where to call your API");
  }
  const routes: Pay402Route[] = legacy.routes.map((route) => {
    const price = route.price;
    return {
      name: route.name,
      description: route.description,
      path: route.path,
      method: route.method.toUpperCase() as Pay402Route["method"],
      price:
        typeof price === "function"
          ? async (ctx) =>
              (await price({
                body: ctx.body,
                route: { params: ctx.params, query: ctx.query, path: ctx.path, method: ctx.method, originalUrl: ctx.path },
                headers: ctx.headers,
              })) as Price
          : { amount: price.amount, currency: price.currency || "USD" },
    };
  });
  return createPay402({
    secretKey: String(legacy.secretKey || legacy._100PayApiKey || ""),
    service: legacy.service || { name: legacy.serviceName || "API", baseUrl },
    routes,
    payTo: legacy.wallet && /^0x[a-fA-F0-9]{40}$/.test(legacy.wallet) ? { base: legacy.wallet } : undefined,
    facilitator: legacy.facilitator?.url ? { url: legacy.facilitator.url } : undefined,
  }).express();
}
export type { ExpressLikeRequest, ExpressLikeResponse, ExpressLikeNext } from "./adapters/express";
