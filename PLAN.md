# DeployGate: Build Plan

Deadline: about 20 Dec 2026, 21:50 IST. Budget: roughly 15 focused hours
across 1.5 days. Read PROJECT.md first. This plan is the order of work.
Build backend first, verify through the API, then frontend, then deploy and
README. A finished small app beats a half-built big one.

General working rules:

- Commit at every checkpoint with a clear message. Small commits are
  evidence of real process and help the Code0 documentation.
- Use the Code0 extension during each phase and record activities in
  docs/code0-usage.md as they happen, with screenshots. Do not reconstruct
  this at the end.
- At each checkpoint, run the verification listed and report actual output.
  Do not move on with a failing core.
- If time slips, use the cut list at the bottom. Never cut backend
  enforcement, validation, tests, or the README.

## Phase 1: Backend core (hours 1 to 8, day 1)

Goal: the full decision lifecycle works through API calls, even with no
frontend.

### Hour 1: Scaffold

- Init repo, client and server folders, root package.json scripts.
- Express app with health endpoint, error handler, request logging.
- MongoDB connection, .env.example, config module.
- GitHub repo created, first commit.
- Checkpoint: GET /api/health returns ok, server starts from clean commands
  documented in README draft.

### Hour 2: Models and validation

- Mongoose models: users, deployment_requests, execution_permits,
  audit_events, with indexes from PROJECT.md.
- Zod schemas for register, login, manifest, evidence, review, permit
  verify.
- Validation middleware returning 400 with field errors.
- Checkpoint: invalid manifest body returns 400 with readable errors.

### Hour 3: Auth and roles

- Register (developer only), login, logout, me. JWT HttpOnly cookie.
- Auth middleware (401) and role middleware (403).
- Seed script: developer demo account, reviewer demo account.
- Checkpoint: register, login, me works; unauthenticated request returns
  401; developer token on a reviewer-only stub route returns 403.

### Hours 4 to 5: Policy engine and audit service

- policyEngine.ts as a pure function: rules, precedence, risk score,
  reasons, triggered rules, requirements, policyVersion. Exactly per
  PROJECT.md.
- auditService.ts: atomic sequence assignment, hash computation, append,
  verifyChain recomputing from genesis.
- Unit tests for the engine start here, not later: four verdicts and
  precedence.
- Checkpoint: engine unit tests pass; audit append plus verify works in a
  script or test.

### Hour 6: Deployment lifecycle endpoints

- POST /api/deployments: evaluate, save, audit submitted and evaluated.
- GET list and detail.
- POST evidence: update fields, re-evaluate, audit. Conditional resolution
  and the reviewer-cannot-bypass-conditions rule live here.
- POST review: reviewer only, note required, approve clears escalation
  only, reject blocks. Audit both.
- Checkpoint: curl walkthrough of all four verdicts, conditional resolved
  by evidence, escalated approved by reviewer, blocked stays blocked.

### Hour 7: Permits and execution

- permitService.ts: digest computation, HMAC token issue, tokenHash
  storage, verification in the exact order from PROJECT.md, atomic
  consumption.
- POST /api/deployments/:id/permit and POST /api/permits/verify.
- Execution simulator with timestamped steps.
- Audit permit.issued, permit.rejected, deployment.executed.
- Checkpoint: valid permit executes once; replay, expired, and
  digest-mismatch permits are rejected with specific errors. Verify with
  curl, including the exact curl command the UI will show.

### Hour 8: Audit endpoints, metrics, backend tests

- GET /api/audit, GET /api/audit/verify, GET /api/metrics.
- Integration tests with Supertest against an isolated test database:
  lifecycle, role enforcement, permit cases, audit tamper detection.
  Target 15 to 20 tests total across unit and integration.
- Checkpoint: full test suite green. This is the end of day 1 gate. If the
  backend is not green here, stop frontend plans and fix the backend first.
  Frontend on a broken core is how assignments die.

## Phase 2: Frontend (hours 9 to 12, day 2 morning)

Goal: the four screens work against the real API with correct states.

### Hour 9: Shell, auth screens, API client

- Vite React TypeScript app, Tailwind, theme tokens (navy, slate, cyan,
  amber conditional, green and red verdicts only).
- API client with credentials include and readable error extraction.
- Login and register screens, demo credentials shown on login, route
  protection, sign out.
- Checkpoint: log in as both demo accounts in the browser, refresh keeps
  session, wrong password shows a clean error.

### Hour 10: Dashboard and new deployment

- Dashboard: metrics counts, recent requests table, empty state.
- New deployment form with all manifest fields and the three presets:
  Safe staging, Risky production, Blocked violation. Client-side required
  checks only; verdict always from the server.
- Checkpoint: each preset submits and lands on a decision screen with the
  expected verdict.

### Hour 11: Decision screen

- The hero screen. Verdict badge, risk score, reasons, triggered rules,
  requirements, evidence form for CONDITIONAL, review actions for ESCALATE
  when reviewer, permit issue plus token shown once plus copyable curl
  command when ready, execute button, execution steps, audit timeline.
- Loading, error, and every status state handled: pending, ready, blocked,
  executed.
- Checkpoint: full lifecycle in the browser without touching the API
  directly, including a replay attempt being rejected visibly.

### Hour 12: Audit ledger and polish pass

- Audit ledger table, truncated hashes with copy, Verify Chain Integrity
  button with green verified count or red broken sequence.
- Polish: spacing, badge consistency, mobile check at 390px width, no
  horizontal overflow, focus states, empty states.
- Checkpoint: browser walkthrough of the 2-minute demo script end to end,
  zero console errors.

## Phase 3: Deploy, README, submission (hours 13 to 15, day 2)

### Hour 13: Deployment

- MongoDB Atlas cluster and database user, connection string in env.
- Render web service: build client, Express serves static build plus API,
  env vars set (MONGODB_URI, JWT_SECRET, PERMIT_SECRET, NODE_ENV).
- Seed demo accounts on the deployed database.
- Smoke test the live URL: login both roles, run one conditional lifecycle,
  verify audit chain. Note cold start behavior honestly if the free tier
  sleeps.
- Checkpoint: live URL works from a fresh browser, not just localhost.

### Hour 14: README and screenshots

- Hero screenshot: decision screen, CONDITIONAL verdict, reason, required
  evidence, audit timeline visible. Real screenshot of the working app.
- Two or three supporting screenshots: dashboard, audit ledger verified,
  permit curl rejection or execution steps.
- README per the structure in PROJECT.md. Problem first, demo link and
  credentials near the top, policy rules table, Code0 section from
  docs/code0-usage.md, tests, setup verified from a clean clone, design
  decisions, limitations, future work.
- Checkpoint: a stranger can clone, follow setup, and run it; a reviewer
  can open the live demo and log in within one minute.

### Hour 15: Demo video and final checks

- Record the 2-minute demo. Start already logged in. Script:
  1. Hook, 15 seconds: what DeployGate is and the four verdicts.
  2. Submit risky production manifest, show CONDITIONAL or ESCALATE with
     reasons, 25 seconds.
  3. Resolve the requirement (evidence or reviewer approval), 20 seconds.
  4. Issue permit, execute, show replay rejected, 25 seconds.
  5. Audit ledger, verify chain integrity, 20 seconds.
  6. Close: tests, Code0 usage documented in repo, 15 seconds.
- Final checks: tests green on a clean run, no secrets in git history,
  .env.example complete, repo public, links in README all resolve.
- Submission readiness: public repo link, live demo link, video link, demo
  credentials. The assignment email submission route was a placeholder, so
  have all links ready to send through whatever channel Frigga confirms.
- Checkpoint: definition of done in PROJECT.md, item by item.

## Hard-stop cut list

If behind schedule, cut in this order:

1. Dashboard extras beyond counts and recent table.
2. Animations and transitions.
3. Audit ledger pagination polish (simple limit is fine).
4. Register screen polish (demo accounts carry the review).
5. Execution simulator step detail (keep it minimal but real).

Never cut:

- Backend enforcement of permits and verdicts.
- Input validation and role checks.
- Tests for verdicts, permits, and audit verification.
- README completeness, hero screenshot, Code0 documentation.
- Deployment smoke test. A broken live link is worse than none; if deploy
  fails, ship repo plus video and say so honestly in the README.

## Risks and mitigations

- MongoDB Atlas or Render setup friction: start deployment config early in
  hour 13, keep local run as the fallback proof, video covers the demo.
- Auth cookie issues across origins: single-origin deployment avoids CORS
  and cookie domain problems. Do not split frontend and backend hosts.
- Scope creep from AI suggestions: PROJECT.md scope is locked. Any new
  feature idea goes to README future work, not into the build.
- Code0 documentation left to the end: record each activity during the
  phase it happens, screenshots included. Reconstructed usage reads fake.
- Time overrun on frontend polish: the decision screen is the product.
  Dashboard and ledger can be plain and correct.
