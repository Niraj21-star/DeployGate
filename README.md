# DeployGate

DeployGate: deterministic pre-deployment policy gate, single-use execution permits, and a SHA-256 hash-chained audit ledger. MERN.

## Hero Screenshot

> **TODO:** Replace with a real screenshot of the `CONDITIONAL` deployment decision screen showing the verdict badge, reasons, required evidence form, and audit timeline together.

![DeployGate CONDITIONAL decision screen](docs/screenshots/hero.png)

## Links & Demo Credentials

- **Live demo:** `TODO: add deployed Render URL after Hour 13 deploy`
  - *Cold start note:* On the Render free tier, the web service spins down after inactivity and may take ~30–60 seconds to wake on the first request.
- **Demo video (2 min):** `TODO: add video URL after recording`
- **Public repository:** `TODO: add GitHub repository URL after pushing`

### Demo Accounts (configured via environment variables)

Run `npm run seed` (local) or `npm run seed:prod` (deployed Render shell) to create or update both demo accounts from your `.env` / Render environment variables. No passwords are hardcoded in the repository.

| Role | Email (default in `.env.example`) | Password |
| --- | --- | --- |
| `developer` | `developer@deploygate.local` | `TODO: fill deployed demo password or refer to SEED_DEV_PASSWORD` |
| `reviewer` | `reviewer@deploygate.local` | `TODO: fill deployed demo password or refer to SEED_REVIEWER_PASSWORD` |

## The Problem

Deployment approval is not binary. Treating every release as "deploy" or "block" ignores real-world risk trade-offs: a minor staging change needs no friction, a production release missing test evidence or staging soak time should pause until evidence is supplied, a major production release needs human sign-off, and an unpinned `:latest` production tag or a database migration without a rollback plan should be hard-blocked. DeployGate enforces those distinct outcomes on the server, gates execution behind single-use cryptographic permits, and records every event in a verifiable audit ledger.

## Key Capabilities

- **Role-based authentication:** Public registration creates `developer` accounts only; `reviewer` accounts are seeded. Auth uses HS256 JWTs stored in `HttpOnly`, `SameSite=Lax` cookies (`Secure` automatically enabled when `NODE_ENV=production`).
- **Deterministic policy engine:** Pure TypeScript function evaluating release manifests into `APPROVE`, `CONDITIONAL`, `ESCALATE`, or `BLOCK` with triggered rule codes, reasons, requirements, and an informational risk score (`0–100`).
- **Conditional evidence workflow:** Developers submit missing test evidence and/or staging soak minutes; the backend re-evaluates the full manifest. Test evidence is clearly labeled as user-submitted (not independently verified CI results).
- **Escalation review workflow:** Reviewers approve or reject `ESCALATE` deployments with a mandatory justification note (`403` for developers). Reviewer approval clears `ESCALATE` only and never bypasses outstanding conditional requirements or `BLOCK`.
- **Single-use HMAC execution permits:** Issued only when status is `ready` with zero outstanding requirements. Raw tokens are shown once, bound via SHA-256 `requestDigest` to the manifest + verdict + review state, expire in 15 minutes, and only `tokenHash` is persisted. Verification at `POST /api/permits/verify` consumes permits atomically with `findOneAndUpdate({ _id, consumedAt: null })`.
- **Controlled deployment simulator:** Gated strictly behind `POST /api/permits/verify`. Records timestamped simulated steps (`pull_image`, `run_migrations` when applicable, `start_service`, `health_check`) without touching real infrastructure.
- **Tamper-evident global audit ledger:** Single monotonically sequenced SHA-256 hash chain (`audit_events`) starting from 64 zeros. Append-only API and Mongoose mutation hooks; `GET /api/audit/verify` recomputes the entire chain from genesis.
- **Real metrics dashboard:** Counts by verdict and status computed live via MongoDB aggregation on `GET /api/metrics`.
- **Strict input validation:** Every route uses Zod `.strict()` schemas; clients can never supply `verdict`, `riskScore`, `status`, `role`, or audit fields.

## Architecture

```text
+-----------------------------------------------------------------------+
|  Browser (React + TypeScript + Vite + Tailwind + Lucide)              |
|  Login/Register · Dashboard · New Deployment · Decision · Audit       |
+----------------------------------+------------------------------------+
                                   | Same-origin HTTP/JSON + HttpOnly JWT
                                   v
+-----------------------------------------------------------------------+
|  Express API Server (Node.js + TypeScript)                            |
|  requestLogger -> cors -> json -> cookieParser -> Zod validate        |
|  auth / role middleware -> controllers -> errorHandler                |
|                                                                       |
|  Pure Services (zero Express/Mongoose imports):                       |
|    - policyEngine.ts    (manifest + config -> verdict, score, rules)  |
|    - permitService.ts   (digest, HMAC-SHA256 sign/verify, expiry)     |
|    - auditService.ts    (canonical JSON, SHA-256 chain verify)        |
|                                                                       |
|  Persistence & Simulator:                                             |
|    - auditStore.ts      (atomic sequence retry on 11000, append-only) |
|    - executionService.ts (controlled simulator steps)                 |
+----------------------------------+------------------------------------+
                                   | Mongoose
                                   v
+-----------------------------------------------------------------------+
|  MongoDB (4 collections only — no counters or policies collection)    |
|    1. users                (roles: developer | reviewer)              |
|    2. deployment_requests  (indexes: createdAt desc, status)          |
|    3. execution_permits    (unique tokenHash, deploymentId+createdAt) |
|    4. audit_events         (unique sequence, deploymentId+sequence)   |
+-----------------------------------------------------------------------+

  CI / Pipeline Verify Call (no browser cookie required):
  POST /api/permits/verify { token }
    1. HMAC signature valid
    2. Not expired (token & DB)
    3. Permit exists & tokenHash matches
    4. Not consumed
    5. Request digest matches current manifest + verdict + review state
    6. Deployment status is "ready" & policy state clear
    -> Atomic findOneAndUpdate(consumedAt: null) -> simulator runs
```

In production, Express serves the built React bundle from `client/dist` on the same origin and routes unknown `/api/*` paths to JSON `404`.

## Policy Rules Table

Precedence order: **`BLOCK` > `ESCALATE` > `CONDITIONAL` > `APPROVE`**. All matching rules are collected into `triggeredRules`, `reasons`, and `requirements` regardless of which verdict wins.

| Rule Code | Condition | Verdict | Requirement Added |
| --- | --- | --- | --- |
| `PROD_LATEST_TAG` | `environment === "production"` and `imageTag` is `"latest"` or ends with `":latest"` (trimmed, case-insensitive) | `BLOCK` | — |
| `MIGRATION_WITHOUT_ROLLBACK` | `hasDbMigration === true` and `hasRollbackPlan === false` | `BLOCK` | — |
| `PROD_MAJOR_CHANGE` | `environment === "production"` and `changeType === "major"` | `ESCALATE` | — |
| `LARGE_DIFF` | `locChanged > 500` | `ESCALATE` | — |
| `MISSING_TEST_EVIDENCE` | `testsPassed === false` | `CONDITIONAL` | `test_evidence` |
| `INSUFFICIENT_SOAK` | `environment === "production"` and `stagingSoakMinutes < 30` | `CONDITIONAL` | `staging_soak` |
| *(none matched)* | No rules triggered | `APPROVE` | — |

### Informational Risk Score (0–100, capped at 100)

The verdict comes strictly from the rule table above, never from the score:
`production` (+25), `major` (+20), `locChanged > 500` (+20) else `> 200` (+10), `hasDbMigration` (+15), migration without rollback (+20), production `:latest` tag (+20), tests not passed (+15), production staging soak `< 30` min (+10).

## How Code0 Was Used

Source of truth: [docs/code0-usage.md](docs/code0-usage.md).

> **TODO:** Complete the 5 Code0 (`frigga.code0`) activity logs and screenshots in [docs/code0-usage.md](docs/code0-usage.md), then summarize them here. No Code0 usage has been fabricated.

- Activity 1: `TODO — see docs/code0-usage.md`
- Activity 2: `TODO — see docs/code0-usage.md`
- Activity 3: `TODO — see docs/code0-usage.md`
- Activity 4: `TODO — see docs/code0-usage.md`
- Activity 5: `TODO — see docs/code0-usage.md`
- AI mistake caught and corrected: `TODO — see docs/code0-usage.md`

## Testing

Run the full automated suite (Vitest + Supertest against an isolated `mongodb-memory-server` database):

```bash
npm test
```

19 tests across 4 files:

- `tests/policyEngine.test.ts` (7 unit tests): all 4 verdicts (`APPROVE`, `CONDITIONAL`, `ESCALATE`, `BLOCK`), risk score cap at 100, `BLOCK > ESCALATE > CONDITIONAL` precedence with full rule/requirement collection, boundary conditions (`locChanged === 500`, `stagingSoakMinutes === 30`, staging `:latest`, staging migration without rollback).
- `tests/deployments.test.ts` (5 integration tests): `401` unauthenticated, `400` validation & client-supplied `verdict`/`riskScore`/`status` rejection, `403` role enforcement (`developer` calling `/review`, `reviewer` calling `/evidence`) & developer-only registration, conditional evidence resolution to `ready`, reviewer approval unable to bypass outstanding conditional requirements, terminal `BLOCK` and reviewer-rejected states.
- `tests/permits.test.ts` (5 integration tests): hashed permit issuance & single-use cookie-free execution, replay rejection & concurrent double-execution atomicity, expired permit (`PERMIT_EXPIRED`), digest mismatch after post-issuance modification (`PERMIT_DIGEST_MISMATCH`), tampered signature (`PERMIT_INVALID_SIGNATURE`) & blocked permit refusal.
- `tests/audit.test.ts` (2 integration tests): full-lifecycle audit chain verification, pagination, real `/api/metrics` aggregation counts, and direct test-DB tamper detection reporting the exact `brokenAtSequence`.

Tamper detection tests run strictly against the isolated test database, never demo or production records.

## Setup

### Prerequisites

- Node.js `>= 20` (tested locally on Node `v26.13.1`, npm `11.20.0`)
- MongoDB (local install, Docker `mongo:7`, or MongoDB Atlas free tier)

### Environment Variables

Copy [.env.example](.env.example) to `.env` and fill in real values (never commit `.env`):

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | Yes | `development` locally, `production` on Render |
| `PORT` | Yes | Server listen port (`4000` locally; injected automatically by Render) |
| `MONGODB_URI` | Yes | MongoDB connection string (local or MongoDB Atlas SRV URI) |
| `JWT_SECRET` | Yes | Random secret (`>= 16` chars, recommend 64 hex chars) for HS256 auth cookies |
| `JWT_EXPIRES_IN` | No | Auth cookie/JWT TTL (default `24h`) |
| `PERMIT_SECRET` | Yes | Separate random secret (`>= 16` chars) for HMAC-SHA256 execution permits |
| `PUBLIC_BASE_URL` | No | Base URL used in copyable permit `curl` commands (auto-uses `RENDER_EXTERNAL_URL` on Render) |
| `CORS_ORIGIN` | No | Allowed dev origin (default `http://localhost:5173`; same-origin in production) |
| `COOKIE_SECURE` | No | Defaults to `true` when `NODE_ENV=production`. Set `false` **only** for local HTTP production-mode smoke tests |
| `SIMULATOR_STEP_DELAY_MS` | No | Delay between simulated execution steps in ms (default `400`, `0` in tests) |
| `SEED_DEV_EMAIL`, `SEED_DEV_PASSWORD`, `SEED_DEV_NAME` | For seed | Developer demo account credentials |
| `SEED_REVIEWER_EMAIL`, `SEED_REVIEWER_PASSWORD`, `SEED_REVIEWER_NAME` | For seed | Reviewer demo account credentials |
| `VITE_DEMO_DEV_EMAIL`, `VITE_DEMO_DEV_PASSWORD`, `VITE_DEMO_REVIEWER_EMAIL`, `VITE_DEMO_REVIEWER_PASSWORD` | No | Optional build-time variables to display demo credentials on `/login` |

Generate strong secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Local Development (from a clean clone)

```bash
git clone <YOUR_REPO_URL>
cd frigga
cp .env.example .env
# Edit .env with MONGODB_URI, generated JWT_SECRET / PERMIT_SECRET, and demo seed passwords

npm install
npm run seed

# Terminal 1: Express API on http://localhost:4000
npm run dev:server

# Terminal 2: Vite React app on http://localhost:5173 (proxies /api -> :4000)
npm run dev:client
```

### Local Production Build (single origin)

```bash
npm install
npm run build
npm run seed:prod
npm run start
# Open http://localhost:4000 (for local HTTP cookie testing with curl, set COOKIE_SECURE=false)
```

### Deploy to Render + MongoDB Atlas

The repo includes a [render.yaml](render.yaml) Blueprint for a single web service serving both the API and the built React frontend from the same origin:

1. Create a free **MongoDB Atlas** cluster, database user, and network access rule (allow Render egress or `0.0.0.0/0` for demo free tier), then copy the connection string (`MONGODB_URI`).
2. Create a new **Render Web Service** (from Blueprint `render.yaml` or manually):
   - **Build command:** `npm install --include=dev && npm run build`
   - **Start command:** `npm run start`
   - **Health check path:** `/api/health`
   - **Environment variables:** `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `PERMIT_SECRET`, `SIMULATOR_STEP_DELAY_MS=400`, `SEED_DEV_EMAIL`, `SEED_DEV_PASSWORD`, `SEED_REVIEWER_EMAIL`, `SEED_REVIEWER_PASSWORD` (and optional `VITE_DEMO_*` variables — redeploy after setting `VITE_DEMO_*` since Vite embeds them at build time). `PORT` is injected automatically by Render.
3. After the first successful deploy, open the Render **Shell** and seed both demo accounts against Atlas:
   ```bash
   npm run seed:prod
   ```
4. Verify `GET https://<your-service>.onrender.com/api/health`, log in as both demo roles, run one conditional/escalated lifecycle end to end, and verify the audit chain on `/audit`.

## Design Decisions

- **Deterministic policy engine over an LLM:** Authorization gates must be reproducible, explainable, fast, and unit-testable. Given the same manifest and config, `evaluatePolicy` always returns the exact same verdict, rules, requirements, and risk score with zero external calls or non-determinism.
- **Backend enforcement over disabled buttons:** UI controls reflect permissions for UX only. Every role check (`403`), schema restriction (`400`), terminal-state guard (`409`), review-cannot-bypass-conditions invariant, and permit verification gate (`401`/`409`) is enforced server-side. Execution without a valid permit is impossible via the API.
- **Single-use, digest-bound HMAC permits:** Tokens are bound to a SHA-256 digest of the canonical manifest + verdict + review state, expire in 15 minutes, store only `tokenHash` in MongoDB, and consume atomically via `findOneAndUpdate({ _id, consumedAt: null })` so concurrent replays cannot double-execute.
- **Global SHA-256 hash chain:** One global monotonically sequenced chain (`audit_events`) links every lifecycle action from genesis (64 zeros) using a unique index on `sequence` with collision retry — no extra counter collection required and works on standalone MongoDB and Atlas alike.
- **Same-origin deployment:** Express serves `client/dist` alongside `/api/*`, avoiding cross-origin cookie/CORS issues for `HttpOnly` JWT sessions.

## Limitations

- **Simulator, not real infrastructure:** Deployment execution is a controlled simulator that writes timestamped steps (`pull_image`, `run_migrations`, `start_service`, `health_check`). It does not call Kubernetes, AWS, Docker, or any cloud provider.
- **Test evidence is user-submitted:** The `testsPassed` flag and `stagingSoakMinutes` evidence submissions are self-reported by the developer and labeled as such in the UI and audit log; they are not independently verified CI results.
- **Audit chain is tamper-evident, not tamper-proof:** The global SHA-256 chain detects modification, reordering, or deletion of historical entries relative to the chain linkage, but it is **not** tamper-proof against a privileged database administrator who modifies documents and recomputes the entire chain from genesis.
- **No external notifications or policy editor:** Rules are versioned in code (`server/src/services/policyEngine.ts`), and there are no email, Slack, webhook, or multi-org features.

## Future Work

- **CI/CD pipeline integration:** Wire GitHub Actions or GitLab CI directly to `POST /api/permits/verify` and ingest signed test/soak attestations instead of user-submitted flags.
- **Independently anchored audit checkpoints:** Periodically publish the tip sequence and SHA-256 hash to an external append-only store or transparency log to protect against full-chain database rewrites.
- **Policy config versioning:** Track immutable policy config versions alongside deployment evaluations so historical decisions remain auditable across threshold updates.
