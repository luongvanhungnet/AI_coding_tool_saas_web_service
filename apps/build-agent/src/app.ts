import path from 'node:path';
import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import { isAllowedAgentOrigin, loadOrCreatePairingToken, verifyBearerToken } from './auth.js';
import { detectEnvironment } from './envCheck.js';
import { LocalHostingManager } from './localHost.js';
import { runAndroidBuild, runWebBuild, zipDirectory } from './builder.js';
import { resolveSandboxedWorkspace } from './workspace.js';

export interface BuildAgentOptions {
  dataDir: string;
  workspacesDir: string;
  monorepoNodeModules?: string;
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
}> {
  const pairing = loadOrCreatePairingToken(options.dataDir);
  const hosting = new LocalHostingManager();

  const app = Fastify({ logger: false, bodyLimit: 15 * 1024 * 1024 });
  await app.register(cors, {
    origin: (origin, cb) => {
      if (isAllowedAgentOrigin(origin)) cb(null, true);
      else cb(null, false);
    },
  });

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && !isAllowedAgentOrigin(origin)) {
      return reply.status(403).send({ error: 'Origin not permitted by local build agent.' });
    }
    if (request.url === '/api/health') return;
    if (!verifyBearerToken(request.headers.authorization, pairing.token)) {
      return reply.status(401).send({ error: 'Unauthorized: invalid or missing pairing token.' });
    }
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

  app.get('/api/env', async () => detectEnvironment(options.workspacesDir));

  app.post('/api/build/web', async (request, reply) => {
    const parsed = WebBuildSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') });
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      const res = await runWebBuild({
        workspaceDir,
        files: parsed.data.files,
        monorepoNodeModules: options.monorepoNodeModules,
      });
      return reply.status(res.ok ? 200 : 400).send(res);
    } catch (err) {
      return reply.status(400).send({
        ok: false,
        logs: [],
        error: err instanceof Error ? err.message : 'Invalid build request.',
      });
    }
  });

  app.post('/api/build/web/zip', async (request, reply) => {
    const parsed = WebBuildSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') });
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      const res = await runWebBuild({
        workspaceDir,
        files: parsed.data.files,
        monorepoNodeModules: options.monorepoNodeModules,
      });
      if (!res.ok || !res.distDir) {
        return reply.status(400).send(res);
      }
      const zipBytes = await zipDirectory(res.distDir);
      return reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="${parsed.data.projectId}-dist.zip"`)
        .send(Buffer.from(zipBytes));
    } catch (err) {
      return reply.status(400).send({
        ok: false,
        error: err instanceof Error ? err.message : 'ZIP build failed.',
      });
    }
  });

  app.post('/api/build/android', async (request, reply) => {
    const parsed = AndroidBuildSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ ok: false, error: parsed.error.issues.map((i) => i.message).join('; ') });
    }
    try {
      const workspaceDir = resolveSandboxedWorkspace(options.workspacesDir, parsed.data.projectId);
      const res = await runAndroidBuild({
        workspaceDir,
        files: parsed.data.files,
        target: parsed.data.target,
        signing: parsed.data.signing,
      });
      return reply.status(res.ok ? 200 : 422).send(res);
    } catch (err) {
      return reply.status(400).send({
        ok: false,
        logs: [],
        error: err instanceof Error ? err.message : 'Android build rejected.',
      });
    }
  });

  app.get('/api/host/status', async () => ({
    sites: hosting.list(),
  }));

  app.post('/api/host/start', async (request, reply) => {
    const parsed = HostStartSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues.map((i) => i.message).join('; ') });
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
      return reply.status(400).send({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to start local hosting server.',
      });
    }
  });

  app.post('/api/host/stop', async (request, reply) => {
    const parsed = HostStopSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid projectId.' });
    }
    const stopped = await hosting.stop(parsed.data.projectId);
    return { ok: true, stopped };
  });

  return { app, pairingToken: pairing.token, hosting };
}
