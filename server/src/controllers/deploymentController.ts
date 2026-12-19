import mongoose from "mongoose";
import type { Request, Response } from "express";
import type { AppConfig } from "../config.js";
import { AppError } from "../errors.js";
import { AuditEvent } from "../models/AuditEvent.js";
import {
  DeploymentRequest,
  type DeploymentRequestDoc,
} from "../models/DeploymentRequest.js";
import { ExecutionPermit } from "../models/ExecutionPermit.js";
import type {
  CreateDeploymentInput,
  ReviewDeploymentInput,
  SubmitEvidenceInput,
} from "../schemas/deployment.js";
import { appendAuditEvent } from "../services/auditStore.js";
import {
  PERMIT_TTL_MS,
  computeRequestDigest,
  hashPermitToken,
  signPermitToken,
} from "../services/permitService.js";
import {
  evaluatePolicy,
  isPermitEligible,
  resolveDeploymentStatus,
} from "../services/policyEngine.js";

export function serializeDeployment(doc: DeploymentRequestDoc) {
  return {
    id: doc._id.toString(),
    service: doc.service,
    version: doc.version,
    environment: doc.environment,
    changeType: doc.changeType,
    imageTag: doc.imageTag,
    locChanged: doc.locChanged,
    hasDbMigration: doc.hasDbMigration,
    hasRollbackPlan: doc.hasRollbackPlan,
    stagingSoakMinutes: doc.stagingSoakMinutes,
    testsPassed: doc.testsPassed,
    requestedBy: doc.requestedBy.toString(),
    verdict: doc.verdict,
    riskScore: doc.riskScore,
    reasons: doc.reasons,
    triggeredRules: doc.triggeredRules,
    requirements: doc.requirements,
    status: doc.status,
    reviewedBy: doc.reviewedBy ? doc.reviewedBy.toString() : null,
    reviewNote: doc.reviewNote ?? null,
    executionSteps: (doc.executionSteps ?? []).map((step) => ({
      name: step.name,
      status: step.status,
      timestamp: step.timestamp,
      detail: step.detail,
    })),
    executedAt: doc.executedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function serializeAuditEvent(doc: {
  _id: { toString(): string };
  sequence: number;
  deploymentId?: { toString(): string } | null;
  actorId: { toString(): string };
  actorRole: string;
  eventType: string;
  payload: unknown;
  previousHash: string;
  hash: string;
  createdAt: Date;
}) {
  return {
    id: doc._id.toString(),
    sequence: doc.sequence,
    deploymentId: doc.deploymentId ? doc.deploymentId.toString() : null,
    actorId: doc.actorId.toString(),
    actorRole: doc.actorRole,
    eventType: doc.eventType,
    payload: doc.payload,
    previousHash: doc.previousHash,
    hash: doc.hash,
    createdAt: doc.createdAt,
  };
}

function buildIneligiblePermitReason(doc: DeploymentRequestDoc): string {
  if (doc.status === "executed") {
    return "Deployment has already been executed.";
  }
  if (doc.status === "blocked" || doc.verdict === "BLOCK") {
    return "Blocked deployments cannot receive an execution permit. Submit a new compliant deployment.";
  }
  if (doc.requirements.length > 0) {
    return `Deployment still has unresolved requirements: ${doc.requirements.join(", ")}.`;
  }
  if (doc.verdict === "ESCALATE" && !doc.reviewedBy) {
    return "Escalated deployment requires reviewer approval before issuing a permit.";
  }
  return "Deployment is not in a permit-eligible ready state.";
}

export function createDeploymentController(config: AppConfig) {
  return {
    async create(req: Request, res: Response): Promise<void> {
      const user = req.user!;
      const manifest = req.body as CreateDeploymentInput;

      const decision = evaluatePolicy(manifest);
      const status = resolveDeploymentStatus(decision, null);

      const deployment = await DeploymentRequest.create({
        service: manifest.service,
        version: manifest.version,
        environment: manifest.environment,
        changeType: manifest.changeType,
        imageTag: manifest.imageTag,
        locChanged: manifest.locChanged,
        hasDbMigration: manifest.hasDbMigration,
        hasRollbackPlan: manifest.hasRollbackPlan,
        stagingSoakMinutes: manifest.stagingSoakMinutes,
        testsPassed: manifest.testsPassed,
        requestedBy: new mongoose.Types.ObjectId(user.id),
        verdict: decision.verdict,
        riskScore: decision.riskScore,
        reasons: decision.reasons,
        triggeredRules: decision.triggeredRules,
        requirements: decision.requirements,
        status,
        reviewedBy: null,
        reviewNote: null,
        executionSteps: [],
        executedAt: null,
      });

      await appendAuditEvent({
        deploymentId: deployment._id,
        actorId: user.id,
        actorRole: user.role,
        eventType: "deployment.submitted",
        payload: {
          service: manifest.service,
          version: manifest.version,
          environment: manifest.environment,
          changeType: manifest.changeType,
          imageTag: manifest.imageTag,
          locChanged: manifest.locChanged,
          hasDbMigration: manifest.hasDbMigration,
          hasRollbackPlan: manifest.hasRollbackPlan,
        },
      });

      await appendAuditEvent({
        deploymentId: deployment._id,
        actorId: user.id,
        actorRole: user.role,
        eventType: "policy.evaluated",
        payload: {
          verdict: decision.verdict,
          riskScore: decision.riskScore,
          triggeredRules: decision.triggeredRules,
          requirements: decision.requirements,
          status,
          policyVersion: decision.policyVersion,
        },
      });

      res.status(201).json({
        deployment: serializeDeployment(deployment),
        decision,
      });
    },

    async list(req: Request, res: Response): Promise<void> {
      const status =
        typeof req.query.status === "string" ? req.query.status : undefined;
      const filter = status ? { status } : {};

      const docs = await DeploymentRequest.find(filter)
        .sort({ createdAt: -1 })
        .lean();

      res.status(200).json({
        deployments: docs.map((doc) => serializeDeployment(doc)),
      });
    },

    async getById(req: Request, res: Response): Promise<void> {
      const deployment = await DeploymentRequest.findById(req.params.id).lean();
      if (!deployment) {
        throw new AppError(404, "DEPLOYMENT_NOT_FOUND", "Deployment not found");
      }

      const auditEvents = await AuditEvent.find({
        deploymentId: deployment._id,
      })
        .sort({ sequence: 1 })
        .lean();

      res.status(200).json({
        deployment: serializeDeployment(deployment),
        auditEvents: auditEvents.map(serializeAuditEvent),
      });
    },

    async submitEvidence(req: Request, res: Response): Promise<void> {
      const user = req.user!;
      const evidence = req.body as SubmitEvidenceInput;

      const existing = await DeploymentRequest.findById(req.params.id);
      if (!existing) {
        throw new AppError(404, "DEPLOYMENT_NOT_FOUND", "Deployment not found");
      }

      if (existing.status === "blocked") {
        throw new AppError(
          409,
          "DEPLOYMENT_BLOCKED",
          "Blocked deployments are terminal. Submit a new deployment instead."
        );
      }
      if (existing.status === "executed") {
        throw new AppError(
          409,
          "DEPLOYMENT_EXECUTED",
          "Executed deployments cannot be modified."
        );
      }
      if (existing.status === "ready") {
        throw new AppError(
          409,
          "DEPLOYMENT_ALREADY_READY",
          "Deployment is already ready and no longer accepts evidence updates."
        );
      }

      const updatedManifest = {
        service: existing.service,
        version: existing.version,
        environment: existing.environment,
        changeType: existing.changeType,
        imageTag: existing.imageTag,
        locChanged: existing.locChanged,
        hasDbMigration: existing.hasDbMigration,
        hasRollbackPlan: existing.hasRollbackPlan,
        stagingSoakMinutes:
          evidence.stagingSoakMinutes ?? existing.stagingSoakMinutes,
        testsPassed: evidence.testsPassed ?? existing.testsPassed,
      };

      const decision = evaluatePolicy(updatedManifest);
      const nextStatus = resolveDeploymentStatus(
        decision,
        existing.reviewedBy ? existing.reviewedBy.toString() : null,
        existing.status
      );

      const updated = await DeploymentRequest.findOneAndUpdate(
        { _id: existing._id, status: "pending" },
        {
          $set: {
            stagingSoakMinutes: updatedManifest.stagingSoakMinutes,
            testsPassed: updatedManifest.testsPassed,
            verdict: decision.verdict,
            riskScore: decision.riskScore,
            reasons: decision.reasons,
            triggeredRules: decision.triggeredRules,
            requirements: decision.requirements,
            status: nextStatus,
          },
        },
        { new: true }
      ).lean();

      if (!updated) {
        throw new AppError(
          409,
          "DEPLOYMENT_STATE_CONFLICT",
          "Deployment state changed concurrently; reload and retry."
        );
      }

      const submittedFields: Record<string, unknown> = {};
      if (evidence.testsPassed !== undefined) {
        submittedFields.testsPassed = evidence.testsPassed;
      }
      if (evidence.stagingSoakMinutes !== undefined) {
        submittedFields.stagingSoakMinutes = evidence.stagingSoakMinutes;
      }

      await appendAuditEvent({
        deploymentId: updated._id,
        actorId: user.id,
        actorRole: user.role,
        eventType: "evidence.submitted",
        payload: {
          ...submittedFields,
          note: "User-submitted evidence (not independently verified CI results).",
        },
      });

      await appendAuditEvent({
        deploymentId: updated._id,
        actorId: user.id,
        actorRole: user.role,
        eventType: "policy.evaluated",
        payload: {
          trigger: "evidence_resubmission",
          verdict: decision.verdict,
          riskScore: decision.riskScore,
          triggeredRules: decision.triggeredRules,
          requirements: decision.requirements,
          status: nextStatus,
          policyVersion: decision.policyVersion,
        },
      });

      res.status(200).json({
        deployment: serializeDeployment(updated),
        decision,
      });
    },

    async review(req: Request, res: Response): Promise<void> {
      const user = req.user!;
      const body = req.body as ReviewDeploymentInput;

      const existing = await DeploymentRequest.findById(req.params.id);
      if (!existing) {
        throw new AppError(404, "DEPLOYMENT_NOT_FOUND", "Deployment not found");
      }

      if (existing.status === "blocked") {
        throw new AppError(
          409,
          "DEPLOYMENT_BLOCKED",
          "Blocked deployments are terminal and cannot be reviewed."
        );
      }
      if (existing.status === "executed") {
        throw new AppError(
          409,
          "DEPLOYMENT_EXECUTED",
          "Executed deployments cannot be reviewed."
        );
      }
      if (existing.verdict !== "ESCALATE") {
        throw new AppError(
          409,
          "REVIEW_NOT_APPLICABLE",
          "Only escalated deployments accept reviewer decisions."
        );
      }
      if (existing.reviewedBy !== null) {
        throw new AppError(
          409,
          "ALREADY_REVIEWED",
          "This deployment has already been reviewed."
        );
      }

      const reviewerId = new mongoose.Types.ObjectId(user.id);
      const nextStatus =
        body.decision === "reject"
          ? "blocked"
          : resolveDeploymentStatus(
              {
                verdict: existing.verdict,
                requirements: existing.requirements,
              },
              user.id,
              existing.status
            );

      const updated = await DeploymentRequest.findOneAndUpdate(
        {
          _id: existing._id,
          status: "pending",
          verdict: "ESCALATE",
          reviewedBy: null,
        },
        {
          $set: {
            reviewedBy: reviewerId,
            reviewNote: body.note,
            status: nextStatus,
          },
        },
        { new: true }
      ).lean();

      if (!updated) {
        throw new AppError(
          409,
          "DEPLOYMENT_STATE_CONFLICT",
          "Deployment state changed concurrently; reload and retry."
        );
      }

      await appendAuditEvent({
        deploymentId: updated._id,
        actorId: user.id,
        actorRole: user.role,
        eventType:
          body.decision === "approve" ? "review.approved" : "review.rejected",
        payload: {
          decision: body.decision,
          note: body.note,
          remainingRequirements: updated.requirements,
          status: updated.status,
        },
      });

      res.status(200).json({
        deployment: serializeDeployment(updated),
      });
    },

    async issuePermit(req: Request, res: Response): Promise<void> {
      const user = req.user!;
      const deployment = await DeploymentRequest.findById(req.params.id).lean();
      if (!deployment) {
        throw new AppError(404, "DEPLOYMENT_NOT_FOUND", "Deployment not found");
      }

      const eligible = isPermitEligible({
        verdict: deployment.verdict,
        status: deployment.status,
        requirements: deployment.requirements,
        reviewedBy: deployment.reviewedBy
          ? deployment.reviewedBy.toString()
          : null,
      });

      if (!eligible) {
        const reason = buildIneligiblePermitReason(deployment);
        await appendAuditEvent({
          deploymentId: deployment._id,
          actorId: user.id,
          actorRole: user.role,
          eventType: "permit.rejected",
          payload: {
            stage: "issue",
            code: "DEPLOYMENT_NOT_ELIGIBLE",
            reason,
            verdict: deployment.verdict,
            status: deployment.status,
            requirements: deployment.requirements,
          },
        });
        throw new AppError(409, "DEPLOYMENT_NOT_ELIGIBLE", reason);
      }

      const requestDigest = computeRequestDigest({
        service: deployment.service,
        version: deployment.version,
        environment: deployment.environment,
        changeType: deployment.changeType,
        imageTag: deployment.imageTag,
        locChanged: deployment.locChanged,
        hasDbMigration: deployment.hasDbMigration,
        hasRollbackPlan: deployment.hasRollbackPlan,
        stagingSoakMinutes: deployment.stagingSoakMinutes,
        testsPassed: deployment.testsPassed,
        verdict: deployment.verdict,
        riskScore: deployment.riskScore,
        triggeredRules: deployment.triggeredRules,
        requirements: deployment.requirements,
        reviewedBy: deployment.reviewedBy
          ? deployment.reviewedBy.toString()
          : null,
        reviewNote: deployment.reviewNote ?? null,
      });

      const permitId = new mongoose.Types.ObjectId();
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + PERMIT_TTL_MS);

      const rawToken = signPermitToken(
        {
          permitId: permitId.toString(),
          deploymentId: deployment._id.toString(),
          requestDigest,
          issuedTo: user.id,
          expiresAt: expiresAt.toISOString(),
        },
        config.permitSecret
      );
      const tokenHash = hashPermitToken(rawToken);

      await ExecutionPermit.create({
        _id: permitId,
        deploymentId: deployment._id,
        issuedTo: new mongoose.Types.ObjectId(user.id),
        requestDigest,
        tokenHash,
        expiresAt,
        consumedAt: null,
        createdAt,
      });

      await appendAuditEvent({
        deploymentId: deployment._id,
        actorId: user.id,
        actorRole: user.role,
        eventType: "permit.issued",
        payload: {
          permitId: permitId.toString(),
          requestDigest,
          expiresAt: expiresAt.toISOString(),
          service: deployment.service,
          version: deployment.version,
        },
      });

      const curlCommand = `curl -sS -X POST ${config.publicBaseUrl}/api/permits/verify -H "Content-Type: application/json" -d '${JSON.stringify({ token: rawToken })}'`;

      res.status(201).json({
        permit: {
          id: permitId.toString(),
          deploymentId: deployment._id.toString(),
          issuedTo: user.id,
          requestDigest,
          expiresAt,
          createdAt,
        },
        token: rawToken,
        curlCommand,
      });
    },
  };
}
