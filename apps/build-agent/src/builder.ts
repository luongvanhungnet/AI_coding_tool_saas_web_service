import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { detectEnvironment, type EnvironmentReport } from './envCheck.js';
import { writeSandboxedFiles } from './workspace.js';

function execBuild(command: string, args: string[], options: {
  cwd: string;
  env: NodeJS.ProcessEnv;
  maxBuffer: number;
  signal?: AbortSignal;
}): Promise<{ stdout: string; stderr: string }> {
  const { cwd, env, signal, maxBuffer } = options;
  signal?.throwIfAborted();
  const grouped = process.platform !== 'win32';
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, detached: grouped, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let bytes = 0;
    let failure: Error | undefined;
    let escalation: NodeJS.Timeout | undefined;
    const kill = (killSignal: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        if (grouped) process.kill(-child.pid, killSignal);
        else child.kill(killSignal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') failure ??= error as Error;
      }
    };
    const stop = () => {
      if (escalation) return;
      kill('SIGTERM');
      escalation = setTimeout(() => kill('SIGKILL'), 1500);
      escalation.unref();
    };
    const abort = () => {
      if (!grouped && child.pid !== undefined) {
        const taskkill = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
        taskkill.once('error', stop);
        taskkill.once('exit', code => { if (code !== 0) stop(); });
      } else {
        stop();
      }
    };
    const capture = (chunks: Buffer[], chunk: Buffer) => {
      if (failure) return;
      bytes += chunk.length;
      if (bytes <= maxBuffer) chunks.push(chunk);
      else {
        failure = new Error('Build command output exceeded its buffer limit.');
        abort();
      }
    };
    child.stdout.on('data', chunk => capture(stdout, chunk));
    child.stderr.on('data', chunk => capture(stderr, chunk));
    child.once('error', error => { failure ??= error; });
    signal?.addEventListener('abort', abort, { once: true });
    child.once('close', code => {
      signal?.removeEventListener('abort', abort);
      if (escalation) {
        clearTimeout(escalation);
        if (grouped) kill('SIGKILL');
      }
      const output = { stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') };
      if (signal?.aborted) reject(signal.reason);
      else if (failure || code !== 0) reject(Object.assign(failure ?? new Error(`Build command exited with code ${code}.`), output));
      else resolve(output);
    });
  });
}

export type BuildAgentErrorCode =
  | 'ERR_AUTH_RATE_LIMITED'
  | 'ERR_UNAUTHORIZED'
  | 'ERR_ORIGIN_FORBIDDEN'
  | 'ERR_PATH_TRAVERSAL'
  | 'ERR_JDK_UNSUPPORTED'
  | 'ERR_ANDROID_SDK_MISSING'
  | 'ERR_BUILD_QUEUE_FULL'
  | 'ERR_BUILD_CANCELLED'
  | 'ERR_BUILD_NOT_FOUND'
  | 'ERR_BUILD_FAILED';

export const DEFAULT_BUILD_CONCURRENCY = 1;
export const DEFAULT_MAX_BUILD_QUEUE_DEPTH = 5;

export function defaultInstructionForCode(code: BuildAgentErrorCode): string {
  switch (code) {
    case 'ERR_AUTH_RATE_LIMITED':
      return 'Wait for the pairing lockout to expire and retry with the current token.';
    case 'ERR_UNAUTHORIZED':
      return 'Include the build-agent pairing token in the Authorization: Bearer <token> header.';
    case 'ERR_ORIGIN_FORBIDDEN':
      return 'Send requests from an allowed loopback origin (http://localhost or http://127.0.0.1).';
    case 'ERR_PATH_TRAVERSAL':
      return 'Use a valid projectId and relative file paths contained within the project workspace.';
    case 'ERR_JDK_UNSUPPORTED':
      return 'Install Eclipse Temurin JDK 17 or JDK 21 and point JAVA_HOME to it for Android builds.';
    case 'ERR_ANDROID_SDK_MISSING':
      return 'Install Android Studio or Android SDK Command-line Tools (with at least one Platform and Build-Tools) and set ANDROID_HOME.';
    case 'ERR_BUILD_CANCELLED':
      return 'Submit a new build if an artifact is still needed.';
    case 'ERR_BUILD_NOT_FOUND':
      return 'Use a build ID returned by the build queue.';
    case 'ERR_BUILD_QUEUE_FULL':
      return 'Wait for currently running or queued builds to finish and retry your request.';
    case 'ERR_BUILD_FAILED':
    default:
      return 'Review the build logs and error details, fix any issues, and retry the request.';
  }
}

export class BuildAgentError extends Error {
  readonly code: BuildAgentErrorCode;
  readonly statusCode: number;
  readonly instructions: string[];

  constructor(options: {
    code: BuildAgentErrorCode;
    message: string;
    statusCode?: number;
    instructions?: string[];
  }) {
    super(options.message);
    this.name = 'BuildAgentError';
    this.code = options.code;
    this.statusCode = options.statusCode ?? 400;
    this.instructions =
      options.instructions && options.instructions.length > 0
        ? options.instructions
        : [defaultInstructionForCode(options.code)];
  }
}

export function isPathTraversalError(err: unknown): boolean {
  if (err instanceof BuildAgentError && err.code === 'ERR_PATH_TRAVERSAL') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /path traversal|unsafe projectId|unsafe relative file path/i.test(msg);
}

type BuildJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
interface BuildJob {
  id: string;
  status: BuildJobStatus;
  controller: AbortController;
}

interface QueuedTask<T> {
  job: BuildJob;
  run: () => Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

export interface BuildQueueOptions {
  concurrency?: number;
  maxQueueDepth?: number;
  timeoutMs?: number;
}

export interface BuildQueueStats {
  active: number;
  queued: number;
  concurrency: number;
  maxQueueDepth: number;
}

export class BuildQueue {
  private readonly concurrency: number;
  private readonly maxQueueDepth: number;
  private readonly timeoutMs: number;
  private readonly jobs = new Map<string, BuildJob>();
  private activeCount = 0;
  private readonly pending: Array<QueuedTask<any>> = [];

  constructor(options: BuildQueueOptions = {}) {
    this.timeoutMs = Math.max(1, options.timeoutMs ?? 15 * 60_000);
    this.concurrency = Math.max(1, Math.floor(options.concurrency ?? DEFAULT_BUILD_CONCURRENCY));
    this.maxQueueDepth = Math.max(0, Math.floor(options.maxQueueDepth ?? DEFAULT_MAX_BUILD_QUEUE_DEPTH));
  }

  getStats(): BuildQueueStats {
    return {
      active: this.activeCount,
      queued: this.pending.length,
      concurrency: this.concurrency,
      maxQueueDepth: this.maxQueueDepth,
    };
  }

  listJobs(): { id: string; status: BuildJobStatus }[] {
    return [...this.jobs.values()].map(({ id, status }) => ({ id, status }));
  }

  cancel(id: string, message = 'Build cancelled.'): boolean {
    const job = this.jobs.get(id);
    if (!job || !['queued', 'running'].includes(job.status)) return false;
    job.status = 'cancelled';
    const error = new BuildAgentError({ code: 'ERR_BUILD_CANCELLED', message, statusCode: 409 });
    const pendingIndex = this.pending.findIndex(task => task.job === job);
    job.controller.abort(error);
    if (pendingIndex >= 0) {
      const [task] = this.pending.splice(pendingIndex, 1);
      task.reject(error);
      this.pruneJobs();
    }
    return true;
  }

  enqueue<T>(task: (signal: AbortSignal) => Promise<T>, id: string = randomUUID()): Promise<T> {
    if (this.jobs.has(id)) {
      return Promise.reject(new BuildAgentError({
        code: 'ERR_BUILD_FAILED', statusCode: 409, message: 'This build ID is already in use.',
      }));
    }
    const canStart = this.activeCount < this.concurrency;
    if (!canStart && this.pending.length >= this.maxQueueDepth) {
      return Promise.reject(
        new BuildAgentError({
          code: 'ERR_BUILD_QUEUE_FULL',
          statusCode: 429,
          message: `Build queue is full (active: ${this.activeCount}, queued: ${this.pending.length}/${this.maxQueueDepth}).`,
          instructions: [defaultInstructionForCode('ERR_BUILD_QUEUE_FULL')],
        }),
      );
    }

    const job: BuildJob = { id, status: 'queued', controller: new AbortController() };
    this.jobs.set(id, job);
    const run = () => task(job.controller.signal);
    if (canStart) return this.startTask(job, run);
    return new Promise<T>((resolve, reject) => {
      this.pending.push({ job, run, resolve, reject });
    });
  }

  private async startTask<T>(job: BuildJob, run: () => Promise<T>): Promise<T> {
    this.activeCount += 1;
    job.status = 'running';
    const timeout = setTimeout(() => this.cancel(job.id, 'Build exceeded its time limit.'), this.timeoutMs);
    timeout.unref();
    try {
      const result = await run();
      job.controller.signal.throwIfAborted();
      job.status = result && typeof result === 'object' && 'ok' in result && result.ok === false
        ? 'failed' : 'completed';
      return result;
    } catch (error) {
      job.controller.signal.throwIfAborted();
      job.status = 'failed';
      throw error;
    } finally {
      clearTimeout(timeout);
      this.activeCount -= 1;
      this.pruneJobs();
      this.drainNext();
    }
  }

  private pruneJobs(): void {
    const terminal = [...this.jobs.values()].filter(job => !['queued', 'running'].includes(job.status));
    for (const job of terminal.slice(0, Math.max(0, terminal.length - 50))) this.jobs.delete(job.id);
  }

  private drainNext(): void {
    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift()!;
      this.startTask(next.job, next.run).then(next.resolve, next.reject);
    }
  }
}

const MAX_BUILD_LOG_LINES = 500;

export function appendBuildLogs(logs: string[], ...entries: string[]): void {
  for (const entry of entries) {
    for (const line of entry.split(/\r?\n/).slice(-MAX_BUILD_LOG_LINES)) logs.push(line.slice(0, 8192));
    if (logs.length > MAX_BUILD_LOG_LINES) logs.splice(0, logs.length - MAX_BUILD_LOG_LINES);
  }
}

export interface BuildResult {
  ok: boolean;
  distDir?: string;
  artifactPath?: string;
  logs: string[];
  code?: BuildAgentErrorCode;
  error?: string;
  message?: string;
  instructions?: string[];
}

function findSiblingNpmCliPath(): string | null {
  const candidate = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  return fs.existsSync(candidate) ? candidate : null;
}

async function runNodeScript(
  scriptPath: string,
  args: string[],
  cwd: string,
  envPatch?: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ stdout: string; stderr: string }> {
  return execBuild(process.execPath, [scriptPath, ...args], {
    cwd,
    env: { ...process.env, ...envPatch },
    signal,
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function runNpm(
  args: string[],
  cwd: string,
  envPatch?: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ stdout: string; stderr: string }> {
  const npmCli = findSiblingNpmCliPath();
  if (npmCli) {
    return runNodeScript(npmCli, args, cwd, envPatch, signal);
  }
  const env = { ...process.env, ...envPatch };
  if (process.platform === 'win32') {
    return execBuild('cmd.exe', ['/d', '/s', '/c', 'npm', ...args], {
      cwd,
      env,
      signal,
      maxBuffer: 10 * 1024 * 1024,
    });
  }
  return execBuild('npm', args, {
    cwd,
    env,
    signal,
    maxBuffer: 10 * 1024 * 1024,
  });
}

export async function runWebBuild(options: {
  workspaceDir: string;
  signal?: AbortSignal;
  files: Record<string, string>;
  monorepoNodeModules?: string;
}): Promise<BuildResult> {
  const logs: string[] = [];
  const { signal } = options;
  signal?.throwIfAborted();
  try {
    writeSandboxedFiles(options.workspaceDir, options.files);
    appendBuildLogs(logs, `Wrote ${Object.keys(options.files).length} generated source files to sandbox.`);

    const nmPath = path.join(options.workspaceDir, 'node_modules');
    if (!fs.existsSync(nmPath)) {
      if (options.monorepoNodeModules && fs.existsSync(options.monorepoNodeModules)) {
        fs.symlinkSync(options.monorepoNodeModules, nmPath, 'junction');
        appendBuildLogs(logs, 'Linked local workspace dependencies.');
      } else {
        appendBuildLogs(logs, 'Running npm install --no-audit --no-fund...');
        await runNpm(['install', '--no-audit', '--no-fund'], options.workspaceDir, undefined, signal);
      }
    }

    const viteBin = path.join(options.workspaceDir, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!fs.existsSync(viteBin)) {
      const buildRes = await runNpm(['run', 'build'], options.workspaceDir, undefined, signal);
      if (buildRes.stdout) appendBuildLogs(logs, buildRes.stdout);
    } else {
      appendBuildLogs(logs, 'Building production bundle via Vite...');
      const viteRes = await runNodeScript(viteBin, ['build'], options.workspaceDir, undefined, signal);
      if (viteRes.stdout) appendBuildLogs(logs, viteRes.stdout);
    }

    const distDir = path.join(options.workspaceDir, 'dist');
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      const message = 'Production build did not produce dist/index.html.';
      return {
        ok: false,
        logs,
        code: 'ERR_BUILD_FAILED',
        error: message,
        message,
        instructions: [defaultInstructionForCode('ERR_BUILD_FAILED')],
      };
    }

    appendBuildLogs(logs, 'Production web build completed successfully.');
    return { ok: true, distDir, logs };
  } catch (err: any) {
    const detail = err?.stderr || err?.stdout || err?.message || String(err);
    appendBuildLogs(logs, String(detail));
    const code: BuildAgentErrorCode = isPathTraversalError(err)
      ? 'ERR_PATH_TRAVERSAL'
      : 'ERR_BUILD_FAILED';
    const message = String(detail).slice(0, 800);
    return {
      ok: false,
      logs,
      code,
      error: message,
      message,
      instructions: [defaultInstructionForCode(code)],
    };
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
  signal?: AbortSignal;
  files: Record<string, string>;
  target: 'debug-apk' | 'release-apk' | 'aab';
  signing?: {
    keystorePath: string;
    keystorePassword: string;
    keyAlias: string;
    keyPassword: string;
  };
  detectEnv?: (workspaceRoot: string) => EnvironmentReport;
}): Promise<BuildResult> {
  const { signal } = options;
  signal?.throwIfAborted();
  const env = (options.detectEnv ?? detectEnvironment)(options.workspaceDir);
  const logs: string[] = [
    `Platform: ${env.platform} (${env.arch})`,
    `Node: ${env.nodeVersion}, npm: ${env.npmVersion || 'missing'}`,
    `Java: ${env.java.note}`,
    `Android SDK: ${env.androidSdk.sdkPath || 'not found'}`,
  ];

  if (!env.readyForAndroidBuild) {
    let code: BuildAgentErrorCode;
    let message: string;
    if (!env.java.installed || !env.java.gradleCompatible) {
      code = 'ERR_JDK_UNSUPPORTED';
      message = !env.java.installed
        ? 'Java JDK 17 or 21 is required for Android builds.'
        : `Unsupported JDK ${env.java.majorVersion}. Android Gradle builds require JDK 17 or JDK 21.`;
    } else if (
      !env.androidSdk.found ||
      env.androidSdk.platforms.length === 0 ||
      env.androidSdk.buildTools.length === 0
    ) {
      code = 'ERR_ANDROID_SDK_MISSING';
      message = !env.androidSdk.found
        ? 'Android SDK was not found on this machine.'
        : 'Android SDK is missing required platforms or build-tools.';
    } else {
      code = 'ERR_BUILD_FAILED';
      message = 'Local Android build environment is incomplete or incompatible.';
    }

    const instructions =
      env.instructions.length > 0 ? env.instructions : [defaultInstructionForCode(code)];
    return {
      ok: false,
      logs,
      code,
      error: message,
      message,
      instructions,
    };
  }

  if ((options.target === 'release-apk' || options.target === 'aab') && !options.signing?.keystorePath) {
    const message = 'Release APK and AAB builds require a local keystore path, alias, and passwords.';
    return {
      ok: false,
      logs,
      code: 'ERR_BUILD_FAILED',
      error: message,
      message,
      instructions: [
        'Generate a local keystore with keytool -genkey -v -keystore release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias mykey',
      ],
    };
  }

  const webRes = await runWebBuild({ workspaceDir: options.workspaceDir, files: options.files, signal });
  appendBuildLogs(logs, ...webRes.logs);
  if (!webRes.ok) {
    const code = webRes.code ?? 'ERR_BUILD_FAILED';
    const message = webRes.message || webRes.error || 'Web build step failed before Android packaging.';
    return {
      ok: false,
      logs,
      code,
      error: message,
      message,
      instructions:
        webRes.instructions && webRes.instructions.length > 0
          ? webRes.instructions
          : [defaultInstructionForCode(code)],
    };
  }

  try {
    const androidDir = path.join(options.workspaceDir, 'android');
    if (!fs.existsSync(androidDir)) {
      appendBuildLogs(logs, 'Installing Capacitor Android platform...');
      await runNpm(['install', '@capacitor/cli', '@capacitor/android'], options.workspaceDir, undefined, signal);
      const capCli = path.join(options.workspaceDir, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
      await runNodeScript(capCli, ['add', 'android'], options.workspaceDir, undefined, signal);
    }

    const capCli = path.join(options.workspaceDir, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
    await runNodeScript(capCli, ['sync', 'android'], options.workspaceDir, undefined, signal);

    const gradleCmd = process.platform === 'win32'
      ? path.join(androidDir, 'gradlew.bat')
      : path.join(androidDir, 'gradlew');
    const gradleTask =
      options.target === 'aab'
        ? 'bundleRelease'
        : options.target === 'release-apk'
          ? 'assembleRelease'
          : 'assembleDebug';

    const gradleArgs = [gradleTask, '--no-daemon'];
    const gradleEnv: Record<string, string | undefined> = {
      ...process.env,
      ANDROID_HOME: env.androidSdk.sdkPath || '',
    };

    if (options.signing) {
      if (!fs.existsSync(options.signing.keystorePath)) {
        const message = 'Specified keystore file does not exist on this device.';
        return {
          ok: false,
          logs,
          code: 'ERR_BUILD_FAILED',
          error: message,
          message,
          instructions: ['Verify that the configured keystorePath exists and is readable on this device.'],
        };
      }
      if (/[\r\n\0]/.test(options.signing.keystorePath)) {
        const message = 'Invalid keystore path characters.';
        return {
          ok: false,
          logs,
          code: 'ERR_BUILD_FAILED',
          error: message,
          message,
          instructions: ['Provide a clean filesystem path without control characters for keystorePath.'],
        };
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
        gradleArgs.splice(0, gradleArgs.length, gradleTask, '--no-daemon');
        gradleEnv.ORG_GRADLE_PROJECT_tfSigningProps = propsPath;
      }

      if (process.platform === 'win32') {
        await execBuild('cmd.exe', ['/d', '/s', '/c', gradleCmd, ...gradleArgs], {
          cwd: androidDir,
          env: gradleEnv,
          signal,
          maxBuffer: 15 * 1024 * 1024,
        });
      } else {
        await execBuild(gradleCmd, gradleArgs, {
          cwd: androidDir,
          env: gradleEnv,
          signal,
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
    appendBuildLogs(logs, String(msg));
    const code: BuildAgentErrorCode = isPathTraversalError(err)
      ? 'ERR_PATH_TRAVERSAL'
      : 'ERR_BUILD_FAILED';
    const message = `Android build failed: ${String(msg).slice(0, 600)}`;
    const instructions =
      env.instructions.length > 0 ? env.instructions : [defaultInstructionForCode(code)];
    return {
      ok: false,
      logs,
      code,
      error: message,
      message,
      instructions,
    };
  }
}
