# PAY402 by 100Pay

Sell your API to AI agents. `@100pay-hq/pay402` puts a price on your HTTP endpoints. Unpaid calls get an **HTTP 402** that tells the agent how to pay; paid calls go straight to your handler.

Agents pay in one of three ways:

| Who's calling | How they pay | What they send back |
|---|---|---|
| An agent with a **100Pay wallet** (connected over MCP) | 100Pay pays the intent from the agent's wallet, within the limits its owner set | `X-PAY402: pi_…` |
| An agent **without a wallet** | The 402 includes a 100Pay checkout link (valid 1 hour, optionally emailed to the user). The agent polls a status URL and retries once paid | `X-PAY402: pi_…` |
| Any **x402** client | USDC on Base, settled by the x402 facilitator | `PAYMENT-SIGNATURE` |

Your endpoints and prices are also listed in the public marketplace at **[100pay.co/marketplace](https://100pay.co/marketplace)**, where people and AI agents can find them.

- Payments land in your 100Pay balance (PAY, USDT, USDC); x402 payments in USDC on Base go to your 100Pay USDC wallet
- Optional PAY acceptance, with a discount for buyers who pay in PAY
- Express, Next.js (App Router), Hono, Bun and Cloudflare Workers
- No runtime dependencies. Node ≥ 18.17

## Install

```bash
npm install @100pay-hq/pay402
```

## 1. Get a PAY402 key

In the [100Pay dashboard](https://dashboard.100pay.co/pay402), open **PAY402 → Keys** and create a key (`p402_sk_…`). The key can sync your catalog and confirm payments, but **it cannot move money**, so it's safe to keep on your API server. Put it in an environment variable and never ship it to a browser:

```bash
PAY402_SECRET_KEY=p402_sk_...
```

To also accept **x402** payments (USDC on Base), open **PAY402 → x402 payouts** in the dashboard and click **Create USDC wallet** (or confirm the USDC wallet you already have). The SDK picks the address up from 100Pay, so there's nothing to configure in code.

An app secret key (`LIVE;SK;…`) also works, but a PAY402 key is safer.

## 2. Describe what you sell

```ts
// src/pay402.ts
import { createPay402 } from "@100pay-hq/pay402";

export const pay402 = createPay402({
  secretKey: process.env.PAY402_SECRET_KEY!,
  service: {
    name: "Acme Weather API",
    description: "Current weather and forecasts for any city.",
    baseUrl: "https://api.acme.com",          // what agents call
    category: "data",
    tags: ["weather", "forecast"],
    docsUrl: "https://acme.com/docs",
  },
  acceptPay: true,                                // accept 100Pay wallets & PAY
  routes: [
    {
      method: "GET",
      path: "/v1/weather/:city",
      name: "Current weather",
      description: "Current conditions for a city: temperature (°C), humidity, summary.",
      price: { amount: "0.01", currency: "USD" },
      inputSchema: {
        type: "object",
        properties: { city: { type: "string", description: "City name, e.g. Lagos" } },
        required: ["city"],
      },
    },
    {
      method: "POST",
      path: "/v1/forecast",
      name: "Multi-day forecast",
      description: "Daily forecast for 1–7 days. $0.01 per day.",
      // Dynamic price: must be deterministic for the same request, never 0.
      price: ({ body }: any) => ({
        amount: (0.01 * Math.min(Number(body?.days ?? 1), 7)).toFixed(2),
        currency: "USD",
      }),
      priceRange: { min: "0.01", max: "0.07", currency: "USD" },
    },
  ],
});
```

- **`path`** is the full path clients call, with `:params`. Include any `/api` prefix.
- **`price`** is a decimal string in an ISO currency. USD is recommended. x402 is offered only for USD prices, while 100Pay checkout works for any currency 100Pay quotes.
- **`inputSchema`** is a JSON Schema for the endpoint's inputs. Agents read it to call you correctly.

Only list paid endpoints. Health checks, webhooks and auth callbacks should never be behind PAY402.

## 3. Protect your routes

### Express

```ts
import express from "express";
import { pay402 } from "./pay402";

const app = express();
app.set("trust proxy", true);
app.use(express.json());   // before pay402, so dynamic prices can read the body
app.use(pay402.express()); // also syncs your catalog to 100Pay on startup

app.get("/v1/weather/:city", (req, res) => {
  // req.pay402 → { rail: "pay402" | "x402", intentId?, transaction?, ... }
  res.json({ city: req.params.city, tempC: 31 });
});
```

### Next.js (App Router)

```ts
// app/v1/weather/[city]/route.ts
import { pay402 } from "@/lib/pay402";

export const runtime = "nodejs";
export const GET = pay402.next(async (req: Request, { params }: { params: Promise<{ city: string }> }) => {
  const { city } = await params;
  return Response.json({ city, tempC: 31 });
});
```

```ts
// instrumentation.ts: sync the catalog when the server starts
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { pay402 } = await import("./lib/pay402");
    await pay402.sync();
  }
}
```

### Hono, Bun, Workers

```ts
app.get("/v1/weather/:city", (c) => pay402.fetch(async () => c.json({ ok: true }))(c.req.raw));
```

If browsers call your API cross-origin, expose the `PAYMENT-REQUIRED`, `PAYMENT-RESPONSE` and `X-PAY402-Receipt` headers in CORS.

## 4. Add a `/402` page

Give people and agents one place to see everything you sell. It loads live from 100Pay, so you never hard-code prices:

```ts
import { catalogHandler } from "@100pay-hq/pay402/catalog";
app.get("/402", catalogHandler({ seller: "acme-weather" })); // your seller slug or PayID
```

```ts
// Next.js: app/402/route.ts
import { catalogRoute } from "@100pay-hq/pay402/catalog";
export const GET = catalogRoute({ seller: "acme-weather" });
```

Clients that send `Accept: application/json` (or `?format=json`) get JSON. Everyone else gets an HTML page. If you'd rather build your own page, fetch `GET https://api.100pay.co/api/v1/pay402/marketplace/sellers/<seller>/catalog` server-side.

## What an agent sees

```http
HTTP/1.1 402 Payment Required
PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6Mi…      (base64 x402 v2 PaymentRequired)
X-PAY402-Intent: pi_3kQ…
```
```json
{
  "x402Version": 2,
  "error": "Payment required",
  "resource": { "url": "https://api.acme.com/v1/weather/lagos", "description": "Current weather" },
  "accepts": [{ "scheme": "exact", "network": "eip155:8453", "amount": "10000",
                "asset": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", "payTo": "0x…", "maxTimeoutSeconds": 300 }],
  "extensions": {
    "pay402": {
      "info": {
        "intentId": "pi_3kQ…",
        "checkoutUrl": "https://dashboard.100pay.co/pay402/checkout/pi_3kQ…",
        "statusUrl": "https://api.100pay.co/api/v1/pay402/intents/pi_3kQ…/status",
        "expiresAt": "2026-11-25T13:00:00.000Z",
        "amount": { "value": "0.01", "currency": "USD" },
        "quotes": [{ "symbol": "USDC", "amount": "0.01" }, { "symbol": "PAY", "amount": "0.018" }],
        "retry": { "header": "X-PAY402", "value": "pi_3kQ…" }
      },
      "schema": { "…": "JSON Schema" }
    }
  },
  "message": "Payment required: … pay intent pi_3kQ… with the 100Pay MCP server, or ask your user to open the checkout link …"
}
```

To have 100Pay email the checkout link to the user, the agent sends `X-PAY402-Payer-Email: user@example.com`.

## How payment is confirmed

- **`X-PAY402: pi_…`**: the middleware redeems the intent with 100Pay **once**. Redemption is bound to your app, the method, the path and, for dynamic prices, the query and body. A replay, or reuse on another endpoint, gets a new 402.
- **x402**: the middleware checks the payment matches the requirement exactly, then has the facilitator (default `https://facilitator.100pay.co`) verify and settle it **before** your handler runs. The settlement is returned in `PAYMENT-RESPONSE`.
- **Failures:**
  - If your price function throws, the request gets a 500. It is never served for free.
  - If 100Pay is unreachable, the agent gets a 503 with `Retry-After`, or the x402 option alone when x402 payouts are on.

## API

| | |
|---|---|
| `createPay402(config)` | Returns `{ express(), next(handler), fetch(handler), sync(), handle(request), engine }` |
| `config.secretKey` | `p402_sk_…` (recommended) or `LIVE;SK;…` |
| `config.service` | `{ name, baseUrl, description?, key?, docsUrl?, category?, tags? }` |
| `config.routes[]` | `{ method, path, name, description?, price, priceRange?, inputSchema?, outputSchema?, mimeType? }` |
| `config.payTo.base` | Optional override: an EVM address of your own for x402 (USDC on Base). Omit it to use the 100Pay USDC wallet linked in the dashboard; with neither, only 100Pay payments are offered |
| `config.acceptPay` | Accept 100Pay wallet and PAY payments (default `true`) |
| `config.facilitator` | `{ url?, headers? }` (default `https://facilitator.100pay.co`) |
| `config.syncOnStart` | Sync the catalog when the first adapter is created (default `true`) |
| `catalogHandler / catalogRoute` | `/402` page helpers (`@100pay-hq/pay402/catalog`) |

## Upgrading from v2

See [MIGRATION.md](./MIGRATION.md). `withPay402()` still works, with a deprecation warning, as long as you add `service.baseUrl`.

## License

ISC
