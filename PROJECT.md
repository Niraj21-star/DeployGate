# DeployGate: Project Specification

This file is the source of truth for the build. Read it fully before writing
any code. Scope is locked. Do not add features that are not listed here.

## What this is

DeployGate is a pre-deployment policy gate, built as a MERN application for a
hiring assignment at Frigga Cloud, a DevOps company. An engineer submits a
release manifest. A deterministic policy engine evaluates it and returns one
of four verdicts with reasons and a risk score. Only an approved deployment
receives a single-use execution permit, and only a valid permit can trigger
the deployment simulator. Every decision is recorded in a SHA-256
hash-chained audit log that anyone can verify from inside the app.

One-line pitch for the README hero:
"DeployGate: deterministic pre-deployment policy gate, single-use execution
permits, and a SHA-256 hash-chained audit ledger. MERN."

The story the reviewer must remember: "I submitted a risky production
deployment, the system required evidence before allowing execution, and I
could verify the decision history had not been altered."

## Users and roles

- Developer: submits release manifests, resolves conditional requirements by
  submitting evidence, executes with a permit.
- Reviewer: approves or rejects escalated deployments with a mandatory
  justification note.
- Public registration creates developer accounts only. Seed one developer demo
  account and one reviewer demo account, and print the credentials in the
  README so the reviewer can log in without setup.

## Scope

In scope, and nothing else:

- Auth with roles, JWT in HttpOnly cookies.
- Release manifest submission and deterministic policy evaluation.
- Four verdicts with reasons, triggered rules, and risk score 0 to 100.
- Conditional workflow: submit evidence, backend re-evaluates.
- Escalation workflow: reviewer approve or reject with note.
- Single-use HMAC execution permits and a CI verify endpoint.
- Deployment simulator execution, gated by permit.
- Hash-chained audit log with verify endpoint and ledger screen.
- Dashboard with counts computed from real data.
- 15 to 20 automated tests.
- Deployment to a public URL.

Explicitly out of scope. Do not build these even if they seem easy:

- Real cloud, Kubernetes, AWS, or GitHub Actions integration.
- A policies collection, rule editor, or rule toggle screen. Rules are code,
  thresholds are constants in one config object.
- Charts, animations beyond basic transitions, dashboard customization.
- Chatbot or any LLM feature. The policy engine is deterministic on purpose.
- Multi-organization support, billing, teams, invitations.
- Email, Slack, or webhook notifications.

## Stack

- Frontend: React + TypeScript + Vite + Tailwind CSS + Lucide icons.
- Backend: Node.js + Express (TypeScript), Mongoose, Zod validation.
- Database: MongoDB. Local via docker or local install for development,
  MongoDB Atlas for deployment.
- Auth: JWT in HttpOnly cookies, passwords hashed with bcrypt or argon2.
- Tests: Vitest + Supertest.
- Deployment: single Render web service. Express serves the built React
  frontend from the same origin. MongoDB Atlas free tier.
- Logging: structured console logs with request id, route, status, duration.

## Repository structure

```
deploygate/
  client/
    src/
      components/
      pages/        Dashboard.tsx, NewDeployment.tsx,
                    DeploymentDetail.tsx, AuditLedger.tsx, Login.tsx
      services/     api.ts
      types.ts
    package.json
  server/
    src/
      controllers/
      models/       User.ts, DeploymentRequest.ts,
                    ExecutionPermit.ts, AuditEvent.ts
      routes/       auth.ts, deployments.ts, permits.ts, audit.ts
      middleware/   auth.ts, validate.ts, errorHandler.ts
      services/     policyEngine.ts, permitService.ts,
                    auditService.ts, executionService.ts
      schemas/      zod schemas per route
      app.ts
      index.ts
    package.json
  tests/            policyEngine, deployments, permits, audit
  docs/
    screenshots/
    code0-usage.md
  .env.example
  README.md
  package.json      root scripts: dev, build, test, start
```

The policy engine, permit service, and audit service must be pure modules
with no Express or Mongoose imports where avoidable. The policy engine takes
a manifest plus config and returns a decision object. This is what makes it
unit-testable and it is a deliberate architecture point for the README.

## Data model

Four collections. No more.

### users

```
{ _id, name, email (unique), passwordHash,
  role: "developer" | "reviewer", createdAt }
```

### deployment_requests

```
{ _id,
  service: string,
  version: string,
  environment: "staging" | "production",
  changeType: "minor" | "major",
  imageTag: string,
  locChanged: number,
  hasDbMigration: boolean,
  hasRollbackPlan: boolean,
  stagingSoakMinutes: number,
  testsPassed: boolean,
  requestedBy: ObjectId,
  verdict: "APPROVE" | "CONDITIONAL" | "ESCALATE" | "BLOCK",
  riskScore: number,              // 0 to 100
  reasons: string[],
  triggeredRules: string[],       // rule codes, e.g. "PROD_LATEST_TAG"
  requirements: string[],         // e.g. ["test_evidence", "staging_soak"]
  status: "pending" | "ready" | "blocked" | "executed",
  reviewedBy: ObjectId | null,
  reviewNote: string | null,
  createdAt, updatedAt }
```

Indexes: createdAt descending, status.
Status meaning: pending = waiting on evidence or review, ready = eligible
for permit, blocked = verdict BLOCK or reviewer rejected, executed = permit
consumed and simulator ran.

Test evidence is user-submitted evidence, not independently verified CI
results. Label it that way in the UI and README.

### execution_permits

```
{ _id,
  deploymentId: ObjectId,
  issuedTo: ObjectId,
  requestDigest: string,    // SHA-256 of canonical manifest + verdict state
  tokenHash: string,        // hash of the permit token, never store raw token
  expiresAt: Date,          // issue time + 15 minutes
  consumedAt: Date | null,
  createdAt }
```

### audit_events

```
{ _id,
  sequence: number,         // global, monotonically increasing, unique
  deploymentId: ObjectId | null,
  actorId: ObjectId,
  actorRole: string,
  eventType: string,        // see event list below
  payload: object,          // small, human-readable summary fields only
  previousHash: string,
  hash: string,
  createdAt }
```

One global chain, not per-deployment. Sequence is assigned atomically.
Hash input: previousHash + sequence + eventType + deploymentId + actorId +
canonical JSON of payload + createdAt ISO string. Genesis previousHash is
64 zeros.

Event types: deployment.submitted, policy.evaluated, evidence.submitted,
review.approved, review.rejected, permit.issued, permit.rejected,
deployment.executed.

## Policy engine: exact rules

Input manifest fields as in deployment_requests. Output:

```
{ verdict, riskScore, reasons: string[],
  triggeredRules: string[], requirements: string[],
  policyVersion: "1.0" }
```

Rules, evaluated in precedence order BLOCK, then ESCALATE, then CONDITIONAL,
then APPROVE. All matching rules are collected into triggeredRules and
reasons, but the verdict is the highest-precedence match.

BLOCK rules:
- PROD_LATEST_TAG: environment is production and imageTag is "latest" or
  ends with ":latest". Reason: "Production deployments must use a pinned
  image tag."
- MIGRATION_WITHOUT_ROLLBACK: hasDbMigration is true and hasRollbackPlan is
  false. Reason: "Database migration without a rollback plan."

ESCALATE rules:
- PROD_MAJOR_CHANGE: environment is production and changeType is "major".
  Reason: "Major production change requires reviewer approval."
- LARGE_DIFF: locChanged greater than 500. Reason: "Diff over 500 lines
  requires reviewer approval."

CONDITIONAL rules:
- MISSING_TEST_EVIDENCE: testsPassed is false. Requirement: "test_evidence".
  Reason: "Required test evidence is missing."
- INSUFFICIENT_SOAK: environment is production and stagingSoakMinutes less
  than 30. Requirement: "staging_soak". Reason: "Production release needs at
  least 30 minutes of staging soak."

APPROVE: no rule matched. Reason: "Within policy."

Risk score, deterministic, capped at 100:
- production environment: +25
- major change: +20
- locChanged over 500: +20, over 200: +10
- DB migration: +15
- no rollback plan with migration: +20
- unpinned latest tag in production: +20
- tests not passed: +15
- staging soak under 30 in production: +10
Score is informational. The verdict comes from rules, never from the score.

Re-evaluation rules:
- Evidence submission updates testsPassed and/or stagingSoakMinutes on the
  request, then the engine runs again on the full manifest.
- Reviewer approval clears ESCALATE only. If CONDITIONAL requirements are
  still outstanding, the request stays pending with those requirements. A
  reviewer can never bypass a condition or a block.
- BLOCK is terminal for that request. The fix is a new submission. Say so in
  the UI.
- A permit can be issued only when the current verdict state is clear:
  verdict APPROVE, or ESCALATE with reviewer approval recorded, and zero
  outstanding requirements, and status ready.

## Permit design

- Token format: base64url(payload).base64url(HMAC-SHA256(payload, secret)).
  Payload: permitId, deploymentId, requestDigest, issuedTo, expiresAt.
- Secret from environment variable PERMIT_SECRET. Never commit a real one.
  .env.example shows a placeholder.
- requestDigest: SHA-256 of canonical JSON of the manifest fields plus
  verdict plus review state. If the request changes after issuance, the
  digest no longer matches and verification fails.
- Store only tokenHash in the database.
- Verification, in order: signature valid, not expired, permit exists,
  not consumed, digest matches current request, request status is ready.
  Any failure returns a specific error code and writes a permit.rejected
  audit event. Success marks consumedAt atomically, sets request status
  executed, runs the simulator, writes deployment.executed.
- Atomic consumption: findOneAndUpdate with consumedAt null condition, so a
  replayed token can never execute twice, even concurrently.

## Deployment simulator

Execution is a controlled simulator, and the README says so plainly. It
records execution steps with timestamps (pull image, run migrations if any,
start service, health check passed) over a few seconds, stored on the
request or returned in the response and shown in the UI timeline. It does
not touch real infrastructure. The gate around it is real: without a valid
permit the endpoint refuses, and that refusal is tested.

## API routes

Auth:
- POST /api/auth/register: developer account only. 201.
- POST /api/auth/login. Sets HttpOnly cookie.
- POST /api/auth/logout.
- GET /api/auth/me.

Deployments:
- POST /api/deployments: create manifest, evaluate, audit, return decision.
- GET /api/deployments: list, newest first, optional status filter.
- GET /api/deployments/:id: detail with audit events for this request.
- POST /api/deployments/:id/evidence: developer submits evidence fields,
  backend re-evaluates, audit.
- POST /api/deployments/:id/review: reviewer only, body { decision:
  "approve" | "reject", note: string required }. 403 for developers.
- POST /api/deployments/:id/permit: issue permit if eligible, return token
  once plus the curl command for the verify endpoint.

Permits:
- POST /api/permits/verify: the CI endpoint. Body { token }. Executes the
  simulator on success. This is the endpoint a real pipeline would call.

Audit and system:
- GET /api/audit: events, newest first, paginated.
- GET /api/audit/verify: recompute full chain. Returns
  { valid, totalEntries, brokenAtSequence }.
- GET /api/metrics: counts by verdict and status, computed from real data.
- GET /api/health: status, database connection, version.

Every route validates input with Zod. Invalid body returns 400 with field
errors. Unauthenticated returns 401. Wrong role returns 403. No endpoint
lets a client set verdict, riskScore, status, or audit fields directly.
Those are server-computed only. This is a security rule, not a preference.

## Screens

Four screens plus login. Mobile usable, desktop first for the demo.

1. Dashboard (/): counts by verdict and status from /api/metrics, recent
   requests table (service, version, environment, verdict badge, risk score,
   status, time), New deployment button. Empty state with a clear call to
   action. No decorative charts.
2. New deployment (/deployments/new): manifest form with all fields, plus
   three preset buttons that fill the form: Safe staging (approves), Risky
   production (escalates), Blocked violation (latest tag plus migration
   without rollback, blocks). Submit goes to the API and lands on the
   decision screen. The frontend never computes the verdict.
3. Deployment decision (/deployments/:id): the hero screen. Service,
   version, environment, verdict badge, risk score, policy reasons,
   triggered rules, outstanding requirements with evidence form when
   CONDITIONAL, review approve/reject with note when ESCALATE and the user
   is a reviewer, permit section when ready (issue button, token shown once,
   copyable curl command, execute button), execution steps when executed,
   audit timeline for this request. Every state must be reachable and
   correct: pending, ready, blocked, executed.
4. Audit ledger (/audit): table of sequence, time, event type, actor,
   deployment, previous hash and hash truncated with copy on click. Verify
   Chain Integrity button calling /api/audit/verify, showing verified count
   in green or the broken sequence in red.
5. Login and register: simple, demo credentials shown on the login screen
   for the reviewer, error states handled.

Design direction: restrained navy, slate, and cyan. Amber only for
CONDITIONAL. Green and red only for verdicts and verification results. No
purple gradients, no glow effects, no glassmorphism. Clean cards, one idea
per card, verdict badge and risk score readable at a glance. Loading, empty,
and error states on every screen. No lorem ipsum, no fake data presented as
real. Seed data, if any, is labeled demo data.

Hero screenshot for the README: the decision screen showing a CONDITIONAL
verdict with reason, required evidence, and audit timeline together. Not the
dashboard, not login.

## Tests

15 to 20 meaningful tests, Vitest + Supertest, isolated test database.
Cover at minimum:

- Each of the four verdicts from a representative manifest.
- Precedence: manifest matching BLOCK and ESCALATE returns BLOCK; ESCALATE
  plus CONDITIONAL returns ESCALATE with requirements still listed.
- Conditional resolution: evidence submission re-evaluates to ready.
- Reviewer approval does not bypass outstanding conditions.
- Invalid body returns 400. Unauthenticated returns 401. Developer calling
  review returns 403.
- Blocked deployment cannot get a permit and cannot execute.
- Valid permit executes once. Replay is rejected. Expired permit is
  rejected. Digest mismatch after request change is rejected.
- Audit chain verifies after a full lifecycle. Altering an event in the
  test database makes verification fail at that sequence.

Never modify production or demo audit records to demonstrate tampering. The
tamper test runs against the test database only.

## Code0 usage documentation

The assignment requires the Code0 VS Code extension during development and
documentation of 3 to 5 activities. Rules:

- Use Code0 genuinely during the build, in the phases where it helps:
  scaffolding, policy engine review, validation schemas, test generation,
  frontend integration, documentation.
- Take screenshots during development, not after.
- Record each activity in docs/code0-usage.md as it happens: task, actual
  prompt used, what Code0 produced, what was changed manually and why,
  evidence (screenshot or commit).
- Name Code0 features only as they actually appear in the extension UI. Do
  not invent feature names.
- One honest AI mistake that was caught and corrected is worth more than
  five vague claims. Include it.

## README requirements

Structure, in this order:

1. Title and one-line pitch.
2. Hero screenshot (CONDITIONAL decision screen).
3. Live demo link, demo video link, demo credentials for both roles.
4. The problem: deployment approval is not binary.
5. Key capabilities.
6. Architecture: text diagram, React to Express to policy engine to permit
   to simulator, MongoDB collections.
7. Policy rules table: rule code, condition, verdict.
8. How Code0 was used: 5 activities, honest, with evidence.
9. Testing: command and what is covered.
10. Setup: prerequisites, env vars, install, seed, run, in exact commands
    that work from a clean clone.
11. Design decisions: deterministic policy over LLM because authorization
    must be reproducible, explainable, testable. Backend enforcement over
    disabled buttons. Single-use digest-bound permits. Global hash chain.
12. Limitations, stated plainly: simulator, not real infrastructure. Test
    evidence is user-submitted. Audit chain is tamper-evident within its
    trust model, not tamper-proof against a privileged database admin who
    rewrites the whole chain.
13. Future work: CI/CD integration via the verify endpoint, independently
    anchored audit checkpoints, policy config versioning.

## Rules that must never break

1. The backend enforces every decision. A disabled button is UX, not
   authorization. Execution without a valid permit must be impossible via
   API, and tested.
2. The policy engine is deterministic and pure. No LLM, no randomness, no
   Date.now inside rule evaluation except through injected config.
3. No fake data, fake buttons, or hardcoded statistics. Every number on
   screen comes from the database or the engine.
4. Clients never set verdict, risk score, status, or audit fields.
5. Raw permit tokens are shown once and never stored. Secrets come from
   environment variables only.
6. Audit events are append-only. No update or delete path in the API.
7. Honest limitations in README and UI. Simulator is labeled simulator.
   Tamper-evident is never called tamper-proof.
8. Tests pass before any phase is reported done. Report actual command
   output, never claim verification that did not run.

## Definition of done

- Public GitHub repo, clean history, no secrets committed.
- Live demo URL working, demo accounts seeded, cold start acceptable or
  noted in README.
- Full lifecycle demonstrable in under 2 minutes: submit risky production
  manifest, get CONDITIONAL or ESCALATE, resolve, get permit, execute via
  curl or UI, replay rejected, audit chain verifies.
- All four verdicts reachable via presets and form.
- 15 to 20 tests passing, command in README.
- README complete per structure above, hero screenshot real, Code0 section
  genuine with evidence.
- .env.example complete, setup from clean clone verified.
