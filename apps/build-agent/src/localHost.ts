import fs from 'node:fs';
import http from 'node:http';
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

function resolveAsset(root: string, requested: string): string | undefined {
  const target = path.resolve(root, '.' + requested);
  if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile()) return undefined;
  const canonical = fs.realpathSync(target);
  const relative = path.relative(root, canonical);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Forbidden');
  }
  return canonical;
}

interface StartHostingOptions {
  projectId: string;
  distDir: string;
  port: number;
  allowLan?: boolean;
}

export class LocalHostingManager {
  private servers = new Map<string, { server: http.Server; info: HostedSiteInfo }>();

  private operations: Promise<void> = Promise.resolve();

  private schedule<T>(work: () => Promise<T>): Promise<T> {
    const operation = this.operations.then(work);
    this.operations = operation.then(() => undefined, () => undefined);
    return operation;
  }

  start(options: StartHostingOptions): Promise<HostedSiteInfo> {
    return this.schedule(() => this.startSite(options));
  }

  private async startSite(options: StartHostingOptions): Promise<HostedSiteInfo> {
    if (!fs.existsSync(options.distDir)) {
      throw new Error('Build output dist/ not found. Build the web app first.');
    }

    if (options.allowLan) throw new Error('Local hosting is available on loopback only.');
    if (fs.lstatSync(options.distDir).isSymbolicLink()) throw new Error('Path traversal through a symlink blocked.');
    await this.stopSite(options.projectId);

    const bindHost = '127.0.0.1';
    const rootDir = fs.realpathSync(options.distDir);
    const server = http.createServer((req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      let requested: string;
      try {
        requested = decodeURIComponent((req.url ?? '/').split('?')[0]);
      } catch {
        res.writeHead(400).end('Invalid request path');
        return;
      }
      if (!requested.startsWith('/') || requested.includes('\\') || requested.includes('\0') ||
          requested.split('/').includes('..')) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      try {
        const target = resolveAsset(rootDir, requested)
          ?? (path.extname(requested) ? undefined : resolveAsset(rootDir, '/index.html'));
        if (!target) {
          res.writeHead(404).end('Not found');
          return;
        }
        const ext = path.extname(target).toLowerCase();
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(target);
        stream.once('error', () => {
          if (res.headersSent) res.destroy();
          else res.writeHead(500).end('Could not read file');
        });
        res.once('close', () => stream.destroy());
        stream.pipe(res);
      } catch (error) {
        if (error instanceof Error && error.message === 'Forbidden') res.writeHead(403).end('Forbidden');
        else res.writeHead(500).end('Internal Error');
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
    const info: HostedSiteInfo = {
      projectId: options.projectId,
      port: actualPort,
      host: bindHost,
      allowLan: false,
      urls,
      distDir: rootDir,
      startedAt: new Date().toISOString(),
    };
    this.servers.set(options.projectId, { server, info });
    return info;
  }

  stop(projectId: string): Promise<boolean> {
    return this.schedule(() => this.stopSite(projectId));
  }

  private async stopSite(projectId: string): Promise<boolean> {
    const entry = this.servers.get(projectId);
    if (!entry) return false;
    await new Promise<void>((resolve) => {
      entry.server.close(() => resolve());
      entry.server.closeAllConnections();
    });
    this.servers.delete(projectId);
    return true;
  }

  stopAll(): Promise<void> {
    return this.schedule(async () => {
      for (const id of this.servers.keys()) {
        await this.stopSite(id);
      }
    });
  }

  list(): HostedSiteInfo[] {
    return Array.from(this.servers.values()).map((e) => e.info);
  }
}
