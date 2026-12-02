import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const home = os.homedir();

/** Browser candidates in priority order; first existing path wins. */
const BROWSER_CANDIDATES = [
  process.env.PLAYWRIGHT_BROWSER_PATH,
  // Ubuntu server: user-local Edge (extracted .deb, no root required)
  path.join(home, '.local/edge/opt/microsoft/msedge/msedge'),
  // System-wide installs
  '/opt/microsoft/msedge/msedge',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

const executablePath = BROWSER_CANDIDATES.find((p) => p && fs.existsSync(p));

/** Shared libs extracted without root (see .local/edge-libs); empty if absent. */
const localLibDir = path.join(home, '.local/edge-libs/usr/lib/x86_64-linux-gnu');
/** Root-less fontconfig + fonts; Chromium aborts (Skia FATAL) when no fonts are configured. */
const localFontConf = path.join(home, '.local/edge-fonts/fonts.conf');
const launchEnv = fs.existsSync(localLibDir)
  ? {
      ...(process.env as Record<string, string>),
      LD_LIBRARY_PATH: [localLibDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
      ...(fs.existsSync(localFontConf) ? { FONTCONFIG_FILE: localFontConf } : {}),
    }
  : undefined;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      ...(launchEnv ? { env: launchEnv } : {}),
    },
    acceptDownloads: true,
  },
  webServer: {
    command: 'npm --workspace=@templateforge/studio run dev -- --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
    timeout: 60000,
  },
});
