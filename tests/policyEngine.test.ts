import { describe, expect, it } from "vitest";
import {
  DEFAULT_POLICY_CONFIG,
  evaluatePolicy,
  type DeploymentManifest,
} from "../server/src/services/policyEngine.js";

const BASE_STAGING_MANIFEST: DeploymentManifest = {
  service: "billing-api",
  version: "1.2.3",
  environment: "staging",
  changeType: "minor",
  imageTag: "ghcr.io/frigga/billing-api:1.2.3",
  locChanged: 120,
  hasDbMigration: false,
  hasRollbackPlan: false,
  stagingSoakMinutes: 0,
  testsPassed: true,
};

describe("policyEngine (pure deterministic evaluator)", () => {
  it("1. returns APPROVE with risk score 0 for a safe staging manifest", () => {
    const decision = evaluatePolicy(BASE_STAGING_MANIFEST, DEFAULT_POLICY_CONFIG);
    expect(decision).toEqual({
      verdict: "APPROVE",
      riskScore: 0,
      reasons: ["Within policy."],
      triggeredRules: [],
      requirements: [],
      policyVersion: "1.0",
    });
  });

  it("2. returns CONDITIONAL when test evidence is missing or prod soak is under 30 minutes", () => {
    const decision = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      environment: "production",
      stagingSoakMinutes: 10,
      testsPassed: false,
    });
    expect(decision.verdict).toBe("CONDITIONAL");
    expect(decision.triggeredRules).toEqual([
      "MISSING_TEST_EVIDENCE",
      "INSUFFICIENT_SOAK",
    ]);
    expect(decision.requirements).toEqual(["test_evidence", "staging_soak"]);
    expect(decision.reasons).toEqual([
      "Required test evidence is missing.",
      "Production release needs at least 30 minutes of staging soak.",
    ]);
    // production (+25) + tests not passed (+15) + insufficient soak (+10) = 50
    expect(decision.riskScore).toBe(50);
  });

  it("3. returns ESCALATE for major production change and large diff (>500 LOC)", () => {
    const decision = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      environment: "production",
      changeType: "major",
      locChanged: 650,
      stagingSoakMinutes: 45,
      testsPassed: true,
    });
    expect(decision.verdict).toBe("ESCALATE");
    expect(decision.triggeredRules).toEqual(["PROD_MAJOR_CHANGE", "LARGE_DIFF"]);
    expect(decision.requirements).toEqual([]);
    // production (+25) + major (+20) + large diff (+20) = 65
    expect(decision.riskScore).toBe(65);
  });

  it("4. returns BLOCK for prod :latest tag and migration without rollback, capping risk score at 100", () => {
    const decision = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      environment: "production",
      changeType: "major",
      imageTag: "ghcr.io/frigga/billing-api:latest",
      locChanged: 750,
      hasDbMigration: true,
      hasRollbackPlan: false,
      stagingSoakMinutes: 5,
      testsPassed: false,
    });
    expect(decision.verdict).toBe("BLOCK");
    expect(decision.triggeredRules).toContain("PROD_LATEST_TAG");
    expect(decision.triggeredRules).toContain("MIGRATION_WITHOUT_ROLLBACK");
    // Uncapped sum = 25 + 20 + 20 + 15 + 20 + 20 + 15 + 10 = 145 -> capped at 100
    expect(decision.riskScore).toBe(100);
  });

  it("5. enforces precedence: BLOCK overrides ESCALATE and CONDITIONAL while collecting all rules", () => {
    const decision = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      environment: "production",
      changeType: "major",
      imageTag: "latest",
      locChanged: 501,
      stagingSoakMinutes: 15,
      testsPassed: false,
    });
    expect(decision.verdict).toBe("BLOCK");
    expect(decision.triggeredRules).toEqual([
      "PROD_LATEST_TAG",
      "PROD_MAJOR_CHANGE",
      "LARGE_DIFF",
      "MISSING_TEST_EVIDENCE",
      "INSUFFICIENT_SOAK",
    ]);
    expect(decision.requirements).toEqual(["test_evidence", "staging_soak"]);
  });

  it("6. enforces precedence: ESCALATE overrides CONDITIONAL with requirements still listed", () => {
    const decision = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      environment: "production",
      changeType: "major",
      stagingSoakMinutes: 10,
      testsPassed: false,
    });
    expect(decision.verdict).toBe("ESCALATE");
    expect(decision.triggeredRules).toEqual([
      "PROD_MAJOR_CHANGE",
      "MISSING_TEST_EVIDENCE",
      "INSUFFICIENT_SOAK",
    ]);
    expect(decision.requirements).toEqual(["test_evidence", "staging_soak"]);
  });

  it("7. handles rule boundary conditions accurately", () => {
    // Staging with :latest tag, locChanged === 500, migration WITH rollback plan passes
    const stagingPass = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      imageTag: "billing-api:latest",
      locChanged: 500,
      hasDbMigration: true,
      hasRollbackPlan: true,
    });
    expect(stagingPass.verdict).toBe("APPROVE");
    // locChanged > 200 (+10) + dbMigration (+15) = 25
    expect(stagingPass.riskScore).toBe(25);

    // Production with soak === 30 and pinned tag passes
    const prodBoundary = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      environment: "production",
      stagingSoakMinutes: 30,
      locChanged: 201,
    });
    expect(prodBoundary.verdict).toBe("APPROVE");
    // production (+25) + medium diff (+10) = 35
    expect(prodBoundary.riskScore).toBe(35);

    // Migration without rollback is BLOCK even in staging
    const stagingBlock = evaluatePolicy({
      ...BASE_STAGING_MANIFEST,
      hasDbMigration: true,
      hasRollbackPlan: false,
    });
    expect(stagingBlock.verdict).toBe("BLOCK");
    expect(stagingBlock.triggeredRules).toEqual(["MIGRATION_WITHOUT_ROLLBACK"]);
  });
});
