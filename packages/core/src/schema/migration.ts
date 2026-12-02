import { CURRENT_SCHEMA_VERSION, Project, ProjectSchema } from './project.js';
import { assertSafeObject, stripSecrets } from '../security/validators.js';

export interface MigrationResult {
  project: Project;
  migratedFrom: string;
  migratedTo: string;
  warnings: string[];
}

export class UnsupportedSchemaVersionError extends Error {
  readonly version: string;
  constructor(version: string, reason = 'unsupported schema version') {
    super(`Unsupported project schema version "${version}": ${reason}. Current is ${CURRENT_SCHEMA_VERSION}.`);
    this.name = 'UnsupportedSchemaVersionError';
    this.version = version;
  }
}

type Raw = Record<string, unknown>;

export interface MigrationStep {
  from: string;
  to: string;
  transform: (raw: Raw, warnings: string[]) => Raw;
}

function migrate090To100(raw: Raw): Raw {
  if (!Array.isArray(raw.pages) || raw.pages.length === 0) {
    throw new Error('Project must contain at least one page.');
  }
  if (typeof raw.theme === 'string') {
    raw.theme = { mode: raw.theme === 'dark' ? 'dark' : 'light' };
  }
  raw.pages = (raw.pages as Array<Raw>).map((page, index) => {
    const components = (page.components && typeof page.components === 'object'
      ? page.components
      : {}) as Record<string, Raw>;
    for (const [compId, comp] of Object.entries(components)) {
      if (!comp.id) comp.id = compId;
      if (!comp.templateVersion) comp.templateVersion = '1.0.0';
      if (comp.parentId === undefined) comp.parentId = null;
      if (!Array.isArray(comp.childIds)) comp.childIds = [];
      if (!comp.props || typeof comp.props !== 'object') comp.props = {};
      if (!comp.style || typeof comp.style !== 'object') comp.style = {};
      if (!Array.isArray(comp.events)) comp.events = [];
    }
    return {
      ...page,
      id: typeof page.id === 'string' && page.id ? page.id : `page_${index + 1}`,
      name: typeof page.name === 'string' && page.name ? page.name : `Page ${index + 1}`,
      slug: typeof page.slug === 'string' && page.slug ? page.slug : `page-${index + 1}`,
      rootComponentIds: Array.isArray(page.rootComponentIds) ? page.rootComponentIds : [],
      components,
    };
  });
  return raw;
}

export const MIGRATION_STEPS: readonly MigrationStep[] = [
  { from: '0.9.0', to: '1.0.0', transform: (raw) => migrate090To100(raw) },
  { from: '1.0.0', to: '1.1.0', transform: (raw) => raw },
];

function parseVersion(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v);
  if (!m) throw new UnsupportedSchemaVersionError(v, 'malformed version');
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function migrateProject(rawInput: unknown): MigrationResult {
  assertSafeObject(rawInput, 'project');
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('Invalid project payload: expected a JSON object.');
  }

  // stripSecrets + structuredClone guarantee the caller's object is never mutated.
  let working = structuredClone(stripSecrets(rawInput)) as Raw;
  const warnings: string[] = [];
  const originalVersion = typeof working.schemaVersion === 'string' ? working.schemaVersion : '0.9.0';

  const [maj, min] = parseVersion(originalVersion);
  const [curMaj, curMin] = parseVersion(CURRENT_SCHEMA_VERSION);
  if (maj > curMaj) throw new UnsupportedSchemaVersionError(originalVersion, 'newer major version');
  if (maj === curMaj && min > curMin) {
    warnings.push(`Project schema ${originalVersion} is newer than supported ${CURRENT_SCHEMA_VERSION}; unknown fields may be dropped.`);
  } else if (originalVersion !== CURRENT_SCHEMA_VERSION) {
    warnings.push(`Migrated project schema from ${originalVersion} to ${CURRENT_SCHEMA_VERSION}.`);
  }

  // Steps are idempotent normalizers, so the full ordered chain is always applied;
  // this keeps legacy-shaped payloads stamped with newer versions parsing as before.
  for (const step of MIGRATION_STEPS) {
    working = step.transform(working, warnings);
  }

  const parsed = ProjectSchema.parse({ ...working, schemaVersion: CURRENT_SCHEMA_VERSION });
  return {
    project: parsed,
    migratedFrom: originalVersion,
    migratedTo: CURRENT_SCHEMA_VERSION,
    warnings,
  };
}
