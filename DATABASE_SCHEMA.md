# Database Schema — TemplateForge Full-Stack E-Commerce

TemplateForge Studio and exported Full-Stack E-Commerce stores use SQLite (`node:sqlite` in Node.js) with WAL journaling and transactional integrity.

## 1. Monetary & Historical Order Integrity Rules
1. **Minor-Unit Integer Calculations**: All monetary calculations (`toMinorUnits(val)` / `fromMinorUnits(cents)`) convert currency amounts to integer minor units (`Math.round(amount * 100)`) before computing line totals, percentage/fixed coupon discounts, shipping thresholds, tax, and net totals—eliminating IEEE-754 floating-point drift.
2. **Historical Order Snapshots**: `orders.itemsJson` permanently records the product's historical `productName`, `unitPrice`, `discount`, and `quantity` at the exact time of purchase so later catalog edits never alter past order records.
3. **Atomic Stock Deduction & Idempotency**: Checkout executes inside an explicit `BEGIN ... COMMIT` SQLite transaction that verifies stock, deducts inventory, records the order, and stores the `idempotency_keys` token so retries never duplicate orders or double-deduct stock.

## 2. Exported Store SQLite Tables (`backend/database/migrations/001_init.sql`)
- **`records` (`collection_id`, `id`, `payload_json`, `updated_at`)**:
  - Stores normalized collection entities for `products` (with variants/attributes/stock/price), `categories`, `coupons`, `reviews`, and `orders` (with `itemsJson` snapshot, `subtotal`, `discount`, `shipping`, `tax`, `total`, `status`, `shippingAddress`, `paymentMethod`).
- **`users` (`id`, `name`, `email`, `role`, `salt`, `hash`, `created_at`)**:
  - Stores customer (`role = 'user'`) and merchant administrator (`role = 'admin'`) accounts using salted `scrypt` / `PBKDF2` password hashes.
- **`carts` (`session_id`, `item_id`, `product_id`, `quantity`, `updated_at`)**:
  - Stores server-side shopping cart items keyed by authenticated user or guest session header.
- **`idempotency_keys` (`key`, `order_id`, `created_at`)**:
  - Prevents duplicate order creation when a customer double-submits checkout.
- **`audit_logs` (`id`, `actor_email`, `action`, `target_id`, `created_at`)**:
  - Append-only audit log of administrator actions (`CREATE_PRODUCT`, `UPDATE_PRODUCT`, `DELETE_PRODUCT`, `CREATE_COUPON`, `UPDATE_ORDER_STATUS`).

## 3. Platform Studio Backend Tables (`apps/server/data/studio.sqlite`)
- `ai_settings`: Stores AES-256-GCM encrypted user DeepSeek API key (`encrypted_key`, `iv`, `auth_tag`), model, base URL, daily limit, and `.env` fallback toggle.
- `ai_requests`: Logs prompt timestamp, model, token usage (`prompt_tokens`, `completion_tokens`, `total_tokens`), command count, and validation status.
- `projects`: Optional server-side backup of user project schemas.
