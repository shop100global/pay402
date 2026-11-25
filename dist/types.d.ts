export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
/** A price: a decimal string (or number) in an ISO currency. USD is recommended. */
export interface Price {
    amount: string | number;
    currency?: string;
}
/** What a dynamic price function receives. */
export interface PriceContext {
    method: HttpMethod;
    /** Concrete request path, e.g. /v1/weather/lagos */
    path: string;
    /** Values of :params in the route path */
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
    headers: Record<string, string>;
}
export type PriceResolver = Price | ((ctx: PriceContext) => Price | Promise<Price>);
export interface Pay402Route {
    method: HttpMethod | Lowercase<HttpMethod>;
    /** Full path clients call, with :params, e.g. /v1/weather/:city */
    path: string;
    /** Short name shown to agents and in the marketplace */
    name: string;
    /** What the endpoint does, written for an AI agent */
    description?: string;
    price: PriceResolver;
    /** For dynamic prices: the range shown in the marketplace (same currency) */
    priceRange?: {
        min?: string | number;
        max?: string | number;
        currency?: string;
    };
    /** JSON Schema of the endpoint's inputs (path params, query and/or body) */
    inputSchema?: Record<string, unknown>;
    /** JSON Schema of the response */
    outputSchema?: Record<string, unknown>;
    mimeType?: string;
}
export interface Pay402ServiceInfo {
    /** Stable key when one 100Pay app sells several services. Defaults to "default". */
    key?: string;
    name: string;
    description?: string;
    /** Public base URL agents call, e.g. https://api.acme.com */
    baseUrl: string;
    docsUrl?: string;
    category?: string;
    tags?: string[];
}
export interface Pay402Config {
    /** PAY402 key (p402_sk_…, recommended) or your 100Pay app secret key (LIVE;SK;…) */
    secretKey: string;
    service: Pay402ServiceInfo;
    routes: Pay402Route[];
    /** Where x402 USDC payments go. Without it only 100Pay payments are offered. */
    payTo?: {
        base?: string;
    };
    /** Accept 100Pay wallet / PAY payments (default true) */
    acceptPay?: boolean;
    /** x402 facilitator (default https://facilitator.100pay.co) */
    facilitator?: {
        url?: string;
        headers?: Record<string, string>;
    };
    /** 100Pay API base (default https://api.100pay.co/api/v1) */
    apiBase?: string;
    /** Sync the catalog to 100Pay automatically when an adapter is created (default true) */
    syncOnStart?: boolean;
    /** Seconds an x402 payment authorization stays valid (default 300) */
    maxTimeoutSeconds?: number;
    logger?: Pick<Console, "info" | "warn" | "error">;
    /** Test hook */
    fetch?: typeof fetch;
}
/** The pay402 extension carried in x402 PaymentRequired.extensions.pay402.info */
export interface Pay402IntentInfo {
    version: 1;
    intentId: string;
    status: string;
    checkoutUrl: string;
    statusUrl: string;
    expiresAt: string;
    amount: {
        value: string;
        currency: string;
    };
    quotes: Array<{
        symbol: string;
        amount: string;
        discountBps?: number;
    }>;
    retry: {
        header: "X-PAY402";
        value: string;
    };
    seller: {
        name: string | null;
        slug: string | null;
        verified: boolean;
    };
    mcp: {
        url: string;
        docs: string;
    };
    appLinks: {
        ios: string;
        android: string;
    };
    emailed?: boolean;
}
export interface PaymentRequirements {
    scheme: "exact";
    network: string;
    amount: string;
    asset: string;
    payTo: string;
    maxTimeoutSeconds: number;
    extra?: Record<string, unknown>;
}
export interface PaymentRequired {
    x402Version: 2;
    error?: string;
    resource: {
        url: string;
        description?: string;
        mimeType?: string;
    };
    accepts: PaymentRequirements[];
    extensions?: Record<string, {
        info: unknown;
        schema: Record<string, unknown>;
    }>;
}
/** Framework-neutral view of an incoming request. */
export interface Pay402Request {
    method: string;
    /** Full URL, e.g. https://api.acme.com/v1/weather/lagos?units=c */
    url: string;
    /** Full path without query (must include any mount prefix) */
    path: string;
    header(name: string): string | undefined;
    headers: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
    ip?: string;
}
export interface PaidWith {
    rail: "pay402" | "x402";
    intentId?: string;
    symbol?: string | null;
    amount?: string | null;
    transaction?: string;
    network?: string;
    payer?: string;
}
export type Pay402Decision = {
    type: "skip";
} | {
    type: "allow";
    paidWith: PaidWith;
    headers: Record<string, string>;
} | {
    type: "respond";
    status: number;
    headers: Record<string, string>;
    body: unknown;
    html?: string;
};
