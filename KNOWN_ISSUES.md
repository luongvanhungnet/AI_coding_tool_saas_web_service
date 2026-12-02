# Known Issues & Environment Notes

## 1. Local Android APK / AAB Compilation Requires JDK 17 or JDK 21
- **Observed on verification host**: `java -version` reports Java `25.0.5.0.2`, `ANDROID_HOME` / `ANDROID_SDK_ROOT` env vars are unset (though Android SDK is installed at `C:\Users\hungw\AppData\Local\Android\Sdk` with `android-30`, `android-36`, and `build-tools` `35.0.0` / `36.1.0` / `37.0.0`).
- **Impact**: Capacitor/Android Gradle 8.x toolchains do not officially support JDK 25 and fail during Groovy/Gradle compilation unless a JDK 17 or JDK 21 installation is active.
- **Behavior**: `apps/build-agent` detects the exact Java major version and missing `ANDROID_HOME`, prevents fake success responses, and returns actionable instructions to install JDK 17/21 and configure `JAVA_HOME`/`ANDROID_HOME`. The authenticated `/api/env` response includes `remediations` entries with `code`, `severity`, `message`, and `fixCommand`. The Android codes are `ERR_JDK_UNSUPPORTED` and `ERR_ANDROID_SDK_MISSING`. The SDK command assumes the Android SDK Command-line Tools are installed and on PATH. The report keeps `readyForWebBuild` and `readyForAndroidBuild` separate. Web source export, standalone Vite builds, and local web hosting work without Android SDK or JDK 17/21.

## 2. Node.js Built-in SQLite Experimental Warning
- `apps/server` uses Node 24's built-in `node:sqlite` (`DatabaseSync`) so zero native C++ compilation (`better-sqlite3` / `node-gyp`) is needed on Windows. Node prints a benign `ExperimentalWarning: SQLite is an experimental feature` on server startup.

## 3. Studio Bundle Chunk Size (Resolved in T15)
- **Previously**: `vite build` for `apps/studio` emitted a single monolithic JS bundle (originally ~1.46 MB / ~326 kB gzipped, growing to 2,164.68 kB / 489.77 kB gzipped as generator emitters expanded) primarily because `packages/templates/src/runtime/helpers.tsx` used `import * as LucideIcons from 'lucide-react'`, defeating tree-shaking.
- **Post-optimization**: Replaced the `lucide-react` wildcard import with an explicit `ICON_MAP` (+ `HelpCircle` fallback), lazy-loaded heavy Studio panels (`StoreManagementPanel`, `PublishPanel`, `AiAssistantPanel`, `CommandEditor`) with `React.lazy` + `Suspense`, and configured Rollup `manualChunks` in `apps/studio/vite.config.ts`.
- **Measured chunk sizes (`npm --workspace=@templateforge/studio run build`, zero `> 500 kB` warnings)**:
  - Entry (`index-*.js`): `1.26 kB` (`0.67 kB` gzip)
  - Studio shell (`studio-app-*.js`): `67.59 kB` (`17.17 kB` gzip)
  - Lazy panels: `CommandEditor` `5.87 kB` (`2.50 kB` gzip), `PublishPanel` `15.74 kB` (`4.11 kB` gzip), `AiAssistantPanel` `18.02 kB` (`5.63 kB` gzip), `StoreManagementPanel` `19.47 kB` (`4.74 kB` gzip)
  - Vendors: `dnd-vendor` `43.68 kB` (`14.63 kB` gzip), `icons-vendor` `51.94 kB` (`10.37 kB` gzip), `data-vendor` `89.15 kB` (`22.94 kB` gzip), `zip-vendor` `97.30 kB` (`30.19 kB` gzip), `react-vendor` `143.08 kB` (`45.84 kB` gzip)
  - Workspace libs: `core-lib` `126.16 kB` (`35.31 kB` gzip), `generator-emitters` `182.25 kB` (`35.93 kB` gzip), `templates-lib` `206.76 kB` (`45.08 kB` gzip), `generator-core` `355.01 kB` (`85.23 kB` gzip)
- Exported standalone apps continue to bundle only minimal required components and CSS/JS without the Studio UI.
