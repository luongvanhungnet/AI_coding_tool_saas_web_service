# Architecture — TemplateForge E-Commerce & Business Studio

## 1. System Architecture
```text
                           USER
                             |
   +-------------+-----------+-----------+-------------+
   |             |                       |             |
AI Chat     Drag & Drop            TXT Editor    Store Management
(DeepSeek)   (dnd-kit)             (Commands)      (Dashboard)
   |             |                       |             |
   +-------------+-----------+-----------+-------------+
                             |
              Transactional Command Interpreter
                             |
                  Central Project JSON (Zod)
                             |
                      Template Registry
                (100 Templates / 10 Categories)
                             |
             +---------------+---------------+
             |                               |
     Shared UI Renderer              Full-Stack Generator
      & CommerceEngine                       |
             |                               v
      Live Storefront &         Exported React + Fastify + SQLite
     Admin Preview Canvas       Storefront + start.bat / backup.bat
```

## 2. Monorepo Workspaces
- **`packages/core`**:
  - `ProjectSchema` & `migrateProject()` (`src/schema/`)
  - Security validators (`src/security/validators.ts`)
  - `TemplateRegistry` with alias resolution, semantic version tolerance (`template@1.0.0`), `resolveTemplateRequires()`, `checkCompatibility()`, and `generateTemplateLock()` (`src/registry/`)
  - Command parser, serializer & transactional interpreter supporting both explicit operations (`CREATE_APP`, `ADD_TEMPLATE`, `UPDATE_PROPERTY`, ...) and E-Commerce TXT shorthand (`CREATE_STORE`, `USE theme.<preset>`, `USE <template>`, `SET`, `REMOVE`, `MOVE`, `CONNECT`, `ENABLE`, `DISABLE`) (`src/commands/`)
  - `DataEngine`, `LocalAuthEngine` (PBKDF2-SHA256), and `CommerceEngine` (integer minor-unit accounting, cart, wishlist, coupons, idempotency keys, atomic stock deduction, historical order snapshots, revenue vs. pending vs. profit analytics)
- **`packages/templates`**:
  - 100 templates across 10 categories (`Layout`, `UI`, `Data`, `Business`, `Visualization`, `Action`, `Device`, `Auth`, `Ecommerce`, `CompleteProject`) and shared `AppRuntimeProvider`.
- **`packages/generator`**:
  - Tree-shaken Vite + React + TypeScript + Tailwind + Capacitor source generator and full-stack Fastify + `node:sqlite` e-commerce server generator (`server/index.mjs`, `backend/database/migrations/001_init.sql`, `template-lock.json`, `commands.txt`, `.env.example`, `start.bat`, `build.bat`, `backup.bat`).
- **`apps/studio`**:
  - Visual Website Builder (`Design`, `Preview`, `Commands`, `Data`, `Publish`) AND separate **Store Administration Dashboard** (`Store Management` mode) backed by IndexedDB + localStorage isolation.
- **`apps/server`**:
  - Fastify + `node:sqlite` Studio backend with AES-256-GCM DeepSeek API key encryption, relevant-template retrieval, command validation, token accounting, and daily rate limits.
- **`apps/build-agent`**:
  - Loopback (`127.0.0.1:4321`) build & local hosting agent with Bearer pairing token authentication, Origin enforcement, Vite production builds, local HTTP server, and Capacitor Android packaging.
