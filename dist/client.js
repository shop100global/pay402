"use strict";
// Thin client for the 100Pay PAY402 seller API. Never logs the key.
Object.defineProperty(exports, "__esModule", { value: true });
exports.Pay402Client = exports.Pay402ApiError = exports.DEFAULT_API_BASE = exports.SDK_VERSION = void 0;
const util_1 = require("./util");
exports.SDK_VERSION = "3.0.0";
exports.DEFAULT_API_BASE = "https://api.100pay.co/api/v1";
class Pay402ApiError extends Error {
    constructor(message, status, code) {
        super(message);
        this.status = status;
        this.code = code;
        this.name = "Pay402ApiError";
    }
}
exports.Pay402ApiError = Pay402ApiError;
class Pay402Client {
    constructor(options) {
        this.options = options;
        if (!options.secretKey)
            throw new Error("pay402: secretKey is required");
        this.base = String(options.apiBase || exports.DEFAULT_API_BASE).replace(/\/+$/, "");
        this.fetchImpl = options.fetch || fetch;
        this.timeoutMs = options.timeoutMs ?? 8000;
    }
    authHeaders() {
        const key = this.options.secretKey;
        return key.startsWith("p402_sk_") ? { "x-pay402-key": key } : { "api-key": key };
    }
    async request(method, path, body, extraHeaders = {}, retries = method === "GET" ? 2 : 0) {
        let lastError;
        for (let attempt = 0; attempt <= retries; attempt++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), this.timeoutMs);
            try {
                const response = await this.fetchImpl(`${this.base}${path}`, {
                    method,
                    headers: {
                        accept: "application/json",
                        "user-agent": `@100pay-hq/pay402/${exports.SDK_VERSION}`,
                        ...(body !== undefined ? { "content-type": "application/json" } : {}),
                        ...this.authHeaders(),
                        ...extraHeaders,
                    },
                    body: body !== undefined ? JSON.stringify(body) : undefined,
                    signal: controller.signal,
                });
                const text = await response.text();
                let json = null;
                try {
                    json = text ? JSON.parse(text) : null;
                }
                catch {
                    json = null;
                }
                if (!response.ok) {
                    const message = (json?.error && (json.error.message || json.error)) ||
                        `100Pay API ${method} ${path} failed (${response.status})`;
                    throw new Pay402ApiError(String(message), response.status, json?.error?.code);
                }
                return (json?.data ?? json);
            }
            catch (error) {
                lastError = error;
                const retryable = !(error instanceof Pay402ApiError) || error.status >= 500 || error.status === 429;
                if (!retryable || attempt === retries)
                    break;
                await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
            }
            finally {
                clearTimeout(timer);
            }
        }
        throw lastError;
    }
    sync(body) {
        return this.request("POST", "/pay402/services/sync", body);
    }
    createIntent(body) {
        return this.request("POST", "/pay402/intents", body);
    }
    redeem(intentId, body) {
        // Unique per incoming request: a lost response can be retried safely,
        // but a second request can never reuse the first one's redemption.
        return this.request("POST", `/pay402/intents/${encodeURIComponent(intentId)}/redeem`, body, {
            "idempotency-key": `${intentId}:${(0, util_1.randomId)()}`,
        }, 1);
    }
    getSellerIntent(intentId) {
        return this.request("GET", `/pay402/seller/intents/${encodeURIComponent(intentId)}`);
    }
    getProfile() {
        return this.request("GET", "/pay402/seller/profile");
    }
}
exports.Pay402Client = Pay402Client;
