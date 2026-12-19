import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "../..");

// Load root .env if present; existing process.env values take precedence.
dotenv.config({ path: path.join(repoRoot, ".env") });

export interface AppConfig {
  nodeEnv: string;
  port: number;
  publicBaseUrl: string;
  corsOrigin: string;
  cookieSecure: boolean;
  mongodbUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  jwtMaxAgeMs: number;
  permitSecret: string;
  simulatorStepDelayMs: number;
  appVersion: string;
}

function parseDurationToMs(raw: string): number {
  const match = raw.trim().match(/^(\d+)(ms|s|m|h|d)$/);
  if (!match) {
    throw new Error(`Invalid JWT_EXPIRES_IN duration format: "${raw}"`);
  }
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * multipliers[unit];
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV?.trim() || "development";
  const portRaw = process.env.PORT?.trim() || "4000";
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT: "${portRaw}"`);
  }

  const jwtSecret = requireEnv("JWT_SECRET");
  const permitSecret = requireEnv("PERMIT_SECRET");
  if (jwtSecret.length < 16) {
    throw new Error("JWT_SECRET must be at least 16 characters long");
  }
  if (permitSecret.length < 16) {
    throw new Error("PERMIT_SECRET must be at least 16 characters long");
  }

  const jwtExpiresIn = process.env.JWT_EXPIRES_IN?.trim() || "24h";
  const jwtMaxAgeMs = parseDurationToMs(jwtExpiresIn);

  const delayRaw = process.env.SIMULATOR_STEP_DELAY_MS?.trim() ?? "400";
  const simulatorStepDelayMs = Number(delayRaw);
  if (!Number.isFinite(simulatorStepDelayMs) || simulatorStepDelayMs < 0) {
    throw new Error(`Invalid SIMULATOR_STEP_DELAY_MS: "${delayRaw}"`);
  }

  const publicBaseUrl = (
    process.env.PUBLIC_BASE_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    `http://localhost:${port}`
  ).replace(/\/+$/, "");

  const corsOrigin =
    process.env.CORS_ORIGIN?.trim() ||
    (nodeEnv === "production" ? publicBaseUrl : "http://localhost:5173");

  const cookieSecureRaw = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (
    cookieSecureRaw !== undefined &&
    cookieSecureRaw !== "" &&
    cookieSecureRaw !== "true" &&
    cookieSecureRaw !== "false"
  ) {
    throw new Error(
      `Invalid COOKIE_SECURE value: "${process.env.COOKIE_SECURE}" (expected "true" or "false")`
    );
  }
  const cookieSecure =
    cookieSecureRaw === "true"
      ? true
      : cookieSecureRaw === "false"
        ? false
        : nodeEnv === "production";

  const mongodbUri = requireEnv("MONGODB_URI");

  return {
    nodeEnv,
    port,
    publicBaseUrl,
    corsOrigin,
    cookieSecure,
    mongodbUri,
    jwtSecret,
    jwtExpiresIn,
    jwtMaxAgeMs,
    permitSecret,
    simulatorStepDelayMs,
    appVersion: "1.0.0",
  };
}
