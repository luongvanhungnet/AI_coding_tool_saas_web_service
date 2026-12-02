# TASK.md — Autonomous AI Coding Agent Backlog (50 Tasks: T01–T50)

> **Audience**: Autonomous AI coding agents & multi-agent orchestrators.
> **Scope**: 50 deterministic, machine-verifiable engineering tasks for `templateforge-studio` (`packages/core`, `packages/templates`, `packages/generator`, `apps/server`, `apps/studio`, `apps/build-agent`, `scripts/`, `tests/e2e`).
> **Baseline**: Phases 1–6 and Advanced E-Commerce Packages 1–8 are completed (see [Completed Baseline Archive](#completed-baseline-archive)). Tasks `T01`–`T20` form Wave 1; `T21`–`T50` form Wave 2.

---

## Agent Execution Protocol

Every AI coding agent executing a task from this file MUST follow these rules:

1. **Isolation**: Work in a clean git branch or isolated worktree per task (`agent/tXX-<slug>`). Never edit unrelated files outside `Target Files` unless required by type imports or workspace exports.
2. **Test-First / Evidence-First**:
   - Reproduce the current gap or write failing unit/integration tests before implementing the fix.
   - Never mock away the invariant being tested (e.g., do not mock SQLite transactions when testing concurrency, do not mock Zod parsing when testing schema validation).
3. **Security & Secret Hygiene**:
   - Never log, print, commit, or embed raw values of `DEEPSEEK_API_KEY`, `VNP_HASH_SECRET`, session tokens, or SQLite auth hashes.
   - Preserve `stripSecrets()`, `assertSafeObject()`, `isSafeUrl()`, `sanitizeCsvCell()`, and AES-256-GCM encryption boundaries.
4. **No Human-Only Steps**:
   - Do not mark a task done with "manual check required". Every visual, layout, accessibility, or API criterion must be verified by automated Vitest, Playwright, or CLI assertions.
5. **Mandatory Verification Gate** (all commands must exit `0` before marking `[x]`):
   - Task-specific verification command(s) listed under the task.
   - `npm run typecheck`
   - `npm run build`
   - `npm test` (plus `npm run test:e2e` for tasks touching `apps/studio`, `tests/e2e`, or audit/browser flows).
6. **Completion Update**:
   - Flip `- [ ]` to `- [x]` in the Master Index table and task heading only after all gates pass, appending the commit SHA and test count summary.

---

## Master Index & Dependency Matrix

| Status | ID | Title | Workspace(s) | Priority | Depends On | Parallel Group |
| :---: | --- | --- | --- | :---: | --- | :---: |
| [x] | `T01` | Respect `.env` DeepSeek model/baseUrl & fix reasoning test budget | `apps/server` | P0 | — | `A` | `324dfa1` |
| [x] | `T02` | Reasoning token accounting & JSON-mode recovery in AI planner | `apps/server`, `packages/core` | P0 | `T01` | `A2` | `d5a406d` |
| [x] | `T03` | DeepSeek retry/backoff, `AbortSignal` cancellation & quota fairness | `apps/server`, `apps/studio` | P1 | `T01` | `A2` | commit f6bf4c9, 26 server / 295 total |
| [x] | `T04` | Structured audit diffing & bounded verification feedback payload | `apps/server`, `packages/core` | P1 | `T02` | `A3` | commit f6bf4c9, 5 projectAudit / 295 total |
| [x] | `T05` | Ordered schema migration registry (`0.9.0` -> `1.0.0` -> `1.1.0`) | `packages/core` | P1 | — | `B` | (2567ad0, core 16 tests, 81 total) |
| [x] | `T06` | Static DSL linter (`lintCommandScript`) & `compile-dsl --check` | `packages/core`, `scripts/` | P1 | — | `B` | commit a7bd313, 84 tests |
| [x] | `T07` | Deterministic DSL round-trip for advanced e-commerce features | `packages/core` | P1 | `T06` | `B2` | commit af92dfc, 22 core tests / 87 total |
| [x] | `T08` | Multi-currency minor-unit & rounding-policy hardening | `packages/core` | P1 | — | `B` | commit 198ff3c, 11 sales / 33 core+sales / 94 total |
| [x] | `T09` | Idempotent SQLite migration runner in exported full-stack stores | `packages/generator` | P0 | — | `C` | commit 437f3e2, 5 generator / 95 total |
| [x] | `T10` | Structured JSON logging, redaction & `/api/health/ready` in exports | `packages/generator` | P1 | `T09` | `C2` | commit bf006a0, 10 storeSecurity+generator / 97 total |
| [x] | `T11` | Cross-platform `backup.mjs` & `restore.mjs` with SHA-256 verification | `packages/generator` | P1 | `T09` | `C2` | commit f86de4a, 6 generator / 98 total |
| [x] | `T12` | RAG BM25 retrieval, Vietnamese diacritic folding & citation verifier | `packages/generator` | P1 | — | `C` | commit b1346c9, 12 supportChat / 101 total |
| [x] | `T13` | Order lifecycle state machine & atomic stock/quota reconciliation | `packages/generator` | P0 | `T09` | `C2` | commit f75248e, 9 sales+vnpay / 104 total |
| [x] | `T14` | OpenAPI 3.1 contract emission & live route conformance tests | `packages/generator` | P2 | `T10`, `T13` | `C3` | commit 09769bf, 5 openApi / 109 total |
| [x] | `T15` | Eliminate 1.46 MB Studio bundle bloat (replace `lucide-react` wildcard) | `packages/templates`, `apps/studio` | P1 | — | `D` | commit 619f86e, 5 templates / 110 total |
| [x] | `T16` | Automated Playwright accessibility & keyboard navigation suite | `apps/studio`, `tests/e2e` | P1 | — | `D` | commit cbf4056, 6 a11y + 3 mvp / 14 e2e, 295 unit |
| [x] | `T17` | 100-template render smoke test & Studio-vs-Generator parity audit | `packages/templates`, `packages/generator` | P1 | `T15` | `D2` | commit d4e6fce, 101 templates+generator / 200 total |
| [x] | `T18` | IndexedDB versioned migration, quota recovery & export secret guard | `apps/studio` | P2 | `T05` | `D2` | commit 22d1879, 9 storage / 209 total |
| [x] | `T19` | Cross-platform `build-agent` SDK detection, build queue & error codes | `apps/build-agent` | P1 | — | `E` | commit 5b2f703, 6 build-agent / 213 total |
| [x] | `T20` | Unified agent verification harness (`scripts/verify-all.mjs --json`) | `scripts/`, root | P0 | `T06`, `T09`, `T10`, `T15` | `F` | commit d89d86b, 5/5 offline stages / 213 total |
| [x] | `T21` | Action engine recursion guard, safe expression eval & trace log | `packages/core` | P1 | — | `G` | commit ed2cc63, 26 core / 217 total |
| [x] | `T22` | History manager snapshot compaction & bounded stack cap | `packages/core` | P1 | — | `G` | commit b47e718, 30 core / 221 total |
| [x] | `T23` | Security validator hardening (`assertSafeObject`, `sanitizeCsvCell`, `isSafeUrl`) | `packages/core` | P0 | — | `G` | commit 25287c6, 35 core / 226 total |
| [x] | `T24` | Template lockfile integrity verifier (`verifyTemplateLock`) | `packages/core` | P1 | `T05` | `G2` | commit 665cd8d, 41 core / 232 total |
| [x] | `T25` | Commerce coupon redemption caps, min-subtotal & CSV export hardening | `packages/core` | P1 | `T08` | `G2` | commit 83d492e, 15 sales / 56 core+sales / 236 total |
| [x] | `T26` | AES-256-GCM key rotation & tamper/wrong-key error handling | `apps/server` | P1 | `T01` | `H` | commit 66ba46d, 19 server / 241 total |
| [x] | `T27` | Relevant-template retriever determinism, alias boost & budget cap | `packages/core` | P1 | `T02` | `H` | commit 9e57af7, 45 core / 245 total |
| [x] | `T28` | Project audit oscillation & no-op repair loop detection | `apps/server`, `packages/core` | P1 | `T04` | `H2` |
| [x] | `T29` | Server demo catalog idempotency & `seed-demo-catalog --verify` | `apps/server`, `packages/core`, `scripts/` | P1 | — | `H` | commit 7bef5a9, 23 server / 249 total |
| [x] | `T30` | Server body size limits, CORS allowlist & AI history pagination bounds | `apps/server` | P0 | `T26` | `H2` | commit 90f04d7, 26 server / 252 total |
| [x] | `T31` | VNPay 2.1.0 IPN idempotency, `vnp_Amount` check & replay guard | `packages/generator` | P1 | `T13` | `I` | commit 7aa3abd, 6 vnpay / 253 total |
| [x] | `T32` | Exported support ticket lifecycle, rate limiting & admin reply workflow | `packages/generator` | P1 | `T09` | `I` | commit 4a1e538, 12 generator / 255 total |
| [x] | `T33` | Store SEO emitter XML escaping, canonical URLs & JSON-LD validation | `packages/generator` | P1 | — | `I` | commit cea4708, 15 generator / 258 total |
| [x] | `T34` | Auth companion PBKDF2 constant-time verify & session revocation | `packages/generator`, `packages/core` | P1 | `T10` | `I2` | commit fc36b72, 55 core+storeSecurity / 263 total |
| [x] | `T35` | Deterministic `generateAppFiles()` hash & zero-placeholder-import audit | `packages/generator` | P2 | `T14`, `T33` | `I2` | commit ce1d0d0, 18 generator / 266 total |
| [x] | `T36` | CompleteProject templates (`15` presets) schema & DSL lint suite | `packages/templates`, `packages/core` | P1 | `T15` | `J` | commit ee8132f, 107 templates / 282 total |
| [x] | `T37` | Studio store undo/redo, selection reset & dirty-state unit tests | `apps/studio` | P1 | `T18` | `J` | commit 0d37b3e, 8 store / 290 total |
| [x] | `T38` | Preview namespace isolation & store reset collision guard | `apps/studio` | P1 | — | `J` | commit dd2c184, 12 storage / 293 total |
| [x] | `T39` | Safe download & ZIP export filename sanitization + secret guard | `apps/studio` | P1 | `T15` | `J2` |
| [x] | `T40` | DataManager & CommandEditor inline validation & CSV/JSON import guard | `apps/studio` | P2 | `T37` | `J2` |
| [x] | `T41` | Build-agent pairing token rotation, constant-time auth & lockout | `apps/build-agent` | P0 | `T19` | `K` |
| [x] | `T42` | Build-agent `realpath` symlink jail & workspace disk-quota cleanup | `apps/build-agent` | P1 | `T19` | `K` |
| [x] | `T43` | Build-agent local HTTP host SPA fallback, MIME types & clean shutdown | `apps/build-agent` | P1 | `T19` | `K` |
| [x] | `T44` | Build-agent job cancellation, log ring-buffer & stale-job recovery | `apps/build-agent` | P1 | `T19`, `T42` | `K2` |
| [x] | `T45` | Build-agent `/api/env` Android/JDK remediation contract & docs sync | `apps/build-agent`, root | P2 | `T41`, `T43` | `K2` |
| [x] | `T46` | Enhance `verify-all.mjs` with `--only`, `--skip`, `--markdown` & `--assert-clean` | `scripts/` | P1 | `T20` | `L` |
| [x] | `T47` | Legacy 2D Game Studio (`server.js`) automated health & starter tests | root, `tests/` | P1 | — | `L` |
| [x] | `T48` | Examples DSL regression suite (`compile-dsl --check` + `openapi.json`) | `packages/generator`, `examples/` | P1 | — | `L` |
| [x] | `T49` | Docs & CLI flag consistency checker (`scripts/check-docs.mjs`) | `scripts/`, root | P2 | `T46` | `L2` |
| [x] | `T50` | Full release-readiness verification & `TEST_REPORT.md` / `CHANGELOG.md` sync | `scripts/`, root | P0 | `T20`, `T46`, `T48`, `T49` | `L2` |

> **Parallelism Rule**: Tasks sharing no transitive `Depends On` edge and touching disjoint `Target Files` (e.g., `T01`, `T05`, `T06`, `T08`, `T09`, `T12`, `T15`, `T16`, `T19`) can be assigned simultaneously to parallel AI coding agents in separate worktrees.

---

## Track A: DeepSeek AI Runtime & Studio Server

### [x] T01 — Respect `.env` DeepSeek model/baseUrl & fix reasoning test budget — `324dfa1`, 69 tests pass
- **Workspace**: `apps/server`
- **Priority**: P0 | **Depends On**: None | **Parallel Group**: `A`
- **Target Files**:
  - `apps/server/src/db.ts`
  - `apps/server/src/app.ts`
  - `apps/server/src/index.ts`
  - `apps/server/tests/server.test.ts`
- **Current Gap**:
  - `StudioDatabase.init()` in `apps/server/src/db.ts` hardcodes `'deepseek-chat'` and `'https://api.deepseek.com'` on first `INSERT`. Because `settings.model` is always non-empty, `options.envModel` (e.g., `deepseek-flash` from `.env`) and `options.envBaseUrl` are ignored.
  - `POST /api/ai/test` sends `max_tokens: 5`. Reasoning models such as `deepseek-flash` consume all 5 completion tokens on `reasoning_tokens`, returning HTTP 200 with empty `message.content` (`""`).
  - `availableModels` in `apps/server/src/app.ts` is hardcoded to `['deepseek-chat', 'deepseek-reasoner']` and omits `deepseek-flash` and `deepseek-v4-pro`.
- **Requirements**:
  1. Pass initial `defaultModel` and `defaultBaseUrl` from `ServerOptions` (`envModel`, `envBaseUrl`) into `StudioDatabase` so fresh databases seed from `.env` values.
  2. Allow `POST /api/ai/test` to use `max_tokens: 64` (configurable/safe for reasoning models) and validate that the response JSON contains a valid `choices[0].message` (either non-empty `content` or `reasoning_content`).
  3. Update `availableModels` to include `deepseek-flash`, `deepseek-chat`, `deepseek-reasoner`, `deepseek-v4-pro` (plus the currently configured model if custom), and optionally cache `GET /models` when testing connectivity without failing offline tests.
  4. Preserve explicit user overrides saved via `PUT /api/ai/config`.
- **Invariants**:
  - Never expose raw API keys in `/api/ai/config` or `/api/ai/test`.
  - Keep existing `StudioDatabase` SQLite schema backward-compatible with pre-existing `studio.sqlite` files.
- **Verification**:
  - `npx vitest run apps/server/tests/server.test.ts`
  - Add unit tests proving: (a) fresh DB inherits `envModel: 'deepseek-flash'` and `envBaseUrl`, (b) `PUT /api/ai/config` overrides persist across server restarts, (c) `POST /api/ai/test` succeeds for reasoning-token responses and fails gracefully on empty/malformed payloads.

---

### [x] T02 — Reasoning token accounting & JSON-mode recovery in AI planner — `d5a406d`, 70 tests pass
- **Workspace**: `apps/server`, `packages/core`
- **Priority**: P0 | **Depends On**: `T01` | **Parallel Group**: `A2`
- **Target Files**:
  - `apps/server/src/db.ts`
  - `apps/server/src/app.ts`
  - `packages/core/src/ai/prompt.ts`
  - `apps/server/tests/server.test.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - DeepSeek responses from `deepseek-flash` / `deepseek-reasoner` return `usage.completion_tokens_details.reasoning_tokens` and `usage.prompt_cache_hit_tokens`, which are currently discarded.
  - Some reasoning models occasionally wrap JSON output in markdown fences or fail strict `response_format: { type: 'json_object' }`, causing avoidable stage failures.
- **Requirements**:
  1. Add backward-compatible columns (`reasoning_tokens INTEGER NOT NULL DEFAULT 0`, `cached_tokens INTEGER NOT NULL DEFAULT 0`) to `ai_requests` via idempotent `ALTER TABLE` check in `StudioDatabase.init()`.
  2. Persist and expose `reasoningTokens` and `cachedTokens` in `getAiUsageSummary()` and `listAiHistory()`.
  3. In `validateAiResponse()` (`packages/core/src/ai/prompt.ts`), add safe JSON extraction when the model wraps a single JSON object in ```` ```json ... ``` ```` fences, while still rejecting arbitrary prose, multi-object ambiguity, or invalid schemas.
  4. In `requestAiPlan()`, if the provider rejects `response_format: { type: 'json_object' }` with HTTP 400 mentioning `response_format`, retry once without `response_format` using the strict JSON system instruction.
- **Invariants**:
  - No arbitrary code execution; all extracted commands still pass `CommandSchema` + transactional `applyCommands()`.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts apps/server/tests/server.test.ts`
  - Add tests covering fenced JSON extraction, malformed JSON rejection, reasoning/cached token persistence, and `response_format` fallback retry.

---

### [x] T03 — DeepSeek retry/backoff, `AbortSignal` cancellation & quota fairness — commit f6bf4c9, 26 server / 295 total pass
- **Workspace**: `apps/server`, `apps/studio`
- **Priority**: P1 | **Depends On**: `T01` | **Parallel Group**: `A2`
- **Target Files**:
  - `apps/server/src/app.ts`
  - `apps/server/src/db.ts`
  - `apps/studio/src/components/AiAssistantPanel.tsx`
  - `apps/server/tests/server.test.ts`
- **Current Gap**:
  - Transient upstream `429`/`502`/`503`/`504` errors immediately fail a multi-stage build.
  - Client disconnect or user clicking cancel in Studio does not abort the in-flight upstream `fetchFn` call.
  - Failed upstream `5xx` errors currently increment `ai_requests` count toward `dailyRequestLimit`.
- **Requirements**:
  1. Add bounded exponential backoff retry (max 2 retries, jittered, honoring `Retry-After` capped at 5s in production and injectable zero-delay timer in tests) for `429` and `5xx` responses in `apps/server/src/app.ts`.
  2. Combine `AbortSignal.timeout(60000)` with a request-close `AbortController` via `AbortSignal.any(...)` so aborted client requests cancel upstream DeepSeek calls cleanly (`499`/`408` without retry).
  3. Exclude provider-side `error` rows caused by upstream `5xx`/network outage from `getRequestsTodayCount()` (or count only `status IN ('ok', 'rejected')` + client errors) so outages do not lock out daily quota.
  4. Wire a Cancel button in `AiAssistantPanel.tsx` backed by `AbortController` to stop an in-progress multi-stage build between or during stages.
- **Invariants**:
  - Rate limit (`429` local daily limit) still enforces hard caps against abuse.
- **Verification**:
  - `npx vitest run apps/server/tests/server.test.ts`
  - Add deterministic `fetchImpl` tests for 429 retry recovery, abort propagation, and daily quota accounting on 503 failures.

---

### [x] T04 — Structured audit diffing & bounded verification feedback payload — commit f6bf4c9, 5 projectAudit / 295 total pass
- **Workspace**: `apps/server`, `packages/core`
- **Priority**: P1 | **Depends On**: `T02` | **Parallel Group**: `A3`
- **Target Files**:
  - `apps/server/src/audit/handler.ts`
  - `apps/server/src/audit/verifyProject.ts`
  - `packages/core/src/ai/auditSpec.ts`
  - `apps/server/tests/projectAudit.test.ts`
- **Current Gap**:
  - `ProjectAuditHandler.execute()` passes `JSON.stringify({ baseline, previousAttempts: attempts })` verbatim on every attempt, which can grow unbounded across retries and omits a machine-readable summary of exact property/page/component diffs.
- **Requirements**:
  1. Add a deterministic `summarizeProjectDiff(before: Project, after: Project)` utility in `packages/core/src/ai/auditSpec.ts` reporting added/removed pages, added/removed/updated component IDs, and modified collection seed counts.
  2. Attach `diff` to each audit attempt and cap serialized `feedback` passed to `this.plan(...)` to a configurable byte budget (default 16 KB) by retaining full `baseline`, the latest attempt's full check errors, and compact summaries of earlier attempts.
  3. Ensure `verifyProject.ts` cleans up temporary generated directories and browser contexts in `finally` blocks even on thrown errors or timeout.
- **Invariants**:
  - `ProjectAuditResult` remains strictly valid against existing Zod schemas in `packages/core/src/ai/auditSpec.ts`.
- **Verification**:
  - `npx vitest run apps/server/tests/projectAudit.test.ts`
  - Add tests verifying diff accuracy, feedback truncation under large attempt histories, and temp-dir cleanup on verifier exceptions.

---

## Track B: Core Engine, DSL & Schema Evolution

### [x] T05 — Ordered schema migration registry (`0.9.0` -> `1.0.0` -> `1.1.0`) (commit 2567ad0; 16 core tests, 81 total)
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `B`
- **Target Files**:
  - `packages/core/src/schema/migration.ts`
  - `packages/core/src/schema/project.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - `migrateProject()` performs inline one-off normalization from `0.9.0` to `1.0.0` with no composable step registry, no strict handling of unsupported future schema versions (e.g., `2.0.0`), and no golden fixture tests per schema version.
- **Requirements**:
  1. Refactor `packages/core/src/schema/migration.ts` into a typed ordered `MIGRATION_STEPS` pipeline (`from -> to -> transform(raw, warnings)`).
  2. Reject incompatible future major versions (e.g., `2.x.x`) with a typed `UnsupportedSchemaVersionError`, and warn cleanly on newer minor versions within the same major.
  3. Ensure `migrateProject()` is pure (does not mutate the caller's `rawInput` object in place) and idempotent (`migrateProject(migrateProject(x).project).project` deep-equals `migrateProject(x).project`).
  4. Add frozen fixture tests for `0.9.0`, `1.0.0`, legacy string theme, missing component defaults, secret-bearing input, and invalid `2.0.0` payloads.
- **Invariants**:
  - All existing project JSON files and starter templates continue parsing without breaking changes.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`

---

### [x] T06 — Static DSL linter (`lintCommandScript`) & `compile-dsl --check` — commit a7bd313, 84 tests pass
- **Workspace**: `packages/core`, `scripts/`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `B`
- **Target Files**:
  - `packages/core/src/commands/linter.ts` (new)
  - `packages/core/src/index.ts`
  - `scripts/compile-dsl.mjs`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - `scripts/compile-dsl.mjs` always writes full output directories and only surfaces runtime errors during `applyCommands()`. Agents lack a fast, side-effect-free static check for `.dsl.md` files.
- **Requirements**:
  1. Implement `lintCommandScript(script: string, registry: TemplateRegistry)` in `packages/core/src/commands/linter.ts` returning `{ valid: boolean, errors: LintDiagnostic[], warnings: LintDiagnostic[] }` with line numbers and rule codes:
     - `DSL_SYNTAX_ERROR`
     - `DSL_UNKNOWN_TEMPLATE`
     - `DSL_INCOMPATIBLE_TEMPLATES`
     - `DSL_DUPLICATE_SEED_ID`
     - `DSL_UNRESOLVED_COMPONENT_REF`
     - `DSL_SECRET_LITERAL_DETECTED` (flags `sk-...`, `vnp_HashSecret`, JWT-like literals in DSL)
  2. Export `lintCommandScript` from `packages/core/src/index.ts`.
  3. Extend `scripts/compile-dsl.mjs` with `--check` (validate + dry-run apply without writing files) and `--json` (machine-readable stdout output + non-zero exit code on errors).
- **Invariants**:
  - Existing positional usage `npm run dsl:compile -- <script.md> <output-dir> [web|fullstack]` remains 100% backward-compatible.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`
  - `npm run dsl:compile -- --check --json examples/ecommerce.dsl.md`
  - `npm run dsl:compile -- --check --json examples/ecommerce-advanced.dsl.md`

---

### [x] T07 — Deterministic DSL round-trip for advanced e-commerce features — commit af92dfc, 22 core tests / 87 total pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: `T06` | **Parallel Group**: `B2`
- **Target Files**:
  - `packages/core/src/commands/parser.ts`
  - `packages/core/src/commands/interpreter.ts`
  - `packages/core/src/commands/serializer.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - Advanced e-commerce DSL features (demo packs, presentation presets, checkout options, policies, flash-sale/SEO properties) are not verified for full lossless round-tripping through `parse -> apply -> serialize -> parse -> apply`.
- **Requirements**:
  1. Audit `serializeProjectToCommands()` and `formatCommandMarkdown()` so all fields mutated by `examples/ecommerce.dsl.md` and `examples/ecommerce-advanced.dsl.md` serialize deterministically (stable key ordering, escaped strings, canonical template IDs).
  2. Fix any lost properties, ordering drift, or escaping mismatches discovered during round-trip compilation.
  3. Add an automated round-trip test loading both `examples/ecommerce.dsl.md` and `examples/ecommerce-advanced.dsl.md`, asserting deep equality of normalized `Project` state after two full serialize/parse/apply cycles.
- **Invariants**:
  - `stripSecrets()` remains applied before serialization.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`

---

### [x] T08 — Multi-currency minor-unit & rounding-policy hardening — commit 198ff3c, 11 sales / 33 core+sales / 94 total pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `B`
- **Target Files**:
  - `packages/core/src/commerce/store.ts`
  - `packages/core/src/commerce/sales.ts`
  - `packages/core/tests/sales.test.ts`
- **Current Gap**:
  - E-commerce templates support both zero-decimal currencies (`VND`, `JPY`, `KRW`) and two-decimal currencies (`USD`, `EUR`), yet edge cases around percentage discounts, flash-sale discounts, tax rounding, and free-shipping thresholds can diverge between minor-unit arithmetic and display totals.
- **Requirements**:
  1. Centralize currency minor-unit exponent lookup (`currencyExponent(code): 0 | 2`) in `packages/core/src/commerce/store.ts` and ensure `toMinorUnits` / `fromMinorUnits` respect it consistently.
  2. Enforce explicit half-up integer rounding for percentage coupons and tax calculations, guaranteeing `total === subtotal - discount + shipping + tax` and `total >= 0` across all combinations.
  3. Ensure flash-sale unit prices cannot exceed base product price or go negative, and validate coupon + flash-sale stacking rules explicitly.
  4. Add property/boundary tests in `packages/core/tests/sales.test.ts` covering `VND`, `JPY`, `USD`, `EUR`, 0% / 100% coupons, odd fractional prices (`19.99`, `0.01`, `199000`), and multi-quantity orders.
- **Invariants**:
  - Zero floating-point drift (`0.1 + 0.2` class bugs must be impossible).
- **Verification**:
  - `npx vitest run packages/core/tests/sales.test.ts packages/core/tests/core.test.ts`

---

## Track C: Full-Stack Generator, Security & Exported Store Backend

### [x] T09 — Idempotent SQLite migration runner in exported full-stack stores — commit 437f3e2, 5 generator / 95 total pass
- **Workspace**: `packages/generator`
- **Priority**: P0 | **Depends On**: None | **Parallel Group**: `C`
- **Target Files**:
  - `packages/generator/src/exports.ts`
  - `packages/generator/tests/generator.test.ts`
- **Current Gap**:
  - Generated full-stack stores emit `backend/database/migrations/001_init.sql` and execute initialization ad-hoc without a `schema_migrations` version table, making future database upgrades on existing exported stores fragile.
- **Requirements**:
  1. Emit a deterministic migration runner in generated `server/index.mjs` (or `server/migrations.mjs`) that creates `schema_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)`.
  2. Read sorted `*.sql` files from `backend/database/migrations/`, skip already-applied IDs (verifying checksum mismatch throws a clear startup error), and apply pending migrations inside individual transactions.
  3. Expose a CLI flag `node server/index.mjs --migrate-only` that runs migrations and exits `0` without binding an HTTP port.
- **Invariants**:
  - Re-running startup or `--migrate-only` on an already-initialized `store.sqlite` preserves all existing products, users, orders, and audit logs.
- **Verification**:
  - `npx vitest run packages/generator/tests/generator.test.ts`
  - Add a live test spawning migration twice on the same SQLite DB, adding a `002_test.sql` migration, verifying it runs exactly once, and verifying tampered checksum detection.

---

### [x] T10 — Structured JSON logging, redaction & `/api/health/ready` in exports — commit bf006a0, 10 storeSecurity+generator / 97 total pass
- **Workspace**: `packages/generator`
- **Priority**: P1 | **Depends On**: `T09` | **Parallel Group**: `C2`
- **Target Files**:
  - `packages/generator/src/storeSecurity.ts`
  - `packages/generator/src/exports.ts`
  - `packages/generator/tests/storeSecurity.test.ts`
- **Current Gap**:
  - Generated Fastify stores have basic health checks and security headers, but lack uniform request correlation IDs, structured JSON log redaction verification, and a readiness probe testing SQLite writability/migrations.
- **Requirements**:
  1. Propagate or generate `x-request-id` (validated safe charset, max 64 chars) on every HTTP request and echo it in response headers and structured logs.
  2. Configure Fastify/custom logger redaction paths (`req.headers.authorization`, `req.headers.cookie`, `*.password`, `*.apiKey`, `*.vnp_SecureHash`) and add a unit test inspecting captured log output during authenticated login, VNPay callback, and support-chat requests to assert zero secret leakage.
  3. Add `GET /api/health/ready` returning HTTP `200` with `{ ok: true, db: 'ok', migrationsApplied: <n> }` when SQLite `SELECT 1` succeeds and HTTP `503` if DB is unavailable.
- **Invariants**:
  - No PII or credentials in any log line or `/api/health/ready` response.
- **Verification**:
  - `npx vitest run packages/generator/tests/storeSecurity.test.ts packages/generator/tests/generator.test.ts`

---

### [x] T11 — Cross-platform `backup.mjs` & `restore.mjs` with SHA-256 verification — commit f86de4a, 6 generator / 98 total pass
- **Workspace**: `packages/generator`
- **Priority**: P1 | **Depends On**: `T09` | **Parallel Group**: `C2`
- **Target Files**:
  - `packages/generator/src/exports.ts`
  - `packages/generator/tests/generator.test.ts`
- **Current Gap**:
  - Exported full-stack bundles emit Windows-only `backup.bat`, with no cross-platform Node backup/restore tooling or integrity checksum verification for Linux/macOS servers and CI agents.
- **Requirements**:
  1. Emit `scripts/backup.mjs` using SQLite `VACUUM INTO` (safe while DB is live in WAL mode) to write `<outDir>/store-<timestamp>.sqlite` plus `<outDir>/store-<timestamp>.sqlite.sha256`.
  2. Emit `scripts/restore.mjs --from <backup.sqlite>` that verifies the `.sha256` checksum before atomically replacing the target database (backing up the previous DB to `.pre-restore.bak`), refusing to restore on checksum mismatch or path traversal.
  3. Wire `"backup"` and `"restore"` scripts in the generated `package.json` while keeping `backup.bat` working on Windows.
- **Invariants**:
  - Backup must not corrupt or lock an active SQLite database; restore must fail closed on tampered checksums.
- **Verification**:
  - `npx vitest run packages/generator/tests/generator.test.ts`
  - Add an integration test that creates orders in a generated store, runs `scripts/backup.mjs`, mutates/deletes data, runs `scripts/restore.mjs`, verifies original orders are restored, and confirms corrupted backup checksums are rejected with non-zero exit code.

---

### [x] T12 — RAG BM25 retrieval, Vietnamese diacritic folding & citation verifier — commit b1346c9, 12 supportChat / 101 total pass
- **Workspace**: `packages/generator`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `C`
- **Target Files**:
  - `packages/generator/src/supportChatEmitter.ts`
  - `packages/generator/src/supportChatContract.ts`
  - `packages/generator/tests/supportChat.test.ts`
- **Current Gap**:
  - Local support-chat retrieval can miss relevant Vietnamese policy documents when users type without diacritics (e.g., `"doi tra hang"`, `"giao hang"`, `"thanh toan vnpay"`) or with minor phrasing differences, and should strictly verify every citation ID returned by DeepSeek.
- **Requirements**:
  1. Implement deterministic diacritic-folded tokenization (`NFD` strip combining marks + `đ/Đ -> d`) and BM25 chunk scoring in `packages/generator/src/supportChatEmitter.ts`.
  2. Add a post-LLM citation verifier: any citation ID returned by DeepSeek that does not exist in the retrieved top-K public chunk set must be stripped; if zero valid citations remain for a policy-grounded query, trigger the safe support-ticket handoff fallback instead of returning an ungrounded answer.
  3. Verify sensitive/admin/customer tables and `.env` keys remain strictly excluded from the RAG index.
- **Invariants**:
  - Zero external vector DB dependency; 100% deterministic local retrieval; zero API key or customer PII exposure to client.
- **Verification**:
  - `npx vitest run packages/generator/tests/supportChat.test.ts`
  - Add tests for diacritic-less Vietnamese queries (`"chinh sach doi tra"` matching `"Chính sách đổi trả"`), hallucinated citation rejection, and empty-evidence handoff.

---

### [x] T13 — Order lifecycle state machine & atomic stock/quota reconciliation — commit f75248e, 9 sales+vnpay / 104 total pass
- **Workspace**: `packages/generator`
- **Priority**: P0 | **Depends On**: `T09` | **Parallel Group**: `C2`
- **Target Files**:
  - `packages/generator/src/salesServerTemplate.ts`
  - `packages/generator/src/vnpay.ts`
  - `packages/generator/src/exports.ts`
  - `packages/generator/tests/sales.test.ts`
  - `packages/generator/tests/vnpay.test.ts`
- **Current Gap**:
  - Order status updates, VNPay cancellations/failures, and admin status mutations need a single canonical transition table to guarantee stock and flash-sale quotas can never be double-restored or moved out of terminal states.
- **Requirements**:
  1. Define an explicit `ALLOWED_ORDER_TRANSITIONS` state machine (`pending -> paid | processing | cancelled | expired`, `paid -> processing | shipped | refunded`, `processing -> shipped | cancelled`, `shipped -> delivered | refunded`, terminal states `delivered`, `cancelled`, `expired`, `refunded`).
  2. Enforce state transition validation in `PATCH /api/admin/orders/:id/status`, payment IPN/return handlers, and expiry sweeps, returning HTTP `409 Conflict` with error code `INVALID_ORDER_TRANSITION` on illegal moves.
  3. Track a `restocked_at` timestamp column (via migration) so stock and flash-sale quota restoration executes inside an atomic transaction (`WHERE id = ? AND restocked_at IS NULL`) at most once even under concurrent cancel + IPN failure requests.
- **Invariants**:
  - Concurrent duplicate cancellations or duplicate VNPay IPNs must never inflate product stock above original levels.
- **Verification**:
  - `npx vitest run packages/generator/tests/sales.test.ts packages/generator/tests/vnpay.test.ts`
  - Add parallel `Promise.all` race tests for simultaneous admin cancel + VNPay fail IPN and illegal terminal-state transitions (`delivered -> cancelled`).

---

### [x] T14 — OpenAPI 3.1 contract emission & live route conformance tests — `09769bf`, 5 openApi / 109 total tests pass
- **Workspace**: `packages/generator`
- **Priority**: P2 | **Depends On**: `T10`, `T13` | **Parallel Group**: `C3`
- **Target Files**:
  - `packages/generator/src/emitters/openApiEmitter.ts` (new)
  - `packages/generator/src/exports.ts`
  - `packages/generator/tests/openApi.test.ts` (new)
- **Current Gap**:
  - Exported full-stack stores expose 15+ REST endpoints across catalog, cart, checkout, orders, auth, support tickets, support chat, flash sales, VNPay, and admin APIs, with no machine-readable API specification for downstream AI agents or external integrators.
- **Requirements**:
  1. Emit `backend/openapi.json` (valid OpenAPI 3.1.0 JSON) covering every active route emitted for the project (dynamically omitting disabled optional modules such as VNPay or support chat if not enabled).
  2. Include bearerAuth security scheme annotations on authenticated/admin routes and request/response schemas for core resources (`Product`, `Order`, `SupportTicket`, `HealthReady`, `ErrorResponse`).
  3. Add `packages/generator/tests/openApi.test.ts` validating the emitted spec structure and verifying via live Fastify `app.inject()` / HTTP calls that every documented GET/POST public & admin route responds with a documented status code and JSON shape.
- **Invariants**:
  - Spec emission must never expose secrets, private keys, or internal filesystem paths.
- **Verification**:
  - `npx vitest run packages/generator/tests/openApi.test.ts`

---

## Track D: Studio UI, Performance & Template Library

### [x] T15 — Eliminate 1.46 MB Studio bundle bloat (replace `lucide-react` wildcard) — `619f86e`, 5 templates / 110 total tests pass
- **Workspace**: `packages/templates`, `apps/studio`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `D`
- **Target Files**:
  - `packages/templates/src/runtime/helpers.tsx`
  - `apps/studio/vite.config.ts`
  - `apps/studio/src/App.tsx`
  - `KNOWN_ISSUES.md`
  - `packages/templates/tests/templates.test.tsx`
- **Current Gap**:
  - `packages/templates/src/runtime/helpers.tsx` line 2 uses `import * as LucideIcons from 'lucide-react'`, defeating tree-shaking and inflating the `apps/studio` production bundle to ~1.46 MB (~326 kB gzipped), as tracked in `KNOWN_ISSUES.md` #3.
- **Requirements**:
  1. Replace `import * as LucideIcons from 'lucide-react'` with an explicit, curated `ICON_MAP` containing every icon referenced across all 100 templates and starter projects, plus a safe fallback icon (`HelpCircle` or `Box`) for unknown icon names.
  2. Lazy-load heavy Studio tabs (`StoreManagementPanel`, `PublishPanel`, `AiAssistantPanel`, `CommandEditor`) via `React.lazy` + `Suspense`, and add `build.rollupOptions.output.manualChunks` in `apps/studio/vite.config.ts` (splitting `react-vendor`, `dnd-vendor`, `studio-app`).
  3. Update `KNOWN_ISSUES.md` #3 with the measured post-optimization chunk sizes.
- **Invariants**:
  - Every icon name used in `packages/templates` and `examples/*.dsl.md` still renders an SVG icon (verified programmatically).
  - Main JS entry chunk must build under `500 kB` uncompressed (and `< 160 kB` gzipped).
- **Verification**:
  - `npm --workspace=@templateforge/studio run build` (assert no Vite `> 500 kB` chunk warning)
  - `npx vitest run packages/templates/tests/templates.test.tsx`

---

### [x] T16 — Automated Playwright accessibility & keyboard navigation suite — commit cbf4056, 14 e2e / 295 unit tests pass (headless Edge 158, Ubuntu 26.04)
- **Workspace**: `apps/studio`, `tests/e2e`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `D`
- **Target Files**:
  - `apps/studio/src/App.tsx`
  - `apps/studio/src/components/TopToolbar.tsx`
  - `apps/studio/src/components/AiAssistantPanel.tsx`
  - `apps/studio/src/components/RightInspector.tsx`
  - `tests/e2e/a11y.spec.ts` (new)
- **Current Gap**:
  - Existing Playwright tests (`tests/e2e/mvp.spec.ts`) verify functional flows, but do not assert keyboard-only tab navigation, modal/drawer `Escape` dismissal, focus restoration, accessible names on icon-only buttons, or `prefers-reduced-motion` behavior.
- **Requirements**:
  1. Audit interactive controls in `apps/studio/src/components/` and ensure every icon-only `<button>` has an explicit `aria-label`, modals/drawers set `role="dialog"` + `aria-modal="true"`, and `Escape` closes drawers and returns focus to the trigger.
  2. Create `tests/e2e/a11y.spec.ts` testing Desktop (`1440x900`) and Mobile (`390x844`) viewports:
     - Zero `<button>` or `<a>` elements with empty accessible name.
     - Keyboard `Tab`/`Enter`/`Escape` flow opens and closes AI panel and switches primary tabs (`Design`, `Preview`, `Commands`, `Data`, `Publish`).
     - `page.emulateMedia({ reducedMotion: 'reduce' })` verifies zero blocking infinite animations and intact interactivity.
- **Invariants**:
  - Existing `tests/e2e/mvp.spec.ts` selectors and flows remain passing.
- **Verification**:
  - `npx playwright test tests/e2e/a11y.spec.ts tests/e2e/mvp.spec.ts`

---

### [x] T17 — 100-template render smoke test & Studio-vs-Generator parity audit — `d4e6fce`, 101 templates+generator / 200 total tests pass
- **Workspace**: `packages/templates`, `packages/generator`
- **Priority**: P1 | **Depends On**: `T15` | **Parallel Group**: `D2`
- **Target Files**:
  - `packages/templates/tests/templates.test.tsx`
  - `packages/generator/tests/generator.test.ts`
  - `packages/generator/src/emitters/coreEmitters.ts`
  - `packages/generator/src/emitters/domainEmitters.ts`
- **Current Gap**:
  - `packages/templates` registers 100 templates across 10 categories, while `packages/generator` emits standalone TSX for them independently. Drift between registered template IDs/props and generator emitters can silently produce fallback stubs in exported apps.
- **Requirements**:
  1. Add a parameterized Vitest test in `packages/templates/tests/templates.test.tsx` iterating over every non-`CompleteProject` template in `defaultRegistry`:
     - Verify every `propsSchema` field has a valid editor type and default value.
     - Render each template inside `AppRuntimeProvider` (using `@testing-library/react` or `react-dom/server` `renderToStaticMarkup`) and assert zero thrown exceptions and non-empty markup.
  2. Add a parity test in `packages/generator/tests/generator.test.ts` verifying every registered visual/ecommerce/business/data/layout/ui/auth/device/chart template ID resolves cleanly in `generateAppFiles()` without throwing or producing unresolved import/TypeScript errors.
  3. Fix any missing emitter cases or mismatched prop names uncovered by the parity audit.
- **Invariants**:
  - Template count (>= 100) and existing canonical IDs/aliases remain intact.
- **Verification**:
  - `npx vitest run packages/templates/tests/templates.test.tsx packages/generator/tests/generator.test.ts`

---

### [x] T18 — IndexedDB versioned migration, quota recovery & export secret guard — `22d1879`, 9 storage / 209 total tests pass
- **Workspace**: `apps/studio`
- **Priority**: P2 | **Depends On**: `T05` | **Parallel Group**: `D2`
- **Target Files**:
  - `apps/studio/src/storage/indexedDb.ts`
  - `apps/studio/src/store/useStudioStore.ts`
  - `apps/studio/tests/storage.test.ts` (new)
  - `vitest.config.ts`
- **Current Gap**:
  - `apps/studio` currently has no dedicated unit test coverage for IndexedDB failure modes (`QuotaExceededError`, corrupted JSON records, schema upgrade on load) or verifying that `stripSecrets()` runs on every client-side JSON/DSL export path.
- **Requirements**:
  1. Add resilient error handling in `apps/studio/src/storage/indexedDb.ts` for `QuotaExceededError` and corrupted records (returning typed recovery errors instead of crashing Studio bootstrap).
  2. Ensure every project load path invokes `migrateProject()` and every JSON/TXT/ZIP export path passes through `stripSecrets()`.
  3. Add unit tests in `apps/studio/tests/storage.test.ts` (registered in `vitest.config.ts`) testing storage adapter read/write/quota failure, corrupted record recovery, and secret stripping on export.
- **Invariants**:
  - Design modifications continue isolating and preserving operational store preview data (`tf_preview_<projectId>`).
- **Verification**:
  - `npx vitest run apps/studio/tests/storage.test.ts`

---

## Track E: Build Agent, Cross-Platform Tooling & CI Quality Gates

### [x] T19 — Cross-platform `build-agent` SDK detection, build queue & error codes — `5b2f703`, 6 build-agent / 213 total tests pass
- **Workspace**: `apps/build-agent`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `E`
- **Target Files**:
  - `apps/build-agent/src/envCheck.ts`
  - `apps/build-agent/src/builder.ts`
  - `apps/build-agent/src/app.ts`
  - `apps/build-agent/tests/agent.test.ts`
- **Current Gap**:
  - `detectEnvironment()` in `apps/build-agent/src/envCheck.ts` only checks `npm-cli.js` beside `process.execPath` (failing on Linux/macOS installs where `npm` is in `/usr/bin/npm` or nvm/fnm shims) and omits common macOS/Linux Android SDK locations (`~/Library/Android/sdk`, `/opt/android-sdk`).
  - Concurrent build requests are not serialized with bounded queuing, and error responses use free-form strings instead of stable machine-readable error codes.
- **Requirements**:
  1. Add `npm --version` fallback via `PATH` when sibling `npm-cli.js` is absent, and expand Android SDK discovery to include `~/Library/Android/sdk` (macOS) and `/opt/android-sdk` / `/usr/lib/android-sdk` (Linux).
  2. Add a bounded FIFO build queue (concurrency = 1, max queue depth = 5; reject overflow with HTTP `429` and code `ERR_BUILD_QUEUE_FULL`) in `apps/build-agent/src/builder.ts`.
  3. Attach stable error codes (`ERR_UNAUTHORIZED`, `ERR_ORIGIN_FORBIDDEN`, `ERR_PATH_TRAVERSAL`, `ERR_JDK_UNSUPPORTED`, `ERR_ANDROID_SDK_MISSING`, `ERR_BUILD_QUEUE_FULL`, `ERR_BUILD_FAILED`) to all error JSON payloads while retaining human-readable `message` and `instructions`.
- **Invariants**:
  - Loopback-only binding (`127.0.0.1`), Bearer pairing auth, Origin allowlist, and path-traversal guards remain strictly enforced.
- **Verification**:
  - `npx vitest run apps/build-agent/tests/agent.test.ts`
  - Add unit tests for Linux/macOS SDK paths, `npm` PATH fallback, queue serialization + overflow `429`, and structured error codes.

---

### [x] T20 — Unified agent verification harness (`scripts/verify-all.mjs --json`) — `d89d86b`, 5/5 offline stages / 213 Vitest tests pass
- **Workspace**: `scripts/`, root
- **Priority**: P0 | **Depends On**: `T06`, `T09`, `T10`, `T15` | **Parallel Group**: `F`
- **Target Files**:
  - `scripts/verify-all.mjs` (new)
  - `package.json`
  - `README.md`
  - `COMMAND_REFERENCE.md`
- **Current Gap**:
  - Agents must manually chain 6+ separate commands (`typecheck`, `build`, `vitest`, `dsl:compile`, generated store build/smoke, legacy `server.js` syntax check) and parse unstructured text logs to verify end-to-end health.
- **Requirements**:
  1. Create `scripts/verify-all.mjs` wired to `"verify:agent": "node scripts/verify-all.mjs"` in root `package.json`, supporting `--json`, `--skip-e2e`, and `--keep-temp` flags.
  2. Execute in order and record duration + exit code + concise summary for each stage:
     - Stage 1: `npm run typecheck`
     - Stage 2: `npm run build` (including Studio bundle size check `< 500 kB` main chunk)
     - Stage 3: `npm test` (Vitest across all workspaces)
     - Stage 4: `node --check server.js && node --check starter-projects.js` (legacy game studio syntax guard)
     - Stage 5: `dsl:compile --check` + full-stack export of `examples/ecommerce.dsl.md` and `examples/ecommerce-advanced.dsl.md` into an OS temp directory, running `--migrate-only` and live `/api/health/ready` smoke check
     - Stage 6 (unless `--skip-e2e`): `npm run test:e2e`
  3. Always clean up temp directories in `finally` (unless `--keep-temp`), emit a deterministic JSON report when `--json` is set, and exit non-zero on the first failed required stage (or after collecting all stage statuses with `--continue-on-error`).
  4. Document `npm run verify:agent` in `COMMAND_REFERENCE.md` and `README.md`.
- **Invariants**:
  - Zero leftover temporary files in the repository working tree after execution (`git status --porcelain` unchanged).
  - No live paid DeepSeek API calls required during offline verification (mock/fixture mode only).
- **Verification**:
  - `npm run verify:agent -- --skip-e2e --json` exits `0` with valid JSON report where all stages pass.
  - `git status --porcelain` shows no untracked temp files after run.

---

## Track G: Core Engine, Actions, Security & Undo/Redo (`packages/core`)

### [x] T21 — Action engine recursion guard, safe expression eval & trace log — `ed2cc63`, 26 core / 217 total tests pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `G`
- **Target Files**:
  - `packages/core/src/actions/engine.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - Chained UI actions in `packages/core/src/actions/engine.ts` need an explicit recursion/step cap and structured execution trace to prevent infinite action loops and aid debugging.
- **Requirements**:
  1. Add a configurable `maxDepth` (default `16`) and `maxSteps` (default `64`) guard in `packages/core/src/actions/engine.ts`, throwing a typed `ActionExecutionLimitError` when exceeded.
  2. Ensure template interpolation / condition evaluation rejects prototype-chain keys (`__proto__`, `constructor`, `prototype`) and never invokes `eval` or `Function`.
  3. Return an optional structured execution trace (`{ step, actionType, target, durationMs, status }`) for tests and Studio inspection.
- **Invariants**:
  - Zero `eval` / `new Function` usage; existing valid action flows execute identically.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`
  - Add unit tests covering cyclic action chains, prototype-key interpolation rejection, and execution trace output.

---

### [x] T22 — History manager snapshot compaction & bounded stack cap — `b47e718`, 30 core / 221 total tests pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `G`
- **Target Files**:
  - `packages/core/src/history/history.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - `HistoryManager` in `packages/core/src/history/history.ts` should enforce a bounded undo stack, deduplicate consecutive identical snapshots, and verify redo-stack clearing on new mutations.
- **Requirements**:
  1. Enforce a configurable `maxEntries` cap (default `50`), evicting the oldest entry in O(1)/bounded memory when exceeded.
  2. Skip pushing no-op snapshots when serialized state equals the current top entry.
  3. Guarantee `undo()` / `redo()` return deep-cloned/immutable snapshots so caller mutations never corrupt stored history frames.
- **Invariants**:
  - `canUndo` / `canRedo` flags remain accurate after `push`, `undo`, `redo`, and `clear`.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`

---

### [x] T23 — Security validator hardening (`assertSafeObject`, `sanitizeCsvCell`, `isSafeUrl`) — `25287c6`, 35 core / 226 total tests pass
- **Workspace**: `packages/core`
- **Priority**: P0 | **Depends On**: None | **Parallel Group**: `G`
- **Target Files**:
  - `packages/core/src/security/validators.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - Edge cases in nested arrays/objects, leading-whitespace CSV formula payloads (`\t=1+1`, `\r@SUM(...)`), and obfuscated URL schemes (`java\tscript:`, protocol-relative `//evil.com` when strict HTTPS/relative is expected) need explicit hardening.
- **Requirements**:
  1. Ensure `assertSafeObject()` recursively traverses nested plain objects and arrays (with cycle/depth protection) to reject `__proto__`, `constructor`, and `prototype` keys everywhere.
  2. Harden `sanitizeCsvCell()` against leading whitespace/control characters before `=`, `+`, `-`, `@`, `\t`, `\r` and properly quote/escape embedded quotes and newlines.
  3. Harden `isSafeUrl()` to reject control characters, `javascript:`, `vbscript:`, `data:text/html`, and malformed URLs while permitting safe `https:`, `http:`, `mailto:`, `tel:`, and relative `/` paths.
- **Invariants**:
  - `stripSecrets()` continues redacting all API keys, secrets, and tokens recursively.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`

---

### [x] T24 — Template lockfile integrity verifier (`verifyTemplateLock`) — commit 665cd8d, 41 core / 232 total pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: `T05` | **Parallel Group**: `G2`
- **Target Files**:
  - `packages/core/src/registry/registry.ts`
  - `packages/core/src/registry/types.ts`
  - `packages/core/src/index.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - `generateTemplateLock()` emits `template-lock.json`, but there is no `verifyTemplateLock(project, lockfile, registry)` API to detect missing templates, major-version mismatches, or tampered lock entries before export.
- **Requirements**:
  1. Implement and export `verifyTemplateLock()` returning `{ valid: boolean, missing: string[], versionMismatches: Array<{ id, expected, actual }>, warnings: string[] }`.
  2. Support semver minor/patch compatibility while flagging major-version drift or unknown template IDs.
  3. Add unit tests covering valid lockfiles, missing templates, major-version drift, and alias resolution.
- **Invariants**:
  - Existing `generateTemplateLock()` output format remains 100% backward-compatible.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`

---

### [x] T25 — Commerce coupon redemption caps, min-subtotal & CSV export hardening — commit 83d492e, 15 sales / 56 core+sales / 236 total pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: `T08` | **Parallel Group**: `G2`
- **Target Files**:
  - `packages/core/src/commerce/store.ts`
  - `packages/core/tests/sales.test.ts`
- **Current Gap**:
  - Coupon validation and order CSV export in `packages/core/src/commerce/store.ts` need explicit test coverage and enforcement for `minSubtotal`, `maxUses` / per-customer caps, expiration timestamps, and CSV formula sanitization on customer-supplied fields.
- **Requirements**:
  1. Enforce `minSubtotal`, `expiresAt`, and `maxUses` deterministically during coupon application and checkout, returning typed error codes (`COUPON_EXPIRED`, `COUPON_MIN_SUBTOTAL`, `COUPON_USAGE_LIMIT`).
  2. Ensure CSV order export passes every customer/product/address cell through `sanitizeCsvCell()`.
  3. Add boundary tests in `packages/core/tests/sales.test.ts` for expired coupons, below-minimum subtotals, exhausted usage caps, and formula-injection strings (`=CMD|...`).
- **Invariants**:
  - Minor-unit integer arithmetic invariant (`total === subtotal - discount + shipping + tax`) remains exact.
- **Verification**:
  - `npx vitest run packages/core/tests/sales.test.ts packages/core/tests/core.test.ts`

---

## Track H: Studio Server, Auth, Audit & Demo Catalog (`apps/server`, `packages/core`)

### [x] T26 — AES-256-GCM key rotation & tamper/wrong-key error handling — commit 66ba46d, 19 server / 241 total pass
- **Workspace**: `apps/server`
- **Priority**: P1 | **Depends On**: `T01` | **Parallel Group**: `H`
- **Target Files**:
  - `apps/server/src/crypto.ts`
  - `apps/server/src/db.ts`
  - `apps/server/tests/server.test.ts`
- **Current Gap**:
  - `apps/server/src/crypto.ts` encrypts stored DeepSeek API keys with AES-256-GCM, but lacks a key-rotation helper (`reencryptSecret`) and explicit tests for tampered ciphertext, truncated auth tags, and wrong master keys.
- **Requirements**:
  1. Add `rotateEncryptionKey(oldKey, newKey, payload)` (or `reencryptStoredApiKey`) in `apps/server/src/crypto.ts` and wire a safe DB migration helper on `StudioDatabase`.
  2. Throw typed `SecretDecryptionError` on invalid GCM auth tags or malformed envelopes without leaking plaintext or key bytes in error messages.
  3. Add unit tests covering round-trip encryption, key rotation, tampered ciphertext rejection, and wrong-key failure.
- **Invariants**:
  - Raw API keys and master encryption secrets never appear in logs or thrown error messages.
- **Verification**:
  - `npx vitest run apps/server/tests/server.test.ts`

---

### [x] T27 — Relevant-template retriever determinism, alias boost & budget cap — commit 9e57af7, 45 core / 245 total pass
- **Workspace**: `packages/core`
- **Priority**: P1 | **Depends On**: `T02` | **Parallel Group**: `H`
- **Target Files**:
  - `packages/core/src/ai/retriever.ts`
  - `packages/core/tests/core.test.ts`
- **Current Gap**:
  - `packages/core/src/ai/retriever.ts` selects relevant templates for AI planner prompts, but needs deterministic tie-breaking, alias/tag matching, and a strict max-result / character budget cap.
- **Requirements**:
  1. Ensure ties in relevance score break deterministically by template ID ascending.
  2. Boost exact template ID and alias matches, and enforce `maxResults` and `maxPromptChars` caps cleanly.
  3. Add unit tests covering deterministic ordering, alias hits, empty query fallback, and budget truncation.
- **Invariants**:
  - Zero network calls; 100% deterministic output for identical inputs.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts`

---

### [x] T28 — Project audit oscillation & no-op repair loop detection — commit 4fbeed9, 7 focused / 297 unit / 14 e2e pass
- **Workspace**: `apps/server`, `packages/core`
- **Priority**: P1 | **Depends On**: `T04` | **Parallel Group**: `H2`
- **Target Files**:
  - `apps/server/src/audit/handler.ts`
  - `packages/core/src/ai/auditSpec.ts`
  - `apps/server/tests/projectAudit.test.ts`
- **Current Gap**:
  - `ProjectAuditHandler` can spend all retry attempts if the AI planner repeatedly emits no-op patches or oscillates between two broken states.
- **Requirements**:
  1. Compute a deterministic structural fingerprint of `Project` after each repair attempt in `ProjectAuditHandler`.
  2. Detect repeated fingerprints (no-op or oscillation) and terminate early with a clear `stopReason: 'no_progress'` / `'oscillation_detected'` diagnostic instead of burning remaining attempts.
  3. Add deterministic unit tests with mocked `plan` callbacks producing identical/oscillating projects.
- **Invariants**:
  - Existing `ProjectAuditResult` Zod validation remains intact.
- **Verification**:
  - `npx vitest run apps/server/tests/projectAudit.test.ts`

---

### [x] T29 — Server demo catalog idempotency & `seed-demo-catalog --verify` — commit 7bef5a9, 23 server / 249 total pass
- **Workspace**: `apps/server`, `packages/core`, `scripts/`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `H`
- **Target Files**:
  - `apps/server/src/demoCatalog.ts`
  - `packages/core/src/demo/catalog.ts`
  - `scripts/seed-demo-catalog.mjs`
  - `apps/server/tests/server.test.ts`
- **Current Gap**:
  - `scripts/seed-demo-catalog.mjs` and `apps/server/src/demoCatalog.ts` need automated verification proving repeated seeding is idempotent and adding `--dry-run` / `--verify` flags for CI checks.
- **Requirements**:
  1. Support `--dry-run` and `--verify` in `scripts/seed-demo-catalog.mjs` (validating catalog schema, non-empty slugs/SKUs, and valid image URLs via `isSafeUrl()` without mutating disk).
  2. Ensure repeated calls to `seedDemoCatalog()` do not duplicate products, categories, or collections.
  3. Add unit tests verifying idempotency and catalog integrity.
- **Invariants**:
  - Zero secret or PII values in demo catalog fixtures.
- **Verification**:
  - `npx vitest run apps/server/tests/server.test.ts`
  - `node scripts/seed-demo-catalog.mjs --verify`

---

### [x] T30 — Server body size limits, CORS allowlist & AI history pagination bounds — commit 90f04d7, 26 server / 252 total pass
- **Workspace**: `apps/server`
- **Priority**: P0 | **Depends On**: `T26` | **Parallel Group**: `H2`
- **Target Files**:
  - `apps/server/src/app.ts`
  - `apps/server/src/db.ts`
  - `apps/server/tests/server.test.ts`
- **Current Gap**:
  - `apps/server` endpoints need explicit regression tests and bounds for oversized JSON payloads (`413`), strict CORS origin allowlisting, and clamped `limit`/`offset` parameters on `GET /api/ai/history`.
- **Requirements**:
  1. Enforce explicit Fastify `bodyLimit` (e.g., 1 MB) and clamp `limit` (`1..100`, default `20`) / `offset` (`>= 0`) on `listAiHistory()` and `GET /api/ai/history`.
  2. Reject disallowed CORS origins cleanly while permitting configured Studio dev/preview origins.
  3. Add Fastify `inject()` tests verifying `413` on oversized payloads, clamped pagination bounds, and CORS headers.
- **Invariants**:
  - Never expose raw API keys in `/api/ai/config` or `/api/ai/history`.
- **Verification**:
  - `npx vitest run apps/server/tests/server.test.ts`

---

## Track I: Full-Stack Generator, SEO, Support & Checkout (`packages/generator`)

### [x] T31 — VNPay 2.1.0 IPN idempotency, `vnp_Amount` check & replay guard — commit 7aa3abd, 6 vnpay / 253 total pass
- **Workspace**: `packages/generator`
- **Priority**: P1 | **Depends On**: `T13` | **Parallel Group**: `I`
- **Target Files**:
  - `packages/generator/src/vnpay.ts`
  - `packages/generator/tests/vnpay.test.ts`
- **Current Gap**:
  - VNPay IPN handlers must strictly reject `vnp_Amount` mismatches (`amount * 100`), invalid `vnp_SecureHash` signatures, and duplicate IPN callbacks for already-paid orders (`RspCode: '02'`).
- **Requirements**:
  1. Verify HMAC-SHA512 signature using constant-time comparison (`crypto.timingSafeEqual`).
  2. Validate `Number(vnp_Amount) === order.totalMinor * 100` (returning `RspCode: '04'` on mismatch) and return `RspCode: '02'` idempotently if order is already confirmed paid.
  3. Add tests in `packages/generator/tests/vnpay.test.ts` for tampered hash, amount mismatch, replay IPN, and valid confirmation.
- **Invariants**:
  - `VNP_HASH_SECRET` is never logged or echoed in HTTP responses.
- **Verification**:
  - `npx vitest run packages/generator/tests/vnpay.test.ts`

---

### [x] T32 — Exported support ticket lifecycle, rate limiting & admin reply workflow — commit 4a1e538, 12 generator / 255 total pass
- **Workspace**: `packages/generator`
- **Priority**: P1 | **Depends On**: `T09` | **Parallel Group**: `I`
- **Target Files**:
  - `packages/generator/src/emitters/supportBackendEmitter.ts`
  - `packages/generator/src/emitters/supportContracts.ts`
  - `packages/generator/tests/generator.test.ts`
- **Current Gap**:
  - Exported Help Center support ticket routes need explicit state-transition validation (`open -> in_progress -> resolved -> closed`), admin reply persistence, and input length/rate bounds.
- **Requirements**:
  1. Enforce valid ticket status transitions and authenticated admin-only access for listing all tickets and posting admin replies.
  2. Validate ticket subject/message bounds and sanitize output fields against stored XSS.
  3. Add integration tests verifying ticket creation, unauthorized admin access rejection (`401`/`403`), admin reply, and status transition to `resolved`.
- **Invariants**:
  - Customer email/phone PII is never exposed on public endpoints.
- **Verification**:
  - `npx vitest run packages/generator/tests/generator.test.ts`

---

### [x] T33 — Store SEO emitter XML escaping, canonical URLs & JSON-LD validation — commit cea4708, 15 generator / 258 total pass
- **Workspace**: `packages/generator`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `I`
- **Target Files**:
  - `packages/generator/src/emitters/storeSeo.ts`
  - `packages/generator/tests/generator.test.ts`
- **Current Gap**:
  - `sitemap.xml`, `robots.txt`, canonical links, and `Product` / `BreadcrumbList` JSON-LD emitted by `packages/generator/src/emitters/storeSeo.ts` need strict XML/JSON escaping tests for special characters (`&`, `<`, `>`, `"`, `'`, Unicode/Vietnamese slugs).
- **Requirements**:
  1. Escape all XML entities in `sitemap.xml` `<loc>` entries and normalize trailing slashes/origins cleanly.
  2. Ensure JSON-LD `<script type="application/ld+json">` payloads safely escape `</script>` sequences (`<` -> `\u003c`) and parse as valid JSON matching `schema.org/Product` and `schema.org/BreadcrumbList`.
  3. Add unit tests covering special characters, missing base URL fallback, and `robots.txt` disallow rules for `/admin` and `/api/`.
- **Invariants**:
  - Zero unescaped HTML/script injection vectors in generated SEO tags.
- **Verification**:
  - `npx vitest run packages/generator/tests/generator.test.ts`

---

### [x] T34 — Auth companion PBKDF2 constant-time verify & session revocation — commit fc36b72, 55 core+storeSecurity / 263 total pass
- **Workspace**: `packages/generator`, `packages/core`
- **Priority**: P1 | **Depends On**: `T10` | **Parallel Group**: `I2`
- **Target Files**:
  - `packages/generator/src/authCompanionTemplate.ts`
  - `packages/core/src/auth/companion.ts`
  - `packages/core/src/auth/localAuth.ts`
  - `packages/core/tests/core.test.ts`
  - `packages/generator/tests/storeSecurity.test.ts`
- **Current Gap**:
  - Auth companion password verification and session tokens need explicit tests for constant-time hash comparison, expired session rejection, and logout token revocation.
- **Requirements**:
  1. Ensure PBKDF2 password verification uses `crypto.timingSafeEqual` on equal-length buffers.
  2. Implement/verify explicit session expiration (`expiresAt`) and server-side logout revocation so revoked tokens fail with `401`.
  3. Add tests in `packages/core/tests/core.test.ts` and `packages/generator/tests/storeSecurity.test.ts` covering expired sessions, revoked tokens, and invalid passwords.
- **Invariants**:
  - Password hashes and session secrets are never returned in user profile payloads.
- **Verification**:
  - `npx vitest run packages/core/tests/core.test.ts packages/generator/tests/storeSecurity.test.ts`

---

### [x] T35 — Deterministic `generateAppFiles()` hash & zero-placeholder-import audit — commit ce1d0d0, 18 generator / 266 total pass
- **Workspace**: `packages/generator`
- **Priority**: P2 | **Depends On**: `T14`, `T33` | **Parallel Group**: `I2`
- **Target Files**:
  - `packages/generator/src/generate.ts`
  - `packages/generator/src/exports.ts`
  - `packages/generator/tests/generator.test.ts`
- **Current Gap**:
  - Repeated calls to `generateAppFiles()` / full-stack export for the same normalized `Project` should produce byte-identical file maps (deterministic ordering, no unseeded timestamps) with zero unresolved local imports.
- **Requirements**:
  1. Audit `generateAppFiles()` and full-stack export emitters so generated file paths and contents are deterministic for identical inputs.
  2. Add a static import-resolution test verifying every relative `./` or `../` import in generated `.ts`/`.tsx`/`.mjs` files resolves to an emitted file in the output map.
  3. Fix any non-deterministic object key ordering or missing relative import uncovered.
- **Invariants**:
  - `stripSecrets()` remains enforced across all exported config/project artifacts.
- **Verification**:
  - `npx vitest run packages/generator/tests/generator.test.ts`

---

## Track J: Templates, Studio UI & State Management (`packages/templates`, `apps/studio`)

### [x] T36 — CompleteProject templates (`15` presets) schema & DSL lint suite — commit ee8132f, 107 templates / 282 total pass
- **Workspace**: `packages/templates`, `packages/core`
- **Priority**: P1 | **Depends On**: `T15` | **Parallel Group**: `J`
- **Target Files**:
  - `packages/templates/src/projects/completeProjects.ts`
  - `packages/templates/tests/templates.test.tsx`
- **Current Gap**:
  - While individual component templates are smoke-tested, the 15 `CompleteProject` presets in `packages/templates/src/projects/completeProjects.ts` also need automated validation against `ProjectSchema`, `migrateProject()`, and `serializeProjectToCommands()` + `lintCommandScript()`.
- **Requirements**:
  1. Add a parameterized Vitest suite iterating over all `CompleteProject` entries in `packages/templates/src/projects/completeProjects.ts`.
  2. Assert each preset passes `ProjectSchema.parse()`, `migrateProject()`, `stripSecrets()`, and serializes to DSL commands that pass `lintCommandScript()` with zero errors.
  3. Fix any preset metadata, broken component reference, or schema warning discovered.
- **Invariants**:
  - All 15 CompleteProject presets remain registered and intact.
- **Verification**:
  - `npx vitest run packages/templates/tests/templates.test.tsx`

---

### [x] T37 — Studio store undo/redo, selection reset & dirty-state unit tests — commit 0d37b3e, 8 store / 290 total pass
- **Workspace**: `apps/studio`
- **Priority**: P1 | **Depends On**: `T18` | **Parallel Group**: `J`
- **Target Files**:
  - `apps/studio/src/store/useStudioStore.ts`
  - `apps/studio/tests/store.test.ts` (new)
  - `vitest.config.ts`
- **Current Gap**:
  - `apps/studio/src/store/useStudioStore.ts` coordinates project state, page switching, component selection, and undo/redo without dedicated Vitest unit tests.
- **Requirements**:
  1. Create `apps/studio/tests/store.test.ts` (registered in `vitest.config.ts`) testing `addComponent`, `updateComponentProps`, `removeComponent`, `undo`, `redo`, and `setActivePage` selection clearing.
  2. Verify deleting a selected component clears `selectedComponentId` cleanly instead of leaving a dangling ID.
  3. Verify `applyCommands` mutations integrate cleanly with undo/redo history.
- **Invariants**:
  - Store preview data (`tf_preview_<projectId>`) remains isolated from design-time undo/redo.
- **Verification**:
  - `npx vitest run apps/studio/tests/store.test.ts`

---

### [x] T38 — Preview namespace isolation & store reset collision guard — commit dd2c184, 12 storage / 293 total pass
- **Workspace**: `apps/studio`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `J`
- **Target Files**:
  - `apps/studio/src/utils/previewNamespace.ts`
  - `apps/studio/src/components/StoreManagementPanel.tsx`
  - `apps/studio/tests/storage.test.ts`
- **Current Gap**:
  - Multi-project preview isolation in `apps/studio/src/utils/previewNamespace.ts` needs explicit unit tests proving keys for project A never overwrite or reset keys for project B, and invalid/empty project IDs are normalized safely.
- **Requirements**:
  1. Sanitize `projectId` in `previewNamespace.ts` to prevent key collisions or `localStorage` prefix spoofing.
  2. Add unit tests in `apps/studio/tests/storage.test.ts` verifying namespace isolation between two projects and scoped `resetPreviewStore` behavior.
- **Invariants**:
  - `tf_preview_<projectId>` prefix convention remains backward-compatible for valid IDs.
- **Verification**:
  - `npx vitest run apps/studio/tests/storage.test.ts`

---

### [x] T39 — Safe download & ZIP export filename sanitization + secret guard — commit 863aa27, 14 focused / 303 unit / 14 e2e pass
- **Workspace**: `apps/studio`
- **Priority**: P1 | **Depends On**: `T15` | **Parallel Group**: `J2`
- **Target Files**:
  - `apps/studio/src/utils/download.ts`
  - `apps/studio/src/components/PublishPanel.tsx`
  - `apps/studio/tests/storage.test.ts`
- **Current Gap**:
  - Exported ZIP/JSON/TXT filenames derived from user-editable project names in `apps/studio/src/utils/download.ts` and `PublishPanel.tsx` need strict sanitization against path separators (`../`, `/`, `\`), control characters, and reserved OS filenames.
- **Requirements**:
  1. Add a deterministic `sanitizeExportFilename(name, ext)` helper in `apps/studio/src/utils/download.ts` stripping unsafe characters, collapsing dots/slashes, and falling back to `templateforge-export` when empty.
  2. Ensure every export path in `PublishPanel.tsx` uses `sanitizeExportFilename()` and `stripSecrets()`.
  3. Add unit tests in `apps/studio/tests/storage.test.ts` covering `../etc/passwd`, `CON`/`NUL` Windows names, Unicode titles, and empty strings.
- **Invariants**:
  - Zero raw secrets in any downloaded file.
- **Verification**:
  - `npx vitest run apps/studio/tests/storage.test.ts`

---

### [x] T40 — DataManager & CommandEditor inline validation & CSV/JSON import guard — commit 18eeaf0, 10 focused / 303 unit / 14 e2e pass
- **Workspace**: `apps/studio`
- **Priority**: P2 | **Depends On**: `T37` | **Parallel Group**: `J2`
- **Target Files**:
  - `apps/studio/src/components/DataManager.tsx`
  - `apps/studio/src/components/CommandEditor.tsx`
  - `apps/studio/tests/store.test.ts`
- **Current Gap**:
  - `DataManager.tsx` JSON/CSV record imports and `CommandEditor.tsx` DSL editing should surface clear inline validation diagnostics (using `assertSafeObject()` and `lintCommandScript()`) before applying mutations.
- **Requirements**:
  1. Validate imported JSON records in `DataManager.tsx` with `assertSafeObject()` and size/array-shape checks, surfacing non-crashing inline error messages on malformed input.
  2. Integrate `lintCommandScript()` diagnostics (line number + rule code) into `CommandEditor.tsx` preview/check feedback.
  3. Add unit tests for helper validation functions in `apps/studio/tests/store.test.ts`.
- **Invariants**:
  - Existing `DataManager` and `CommandEditor` `data-testid` attributes and Playwright selectors remain unchanged.
- **Verification**:
  - `npx vitest run apps/studio/tests/store.test.ts`

---

## Track K: Build Agent, Packaging & Local Hosting (`apps/build-agent`)

### [x] T41 — Build-agent pairing token rotation, constant-time auth & lockout — commit 81b0581, 8 focused / 303 unit pass
- **Workspace**: `apps/build-agent`
- **Priority**: P0 | **Depends On**: `T19` | **Parallel Group**: `K`
- **Target Files**:
  - `apps/build-agent/src/auth.ts`
  - `apps/build-agent/src/app.ts`
  - `apps/build-agent/tests/agent.test.ts`
- **Current Gap**:
  - `apps/build-agent/src/auth.ts` pairing token checks should use `crypto.timingSafeEqual` and enforce temporary backoff/rate-limiting after repeated invalid Bearer attempts.
- **Requirements**:
  1. Use `crypto.timingSafeEqual` for Bearer token verification (handling unequal-length inputs safely without timing leaks).
  2. Add an in-memory consecutive-auth-failure rate limiter returning `429` (`ERR_AUTH_RATE_LIMITED`) after excessive failed attempts, with configurable window for tests.
  3. Add unit tests in `apps/build-agent/tests/agent.test.ts` for constant-time auth, unequal-length token rejection, and rate-limited `429` responses.
- **Invariants**:
  - Loopback binding (`127.0.0.1`) and Origin allowlist remain strictly enforced.
- **Verification**:
  - `npx vitest run apps/build-agent/tests/agent.test.ts`

---

### [x] T42 — Build-agent `realpath` symlink jail & workspace disk-quota cleanup — commit 2ed15cb, 9 focused / 303 unit pass
- **Workspace**: `apps/build-agent`
- **Priority**: P1 | **Depends On**: `T19` | **Parallel Group**: `K`
- **Target Files**:
  - `apps/build-agent/src/workspace.ts`
  - `apps/build-agent/tests/agent.test.ts`
- **Current Gap**:
  - Path traversal guards in `apps/build-agent/src/workspace.ts` should also canonicalize existing parent directories via `fs.realpath` to block symlink escapes and prune stale workspaces beyond a configurable count/age cap.
- **Requirements**:
  1. Resolve existing parent paths with `fs.realpath` and verify containment within the canonicalized workspace root, rejecting symlink escapes with `ERR_PATH_TRAVERSAL`.
  2. Add a bounded workspace retention helper (`pruneOldWorkspaces`, default keep latest `10`) invoked cleanly without deleting active builds.
  3. Add unit tests covering `..` traversal, symlink escape rejection, and old workspace pruning.
- **Invariants**:
  - Never delete files outside the designated `workspaces/` root.
- **Verification**:
  - `npx vitest run apps/build-agent/tests/agent.test.ts`

---

### [x] T43 — Build-agent local HTTP host SPA fallback, MIME types & clean shutdown — commit 80c6376, 10 focused / 303 unit pass
- **Workspace**: `apps/build-agent`
- **Priority**: P1 | **Depends On**: `T19` | **Parallel Group**: `K`
- **Target Files**:
  - `apps/build-agent/src/localHost.ts`
  - `apps/build-agent/tests/agent.test.ts`
- **Current Gap**:
  - `apps/build-agent/src/localHost.ts` serves built Vite `dist/` bundles locally, but needs explicit automated tests for MIME types (`.js`, `.css`, `.svg`, `.json`), SPA `index.html` fallback, `X-Content-Type-Options: nosniff`, path traversal rejection, and clean `stop()`.
- **Requirements**:
  1. Ensure `localHost.ts` sets `X-Content-Type-Options: nosniff`, accurate `Content-Type` headers, and serves `index.html` for extensionless client-side routes while returning `404` for missing static assets and `403` for `..` traversal.
  2. Ensure `stop()` closes all keep-alive sockets cleanly so ports are released immediately.
  3. Add live HTTP tests in `apps/build-agent/tests/agent.test.ts`.
- **Invariants**:
  - Binds exclusively to `127.0.0.1` (loopback).
- **Verification**:
  - `npx vitest run apps/build-agent/tests/agent.test.ts`

---

### [x] T44 — Build-agent job cancellation, log ring-buffer & stale-job recovery — commit f01474b, 12 agent / 310 unit pass
- **Workspace**: `apps/build-agent`
- **Priority**: P1 | **Depends On**: `T19`, `T42` | **Parallel Group**: `K2`
- **Target Files**:
  - `apps/build-agent/src/builder.ts`
  - `apps/build-agent/src/app.ts`
  - `apps/build-agent/tests/agent.test.ts`
- **Current Gap**:
  - Queued or active builds in `apps/build-agent/src/builder.ts` lack a cancellation endpoint, bounded log line storage, and clean status transition when aborted.
- **Requirements**:
  1. Cap per-job stored log lines in `builder.ts` (ring buffer, e.g. max `500` lines) to prevent unbounded memory growth.
  2. Add `DELETE /api/builds/:id` (authenticated) to cancel a queued job immediately or terminate an active child build process cleanly, marking status `cancelled`.
  3. Add unit tests verifying log ring-buffer cap and cancellation of queued builds.
- **Invariants**:
  - Cancelled builds never leave orphaned queue slots blocking subsequent builds.
- **Verification**:
  - `npx vitest run apps/build-agent/tests/agent.test.ts`

---

### [x] T45 — Build-agent `/api/env` Android/JDK remediation contract & docs sync — commit 018d034, 12 agent / 310 unit pass
- **Workspace**: `apps/build-agent`, root
- **Priority**: P2 | **Depends On**: `T41`, `T43` | **Parallel Group**: `K2`
- **Target Files**:
  - `apps/build-agent/src/envCheck.ts`
  - `apps/build-agent/tests/agent.test.ts`
  - `KNOWN_ISSUES.md`
- **Current Gap**:
  - `detectEnvironment()` in `apps/build-agent/src/envCheck.ts` should return a machine-readable remediation array (`{ code, severity, message, fixCommand }`) when JDK != 17/21 or `ANDROID_HOME` is missing, aligned with `KNOWN_ISSUES.md` #1.
- **Requirements**:
  1. Add structured `remediations` entries in `detectEnvironment()` for unsupported JDK major versions (e.g. JDK 25) and missing Android SDK, while keeping `webBuildReady: true` when Node/npm are present.
  2. Add unit tests simulating JDK 25 and JDK 17 + Android SDK environments.
  3. Update `KNOWN_ISSUES.md` #1 if any field names changed.
- **Invariants**:
  - Never report fake `androidBuildReady: true` when JDK 17/21 or Android SDK is absent.
- **Verification**:
  - `npx vitest run apps/build-agent/tests/agent.test.ts`

---

## Track L: Tooling, CI Gates, Documentation & Legacy Guard (`scripts/`, root, `tests/e2e`)

### [x] T46 — Enhance `verify-all.mjs` with `--only`, `--skip`, `--markdown` & `--assert-clean` — commit c955bc2, 5 verification stages / 310 unit pass
- **Workspace**: `scripts/`
- **Priority**: P1 | **Depends On**: `T20` | **Parallel Group**: `L`
- **Target Files**:
  - `scripts/verify-all.mjs`
  - `COMMAND_REFERENCE.md`
- **Current Gap**:
  - `scripts/verify-all.mjs` runs all 6 stages sequentially, but agents doing targeted verification or CI reporting need `--only <stage[,stage]>`, `--skip <stage[,stage]>`, `--markdown` report formatting, and `--assert-clean` to fail if `git status --porcelain` changed during verification.
- **Requirements**:
  1. Add `--only <stages>`, `--skip <stages>`, `--markdown`, and `--assert-clean` flags to `scripts/verify-all.mjs`.
  2. Validate stage names cleanly and exit non-zero on unknown stage names or dirty tree under `--assert-clean`.
  3. Document the new flags in `COMMAND_REFERENCE.md`.
- **Invariants**:
  - Existing `npm run verify:agent -- --skip-e2e --json` contract remains 100% backward-compatible.
- **Verification**:
  - `node scripts/verify-all.mjs --only legacy --json`
  - `npm run verify:agent -- --skip-e2e --json`

---

### [x] T47 — Legacy 2D Game Studio (`server.js`) automated health & starter tests — commit fefa2f8, 2 focused / 310 unit pass
- **Workspace**: root, `tests/`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `L`
- **Target Files**:
  - `server.js`
  - `starter-projects.js`
  - `tests/legacy-server.test.ts` (new)
  - `vitest.config.ts`
- **Current Gap**:
  - Legacy 2D Game Studio (`server.js`, `starter-projects.js`) only has a `node --check` syntax check and no automated HTTP integration test verifying its endpoints and secret isolation.
- **Requirements**:
  1. Add `tests/legacy-server.test.ts` (registered in `vitest.config.ts`) that imports/spawns `server.js` on an ephemeral port (`PORT=0`) with a temp project/DB path if needed.
  2. Verify health/root response (`200`), starter project listing from `starter-projects.js`, and path-traversal rejection (`400`/`403`/`404`).
  3. Ensure `server.js` cleanly shuts down in `afterAll` without leaving background handles.
- **Invariants**:
  - Zero modifications that break `npm start` / `npm run legacy:game-studio` or TemplateForge Studio workspaces.
- **Verification**:
  - `npx vitest run tests/legacy-server.test.ts`

---

### [x] T48 — Examples DSL regression suite (`compile-dsl --check` + `openapi.json`) — commit aa15d0a, 3 focused / 310 unit pass
- **Workspace**: `packages/generator`, `examples/`
- **Priority**: P1 | **Depends On**: None | **Parallel Group**: `L`
- **Target Files**:
  - `packages/generator/tests/examples.test.ts` (new)
  - `examples/ecommerce.dsl.md`
  - `examples/ecommerce-advanced.dsl.md`
- **Current Gap**:
  - Every `.dsl.md` file in `examples/` should be verified together in a dedicated regression suite covering lint, compile, full-stack export, and OpenAPI emission.
- **Requirements**:
  1. Create `packages/generator/tests/examples.test.ts` discovering all `examples/*.dsl.md` files dynamically.
  2. For each example: run `lintCommandScript()`, `applyCommands()`, `generateFullStackStore()` (or export pipeline), and validate emitted `backend/openapi.json` and `template-lock.json`.
  3. Ensure zero raw secrets or unresolved template IDs appear in any example output.
- **Invariants**:
  - Runs 100% in-memory / temp dir with zero leftover files in `examples/` or repo root.
- **Verification**:
  - `npx vitest run packages/generator/tests/examples.test.ts`

---

### [x] T49 — Docs & CLI flag consistency checker (`scripts/check-docs.mjs`) — commit 05f014c, 14 scripts / 17 links checked, 310 unit pass
- **Workspace**: `scripts/`, root
- **Priority**: P2 | **Depends On**: `T46` | **Parallel Group**: `L2`
- **Target Files**:
  - `scripts/check-docs.mjs` (new)
  - `package.json`
  - `COMMAND_REFERENCE.md`
  - `README.md`
- **Current Gap**:
  - Root `package.json` scripts and CLI flags across `scripts/*.mjs` can drift from `COMMAND_REFERENCE.md` and `README.md` over time.
- **Requirements**:
  1. Create `scripts/check-docs.mjs` (wired to `"docs:check": "node scripts/check-docs.mjs"` in `package.json`) supporting `--json`.
  2. Verify every script in root `package.json` and every documented relative file link in `README.md` / `COMMAND_REFERENCE.md` exists and is not stale.
  3. Fix any missing script documentation or broken local markdown links uncovered, and exit `0` when clean.
- **Invariants**:
  - Read-only check; zero modifications to source files at runtime.
- **Verification**:
  - `npm run docs:check -- --json`

---

### [x] T50 — Full release-readiness verification & `TEST_REPORT.md` / `CHANGELOG.md` sync — commit 8a0384b, 5 verification stages / 310 unit / 14 e2e pass
- **Workspace**: `scripts/`, root
- **Priority**: P0 | **Depends On**: `T20`, `T46`, `T48`, `T49` | **Parallel Group**: `L2`
- **Target Files**:
  - `TEST_REPORT.md`
  - `CHANGELOG.md`
  - `scripts/verify-all.mjs`
- **Current Gap**:
  - `TEST_REPORT.md` and `CHANGELOG.md` still reflect the pre-backlog baseline and need to be updated with verified post-Wave-2 test counts, bundle sizes, and release notes.
- **Requirements**:
  1. Run `npm run verify:agent -- --skip-e2e --json` and `npm run docs:check -- --json` after all prior tasks pass.
  2. Update `TEST_REPORT.md` with the exact observed Vitest suite/test counts, Studio chunk metrics, and `verify:agent` stage timings (noting Playwright status honestly if Chromium OS libs are absent).
  3. Update `CHANGELOG.md` summarizing the completed engineering waves (`T01`–`T50` completed items) without fabricating any unexecuted check.
- **Invariants**:
  - Every number and status in `TEST_REPORT.md` and `CHANGELOG.md` matches observed tool output.
- **Verification**:
  - `npm run verify:agent -- --skip-e2e --json`
  - `npm run docs:check -- --json`

---

## Completed Baseline Archive

- [x] **Phase 1 — Core Engine & Command DSL (`packages/core`)**: `ProjectSchema`, Zod validation, `0.9.0 -> 1.0.0` migration, security validators, `TemplateRegistry` (100 templates + aliases + semver tolerance + lockfile), DSL parser/serializer/interpreter, `DataEngine`, `LocalAuthEngine`, `CommerceEngine`.
- [x] **Phase 2 & 3 — Template Library (`packages/templates`)**: `AppRuntimeProvider` + 100 templates across 10 categories (15 Complete Project templates including 10 e-commerce store templates).
- [x] **Phase 4 — Studio & Store Admin (`apps/studio`)**: Visual builder (`Design`, `Preview`, `Commands`, `Data`, `Publish`) + Store Administration Dashboard with isolated preview storage.
- [x] **Phase 5 — Full-Stack Generator, Server & Build Agent (`packages/generator`, `apps/server`, `apps/build-agent`)**: Tree-shaken Vite/React/Capacitor export, Fastify + `node:sqlite` full-stack export, AES-256-GCM DeepSeek key encryption, loopback build agent.
- [x] **Phase 6 — Verification & Docs (`tests/e2e`)**: Desktop/Mobile/E-Commerce Playwright MVP tests and 12 core project docs.
- [x] **Advanced E-Commerce Upgrade (Packages 1–8)**: Visual parity across `320/390/1440 px`, Fastify export hardening, Help Center & support tickets, flash sales & server-authoritative quotas, local RAG + DeepSeek support chat, Google SEO (canonical, sitemap, robots, Product & BreadcrumbList JSON-LD), VNPay 2.1.0 HMAC-SHA512 VND checkout, and deployment docs (**67/67 Vitest**, **8/8 Playwright** verified at baseline).
