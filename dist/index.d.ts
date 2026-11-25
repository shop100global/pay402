import { Pay402Engine } from "./engine";
import { expressMiddleware } from "./adapters/express";
import { FetchHandler } from "./adapters/fetch";
import type { Pay402Config, Pay402Request } from "./types";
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
export declare function createPay402(config: Pay402Config): Pay402;
interface LegacyRoute {
    name: string;
    description?: string;
    path: string;
    method: string;
    price: {
        amount: string | number;
        currency?: string;
    } | ((ctx: {
        body: unknown;
        route: {
            params: Record<string, string>;
            query: Record<string, unknown>;
            path: string;
            method: string;
            originalUrl: string;
        };
        headers: Record<string, string>;
    }) => Promise<{
        amount: string | number;
        currency?: string;
    }> | {
        amount: string | number;
        currency?: string;
    });
}
interface LegacyConfig {
    _100PayApiKey?: string;
    secretKey?: string;
    wallet?: string;
    facilitator?: {
        url?: string;
    };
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
export declare function withPay402(legacy: LegacyConfig): (req: import("./adapters/express").ExpressLikeRequest, res: import("./adapters/express").ExpressLikeResponse, next: import("./adapters/express").ExpressLikeNext) => Promise<void>;
export type { ExpressLikeRequest, ExpressLikeResponse, ExpressLikeNext } from "./adapters/express";
