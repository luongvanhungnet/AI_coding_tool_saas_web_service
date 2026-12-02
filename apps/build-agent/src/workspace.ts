import fs from 'node:fs';
import path from 'node:path';
import { AUTH_COMPANION_FILE, CINEMATIC_FONT_FILES, CINEMATIC_IMAGE_VIEWS, DemoPackIdSchema, isSafeIdentifier, isSafeRelativePath } from '@templateforge/core';

function ensureContained(root: string, target: string): void {
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw new Error('Workspace path traversal blocked.');
  }
}

function assertWorkspacePath(root: string, target: string): void {
  ensureContained(root, target);
  let current = root;
  for (const segment of path.relative(root, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const entry = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!entry) return;
    if (entry.isSymbolicLink()) throw new Error('Workspace path traversal through a symlink blocked.');
    ensureContained(root, fs.realpathSync(current));
  }
}

export function pruneOldWorkspaces(workspacesRoot: string, options: {
  keepLatest?: number;
  maxAgeMs?: number;
  protectedWorkspaces?: ReadonlySet<string>;
} = {}): void {
  const { keepLatest = 10, maxAgeMs = Infinity, protectedWorkspaces = new Set() } = options;
  if (!fs.existsSync(workspacesRoot)) return;
  const root = fs.realpathSync(workspacesRoot);
  const directories = fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && isSafeIdentifier(entry.name))
    .map(entry => {
      const directory = path.join(root, entry.name);
      assertWorkspacePath(root, directory);
      return { directory, modified: fs.statSync(directory).mtimeMs };
    })
    .sort((left, right) => right.modified - left.modified || left.directory.localeCompare(right.directory));

  const cutoff = Date.now() - maxAgeMs;
  directories.forEach(({ directory, modified }, index) => {
    if (protectedWorkspaces.has(directory) || (index < keepLatest && modified >= cutoff)) return;
    assertWorkspacePath(root, directory);
    fs.rmSync(directory, { recursive: true });
  });
}

export function resolveSandboxedWorkspace(workspacesRoot: string, projectId: string): string {
  if (!isSafeIdentifier(projectId)) {
    throw new Error(`Unsafe projectId "${projectId}"`);
  }
  fs.mkdirSync(workspacesRoot, { recursive: true });
  const rootResolved = fs.realpathSync(workspacesRoot);
  const target = path.resolve(rootResolved, projectId);
  assertWorkspacePath(rootResolved, target);
  return target;
}

export function writeSandboxedFiles(
  workspaceDir: string,
  files: Record<string, string>,
): string[] {
  if (fs.lstatSync(workspaceDir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error('Workspace path traversal through a symlink blocked.');
  }
  fs.mkdirSync(workspaceDir, { recursive: true });
  const rootResolved = fs.realpathSync(workspaceDir);
  const written: string[] = [];

  for (const [relPath, content] of Object.entries(files)) {
    if (!isSafeRelativePath(relPath)) {
      throw new Error(`Unsafe relative file path rejected: "${relPath}"`);
    }
    const dest = path.resolve(rootResolved, relPath);
    assertWorkspacePath(rootResolved, dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const media = /^public\/demo-media\/([a-z]+)(?:-([a-z0-9-]+))?\.(jpg|mp4)$/.exec(relPath);
    const allowedMedia = media && DemoPackIdSchema.safeParse(media[1]).success
      && (!media[2] || (media[3] === 'jpg' && CINEMATIC_IMAGE_VIEWS.some(view => view === media[2])));
    const font = CINEMATIC_FONT_FILES.some(file => relPath === 'public/demo-media/' + file);
    if (font || allowedMedia || relPath === 'public/demo-media/' + AUTH_COMPANION_FILE) {
      const bytes = Buffer.from(content, 'base64');
      if (!bytes.length || bytes.toString('base64') !== content) throw new Error('Invalid encoded demo media.');
      fs.writeFileSync(dest, bytes);
    } else {
      fs.writeFileSync(dest, content, 'utf8');
    }
    written.push(relPath);
  }

  return written;
}
