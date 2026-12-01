# Known Issues & Environment Notes

## 1. Local Android APK / AAB Compilation Requires JDK 17 or JDK 21
- **Observed on verification host**: `java -version` reports Java `25.0.5.0.2`, `ANDROID_HOME` / `ANDROID_SDK_ROOT` env vars are unset (though Android SDK is installed at `C:\Users\hungw\AppData\Local\Android\Sdk` with `android-30`, `android-36`, and `build-tools` `35.0.0` / `36.1.0` / `37.0.0`).
- **Impact**: Capacitor/Android Gradle 8.x toolchains do not officially support JDK 25 and fail during Groovy/Gradle compilation unless a JDK 17 or JDK 21 installation is active.
- **Behavior**: `apps/build-agent` detects the exact Java major version and missing `ANDROID_HOME`, prevents fake success responses, and returns actionable instructions to install JDK 17/21 and configure `JAVA_HOME`/`ANDROID_HOME`. Web source export, standalone Vite builds, and local web hosting work without Android SDK or JDK 17/21.

## 2. Node.js Built-in SQLite Experimental Warning
- `apps/server` uses Node 24's built-in `node:sqlite` (`DatabaseSync`) so zero native C++ compilation (`better-sqlite3` / `node-gyp`) is needed on Windows. Node prints a benign `ExperimentalWarning: SQLite is an experimental feature` on server startup.

## 3. Studio Bundle Chunk Size
- `vite build` for `apps/studio` produces a ~1.46 MB uncompressed (~326 kB gzipped) bundle primarily due to bundling all Lucide icons for the Studio Inspector/Template Renderer; exported standalone apps only bundle minimal required components and CSS/JS without the studio UI or Lucide icon pack.
