"use strict";
// @100pay-hq/pay402 v3 — sell API calls to AI agents.
//
//   import { createPay402 } from "@100pay-hq/pay402";
//   const pay402 = createPay402({ secretKey, service, routes, payTo });
//   app.use(express.json());
//   app.use(pay402.express());          // Express
//   export const GET = pay402.next(fn);  // Next.js App Router / fetch runtimes
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderCatalogHtml = exports.fetchCatalog = exports.catalogRoute = exports.catalogHandler = exports.fromFetchRequest = exports.toPay402Request = exports.SDK_VERSION = exports.Pay402ApiError = exports.Pay402Client = exports.PAY402_INFO_SCHEMA = exports.DEFAULT_FACILITATOR = exports.BASE_USDC = exports.BASE_NETWORK = exports.Pay402Engine = void 0;
exports.createPay402 = createPay402;
exports.withPay402 = withPay402;
const engine_1 = require("./engine");
const express_1 = require("./adapters/express");
const fetch_1 = require("./adapters/fetch");
__exportStar(require("./types"), exports);
var engine_2 = require("./engine");
Object.defineProperty(exports, "Pay402Engine", { enumerable: true, get: function () { return engine_2.Pay402Engine; } });
Object.defineProperty(exports, "BASE_NETWORK", { enumerable: true, get: function () { return engine_2.BASE_NETWORK; } });
Object.defineProperty(exports, "BASE_USDC", { enumerable: true, get: function () { return engine_2.BASE_USDC; } });
Object.defineProperty(exports, "DEFAULT_FACILITATOR", { enumerable: true, get: function () { return engine_2.DEFAULT_FACILITATOR; } });
Object.defineProperty(exports, "PAY402_INFO_SCHEMA", { enumerable: true, get: function () { return engine_2.PAY402_INFO_SCHEMA; } });
var client_1 = require("./client");
Object.defineProperty(exports, "Pay402Client", { enumerable: true, get: function () { return client_1.Pay402Client; } });
Object.defineProperty(exports, "Pay402ApiError", { enumerable: true, get: function () { return client_1.Pay402ApiError; } });
Object.defineProperty(exports, "SDK_VERSION", { enumerable: true, get: function () { return client_1.SDK_VERSION; } });
var express_2 = require("./adapters/express");
Object.defineProperty(exports, "toPay402Request", { enumerable: true, get: function () { return express_2.toPay402Request; } });
var fetch_2 = require("./adapters/fetch");
Object.defineProperty(exports, "fromFetchRequest", { enumerable: true, get: function () { return fetch_2.fromFetchRequest; } });
var catalog_1 = require("./catalog");
Object.defineProperty(exports, "catalogHandler", { enumerable: true, get: function () { return catalog_1.catalogHandler; } });
Object.defineProperty(exports, "catalogRoute", { enumerable: true, get: function () { return catalog_1.catalogRoute; } });
Object.defineProperty(exports, "fetchCatalog", { enumerable: true, get: function () { return catalog_1.fetchCatalog; } });
Object.defineProperty(exports, "renderCatalogHtml", { enumerable: true, get: function () { return catalog_1.renderCatalogHtml; } });
function createPay402(config) {
    const engine = new engine_1.Pay402Engine(config);
    let started = false;
    const ensureSync = () => {
        if (started || config.syncOnStart === false)
            return;
        started = true;
        void engine.syncInBackground();
    };
    return {
        engine,
        sync: () => engine.sync(),
        express() {
            ensureSync();
            return (0, express_1.expressMiddleware)(engine);
        },
        next(handler) {
            ensureSync();
            return (0, fetch_1.withFetch)(engine, handler);
        },
        fetch(handler) {
            ensureSync();
            return (0, fetch_1.withFetch)(engine, handler);
        },
        handle: (request) => engine.handle(request),
    };
}
/**
 * @deprecated v2 API. Use createPay402(). Payments now use 100Pay payment
 * intents (`X-PAY402: pi_…`) and x402 v2; NanoApps upload is gone (the
 * catalog syncs to the 100Pay marketplace instead).
 */
function withPay402(legacy) {
    // eslint-disable-next-line no-console
    console.warn("[pay402] withPay402() is deprecated and will be removed in v4. Use createPay402() — see MIGRATION.md.");
    const baseUrl = legacy.service?.baseUrl || legacy.baseUrl || process.env.PAY402_BASE_URL;
    if (!baseUrl) {
        throw new Error("pay402 v3: set service.baseUrl (or PAY402_BASE_URL) so agents know where to call your API");
    }
    const routes = legacy.routes.map((route) => {
        const price = route.price;
        return {
            name: route.name,
            description: route.description,
            path: route.path,
            method: route.method.toUpperCase(),
            price: typeof price === "function"
                ? async (ctx) => (await price({
                    body: ctx.body,
                    route: { params: ctx.params, query: ctx.query, path: ctx.path, method: ctx.method, originalUrl: ctx.path },
                    headers: ctx.headers,
                }))
                : { amount: price.amount, currency: price.currency || "USD" },
        };
    });
    return createPay402({
        secretKey: String(legacy.secretKey || legacy._100PayApiKey || ""),
        service: legacy.service || { name: legacy.serviceName || "API", baseUrl },
        routes,
        payTo: legacy.wallet && /^0x[a-fA-F0-9]{40}$/.test(legacy.wallet) ? { base: legacy.wallet } : undefined,
        facilitator: legacy.facilitator?.url ? { url: legacy.facilitator.url } : undefined,
    }).express();
}
