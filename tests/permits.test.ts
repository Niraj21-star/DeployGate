import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditEvent } from "../server/src/models/AuditEvent.js";
import { DeploymentRequest } from "../server/src/models/DeploymentRequest.js";
import { ExecutionPermit } from "../server/src/models/ExecutionPermit.js";
import {
  computeRequestDigest,
  hashPermitToken,
  signPermitToken,
} from "../server/src/services/permitService.js";
import {
  loginAgent,
  resetAndSeedTestDb,
  setupTestEnv,
  teardownTestEnv,
  type TestContext,
} from "./helpers/testDb.js";

const SAFE_MANIFEST = {
  service: "edge-proxy",
  version: "1.8.2",
  environment: "staging" as const,
  changeType: "minor" as const,
  imageTag: "ghcr.io/frigga/edge-proxy:1.8.2",
  locChanged: 85,
  hasDbMigration: true,
  hasRollbackPlan: true,
  stagingSoakMinutes: 30,
  testsPassed: true,
};

describe("permits and gated execution simulator", () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupTestEnv();
  });

  beforeEach(async () => {
    await resetAndSeedTestDb(ctx);
  });

  afterAll(async () => {
    await teardownTestEnv(ctx);
  });

  async function createReadyDeploymentAndPermit() {
    const dev = await loginAgent(
      ctx.app,
      ctx.devCreds.email,
      ctx.devCreds.password
    );
    const created = await dev.post("/api/deployments").send(SAFE_MANIFEST);
    expect(created.status).toBe(201);
    expect(created.body.deployment.status).toBe("ready");

    const issued = await dev.post(
      `/api/deployments/${created.body.deployment.id}/permit`
    );
    expect(issued.status).toBe(201);
    return {
      dev,
      deployment: created.body.deployment,
      permit: issued.body.permit,
      token: issued.body.token as string,
      curlCommand: issued.body.curlCommand as string,
    };
  }

  it("13. issues a hashed permit (never stores raw token) and executes simulator once without cookie", async () => {
    const { deployment, permit, token, curlCommand } =
      await createReadyDeploymentAndPermit();

    expect(curlCommand).toContain("/api/permits/verify");
    expect(curlCommand).toContain(token);

    // Raw token must never be stored in execution_permits
    const storedPermit = await ExecutionPermit.findById(permit.id).lean();
    expect(storedPermit).toBeTruthy();
    expect(storedPermit!.tokenHash).toBe(hashPermitToken(token));
    expect(storedPermit!.tokenHash).not.toBe(token);
    expect(JSON.stringify(storedPermit)).not.toContain(token);

    // Execute via CI verify endpoint with no auth cookie
    const execRes = await request(ctx.app)
      .post("/api/permits/verify")
      .send({ token });
    expect(execRes.status).toBe(200);
    expect(execRes.body.executed).toBe(true);
    expect(execRes.body.simulator).toBe(true);
    expect(execRes.body.deployment.status).toBe("executed");
    expect(execRes.body.steps.map((s: { name: string }) => s.name)).toEqual([
      "pull_image",
      "run_migrations",
      "start_service",
      "health_check",
    ]);

    const after = await DeploymentRequest.findById(deployment.id).lean();
    expect(after!.status).toBe("executed");
    expect(after!.executionSteps.length).toBe(4);
  });

  it("14. rejects permit replay and prevents concurrent double execution atomically", async () => {
    const { token } = await createReadyDeploymentAndPermit();

    // Concurrent double submission: strictly one succeeds, one fails with ALREADY_CONSUMED
    const [r1, r2] = await Promise.all([
      request(ctx.app).post("/api/permits/verify").send({ token }),
      request(ctx.app).post("/api/permits/verify").send({ token }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const failure = r1.status === 409 ? r1 : r2;
    expect(failure.body.error.code).toBe("PERMIT_ALREADY_CONSUMED");

    // Subsequent replay is also rejected and audited
    const replay = await request(ctx.app)
      .post("/api/permits/verify")
      .send({ token });
    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe("PERMIT_ALREADY_CONSUMED");

    const rejectedAudits = await AuditEvent.find({
      eventType: "permit.rejected",
    }).lean();
    expect(rejectedAudits.length).toBe(2);
  });

  it("15. rejects an expired permit with PERMIT_EXPIRED and writes permit.rejected audit", async () => {
    const dev = await loginAgent(
      ctx.app,
      ctx.devCreds.email,
      ctx.devCreds.password
    );
    const created = await dev.post("/api/deployments").send(SAFE_MANIFEST);
    const dep = created.body.deployment;

    const requestDigest = computeRequestDigest({
      service: dep.service,
      version: dep.version,
      environment: dep.environment,
      changeType: dep.changeType,
      imageTag: dep.imageTag,
      locChanged: dep.locChanged,
      hasDbMigration: dep.hasDbMigration,
      hasRollbackPlan: dep.hasRollbackPlan,
      stagingSoakMinutes: dep.stagingSoakMinutes,
      testsPassed: dep.testsPassed,
      verdict: dep.verdict,
      riskScore: dep.riskScore,
      triggeredRules: dep.triggeredRules,
      requirements: dep.requirements,
      reviewedBy: dep.reviewedBy,
      reviewNote: dep.reviewNote,
    });

    const permitId = new mongoose.Types.ObjectId();
    const expiredAt = new Date(Date.now() - 60 * 1000);
    const expiredToken = signPermitToken(
      {
        permitId: permitId.toString(),
        deploymentId: dep.id,
        requestDigest,
        issuedTo: dep.requestedBy,
        expiresAt: expiredAt.toISOString(),
      },
      ctx.config.permitSecret
    );

    await ExecutionPermit.create({
      _id: permitId,
      deploymentId: new mongoose.Types.ObjectId(dep.id),
      issuedTo: new mongoose.Types.ObjectId(dep.requestedBy),
      requestDigest,
      tokenHash: hashPermitToken(expiredToken),
      expiresAt: expiredAt,
      consumedAt: null,
      createdAt: new Date(Date.now() - 16 * 60 * 1000),
    });

    const res = await request(ctx.app)
      .post("/api/permits/verify")
      .send({ token: expiredToken });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("PERMIT_EXPIRED");

    const audit = await AuditEvent.findOne({ eventType: "permit.rejected" }).lean();
    expect(audit).toBeTruthy();
    expect((audit!.payload as Record<string, unknown>).code).toBe("PERMIT_EXPIRED");
  });

  it("16. rejects a permit when the deployment request changes after issuance (digest mismatch)", async () => {
    const { deployment, token } = await createReadyDeploymentAndPermit();

    // Mutate manifest directly in isolated test DB while keeping status "ready"
    await DeploymentRequest.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(deployment.id) },
      { $set: { imageTag: "ghcr.io/frigga/edge-proxy:tampered" } }
    );

    const res = await request(ctx.app)
      .post("/api/permits/verify")
      .send({ token });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PERMIT_DIGEST_MISMATCH");

    const audit = await AuditEvent.findOne({ eventType: "permit.rejected" }).lean();
    expect(audit).toBeTruthy();
    expect((audit!.payload as Record<string, unknown>).code).toBe(
      "PERMIT_DIGEST_MISMATCH"
    );
  });

  it("17. rejects tampered/forged permit signatures and refuses permit issuance for blocked/pending deployments", async () => {
    const { dev, token } = await createReadyDeploymentAndPermit();
    const tampered = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;

    const verifyRes = await request(ctx.app)
      .post("/api/permits/verify")
      .send({ token: tampered });
    expect(verifyRes.status).toBe(401);
    expect(verifyRes.body.error.code).toBe("PERMIT_INVALID_SIGNATURE");

    // Blocked deployment cannot get a permit
    const blocked = await dev.post("/api/deployments").send({
      ...SAFE_MANIFEST,
      environment: "production",
      imageTag: "ghcr.io/frigga/edge-proxy:latest",
      stagingSoakMinutes: 60,
    });
    expect(blocked.body.deployment.verdict).toBe("BLOCK");
    const permitRes = await dev.post(
      `/api/deployments/${blocked.body.deployment.id}/permit`
    );
    expect(permitRes.status).toBe(409);

    const rejections = await AuditEvent.find({
      eventType: "permit.rejected",
    }).lean();
    expect(rejections.length).toBe(2);
  });
});
