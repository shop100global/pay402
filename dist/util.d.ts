import type { HttpMethod } from "./types";
export declare const METHODS: HttpMethod[];
export declare function normalizeMethod(method: string): HttpMethod;
/** Leading slash, no query, collapsed and trailing slashes removed, [p]/{p} → :p */
export declare function normalizePath(path: string): string;
export interface CompiledPath {
    pattern: string;
    regex: RegExp;
    params: string[];
    specificity: number;
}
export declare function compilePath(pattern: string): CompiledPath;
export declare function matchPath(compiled: CompiledPath, path: string): Record<string, string> | null;
/** Deterministic JSON (sorted keys). */
export declare function stableStringify(value: unknown): string;
export declare function sha256Hex(input: string): Promise<string>;
export declare function randomId(): string;
export declare function toBase64Json(value: unknown): string;
export declare function fromBase64Json<T = unknown>(value: string): T;
/** Decimal string → integer string in atomic units, rounded up. */
export declare function toAtomicUnits(amount: string, decimals: number): string;
export declare function normalizeDecimal(value: string | number, field?: string): string;
export declare function escapeHtml(value: unknown): string;
export declare function lowercaseHeaders(input: Record<string, unknown>): Record<string, string>;
