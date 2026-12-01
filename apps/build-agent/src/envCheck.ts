import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
}

function safeExec(cmd: string, args: string[]): { ok: boolean; output: string } {
  try {
    const out = execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    });
    return { ok: true, output: out.trim() };
  } catch (err: any) {
    const combined = `${err?.stdout || ''}\n${err?.stderr || ''}`.trim();
    return { ok: false, output: combined };
  }
}

export function parseJavaMajorVersion(text: string): number | null {
  const match = text.match(/version\s+"(\d+)(?:\.(\d+))?/i);
  if (!match) return null;
  const first = Number(match[1]);
  if (first === 1 && match[2]) return Number(match[2]);
  return Number.isFinite(first) ? first : null;
}

export function detectEnvironment(workspaceRoot: string): EnvironmentReport {
  const instructions: string[] = [];
  const nodeVersion = process.version;

  let npmVersion: string | null = null;
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fs.existsSync(npmCli)) {
    const res = safeExec(process.execPath, [npmCli, '--version']);
    if (res.ok) npmVersion = res.output.split(/\r?\n/)[0].trim();
  }

  // Java check
  const javaRes = safeExec('java', ['-version']);
  const javaOutput = javaRes.output;
  const javaMajor = parseJavaMajorVersion(javaOutput);
  const javaInstalled = javaMajor !== null;
  const gradleCompatible = javaMajor !== null && javaMajor >= 17 && javaMajor <= 21;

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

  // Android SDK detection
  const candidateSdkPaths = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk'),
    'C:\\Android\\Sdk',
    'D:\\Android\\Sdk',
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter((p): p is string => Boolean(p));

  let sdkPath: string | null = null;
  for (const candidate of candidateSdkPaths) {
    if (fs.existsSync(candidate) && fs.existsSync(path.join(candidate, 'platforms'))) {
      sdkPath = candidate;
      break;
    }
  }

  const platforms =
    sdkPath && fs.existsSync(path.join(sdkPath, 'platforms'))
      ? fs.readdirSync(path.join(sdkPath, 'platforms'))
      : [];
  const buildTools =
    sdkPath && fs.existsSync(path.join(sdkPath, 'build-tools'))
      ? fs.readdirSync(path.join(sdkPath, 'build-tools'))
      : [];

  let adbPath: string | null = null;
  if (sdkPath) {
    const exeName = process.platform === 'win32' ? 'adb.exe' : 'adb';
    const sdkAdb = path.join(sdkPath, 'platform-tools', exeName);
    if (fs.existsSync(sdkAdb)) adbPath = sdkAdb;
  }

  if (!sdkPath) {
    instructions.push(
      'Install Android Studio or Android SDK Command-line Tools and set ANDROID_HOME.',
    );
  } else if (platforms.length === 0 || buildTools.length === 0) {
    instructions.push('Open Android SDK Manager and install at least one Android Platform (API 34+) and Build-Tools.');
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
    platform: process.platform,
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
  };
}
