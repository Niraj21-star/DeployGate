import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Loader2, Send } from "lucide-react";
import { ApiError, api, extractErrorMessage } from "../services/api";
import type { ChangeType, Environment, ManifestInput } from "../types";

interface PresetDefinition {
  id: string;
  label: string;
  description: string;
  manifest: ManifestInput;
}

const PRESETS: PresetDefinition[] = [
  {
    id: "safe-staging",
    label: "Safe staging",
    description: "Minor staging change, pinned tag, tests passed",
    manifest: {
      service: "catalog-api",
      version: "1.2.4",
      environment: "staging",
      changeType: "minor",
      imageTag: "ghcr.io/frigga/catalog-api:1.2.4",
      locChanged: 85,
      hasDbMigration: false,
      hasRollbackPlan: true,
      stagingSoakMinutes: 45,
      testsPassed: true,
    },
  },
  {
    id: "risky-production",
    label: "Risky production",
    description: "Major prod release, large diff, missing evidence & soak",
    manifest: {
      service: "payments-api",
      version: "3.0.0",
      environment: "production",
      changeType: "major",
      imageTag: "ghcr.io/frigga/payments-api:3.0.0",
      locChanged: 620,
      hasDbMigration: true,
      hasRollbackPlan: true,
      stagingSoakMinutes: 10,
      testsPassed: false,
    },
  },
  {
    id: "blocked-violation",
    label: "Blocked violation",
    description: "Prod :latest image tag plus migration without rollback",
    manifest: {
      service: "billing-api",
      version: "2.0.0",
      environment: "production",
      changeType: "minor",
      imageTag: "ghcr.io/frigga/billing-api:latest",
      locChanged: 110,
      hasDbMigration: true,
      hasRollbackPlan: false,
      stagingSoakMinutes: 60,
      testsPassed: true,
    },
  },
];

const INITIAL_MANIFEST: ManifestInput = {
  service: "",
  version: "",
  environment: "staging",
  changeType: "minor",
  imageTag: "",
  locChanged: 0,
  hasDbMigration: false,
  hasRollbackPlan: false,
  stagingSoakMinutes: 0,
  testsPassed: false,
};

export function NewDeployment() {
  const navigate = useNavigate();
  const [form, setForm] = useState<ManifestInput>(INITIAL_MANIFEST);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function applyPreset(preset: PresetDefinition) {
    setForm({ ...preset.manifest });
    setActivePreset(preset.id);
    setError(null);
    setFieldErrors({});
  }

  function updateField<K extends keyof ManifestInput>(
    key: K,
    value: ManifestInput[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setActivePreset(null);
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      // Submit manifest to backend; the server computes verdict, risk score, and status.
      const res = await api.deployments.create({
        ...form,
        service: form.service.trim(),
        version: form.version.trim(),
        imageTag: form.imageTag.trim(),
        locChanged: Number(form.locChanged),
        stagingSoakMinutes: Number(form.stagingSoakMinutes),
      });
      navigate(`/deployments/${res.deployment.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.fields.length > 0) {
        const mapped: Record<string, string> = {};
        for (const f of err.fields) {
          if (!mapped[f.field]) {
            mapped[f.field] = f.message;
          }
        }
        setFieldErrors(mapped);
        setError(err.message);
      } else {
        setError(extractErrorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-cyan-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          New deployment
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Submit a release manifest. The backend policy engine computes the verdict,
          risk score, and required checks.
        </p>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Manifest presets
          </h2>
          <p className="text-xs text-slate-500">
            Fills the form fields only — evaluation happens on submit.
          </p>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {PRESETS.map((preset) => {
            const selected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`rounded-md border p-3 text-left transition-colors ${
                  selected
                    ? "border-cyan-600 bg-cyan-50/70"
                    : "border-slate-200 bg-slate-50 hover:border-slate-400"
                }`}
              >
                <p className="text-sm font-semibold text-slate-900">
                  {preset.label}
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 space-y-6"
      >
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-slate-300 border-l-4 border-l-navy-900 bg-slate-50 p-3 text-sm text-slate-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="dep-service"
              className="block text-sm font-medium text-slate-700"
            >
              Service name
            </label>
            <input
              id="dep-service"
              type="text"
              required
              value={form.service}
              onChange={(e) => updateField("service", e.target.value)}
              placeholder="orders-api"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            />
            {fieldErrors.service && (
              <p className="mt-1 text-xs text-slate-800 font-medium">
                {fieldErrors.service}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="dep-version"
              className="block text-sm font-medium text-slate-700"
            >
              Version
            </label>
            <input
              id="dep-version"
              type="text"
              required
              value={form.version}
              onChange={(e) => updateField("version", e.target.value)}
              placeholder="1.4.2"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            />
            {fieldErrors.version && (
              <p className="mt-1 text-xs text-slate-800 font-medium">
                {fieldErrors.version}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="dep-environment"
              className="block text-sm font-medium text-slate-700"
            >
              Environment
            </label>
            <select
              id="dep-environment"
              value={form.environment}
              onChange={(e) =>
                updateField("environment", e.target.value as Environment)
              }
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            >
              <option value="staging">staging</option>
              <option value="production">production</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="dep-change-type"
              className="block text-sm font-medium text-slate-700"
            >
              Change type
            </label>
            <select
              id="dep-change-type"
              value={form.changeType}
              onChange={(e) =>
                updateField("changeType", e.target.value as ChangeType)
              }
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            >
              <option value="minor">minor</option>
              <option value="major">major</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="dep-image-tag"
              className="block text-sm font-medium text-slate-700"
            >
              Container image tag
            </label>
            <input
              id="dep-image-tag"
              type="text"
              required
              value={form.imageTag}
              onChange={(e) => updateField("imageTag", e.target.value)}
              placeholder="ghcr.io/frigga/orders-api:1.4.2"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            />
            {fieldErrors.imageTag && (
              <p className="mt-1 text-xs text-slate-800 font-medium">
                {fieldErrors.imageTag}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="dep-loc"
              className="block text-sm font-medium text-slate-700"
            >
              Lines of code changed
            </label>
            <input
              id="dep-loc"
              type="number"
              required
              min={0}
              step={1}
              value={form.locChanged}
              onChange={(e) =>
                updateField("locChanged", Number(e.target.value))
              }
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 tabular-nums text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            />
            {fieldErrors.locChanged && (
              <p className="mt-1 text-xs text-slate-800 font-medium">
                {fieldErrors.locChanged}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="dep-soak"
              className="block text-sm font-medium text-slate-700"
            >
              Staging soak minutes
            </label>
            <input
              id="dep-soak"
              type="number"
              required
              min={0}
              step={1}
              value={form.stagingSoakMinutes}
              onChange={(e) =>
                updateField("stagingSoakMinutes", Number(e.target.value))
              }
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 tabular-nums text-sm text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
            />
            {fieldErrors.stagingSoakMinutes && (
              <p className="mt-1 text-xs text-slate-800 font-medium">
                {fieldErrors.stagingSoakMinutes}
              </p>
            )}
          </div>
        </div>

        <fieldset className="space-y-3 border-t border-slate-200 pt-5">
          <legend className="text-sm font-semibold text-slate-900">
            Release safety declarations
          </legend>

          <label className="flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 cursor-pointer hover:border-slate-300">
            <input
              type="checkbox"
              checked={form.hasDbMigration}
              onChange={(e) => updateField("hasDbMigration", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
            />
            <div>
              <span className="block text-sm font-medium text-slate-900">
                Includes database migration
              </span>
              <span className="block text-xs text-slate-600">
                Schema or data migration scripts run during deployment.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 cursor-pointer hover:border-slate-300">
            <input
              type="checkbox"
              checked={form.hasRollbackPlan}
              onChange={(e) => updateField("hasRollbackPlan", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
            />
            <div>
              <span className="block text-sm font-medium text-slate-900">
                Rollback plan documented
              </span>
              <span className="block text-xs text-slate-600">
                Revert steps and down-migration or recovery procedure are ready.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 rounded-md border border-slate-200 bg-slate-50 p-3 cursor-pointer hover:border-slate-300">
            <input
              type="checkbox"
              checked={form.testsPassed}
              onChange={(e) => updateField("testsPassed", e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
            />
            <div>
              <span className="block text-sm font-medium text-slate-900">
                Tests passed
              </span>
              <span className="block text-xs text-slate-600">
                User-submitted test evidence (not independently verified CI results).
              </span>
            </div>
          </label>
        </fieldset>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-end">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-cyan-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Evaluate deployment
          </button>
        </div>
      </form>
    </div>
  );
}
