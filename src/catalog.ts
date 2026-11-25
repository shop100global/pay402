// @100pay-hq/pay402/catalog — serve your public /402 page.
//
// Loads every service, endpoint and price you sell from 100Pay's public
// catalog API (no secret needed). Returns JSON when the client prefers JSON
// and an escaped HTML page otherwise.
//
//   Express:  app.get("/402", catalogHandler({ seller: "acme-weather" }));
//   Next.js:  export const GET = catalogRoute({ seller: "acme-weather" });   // app/402/route.ts

import { escapeHtml } from "./util";
import { DEFAULT_API_BASE } from "./client";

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
  payment: { description: string; mcpUrl: string; docsUrl: string; appLinks: { ios: string; android: string } };
  generatedAt: string;
}

const cache = new Map<string, { at: number; catalog: Catalog }>();

export async function fetchCatalog(options: CatalogOptions): Promise<Catalog> {
  const base = String(options.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");
  const key = `${base}|${options.seller}`;
  const ttl = (options.cacheSeconds ?? 60) * 1000;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.catalog;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await (options.fetch || fetch)(
      `${base}/pay402/marketplace/sellers/${encodeURIComponent(options.seller)}/catalog`,
      { headers: { accept: "application/json" }, signal: controller.signal }
    );
    if (!response.ok) throw new Error(`catalog request failed (${response.status})`);
    const json = (await response.json()) as { data: Catalog };
    cache.set(key, { at: Date.now(), catalog: json.data });
    return json.data;
  } catch (error) {
    if (hit) return hit.catalog; // serve stale rather than nothing
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function priceText(pricing: CatalogEndpoint["pricing"]): string {
  if (pricing.type === "fixed" && pricing.amount) return `${pricing.amount} ${pricing.currency}`;
  if (pricing.min && pricing.max) return `${pricing.min}–${pricing.max} ${pricing.currency}`;
  if (pricing.min) return `from ${pricing.min} ${pricing.currency}`;
  return "Dynamic (quoted per request)";
}

export function renderCatalogHtml(catalog: Catalog, options: { title?: string } = {}): string {
  const seller = catalog.seller;
  const title = options.title || `${seller.displayName} · API pricing`;
  const badge = seller.verified ? `<span class="badge">✓ Verified by 100Pay</span>` : "";
  const services = catalog.services
    .map(
      (service) => `
  <section>
    <h2>${escapeHtml(service.name)}</h2>
    ${service.description ? `<p>${escapeHtml(service.description)}</p>` : ""}
    <p class="muted">Base URL <code>${escapeHtml(service.baseUrl)}</code>${
      service.docsUrl ? ` · <a href="${escapeHtml(service.docsUrl)}">Docs</a>` : ""
    }</p>
    <div class="scroll"><table>
      <thead><tr><th>Endpoint</th><th>Description</th><th>Price</th></tr></thead>
      <tbody>${service.endpoints
        .map(
          (e) => `<tr><td><code>${escapeHtml(e.method)} ${escapeHtml(e.path)}</code><br><span class="muted">${escapeHtml(e.name)}</span></td><td>${escapeHtml(e.description)}</td><td class="price">${escapeHtml(priceText(e.pricing))}</td></tr>`
        )
        .join("")}</tbody>
    </table></div>
  </section>`
    )
    .join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(`APIs and prices offered by ${seller.displayName}, payable by AI agents with PAY402.`)}">
<link rel="alternate" type="application/json" href="?format=json">
<style>
:root{--bg:#fff;--fg:#111827;--muted:#6b7280;--line:#e5e7eb;--accent:#4f46e5;--chip:#eef2ff}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b10;--fg:#f3f4f6;--muted:#9ca3af;--line:#1f2937;--accent:#818cf8;--chip:#1e1b4b}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:960px;margin:0 auto;padding:40px 16px}
h1{margin:0 0 4px;font-size:28px}h2{margin:32px 0 4px;font-size:20px}
.muted{color:var(--muted);font-size:14px}.badge{background:var(--chip);color:var(--accent);border-radius:999px;padding:2px 10px;font-size:13px;margin-left:8px;white-space:nowrap}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:600}
.price{white-space:nowrap;font-weight:600}code{font-size:13px;word-break:break-all}a{color:var(--accent)}
.agents{margin-top:40px;padding:16px;border:1px solid var(--line);border-radius:12px}
</style></head><body><main>
<h1>${escapeHtml(seller.displayName)}${badge}</h1>
${seller.description ? `<p>${escapeHtml(seller.description)}</p>` : ""}
<p class="muted"><a href="${escapeHtml(seller.marketplaceUrl)}">View on the 100Pay marketplace</a>${
    seller.acceptsPay && seller.payDiscountBps
      ? ` · ${escapeHtml(String(seller.payDiscountBps / 100))}% off when you pay with PAY`
      : ""
  }</p>
${services || "<p>No services listed yet.</p>"}
<div class="agents"><strong>For AI agents</strong>
<p class="muted">${escapeHtml(catalog.payment.description)} Connect a 100Pay wallet over MCP: <code>${escapeHtml(catalog.payment.mcpUrl)}</code>. Machine-readable catalog: request this page with <code>Accept: application/json</code>.</p></div>
<p class="muted">Updated ${escapeHtml(new Date(catalog.generatedAt).toUTCString())} · Powered by <a href="https://100pay.co/pay402">PAY402</a></p>
</main></body></html>`;
}

const prefersJson = (accept: string | null | undefined, format?: string | null) =>
  format === "json" ||
  (!!accept && accept.includes("application/json") && !accept.includes("text/html"));

/** Express / Node http handler for GET /402 */
export function catalogHandler(options: CatalogOptions) {
  return async function pay402Catalog(
    req: { headers: Record<string, unknown>; query?: Record<string, unknown> },
    res: { status(code: number): any; setHeader(name: string, value: string): void; send(body: string): void }
  ) {
    const json = prefersJson(req.headers.accept as string, req.query?.format as string);
    try {
      const catalog = await fetchCatalog(options);
      res.setHeader("cache-control", `public, max-age=${options.cacheSeconds ?? 60}`);
      res.setHeader("vary", "Accept");
      if (json) {
        res.setHeader("content-type", "application/json; charset=utf-8");
        return res.status(200).send(JSON.stringify(catalog));
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      return res.status(200).send(renderCatalogHtml(catalog, { title: options.title }));
    } catch {
      res.setHeader("retry-after", "30");
      if (json) {
        res.setHeader("content-type", "application/json; charset=utf-8");
        return res.status(503).send(JSON.stringify({ error: "Catalog temporarily unavailable" }));
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      return res
        .status(503)
        .send("<!doctype html><title>Pricing unavailable</title><p>Our API pricing is temporarily unavailable. Please try again shortly.</p>");
    }
  };
}

/** Fetch-API handler (Next.js App Router, Hono, Workers) for GET /402 */
export function catalogRoute(options: CatalogOptions) {
  return async function GET(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const json = prefersJson(request.headers.get("accept"), url.searchParams.get("format"));
    try {
      const catalog = await fetchCatalog(options);
      const headers = {
        "cache-control": `public, max-age=${options.cacheSeconds ?? 60}`,
        vary: "Accept",
        "content-type": json ? "application/json; charset=utf-8" : "text/html; charset=utf-8",
      };
      return new Response(json ? JSON.stringify(catalog) : renderCatalogHtml(catalog, { title: options.title }), {
        status: 200,
        headers,
      });
    } catch {
      return new Response(
        json
          ? JSON.stringify({ error: "Catalog temporarily unavailable" })
          : "<!doctype html><title>Pricing unavailable</title><p>Our API pricing is temporarily unavailable. Please try again shortly.</p>",
        {
          status: 503,
          headers: {
            "retry-after": "30",
            "content-type": json ? "application/json; charset=utf-8" : "text/html; charset=utf-8",
          },
        }
      );
    }
  };
}
