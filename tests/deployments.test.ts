import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  loginAgent,
  resetAndSeedTestDb,
  setupTestEnv,
  teardownTestEnv,
  type TestContext,
} from "./helpers/testDb.js";

describe("deployments API lifecycle, auth, roles, and policy enforcement", () => {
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

  it("8. rejects unauthenticated requests with 401 and invalid or client-forged bodies with 400", async () => {
    const unauthRes = await request(ctx.app).get("/api/deployments");
    expect(unauthRes.status).toBe(401);

    const dev = await loginAgent(
      ctx.app,
      ctx.devCreds.email,
      ctx.devCreds.password
    );

    const invalidRes = await dev.post("/api/deployments").send({
      service: "",
      locChanged: -5,
      environment: "qa",
    });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(invalidRes.body.error.fields)).toBe(true);
    expect(invalidRes.body.error.fields.length).toBeGreaterThan(0);

    // Clients must never set verdict, riskScore, or status
    const forgedRes = await dev.post("/api/deployments").send({
      service: "payments-api",
      version: "1.0.0",
      environment: "staging",
      changeType: "minor",
      imageTag: "ghcr.io/frigga/payments-api:1.0.0",
      locChanged: 20,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 45,
      testsPassed: true,
      verdict: "APPROVE",
      riskScore: 0,
      status: "ready",
    });
    expect(forgedRes.status).toBe(400);
    expect(forgedRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("9. enforces role separation: developer cannot review (403), reviewer cannot submit evidence (403), register forces developer", async () => {
    // Public register rejects attempting to supply role
    const badReg = await request(ctx.app).post("/api/auth/register").send({
      name: "Sneaky User",
      email: "sneaky@test.local",
      password: "ValidPassword123!",
      role: "reviewer",
    });
    expect(badReg.status).toBe(400);

    // Valid public register creates developer role only
    const okReg = await request(ctx.app).post("/api/auth/register").send({
      name: "New Dev",
      email: "newdev@test.local",
      password: "ValidPassword123!",
    });
    expect(okReg.status).toBe(201);
    expect(okReg.body.user.role).toBe("developer");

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

    const created = await dev.post("/api/deployments").send({
      service: "auth-service",
      version: "2.0.0",
      environment: "production",
      changeType: "major",
      imageTag: "ghcr.io/frigga/auth-service:2.0.0",
      locChanged: 300,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 15,
      testsPassed: false,
    });
    expect(created.status).toBe(201);
    const id = created.body.deployment.id;

    const devReview = await dev
      .post(`/api/deployments/${id}/review`)
      .send({ decision: "approve", note: "Trying to self-approve" });
    expect(devReview.status).toBe(403);

    const reviewerEvidence = await reviewer
      .post(`/api/deployments/${id}/evidence`)
      .send({ testsPassed: true });
    expect(reviewerEvidence.status).toBe(403);
  });

  it("10. resolves a CONDITIONAL deployment to ready when developer submits valid evidence", async () => {
    const dev = await loginAgent(
      ctx.app,
      ctx.devCreds.email,
      ctx.devCreds.password
    );

    const created = await dev.post("/api/deployments").send({
      service: "orders-api",
      version: "1.4.0",
      environment: "production",
      changeType: "minor",
      imageTag: "ghcr.io/frigga/orders-api:1.4.0",
      locChanged: 140,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 10,
      testsPassed: false,
    });
    expect(created.status).toBe(201);
    expect(created.body.deployment.verdict).toBe("CONDITIONAL");
    expect(created.body.deployment.status).toBe("pending");
    expect(created.body.deployment.requirements).toEqual([
      "test_evidence",
      "staging_soak",
    ]);

    const id = created.body.deployment.id;

    // Partial evidence shrinks requirements but remains pending
    const partial = await dev
      .post(`/api/deployments/${id}/evidence`)
      .send({ testsPassed: true });
    expect(partial.status).toBe(200);
    expect(partial.body.deployment.verdict).toBe("CONDITIONAL");
    expect(partial.body.deployment.status).toBe("pending");
    expect(partial.body.deployment.requirements).toEqual(["staging_soak"]);

    // Full evidence re-evaluates to APPROVE and ready
    const resolved = await dev
      .post(`/api/deployments/${id}/evidence`)
      .send({ stagingSoakMinutes: 45 });
    expect(resolved.status).toBe(200);
    expect(resolved.body.deployment.verdict).toBe("APPROVE");
    expect(resolved.body.deployment.status).toBe("ready");
    expect(resolved.body.deployment.requirements).toEqual([]);
  });

  it("11. reviewer approval clears ESCALATE only and never bypasses outstanding conditional requirements", async () => {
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

    const created = await dev.post("/api/deployments").send({
      service: "checkout-api",
      version: "3.0.0",
      environment: "production",
      changeType: "major",
      imageTag: "ghcr.io/frigga/checkout-api:3.0.0",
      locChanged: 620,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 12,
      testsPassed: false,
    });
    expect(created.status).toBe(201);
    expect(created.body.deployment.verdict).toBe("ESCALATE");
    expect(created.body.deployment.requirements).toEqual([
      "test_evidence",
      "staging_soak",
    ]);
    const id = created.body.deployment.id;

    // Review requires mandatory non-empty note
    const emptyNote = await reviewer
      .post(`/api/deployments/${id}/review`)
      .send({ decision: "approve", note: "   " });
    expect(emptyNote.status).toBe(400);

    // Reviewer approves escalation BEFORE evidence is provided
    const approved = await reviewer
      .post(`/api/deployments/${id}/review`)
      .send({ decision: "approve", note: "Change window approved pending evidence." });
    expect(approved.status).toBe(200);
    expect(approved.body.deployment.verdict).toBe("ESCALATE");
    expect(approved.body.deployment.status).toBe("pending");
    expect(approved.body.deployment.requirements).toEqual([
      "test_evidence",
      "staging_soak",
    ]);
    expect(approved.body.deployment.reviewedBy).toBeTruthy();

    // Still cannot issue permit because conditional requirements remain open
    const blockedPermit = await dev.post(`/api/deployments/${id}/permit`);
    expect(blockedPermit.status).toBe(409);

    // Once developer submits evidence satisfying conditions, status becomes ready
    const resolved = await dev
      .post(`/api/deployments/${id}/evidence`)
      .send({ testsPassed: true, stagingSoakMinutes: 40 });
    expect(resolved.status).toBe(200);
    expect(resolved.body.deployment.verdict).toBe("ESCALATE");
    expect(resolved.body.deployment.requirements).toEqual([]);
    expect(resolved.body.deployment.status).toBe("ready");
  });

  it("12. treats BLOCK and reviewer-rejected deployments as terminal and ineligible for permits", async () => {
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

    const blocked = await dev.post("/api/deployments").send({
      service: "ledger-api",
      version: "2.1.0",
      environment: "production",
      changeType: "minor",
      imageTag: "ghcr.io/frigga/ledger-api:latest",
      locChanged: 100,
      hasDbMigration: true,
      hasRollbackPlan: false,
      stagingSoakMinutes: 60,
      testsPassed: true,
    });
    expect(blocked.status).toBe(201);
    expect(blocked.body.deployment.verdict).toBe("BLOCK");
    expect(blocked.body.deployment.status).toBe("blocked");
    const blockedId = blocked.body.deployment.id;

    expect(
      (await dev.post(`/api/deployments/${blockedId}/evidence`).send({ testsPassed: true })).status
    ).toBe(409);
    expect(
      (await reviewer.post(`/api/deployments/${blockedId}/review`).send({ decision: "approve", note: "Override attempt" })).status
    ).toBe(409);
    expect((await dev.post(`/api/deployments/${blockedId}/permit`)).status).toBe(409);

    // Escalated deployment rejected by reviewer becomes blocked
    const escalated = await dev.post("/api/deployments").send({
      service: "search-api",
      version: "4.0.0",
      environment: "production",
      changeType: "major",
      imageTag: "ghcr.io/frigga/search-api:4.0.0",
      locChanged: 100,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 45,
      testsPassed: true,
    });
    const escId = escalated.body.deployment.id;
    const rejected = await reviewer
      .post(`/api/deployments/${escId}/review`)
      .send({ decision: "reject", note: "Peak traffic freeze in effect." });
    expect(rejected.status).toBe(200);
    expect(rejected.body.deployment.status).toBe("blocked");
    expect((await dev.post(`/api/deployments/${escId}/permit`)).status).toBe(409);
  });
});
