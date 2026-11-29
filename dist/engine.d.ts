import { Pay402Client, SyncResult } from "./client";
import type { HttpMethod, Pay402Config, Pay402Decision, Pay402Request, Pay402Route, PaymentRequirements } from "./types";
import { CompiledPath } from "./util";
export declare const BASE_NETWORK = "eip155:8453";
export declare const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export declare const DEFAULT_FACILITATOR = "https://facilitator.100pay.co";
export declare const PAY402_INFO_SCHEMA: {
    readonly $schema: "https://json-schema.org/draft/2020-12/schema";
    readonly type: "object";
    readonly required: readonly ["intentId", "checkoutUrl", "statusUrl", "expiresAt"];
    readonly properties: {
        readonly version: {
            readonly type: "integer";
        };
        readonly intentId: {
            readonly type: "string";
            readonly description: "Send as the X-PAY402 header after paying";
        };
        readonly status: {
            readonly type: "string";
        };
        readonly checkoutUrl: {
            readonly type: "string";
            readonly format: "uri";
            readonly description: "100Pay checkout page (valid 1 hour)";
        };
        readonly statusUrl: {
            readonly type: "string";
            readonly format: "uri";
            readonly description: "Poll until paid is true";
        };
        readonly expiresAt: {
            readonly type: "string";
            readonly format: "date-time";
        };
        readonly amount: {
            readonly type: "object";
        };
        readonly quotes: {
            readonly type: "array";
        };
        readonly retry: {
            readonly type: "object";
        };
        readonly seller: {
            readonly type: "object";
        };
        readonly mcp: {
            readonly type: "object";
        };
        readonly appLinks: {
            readonly type: "object";
        };
    };
};
interface CompiledRoute {
    route: Pay402Route;
    method: HttpMethod;
    path: CompiledPath;
}
export declare class Pay402Engine {
    readonly config: Pay402Config;
    readonly client: Pay402Client;
    private readonly routes;
    private readonly log;
    private readonly fetchImpl;
    private readonly facilitatorUrl;
    private readonly intentCache;
    private syncPromise;
    sellerSlug: string | null;
    lastSync: SyncResult | null;
    /** x402 payout address learned from 100Pay (sync and intent responses). */
    private remotePayTo;
    constructor(config: Pay402Config);
    catalogPayload(): {
        acceptPay?: boolean | undefined;
        payTo?: {
            base: string;
        } | undefined;
        service: import("./types").Pay402ServiceInfo;
        endpoints: {
            method: HttpMethod;
            path: string;
            name: string;
            description: string;
            pricing: {
                type: string;
                amount: string;
                currency: string;
                min?: undefined;
                max?: undefined;
            } | {
                type: string;
                currency: string;
                min: string | null;
                max: string | null;
                amount?: undefined;
            };
            inputSchema: Record<string, unknown> | null;
            outputSchema: Record<string, unknown> | null;
            mimeType: string;
        }[];
        mode: "replace";
        sdkVersion: string;
    };
    /** Upload the route catalog to 100Pay (idempotent; unchanged catalogs are no-ops). */
    sync(): Promise<SyncResult>;
    /** Sync once in the background with backoff; never throws. */
    syncInBackground(): Promise<SyncResult | null>;
    match(method: string, path: string): {
        compiled: CompiledRoute;
        params: Record<string, string>;
    } | null;
    private resolvePrice;
    /** Keep the payout address 100Pay reports (null when x402 payouts are off). */
    private rememberPayTo;
    /**
     * Base address for x402 payouts: `config.payTo.base` when set in code,
     * otherwise the 100Pay USDC wallet linked in the dashboard (learned at sync
     * and refreshed with every payment intent).
     */
    payToBase(): string | null;
    x402Requirements(price: {
        amount: string;
        currency: string;
    }): PaymentRequirements | null;
    handle(req: Pay402Request): Promise<Pay402Decision>;
    private facilitator;
    private settleX402;
    private unpaid;
    private paymentRequired;
}
export {};
