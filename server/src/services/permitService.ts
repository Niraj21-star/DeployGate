import crypto from "node:crypto";
import { canonicalizeJson } from "./auditService.js";
import type { ChangeType, Environment, Verdict } from "./policyEngine.js";

export const PERMIT_TTL_MS = 15 * 60 * 1000;

export const PERMIT_ERROR_CODES = {
  INVALID_SIGNATURE: "PERMIT_INVALID_SIGNATURE",
  EXPIRED: "PERMIT_EXPIRED",
  NOT_FOUND: "PERMIT_NOT_FOUND",
  ALREADY_CONSUMED: "PERMIT_ALREADY_CONSUMED",
  DIGEST_MISMATCH: "PERMIT_DIGEST_MISMATCH",
  DEPLOYMENT_NOT_READY: "DEPLOYMENT_NOT_READY",
  DEPLOYMENT_NOT_FOUND: "DEPLOYMENT_NOT_FOUND",
} as const;

export interface RequestDigestInput {
  service: string;
  version: string;
  environment: Environment;
  changeType: ChangeType;
  imageTag: string;
  locChanged: number;
  hasDbMigration: boolean;
  hasRollbackPlan: boolean;
  stagingSoakMinutes: number;
  testsPassed: boolean;
  verdict: Verdict;
  riskScore: number;
  triggeredRules: readonly string[];
  requirements: readonly string[];
  reviewedBy: string | null;
  reviewNote: string | null;
}

export interface PermitTokenPayload {
  permitId: string;
  deploymentId: string;
  requestDigest: string;
  issuedTo: string;
  expiresAt: string;
}

export type SignatureCheckResult =
  | { valid: true; payload: PermitTokenPayload }
  | { valid: false; reason: string };

/**
 * SHA-256 of canonical manifest fields + verdict + review state.
 * Any post-issuance modification breaks digest verification.
 */
export function computeRequestDigest(input: RequestDigestInput): string {
  const canonical = canonicalizeJson({
    service: input.service,
    version: input.version,
    environment: input.environment,
    changeType: input.changeType,
    imageTag: input.imageTag,
    locChanged: input.locChanged,
    hasDbMigration: input.hasDbMigration,
    hasRollbackPlan: input.hasRollbackPlan,
    stagingSoakMinutes: input.stagingSoakMinutes,
    testsPassed: input.testsPassed,
    verdict: input.verdict,
    riskScore: input.riskScore,
    triggeredRules: [...input.triggeredRules],
    requirements: [...input.requirements],
    reviewedBy: input.reviewedBy,
    reviewNote: input.reviewNote,
  });

  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * SHA-256 hash of a raw permit token. Only this hash is persisted in MongoDB.
 */
export function hashPermitToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Formats a permit token as base64url(payload).base64url(HMAC-SHA256(payloadB64, secret)).
 */
export function signPermitToken(
  payload: PermitTokenPayload,
  secret: string
): string {
  const payloadSegment = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signatureSegment = crypto
    .createHmac("sha256", secret)
    .update(payloadSegment, "utf8")
    .digest("base64url");
  return `${payloadSegment}.${signatureSegment}`;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Verifies permit token format, HMAC-SHA256 signature (timing-safe), and payload shape.
 */
export function verifyPermitSignature(
  token: string,
  secret: string
): SignatureCheckResult {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "Malformed permit token structure." };
  }

  const [payloadSegment, signatureSegment] = parts;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payloadSegment, "utf8")
    .digest("base64url");

  const actualBuf = Buffer.from(signatureSegment, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return { valid: false, reason: "Invalid permit signature." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(payloadSegment, "base64url").toString("utf8")
    );
  } catch {
    return { valid: false, reason: "Permit payload is not valid JSON." };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { valid: false, reason: "Permit payload must be an object." };
  }

  const candidate = parsed as Record<string, unknown>;
  if (
    !isNonEmptyString(candidate.permitId) ||
    !isNonEmptyString(candidate.deploymentId) ||
    !isNonEmptyString(candidate.requestDigest) ||
    !isNonEmptyString(candidate.issuedTo) ||
    !isNonEmptyString(candidate.expiresAt)
  ) {
    return { valid: false, reason: "Permit payload is missing required fields." };
  }

  return {
    valid: true,
    payload: {
      permitId: candidate.permitId,
      deploymentId: candidate.deploymentId,
      requestDigest: candidate.requestDigest,
      issuedTo: candidate.issuedTo,
      expiresAt: candidate.expiresAt,
    },
  };
}

/**
 * Checks whether an ISO expiration timestamp is expired relative to nowMs.
 */
export function isPermitExpired(
  expiresAtIso: string,
  nowMs: number = Date.now()
): boolean {
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) {
    return true;
  }
  return nowMs >= expiresMs;
}
