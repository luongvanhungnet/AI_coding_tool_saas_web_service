# TASK.md — Autonomous AI Coding Agent Backlog (20 Future Tasks)

> **Audience**: Autonomous AI coding agents & multi-agent orchestrators.
> **Scope**: 20 deterministic, machine-verifiable engineering tasks for `templateforge-studio` (`packages/core`, `packages/templates`, `packages/generator`, `apps/server`, `apps/studio`, `apps/build-agent`, `scripts/`, `tests/e2e`).
> **Baseline**: Phases 1–6 and Advanced E-Commerce Packages 1–8 are completed (see [Completed Baseline Archive](#completed-baseline-archive)).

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
| [ ] | `T03` | DeepSeek retry/backoff, `AbortSignal` cancellation & quota fairness | `apps/server`, `apps/studio` | P1 | `T01` | `A2` |
| [ ] | `T04` | Structured audit diffing & bounded verification feedback payload | `apps/server`, `packages/core` | P1 | `T02` | `A3` |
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
| [ ] | `T16` | Automated Playwright accessibility & keyboard navigation suite | `apps/studio`, `tests/e2e` | P1 | — | `D` |
| [x] | `T17` | 100-template render smoke test & Studio-vs-Generator parity audit | `packages/templates`, `packages/generator` | P1 | `T15` | `D2` | commit d4e6fce, 101 templates+generator / 200 total |
| [x] | `T18` | IndexedDB versioned migration, quota recovery & export secret guard | `apps/studio` | P2 | `T05` | `D2` | commit 22d1879, 9 storage / 209 total |
| [x] | `T19` | Cross-platform `build-agent` SDK detection, build queue & error codes | `apps/build-agent` | P1 | — | `E` | commit 5b2f703, 6 build-agent / 213 total |
| [x] | `T20` | Unified agent verification harness (`scripts/verify-all.mjs --json`) | `scripts/`, root | P0 | `T06`, `T09`, `T10`, `T15` | `F` | commit d89d86b, 5/5 offline stages / 213 total |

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

### [ ] T03 — DeepSeek retry/backoff, `AbortSignal` cancellation & quota fairness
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

### [ ] T04 — Structured audit diffing & bounded verification feedback payload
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

### [ ] T16 — Automated Playwright accessibility & keyboard navigation suite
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

## Completed Baseline Archive

- [x] **Phase 1 — Core Engine & Command DSL (`packages/core`)**: `ProjectSchema`, Zod validation, `0.9.0 -> 1.0.0` migration, security validators, `TemplateRegistry` (100 templates + aliases + semver tolerance + lockfile), DSL parser/serializer/interpreter, `DataEngine`, `LocalAuthEngine`, `CommerceEngine`.
- [x] **Phase 2 & 3 — Template Library (`packages/templates`)**: `AppRuntimeProvider` + 100 templates across 10 categories (15 Complete Project templates including 10 e-commerce store templates).
- [x] **Phase 4 — Studio & Store Admin (`apps/studio`)**: Visual builder (`Design`, `Preview`, `Commands`, `Data`, `Publish`) + Store Administration Dashboard with isolated preview storage.
- [x] **Phase 5 — Full-Stack Generator, Server & Build Agent (`packages/generator`, `apps/server`, `apps/build-agent`)**: Tree-shaken Vite/React/Capacitor export, Fastify + `node:sqlite` full-stack export, AES-256-GCM DeepSeek key encryption, loopback build agent.
- [x] **Phase 6 — Verification & Docs (`tests/e2e`)**: Desktop/Mobile/E-Commerce Playwright MVP tests and 12 core project docs.
- [x] **Advanced E-Commerce Upgrade (Packages 1–8)**: Visual parity across `320/390/1440 px`, Fastify export hardening, Help Center & support tickets, flash sales & server-authoritative quotas, local RAG + DeepSeek support chat, Google SEO (canonical, sitemap, robots, Product & BreadcrumbList JSON-LD), VNPay 2.1.0 HMAC-SHA512 VND checkout, and deployment docs (**67/67 Vitest**, **8/8 Playwright** verified at baseline).
