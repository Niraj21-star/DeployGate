import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { CopyButton } from "../components/CopyButton";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { api, extractErrorMessage } from "../services/api";
import type { AuditEvent, AuditVerifyResult, Pagination } from "../types";
import { formatDateTime, truncateHash } from "../utils/format";

const PAGE_LIMIT = 25;

export function AuditLedger() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<AuditVerifyResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const loadAudit = useCallback(async (targetPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.audit.list(targetPage, PAGE_LIMIT);
      setEvents(res.events);
      setPagination(res.pagination);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAudit(page);
  }, [loadAudit, page]);

  async function handleVerifyChain() {
    setVerifying(true);
    setVerifyError(null);
    try {
      const result = await api.audit.verify();
      setVerifyResult(result);
    } catch (err) {
      setVerifyError(extractErrorMessage(err));
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Audit ledger
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Global SHA-256 hash-chained event log. Tamper-evident within its trust
            model (not tamper-proof against a privileged database administrator
            rewriting the full chain).
          </p>
        </div>

        <button
          type="button"
          disabled={verifying}
          onClick={() => void handleVerifyChain()}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
        >
          {verifying ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )}
          Verify Chain Integrity
        </button>
      </div>

      {verifyResult && (
        <div
          role="status"
          className={`flex items-start gap-3 rounded-lg border p-4 ${
            verifyResult.valid
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : "border-red-300 bg-red-50 text-red-900"
          }`}
        >
          {verifyResult.valid ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
          ) : (
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {verifyResult.valid
                ? `Chain integrity verified — ${verifyResult.totalEntries} ${
                    verifyResult.totalEntries === 1 ? "entry" : "entries"
                  } checked from genesis.`
                : `Chain integrity failed at sequence #${verifyResult.brokenAtSequence} (${verifyResult.totalEntries} entries checked).`}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {verifyResult.valid
                ? "Every sequence number, previousHash link, and recomputed SHA-256 digest matches."
                : "An entry sequence gap, previousHash mismatch, or altered hash was detected."}
            </p>
          </div>
        </div>
      )}

      {verifyError && (
        <ErrorState
          title="Verification request failed"
          message={verifyError}
          onRetry={() => void handleVerifyChain()}
        />
      )}

      {loading ? (
        <LoadingState message="Loading audit events..." />
      ) : error ? (
        <ErrorState
          title="Could not load audit ledger"
          message={error}
          onRetry={() => void loadAudit(page)}
        />
      ) : events.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-14 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-slate-300" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            No audit events recorded yet
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Events will appear here as deployments are submitted, evaluated, reviewed,
            and executed.
          </p>
        </div>
      ) : (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Seq</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Event</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Deployment</th>
                  <th className="px-4 py-3">Previous Hash</th>
                  <th className="px-4 py-3">Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {events.map((event) => (
                  <tr
                    key={event.id}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      #{event.sequence}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(event.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {event.eventType}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-medium text-slate-800">
                        {event.actorName || event.actorEmail || "CI / System"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {event.actorRole}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {event.deploymentId ? (
                        <Link
                          to={`/deployments/${event.deploymentId}`}
                          className="font-mono text-cyan-800 hover:underline"
                        >
                          {truncateHash(event.deploymentId, 6, 4)}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <CopyButton
                        value={event.previousHash}
                        displayText={truncateHash(event.previousHash, 8, 6)}
                        mono
                        className="text-[11px]"
                      />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <CopyButton
                        value={event.hash}
                        displayText={truncateHash(event.hash, 8, 6)}
                        mono
                        className="text-[11px]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-slate-200 md:hidden">
            {events.map((event) => (
              <li key={event.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-slate-900">
                    {event.eventType}
                  </span>
                  <span className="rounded bg-navy-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">
                    #{event.sequence}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {formatDateTime(event.createdAt)} ·{" "}
                  {event.actorName || event.actorEmail || "CI / System"} (
                  {event.actorRole})
                </p>
                {event.deploymentId && (
                  <p>
                    <span className="text-slate-500">Deployment: </span>
                    <Link
                      to={`/deployments/${event.deploymentId}`}
                      className="font-mono text-cyan-800 hover:underline"
                    >
                      {truncateHash(event.deploymentId, 8, 6)}
                    </Link>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Prev</span>
                    <CopyButton
                      value={event.previousHash}
                      displayText={truncateHash(event.previousHash, 6, 4)}
                      mono
                      className="px-1.5 py-0.5 text-[11px]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Hash</span>
                    <CopyButton
                      value={event.hash}
                      displayText={truncateHash(event.hash, 6, 4)}
                      mono
                      className="px-1.5 py-0.5 text-[11px]"
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span className="tabular-nums">
              Page {pagination.page} of {pagination.totalPages} ({pagination.total}{" "}
              total events)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:border-cyan-600 hover:text-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={
                  pagination.totalPages === 0 ||
                  pagination.page >= pagination.totalPages
                }
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:border-cyan-600 hover:text-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
