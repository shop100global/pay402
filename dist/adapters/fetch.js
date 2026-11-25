"use strict";
// Fetch-API adapter: Next.js App Router route handlers, Hono, Bun, Deno,
// Cloudflare Workers — anything with (Request) => Response.
//
//   export const GET = pay402.next(async (req, ctx) => Response.json({ ok: true }));
Object.defineProperty(exports, "__esModule", { value: true });
exports.fromFetchRequest = fromFetchRequest;
exports.withFetch = withFetch;
async function readBody(request) {
    if (request.method === "GET" || request.method === "HEAD")
        return undefined;
    const text = await request.clone().text();
    if (!text)
        return undefined;
    const type = request.headers.get("content-type") || "";
    if (type.includes("application/json")) {
        try {
            return JSON.parse(text);
        }
        catch {
            return text;
        }
    }
    if (type.includes("application/x-www-form-urlencoded")) {
        return Object.fromEntries(new URLSearchParams(text));
    }
    return text;
}
async function fromFetchRequest(request) {
    const url = new URL(request.url);
    const headers = {};
    request.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
    });
    const query = {};
    url.searchParams.forEach((value, key) => {
        const existing = query[key];
        query[key] = existing === undefined ? value : [].concat(existing, value);
    });
    return {
        method: request.method,
        url: request.url,
        path: url.pathname,
        header: (name) => headers[name.toLowerCase()],
        headers,
        query,
        body: await readBody(request),
        ip: headers["x-forwarded-for"]?.split(",")[0]?.trim() || headers["x-real-ip"],
    };
}
function withFetch(engine, handler) {
    return async function pay402Handler(request, ...rest) {
        const paymentRequest = await fromFetchRequest(request);
        const decision = await engine.handle(paymentRequest);
        if (decision.type === "skip")
            return handler(request, ...rest);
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
        for (const [name, value] of Object.entries(decision.headers))
            headers.set(name, value);
        return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
        });
    };
}
