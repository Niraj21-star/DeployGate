import mongoose from "mongoose";
import { AuditEvent, type AuditEventType } from "../models/AuditEvent.js";
import {
  GENESIS_HASH,
  computeAuditHash,
  verifyAuditChain,
  type AuditVerifyResult,
} from "./auditService.js";

export interface AppendAuditInput {
  deploymentId: string | mongoose.Types.ObjectId | null;
  actorId: string | mongoose.Types.ObjectId;
  actorRole: string;
  eventType: AuditEventType;
  payload: Record<string, unknown>;
}

const MAX_SEQUENCE_RETRIES = 25;

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: number }).code === 11000
  );
}

/**
 * Appends an event to the single global SHA-256 hash chain.
 * Assigns sequence atomically via unique index on `audit_events.sequence`
 * with retry on concurrent write collision (no extra counter collection needed).
 */
export async function appendAuditEvent(input: AppendAuditInput) {
  const deploymentObjectId = input.deploymentId
    ? new mongoose.Types.ObjectId(input.deploymentId.toString())
    : null;
  const actorObjectId = new mongoose.Types.ObjectId(input.actorId.toString());

  for (let attempt = 1; attempt <= MAX_SEQUENCE_RETRIES; attempt += 1) {
    const latest = await AuditEvent.findOne({}, { sequence: 1, hash: 1 })
      .sort({ sequence: -1 })
      .lean();

    const sequence = latest ? latest.sequence + 1 : 1;
    const previousHash = latest ? latest.hash : GENESIS_HASH;
    const createdAt = new Date();
    const hash = computeAuditHash({
      previousHash,
      sequence,
      eventType: input.eventType,
      deploymentId: deploymentObjectId ? deploymentObjectId.toString() : null,
      actorId: actorObjectId.toString(),
      payload: input.payload,
      createdAt,
    });

    try {
      const created = await AuditEvent.create({
        sequence,
        deploymentId: deploymentObjectId,
        actorId: actorObjectId,
        actorRole: input.actorRole,
        eventType: input.eventType,
        payload: input.payload,
        previousHash,
        hash,
        createdAt,
      });
      return created;
    } catch (err) {
      if (isDuplicateKeyError(err) && attempt < MAX_SEQUENCE_RETRIES) {
        const jitterMs = Math.floor(Math.random() * 15) + 5;
        await new Promise((resolve) => setTimeout(resolve, jitterMs));
        continue;
      }
      throw err;
    }
  }

  throw new Error("Failed to assign atomic audit sequence after max retries");
}

/**
 * Reads the entire global audit chain and recomputes every hash from genesis.
 */
export async function verifyStoredAuditChain(): Promise<AuditVerifyResult> {
  const docs = await AuditEvent.find({}).sort({ sequence: 1 }).lean();
  const entries = docs.map((doc) => ({
    sequence: doc.sequence,
    deploymentId: doc.deploymentId ? doc.deploymentId.toString() : null,
    actorId: doc.actorId.toString(),
    eventType: doc.eventType,
    payload: doc.payload,
    previousHash: doc.previousHash,
    hash: doc.hash,
    createdAt: doc.createdAt,
  }));
  return verifyAuditChain(entries);
}
