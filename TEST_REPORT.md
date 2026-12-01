# Test Report — TemplateForge E-Commerce & App Builder

Verified on **2026-11-22** on Windows (`Node v24.14.1`, `npm 11.11.0`, `7.77 GB` physical RAM).

## 1. Summary of Executed Verification Commands

| Check | Command | Result | Duration / Details |
|---|---|---|---|
| Legacy syntax check | `node -c server.js` | Passed (exit 0) | Legacy 2D Game Studio preserved intact |
| Monorepo Production Build | `npm run build` | Passed (exit 0) | All 6 workspaces compiled cleanly; Studio `vite build` transformed 1,660 modules in `4.72s` |
| Monorepo TypeScript check | `npm run typecheck` | Passed (exit 0) | All 6 workspaces (`core`, `templates`, `generator`, `server`, `build-agent`, `studio`) passed `tsc --noEmit` |
| Unit & Integration Suite | `npm test` (Vitest v3.2.7) | **24/24 passed** across 5 files | Total duration `19.29s` |
| End-to-End Suite | `npm run test:e2e` (Playwright) | **3/3 passed** | Total duration `14.0s` |

## 2. Vitest Suite Breakdown (`npm test` — 24/24 Passed)

1. **`packages/core/tests/core.test.ts` — 11/11 passed (84ms)**
   - Security validators (URL allowlist, path traversal rejection, Android package ID, CSV formula-injection neutralization, `stripSecrets`).
   - Schema migration (`0.9.0` -> `1.0.0`) and `__proto__` prototype-pollution rejection.
   - Structured & text command DSL (`CREATE_APP`, `ADD_PAGE`, `ADD_TEMPLATE`, `UPDATE_PROPERTY`, `SET_THEME`, `ENABLE`) + Section 6 E-Commerce shorthand (`CREATE_STORE`, `USE theme.modern`, `USE product.grid`, `SET currency "VND"`, `SET product.grid.columns 4`, `ENABLE guest_checkout`, `DISABLE product.wishlist`).
   - Template compatibility enforcement (`checkCompatibility` rejects incompatible templates) and `generateTemplateLock`.
   - `CommerceEngine` minor-unit currency calculations, coupon validation (`SAVE10`), wishlist, atomic stock deduction (`3 -> 1`), order status updates, idempotency key duplicate order protection, and `getStoreAnalytics()` (separating paid revenue from pending COD orders and estimated profit).
   - `LocalAuthEngine` PBKDF2-SHA256 password hashing (zero plaintext passwords in storage).

2. **`packages/templates/tests/templates.test.tsx` — 4/4 passed (72ms)**
   - Verified all **100 templates** register across 10 categories (Layout: 12, UI: 15, Data: 13, Business: 10, Visualization: 4, Action: 12, Device: 5, Auth: 4, Ecommerce: 10, CompleteProject: 15) and all default props pass manifest validation.
   - Verified all 15 Complete Project Templates (10 E-Commerce store templates + 5 Business templates) assemble solely from reusable templates via `applyCommands()`.

3. **`packages/generator/tests/generator.test.ts` — 4/4 passed (16,520ms)**
   - Verified tree-shaken source emission, zero secrets, `template-lock.json`, `commands.txt`, `.env.example`, `start.bat`, `build.bat`, `backup.bat`, and `backend/database/migrations/001_init.sql`.
   - Built standalone Expense Manager and Auth-enabled apps with real `tsc --noEmit` and `vite build`.
   - Built and spawned the exported **Full-Stack E-Commerce Store (`project.clothing_store`)** (`node server/index.mjs`) on a live ephemeral port and verified:
     - `GET /api/products` & `GET /api/categories`
     - `POST /api/checkout` (confirmed server ignores spoofed `$0.01` client price, applies `SAVE10` discount in minor units to produce `$367.42`, enforces `idempotencyKey` on duplicate submission, and deducts stock in SQLite from `12 -> 10`)
     - `POST /api/admin/products` returns `401` unauthenticated
     - `POST /api/auth/login` (`admin@store.com` / `Admin1234!`), `PATCH /api/admin/orders/:id/status` (`Shipped`), and `GET /api/admin/analytics` (`200 OK`).

4. **`apps/server/tests/server.test.ts` — 3/3 passed (333ms)**
   - Verified AES-256-GCM DeepSeek API key encryption at rest, AI command validation, token accounting, and rate limiting.

5. **`apps/build-agent/tests/agent.test.ts` — 2/2 passed (576ms)**
   - Verified loopback Bearer pairing token (`401`), Origin check (`403`), path traversal block (`400`), and local HTTP static hosting.

## 3. Playwright E2E Breakdown (`npm run test:e2e` — 3/3 Passed)

1. **Desktop Business MVP Acceptance (`7.3s`)**: Starter creation, AI preview/apply & invalid command rejection, zero-AI manual edits, Undo/Redo, Command Editor sync, live preview calculations, IndexedDB persistence, Source ZIP export, and standalone `vite build` + HTTP run.
2. **Mobile Touchscreen Editor (`976ms`)**: Mobile bottom bar, slide-up template & property drawers, tap-to-add.
3. **Section 23 E-Commerce MVP Workflow (`2.0s`)**:
   - Created `"Urban Thread Clothing"` from `project.clothing_store`.
   - Customized hero headline manually with **0 AI tokens**.
   - Applied AI promotional flash sale banner preview.
   - Opened **Store Management Dashboard** (`mode-store-admin`) and published new product `"Cashmere Scarf"` (`$55`, stock `8`).
   - Switched to Customer Preview, searched `"Cashmere Scarf"`, added to cart, completed **Cash on Delivery** checkout for `"Alex Customer"`, and verified order and inventory update in Store Management Dashboard.
