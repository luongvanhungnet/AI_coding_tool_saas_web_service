import fs from 'node:fs';
import path from 'node:path';
import { AUTH_COMPANION_FILE, CINEMATIC_FONT_FILES, CINEMATIC_IMAGE_VIEWS, DemoPackIdSchema, isSafeIdentifier, isSafeRelativePath } from '@templateforge/core';

export function resolveSandboxedWorkspace(workspacesRoot: string, projectId: string): string {
  if (!isSafeIdentifier(projectId)) {
    throw new Error(`Unsafe projectId "${projectId}"`);
  }
  const rootResolved = path.resolve(workspacesRoot);
  fs.mkdirSync(rootResolved, { recursive: true });
  const target = path.resolve(rootResolved, projectId);
  const rel = path.relative(rootResolved, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Workspace path traversal blocked.');
  }
  return target;
}

export function writeSandboxedFiles(
  workspaceDir: string,
  files: Record<string, string>,
): string[] {
  const rootResolved = path.resolve(workspaceDir);
  fs.mkdirSync(rootResolved, { recursive: true });
  const written: string[] = [];

  for (const [relPath, content] of Object.entries(files)) {
    if (!isSafeRelativePath(relPath)) {
      throw new Error(`Unsafe relative file path rejected: "${relPath}"`);
    }
    const dest = path.resolve(rootResolved, relPath);
    const rel = path.relative(rootResolved, dest);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Path traversal attempt blocked for "${relPath}"`);
    }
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
