import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";
import type { DeploymentStatus, Environment, Verdict } from "../types";

const VERDICT_STYLES: Record<
  Verdict,
  { badge: string; icon: typeof CheckCircle2 }
> = {
  APPROVE: {
    badge: "bg-emerald-50 text-emerald-800 border-emerald-300",
    icon: CheckCircle2,
  },
  CONDITIONAL: {
    badge: "bg-amber-50 text-amber-800 border-amber-300",
    icon: AlertTriangle,
  },
  ESCALATE: {
    badge: "bg-cyan-50 text-cyan-800 border-cyan-300",
    icon: ShieldAlert,
  },
  BLOCK: {
    badge: "bg-red-50 text-red-800 border-red-300",
    icon: Ban,
  },
};

export function VerdictBadge({
  verdict,
  size = "sm",
}: {
  verdict: Verdict;
  size?: "sm" | "lg";
}) {
  const style = VERDICT_STYLES[verdict];
  const Icon = style.icon;
  const sizing =
    size === "lg"
      ? "px-3.5 py-1.5 text-sm font-semibold gap-2"
      : "px-2 py-0.5 text-xs font-semibold gap-1";

  return (
    <span
      className={`inline-flex items-center rounded border tracking-wide whitespace-nowrap ${sizing} ${style.badge}`}
    >
      <Icon className={size === "lg" ? "h-4 w-4 shrink-0" : "h-3.5 w-3.5 shrink-0"} />
      {verdict}
    </span>
  );
}

const STATUS_STYLES: Record<DeploymentStatus, string> = {
  pending: "bg-slate-100 text-slate-700 border-slate-300",
  ready: "bg-cyan-50 text-cyan-800 border-cyan-300",
  blocked: "bg-slate-200 text-slate-800 border-slate-400",
  executed: "bg-navy-900 text-cyan-300 border-navy-700",
};

export function StatusBadge({ status }: { status: DeploymentStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium capitalize whitespace-nowrap ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function EnvironmentBadge({ environment }: { environment: Environment }) {
  const style =
    environment === "production"
      ? "bg-navy-900 text-white border-navy-800"
      : "bg-slate-100 text-slate-700 border-slate-300";

  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium capitalize whitespace-nowrap ${style}`}
    >
      {environment}
    </span>
  );
}
