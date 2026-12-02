import { randomUUID } from 'node:crypto';
import path from 'node:path';
import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import { isSafeRelativePath } from '@templateforge/core';
import { isAllowedAgentOrigin, loadOrCreatePairingToken, verifyBearerToken } from './auth.js';
import { detectEnvironment, type EnvironmentReport } from './envCheck.js';
import { LocalHostingManager } from './localHost.js';
import {
  appendBuildLogs,
  BuildAgentError,
  type BuildAgentErrorCode,
  BuildQueue,
  type BuildResult,
  defaultInstructionForCode,
  isPathTraversalError,
  runAndroidBuild,
  runWebBuild,
  zipDirectory,
} from './builder.js';
import { pruneOldWorkspaces, resolveSandboxedWorkspace } from './workspace.js';

export interface BuildAgentOptions {
  dataDir: string;
  workspacesDir: string;
  monorepoNodeModules?: string;
  buildQueue?: BuildQueue;
  rotatePairingToken?: boolean;
  authRateLimit?: { maxFailures?: number; windowMs?: number; now?: () => number };
  detectEnv?: (workspaceRoot: string) => EnvironmentReport;
  webBuilder?: typeof runWebBuild;
  androidBuilder?: typeof runAndroidBuild;
}

export interface BuildAgentErrorPayload {
  ok: false;
  code: BuildAgentErrorCode;
  error: string;
  message: string;
  instructions: string[];
  logs?: string[];
}

function createErrorPayload(options: {
  code: BuildAgentErrorCode;
  message: string;
  instructions?: string[];
  logs?: string[];
}): BuildAgentErrorPayload {
  const instructions =
    options.instructions && options.instructions.length > 0
      ? options.instructions
      : [defaultInstructionForCode(options.code)];
  return {
    ok: false,
    code: options.code,
    error: options.message,
    message: options.message,
    instructions,
    ...(options.logs !== undefined ? { logs: options.logs } : {}),
  };
}

function normalizeFailedBuildResult(
  res: BuildResult,
  fallbackMessage: string,
): BuildResult & BuildAgentErrorPayload {
  const code = res.code ?? 'ERR_BUILD_FAILED';
  const message = res.message || res.error || fallbackMessage;
  const instructions =
    res.instructions && res.instructions.length > 0
      ? res.instructions
      : [defaultInstructionForCode(code)];
  return {
    ...res,
    ok: false,
    code,
    error: message,
    message,
    instructions,
    logs: res.logs ?? [],
  };
}

function toHttpError(
  err: unknown,
  fallbackMessage: string,
  includeLogs = false,
): { statusCode: number; payload: BuildAgentErrorPayload } {
  if (err instanceof BuildAgentError) {
    return {
      statusCode: err.statusCode,
      payload: createErrorPayload({
        code: err.code,
        message: err.message,
        instructions: err.instructions,
        ...(includeLogs ? { logs: [] } : {}),
      }),
    };
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  const code: BuildAgentErrorCode = isPathTraversalError(err)
    ? 'ERR_PATH_TRAVERSAL'
    : 'ERR_BUILD_FAILED';
  return {
    statusCode: 400,
    payload: createErrorPayload({
      code,
      message,
      ...(includeLogs ? { logs: [] } : {}),
    }),
  };
}

function assertSafeBuildFiles(files: Record<string, string>): void {
  for (const relPath of Object.keys(files)) {
    if (!isSafeRelativePath(relPath)) {
      throw new BuildAgentError({
        code: 'ERR_PATH_TRAVERSAL',
        statusCode: 400,
        message: `Unsafe relative file path rejected: "${relPath}"`,
      });
    }
  }
}

const WebBuildSchema = z.object({
  projectId: z.string().min(1).max(80),
  files: z.record(z.string()),
});

const AndroidBuildSchema = z.object({
  projectId: z.string().min(1).max(80),
  files: z.record(z.string()),
  target: z.enum(['debug-apk', 'release-apk', 'aab']).default('debug-apk'),
  signing: z
    .object({
      keystorePath: z.string().min(1),
      keystorePassword: z.string().min(1),
      keyAlias: z.string().min(1),
      keyPassword: z.string().min(1),
    })
    .optional(),
});

const HostStartSchema = z.object({
  projectId: z.string().min(1).max(80),
  port: z.number().int().min(1024).max(65535).default(4178),
  allowLan: z.boolean().optional(),
});

const HostStopSchema = z.object({
  projectId: z.string().min(1).max(80),
});

export async function createBuildAgent(options: BuildAgentOptions): Promise<{
  app: FastifyInstance;
  pairingToken: string;
  hosting: LocalHostingManager;
  buildQueue: BuildQueue;
}> {
  const pairing = loadOrCreatePairingToken(options.dataDir, options.rotatePairingToken);
  const hosting = new LocalHostingManager();
  const buildQueue = options.buildQueue ?? new BuildQueue();
  const envDetector = options.detectEnv ?? detectEnvironment;
  const webBuilder = options.webBuilder ?? runWebBuild;
  const androidBuilder =
    options.androidBuilder ??
    ((buildOpts) => runAndroidBuild({ ...buildOpts, detectEnv: envDetector }));

  const app = Fastify({ logger: false, bodyLimit: 15 * 1024 * 1024 });
  await app.register(cors, {
    origin: (origin, cb) => {
      if (isAllowedAgentOrigin(origin)) cb(null, true);
      else cb(null, false);
    },
  });

  app.setErrorHandler((err, _request, reply) => {
    const mapped = toHttpError(err, 'Unexpected build agent error.');
    const rawStatus = (err as { statusCode?: number })?.statusCode;
    const statusCode =
      err instanceof BuildAgentError
        ? mapped.statusCode
        : typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus < 600
          ? rawStatus
          : 500;
    return reply.status(statusCode).send(mapped.payload);
  });

  const { maxFailures = 5, windowMs = 30_000, now = Date.now } = options.authRateLimit ?? {};
  let failures = 0;
  let expiresAt = 0;

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && !isAllowedAgentOrigin(origin)) {
      return reply.status(403).send(
        createErrorPayload({
          code: 'ERR_ORIGIN_FORBIDDEN',
          message: 'Origin not permitted by local build agent.',
        }),
      );
    }
    if (request.url === '/api/health') return;
    const timestamp = now();
    if (timestamp >= expiresAt) failures = 0;
    if (failures < maxFailures) {
      if (verifyBearerToken(request.headers.authorization, pairing.token)) {
        failures = 0;
        return;
      }
      if (failures === 0) expiresAt = timestamp + windowMs;
      failures += 1;
    }
    if (failures >= maxFailures) {
      return reply.header('Retry-After', Math.ceil((expiresAt - timestamp) / 1000)).status(429).send(
        createErrorPayload({ code: 'ERR_AUTH_RATE_LIMITED', message: 'Too many invalid pairing attempts.' }),
      );
    }
    return reply.status(401).send(
      createErrorPayload({
        code: 'ERR_UNAUTHORIZED',
        message: 'Unauthorized: invalid or missing pairing token.',
      }),
    );
  });

  app.addHook('preClose', async () => {
    for (const { id } of buildQueue.listJobs()) buildQueue.cancel(id);
  });
  app.addHook('onClose', async () => {
    await hosting.stopAll();
  });

  app.get('/api/health', async () => ({
    ok: true,
    service: 'templateforge-build-agent',
    pairingRequired: true,
    timestamp: new Date().toISOString(),
  }));

  app.get('/api/env', async () => envDetector(options.workspacesDir));

  app.get('/api/builds', async () => ({ jobs: buildQueue.listJobs() }));
  app.delete<{ Params: { id: string } }>('/api/builds/:id', async (request, reply) => {
    if (buildQueue.cancel(request.params.id)) return { ok: true, status: 'cancelled' };
    return reply.status(404).send(createErrorPayload({
      code: 'ERR_BUILD_NOT_FOUND', message: 'No running or queued build has that ID.',
    }));
  });

  const activeWorkspaces = new Map<string, number>();
  async function enqueueWorkspace<T>(workspace: string, id: string, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    activeWorkspaces.set(workspace, (activeWorkspaces.get(workspace) ?? 0) + 1);
    try {
      return await buildQueue.enqueue(async signal => {
        const protectedWorkspaces = new Set(activeWorkspaces.keys());
        for (const site of hosting.list()) protectedWorkspaces.add(path.dirname(site.distDir));
        pruneOldWorkspaces(options.workspacesDir, { protectedWorkspaces });
        return work(signal);
      }, id);
    } finally {
      const remaining = (activeWorkspaces.get(workspace) ?? 1) - 1;
      if (remaining) activeWorkspaces.set(workspace, remaining);
      else activeWorkspaces.delete(workspace);
    }
  }

  function getBuildId(header: string | string[] | undefined): string {
    if (header === undefined) return randomUUID();
    if (typeof header === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(header)) return header;
    throw new BuildAgentError({ code: 'ERR_BUILD_FAILED', message: 'Invalid X-Build-Id header.' });
  }

  async function limitLogs(result: Promise<BuildResult>): Promise<BuildResult> {
    const outcome = await result;
    const logs: string[] = [];
    for (const line of outcome.logs) appendBuildLogs(logs, line);
    return { ...outcome, logs };
  }

  app.post('/api/build/web', async (request, reply) => {
    const parsed = WebBuildSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(
        createErrorPayload({
          code: 'ERR_BUILD_FAILED',
          message: parsed.error.issues.map((i) => i.message).join('; '),
          logs: [],
        }),
      );
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      assertSafeBuildFiles(parsed.data.files);
      const buildId = getBuildId(request.headers['x-build-id']);
      reply.header('X-Build-Id', buildId);
      const res = await enqueueWorkspace(workspaceDir, buildId, signal =>
        limitLogs(webBuilder({
          signal,
          workspaceDir,
          files: parsed.data.files,
          monorepoNodeModules: options.monorepoNodeModules,
        })),
      );
      if (res.ok) {
        return reply.status(200).send(res);
      }
      const failed = normalizeFailedBuildResult(res, 'Web build failed.');
      const status = failed.code === 'ERR_BUILD_QUEUE_FULL' ? 429 : 400;
      return reply.status(status).send(failed);
    } catch (err) {
      const { statusCode, payload } = toHttpError(err, 'Invalid build request.', true);
      return reply.status(statusCode).send(payload);
    }
  });

  app.post('/api/build/web/zip', async (request, reply) => {
    const parsed = WebBuildSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(
        createErrorPayload({
          code: 'ERR_BUILD_FAILED',
          message: parsed.error.issues.map((i) => i.message).join('; '),
          logs: [],
        }),
      );
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      assertSafeBuildFiles(parsed.data.files);
      const buildId = getBuildId(request.headers['x-build-id']);
      reply.header('X-Build-Id', buildId);
      const outcome = await enqueueWorkspace(workspaceDir, buildId, async signal => {
        const res = await limitLogs(webBuilder({
          signal,
          workspaceDir,
          files: parsed.data.files,
          monorepoNodeModules: options.monorepoNodeModules,
        }));
        signal.throwIfAborted();
        if (!res.ok || !res.distDir) {
          return { ok: false as const, res };
        }
        const zipBytes = await zipDirectory(res.distDir);
        return { ok: true as const, zipBytes };
      });
      if (!outcome.ok) {
        const failed = normalizeFailedBuildResult(outcome.res, 'ZIP build failed.');
        const status = failed.code === 'ERR_BUILD_QUEUE_FULL' ? 429 : 400;
        return reply.status(status).send(failed);
      }
      return reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="${parsed.data.projectId}-dist.zip"`)
        .send(Buffer.from(outcome.zipBytes));
    } catch (err) {
      const { statusCode, payload } = toHttpError(err, 'ZIP build failed.', true);
      return reply.status(statusCode).send(payload);
    }
  });

  app.post('/api/build/android', async (request, reply) => {
    const parsed = AndroidBuildSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(
        createErrorPayload({
          code: 'ERR_BUILD_FAILED',
          message: parsed.error.issues.map((i) => i.message).join('; '),
          logs: [],
        }),
      );
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      assertSafeBuildFiles(parsed.data.files);
      const buildId = getBuildId(request.headers['x-build-id']);
      reply.header('X-Build-Id', buildId);
      const res = await enqueueWorkspace(workspaceDir, buildId, signal =>
        limitLogs(androidBuilder({
          signal,
          workspaceDir,
          files: parsed.data.files,
          target: parsed.data.target,
          signing: parsed.data.signing,
        })),
      );
      if (res.ok) {
        return reply.status(200).send(res);
      }
      const failed = normalizeFailedBuildResult(res, 'Android build failed.');
      const status =
        failed.code === 'ERR_BUILD_QUEUE_FULL'
          ? 429
          : failed.code === 'ERR_PATH_TRAVERSAL'
            ? 400
            : 422;
      return reply.status(status).send(failed);
    } catch (err) {
      const { statusCode, payload } = toHttpError(err, 'Android build rejected.', true);
      return reply.status(statusCode).send(payload);
    }
  });

  app.get('/api/host/status', async () => ({
    sites: hosting.list(),
  }));

  app.post('/api/host/start', async (request, reply) => {
    const parsed = HostStartSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(
        createErrorPayload({
          code: 'ERR_BUILD_FAILED',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        }),
      );
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      const distDir = path.join(workspaceDir, 'dist');
      const info = await hosting.start({
        projectId: parsed.data.projectId,
        distDir,
        port: parsed.data.port,
        allowLan: parsed.data.allowLan,
      });
      return { ok: true, site: info };
    } catch (err) {
      const { statusCode, payload } = toHttpError(err, 'Unable to start local hosting server.');
      return reply.status(statusCode).send(payload);
    }
  });

  app.post('/api/host/stop', async (request, reply) => {
    const parsed = HostStopSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send(
        createErrorPayload({
          code: 'ERR_BUILD_FAILED',
          message: 'Invalid projectId.',
        }),
      );
    }
    const stopped = await hosting.stop(parsed.data.projectId);
    return { ok: true, stopped };
  });

  return { app, pairingToken: pairing.token, hosting, buildQueue };
}
