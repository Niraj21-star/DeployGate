import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  KeyRound,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { EnvironmentBadge, StatusBadge, VerdictBadge } from "../components/Badges";
import { CopyButton } from "../components/CopyButton";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { useAuth } from "../context/AuthContext";
import { ApiError, api, extractErrorMessage } from "../services/api";
import type {
  AuditEvent,
  DeploymentRequest,
  IssuePermitResponse,
} from "../types";
import {
  formatDateTime,
  formatRequirementLabel,
  formatStepName,
  truncateHash,
} from "../utils/format";

function summarizeAuditPayload(event: AuditEvent): string[] {
  const p = event.payload ?? {};
  const lines: string[] = [];

  if (typeof p.verdict === "string") {
    const score = typeof p.riskScore === "number" ? ` · Risk ${p.riskScore}` : "";
    lines.push(`Verdict: ${p.verdict}${score}`);
  }
  if (Array.isArray(p.triggeredRules) && p.triggeredRules.length > 0) {
    lines.push(`Rules: ${p.triggeredRules.join(", ")}`);
  }
  if (Array.isArray(p.requirements) && p.requirements.length > 0) {
    lines.push(`Requirements: ${p.requirements.join(", ")}`);
  }
  if (typeof p.testsPassed === "boolean") {
    lines.push(`testsPassed: ${String(p.testsPassed)}`);
  }
  if (typeof p.stagingSoakMinutes === "number") {
    lines.push(`stagingSoakMinutes: ${p.stagingSoakMinutes}`);
  }
  if (typeof p.decision === "string") {
    lines.push(`Decision: ${p.decision}`);
  }
  if (typeof p.note === "string" && event.eventType !== "evidence.submitted") {
    lines.push(`Note: "${p.note}"`);
  }
  if (typeof p.code === "string") {
    lines.push(`Code: ${p.code}`);
  }
  if (typeof p.reason === "string") {
    lines.push(p.reason);
  }
  if (typeof p.status === "string" && event.eventType !== "permit.rejected") {
    lines.push(`Status: ${p.status}`);
  }
  if (Array.isArray(p.steps) && p.steps.length > 0) {
    lines.push(`Simulator steps: ${p.steps.join(" → ")}`);
  }
  if (typeof p.service === "string" && event.eventType === "deployment.submitted") {
    lines.push(`${p.service}@${String(p.version ?? "")} (${String(p.environment ?? "")})`);
  }

  return lines;
}

export function DeploymentDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();

  const [deployment, setDeployment] = useState<DeploymentRequest | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Evidence submission state
  const [evidenceTestsPassed, setEvidenceTestsPassed] = useState(false);
  const [evidenceSoakMinutes, setEvidenceSoakMinutes] = useState(0);
  const [evidenceSubmitting, setEvidenceSubmitting] = useState(false);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);

  // Reviewer decision state
  const [reviewNote, setReviewNote] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState<"approve" | "reject" | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Permit & execution state (raw token kept in React memory only — never persisted!)
  const [issuedPermit, setIssuedPermit] = useState<IssuePermitResponse | null>(null);
  const [permitIssuing, setPermitIssuing] = useState(false);
  const [permitError, setPermitError] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);
  const [verifySuccess, setVerifySuccess] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<{ code: string; message: string } | null>(null);

  const loadDeployment = useCallback(async (deploymentId: string) => {
    setError(null);
    try {
      const data = await api.deployments.get(deploymentId);
      setDeployment(data.deployment);
      setAuditEvents(data.auditEvents);
      setEvidenceTestsPassed(data.deployment.testsPassed);
      setEvidenceSoakMinutes(data.deployment.stagingSoakMinutes);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setIssuedPermit(null);
    setVerifySuccess(null);
    setVerifyError(null);
    setPermitError(null);
    setEvidenceError(null);
    setReviewError(null);
    void loadDeployment(id);
  }, [id, loadDeployment]);

  async function handleSubmitEvidence(e: FormEvent) {
    e.preventDefault();
    if (!deployment) return;
    setEvidenceError(null);

    const payload: { testsPassed?: boolean; stagingSoakMinutes?: number } = {};
    if (
      deployment.requirements.includes("test_evidence") ||
      evidenceTestsPassed !== deployment.testsPassed
    ) {
      payload.testsPassed = evidenceTestsPassed;
    }
    if (
      deployment.requirements.includes("staging_soak") ||
      evidenceSoakMinutes !== deployment.stagingSoakMinutes
    ) {
      payload.stagingSoakMinutes = Number(evidenceSoakMinutes);
    }

    if (Object.keys(payload).length === 0) {
      setEvidenceError("Update at least one evidence field before submitting.");
      return;
    }

    setEvidenceSubmitting(true);
    try {
      await api.deployments.submitEvidence(deployment.id, payload);
      await loadDeployment(deployment.id);
    } catch (err) {
      setEvidenceError(extractErrorMessage(err));
    } finally {
      setEvidenceSubmitting(false);
    }
  }

  async function handleReview(decision: "approve" | "reject") {
    if (!deployment) return;
    setReviewError(null);
    const trimmed = reviewNote.trim();
    if (!trimmed) {
      setReviewError("A justification note is required for reviewer decisions.");
      return;
    }

    setReviewSubmitting(decision);
    try {
      await api.deployments.review(deployment.id, { decision, note: trimmed });
      setReviewNote("");
      await loadDeployment(deployment.id);
    } catch (err) {
      setReviewError(extractErrorMessage(err));
    } finally {
      setReviewSubmitting(null);
    }
  }

  async function handleIssuePermit() {
    if (!deployment) return;
    setPermitError(null);
    setVerifySuccess(null);
    setVerifyError(null);
    setPermitIssuing(true);
    try {
      const res = await api.deployments.issuePermit(deployment.id);
      setIssuedPermit(res);
      await loadDeployment(deployment.id);
    } catch (err) {
      setPermitError(extractErrorMessage(err));
      await loadDeployment(deployment.id);
    } finally {
      setPermitIssuing(false);
    }
  }

  async function handleVerifyPermit() {
    if (!deployment || !issuedPermit) return;
    setExecuting(true);
    setVerifyError(null);
    setVerifySuccess(null);
    try {
      const res = await api.permits.verify(issuedPermit.token);
      setVerifySuccess(
        `Permit verified and consumed. Simulated execution finished with ${res.steps.length} steps.`
      );
      await loadDeployment(deployment.id);
    } catch (err) {
      if (err instanceof ApiError) {
        setVerifyError({ code: err.code, message: err.message });
      } else {
        setVerifyError({
          code: "VERIFY_FAILED",
          message: extractErrorMessage(err),
        });
      }
      await loadDeployment(deployment.id);
    } finally {
      setExecuting(false);
    }
  }

  if (loading) {
    return <LoadingState message="Loading deployment decision..." />;
  }

  if (error || !deployment) {
    return (
      <div className="space-y-4">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-cyan-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Link>
        <ErrorState
          title="Could not load deployment"
          message={error ?? "Deployment not found."}
          onRetry={id ? () => void loadDeployment(id) : undefined}
        />
      </div>
    );
  }

  const isReviewer = user?.role === "reviewer";
  const isDeveloper = user?.role === "developer";
  const hasOpenRequirements =
    deployment.status === "pending" && deployment.requirements.length > 0;
  const isEscalated = deployment.verdict === "ESCALATE";
  const isBlockedVerdict = deployment.verdict === "BLOCK";
  const isReviewerRejected =
    deployment.status === "blocked" && deployment.verdict !== "BLOCK";
  const isExecuted = deployment.status === "executed";

  return (
    <div className="space-y-5">
      <div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-cyan-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Link>
      </div>

      {/* Hero summary header card */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl break-all">
                {deployment.service}
              </h1>
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700">
                v{deployment.version}
              </span>
              <EnvironmentBadge environment={deployment.environment} />
              <StatusBadge status={deployment.status} />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span className="font-mono break-all text-slate-700">
                {deployment.imageTag}
              </span>
              <span className="capitalize">Change: {deployment.changeType}</span>
              <span className="tabular-nums">LOC: {deployment.locChanged}</span>
              <span>Migration: {deployment.hasDbMigration ? "Yes" : "No"}</span>
              <span>Rollback plan: {deployment.hasRollbackPlan ? "Yes" : "No"}</span>
              <span className="tabular-nums">
                Soak: {deployment.stagingSoakMinutes} min
              </span>
              <span>Tests passed: {deployment.testsPassed ? "Yes" : "No"}</span>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              Submitted {formatDateTime(deployment.createdAt)} · ID{" "}
              <span className="font-mono">{deployment.id}</span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-4 border-t border-slate-200 pt-4 md:flex-col md:items-end md:gap-2 md:border-t-0 md:pt-0">
            <VerdictBadge verdict={deployment.verdict} size="lg" />
            <div className="text-left md:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Risk score
              </p>
              <p className="text-2xl font-semibold leading-tight tabular-nums text-slate-900">
                {deployment.riskScore}
                <span className="text-sm font-normal text-slate-500"> / 100</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left main column */}
        <div className="space-y-5 lg:col-span-2">
          {/* Policy evaluation details */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Policy evaluation
              </h2>
              <span className="text-xs text-slate-500">
                Deterministic rule engine · v1.0
              </span>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Reasons
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-slate-800">
                  {deployment.reasons.map((reason, idx) => (
                    <li key={`${reason}-${idx}`} className="flex items-start gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Triggered rules
                  </h3>
                  {deployment.triggeredRules.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">None</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {deployment.triggeredRules.map((rule) => (
                        <span
                          key={rule}
                          className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-800"
                        >
                          {rule}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Outstanding requirements
                  </h3>
                  {deployment.requirements.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">None</p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {deployment.requirements.map((req) => (
                        <span
                          key={req}
                          className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800"
                        >
                          {formatRequirementLabel(req)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <p className="text-xs text-slate-500">
                Risk score is informational; the verdict is determined strictly by
                policy rule precedence (BLOCK &gt; ESCALATE &gt; CONDITIONAL &gt; APPROVE).
              </p>
            </div>
          </section>

          {/* Terminal BLOCK state */}
          {isBlockedVerdict && (
            <section className="rounded-lg border border-red-300 bg-red-50 p-5">
              <div className="flex items-start gap-3">
                <Ban className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                <div className="space-y-2">
                  <h2 className="text-sm font-semibold text-red-900">
                    BLOCK is terminal for this request
                  </h2>
                  <p className="text-sm text-red-800">
                    Blocked deployments cannot receive evidence overrides, reviewer
                    approvals, or execution permits. Fix the policy violations and
                    submit a new deployment manifest.
                  </p>
                  <Link
                    to="/deployments/new"
                    className="inline-flex items-center rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                  >
                    Submit new deployment
                  </Link>
                </div>
              </div>
            </section>
          )}

          {/* Reviewer rejected terminal state */}
          {isReviewerRejected && (
            <section className="rounded-lg border border-red-300 bg-red-50 p-5">
              <div className="flex items-start gap-3">
                <Ban className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                <div className="space-y-2">
                  <h2 className="text-sm font-semibold text-red-900">
                    Rejected by reviewer — terminal
                  </h2>
                  {deployment.reviewNote && (
                    <p className="text-sm text-red-800">
                      Justification: &ldquo;{deployment.reviewNote}&rdquo;
                    </p>
                  )}
                  <p className="text-xs text-red-800">
                    This request is blocked and cannot receive a permit. Submit a new
                    deployment to re-enter the policy gate.
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Evidence submission panel (for CONDITIONAL or ESCALATE with open requirements) */}
          {hasOpenRequirements && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-start gap-2.5">
                <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-cyan-700" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Required evidence
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    User-submitted evidence (not independently verified CI results).
                    Submitting re-runs the policy engine on the full manifest.
                  </p>

                  {isDeveloper ? (
                    <form
                      onSubmit={(e) => void handleSubmitEvidence(e)}
                      className="mt-4 space-y-4"
                    >
                      {evidenceError && (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-md border border-slate-300 border-l-4 border-l-navy-900 bg-slate-50 p-3 text-sm text-slate-900"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
                          <span>{evidenceError}</span>
                        </div>
                      )}

                      <label className="flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={evidenceTestsPassed}
                          onChange={(e) => setEvidenceTestsPassed(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                        />
                        <div className="text-sm">
                          <span className="font-medium text-slate-900">
                            Tests passed (user-submitted)
                          </span>
                          <span className="block text-xs text-slate-600">
                            Clears the <code className="font-mono">test_evidence</code>{" "}
                            requirement when checked.
                          </span>
                        </div>
                      </label>

                      <div>
                        <label
                          htmlFor="evidence-soak"
                          className="block text-sm font-medium text-slate-700"
                        >
                          Staging soak minutes
                        </label>
                        <input
                          id="evidence-soak"
                          type="number"
                          min={0}
                          step={1}
                          value={evidenceSoakMinutes}
                          onChange={(e) =>
                            setEvidenceSoakMinutes(Number(e.target.value))
                          }
                          className="mt-1 block w-full max-w-xs rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
                        />
                        <p className="mt-1 text-xs text-slate-500">
                          Production releases require at least 30 minutes to clear{" "}
                          <code className="font-mono">staging_soak</code>.
                        </p>
                      </div>

                      <button
                        type="submit"
                        disabled={evidenceSubmitting}
                        className="inline-flex items-center gap-2 rounded-md bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {evidenceSubmitting && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Submit evidence &amp; re-evaluate
                      </button>
                    </form>
                  ) : (
                    <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      Signed in as reviewer. Waiting on a developer to submit:{" "}
                      <span className="font-medium">
                        {deployment.requirements
                          .map(formatRequirementLabel)
                          .join(", ")}
                      </span>
                      . Reviewer approval cannot bypass conditional requirements.
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Reviewer panel for ESCALATE */}
          {isEscalated && !isReviewerRejected && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-cyan-700" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Escalation review
                  </h2>

                  {deployment.reviewedBy ? (
                    <div className="mt-2 rounded-md border border-cyan-200 bg-cyan-50/70 p-3 text-sm text-slate-900">
                      <p className="font-medium text-cyan-900">
                        Escalation approved by reviewer
                      </p>
                      {deployment.reviewNote && (
                        <p className="mt-1 text-xs text-slate-700">
                          Justification: &ldquo;{deployment.reviewNote}&rdquo;
                        </p>
                      )}
                      {deployment.requirements.length > 0 && (
                        <p className="mt-2 text-xs text-slate-700">
                          Conditional requirements remain open — permit issuance stays
                          locked until evidence clears them.
                        </p>
                      )}
                    </div>
                  ) : deployment.status === "pending" && isReviewer ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-xs text-slate-600">
                        Provide a mandatory justification note. Approving clears the
                        escalation only; any outstanding conditional requirements remain
                        enforced.
                      </p>
                      {reviewError && (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-md border border-slate-300 border-l-4 border-l-navy-900 bg-slate-50 p-3 text-sm text-slate-900"
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
                          <span>{reviewError}</span>
                        </div>
                      )}
                      <div>
                        <label
                          htmlFor="review-note"
                          className="block text-sm font-medium text-slate-700"
                        >
                          Justification note (required)
                        </label>
                        <textarea
                          id="review-note"
                          rows={3}
                          value={reviewNote}
                          onChange={(e) => setReviewNote(e.target.value)}
                          placeholder="Document why this change is approved or rejected..."
                          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={reviewSubmitting !== null}
                          onClick={() => void handleReview("approve")}
                          className="inline-flex items-center gap-1.5 rounded-md bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {reviewSubmitting === "approve" && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          Approve escalation
                        </button>
                        <button
                          type="button"
                          disabled={reviewSubmitting !== null}
                          onClick={() => void handleReview("reject")}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {reviewSubmitting === "reject" && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          Reject deployment
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                      Awaiting reviewer decision (approve or reject with a mandatory
                      note). Sign in with a reviewer account to take action.
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Permit & execution panel (ready OR session still holds one-time token after execute) */}
          {(deployment.status === "ready" || issuedPermit !== null) && (
            <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-cyan-700" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Execution permit
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Single-use HMAC-SHA256 permit (15-minute expiry, bound to the
                    request digest). Only its hash is stored in MongoDB.
                  </p>
                </div>
              </div>

              {permitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-slate-300 border-l-4 border-l-navy-900 bg-slate-50 p-3 text-sm text-slate-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
                  <span>{permitError}</span>
                </div>
              )}

              {!issuedPermit && deployment.status === "ready" && (
                <button
                  type="button"
                  disabled={permitIssuing}
                  onClick={() => void handleIssuePermit()}
                  className="inline-flex items-center gap-2 rounded-md bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {permitIssuing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  Issue execution permit
                </button>
              )}

              {issuedPermit && (
                <div className="space-y-4">
                  <div className="rounded-md border border-cyan-300 bg-cyan-50/70 p-3 text-xs text-slate-800">
                    <span className="font-semibold text-navy-900">
                      Shown once:
                    </span>{" "}
                    This raw permit token is kept only in memory on this page and is
                    not stored in the database or browser storage. Refreshing clears
                    it.
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Permit token
                      </span>
                      <CopyButton value={issuedPermit.token} label="Copy token" />
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-navy-800 bg-navy-900 p-3 font-mono text-xs text-cyan-300 break-all whitespace-pre-wrap">
                      {issuedPermit.token}
                    </pre>
                  </div>

                  <div className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2">
                    <div className="min-w-0">
                      <span className="text-slate-500">Permit ID: </span>
                      <span className="font-mono text-slate-800 break-all">
                        {issuedPermit.permit.id}
                      </span>
                    </div>
                    <div className="tabular-nums">
                      <span className="text-slate-500">Expires: </span>
                      <span className="text-slate-800">
                        {formatDateTime(issuedPermit.permit.expiresAt)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      <span className="text-slate-500">Request digest:</span>
                      <CopyButton
                        value={issuedPermit.permit.requestDigest}
                        displayText={truncateHash(
                          issuedPermit.permit.requestDigest,
                          12,
                          8
                        )}
                        mono
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        <Terminal className="h-3.5 w-3.5" />
                        CI verify curl command
                      </span>
                      <CopyButton
                        value={issuedPermit.curlCommand}
                        label="Copy curl"
                      />
                    </div>
                    <pre className="overflow-x-auto rounded-md border border-navy-800 bg-navy-900 p-3 font-mono text-xs text-slate-200 break-all whitespace-pre-wrap">
                      {issuedPermit.curlCommand}
                    </pre>
                  </div>

                  {verifySuccess && (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      <span>{verifySuccess}</span>
                    </div>
                  )}

                  {verifyError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900"
                    >
                      <Ban className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                      <div className="min-w-0">
                        <p className="font-semibold font-mono text-xs">
                          {verifyError.code}
                        </p>
                        <p className="mt-0.5">{verifyError.message}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    {deployment.status === "ready" ? (
                      <button
                        type="button"
                        disabled={executing}
                        onClick={() => void handleVerifyPermit()}
                        className="inline-flex items-center justify-center gap-2 rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {executing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 text-cyan-400" />
                        )}
                        Execute via verify endpoint
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={executing}
                        onClick={() => void handleVerifyPermit()}
                        className="inline-flex items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:border-cyan-600 hover:text-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {executing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RotateCcw className="h-4 w-4" />
                        )}
                        Test replay with same permit
                      </button>
                    )}
                    <span className="text-xs text-slate-500">
                      Controlled simulator — does not touch real infrastructure.
                    </span>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Execution steps when executed */}
          {isExecuted && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Execution steps
                </h2>
                <span className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                  Controlled simulator
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Simulated deployment output gated by single-use permit verification.
                No real cloud or cluster infrastructure was touched.
              </p>

              {deployment.executionSteps.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No step records attached to this deployment.
                </p>
              ) : (
                <ol className="mt-4 space-y-2.5">
                  {deployment.executionSteps.map((step, index) => (
                    <li
                      key={`${step.name}-${index}`}
                      className="flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50 p-3"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 font-mono text-xs font-semibold text-cyan-300">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold capitalize text-slate-900">
                            {formatStepName(step.name)}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatDateTime(step.timestamp)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 break-words">
                          {step.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}

              {!issuedPermit && (
                <p className="mt-3 text-xs text-slate-500">
                  The one-time raw permit token is no longer displayed after page
                  reload because DeployGate stores only its SHA-256 hash.
                </p>
              )}
            </section>
          )}
        </div>

        {/* Right sidebar: audit timeline for this request */}
        <aside className="space-y-5">
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Audit timeline
              </h2>
              <Link
                to="/audit"
                className="text-xs font-medium text-cyan-800 hover:underline"
              >
                Full ledger
              </Link>
            </div>

            {auditEvents.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No audit events recorded for this deployment.
              </p>
            ) : (
              <ol className="mt-4 space-y-3">
                {auditEvents.map((event) => {
                  const summaryLines = summarizeAuditPayload(event);
                  return (
                    <li
                      key={event.id}
                      className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {event.eventType}
                        </span>
                        <span className="shrink-0 rounded bg-navy-900 px-1.5 py-0.5 font-mono text-[11px] font-medium text-cyan-300 tabular-nums">
                          #{event.sequence}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                        {formatDateTime(event.createdAt)} · {event.actorRole}
                      </p>
                      {summaryLines.length > 0 && (
                        <ul className="mt-2 space-y-0.5 text-slate-700 break-words">
                          {summaryLines.map((line, idx) => (
                            <li key={idx}>{line}</li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
                        <span className="text-[11px] text-slate-500">Hash</span>
                        <CopyButton
                          value={event.hash}
                          displayText={truncateHash(event.hash, 8, 6)}
                          mono
                          className="px-1.5 py-0.5 text-[11px]"
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
