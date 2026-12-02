import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  applyCommands, createEmptyProject, lintCommandScript, parseCommandScript,
} from '@templateforge/core';
import { defaultRegistry } from '@templateforge/templates';
import { generateFullStackBundle } from '../src/index.js';

const directory = new URL('../../../examples/', import.meta.url);
const examples = readdirSync(directory).filter(file => file.endsWith('.dsl.md')).sort();

it('discovers DSL examples', () => {
  expect(examples.length).toBeGreaterThan(0);
});

it.each(examples)('lints, compiles, and exports %s', (file) => {
  const source = readFileSync(new URL(file, directory), 'utf8');
  const lint = lintCommandScript(source, defaultRegistry);
  expect(lint.errors).toEqual([]);
  expect(lint.valid).toBe(true);
  const parsed = parseCommandScript(source);
  expect(parsed.errors).toEqual([]);
  const applied = applyCommands(createEmptyProject(), parsed.commands, defaultRegistry);
  expect(applied.errors).toEqual([]);

  const secret = 'example-export-secret-fixture';
  const files = generateFullStackBundle({ ...applied.project, ...{ apiKey: secret } });
  const openapi = JSON.parse(files['backend/openapi.json']);
  expect(openapi).toMatchObject({
    openapi: '3.1.0',
    info: { title: expect.any(String), version: expect.any(String) },
    paths: {
      '/api/health': { get: { responses: { '200': expect.any(Object) } } },
      '/api/health/ready': { get: { responses: { '200': expect.any(Object) } } },
    },
  });
  for (const endpoint of Object.keys(openapi.paths)) expect(endpoint).toMatch(/^\//);
  const lock = JSON.parse(files['template-lock.json']);
  expect(lock).toMatchObject({
    lockfileVersion: 1,
    projectId: applied.project.id,
    generatedAt: expect.any(String),
    templates: expect.any(Object),
  });
  expect(Number.isNaN(Date.parse(lock.generatedAt))).toBe(false);
  const expectedIds = new Set(applied.project.pages.flatMap(page =>
    Object.values(page.components).map(component => component.templateId),
  ));
  expect(Object.keys(lock.templates).sort()).toEqual([...expectedIds].sort());
  for (const [id, entry] of Object.entries(lock.templates)) {
    expect(defaultRegistry.get(id), id).toBeDefined();
    expect(entry).toEqual({
      version: applied.project.templateVersions[id] ?? defaultRegistry.get(id)?.manifest.version,
    });
  }
  for (const [filename, content] of Object.entries(files)) {
    expect(content, filename).not.toContain(secret);
  }
});
