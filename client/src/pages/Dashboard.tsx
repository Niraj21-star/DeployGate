import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, Shield } from "lucide-react";
import { EnvironmentBadge, StatusBadge, VerdictBadge } from "../components/Badges";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { api, extractErrorMessage } from "../services/api";
import type {
  DeploymentRequest,
  DeploymentStatus,
  MetricsResponse,
  Verdict,
} from "../types";
import { formatShortTime } from "../utils/format";

const STATUS_FILTERS: Array<{ value: DeploymentStatus | "all"; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "ready", label: "Ready" },
  { value: "blocked", label: "Blocked" },
  { value: "executed", label: "Executed" },
];

const VERDICT_ORDER: Verdict[] = ["APPROVE", "CONDITIONAL", "ESCALATE", "BLOCK"];

const VERDICT_LABEL_COLOR: Record<Verdict, string> = {
  APPROVE: "text-emerald-700",
  CONDITIONAL: "text-amber-700",
  ESCALATE: "text-cyan-800",
  BLOCK: "text-red-700",
};

const VERDICT_BORDER_TOP: Record<Verdict, string> = {
  APPROVE: "border-t-emerald-600",
  CONDITIONAL: "border-t-amber-500",
  ESCALATE: "border-t-cyan-600",
  BLOCK: "border-t-red-600",
};

export function Dashboard() {
  const [statusFilter, setStatusFilter] = useState<DeploymentStatus | "all">("all");
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null);
  const [deployments, setDeployments] = useState<DeploymentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (filter: DeploymentStatus | "all") => {
    setLoading(true);
    setError(null);
    try {
      const [metricsRes, listRes] = await Promise.all([
        api.metrics.get(),
        api.deployments.list(filter === "all" ? undefined : filter),
      ]);
      setMetrics(metricsRes);
      setDeployments(listRes.deployments);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(statusFilter);
  }, [loadData, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live deployment counts and policy evaluation history from the database.
          </p>
        </div>
        <Link
          to="/deployments/new"
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          New deployment
        </Link>
      </div>

      {loading ? (
        <LoadingState message="Loading metrics and deployments..." />
      ) : error ? (
        <ErrorState
          title="Could not load dashboard"
          message={error}
          onRetry={() => void loadData(statusFilter)}
        />
      ) : (
        <>
          {metrics && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-lg border border-slate-200 border-t-2 border-t-navy-900 bg-white p-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    Total
                  </p>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
                    {metrics.total}
                  </p>
                </div>

                {VERDICT_ORDER.map((verdict) => (
                  <div
                    key={verdict}
                    className={`rounded-lg border border-slate-200 border-t-2 bg-white p-4 ${VERDICT_BORDER_TOP[verdict]}`}
                  >
                    <p
                      className={`text-xs font-semibold uppercase tracking-wider ${VERDICT_LABEL_COLOR[verdict]}`}
                    >
                      {verdict}
                    </p>
                    <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
                      {metrics.byVerdict[verdict]}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(["pending", "ready", "blocked", "executed"] as DeploymentStatus[]).map(
                  (status) => (
                    <div
                      key={status}
                      className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-4 py-2.5"
                    >
                      <span className="text-xs font-medium capitalize text-slate-600">
                        {status}
                      </span>
                      <span className="text-sm font-semibold tabular-nums text-slate-900">
                        {metrics.byStatus[status]}
                      </span>
                    </div>
                  )
                )}
              </div>
            </div>
          )}

          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Recent requests
              </h2>
              <div
                className="flex flex-wrap gap-1"
                role="tablist"
                aria-label="Filter deployments by status"
              >
                {STATUS_FILTERS.map((item) => {
                  const active = statusFilter === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(item.value)}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "bg-navy-900 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {deployments.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <Shield className="mx-auto h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  {statusFilter === "all"
                    ? "No deployment requests yet"
                    : `No ${statusFilter} deployments`}
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  {statusFilter === "all"
                    ? "Submit a release manifest to evaluate it against policy rules."
                    : "Try switching the status filter or submit a new deployment."}
                </p>
                <div className="mt-5 flex justify-center gap-2">
                  {statusFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter("all")}
                      className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:border-cyan-600 hover:text-cyan-800"
                    >
                      Show all
                    </button>
                  )}
                  <Link
                    to="/deployments/new"
                    className="inline-flex items-center gap-1.5 rounded-md bg-cyan-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-cyan-800"
                  >
                    <Plus className="h-4 w-4" />
                    New deployment
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Service</th>
                        <th className="px-4 py-3">Version</th>
                        <th className="px-4 py-3">Environment</th>
                        <th className="px-4 py-3">Verdict</th>
                        <th className="px-4 py-3">Risk</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-5 py-3 text-right">
                          <span className="sr-only">Open</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {deployments.map((dep) => (
                        <tr
                          key={dep.id}
                          className="hover:bg-slate-50 transition-colors"
                        >
                          <td className="px-5 py-3 font-medium text-slate-900">
                            <Link
                              to={`/deployments/${dep.id}`}
                              className="hover:text-cyan-800 hover:underline"
                            >
                              {dep.service}
                            </Link>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            {dep.version}
                          </td>
                          <td className="px-4 py-3">
                            <EnvironmentBadge environment={dep.environment} />
                          </td>
                          <td className="px-4 py-3">
                            <VerdictBadge verdict={dep.verdict} />
                          </td>
                          <td className="px-4 py-3 font-medium tabular-nums text-slate-800">
                            {dep.riskScore}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={dep.status} />
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                            {formatShortTime(dep.createdAt)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Link
                              to={`/deployments/${dep.id}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-800 hover:underline"
                            >
                              View
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-slate-200 md:hidden">
                  {deployments.map((dep) => (
                    <li key={dep.id}>
                      <Link
                        to={`/deployments/${dep.id}`}
                        className="block px-4 py-3.5 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {dep.service}
                            </p>
                            <p className="mt-0.5 font-mono text-xs text-slate-600">
                              {dep.version}
                            </p>
                          </div>
                          <VerdictBadge verdict={dep.verdict} />
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                          <EnvironmentBadge environment={dep.environment} />
                          <StatusBadge status={dep.status} />
                          <span className="font-medium tabular-nums text-slate-700">
                            Risk {dep.riskScore}
                          </span>
                          <span className="ml-auto text-slate-500 tabular-nums">
                            {formatShortTime(dep.createdAt)}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
