import type {
  AuditEvent,
  AuditVerifyResult,
  DeploymentRequest,
  DeploymentStatus,
  FieldError,
  IssuePermitResponse,
  ManifestInput,
  MetricsResponse,
  Pagination,
  PolicyDecision,
  User,
  VerifyPermitResponse,
} from "../types";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly fields: FieldError[];
  public readonly requestId?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    fields?: FieldError[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.status = params.status;
    this.code = params.code;
    this.fields = params.fields ?? [];
    this.requestId = params.requestId;
  }
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
}

async function requestJson<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      credentials: "include",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Unable to reach the DeployGate API server.",
    });
  }

  const contentType = response.headers.get("content-type") ?? "";
  let parsed: unknown = null;
  if (contentType.includes("application/json")) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errObj =
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof (parsed as { error?: unknown }).error === "object"
        ? ((parsed as { error: Record<string, unknown> }).error ?? {})
        : {};

    const code =
      typeof errObj.code === "string" ? errObj.code : `HTTP_${response.status}`;
    const message =
      typeof errObj.message === "string"
        ? errObj.message
        : `Request failed with status ${response.status}.`;
    const fields = Array.isArray(errObj.fields)
      ? errObj.fields.filter(
          (f): f is FieldError =>
            typeof f === "object" &&
            f !== null &&
            typeof (f as FieldError).field === "string" &&
            typeof (f as FieldError).message === "string"
        )
      : [];
    const requestId =
      typeof errObj.requestId === "string" ? errObj.requestId : undefined;

    throw new ApiError({
      status: response.status,
      code,
      message,
      fields,
      requestId,
    });
  }

  return parsed as T;
}

export function extractErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.fields.length > 0) {
      const details = err.fields.map((f) => `${f.field}: ${f.message}`).join("; ");
      return `${err.message} (${details})`;
    }
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "An unexpected error occurred.";
}

export const api = {
  auth: {
    register(body: { name: string; email: string; password: string }) {
      return requestJson<{ user: User }>("/api/auth/register", {
        method: "POST",
        body,
      });
    },
    login(body: { email: string; password: string }) {
      return requestJson<{ user: User }>("/api/auth/login", {
        method: "POST",
        body,
      });
    },
    logout() {
      return requestJson<{ ok: boolean }>("/api/auth/logout", {
        method: "POST",
      });
    },
    me() {
      return requestJson<{ user: User }>("/api/auth/me");
    },
  },
  deployments: {
    list(status?: DeploymentStatus) {
      const query = status ? `?status=${encodeURIComponent(status)}` : "";
      return requestJson<{ deployments: DeploymentRequest[] }>(
        `/api/deployments${query}`
      );
    },
    get(id: string) {
      return requestJson<{
        deployment: DeploymentRequest;
        auditEvents: AuditEvent[];
      }>(`/api/deployments/${encodeURIComponent(id)}`);
    },
    create(manifest: ManifestInput) {
      return requestJson<{
        deployment: DeploymentRequest;
        decision: PolicyDecision;
      }>("/api/deployments", {
        method: "POST",
        body: manifest,
      });
    },
    submitEvidence(
      id: string,
      evidence: { testsPassed?: boolean; stagingSoakMinutes?: number }
    ) {
      return requestJson<{
        deployment: DeploymentRequest;
        decision: PolicyDecision;
      }>(`/api/deployments/${encodeURIComponent(id)}/evidence`, {
        method: "POST",
        body: evidence,
      });
    },
    review(
      id: string,
      body: { decision: "approve" | "reject"; note: string }
    ) {
      return requestJson<{ deployment: DeploymentRequest }>(
        `/api/deployments/${encodeURIComponent(id)}/review`,
        {
          method: "POST",
          body,
        }
      );
    },
    issuePermit(id: string) {
      return requestJson<IssuePermitResponse>(
        `/api/deployments/${encodeURIComponent(id)}/permit`,
        { method: "POST" }
      );
    },
  },
  permits: {
    verify(token: string) {
      return requestJson<VerifyPermitResponse>("/api/permits/verify", {
        method: "POST",
        body: { token },
      });
    },
  },
  audit: {
    list(page = 1, limit = 25) {
      return requestJson<{ events: AuditEvent[]; pagination: Pagination }>(
        `/api/audit?page=${page}&limit=${limit}`
      );
    },
    verify() {
      return requestJson<AuditVerifyResult>("/api/audit/verify");
    },
  },
  metrics: {
    get() {
      return requestJson<MetricsResponse>("/api/metrics");
    },
  },
};
