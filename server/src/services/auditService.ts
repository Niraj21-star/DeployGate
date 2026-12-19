import crypto from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

export interface AuditHashInput {
  previousHash: string;
  sequence: number;
  eventType: string;
  deploymentId: string | null;
  actorId: string;
  payload: unknown;
  createdAt: Date | string;
}

export interface AuditChainEntry extends AuditHashInput {
  hash: string;
}

export interface AuditVerifyResult {
  valid: boolean;
  totalEntries: number;
  brokenAtSequence: number | null;
}

function normalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeValue(item));
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      if (obj[key] !== undefined) {
        sorted[key] = normalizeValue(obj[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Deterministic JSON serialization with sorted object keys.
 */
export function canonicalizeJson(value: unknown): string {
  return JSON.stringify(normalizeValue(value));
}

/**
 * Computes SHA-256 hash over:
 * previousHash + sequence + eventType + deploymentId + actorId + canonical JSON(payload) + createdAt ISO
 * separated by newlines to avoid boundary ambiguity.
 */
export function computeAuditHash(input: AuditHashInput): string {
  const createdAtIso =
    input.createdAt instanceof Date
      ? input.createdAt.toISOString()
      : new Date(input.createdAt).toISOString();

  const material = [
    input.previousHash,
    String(input.sequence),
    input.eventType,
    input.deploymentId ?? "",
    input.actorId,
    canonicalizeJson(input.payload),
    createdAtIso,
  ].join("\n");

  return crypto.createHash("sha256").update(material, "utf8").digest("hex");
}

/**
 * Verifies the entire global audit hash chain starting from genesis (64 zeros).
 * Checks contiguous sequence numbers (1..N), previousHash linkage, and recomputed hash.
 */
export function verifyAuditChain(
  entries: readonly AuditChainEntry[]
): AuditVerifyResult {
  if (entries.length === 0) {
    return { valid: true, totalEntries: 0, brokenAtSequence: null };
  }

  const ordered = [...entries].sort((a, b) => a.sequence - b.sequence);
  let expectedPreviousHash = GENESIS_HASH;

  for (let i = 0; i < ordered.length; i += 1) {
    const entry = ordered[i];
    const expectedSequence = i + 1;

    if (entry.sequence !== expectedSequence) {
      return {
        valid: false,
        totalEntries: ordered.length,
        brokenAtSequence: entry.sequence,
      };
    }

    if (entry.previousHash !== expectedPreviousHash) {
      return {
        valid: false,
        totalEntries: ordered.length,
        brokenAtSequence: entry.sequence,
      };
    }

    const recomputedHash = computeAuditHash({
      previousHash: entry.previousHash,
      sequence: entry.sequence,
      eventType: entry.eventType,
      deploymentId: entry.deploymentId,
      actorId: entry.actorId,
      payload: entry.payload,
      createdAt: entry.createdAt,
    });

    if (entry.hash !== recomputedHash) {
      return {
        valid: false,
        totalEntries: ordered.length,
        brokenAtSequence: entry.sequence,
      };
    }

    expectedPreviousHash = entry.hash;
  }

  return {
    valid: true,
    totalEntries: ordered.length,
    brokenAtSequence: null,
  };
}
