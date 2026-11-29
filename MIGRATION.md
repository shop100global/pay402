# Migrating from pay402 v2 to v3

v3 replaces v2's payment check. In v2, an `x-pay402` header held a 100Pay wallet-transaction id that anyone could reuse. That check bound the payment to no amount, payee or endpoint, so one successful transfer could unlock any route forever. v3 uses **payment intents** instead: each one is single use and bound to your app, the endpoint and the price.

## What changed

| v2 | v3 |
|---|---|
| `withPay402(config)` | `createPay402(config).express()` (`withPay402` remains as a deprecated shim) |
| `_100PayApiKey` | `secretKey`: a PAY402 key (`p402_sk_…`, recommended) or an app secret key |
| `nanoAppId`, `nanoAppSecret` | Removed. The catalog syncs to the 100Pay marketplace, not NanoApps |
| `wallet` | x402 payouts go to your 100Pay USDC wallet (dashboard → PAY402 → x402 payouts). `payTo: { base: "0x…" }` overrides it with an address of your own |
| `network` | Removed. x402 is Base mainnet (`eip155:8453`) USDC |
| `x-pay402: <wallet transaction id>` | `X-PAY402: pi_…` (a payment intent id from the 402 response) |
| Price `{ amount, currency, symbol, type }` | Price `{ amount, currency }`. `symbol` and `type` are ignored; a function price is "dynamic" |
| `:params` never matched (exact path comparison) | `:params` match, and the full path including the mount prefix is used |
| A price function error made the route free (`"0"`) | A price function error returns 500 |
| x402 v1 (`X-PAYMENT`, `x402-express` peer) | x402 v2 (`PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE`), no peer dependencies |
| Express only | Express, Next.js App Router, fetch runtimes |

## Steps

1. Create a PAY402 key at https://dashboard.100pay.co/pay402 and set `PAY402_SECRET_KEY`.
2. `npm install @100pay-hq/pay402@^3 && npm uninstall x402-express`
3. Replace your config:

```diff
-import { withPay402 } from "@100pay-hq/pay402";
-app.use(withPay402({
-  nanoAppId, nanoAppSecret, _100PayApiKey, wallet: "0x…", network: "base",
-  routes: [{ name, description, path: "/api/search", method: "GET", price: { amount: "0.01", currency: "USD" } }],
-}));
+import { createPay402 } from "@100pay-hq/pay402";
+const pay402 = createPay402({
+  secretKey: process.env.PAY402_SECRET_KEY!,
+  service: { name: "My API", baseUrl: "https://api.example.com" },
+  routes: [{ name, description, path: "/api/search", method: "GET", price: { amount: "0.01", currency: "USD" } }],
+});
+app.use(express.json());
+app.use(pay402.express());
```

4. To keep accepting x402 (USDC on Base), open PAY402 → x402 payouts in the dashboard and create or confirm your USDC wallet. To keep paying out to your old `wallet` address instead, set `payTo: { base: "0x…" }`.
5. Optionally add a `/402` page with `catalogHandler` (see the README).

## Deprecation of the v2 payment check

100Pay keeps answering v2's `GET /wallet-transactions/:id/status` lookups for the recipient app only, with `Deprecation` and `Sunset: Wed, 30 Jun 2027` headers. Upgrade before then.
