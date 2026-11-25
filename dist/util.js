"use strict";
// Path matching, hashing and encoding helpers (no runtime dependencies).
Object.defineProperty(exports, "__esModule", { value: true });
exports.METHODS = void 0;
exports.normalizeMethod = normalizeMethod;
exports.normalizePath = normalizePath;
exports.compilePath = compilePath;
exports.matchPath = matchPath;
exports.stableStringify = stableStringify;
exports.sha256Hex = sha256Hex;
exports.randomId = randomId;
exports.toBase64Json = toBase64Json;
exports.fromBase64Json = fromBase64Json;
exports.toAtomicUnits = toAtomicUnits;
exports.normalizeDecimal = normalizeDecimal;
exports.escapeHtml = escapeHtml;
exports.lowercaseHeaders = lowercaseHeaders;
exports.METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
function normalizeMethod(method) {
    const value = String(method || "").toUpperCase();
    if (!exports.METHODS.includes(value))
        throw new Error(`pay402: unsupported method ${method}`);
    return value;
}
/** Leading slash, no query, collapsed and trailing slashes removed, [p]/{p} → :p */
function normalizePath(path) {
    let value = String(path || "").split("#")[0].split("?")[0];
    try {
        value = decodeURI(value);
    }
    catch {
        // compare literally
    }
    value = value
        .replace(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g, ":$1")
        .replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ":$1");
    if (!value.startsWith("/"))
        value = `/${value}`;
    value = value.replace(/\/{2,}/g, "/");
    if (value.length > 1)
        value = value.replace(/\/+$/, "");
    return value;
}
function compilePath(pattern) {
    const normalized = normalizePath(pattern);
    const params = [];
    const source = normalized
        .split("/")
        .map((segment) => {
        if (segment.startsWith(":")) {
            params.push(segment.slice(1));
            return "([^/]+)";
        }
        if (segment === "*")
            return ".*";
        return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
        .join("/");
    return {
        pattern: normalized,
        regex: new RegExp(`^${source}$`),
        params,
        // Fewer params = more specific: /users/me beats /users/:id
        specificity: normalized.split("/").length * 10 - params.length,
    };
}
function matchPath(compiled, path) {
    const match = compiled.regex.exec(normalizePath(path));
    if (!match)
        return null;
    const params = {};
    compiled.params.forEach((name, index) => {
        params[name] = decodeURIComponent(match[index + 1]);
    });
    return params;
}
/** Deterministic JSON (sorted keys). */
function stableStringify(value) {
    if (value === null || typeof value !== "object")
        return JSON.stringify(value) ?? "null";
    if (Array.isArray(value))
        return `[${value.map(stableStringify).join(",")}]`;
    const record = value;
    return `{${Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
        .join(",")}}`;
}
let nodeCrypto;
function loadNodeCrypto() {
    if (nodeCrypto !== undefined)
        return nodeCrypto;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        nodeCrypto = require("crypto");
    }
    catch {
        nodeCrypto = null;
    }
    return nodeCrypto ?? null;
}
async function sha256Hex(input) {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
        const digest = await subtle.digest("SHA-256", new TextEncoder().encode(input));
        return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
    }
    const crypto = loadNodeCrypto();
    if (!crypto)
        throw new Error("pay402: no SHA-256 implementation available");
    return crypto.createHash("sha256").update(input).digest("hex");
}
function randomId() {
    const webCrypto = globalThis.crypto;
    if (webCrypto?.randomUUID)
        return webCrypto.randomUUID();
    const crypto = loadNodeCrypto();
    if (crypto?.randomUUID)
        return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
function toBase64Json(value) {
    const json = JSON.stringify(value);
    if (typeof Buffer !== "undefined")
        return Buffer.from(json, "utf8").toString("base64");
    return btoa(unescape(encodeURIComponent(json)));
}
function fromBase64Json(value) {
    const json = typeof Buffer !== "undefined"
        ? Buffer.from(value, "base64").toString("utf8")
        : decodeURIComponent(escape(atob(value)));
    return JSON.parse(json);
}
/** Decimal string → integer string in atomic units, rounded up. */
function toAtomicUnits(amount, decimals) {
    const [whole, fraction = ""] = String(amount).split(".");
    const padded = (fraction + "0".repeat(decimals)).slice(0, decimals);
    let atomic = BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(padded || "0");
    if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals)))
        atomic += 1n;
    return atomic.toString();
}
function normalizeDecimal(value, field = "amount") {
    const text = typeof value === "number" ? value.toString() : String(value ?? "").trim();
    if (!/^\d+(\.\d+)?$/.test(text))
        throw new Error(`pay402: ${field} must be a positive decimal`);
    const [whole, fraction] = text.split(".");
    const cleanWhole = whole.replace(/^0+(?=\d)/, "");
    const cleanFraction = (fraction || "").replace(/0+$/, "");
    return cleanFraction ? `${cleanWhole}.${cleanFraction}` : cleanWhole;
}
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
function lowercaseHeaders(input) {
    const out = {};
    for (const [key, value] of Object.entries(input || {})) {
        if (value === undefined || value === null)
            continue;
        out[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
    }
    return out;
}
