import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const requestId =
    (typeof req.headers["x-request-id"] === "string" &&
      req.headers["x-request-id"].trim()) ||
    crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);

  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs =
      Math.round(Number(process.hrtime.bigint() - startedAt) / 1e4) / 100;
    const entry = {
      timestamp: new Date().toISOString(),
      level: res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
      requestId,
      method: req.method,
      route: req.originalUrl.split("?")[0],
      status: res.statusCode,
      durationMs,
    };
    if (process.env.NODE_ENV !== "test") {
      console.log(JSON.stringify(entry));
    }
  });

  next();
}
