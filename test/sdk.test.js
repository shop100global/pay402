// Tests for @100pay-hq/pay402 v3 against the built dist/, with a fake
// 100Pay API and a fake x402 facilitator injected through `fetch`.
// Run: npm test   (Node >= 18.17)

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createPay402,
  BASE_USDC,
  catalogHandler,
  catalogRoute,
  renderCatalogHtml,
} = require("../dist/index.js");

const PAY_TO = "0x1111111111111111111111111111111111111111";
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
const unb64 = (value) => JSON.parse(Buffer.from(value, "base64").toString("utf8"));

function intentView(id, overrides = {}) {
  return {
    intentId: id,
    status: "pending",
    paid: false,
    amount: { value: "0.01", currency: "USD" },
    amountUsd: "0.01",
    quotes: [{ symbol: "USDC", amount: "0.01" }],
    checkoutUrl: `https://dashboard.100pay.co/pay402/checkout/${id}`,
    statusUrl: `https://api.100pay.co/api/v1/pay402/intents/${id}/status`,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    retry: { header: "X-PAY402", value: id },
    seller: { name: "Acme", slug: "acme", verified: true },
    mcp: { url: "https://mcp.100pay.co/mcp", docs: "https://100pay.co/pay402" },
    appLinks: { ios: "ios", android: "android" },
    instructions: `Pay intent ${id}.`,
    emailed: false,
    ...overrides,
  };
}

/** Fake 100Pay + facilitator. Records every call. */
function fakeNetwork({ apiDown = false, redeem = {}, verify = { isValid: true, payer: "0xpayer" }, settle, remotePayTo } = {}) {
  const calls = [];
  let n = 0;
  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    const headers = init.headers || {};
    calls.push({ url, method: init.method || "GET", body, headers });
    const json = (status, data) =>
      new Response(JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: data }), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (url.startsWith("https://fac.test")) {
      if (url.endsWith("/verify")) return new Response(JSON.stringify(verify), { status: 200 });
      return new Response(
        JSON.stringify(settle || { success: true, transaction: "0xtx", network: "eip155:8453", payer: "0xpayer" }),
        { status: 200 }
      );
    }
    if (apiDown) return json(503, { code: "DOWN", message: "down" });
    if (url.endsWith("/pay402/services/sync")) {
      return json(200, {
        seller: {
          slug: "acme", payId: "P1", verified: true, marketplaceUrl: "m", catalogUrl: "c",
          ...(remotePayTo !== undefined ? { payTo: { base: remotePayTo.value ?? null } } : {}),
        },
        service: { id: "svc_1", slug: "acme-api", endpointCount: body.endpoints.length, marketplaceUrl: "m" },
        created: body.endpoints.length,
        updated: 0,
        deactivated: 0,
        unchanged: false,
        warnings: [],
      });
    }
    if (url.endsWith("/pay402/intents")) {
      return json(201, intentView(`pi_test${++n}`, remotePayTo !== undefined ? { payTo: { base: remotePayTo.value ?? null } } : {}));
    }
    const redeemMatch = url.match(/\/pay402\/intents\/(pi_[^/]+)\/redeem$/);
    if (redeemMatch) {
      const id = redeemMatch[1];
      const outcome = redeem[id] || "redeemed";
      if (outcome === "redeemed") {
        return json(200, { ok: true, status: "redeemed", intentId: id, paidWith: { rail: "internal", symbol: "USDT", amount: "0.01" } });
      }
      if (outcome === "pending") {
        return json(200, { ok: false, status: "pending", intentId: id, intent: intentView(id) });
      }
      return json(200, { ok: false, status: outcome, intentId: id });
    }
    if (url.includes("/catalog")) {
      return json(200, {
        seller: {
          slug: "acme",
          displayName: "Acme <script>",
          description: "",
          logoUrl: null,
          website: null,
          verified: true,
          acceptsPay: true,
          payDiscountBps: 1000,
          marketplaceUrl: "https://100pay.co/marketplace/sellers/acme",
        },
        services: [
          {
            id: "svc_1",
            slug: "acme-api",
            name: "Weather",
            description: "<b>hi</b>",
            baseUrl: "https://api.acme.test",
            docsUrl: null,
            endpoints: [
              {
                id: "ep_1",
                method: "GET",
                path: "/v1/weather/:city",
                url: "https://api.acme.test/v1/weather/:city",
                name: "Current",
                description: "Weather now",
                pricing: { type: "fixed", amount: "0.01", currency: "USD", min: null, max: null },
                inputSchema: null,
              },
            ],
          },
        ],
        payment: { description: "Call any endpoint.", mcpUrl: "https://mcp.100pay.co/mcp", docsUrl: "d", appLinks: { ios: "i", android: "a" } },
        generatedAt: new Date().toISOString(),
      });
    }
    return json(404, { code: "NOT_FOUND", message: url });
  };
  return { fetchImpl, calls };
}

function makePay402(net, overrides = {}) {
  return createPay402({
    secretKey: "p402_sk_test",
    service: { name: "Acme Weather", baseUrl: "https://api.acme.test" },
    payTo: { base: PAY_TO },
    facilitator: { url: "https://fac.test" },
    syncOnStart: false,
    logger: { info() {}, warn() {}, error() {} },
    fetch: net.fetchImpl,
    routes: [
      { method: "GET", path: "/v1/weather/:city", name: "Current weather", price: { amount: "0.01" } },
      { method: "GET", path: "/v1/weather/today", name: "Today", price: { amount: "0.02" } },
      {
        method: "POST",
        path: "/v1/forecast",
        name: "Forecast",
        price: ({ body }) => ({ amount: (0.01 * Number(body?.days || 1)).toFixed(2), currency: "USD" }),
        priceRange: { min: "0.01", max: "0.07" },
      },
      { method: "GET", path: "/v1/broken", name: "Broken", price: () => { throw new Error("boom"); } },
      { method: "GET", path: "/v1/ngn", name: "Naira", price: { amount: "100", currency: "NGN" } },
    ],
    ...overrides,
  });
}

/** Run the Express middleware against fake req/res objects. */
async function runExpress(pay402, { method = "GET", url, headers = {}, body, query } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    json(b) { this.body = b; },
    send(b) { this.body = b; },
    locals: {},
  };
  const parsed = new URL(url, "http://api.acme.test");
  const req = {
    method,
    originalUrl: url,
    url,
    protocol: "https",
    headers: { host: "api.acme.test", ...headers },
    query: query || Object.fromEntries(parsed.searchParams),
    body,
    ip: "1.2.3.4",
    get(name) { return this.headers[name.toLowerCase()]; },
  };
  let nextCalled = false;
  await pay402.express()(req, res, (err) => {
    if (err) throw err;
    nextCalled = true;
  });
  return { req, res, nextCalled };
}

test("unpaid request → 402 with x402 v2 header, USDC requirement and a pay402 intent", async () => {
  const net = fakeNetwork();
  const { res, nextCalled } = await runExpress(makePay402(net), { url: "/v1/weather/lagos?units=c" });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 402);
  const header = unb64(res.headers["payment-required"]);
  assert.equal(header.x402Version, 2);
  assert.equal(header.accepts.length, 1);
  assert.deepEqual(
    { ...header.accepts[0] },
    {
      scheme: "exact",
      network: "eip155:8453",
      amount: "10000",
      asset: BASE_USDC,
      payTo: PAY_TO,
      maxTimeoutSeconds: 300,
      extra: { name: "USD Coin", version: "2" },
    }
  );
  assert.equal(header.extensions.pay402.info.intentId, "pi_test1");
  assert.ok(header.extensions.pay402.schema.required.includes("checkoutUrl"));
  assert.equal(header.resource.url, "https://api.acme.test/v1/weather/lagos?units=c");
  assert.ok(!("message" in header), "instructions stay out of the header");
  assert.match(res.body.message, /X-PAY402/);
  assert.equal(res.headers["x-pay402-intent"], "pi_test1");

  const create = net.calls.find((c) => c.url.endsWith("/pay402/intents"));
  assert.equal(create.headers["x-pay402-key"], "p402_sk_test");
  assert.equal(create.body.endpointPath, "/v1/weather/:city");
  assert.equal(create.body.path, "/v1/weather/lagos");
  assert.equal(create.body.amount, "0.01");
  assert.equal(create.body.queryHash, null);
});

test("most specific route wins and unpriced routes pass through", async () => {
  const net = fakeNetwork();
  const pay402 = makePay402(net);
  const today = await runExpress(pay402, { url: "/v1/weather/today" });
  assert.equal(unb64(today.res.headers["payment-required"]).accepts[0].amount, "20000");
  const free = await runExpress(pay402, { url: "/health" });
  assert.equal(free.nextCalled, true);
  const wrongMethod = await runExpress(pay402, { method: "DELETE", url: "/v1/weather/lagos" });
  assert.equal(wrongMethod.nextCalled, true);
});

test("X-PAY402 redeemed → handler runs with receipt; pending → 402 same intent; consumed → new intent", async () => {
  const net = fakeNetwork({ redeem: { pi_pending: "pending", pi_used: "consumed" } });
  const pay402 = makePay402(net);

  const ok = await runExpress(pay402, { url: "/v1/weather/lagos", headers: { "x-pay402": "pi_good" } });
  assert.equal(ok.nextCalled, true);
  assert.equal(ok.res.headers["x-pay402-receipt"], "pi_good");
  assert.equal(ok.req.pay402.rail, "pay402");
  const redeemCall = net.calls.find((c) => c.url.endsWith("/pi_good/redeem"));
  assert.match(redeemCall.headers["idempotency-key"], /^pi_good:/);
  assert.equal(redeemCall.body.path, "/v1/weather/lagos");

  const pending = await runExpress(pay402, { url: "/v1/weather/lagos", headers: { "x-pay402": "pi_pending" } });
  assert.equal(pending.res.statusCode, 402);
  assert.equal(pending.res.body.error, "Payment not completed yet");
  assert.equal(pending.res.body.extensions.pay402.info.intentId, "pi_pending");

  const used = await runExpress(pay402, { url: "/v1/weather/lagos", headers: { "x-pay402": "pi_used" } });
  assert.equal(used.res.statusCode, 402);
  assert.match(used.res.body.error, /consumed/);
  assert.notEqual(used.res.body.extensions.pay402.info.intentId, "pi_used");
});

test("a failing price function returns 500 and never serves for free", async () => {
  const net = fakeNetwork();
  const { res, nextCalled } = await runExpress(makePay402(net), { url: "/v1/broken" });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 500);
  assert.ok(!net.calls.some((c) => c.url.endsWith("/pay402/intents")));
});

test("dynamic prices send canonical query/body hashes", async () => {
  const net = fakeNetwork();
  const pay402 = makePay402(net);
  await runExpress(pay402, { method: "POST", url: "/v1/forecast", body: { days: 3, city: "lagos" } });
  await runExpress(pay402, { method: "POST", url: "/v1/forecast", body: { city: "lagos", days: 3 } });
  const creates = net.calls.filter((c) => c.url.endsWith("/pay402/intents"));
  // Same body in a different key order → same hash → served from the intent cache.
  assert.equal(creates.length, 1);
  assert.equal(creates[0].body.amount, "0.03");
  assert.match(creates[0].body.bodyHash, /^[a-f0-9]{64}$/);
  await runExpress(pay402, { method: "POST", url: "/v1/forecast", body: { city: "lagos", days: 5 } });
  const all = net.calls.filter((c) => c.url.endsWith("/pay402/intents"));
  assert.equal(all.length, 2);
  assert.notEqual(all[1].body.bodyHash, all[0].body.bodyHash);
});

function signature(overrides = {}) {
  return b64({
    x402Version: 2,
    resource: { url: "https://api.acme.test/v1/weather/lagos" },
    accepted: {
      scheme: "exact",
      network: "eip155:8453",
      amount: "10000",
      asset: BASE_USDC.toLowerCase(),
      payTo: PAY_TO,
      maxTimeoutSeconds: 300,
      extra: { name: "USD Coin", version: "2" },
      ...overrides,
    },
    payload: { signature: "0xsig", authorization: { from: "0xpayer", to: PAY_TO, value: "10000" } },
  });
}

test("x402 PAYMENT-SIGNATURE → verify + settle → handler runs with PAYMENT-RESPONSE", async () => {
  const net = fakeNetwork();
  const { res, req, nextCalled } = await runExpress(makePay402(net), {
    url: "/v1/weather/lagos",
    headers: { "payment-signature": signature() },
  });
  assert.equal(nextCalled, true);
  assert.equal(req.pay402.rail, "x402");
  assert.equal(unb64(res.headers["payment-response"]).transaction, "0xtx");
  const verify = net.calls.find((c) => c.url === "https://fac.test/verify");
  assert.equal(verify.body.x402Version, 2);
  assert.equal(verify.body.paymentRequirements.amount, "10000");
  assert.ok(net.calls.some((c) => c.url === "https://fac.test/settle"));
});

test("x402 payments that don't match, or fail verification, are refused", async () => {
  const net = fakeNetwork();
  const cheap = await runExpress(makePay402(net), {
    url: "/v1/weather/lagos",
    headers: { "payment-signature": signature({ amount: "1" }) },
  });
  assert.equal(cheap.res.statusCode, 402);
  assert.match(cheap.res.body.error, /does not match/);
  assert.ok(!net.calls.some((c) => c.url.startsWith("https://fac.test")));

  const invalid = fakeNetwork({ verify: { isValid: false, invalidReason: "insufficient_funds" } });
  const refused = await runExpress(makePay402(invalid), {
    url: "/v1/weather/lagos",
    headers: { "payment-signature": signature() },
  });
  assert.equal(refused.res.statusCode, 402);
  assert.match(refused.res.body.error, /insufficient_funds/);
  assert.ok(!invalid.calls.some((c) => c.url === "https://fac.test/settle"));

  const garbage = await runExpress(makePay402(fakeNetwork()), {
    url: "/v1/weather/lagos",
    headers: { "payment-signature": "%%%" },
  });
  assert.equal(garbage.res.statusCode, 402);
});

test("non-USD prices offer only 100Pay; 100Pay outage falls back to x402 or 503", async () => {
  const net = fakeNetwork();
  const ngn = await runExpress(makePay402(net), { url: "/v1/ngn" });
  assert.equal(ngn.res.statusCode, 402);
  assert.equal(unb64(ngn.res.headers["payment-required"]).accepts.length, 0);

  const down = fakeNetwork({ apiDown: true });
  const withX402 = await runExpress(makePay402(down), { url: "/v1/weather/lagos" });
  assert.equal(withX402.res.statusCode, 402);
  assert.equal(withX402.res.body.accepts.length, 1);
  assert.equal(withX402.res.body.extensions, undefined);

  const noX402 = await runExpress(makePay402(down, { payTo: undefined }), { url: "/v1/weather/lagos" });
  assert.equal(noX402.res.statusCode, 503);
});

test("domain probe answers without creating an intent", async () => {
  const net = fakeNetwork();
  const pay402 = makePay402(net);
  await pay402.sync();
  const probe = await runExpress(pay402, { url: "/v1/weather/x", headers: { "x-pay402-probe": "1" } });
  assert.equal(probe.res.statusCode, 402);
  assert.deepEqual(probe.res.body, { pay402Probe: true, seller: "acme", service: "default" });
  assert.ok(!net.calls.some((c) => c.url.endsWith("/pay402/intents")));
});

test("sync sends the catalog: fixed and dynamic prices, payTo, replace mode", async () => {
  const net = fakeNetwork();
  const result = await makePay402(net).sync();
  assert.equal(result.seller.slug, "acme");
  const call = net.calls.find((c) => c.url.endsWith("/services/sync"));
  assert.equal(call.body.mode, "replace");
  assert.equal(call.body.payTo.base, PAY_TO);
  assert.deepEqual(call.body.endpoints.find((e) => e.path === "/v1/weather/:city").pricing, {
    type: "fixed",
    amount: "0.01",
    currency: "USD",
  });
  assert.deepEqual(call.body.endpoints.find((e) => e.path === "/v1/forecast").pricing, {
    type: "dynamic",
    currency: "USD",
    min: "0.01",
    max: "0.07",
  });
});

test("browsers get an HTML paywall with the checkout link", async () => {
  const { res } = await runExpress(makePay402(fakeNetwork()), {
    url: "/v1/weather/lagos",
    headers: { accept: "text/html", "user-agent": "Mozilla/5.0" },
  });
  assert.equal(res.statusCode, 402);
  assert.match(res.body, /Pay with 100Pay/);
  assert.match(res.body, /pay402\/checkout\/pi_test1/);
});

test("fetch/Next.js adapter: 402 when unpaid, handler + receipt when paid", async () => {
  const net = fakeNetwork();
  const pay402 = makePay402(net);
  const GET = pay402.next(async (_req, ctx) => Response.json({ city: (await ctx.params).city }));

  const unpaid = await GET(new Request("https://api.acme.test/v1/weather/lagos"), { params: Promise.resolve({ city: "lagos" }) });
  assert.equal(unpaid.status, 402);
  assert.ok(unpaid.headers.get("payment-required"));
  assert.equal((await unpaid.json()).extensions.pay402.info.intentId, "pi_test1");

  const paid = await GET(
    new Request("https://api.acme.test/v1/weather/lagos", { headers: { "x-pay402": "pi_ok" } }),
    { params: Promise.resolve({ city: "lagos" }) }
  );
  assert.equal(paid.status, 200);
  assert.equal(paid.headers.get("x-pay402-receipt"), "pi_ok");
  assert.deepEqual(await paid.json(), { city: "lagos" });

  const POST = pay402.next(async () => new Response("ok"));
  await POST(
    new Request("https://api.acme.test/v1/forecast", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ days: 2 }),
    })
  );
  const create = net.calls.filter((c) => c.url.endsWith("/pay402/intents")).pop();
  assert.equal(create.body.amount, "0.02");
});

test("catalog helpers: JSON for agents, escaped HTML for people", async () => {
  const net = fakeNetwork();
  const handler = catalogHandler({ seller: "acme", fetch: net.fetchImpl, cacheSeconds: 0 });
  const res = {
    code: 0, headers: {}, body: "",
    status(c) { this.code = c; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    send(b) { this.body = b; },
  };
  await handler({ headers: { accept: "application/json" }, query: {} }, res);
  assert.equal(res.code, 200);
  assert.equal(JSON.parse(res.body).services[0].endpoints[0].path, "/v1/weather/:city");

  await handler({ headers: { accept: "text/html" }, query: {} }, res);
  assert.match(res.body, /Acme &lt;script&gt;/);
  assert.doesNotMatch(res.body, /<script>/);
  assert.match(res.body, /0\.01 USD/);
  assert.match(res.body, /Verified by 100Pay/);

  // An outage serves the last good catalog when there is one…
  const stale = catalogRoute({ seller: "acme", fetch: fakeNetwork({ apiDown: true }).fetchImpl, cacheSeconds: 0 });
  assert.equal((await stale(new Request("https://acme.test/402?format=json"))).status, 200);
  // …and 503 when there never was one.
  const route = catalogRoute({ seller: "never-cached", fetch: fakeNetwork({ apiDown: true }).fetchImpl, cacheSeconds: 0 });
  const down = await route(new Request("https://acme.test/402?format=json"));
  assert.equal(down.status, 503);
  assert.equal(typeof renderCatalogHtml, "function");
});

test("x402 payouts follow the USDC wallet linked in the 100Pay dashboard when code sets no payTo", async () => {
  const WALLET = "0x2222222222222222222222222222222222222222";
  const remotePayTo = { value: WALLET };
  const net = fakeNetwork({ remotePayTo });
  const pay402 = makePay402(net, { payTo: undefined });

  const sync = await pay402.sync();
  assert.equal(sync.seller.payTo.base, WALLET);
  const syncCall = net.calls.find((c) => c.url.endsWith("/pay402/services/sync"));
  assert.ok(!("payTo" in syncCall.body), "sync must not overwrite the dashboard's payout wallet");

  const first = await runExpress(pay402, { url: "/v1/weather/lagos" });
  assert.equal(first.res.statusCode, 402);
  assert.equal(first.res.body.accepts[0].payTo, WALLET);

  // Unlinked in the dashboard: the next intent says so and x402 is no longer offered.
  remotePayTo.value = null;
  const second = await runExpress(pay402, { url: "/v1/weather/abuja" });
  assert.equal(second.res.statusCode, 402);
  assert.deepEqual(second.res.body.accepts, []);
  assert.ok(second.res.body.extensions.pay402.info.intentId);

  // Linked again: picked up from the intent response, no restart needed.
  remotePayTo.value = WALLET;
  const third = await runExpress(pay402, { url: "/v1/weather/kano" });
  assert.equal(third.res.body.accepts[0].payTo, WALLET);
});

test("payTo.base set in code wins over the dashboard wallet and is synced", async () => {
  const net = fakeNetwork({ remotePayTo: { value: "0x2222222222222222222222222222222222222222" } });
  const pay402 = makePay402(net);
  await pay402.sync();
  const syncCall = net.calls.find((c) => c.url.endsWith("/pay402/services/sync"));
  assert.equal(syncCall.body.payTo.base, PAY_TO);
  const unpaid = await runExpress(pay402, { url: "/v1/weather/lagos" });
  assert.equal(unpaid.res.body.accepts[0].payTo, PAY_TO);

  // An empty env var (payTo: { base: undefined }) means "use the dashboard wallet".
  const env = makePay402(fakeNetwork({ remotePayTo: { value: null } }), { payTo: { base: undefined } });
  await env.sync();
  const none = await runExpress(env, { url: "/v1/weather/lagos" });
  assert.deepEqual(none.res.body.accepts, []);
});

test("config validation", () => {
  assert.throws(() => createPay402({ secretKey: "x", service: { name: "A" }, routes: [] }), /baseUrl/);
  assert.throws(
    () =>
      createPay402({
        secretKey: "x",
        service: { name: "A", baseUrl: "https://a.test" },
        routes: [{ method: "GET", path: "/a", name: "A", price: { amount: "1" } }],
        payTo: { base: "not-an-address" },
      }),
    /payTo/
  );
});
