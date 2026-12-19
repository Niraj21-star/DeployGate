import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { extractErrorMessage } from "../services/api";

interface DemoAccount {
  label: string;
  role: "developer" | "reviewer";
  email: string;
  password: string;
}

function getConfiguredDemoAccounts(): DemoAccount[] {
  const accounts: DemoAccount[] = [];
  const devEmail = import.meta.env.VITE_DEMO_DEV_EMAIL?.trim();
  const devPassword = import.meta.env.VITE_DEMO_DEV_PASSWORD?.trim();
  const revEmail = import.meta.env.VITE_DEMO_REVIEWER_EMAIL?.trim();
  const revPassword = import.meta.env.VITE_DEMO_REVIEWER_PASSWORD?.trim();

  if (devEmail && devPassword) {
    accounts.push({
      label: "Demo Developer",
      role: "developer",
      email: devEmail,
      password: devPassword,
    });
  }
  if (revEmail && revPassword) {
    accounts.push({
      label: "Demo Reviewer",
      role: "reviewer",
      email: revEmail,
      password: revPassword,
    });
  }
  return accounts;
}

export function Login({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const isRegister = mode === "register";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const demoAccounts = getConfiguredDemoAccounts();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (isRegister) {
        await register(name.trim(), email.trim(), password);
      } else {
        await login(email.trim(), password);
      }
      navigate("/", { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemoAccount(account: DemoAccount) {
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-10">
      <div className="mx-auto w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-md bg-navy-900 px-3 py-1.5 text-white">
            <ShieldCheck className="h-5 w-5 text-cyan-400" />
            <span className="text-base font-semibold tracking-tight">
              DeployGate
            </span>
          </div>
          <h1 className="mt-4 text-xl font-semibold text-slate-900">
            {isRegister ? "Create developer account" : "Sign in to DeployGate"}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {isRegister
              ? "Public registration creates developer accounts only."
              : "Deterministic pre-deployment policy gate and audit ledger."}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-md border border-slate-300 border-l-4 border-l-navy-900 bg-slate-50 p-3 text-sm text-slate-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
              <span className="min-w-0 break-words">{error}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {isRegister && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-sm font-medium text-slate-700"
                >
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
                  placeholder="Alex Rivera"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-sm font-medium text-slate-700"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
                placeholder="you@company.com"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={isRegister ? 8 : 1}
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:outline-none focus:ring-1 focus:ring-cyan-600"
                placeholder={isRegister ? "Minimum 8 characters" : "Enter password"}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-cyan-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isRegister ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-4 text-center text-sm text-slate-600">
            {isRegister ? (
              <>
                Already have an account?{" "}
                <Link
                  to="/login"
                  className="font-medium text-cyan-800 hover:underline"
                >
                  Sign in
                </Link>
              </>
            ) : (
              <>
                Need a developer account?{" "}
                <Link
                  to="/register"
                  className="font-medium text-cyan-800 hover:underline"
                >
                  Register
                </Link>
              </>
            )}
          </p>
        </div>

        {!isRegister && (
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Demo credentials
            </h2>
            {demoAccounts.length > 0 ? (
              <div className="mt-3 space-y-3">
                {demoAccounts.map((acct) => (
                  <div
                    key={acct.role}
                    className="flex flex-col gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {acct.label}
                        </span>
                        <span className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                          {acct.role}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-slate-700">
                        {acct.email}
                      </p>
                      <p className="truncate font-mono text-slate-500">
                        {acct.password}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => fillDemoAccount(acct)}
                      className="shrink-0 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-cyan-600 hover:text-cyan-800"
                    >
                      Use account
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-600">
                Sign in with the seeded developer or reviewer credentials configured
                in <code className="font-mono text-slate-800">.env</code>. Set{" "}
                <code className="font-mono text-slate-800">VITE_DEMO_*</code>{" "}
                variables to display demo credentials on this screen.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
