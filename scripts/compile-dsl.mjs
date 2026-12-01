import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { demoMediaFiles, applyCommands, lintCommandScript, createEmptyProject, parseCommandScript } from '@templateforge/core';
import { generateAppFiles, generateFullStackBundle } from '@templateforge/generator';
import { defaultRegistry } from '@templateforge/templates';

async function check(input, json) {
  const script = await readFile(input, 'utf8');
  const lint = lintCommandScript(script, defaultRegistry);
  let dryRun = [];
  if (lint.valid) {
    const ast = parseCommandScript(script);
    const result = applyCommands(createEmptyProject(), ast.commands, defaultRegistry);
    if (!result.ok) dryRun = result.errors.map(error => ({ code: 'DSL_APPLY_ERROR', line: 0, message: error.operation + ': ' + error.message }));
  }
  const errors = [...lint.errors, ...dryRun];
  const report = { valid: errors.length === 0, errors, warnings: lint.warnings };
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    for (const d of errors) console.error('error ' + d.code + ' line ' + d.line + ': ' + d.message);
    for (const d of lint.warnings) console.error('warning ' + d.code + ' line ' + d.line + ': ' + d.message);
    if (report.valid) console.log('OK: ' + input);
  }
  if (!report.valid) process.exitCode = 1;
}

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
  const argv = process.argv.slice(2);
  if (argv.includes('--check') || argv.includes('--json')) {
    const json = argv.includes('--json');
    const rest = argv.filter(arg => arg !== '--check' && arg !== '--json');
    if (!argv.includes('--check') || rest.length !== 1) throw new Error('Usage: npm run dsl:compile -- --check [--json] <script.md>');
    await check(rest[0], json);
  } else {
    await compile(argv);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
