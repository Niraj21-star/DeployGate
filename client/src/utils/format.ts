export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function truncateHash(hash: string, prefix = 10, suffix = 6): string {
  if (!hash) return "—";
  if (hash.length <= prefix + suffix + 3) return hash;
  return `${hash.slice(0, prefix)}…${hash.slice(-suffix)}`;
}

export function formatRequirementLabel(req: string): string {
  if (req === "test_evidence") return "Test evidence";
  if (req === "staging_soak") return "Staging soak (30+ min)";
  return req.replace(/_/g, " ");
}

export function formatStepName(name: string): string {
  return name.replace(/_/g, " ");
}
