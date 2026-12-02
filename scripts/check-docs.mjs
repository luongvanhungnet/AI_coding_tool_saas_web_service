#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(path.join(root, file), 'utf8');
const { scripts } = JSON.parse(read('package.json'));
const documents = ['README.md', 'COMMAND_REFERENCE.md'];
const errors = [];
const sources = documents.flatMap(file => {
  if (existsSync(path.join(root, file))) return [{ file, text: read(file) }];
  errors.push(`Missing documentation file: ${file}`);
  return [];
});

const args = process.argv.slice(2);
const json = args.includes('--json');
for (const arg of args) {
  if (arg !== '--json') errors.push(`Unknown flag: ${arg}`);
}

const documentedScripts = new Set(sources.flatMap(({ text }) => [
  ...Array.from(text.matchAll(/\bnpm\s+run\s+(?:--silent\s+|-s\s+)?([\w:-]+)\b/g), match => match[1]),
  ...Array.from(text.matchAll(/\bnpm\s+(test|start|stop|restart)\b/g), match => match[1]),
]));
for (const [name, command] of Object.entries(scripts)) {
  if (!documentedScripts.has(name)) errors.push(`Undocumented npm script: ${name}`);
  const entrypoints = /(?:^|&&\s*|;\s*)(?:node|bash)\s+(?:--[^\s]+\s+)*([\w./-]+\.(?:mjs|cjs|js|sh))\b/g;
  for (const [, scriptPath] of command.matchAll(entrypoints)) {
    if (!existsSync(path.join(root, scriptPath))) errors.push(`Missing script target for ${name}: ${scriptPath}`);
  }
}

let linksChecked = 0;
for (const { file, text } of sources) {
  const prose = text.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, '');
  const inline = /\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g;
  const references = /^\s{0,3}\[[^\]]+\]:\s*(?:<([^>]+)>|([^\s]+))/gm;
  for (const [, angle, plain] of [...prose.matchAll(inline), ...prose.matchAll(references)]) {
    const target = angle ?? plain;
    if (/^(?:[\w+.-]+:|\/\/|#)/.test(target)) continue;
    linksChecked += 1;
    try {
      const relative = decodeURIComponent(target.split(/[?#]/, 1)[0]).replace(/^\/+/, '');
      const destination = path.resolve(root, path.dirname(file), relative);
      const fromRoot = path.relative(root, destination);
      if (fromRoot === '..' || fromRoot.startsWith('..' + path.sep) || !existsSync(destination)) {
        errors.push(`${file}: missing relative link target ${target}`);
      }
    } catch {
      errors.push(`${file}: invalid relative link target ${target}`);
    }
  }
}

const report = { ok: errors.length === 0, scriptsChecked: Object.keys(scripts).length, linksChecked, errors };
if (json) console.log(JSON.stringify(report, null, 2));
else if (report.ok) console.log(`Checked ${report.scriptsChecked} scripts and ${linksChecked} relative links.`);
else for (const error of errors) console.error(error);
process.exitCode = report.ok ? 0 : 1;
