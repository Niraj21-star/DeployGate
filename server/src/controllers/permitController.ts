import mongoose from "mongoose";
import type { Request, Response } from "express";
import type { AppConfig } from "../config.js";
import { AppError } from "../errors.js";
import { DeploymentRequest } from "../models/DeploymentRequest.js";
import { ExecutionPermit } from "../models/ExecutionPermit.js";
import type { VerifyPermitInput } from "../schemas/permit.js";
import { appendAuditEvent } from "../services/auditStore.js";
import { runDeploymentSimulation } from "../services/executionService.js";
import {
  PERMIT_ERROR_CODES,
  computeRequestDigest,
  hashPermitToken,
  isPermitExpired,
  safeEqualHex,
  verifyPermitSignature,
} from "../services/permitService.js";
import { isPermitEligible } from "../services/policyEngine.js";
import { serializeDeployment } from "./deploymentController.js";

const SYSTEM_ACTOR_ID = "000000000000000000000000";

function toObjectIdOrNull(id: string | undefined | null): string | null {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }
  return id;
}

export function createPermitController(config: AppConfig) {
  async function rejectPermit(params: {
    statusCode: number;
    code: string;
    message: string;
    deploymentId: string | null;
    actorId: string;
    actorRole: string;
    permitId?: string | null;
  }): Promise<never> {
    await appendAuditEvent({
      deploymentId: toObjectIdOrNull(params.deploymentId),
      actorId: toObjectIdOrNull(params.actorId) ?? SYSTEM_ACTOR_ID,
      actorRole: params.actorRole,
      eventType: "permit.rejected",
      payload: {
        stage: "verify",
        code: params.code,
        reason: params.message,
        ...(params.permitId ? { permitId: params.permitId } : {}),
      },
    });
    throw new AppError(params.statusCode, params.code, params.message);
  }

  return {
    async verify(req: Request, res: Response): Promise<void> {
      const { token } = req.body as VerifyPermitInput;
      const nowMs = Date.now();
      let actorId = req.user?.id ?? SYSTEM_ACTOR_ID;
      let actorRole = req.user?.role ?? "ci";

      // 1. Signature valid
      const sigResult = verifyPermitSignature(token, config.permitSecret);
      if (!sigResult.valid) {
        return rejectPermit({
          statusCode: 401,
          code: PERMIT_ERROR_CODES.INVALID_SIGNATURE,
          message: sigResult.reason,
          deploymentId: null,
          actorId,
          actorRole,
        });
      }

      const { payload } = sigResult;
      if (!req.user) {
        actorId = toObjectIdOrNull(payload.issuedTo) ?? SYSTEM_ACTOR_ID;
        actorRole = "ci_permit";
      }

      // 2. Not expired (token payload)
      if (isPermitExpired(payload.expiresAt, nowMs)) {
        return rejectPermit({
          statusCode: 401,
          code: PERMIT_ERROR_CODES.EXPIRED,
          message: "Execution permit has expired.",
          deploymentId: payload.deploymentId,
          actorId,
          actorRole,
          permitId: payload.permitId,
        });
      }

      // 3. Permit exists (and token hash/bindings match)
      const permitObjectId = toObjectIdOrNull(payload.permitId);
      if (!permitObjectId) {
        return rejectPermit({
          statusCode: 404,
          code: PERMIT_ERROR_CODES.NOT_FOUND,
          message: "Execution permit was not found.",
          deploymentId: payload.deploymentId,
          actorId,
          actorRole,
          permitId: payload.permitId,
        });
      }

      const permit = await ExecutionPermit.findById(permitObjectId).lean();
      if (
        !permit ||
        !safeEqualHex(permit.tokenHash, hashPermitToken(token)) ||
        permit.deploymentId.toString() !== payload.deploymentId ||
        !safeEqualHex(permit.requestDigest, payload.requestDigest)
      ) {
        return rejectPermit({
          statusCode: 404,
          code: PERMIT_ERROR_CODES.NOT_FOUND,
          message: "Execution permit was not found or token does not match.",
          deploymentId: payload.deploymentId,
          actorId,
          actorRole,
          permitId: payload.permitId,
        });
      }

      if (permit.expiresAt.getTime() <= nowMs) {
        return rejectPermit({
          statusCode: 401,
          code: PERMIT_ERROR_CODES.EXPIRED,
          message: "Execution permit has expired.",
          deploymentId: permit.deploymentId.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      // 4. Not consumed
      if (permit.consumedAt !== null) {
        return rejectPermit({
          statusCode: 409,
          code: PERMIT_ERROR_CODES.ALREADY_CONSUMED,
          message: "Execution permit has already been consumed.",
          deploymentId: permit.deploymentId.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      // 5. Digest matches current request
      const deployment = await DeploymentRequest.findById(
        permit.deploymentId
      ).lean();
      if (!deployment) {
        return rejectPermit({
          statusCode: 404,
          code: PERMIT_ERROR_CODES.DEPLOYMENT_NOT_FOUND,
          message: "Associated deployment request was not found.",
          deploymentId: permit.deploymentId.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      const currentDigest = computeRequestDigest({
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

      if (!safeEqualHex(currentDigest, permit.requestDigest)) {
        return rejectPermit({
          statusCode: 409,
          code: PERMIT_ERROR_CODES.DIGEST_MISMATCH,
          message:
            "Deployment request changed after permit issuance; digest mismatch.",
          deploymentId: deployment._id.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      // 6. Request status is ready (and policy state remains clear)
      if (
        !isPermitEligible({
          verdict: deployment.verdict,
          status: deployment.status,
          requirements: deployment.requirements,
          reviewedBy: deployment.reviewedBy
            ? deployment.reviewedBy.toString()
            : null,
        })
      ) {
        return rejectPermit({
          statusCode: 409,
          code: PERMIT_ERROR_CODES.DEPLOYMENT_NOT_READY,
          message: `Deployment status is "${deployment.status}"; execution requires status "ready".`,
          deploymentId: deployment._id.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      // Atomic single-use consumption prevents concurrent replay execution.
      const consumedAt = new Date(nowMs);
      const consumedPermit = await ExecutionPermit.findOneAndUpdate(
        { _id: permit._id, consumedAt: null },
        { $set: { consumedAt } },
        { new: true }
      ).lean();

      if (!consumedPermit) {
        return rejectPermit({
          statusCode: 409,
          code: PERMIT_ERROR_CODES.ALREADY_CONSUMED,
          message: "Execution permit has already been consumed.",
          deploymentId: deployment._id.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      const claimedDeployment = await DeploymentRequest.findOneAndUpdate(
        { _id: deployment._id, status: "ready" },
        { $set: { status: "executed", executedAt: consumedAt } },
        { new: true }
      ).lean();

      if (!claimedDeployment) {
        return rejectPermit({
          statusCode: 409,
          code: PERMIT_ERROR_CODES.DEPLOYMENT_NOT_READY,
          message: "Deployment is no longer in ready state.",
          deploymentId: deployment._id.toString(),
          actorId,
          actorRole,
          permitId: permit._id.toString(),
        });
      }

      const steps = await runDeploymentSimulation(
        {
          service: claimedDeployment.service,
          version: claimedDeployment.version,
          environment: claimedDeployment.environment,
          imageTag: claimedDeployment.imageTag,
          hasDbMigration: claimedDeployment.hasDbMigration,
        },
        config.simulatorStepDelayMs
      );

      const finalExecutedAt =
        steps.length > 0 ? steps[steps.length - 1].timestamp : consumedAt;

      const executedDeployment = await DeploymentRequest.findByIdAndUpdate(
        claimedDeployment._id,
        {
          $set: {
            executionSteps: steps,
            executedAt: finalExecutedAt,
          },
        },
        { new: true }
      ).lean();

      await appendAuditEvent({
        deploymentId: claimedDeployment._id,
        actorId,
        actorRole,
        eventType: "deployment.executed",
        payload: {
          permitId: permit._id.toString(),
          service: claimedDeployment.service,
          version: claimedDeployment.version,
          environment: claimedDeployment.environment,
          stepCount: steps.length,
          steps: steps.map((s) => s.name),
          simulator: true,
        },
      });

      res.status(200).json({
        executed: true,
        simulator: true,
        permitId: permit._id.toString(),
        executedAt: finalExecutedAt,
        steps,
        deployment: serializeDeployment(
          executedDeployment ?? claimedDeployment
        ),
      });
    },
  };
}
