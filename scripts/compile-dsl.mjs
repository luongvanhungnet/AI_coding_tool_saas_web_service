import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { demoMediaFiles, applyCommands, createEmptyProject, parseCommandScript } from '@templateforge/core';
import { generateAppFiles, generateFullStackBundle } from '@templateforge/generator';
import { defaultRegistry } from '@templateforge/templates';

async function compile([input, output, target = 'fullstack', ...extra]) {
  if (!input || !output || extra.length || !['web', 'fullstack'].includes(target)) {
    throw new Error('Usage: npm run dsl:compile -- <script.md> <new-output-directory> [web|fullstack]');
  }

  const script = await readFile(input, 'utf8');
  const ast = parseCommandScript(script);
  if (!ast.valid) {
    throw new Error(ast.errors.map(error => 'Line ' + error.line + ': ' + error.message).join('\n'));
  }
  const first = ast.commands[0]?.operation;
  if (first !== 'START_PROJECT' && first !== 'CREATE_APP') {
    throw new Error('A standalone script must start with START or CREATE_APP.');
  }

  const result = applyCommands(createEmptyProject(), ast.commands, defaultRegistry);
  if (!result.ok) {
    throw new Error(result.errors.map(error => error.operation + ': ' + error.message).join('\n'));
  }

  const files = target === 'web'
    ? generateAppFiles(result.project).files
    : generateFullStackBundle(result.project);

  const outputDirectory = resolve(output);
  await mkdir(outputDirectory);
  for (const [relativePath, content] of Object.entries(files)) {
    const file = join(outputDirectory, relativePath);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  for (const media of demoMediaFiles(result.project)) {
    const target = join(outputDirectory, 'public/demo-media', media);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(new URL('../apps/studio/public/demo-media/' + media, import.meta.url), target);
  }
  console.log('Generated ' + Object.keys(files).length + ' files in ' + outputDirectory);
}

try {
  await compile(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
