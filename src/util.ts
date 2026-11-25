// Path matching, hashing and encoding helpers (no runtime dependencies).

import type { HttpMethod } from "./types";

export const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export function normalizeMethod(method: string): HttpMethod {
  const value = String(method || "").toUpperCase() as HttpMethod;
  if (!METHODS.includes(value)) throw new Error(`pay402: unsupported method ${method}`);
  return value;
}

/** Leading slash, no query, collapsed and trailing slashes removed, [p]/{p} → :p */
export function normalizePath(path: string): string {
  let value = String(path || "").split("#")[0].split("?")[0];
  try {
    value = decodeURI(value);
  } catch {
    // compare literally
  }
  value = value
    .replace(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g, ":$1")
    .replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ":$1");
  if (!value.startsWith("/")) value = `/${value}`;
  value = value.replace(/\/{2,}/g, "/");
  if (value.length > 1) value = value.replace(/\/+$/, "");
  return value;
}

export interface CompiledPath {
  pattern: string;
  regex: RegExp;
  params: string[];
  specificity: number;
}

export function compilePath(pattern: string): CompiledPath {
  const normalized = normalizePath(pattern);
  const params: string[] = [];
  const source = normalized
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        params.push(segment.slice(1));
        return "([^/]+)";
      }
      if (segment === "*") return ".*";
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

export function matchPath(compiled: CompiledPath, path: string): Record<string, string> | null {
  const match = compiled.regex.exec(normalizePath(path));
  if (!match) return null;
  const params: Record<string, string> = {};
  compiled.params.forEach((name, index) => {
    params[name] = decodeURIComponent(match[index + 1]);
  });
  return params;
}

/** Deterministic JSON (sorted keys). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

let nodeCrypto: typeof import("crypto") | null | undefined;
function loadNodeCrypto(): typeof import("crypto") | null {
  if (nodeCrypto !== undefined) return nodeCrypto;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    nodeCrypto = require("crypto");
  } catch {
    nodeCrypto = null;
  }
  return nodeCrypto ?? null;
}

export async function sha256Hex(input: string): Promise<string> {
  const subtle = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest("SHA-256", new TextEncoder().encode(input));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  const crypto = loadNodeCrypto();
  if (!crypto) throw new Error("pay402: no SHA-256 implementation available");
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function randomId(): string {
  const webCrypto = (globalThis as { crypto?: Crypto }).crypto;
  if (webCrypto?.randomUUID) return webCrypto.randomUUID();
  const crypto = loadNodeCrypto();
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function toBase64Json(value: unknown): string {
  const json = JSON.stringify(value);
  if (typeof Buffer !== "undefined") return Buffer.from(json, "utf8").toString("base64");
  return btoa(unescape(encodeURIComponent(json)));
}

export function fromBase64Json<T = unknown>(value: string): T {
  const json =
    typeof Buffer !== "undefined"
      ? Buffer.from(value, "base64").toString("utf8")
      : decodeURIComponent(escape(atob(value)));
  return JSON.parse(json) as T;
}

/** Decimal string → integer string in atomic units, rounded up. */
export function toAtomicUnits(amount: string, decimals: number): string {
  const [whole, fraction = ""] = String(amount).split(".");
  const padded = (fraction + "0".repeat(decimals)).slice(0, decimals);
  let atomic = BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(padded || "0");
  if (fraction.length > decimals && /[1-9]/.test(fraction.slice(decimals))) atomic += 1n;
  return atomic.toString();
}

export function normalizeDecimal(value: string | number, field = "amount"): string {
  const text = typeof value === "number" ? value.toString() : String(value ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`pay402: ${field} must be a positive decimal`);
  const [whole, fraction] = text.split(".");
  const cleanWhole = whole.replace(/^0+(?=\d)/, "");
  const cleanFraction = (fraction || "").replace(/0+$/, "");
  return cleanFraction ? `${cleanWhole}.${cleanFraction}` : cleanWhole;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function lowercaseHeaders(input: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (value === undefined || value === null) continue;
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  return out;
}
