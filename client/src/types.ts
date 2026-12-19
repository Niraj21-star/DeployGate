export type UserRole = "developer" | "reviewer";
export type Environment = "staging" | "production";
export type ChangeType = "minor" | "major";
export type Verdict = "APPROVE" | "CONDITIONAL" | "ESCALATE" | "BLOCK";
export type DeploymentStatus = "pending" | "ready" | "blocked" | "executed";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface ExecutionStep {
  name: string;
  status: "completed";
  timestamp: string;
  detail: string;
}

export interface DeploymentRequest {
  id: string;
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
  requestedBy: string;
  verdict: Verdict;
  riskScore: number;
  reasons: string[];
  triggeredRules: string[];
  requirements: string[];
  status: DeploymentStatus;
  reviewedBy: string | null;
  reviewNote: string | null;
  executionSteps: ExecutionStep[];
  executedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PolicyDecision {
  verdict: Verdict;
  riskScore: number;
  reasons: string[];
  triggeredRules: string[];
  requirements: string[];
  policyVersion: string;
}

export interface ManifestInput {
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

export interface AuditEvent {
  id: string;
  sequence: number;
  deploymentId: string | null;
  actorId: string;
  actorRole: string;
  actorName?: string | null;
  actorEmail?: string | null;
  eventType: string;
  payload: Record<string, unknown>;
  previousHash: string;
  hash: string;
  createdAt: string;
}

export interface AuditVerifyResult {
  valid: boolean;
  totalEntries: number;
  brokenAtSequence: number | null;
}

export interface PermitInfo {
  id: string;
  deploymentId: string;
  issuedTo: string;
  requestDigest: string;
  expiresAt: string;
  createdAt: string;
}

export interface IssuePermitResponse {
  permit: PermitInfo;
  token: string;
  curlCommand: string;
}

export interface VerifyPermitResponse {
  executed: boolean;
  simulator: boolean;
  permitId: string;
  executedAt: string;
  steps: ExecutionStep[];
  deployment: DeploymentRequest;
}

export interface MetricsResponse {
  total: number;
  byVerdict: Record<Verdict, number>;
  byStatus: Record<DeploymentStatus, number>;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface FieldError {
  field: string;
  message: string;
}
