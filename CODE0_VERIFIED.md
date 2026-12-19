# Code0 verified — Frigga assignment (checked 19 Dec 2026, official sources)

## Verdict
True: CodeZero (Code0) is Frigga Cloud Labs' own product, a VS Code extension.
Sources: https://www.frigga.cloud/codezero · https://www.frigga.cloud/faq ·
https://marketplace.visualstudio.com/items?itemName=frigga.code0

## Setup (do today, while internet is available)
1. VS Code Marketplace: install **CodeZero AI IDE** (`frigga.code0`). VS Code 1.90+.
2. Sign in with a free Frigga account (email one-time code), choose/create organisation.
3. Add the DeployGate repo with the **+** button in the Files view. Indexing runs on your machine.
4. CodeZero itself is free. Chat runs on your own agent (Claude Code / Codex / Copilot / Cursor
   subscription), or connect a free OpenRouter account in Settings for free models.

## Feature names that are real (safe to write in README, if you actually use them)
- **Planned mode** — agent cannot write until you approve its plan. Screenshot the approved plan.
- **Graph / Functions views** — code graph across added repos; trace the policy engine functions.
- **Git Tree** — visual commit graph, blame, compare. Screenshot your commit history.
- **Files view** — repositories in one workspace.
- Chat with lead agent **Code-Zero** + specialists.

## Names NOT found on Frigga's official pages checked
"Context Graph", "Feature Mapping", "Impact Analysis" — do not write these in the README
unless you see exactly those labels inside the installed extension.

## 5 honest Code0 activities to log during the build
1. Planned mode: approved the backend plan before any file was written (screenshot).
2. Graph/Functions: traced policy-engine → permit → audit call chain before changing a rule.
3. Chat: asked Code-Zero to review verdict precedence (BLOCK > ESCALATE > CONDITIONAL > APPROVE).
4. Git Tree: reviewed commit history / compared a change before pushing.
5. Files view: added the repo and used cross-file search to find every audit-log writer.

Log each with date, what you asked, what it produced, what you changed yourself.
Deadline: Sun 20 Dec 2026, ~9:50 PM IST.
