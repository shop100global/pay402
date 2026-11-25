"use strict";
// Express (4 and 5) adapter. Mount at app level, after body parsing:
//
//   app.use(express.json());
//   app.use(pay402.express());
Object.defineProperty(exports, "__esModule", { value: true });
exports.toPay402Request = toPay402Request;
exports.expressMiddleware = expressMiddleware;
const util_1 = require("../util");
const wantsHtml = (req) => {
    const accept = req.header("accept") || "";
    const agent = req.header("user-agent") || "";
    return accept.includes("text/html") && /Mozilla/i.test(agent);
};
function toPay402Request(req) {
    const headers = (0, util_1.lowercaseHeaders)(req.headers);
    const rawUrl = req.originalUrl || req.url || "/";
    const pathname = new URL(rawUrl, "http://localhost").pathname;
    const host = req.get?.("host") || headers.host || "localhost";
    const protocol = req.protocol || "https";
    return {
        method: req.method,
        url: `${protocol}://${host}${rawUrl}`,
        path: pathname,
        header: (name) => headers[name.toLowerCase()],
        headers,
        query: req.query || {},
        body: req.body,
        ip: req.ip,
    };
}
function expressMiddleware(engine) {
    return async function pay402Middleware(req, res, next) {
        try {
            const request = toPay402Request(req);
            const decision = await engine.handle(request);
            if (decision.type === "skip")
                return next();
            if (decision.type === "allow") {
                for (const [name, value] of Object.entries(decision.headers))
                    res.setHeader(name, value);
                req.pay402 = decision.paidWith;
                if (res.locals)
                    res.locals.pay402 = decision.paidWith;
                return next();
            }
            res.status(decision.status);
            for (const [name, value] of Object.entries(decision.headers))
                res.setHeader(name, value);
            if (decision.html && wantsHtml(request)) {
                res.setHeader("content-type", "text/html; charset=utf-8");
                return res.send(decision.html);
            }
            return res.json(decision.body);
        }
        catch (error) {
            return next(error);
        }
    };
}
