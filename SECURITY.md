# Security Architecture — TemplateForge Studio

## 1. Server-Authoritative E-Commerce Checkout
- **Never Trust Client Prices**: Both `CommerceEngine.placeOrder()` and the exported full-stack backend (`POST /api/checkout` / `POST /api/orders` in `server/index.mjs`) look up unit prices directly from the authoritative `products` table, ignoring any client-supplied price fields.
- **Server-Side Coupon & Shipping Validation**: Promo codes (`coupons`), minimum order thresholds, flat/free-threshold shipping, and tax are calculated on the server using integer minor units (`toMinorUnits`).
- **Overselling & Duplicate Submission Prevention**: Stock availability is verified and deducted inside an atomic SQLite transaction (`BEGIN ... COMMIT`), and `idempotencyKey` (`idempotency_keys` table) prevents duplicate orders.

## 2. Authentication, Password Hashing & Role-Based Authorization
- **Salted Password Hashing**:
  - Browser/Offline `LocalAuthEngine`: WebCrypto `PBKDF2-SHA-256` (35,000 iterations) with random 16-byte salt and constant-time comparison.
  - Exported Full-Stack Server (`server/index.mjs`): Node `crypto.scryptSync` with 16-byte random salt and `crypto.timingSafeEqual`.
- **Role-Based Access Control (RBAC)**:
  - Admin endpoints (`POST/PATCH/DELETE /api/admin/products`, `GET /api/admin/orders`, `PATCH /api/admin/orders/:id/status`, `GET /api/admin/analytics`, `GET /api/admin/audit-logs`) verify HMAC-SHA256 Bearer tokens via `crypto.timingSafeEqual` and require `user.role === 'admin'`.
- **Audit Logging**: Every admin mutation records an entry in the `audit_logs` SQLite table.

## 3. AI & Template Safety
- **No Arbitrary AI Code Execution**: DeepSeek output is strictly parsed as JSON and validated against `CommandSchema` and `TemplateRegistry`. Any unknown template ID, incompatible template, or invalid property triggers a complete transactional rollback.
- **Encrypted API Keys & Zero Secret Leakage**: User DeepSeek API keys are encrypted at rest with AES-256-GCM in `apps/server` and never returned to the browser. `stripSecrets()` removes secret-like keys from all project JSON/ZIP/TXT exports.

## 4. Input, File Upload, CSV & Local Build Agent Hardening
- **Prototype Pollution & XSS Protection**: `assertSafeObject()` blocks `__proto__`, `constructor`, and `prototype`; `isSafeUrl()` blocks `javascript:` and `data:text/html`.
- **CSV Formula Injection Protection**: `sanitizeCsvCell()` prefixes cells starting with `=`, `+`, `-`, `@` with a leading apostrophe (`'`).
- **Image Asset Validation**: Studio restricts image uploads to PNG, JPEG, WEBP, and GIF files `<= 2 MB`.
- **Loopback Build Agent**: `apps/build-agent` binds strictly to `127.0.0.1:4321`, enforces Origin allowlisting and Bearer pairing tokens, and blocks path traversal (`..`).
