export type Environment = "staging" | "production";
export type ChangeType = "minor" | "major";
export type Verdict = "APPROVE" | "CONDITIONAL" | "ESCALATE" | "BLOCK";
export type DeploymentStatus = "pending" | "ready" | "blocked" | "executed";

export interface DeploymentManifest {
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
}

export interface PolicyConfig {
  policyVersion: string;
  largeDiffThreshold: number;
  mediumDiffThreshold: number;
  minProdSoakMinutes: number;
  maxRiskScore: number;
  riskWeights: {
    production: number;
    majorChange: number;
    largeDiff: number;
    mediumDiff: number;
    dbMigration: number;
    migrationNoRollback: number;
    prodLatestTag: number;
    testsNotPassed: number;
    insufficientProdSoak: number;
  };
}

export interface PolicyDecision {
  verdict: Verdict;
  riskScore: number;
  reasons: string[];
  triggeredRules: string[];
  requirements: string[];
  policyVersion: string;
}

export const DEFAULT_POLICY_CONFIG: PolicyConfig = Object.freeze({
  policyVersion: "1.0",
  largeDiffThreshold: 500,
  mediumDiffThreshold: 200,
  minProdSoakMinutes: 30,
  maxRiskScore: 100,
  riskWeights: Object.freeze({
    production: 25,
    majorChange: 20,
    largeDiff: 20,
    mediumDiff: 10,
    dbMigration: 15,
    migrationNoRollback: 20,
    prodLatestTag: 20,
    testsNotPassed: 15,
    insufficientProdSoak: 10,
  }),
});

export function isLatestImageTag(imageTag: string): boolean {
  const normalized = imageTag.trim().toLowerCase();
  return normalized === "latest" || normalized.endsWith(":latest");
}

function computeRiskScore(
  manifest: DeploymentManifest,
  config: PolicyConfig
): number {
  const w = config.riskWeights;
  let score = 0;

  if (manifest.environment === "production") {
    score += w.production;
  }
  if (manifest.changeType === "major") {
    score += w.majorChange;
  }
  if (manifest.locChanged > config.largeDiffThreshold) {
    score += w.largeDiff;
  } else if (manifest.locChanged > config.mediumDiffThreshold) {
    score += w.mediumDiff;
  }
  if (manifest.hasDbMigration) {
    score += w.dbMigration;
  }
  if (manifest.hasDbMigration && !manifest.hasRollbackPlan) {
    score += w.migrationNoRollback;
  }
  if (
    manifest.environment === "production" &&
    isLatestImageTag(manifest.imageTag)
  ) {
    score += w.prodLatestTag;
  }
  if (!manifest.testsPassed) {
    score += w.testsNotPassed;
  }
  if (
    manifest.environment === "production" &&
    manifest.stagingSoakMinutes < config.minProdSoakMinutes
  ) {
    score += w.insufficientProdSoak;
  }

  return Math.min(config.maxRiskScore, score);
}

/**
 * Deterministic, pure pre-deployment policy evaluator.
 * Precedence: BLOCK > ESCALATE > CONDITIONAL > APPROVE.
 * Collects all matching rules, reasons, and requirements regardless of verdict.
 */
export function evaluatePolicy(
  manifest: DeploymentManifest,
  config: PolicyConfig = DEFAULT_POLICY_CONFIG
): PolicyDecision {
  const triggeredRules: string[] = [];
  const reasons: string[] = [];
  const requirements: string[] = [];

  let hasBlock = false;
  let hasEscalate = false;
  let hasConditional = false;

  // BLOCK rules
  if (
    manifest.environment === "production" &&
    isLatestImageTag(manifest.imageTag)
  ) {
    hasBlock = true;
    triggeredRules.push("PROD_LATEST_TAG");
    reasons.push("Production deployments must use a pinned image tag.");
  }

  if (manifest.hasDbMigration && !manifest.hasRollbackPlan) {
    hasBlock = true;
    triggeredRules.push("MIGRATION_WITHOUT_ROLLBACK");
    reasons.push("Database migration without a rollback plan.");
  }

  // ESCALATE rules
  if (
    manifest.environment === "production" &&
    manifest.changeType === "major"
  ) {
    hasEscalate = true;
    triggeredRules.push("PROD_MAJOR_CHANGE");
    reasons.push("Major production change requires reviewer approval.");
  }

  if (manifest.locChanged > config.largeDiffThreshold) {
    hasEscalate = true;
    triggeredRules.push("LARGE_DIFF");
    reasons.push("Diff over 500 lines requires reviewer approval.");
  }

  // CONDITIONAL rules
  if (!manifest.testsPassed) {
    hasConditional = true;
    triggeredRules.push("MISSING_TEST_EVIDENCE");
    requirements.push("test_evidence");
    reasons.push("Required test evidence is missing.");
  }

  if (
    manifest.environment === "production" &&
    manifest.stagingSoakMinutes < config.minProdSoakMinutes
  ) {
    hasConditional = true;
    triggeredRules.push("INSUFFICIENT_SOAK");
    requirements.push("staging_soak");
    reasons.push(
      "Production release needs at least 30 minutes of staging soak."
    );
  }

  let verdict: Verdict;
  if (hasBlock) {
    verdict = "BLOCK";
  } else if (hasEscalate) {
    verdict = "ESCALATE";
  } else if (hasConditional) {
    verdict = "CONDITIONAL";
  } else {
    verdict = "APPROVE";
    reasons.push("Within policy.");
  }

  const riskScore = computeRiskScore(manifest, config);

  return {
    verdict,
    riskScore,
    reasons,
    triggeredRules,
    requirements,
    policyVersion: config.policyVersion,
  };
}

/**
 * Computes lifecycle status from a policy decision and review state.
 * Reviewer approval clears ESCALATE only; outstanding conditional requirements
 * or BLOCK verdicts are never bypassed.
 */
export function resolveDeploymentStatus(
  decision: Pick<PolicyDecision, "verdict" | "requirements">,
  reviewedBy: string | null,
  currentStatus?: DeploymentStatus
): DeploymentStatus {
  if (currentStatus === "blocked" || currentStatus === "executed") {
    return currentStatus;
  }
  if (decision.verdict === "BLOCK") {
    return "blocked";
  }
  if (decision.verdict === "APPROVE" && decision.requirements.length === 0) {
    return "ready";
  }
  if (decision.verdict === "ESCALATE") {
    if (reviewedBy !== null && decision.requirements.length === 0) {
      return "ready";
    }
    return "pending";
  }
  return "pending";
}

/**
 * Pure check for whether a deployment is eligible for execution permit issuance.
 */
export function isPermitEligible(state: {
  verdict: Verdict;
  status: DeploymentStatus;
  requirements: readonly string[];
  reviewedBy: string | null;
}): boolean {
  if (state.status !== "ready") {
    return false;
  }
  if (state.requirements.length > 0) {
    return false;
  }
  if (state.verdict === "APPROVE") {
    return true;
  }
  if (state.verdict === "ESCALATE" && state.reviewedBy !== null) {
    return true;
  }
  return false;
}
