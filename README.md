# TemplateForge Studio

TemplateForge Studio is a local-first visual builder for online stores and data-driven business apps. Start from a complete project or assemble reusable templates, preview your changes, and export a standalone React app or a full-stack store with a SQLite API.

DeepSeek is the primary authoring workflow. Describe the site in Studio and follow the plan, database, backend and frontend stages as Studio applies the generated Markdown DSL. The parser converts the script into a typed command AST, the interpreter validates it against the template library and builds a project schema, and the generator renders the schema into independent React, TypeScript, CSS and, for full-stack stores, Node.js and SQLite files. The visual editor is available for manual changes.

## Quick start

Use **Node.js 24** and npm. The Studio API and full-stack exports use Node's built-in SQLite module.

From the project root, install dependencies, build the workspaces, and start the development services.

```sh
npm ci
npm run build
npm run dev
```

Open **http://127.0.0.1:5173**.

| Service | Default address | Run separately |
| --- | --- | --- |
| Studio editor | `http://127.0.0.1:5173` | `npm run dev:studio` |
| Studio API for DeepSeek settings and requests | `http://127.0.0.1:4310` | `npm run dev:server` |
| Local build and hosting agent | `http://127.0.0.1:4321` | `npm run dev:agent` |

For manual editing, preview, and file export, you can run just the Studio editor. Use the same browser address each time to access projects and snapshots saved in IndexedDB.

## Build with DeepSeek

1. In Studio, select **Build with DeepSeek**, then open settings and save a DeepSeek API key. The Studio API also accepts the `DEEPSEEK_API_KEY` environment variable or a root `.env` file.
2. Describe your site, for example, ?Turn the current store into a bookstore with new sample products.?
3. DeepSeek runs four stages in order: plan, database, backend, and frontend. The plan covers all three implementation areas. The database stage updates sample data in existing collections using SEED and preserves the current schema. Studio validates and applies each implementation stage automatically, then passes the updated project to the next stage. If a stage fails validation, the workflow stops and earlier stages remain applied.
4. Open each completed stage to inspect or download its Markdown DSL. Select **Preview** to try the result and **Export** for React source or a full-stack ZIP. You can open an existing `.md` script in **Commands** and validate it locally without an API key.

## Storefront presentation and demo content

| DSL | Preview and export |
| --- | --- |
| `LOOK cinematic` | Default AI presentation for new work. Full-width photo and desktop video, with a layered intro and a pointer-following light. Vertical scrolling switches between three backdrop shots using a slower diagonal wipe, split-screen transition, and a cut. Horizontal swiping applies a light sweep and split-screen treatment to the scenes. Multicolor headings use locally bundled Bricolage Grotesque and Playfair Display Italic. Products snap into place when swiped and have arrows, position controls and keyboard navigation. The homepage adds a collection story, a swipeable three-scene reel with layered motion and an optional clip, expandable shopping questions and a final cart link. Buttons throughout the site move down and enlarge slightly when pressed, with a multicolor rim, a light sweep on hover and focus, and a brief glow after activation. Respects the browser's reduced-motion preference. |
| `LOOK editorial` | Split image-and-text layout with serif typography and no video. |
| `LOOK minimal` | Compact text-first layout without demo image, video, or animation. Prompt for a simple, performance-optimized site to select it. |

Use `DEMO outdoor` for camping gear, `DEMO books` for a bookstore, or `DEMO workspace` for desk accessories. Each pack has a description, three products, a cover image and a short clip. DeepSeek can choose a matching pack during the Database stage. It fills the existing `products` collection. You can put `SEED products` after `DEMO` to use custom rows with the selected media.

The demo catalog can be sourced from PostgreSQL. Set `DEMO_DATABASE_URL` in `.env`, build the workspaces, and run `npm run demo:seed` before starting the API. The seed command adds missing catalog rows. Studio uses the bundled catalog when no database URL is configured. Media files live in [demo storage](apps/studio/public/demo-media), and ZIP exports and the DSL compiler carry over the files required by the selected look. Minimal exports omit demo media.

Media sources: [outdoor photo](https://www.pexels.com/photo/man-with-coffee-reading-book-in-tent-5589139/), [outdoor video](https://www.pexels.com/video/a-man-camping-in-the-forest-7348285/), [book photo](https://www.pexels.com/photo/590493/), [book video](https://www.pexels.com/video/a-woman-flipping-pages-of-a-book-while-inside-a-library-8199445/), [workspace photo](https://www.pexels.com/photo/374074/), [workspace video](https://www.pexels.com/video/video-of-laptops-and-headphones-on-a-table-7706825/).

Additional Cinematic photography is included with each pack. [Bookstore story](https://www.pexels.com/photo/32026704/) and frames [1](https://www.pexels.com/photo/29610314/), [2](https://www.pexels.com/photo/26803683/), [3](https://www.pexels.com/photo/32472616/). [Outdoor story](https://www.pexels.com/photo/27524830/) and frames [1](https://www.pexels.com/photo/2603681/), [2](https://www.pexels.com/photo/9504331/), [3](https://www.pexels.com/photo/35814339/). [Workspace story](https://www.pexels.com/photo/37365486/) and frames [1](https://www.pexels.com/photo/34502054/), [2](https://www.pexels.com/photo/30231780/), [3](https://www.pexels.com/photo/35242187/).

## Ecommerce example

[Atelier North](examples/ecommerce.dsl.md) is a complete store script. It starts from the shared ecommerce template and customizes the brand, catalog, theme and checkout with short commands. The starter includes sample products, a cart, coupons, customer accounts, order history and merchant administration. Checkout in this example uses cash on delivery.

In **Commands**, select **Load ecommerce example** and **Validate & Apply**. To generate the source directly from the Markdown file after building the workspaces, run:

```sh
npm run dsl:compile -- examples/ecommerce.dsl.md atelier-north fullstack
cd atelier-north
npm install
npm run start:fullstack
```

The sample uses administrator credentials you configure. Set `STORE_ADMIN_EMAIL` and `STORE_ADMIN_PASSWORD` (12 characters or more) in the environment before the first server launch to create an administrator. Customers can sign up on the Account page.

The output directory must be new. Select `web` in place of `fullstack` for a standalone frontend. Exported files are independent of Studio. For deployment and account setup, see the [deployment guide](./DEPLOYMENT.md).

### Audit a project with DeepSeek

With the Studio API running and a DeepSeek key configured, install the browser used for verification.

```sh
npx playwright install chromium
```

Open **AI**, expand **Project audit**, enter a goal or paste a specification up to 32,000 characters, and select **Standalone web preview** or **Standalone web + COD checkout**. You can also enter exact text that should appear on the opening page. Select **Check & repair**.

Studio inventories the current project and runs the selected checks on a standalone web build. DeepSeek receives the project structure, goal, and test results. It can propose template changes for Studio to test on a separate draft. Failed attempts are fed back to DeepSeek, with a maximum of three attempts. The report shows which checks ran, the errors from each attempt, and any requirements that need more work.

Use **Apply tested changes** to accept a verified draft. If you edit the project during the audit, run the audit again before applying a draft. The COD scenario uses the project's product seed data in an isolated browser to check checkout, order history, and stock. These scenarios cover the standalone web export. Full-stack and Android exports have their own verification steps.

## Export and run your app

| Export option | What you get |
| --- | --- |
| **Source Code ZIP** | A standalone React, TypeScript, and Vite project. Unzip it, run `npm install` and `npm run dev` for local development, or run `npm run build` to generate static files in `dist/`. |
| **Full-Stack ZIP** | A storefront with a Fastify and SQLite API for products, customer accounts, checkout, and order management. It includes server-side pricing and stock checks. |
| **Project Schema JSON** | A portable project definition you can bring back into Studio with **Import**. |
| **Human-Readable Commands TXT** | A text script for the Studio command editor. |

To run a full-stack export, unzip it and run these commands in the exported folder with Node.js 24.

```sh
npm install
npm run start:fullstack
```

Open **http://127.0.0.1:4000**. The exported server stores its data in `server/app-data.sqlite`. Windows exports also include `start.bat`, `build.bat`, and `backup.bat`. See the [deployment guide](./DEPLOYMENT.md) for hosting and backups.

For local static hosting or Android builds, open **Publish**, paste the pairing token printed by the build agent, and select **Connect & Check Environment**. Android APK and AAB builds use Capacitor and require the Android SDK and JDK 17 or 21. See the [Android environment notes](./KNOWN_ISSUES.md).

## Repository layout

| Workspace | Responsibility |
| --- | --- |
| `apps/studio` | Visual editor, browser storage, and live preview |
| `apps/server` | Studio API, DeepSeek configuration, and command validation |
| `apps/build-agent` | Local web builds, static hosting, and Android packaging |
| `packages/core` | Project schema, command interpreter, template registry, and data engines |
| `packages/templates` | Reusable UI components, store modules, and complete project starters |
| `packages/generator` | Standalone source and full-stack exports |

The legacy 2D Game Studio has its own entry point. Run `npm run legacy:game-studio` (or `npm start`) and open **http://localhost:3000**.

## Development checks

Run the unified agent verification harness to execute workspace typecheck, production builds (including the `< 500 kB` Studio bundle chunk budget), Vitest across all workspaces, legacy Game Studio syntax checks, DSL lint/full-stack export/SQLite migration/live `/api/health/ready` smoke checks, and Playwright E2E tests in one command:

```sh
# Full verification (includes Playwright E2E)
npm run verify:agent

# Offline CI / fast agent check with deterministic JSON output (skips E2E)
npm run verify:agent -- --skip-e2e --json
```

Supported flags: `--json` (machine-readable report; use `npm run -s verify:agent -- --json` or `node scripts/verify-all.mjs --json` to pipe stdout directly to a JSON parser), `--skip-e2e`, `--keep-temp` (preserve OS temp export directories), and `--continue-on-error` (run all stages before exiting non-zero). No live DeepSeek API calls are required.

You can also run individual checks directly:

```sh
npm run build
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
```

Playwright starts the Studio editor automatically when it is unavailable on port `5173`. Previous results are recorded in the [test report](./TEST_REPORT.md).

### Headless browser on Linux servers (no sudo, no desktop)

On a bare Ubuntu/Debian server the Playwright Chromium build often fails to launch (missing `libatk`, no fonts). Run the idempotent, root-free setup once:

```sh
bash scripts/setup-linux-browser.sh
```

It installs Microsoft Edge, any missing shared libraries (via `apt-get download`) and fonts under `~/.local/{edge,edge-libs,edge-fonts}`, skipping anything that already works. [playwright.config.ts](./playwright.config.ts) picks the browser in this order: `PLAYWRIGHT_BROWSER_PATH`, the user-local Edge, `/opt/microsoft/msedge/msedge`, Windows Edge, then Playwright's bundled Chromium. The library and font environment is applied only when those local directories exist, so Windows and macOS are unaffected. Limitation: the script supports Linux x86_64 only.


## Documentation

- [Architecture](./ARCHITECTURE.md) and [implementation checklist](./TASK.md)
- [Template catalog](./TEMPLATE_CATALOG.md) and [template development](./TEMPLATE_DEVELOPMENT.md)
- [TXT and JSON command reference](./COMMAND_REFERENCE.md)
- [Database schema](./DATABASE_SCHEMA.md) and [security](./SECURITY.md)
- [Deployment and self-hosting](./DEPLOYMENT.md), [known issues](./KNOWN_ISSUES.md), and [changelog](./CHANGELOG.md)
"# AI_coding_tool_saas_web_service" 
