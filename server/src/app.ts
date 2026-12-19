import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import type { AppConfig } from "./config.js";
import { createAuditController } from "./controllers/auditController.js";
import { getDatabaseStatus } from "./db.js";
import { createRequireAuth } from "./middleware/auth.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { createAuditRouter } from "./routes/audit.js";
import { createAuthRouter } from "./routes/auth.js";
import { createDeploymentsRouter } from "./routes/deployments.js";
import { createPermitsRouter } from "./routes/permits.js";
import { asyncHandler } from "./utils/asyncHandler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultClientDistDir = path.resolve(__dirname, "../../client/dist");

export function createApp(
  config: AppConfig,
  options?: { clientDistDir?: string }
): Express {
  const app = express();

  if (config.nodeEnv === "production") {
    app.set("trust proxy", 1);
  }

  app.disable("x-powered-by");
  app.use(requestLogger);
  app.use(
    cors({
      origin: config.corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "256kb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    const dbStatus = getDatabaseStatus();
    const statusCode = dbStatus === "connected" ? 200 : 503;
    res.status(statusCode).json({
      status: dbStatus === "connected" ? "ok" : "degraded",
      database: dbStatus,
      version: config.appVersion,
    });
  });

  app.use("/api/auth", createAuthRouter(config));
  app.use("/api/deployments", createDeploymentsRouter(config));
  app.use("/api/permits", createPermitsRouter(config));
  app.use("/api/audit", createAuditRouter(config));

  const auditController = createAuditController();
  const requireAuth = createRequireAuth(config.jwtSecret);
  app.get("/api/metrics", requireAuth, asyncHandler(auditController.metrics));

  // Ensure unknown API routes always return JSON 404, never SPA index.html.
  app.use("/api", notFoundHandler);

  // Serve built React frontend from the same origin when present.
  const clientDistDir = options?.clientDistDir ?? defaultClientDistDir;
  const indexHtmlPath = path.join(clientDistDir, "index.html");
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistDir));
    app.get("*", (req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
