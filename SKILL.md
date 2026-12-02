---
name: project-dev-rules
description: >-
  Project development standards, clean-code guidelines, and ordered LLM
  provider/model fallback chain (Gemini -> OpenRouter -> Groq -> DeepSeek) with .env key management.
---

# Project Development Rules & AI Model Routing

## 1. AI Model Priority & Fallback Order

Always try providers and models **in exact order**. Fall back to the next entry immediately on rate limits (`429`), quota exhaustion, timeouts, `5xx` server errors, or unavailable endpoints. Do **not** retry invalid-key (`401`/`403`) or malformed-request (`400`) errors on the same provider—fix the request or fail over to the next provider.

| Priority | Provider | Model ID | Notes |
| :--- | :--- | :--- | :--- |
| 1 | **Gemini** | `gemini-3.8-flash` | Primary default (fast, high quality) |
| 2 | **Gemini** | `gemini-3.6-flash` | Gemini fallback 1 |
| 3 | **Gemini** | `gemini-3.5-flash-lite` | Gemini fallback 2 (lightweight/high throughput) |
| 4 | **OpenRouter** | `nvidia/nemotron-3-ultra-550b-a55b:free` | OpenRouter fallback 1 |
| 5 | **OpenRouter** | `baidu/ernie-5.5-flash-preview:free` | OpenRouter fallback 2 |
| 6 | **Groq** | `openai/gpt-oss-120b` | Groq fallback |
| 7 | **DeepSeek** | `deepseek-flash` | Final fallback |

### Fallback Implementation Rules
- **Single router helper**: Centralize the ordered model list and fallback loop in one shared function—never duplicate provider-switching logic across endpoints.
- **Fast failover**: Use bounded per-attempt timeouts and short exponential backoff only on transient network/5xx errors; move to the next model immediately on `429` or `503`.
- **High-reasoning escalation**: If a build/implementation task fails **2 times** with an API model, treat it as a high-reasoning task and complete it directly using the **current CLI model**—stop calling external APIs for that task.
- **Observability**: Log only the selected provider/model, latency, and sanitized error code—never log prompts containing secrets or raw API keys.

---

## 2. API Keys & Environment Configuration

- Store and read all provider API keys exclusively from `.env` (e.g., `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`).
- **Never** hardcode keys in source files, tests, exports, client bundles, or logs.
- **Never** commit `.env` to version control; keep `.env.example` updated with placeholder variable names only.
- Skip unconfigured providers gracefully in the fallback chain when their `.env` key is absent.

---

## 3. Clean Code & High-Performance Standards

### Readability & Structure
- **Single-purpose functions**: Keep functions small, focused, and shallowly nested using early returns.
- **No duplicated logic**: Extract shared helpers or data-driven mappings instead of repeating `if/else` or `switch` blocks.
- **Clear naming & types**: Use descriptive names, strict TypeScript types, and concise docstrings for public APIs; comment the *why*, not the *what*.
- **Minimal diff scope**: Keep changes localized; preserve existing unrelated code and comments.

### Performance
- **Avoid unnecessary work**: Do not block the event loop with synchronous I/O in hot paths, avoid redundant serialization/allocations, and reuse connections/clients where possible.
- **Bounded operations**: Enforce explicit timeouts, payload size limits, and pagination/queue bounds on all network and database calls.
- **Verify before finishing**: Run `npm run typecheck`, `npm run build`, and relevant tests after edits.

---

## 4. Task Completion Flow (TASK.md Protocol)

Follow this flow for every task in `TASK.md`. Do not skip a step or mark a task done early.

1. **Select & scope**: Work only on the requested task (e.g., `T16`). Read its `Target Files`, `Requirements`, `Invariants`, and `Verification` in `TASK.md`. Do not touch unrelated functionality.
2. **Reproduce first**: Run the existing check or write a failing test that proves the gap before changing code.
3. **Implement cleanly**: Apply the clean-code rules in section 3. Fix root causes (e.g., real accessibility defects in components), never weaken or delete assertions to get green.
4. **Revert status while working**: Keep the task as `[ ]` in both the Master Index table and its heading until every gate passes.
5. **Mandatory verification gates** (all must exit `0`):
   - The task-specific command from `TASK.md`
   - `npm run typecheck`
   - `npm run build`
   - `npm test`
   - `npm run test:e2e` (required when touching `apps/studio`, `tests/e2e`, or audit/browser flows)
6. **Fix regressions**: If a gate fails, find the cause and fix it. Escalate per section 1 (2 failed API attempts means finish with the current CLI model).
7. **Commit selectively**: Stage only files that belong to the task. Never stage `.env`, `nightly_runner.sh`, `HANDOVER.md`, or `.nightly_logs/`. Commit one task per commit with `type(scope): summary (TXX)`.
8. **Mark done and report**: Flip `[ ]` to `[x]` in the table and heading, append the commit SHA and test counts, then commit `docs: mark TXX done`. Report the commit SHA, test counts, gate results, and any remaining limitations.

### Browser / E2E Environment (Linux server)
- Headless e2e runs on user-local Microsoft Edge. Run `bash scripts/setup-linux-browser.sh` once (idempotent, no sudo, no desktop); never reinstall working dependencies.
- Override the browser with `PLAYWRIGHT_BROWSER_PATH`; `playwright.config.ts` applies the local library/font environment only when `~/.local/edge-libs` exists.
- Accessibility tests use Playwright's native `toHaveAccessibleName()` on role locators so hidden text cannot cause false positives.
