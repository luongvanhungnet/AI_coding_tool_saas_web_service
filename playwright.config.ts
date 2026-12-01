import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

function findExistingChromium(): string | undefined {
  const pwRoot = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(pwRoot)) {
    const dirs = fs
      .readdirSync(pwRoot)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = path.join(pwRoot, dir, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) return candidate;
      const alt = path.join(pwRoot, dir, 'chrome-win', 'chrome.exe');
      if (fs.existsSync(alt)) return alt;
    }
  }
  return undefined;
}

const executablePath = findExistingChromium();
const msEdgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
    launchOptions: executablePath
      ? { executablePath }
      : fs.existsSync(msEdgePath)
        ? { executablePath: msEdgePath }
        : {},
    acceptDownloads: true,
  },
  webServer: {
    command: 'npm --workspace=@templateforge/studio run dev -- --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
    timeout: 60000,
  },
});
