# Release Verification — TemplateForge Studio

Verified 2026-12-02 on Ubuntu 26.04.1 LTS (Linux x86-64) with Node.js 22.23.5 and npm 10.9.9. The verified code revision before the release documentation commits was `cec4503`.

## Verification harness

`npm run verify:agent -- --skip-e2e --json` exited 0 in 54,934 ms. Five stages passed. Playwright ran separately.

| Stage | Result | Duration (ms) |
| --- | --- | ---: |
| `typecheck` | Passed | 10,449 |
| `build` | Passed | 13,945 |
| `unit-tests` | Passed | 27,826 |
| `legacy-syntax` | Passed | 37 |
| `dsl-fullstack-smoke` | Passed | 2,674 |
| `e2e` | Skipped | 0 |

- **Typecheck and build:** All 6 workspaces passed.
- **Vitest 3.2.7:** 310 tests passed across 20 files. The run reported 0 failures and 0 skipped tests.
- **Legacy Studio:** Syntax checks passed for both server entry files. The HTTP tests covered startup on an ephemeral port, starter projects, credential masking, and rejection of requests outside the public directory.
- **DSL export smoke:** Both e-commerce examples passed lint, export, two migration runs, and live readiness checks. Each export contained 59 files and applied three migrations.
- **Documentation:** `npm run docs:check -- --json` passed for 14 root scripts and 17 relative links.

## Studio production bundle

The build emitted 15 JavaScript chunks. All were below the 500 kB limit.

| Chunk | File | Size (kB) | Gzip (kB) |
| --- | --- | ---: | ---: |
| Entry point | `index-BFKKPuz9.js` | 1.26 | 0.68 |
| Largest JavaScript chunk | `generator-core-zNVuatTF.js` | 361.13 | 86.58 |

## Playwright

`npm run test:e2e` passed **14/14 tests** in 56.8s using Playwright 1.65.1 and headless Microsoft Edge 158.0.4370.45.

- 6 desktop and mobile accessibility and keyboard tests.
- 3 Studio MVP workflows covering editing, export, and e-commerce.
- 5 project-audit tests covering failed repairs, a generated COD order, draft acceptance, and long prompt inputs.

Android APK and AAB packaging and live provider API calls were outside this verification run. Android readiness was covered with simulated JDK and SDK environments.

## Follow-up edge-case verification

The follow-up run reproduced and fixed two issues. T39 now preserves long compound export filenames across repeated sanitization (`29103af`). T43 now closes replaced listeners when hosting starts overlap for the same project (`12df41c`). Regression assertions cover both cases.

Targeted checks also passed for malformed and multiline CSV, Windows reserved filenames, protected workspace retention, stale build cancellation, bounded log lines, and local hosting recovery after a failed port bind.

- Focused run passed 49 tests across six files.
- `npm run verify:agent -- --json` passed all six stages in 95,409 ms, including 311 Vitest tests and 14 Playwright tests.
- `npm run docs:check -- --json` passed for 14 root scripts and 17 relative links.
