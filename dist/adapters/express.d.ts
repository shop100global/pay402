import type { Pay402Engine } from "../engine";
import type { Pay402Request } from "../types";
export type ExpressLikeRequest = {
    method: string;
    originalUrl?: string;
    url: string;
    protocol?: string;
    headers: Record<string, unknown>;
    query?: Record<string, unknown>;
    body?: unknown;
    ip?: string;
    get?(name: string): string | undefined;
    pay402?: unknown;
};
export type ExpressLikeResponse = {
    status(code: number): ExpressLikeResponse;
    setHeader(name: string, value: string): void;
    json(body: unknown): void;
    send(body: unknown): void;
    type?(value: string): ExpressLikeResponse;
    locals?: Record<string, unknown>;
};
export type ExpressLikeNext = (error?: unknown) => void;
export declare function toPay402Request(req: ExpressLikeRequest): Pay402Request;
export declare function expressMiddleware(engine: Pay402Engine): (req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressLikeNext) => Promise<void>;
