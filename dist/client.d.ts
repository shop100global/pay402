import type { Pay402IntentInfo } from "./types";
export declare const SDK_VERSION = "3.0.0";
export declare const DEFAULT_API_BASE = "https://api.100pay.co/api/v1";
export declare class Pay402ApiError extends Error {
    readonly status: number;
    readonly code?: string | undefined;
    constructor(message: string, status: number, code?: string | undefined);
}
export interface IntentView extends Omit<Pay402IntentInfo, "version"> {
    paid: boolean;
    amountUsd: string;
    instructions: string;
    deduped?: boolean;
    /** Where x402 (USDC on Base) payments go: the seller's 100Pay USDC wallet linked in the dashboard. */
    payTo?: {
        base: string | null;
    };
}
export interface RedeemResult {
    ok: boolean;
    status: "redeemed" | "pending" | "expired" | "consumed" | "mismatch" | "not_found";
    intentId: string;
    reason?: string;
    intent?: IntentView;
    paidWith?: {
        rail: string | null;
        symbol: string | null;
        amount: string | null;
    };
}
export interface SyncResult {
    seller: {
        slug: string;
        payId: string | null;
        verified: boolean;
        marketplaceUrl: string;
        catalogUrl: string;
        /** x402 payout address on Base (the 100Pay USDC wallet linked in the dashboard), if any. */
        payTo?: {
            base: string | null;
        };
    };
    service: {
        id: string;
        slug: string;
        endpointCount: number;
        marketplaceUrl: string;
    };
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
export declare class Pay402Client {
    private readonly options;
    private readonly base;
    private readonly fetchImpl;
    private readonly timeoutMs;
    constructor(options: ClientOptions);
    private authHeaders;
    private request;
    sync(body: unknown): Promise<SyncResult>;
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
    }): Promise<IntentView>;
    redeem(intentId: string, body: {
        method: string;
        path: string;
        amount: string;
        currency: string;
        queryHash?: string | null;
        bodyHash?: string | null;
    }): Promise<RedeemResult>;
    getSellerIntent(intentId: string): Promise<IntentView>;
    getProfile(): Promise<unknown>;
}
export {};
