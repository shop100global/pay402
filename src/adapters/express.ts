// Express (4 and 5) adapter. Mount at app level, after body parsing:
//
//   app.use(express.json());
//   app.use(pay402.express());

import type { Pay402Engine } from "../engine";
import type { Pay402Request } from "../types";
import { lowercaseHeaders } from "../util";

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

const wantsHtml = (req: Pay402Request) => {
  const accept = req.header("accept") || "";
  const agent = req.header("user-agent") || "";
  return accept.includes("text/html") && /Mozilla/i.test(agent);
};

export function toPay402Request(req: ExpressLikeRequest): Pay402Request {
  const headers = lowercaseHeaders(req.headers);
  const rawUrl = req.originalUrl || req.url || "/";
  const pathname = new URL(rawUrl, "http://localhost").pathname;
  const host = req.get?.("host") || headers.host || "localhost";
  const protocol = req.protocol || "https";
  return {
    method: req.method,
    url: `${protocol}://${host}${rawUrl}`,
    path: pathname,
    header: (name: string) => headers[name.toLowerCase()],
    headers,
    query: (req.query as Record<string, unknown>) || {},
    body: req.body,
    ip: req.ip,
  };
}

export function expressMiddleware(engine: Pay402Engine) {
  return async function pay402Middleware(req: ExpressLikeRequest, res: ExpressLikeResponse, next: ExpressLikeNext) {
    try {
      const request = toPay402Request(req);
      const decision = await engine.handle(request);
      if (decision.type === "skip") return next();
      if (decision.type === "allow") {
        for (const [name, value] of Object.entries(decision.headers)) res.setHeader(name, value);
        req.pay402 = decision.paidWith;
        if (res.locals) res.locals.pay402 = decision.paidWith;
        return next();
      }
      res.status(decision.status);
      for (const [name, value] of Object.entries(decision.headers)) res.setHeader(name, value);
      if (decision.html && wantsHtml(request)) {
        res.setHeader("content-type", "text/html; charset=utf-8");
        return res.send(decision.html);
      }
      return res.json(decision.body);
    } catch (error) {
      return next(error);
    }
  };
}
