import { CURRENT_SCHEMA_VERSION, Project, ProjectSchema } from './project.js';
import { assertSafeObject, stripSecrets } from '../security/validators.js';

export interface MigrationResult {
  project: Project;
  migratedFrom: string;
  migratedTo: string;
  warnings: string[];
}

export function migrateProject(rawInput: unknown): MigrationResult {
  assertSafeObject(rawInput, 'project');
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new Error('Invalid project payload: expected a JSON object.');
  }

  const sanitized = stripSecrets(rawInput) as Record<string, unknown>;
  const warnings: string[] = [];
  const originalVersion = typeof sanitized.schemaVersion === 'string'
    ? sanitized.schemaVersion
    : '0.9.0';

  if (originalVersion !== CURRENT_SCHEMA_VERSION) {
    warnings.push(`Migrated project schema from ${originalVersion} to ${CURRENT_SCHEMA_VERSION}.`);
  }

  // Upgrade legacy v0.9 fields if present
  if (!Array.isArray(sanitized.pages) || sanitized.pages.length === 0) {
    throw new Error('Project must contain at least one page.');
  }

  if (typeof sanitized.theme === 'string') {
    sanitized.theme = { mode: sanitized.theme === 'dark' ? 'dark' : 'light' };
  }

  const normalizedPages = (sanitized.pages as Array<Record<string, unknown>>).map((page, index) => {
    const components = (page.components && typeof page.components === 'object'
      ? page.components
      : {}) as Record<string, Record<string, unknown>>;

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

  const candidate = {
    ...sanitized,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    pages: normalizedPages,
  };

  const parsed = ProjectSchema.parse(candidate);
  return {
    project: parsed,
    migratedFrom: originalVersion,
    migratedTo: CURRENT_SCHEMA_VERSION,
    warnings,
  };
}
