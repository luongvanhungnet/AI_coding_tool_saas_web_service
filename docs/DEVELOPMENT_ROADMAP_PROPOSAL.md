# TemplateForge Studio Development Roadmap Proposal

**Status:** Draft for product and engineering review  
**Date:** 2026-12-02

## Recommended next release

Run a local-first ecommerce pilot centered on one complete handoff. A creator opens the Atelier North starter, edits and previews it without a DeepSeek key, reopens the saved project, and exports a store. A developer runs the export independently on Node.js 24. A shopper places a cash-on-delivery (COD) order, and the merchant verifies the order and recovers the store from a backup.

Use [the baseline BRD](BRD.txt) for pilot acceptance and [the enterprise BRD](<templateforge_studio_advanced_brd (1).txt>) for follow-on planning. Both documents are pending approval. Their requirement identifiers differ, so references below identify the source explicitly.

The repository already documents manual and four-stage DeepSeek authoring, standalone web and Fastify/SQLite exports, and a separate local build agent. The current project audit verifies standalone web scenarios, including browser-based COD. The historical test report records passing automated checks and a smoke test of exported SQLite stores. Its documented environment used Node.js 22, while the supported runtime in project documentation is Node.js 24. The report also identifies actual Android packaging and live provider calls as gaps in the documented verification run. [README](../README.md) · [Test report](../TEST_REPORT.md)

## Proposed sequence

| Priority | Work | Exit evidence | Requirements |
| --- | --- | --- | --- |
| P0 | Verify the no-key authoring and handoff flow. Use Atelier North for commerce and one complete business-app starter for a non-commerce smoke test. Exercise manual edits, undo/redo, invalid DSL, reload, schema import into a clean profile, and an older supported schema. Check keyboard and mobile tap controls. | Recorded journey on desktop and mobile-sized viewports. Invalid input preserves the accepted project. The restored project retains its configuration and seed data. | Baseline FR-01–05, FR-08 and NFR-01. Enterprise FR-02–04, FR-06. |
| P0 | Verify the independent full-stack COD export on Node.js 24. Extract into a clean directory, stop Studio, follow the generated instructions, and exercise checkout, accounts, merchant order visibility, restart, and restore. | Readiness and build results plus reconciled order totals, stock, and account visibility. An unavailable quantity leaves order and stock records consistent. A verified backup restores the expected records, and a checksum mismatch leaves the destination intact. | Baseline FR-08–10, FR-14 and NFR-02–06. Enterprise FR-06, FR-13, FR-16, FR-19–20. |
| P1 | Improve DSL diagnostics and extend project audit to an isolated full-stack export. Prioritize actionable line and column diagnostics where the parser can supply them. Reuse the existing COD and export checks to report the generated app's readiness, checkout, and persisted order state. Preserve explicit approval and stale-draft protection for proposed repairs. | A controlled invalid later-stage script keeps prior successful stages intact. The full-stack report shows which checks ran and which failed. A separate DeepSeek run records the four authoring stages and validates their output against the registry. | Baseline FR-03, FR-06–07. Enterprise FR-01, FR-03, FR-11. |
| P2 | Expand verified delivery one capability at a time. Verify enabled promotions, support, and VNPay sandbox behavior before enabling them in pilot scope. Verify the existing Android path on a prepared host before prioritizing another native target. Evaluate ephemeral HTTPS staging after the isolated full-stack workflow is reproducible. | Scenario-specific results for each enabled commerce module. For Android, retain an APK smoke test on a device or emulator and AAB validation evidence. A staging prototype demonstrates isolation, manual teardown, and expiry before wider rollout. | Baseline FR-11–13. Enterprise FR-05, FR-07, FR-14–15, FR-18. |

## Implementation and scope

- Keep the project schema and template registry authoritative. Use the existing parser, interpreter, and generator for validation and export. Implement Studio feedback in `apps/studio` and reuse the verification logic in `apps/server` and `packages/generator` for the new audit scenario. [Architecture](../ARCHITECTURE.md)
- Start with the current verification harness and fix failures against the pilot scenarios. Run each generated store against its own test database and sample data. Verify that schema, command, and ZIP exports exclude configured provider credentials. [Deployment guide](../DEPLOYMENT.md)
- Treat advanced catalog variants, expanded merchant roles, Apple packaging, adaptive tablet profiles, and Windows packaging as candidates for subsequent milestones. Prioritize them from pilot feedback and available test environments. Assign a hosting owner and agree on access, retention, and operating cost before committing to shared staging. Consider managed SaaS, collaboration, and billing through separate product decisions.

## Pilot measures and release evidence

| Measure | How to collect it |
| --- | --- |
| Time to first preview | Measure from opening Studio to the first successful preview. For abandoned attempts, record the first blocker. |
| Manual completion and export portability | Record successful no-key journeys and clean export runs over total attempts. Include starter, browser, OS, Node version, and export type. |
| Commerce and recovery | Record completed test orders and restore drills over attempts. Compare server totals, inventory movement, account visibility, and restored records against expected values. |
| AI authoring quality | For a fixed set of briefs, report first-pass validation rate by stage, elapsed time, and the frequency and outcome of retries or repairs where available. Record provider failures separately so the team can diagnose them. |

QA should attach the full `npm run verify:agent` results, including Playwright and the existing Studio JavaScript chunk budget of less than 500 kB, to the candidate revision. Record skipped checks and their impact on acceptance. The product owner should set numerical pilot targets after collecting a baseline. The enterprise BRD's throughput, quality, and packaging targets remain planning inputs pending sign-off and measurement.

Product and QA should agree on the pilot scope and evidence. The deployment owner should review independent startup and the restore drill. A merchant representative should approve operational and commercial readiness before any live use.
