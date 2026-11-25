// Fetch-API adapter: Next.js App Router route handlers, Hono, Bun, Deno,
// Cloudflare Workers — anything with (Request) => Response.
//
//   export const GET = pay402.next(async (req, ctx) => Response.json({ ok: true }));

import type { Pay402Engine } from "../engine";
import type { Pay402Request } from "../types";

export type FetchHandler<Args extends unknown[] = unknown[]> = (
  request: Request,
  ...rest: Args
) => Response | Promise<Response>;

async function readBody(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const text = await request.clone().text();
  if (!text) return undefined;
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  if (type.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  return text;
}

export async function fromFetchRequest(request: Request): Promise<Pay402Request> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  const query: Record<string, unknown> = {};
  url.searchParams.forEach((value, key) => {
    const existing = query[key];
    query[key] = existing === undefined ? value : ([] as unknown[]).concat(existing, value);
  });
  return {
    method: request.method,
    url: request.url,
    path: url.pathname,
    header: (name: string) => headers[name.toLowerCase()],
    headers,
    query,
    body: await readBody(request),
    ip: headers["x-forwarded-for"]?.split(",")[0]?.trim() || headers["x-real-ip"],
  };
}

export function withFetch<Args extends unknown[]>(engine: Pay402Engine, handler: FetchHandler<Args>) {
  return async function pay402Handler(request: Request, ...rest: Args): Promise<Response> {
    const paymentRequest = await fromFetchRequest(request);
    const decision = await engine.handle(paymentRequest);
    if (decision.type === "skip") return handler(request, ...rest);

    if (decision.type === "respond") {
      const accept = paymentRequest.header("accept") || "";
      const browser = accept.includes("text/html") && /Mozilla/i.test(paymentRequest.header("user-agent") || "");
      const headers = new Headers(decision.headers);
      if (decision.html && browser) {
        headers.set("content-type", "text/html; charset=utf-8");
        return new Response(decision.html, { status: decision.status, headers });
      }
      headers.set("content-type", "application/json");
      return new Response(JSON.stringify(decision.body), { status: decision.status, headers });
    }

    const response = await handler(request, ...rest);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(decision.headers)) headers.set(name, value);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
