# Changelog

## v2.0.0 — 2026-11-22 (Full-Stack E-Commerce Website Builder Expansion)
- Expanded centralized template library to **100 templates across 10 categories**, including **10 Complete E-Commerce Store Templates** (`Full-Stack E-Commerce Store`, `Clothing & Fashion Store`, `Electronics Store`, `Online Bookstore`, `Grocery Store`, `Cosmetic Store`, `Furniture Store`, `Food Store`, `Handmade Store`, `Digital Product Store`), **8 Theme Presets** (`USE theme.<preset>`), and **45 E-Commerce command aliases** (`product.grid`, `product.detail`, `cart.standard`, `checkout.standard`, `checkout.cash_on_delivery`, `shipping.flat_rate`, `customer.login`, `admin.dashboard`, `marketing.discount_codes`, `analytics.revenue_chart`, `seo.meta`, etc.).
- Added Section 6 E-Commerce TXT shorthand DSL (`CREATE_STORE`, `USE`, `REMOVE`, `SET`, `MOVE`, `CONNECT`, `ENABLE`, `DISABLE`), template dependency/compatibility checking (`requires`, `incompatibleWith`), and `template-lock.json` generation in `@templateforge/core`.
- Upgraded `CommerceEngine` and exported full-stack SQLite server (`server/index.mjs`) with integer minor-unit currency calculations (`toMinorUnits` / `fromMinorUnits`), historical order item snapshots, `idempotencyKey` duplicate checkout prevention, and actual vs. pending vs. estimated profit analytics.
- Added dedicated **Store Administration Dashboard** (`Store Management` tab in Studio) for operating products, variants, prices, inventory, orders, shipping statuses, customer records, promotions, and CSV import/export independently of website layout edits.
- Added full Section 12 REST API endpoints, `backend/database/migrations/001_init.sql`, `audit_logs` table, and Windows startup scripts (`start.bat`, `build.bat`, `backup.bat`) to full-stack exports.

## v1.1.0 — 2026-11-22
- Added `Auth` template category (4 templates) and `LocalAuthEngine` with salted PBKDF2-SHA256 password hashing and demo/test account provisioning.
- Added explicit `COMMAND_SCHEMAS` and LLM synonym normalizer to DeepSeek AI prompt validation.

## v1.0.0 — 2026-11-22
- Initial release of TemplateForge Studio monorepo (`@templateforge/core`, `@templateforge/templates`, `@templateforge/generator`, `@templateforge/studio`, `@templateforge/server`, `@templateforge/build-agent`) preserving legacy 2D Game Studio (`server.js`).
