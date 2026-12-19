import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AuditEvent } from "../server/src/models/AuditEvent.js";
import {
  loginAgent,
  resetAndSeedTestDb,
  setupTestEnv,
  teardownTestEnv,
  type TestContext,
} from "./helpers/testDb.js";

describe("audit ledger integrity and real metrics", () => {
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

  async function runFullLifecycle() {
    const dev = await loginAgent(
      ctx.app,
      ctx.devCreds.email,
      ctx.devCreds.password
    );
    const reviewer = await loginAgent(
      ctx.app,
      ctx.reviewerCreds.email,
      ctx.reviewerCreds.password
    );

    // 1. Escalated + conditional deployment -> review -> evidence -> permit -> execute
    const created = await dev.post("/api/deployments").send({
      service: "gateway",
      version: "2.0.0",
      environment: "production",
      changeType: "major",
      imageTag: "ghcr.io/frigga/gateway:2.0.0",
      locChanged: 600,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 10,
      testsPassed: false,
    });
    const depId = created.body.deployment.id;

    await reviewer
      .post(`/api/deployments/${depId}/review`)
      .send({ decision: "approve", note: "Approved after architecture review." });
    await dev
      .post(`/api/deployments/${depId}/evidence`)
      .send({ testsPassed: true, stagingSoakMinutes: 45 });
    const issued = await dev.post(`/api/deployments/${depId}/permit`);
    await request(ctx.app)
      .post("/api/permits/verify")
      .send({ token: issued.body.token });

    // 2. Blocked deployment
    await dev.post("/api/deployments").send({
      service: "worker",
      version: "1.1.0",
      environment: "production",
      changeType: "minor",
      imageTag: "latest",
      locChanged: 50,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 45,
      testsPassed: true,
    });

    return { dev };
  }

  it("18. verifies the global audit chain across a full lifecycle and reports accurate DB metrics", async () => {
    const { dev } = await runFullLifecycle();

    const verifyRes = await dev.get("/api/audit/verify");
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body).toEqual({
      valid: true,
      totalEntries: 9,
      brokenAtSequence: null,
    });

    const auditList = await dev.get("/api/audit?page=1&limit=5");
    expect(auditList.status).toBe(200);
    expect(auditList.body.events.length).toBe(5);
    // Newest first
    expect(auditList.body.events[0].sequence).toBe(9);
    expect(auditList.body.pagination).toEqual({
      page: 1,
      limit: 5,
      total: 9,
      totalPages: 2,
    });

    const metricsRes = await dev.get("/api/metrics");
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body).toEqual({
      total: 2,
      byVerdict: {
        APPROVE: 0,
        CONDITIONAL: 0,
        ESCALATE: 1,
        BLOCK: 1,
      },
      byStatus: {
        pending: 0,
        ready: 0,
        blocked: 1,
        executed: 1,
      },
    });
  });

  it("19. detects tampering at the exact altered sequence number in the isolated test database", async () => {
    const { dev } = await runFullLifecycle();

    // Verify clean chain first
    const clean = await dev.get("/api/audit/verify");
    expect(clean.body.valid).toBe(true);

    // Tamper directly in the isolated test database (bypassing Mongoose append-only hooks)
    await AuditEvent.collection.updateOne(
      { sequence: 4 },
      { $set: { "payload.verdict": "APPROVE" } }
    );

    const tampered = await dev.get("/api/audit/verify");
    expect(tampered.status).toBe(200);
    expect(tampered.body).toEqual({
      valid: false,
      totalEntries: 9,
      brokenAtSequence: 4,
    });
  });
});
