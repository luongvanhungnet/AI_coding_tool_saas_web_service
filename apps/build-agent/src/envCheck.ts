import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface EnvironmentRemediation {
  code: 'ERR_JDK_UNSUPPORTED' | 'ERR_ANDROID_SDK_MISSING';
  severity: 'error';
  message: string;
  fixCommand: string;
}

export interface EnvironmentReport {
  platform: string;
  arch: string;
  nodeVersion: string;
  npmVersion: string | null;
  java: {
    installed: boolean;
    versionText: string | null;
    majorVersion: number | null;
    gradleCompatible: boolean;
    note: string;
  };
  androidSdk: {
    found: boolean;
    sdkPath: string | null;
    adbPath: string | null;
    platforms: string[];
    buildTools: string[];
  };
  disk: {
    freeMb: number | null;
  };
  readyForWebBuild: boolean;
  readyForAndroidBuild: boolean;
  instructions: string[];
  remediations: EnvironmentRemediation[];
}

export interface DetectEnvironmentOptions {
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  execPath?: string;
  existsSync?: (targetPath: string) => boolean;
  readdirSync?: (targetPath: string) => string[];
  exec?: (cmd: string, args: string[]) => { ok: boolean; output: string };
}

function safeExec(cmd: string, args: string[]): { ok: boolean; output: string } {
  const result = spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 5000,
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  return { ok: result.status === 0, output };
}

export function parseJavaMajorVersion(text: string): number | null {
  const match = text.match(/version\s+"(\d+)(?:\.(\d+))?/i);
  if (!match) return null;
  const first = Number(match[1]);
  if (first === 1 && match[2]) return Number(match[2]);
  return Number.isFinite(first) ? first : null;
}

export function detectNpmVersion(options?: {
  platform?: NodeJS.Platform;
  execPath?: string;
  existsSync?: (targetPath: string) => boolean;
  exec?: (cmd: string, args: string[]) => { ok: boolean; output: string };
}): string | null {
  const platform = options?.platform ?? process.platform;
  const execPath = options?.execPath ?? process.execPath;
  const existsSync = options?.existsSync ?? fs.existsSync;
  const exec = options?.exec ?? safeExec;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;

  const npmCli = pathImpl.join(
    pathImpl.dirname(execPath),
    'node_modules',
    'npm',
    'bin',
    'npm-cli.js',
  );
  if (existsSync(npmCli)) {
    const res = exec(execPath, [npmCli, '--version']);
    const firstLine = res.ok ? res.output.split(/\r?\n/)[0]?.trim() : '';
    if (firstLine) return firstLine;
  }

  // Fallback to npm on PATH (standard on Linux/macOS installs, nvm, fnm, Homebrew)
  const fallbackRes =
    platform === 'win32'
      ? exec('cmd.exe', ['/d', '/s', '/c', 'npm', '--version'])
      : exec('npm', ['--version']);
  if (fallbackRes.ok) {
    const firstLine = fallbackRes.output.split(/\r?\n/)[0]?.trim();
    if (firstLine) return firstLine;
  }

  return null;
}

export function getCandidateAndroidSdkPaths(options?: {
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
}): string[] {
  const platform = options?.platform ?? process.platform;
  const homeDir = options?.homeDir ?? os.homedir();
  const env = options?.env ?? process.env;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;

  const rawCandidates: Array<string | undefined> = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
  ];

  if (platform === 'darwin') {
    rawCandidates.push(
      pathImpl.join(homeDir, 'Library', 'Android', 'sdk'),
      pathImpl.join(homeDir, 'Android', 'Sdk'),
    );
  } else if (platform === 'linux') {
    rawCandidates.push(
      pathImpl.join(homeDir, 'Android', 'Sdk'),
      '/opt/android-sdk',
      '/usr/lib/android-sdk',
    );
  } else if (platform === 'win32') {
    rawCandidates.push(
      pathImpl.join(homeDir, 'AppData', 'Local', 'Android', 'Sdk'),
      'C:\\Android\\Sdk',
      'D:\\Android\\Sdk',
      pathImpl.join(homeDir, 'Android', 'Sdk'),
    );
  } else {
    rawCandidates.push(
      pathImpl.join(homeDir, 'Android', 'Sdk'),
      pathImpl.join(homeDir, 'Library', 'Android', 'sdk'),
      '/opt/android-sdk',
      '/usr/lib/android-sdk',
    );
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const candidate of rawCandidates) {
    const trimmed = candidate?.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function detectEnvironment(
  workspaceRoot: string,
  options?: DetectEnvironmentOptions,
): EnvironmentReport {
  const platform = options?.platform ?? process.platform;
  const homeDir = options?.homeDir ?? os.homedir();
  const env = options?.env ?? process.env;
  const execPath = options?.execPath ?? process.execPath;
  const existsSync = options?.existsSync ?? fs.existsSync;
  const readdirSync = options?.readdirSync ?? ((p: string) => fs.readdirSync(p));
  const exec = options?.exec ?? safeExec;
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;

  const instructions: string[] = [];
  const remediations: EnvironmentRemediation[] = [];
  const nodeVersion = process.version;

  const npmVersion = detectNpmVersion({ platform, execPath, existsSync, exec });
  if (!npmVersion) {
    instructions.push('Install Node.js with npm and ensure npm is available on PATH.');
  }

  // Java check
  const javaRes = exec('java', ['-version']);
  const javaOutput = javaRes.output;
  const javaMajor = parseJavaMajorVersion(javaOutput);
  const javaInstalled = javaMajor !== null;
  const gradleCompatible = javaMajor === 17 || javaMajor === 21;

  let javaNote = 'Not detected';
  if (!javaInstalled) {
    javaNote = 'Java JDK 17 or 21 is required for Android Gradle builds.';
    instructions.push('Install Eclipse Temurin JDK 17 or JDK 21 and ensure JAVA_HOME is set.');
  } else if (!gradleCompatible) {
    javaNote = `Detected JDK ${javaMajor}. Capacitor/Android Gradle 8.x recommends JDK 17 or JDK 21 (JDK ${javaMajor} may fail Gradle compilation).`;
    instructions.push(`Install JDK 17 or JDK 21 and point JAVA_HOME to it for Android builds (current: JDK ${javaMajor}).`);
  } else {
    javaNote = `JDK ${javaMajor} detected (compatible with Android Gradle).`;
  }

  if (!gradleCompatible) {
    const fixCommand = platform === 'win32'
      ? 'winget install --id EclipseAdoptium.Temurin.17.JDK -e'
      : platform === 'darwin' ? 'brew install openjdk@17' : 'sudo apt install openjdk-17-jdk';
    remediations.push({ code: 'ERR_JDK_UNSUPPORTED', severity: 'error', message: javaNote, fixCommand });
  }

  // Android SDK detection
  const candidateSdkPaths = getCandidateAndroidSdkPaths({ platform, homeDir, env });

  let sdkPath: string | null = null;
  for (const candidate of candidateSdkPaths) {
    if (existsSync(candidate) && existsSync(pathImpl.join(candidate, 'platforms'))) {
      sdkPath = candidate;
      break;
    }
  }

  const platforms =
    sdkPath && existsSync(pathImpl.join(sdkPath, 'platforms'))
      ? readdirSync(pathImpl.join(sdkPath, 'platforms'))
      : [];
  const buildTools =
    sdkPath && existsSync(pathImpl.join(sdkPath, 'build-tools'))
      ? readdirSync(pathImpl.join(sdkPath, 'build-tools'))
      : [];

  let adbPath: string | null = null;
  if (sdkPath) {
    const exeName = platform === 'win32' ? 'adb.exe' : 'adb';
    const sdkAdb = pathImpl.join(sdkPath, 'platform-tools', exeName);
    if (existsSync(sdkAdb)) adbPath = sdkAdb;
  }

  if (!sdkPath || platforms.length === 0 || buildTools.length === 0) {
    const message = !sdkPath
      ? 'Install Android Studio or Android SDK Command-line Tools and set ANDROID_HOME.'
      : 'Open Android SDK Manager and install at least one Android Platform (API 34+) and Build-Tools.';
    instructions.push(message);
    remediations.push({
      code: 'ERR_ANDROID_SDK_MISSING',
      severity: 'error',
      message,
      fixCommand: 'sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0"',
    });
  }

  let freeMb: number | null = null;
  try {
    fs.mkdirSync(workspaceRoot, { recursive: true });
    const stat = fs.statfsSync(workspaceRoot);
    freeMb = Math.round((Number(stat.bavail) * Number(stat.bsize)) / (1024 * 1024));
  } catch {
    freeMb = null;
  }

  const readyForWebBuild = Boolean(nodeVersion && npmVersion);
  const readyForAndroidBuild =
    readyForWebBuild &&
    javaInstalled &&
    gradleCompatible &&
    Boolean(sdkPath) &&
    platforms.length > 0 &&
    buildTools.length > 0;

  return {
    platform,
    arch: process.arch,
    nodeVersion,
    npmVersion,
    java: {
      installed: javaInstalled,
      versionText: javaOutput ? javaOutput.split(/\r?\n/)[0] : null,
      majorVersion: javaMajor,
      gradleCompatible,
      note: javaNote,
    },
    androidSdk: {
      found: Boolean(sdkPath),
      sdkPath,
      adbPath,
      platforms,
      buildTools,
    },
    disk: { freeMb },
    readyForWebBuild,
    readyForAndroidBuild,
    instructions,
    remediations,
  };
}
