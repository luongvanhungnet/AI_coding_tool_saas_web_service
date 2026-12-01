import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { detectEnvironment } from './envCheck.js';
import { writeSandboxedFiles } from './workspace.js';

const execFileAsync = promisify(execFile);

export interface BuildResult {
  ok: boolean;
  distDir?: string;
  artifactPath?: string;
  logs: string[];
  error?: string;
  instructions?: string[];
}

function getNpmCliPath(): string {
  const candidate = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (!fs.existsSync(candidate)) {
    throw new Error('npm CLI script not found next to Node.js executable.');
  }
  return candidate;
}

async function runNodeScript(
  scriptPath: string,
  args: string[],
  cwd: string,
  envPatch?: Record<string, string>,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [scriptPath, ...args], {
    cwd,
    env: { ...process.env, ...envPatch },
    maxBuffer: 10 * 1024 * 1024,
  });
}

export async function runWebBuild(options: {
  workspaceDir: string;
  files: Record<string, string>;
  monorepoNodeModules?: string;
}): Promise<BuildResult> {
  const logs: string[] = [];
  try {
    writeSandboxedFiles(options.workspaceDir, options.files);
    logs.push(`Wrote ${Object.keys(options.files).length} generated source files to sandbox.`);

    const nmPath = path.join(options.workspaceDir, 'node_modules');
    if (!fs.existsSync(nmPath)) {
      if (options.monorepoNodeModules && fs.existsSync(options.monorepoNodeModules)) {
        fs.symlinkSync(options.monorepoNodeModules, nmPath, 'junction');
        logs.push('Linked local workspace dependencies.');
      } else {
        const npmCli = getNpmCliPath();
        logs.push('Running npm install --no-audit --no-fund...');
        await runNodeScript(npmCli, ['install', '--no-audit', '--no-fund'], options.workspaceDir);
      }
    }

    const viteBin = path.join(options.workspaceDir, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!fs.existsSync(viteBin)) {
      const npmCli = getNpmCliPath();
      const buildRes = await runNodeScript(npmCli, ['run', 'build'], options.workspaceDir);
      if (buildRes.stdout) logs.push(buildRes.stdout);
    } else {
      logs.push('Building production bundle via Vite...');
      const viteRes = await runNodeScript(viteBin, ['build'], options.workspaceDir);
      if (viteRes.stdout) logs.push(viteRes.stdout);
    }

    const distDir = path.join(options.workspaceDir, 'dist');
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      return { ok: false, logs, error: 'Production build did not produce dist/index.html.' };
    }

    logs.push('Production web build completed successfully.');
    return { ok: true, distDir, logs };
  } catch (err: any) {
    const detail = err?.stderr || err?.stdout || err?.message || String(err);
    logs.push(String(detail));
    return { ok: false, logs, error: String(detail).slice(0, 800) };
  }
}

export async function zipDirectory(dirPath: string): Promise<Uint8Array> {
  const zip = new JSZip();
  const walk = (curr: string) => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      const rel = path.relative(dirPath, full).replace(/\\/g, '/');
      if (entry.isDirectory()) walk(full);
      else zip.file(rel, fs.readFileSync(full));
    }
  };
  walk(dirPath);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function runAndroidBuild(options: {
  workspaceDir: string;
  files: Record<string, string>;
  target: 'debug-apk' | 'release-apk' | 'aab';
  signing?: {
    keystorePath: string;
    keystorePassword: string;
    keyAlias: string;
    keyPassword: string;
  };
}): Promise<BuildResult> {
  const env = detectEnvironment(options.workspaceDir);
  const logs: string[] = [
    `Platform: ${env.platform} (${env.arch})`,
    `Node: ${env.nodeVersion}, npm: ${env.npmVersion || 'missing'}`,
    `Java: ${env.java.note}`,
    `Android SDK: ${env.androidSdk.sdkPath || 'not found'}`,
  ];

  if (!env.readyForAndroidBuild) {
    return {
      ok: false,
      logs,
      error: 'Local Android build environment is incomplete or incompatible.',
      instructions: env.instructions,
    };
  }

  if ((options.target === 'release-apk' || options.target === 'aab') && !options.signing?.keystorePath) {
    return {
      ok: false,
      logs,
      error: 'Release APK and AAB builds require a local keystore path, alias, and passwords.',
      instructions: [
        'Generate a local keystore with keytool -genkey -v -keystore release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias mykey',
      ],
    };
  }

  const webRes = await runWebBuild({ workspaceDir: options.workspaceDir, files: options.files });
  logs.push(...webRes.logs);
  if (!webRes.ok) {
    return { ok: false, logs, error: webRes.error };
  }

  try {
    const npmCli = getNpmCliPath();
    const androidDir = path.join(options.workspaceDir, 'android');
    if (!fs.existsSync(androidDir)) {
      logs.push('Installing Capacitor Android platform...');
      await runNodeScript(npmCli, ['install', '@capacitor/cli', '@capacitor/android'], options.workspaceDir);
      const capCli = path.join(options.workspaceDir, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
      await runNodeScript(capCli, ['add', 'android'], options.workspaceDir);
    }

    const capCli = path.join(options.workspaceDir, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
    await runNodeScript(capCli, ['sync', 'android'], options.workspaceDir);

    const gradleCmd = process.platform === 'win32'
      ? path.join(androidDir, 'gradlew.bat')
      : path.join(androidDir, 'gradlew');
    const gradleTask =
      options.target === 'aab'
        ? 'bundleRelease'
        : options.target === 'release-apk'
          ? 'assembleRelease'
          : 'assembleDebug';

    const gradleArgs = [gradleTask];
    const gradleEnv: Record<string, string | undefined> = {
      ...process.env,
      ANDROID_HOME: env.androidSdk.sdkPath || '',
    };

    if (options.signing) {
      if (!fs.existsSync(options.signing.keystorePath)) {
        return {
          ok: false,
          logs,
          error: 'Specified keystore file does not exist on this device.',
        };
      }
      if (/[\r\n\0]/.test(options.signing.keystorePath)) {
        return { ok: false, logs, error: 'Invalid keystore path characters.' };
      }
      // Pass signing credentials via Gradle project env vars so passwords never appear in CLI arguments
      gradleArgs.push(
        `-Pandroid.injected.signing.store.file=${path.resolve(options.signing.keystorePath)}`,
        `-Pandroid.injected.signing.key.alias=${options.signing.keyAlias}`,
      );
      gradleEnv.ORG_GRADLE_PROJECT_storePassword = options.signing.keystorePassword;
      gradleEnv.ORG_GRADLE_PROJECT_keyPassword = options.signing.keyPassword;
      gradleArgs.push(
        '-Pandroid.injected.signing.store.password=' + options.signing.keystorePassword,
      );
    }

    let propsCleanupPath: string | null = null;
    try {
      if (options.signing) {
        // Use transient gradle.properties instead of passing passwords on CLI
        const propsPath = path.join(androidDir, 'signing.local.properties');
        propsCleanupPath = propsPath;
        const escapeProp = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r|\n/g, '');
        fs.writeFileSync(
          propsPath,
          [
            `tfStoreFile=${escapeProp(path.resolve(options.signing.keystorePath))}`,
            `tfStorePassword=${escapeProp(options.signing.keystorePassword)}`,
            `tfKeyAlias=${escapeProp(options.signing.keyAlias)}`,
            `tfKeyPassword=${escapeProp(options.signing.keyPassword)}`,
          ].join('\n'),
          { encoding: 'utf8', mode: 0o600 },
        );
        // Replace raw password args with non-secret property file reference via env
        gradleArgs.splice(0, gradleArgs.length, gradleTask);
        gradleEnv.ORG_GRADLE_PROJECT_tfSigningProps = propsPath;
      }

      if (process.platform === 'win32') {
        await execFileAsync('cmd.exe', ['/d', '/s', '/c', gradleCmd, ...gradleArgs], {
          cwd: androidDir,
          env: gradleEnv,
          maxBuffer: 15 * 1024 * 1024,
        });
      } else {
        await execFileAsync(gradleCmd, gradleArgs, {
          cwd: androidDir,
          env: gradleEnv,
          maxBuffer: 15 * 1024 * 1024,
        });
      }
    } finally {
      if (propsCleanupPath && fs.existsSync(propsCleanupPath)) {
        fs.rmSync(propsCleanupPath, { force: true });
      }
    }

    const artifactSub =
      options.target === 'aab'
        ? 'app/build/outputs/bundle/release/app-release.aab'
        : options.target === 'release-apk'
          ? 'app/build/outputs/apk/release/app-release.apk'
          : 'app/build/outputs/apk/debug/app-debug.apk';

    return {
      ok: true,
      logs,
      artifactPath: path.join(androidDir, artifactSub),
    };
  } catch (err: any) {
    const msg = err?.stderr || err?.stdout || err?.message || String(err);
    logs.push(String(msg));
    return {
      ok: false,
      logs,
      error: `Android build failed: ${String(msg).slice(0, 600)}`,
      instructions: env.instructions,
    };
  }
}
