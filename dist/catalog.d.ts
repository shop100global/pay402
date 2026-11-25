export interface CatalogOptions {
    /** Your seller slug or 100Pay PayID */
    seller: string;
    apiBase?: string;
    /** Cache the catalog in memory for this many seconds (default 60) */
    cacheSeconds?: number;
    /** Page title (default "<seller> · API pricing") */
    title?: string;
    fetch?: typeof fetch;
}
export interface CatalogEndpoint {
    id: string;
    method: string;
    path: string;
    url: string;
    name: string;
    description: string;
    pricing: {
        type: "fixed" | "dynamic";
        amount: string | null;
        currency: string;
        min: string | null;
        max: string | null;
    };
    inputSchema: Record<string, unknown> | null;
}
export interface Catalog {
    seller: {
        slug: string;
        displayName: string;
        description: string;
        logoUrl: string | null;
        website: string | null;
        verified: boolean;
        acceptsPay: boolean;
        payDiscountBps: number;
        marketplaceUrl: string;
    };
    services: Array<{
        id: string;
        slug: string;
        name: string;
        description: string;
        baseUrl: string;
        docsUrl: string | null;
        endpoints: CatalogEndpoint[];
    }>;
    payment: {
        description: string;
        mcpUrl: string;
        docsUrl: string;
        appLinks: {
            ios: string;
            android: string;
        };
    };
    generatedAt: string;
}
export declare function fetchCatalog(options: CatalogOptions): Promise<Catalog>;
export declare function renderCatalogHtml(catalog: Catalog, options?: {
    title?: string;
}): string;
/** Express / Node http handler for GET /402 */
export declare function catalogHandler(options: CatalogOptions): (req: {
    headers: Record<string, unknown>;
    query?: Record<string, unknown>;
}, res: {
    status(code: number): any;
    setHeader(name: string, value: string): void;
    send(body: string): void;
}) => Promise<any>;
/** Fetch-API handler (Next.js App Router, Hono, Workers) for GET /402 */
export declare function catalogRoute(options: CatalogOptions): (request: Request) => Promise<Response>;
