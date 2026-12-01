import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export interface HostedSiteInfo {
  projectId: string;
  port: number;
  host: string;
  allowLan: boolean;
  urls: string[];
  distDir: string;
  startedAt: string;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.ttf': 'font/ttf',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function getLanIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const out: string[] = [];
  for (const entries of Object.values(nets)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) {
        out.push(info.address);
      }
    }
  }
  return out;
}

export class LocalHostingManager {
  private servers = new Map<string, { server: http.Server; info: HostedSiteInfo }>();

  async start(options: {
    projectId: string;
    distDir: string;
    port: number;
    allowLan?: boolean;
  }): Promise<HostedSiteInfo> {
    if (!fs.existsSync(options.distDir)) {
      throw new Error('Build output dist/ not found. Build the web app first.');
    }

    await this.stop(options.projectId);

    const allowLan = Boolean(options.allowLan);
    const bindHost = allowLan ? '0.0.0.0' : '127.0.0.1';
    const rootDir = path.resolve(options.distDir);

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${options.port}`);
        let reqPath = decodeURIComponent(reqUrl.pathname);
        if (reqPath === '/') reqPath = '/index.html';
        const safeRel = reqPath.replace(/^\/+/, '');
        let targetFile = path.resolve(rootDir, safeRel);
        const rel = path.relative(rootDir, targetFile);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
          targetFile = path.join(rootDir, 'index.html');
        }
        const ext = path.extname(targetFile).toLowerCase();
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        fs.createReadStream(targetFile).pipe(res);
      } catch {
        res.statusCode = 500;
        res.end('Internal Error');
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port, bindHost, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : options.port;
    const urls = [`http://127.0.0.1:${actualPort}`];
    if (allowLan) {
      for (const ip of getLanIpv4Addresses()) {
        urls.push(`http://${ip}:${actualPort}`);
      }
    }

    const info: HostedSiteInfo = {
      projectId: options.projectId,
      port: actualPort,
      host: bindHost,
      allowLan,
      urls,
      distDir: rootDir,
      startedAt: new Date().toISOString(),
    };
    this.servers.set(options.projectId, { server, info });
    return info;
  }

  async stop(projectId: string): Promise<boolean> {
    const entry = this.servers.get(projectId);
    if (!entry) return false;
    await new Promise<void>((resolve) => {
      entry.server.close(() => resolve());
    });
    this.servers.delete(projectId);
    return true;
  }

  async stopAll(): Promise<void> {
    for (const id of Array.from(this.servers.keys())) {
      await this.stop(id);
    }
  }

  list(): HostedSiteInfo[] {
    return Array.from(this.servers.values()).map((e) => e.info);
  }
}
