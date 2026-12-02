import { assertSafeObject, isSafeColor, isSafeUrl, validateDependencies } from '../security/validators.js';
import type { Project } from '../schema/project.js';
import type {
  PropertySchema,
  TemplateCategory,
  TemplateDefinition,
  TemplateLockEntry,
  TemplateLockFile,
  TemplateLockVerificationResult,
  TemplateLockVersionMismatch,
  TemplateManifest,
} from './types.js';

export type {
  TemplateLockEntry,
  TemplateLockFile,
  TemplateLockVerificationResult,
  TemplateLockVersionMismatch,
};

export class TemplateRegistry<TRendered = unknown> {
  private templates = new Map<string, TemplateDefinition<TRendered>>();
  private aliases = new Map<string, string>();

  register(definition: TemplateDefinition<TRendered>): void {
    const { manifest } = definition;
    if (!manifest.id || !/^[a-z0-9_.-]+$/.test(manifest.id)) {
      throw new Error(`Invalid template id "${manifest.id}"`);
    }
    if (this.templates.has(manifest.id)) {
      throw new Error(`Duplicate template registration: "${manifest.id}"`);
    }
    const depCheck = validateDependencies(manifest.dependencies);
    if (!depCheck.valid) {
      throw new Error(
        `Template "${manifest.id}" declares unapproved dependencies: ${depCheck.disallowed.join(', ')}`,
      );
    }

    this.templates.set(manifest.id, definition);
    if (manifest.aliases) {
      for (const alias of manifest.aliases) {
        this.aliases.set(alias, manifest.id);
      }
    }
  }

  registerMany(definitions: Array<TemplateDefinition<TRendered>>): void {
    for (const def of definitions) {
      this.register(def);
    }
  }

  resolveId(idOrAlias: string): string | null {
    const clean = idOrAlias.includes('@') ? idOrAlias.split('@')[0] : idOrAlias;
    if (this.templates.has(clean)) return clean;
    const target = this.aliases.get(clean);
    return target && this.templates.has(target) ? target : null;
  }

  has(idOrAlias: string): boolean {
    return this.resolveId(idOrAlias) !== null;
  }

  get(idOrAlias: string): TemplateDefinition<TRendered> | undefined {
    const canonical = this.resolveId(idOrAlias);
    return canonical ? this.templates.get(canonical) : undefined;
  }

  getManifest(idOrAlias: string): TemplateManifest | undefined {
    return this.get(idOrAlias)?.manifest;
  }

  listAll(): TemplateDefinition<TRendered>[] {
    return Array.from(this.templates.values());
  }

  listManifests(): TemplateManifest[] {
    return this.listAll().map((t) => t.manifest);
  }

  listByCategory(category: TemplateCategory): TemplateDefinition<TRendered>[] {
    return this.listAll().filter((t) => t.manifest.category === category);
  }

  getDefaultProps(idOrAlias: string): Record<string, unknown> {
    const def = this.get(idOrAlias);
    if (!def) return {};
    const out: Record<string, unknown> = {};
    for (const [key, schema] of Object.entries(def.manifest.properties)) {
      out[key] = schema.default;
    }
    return out;
  }

  validateProperty(
    idOrAlias: string,
    property: string,
    value: unknown,
  ): { valid: boolean; error?: string; coerced?: unknown } {
    const def = this.get(idOrAlias);
    if (!def) {
      return { valid: false, error: `Unknown template "${idOrAlias}"` };
    }
    const propSchema: PropertySchema | undefined = def.manifest.properties[property];
    if (!propSchema) {
      return {
        valid: false,
        error: `Unsupported property "${property}" for template "${def.manifest.id}"`,
      };
    }
    return validatePropValue(property, propSchema, value);
  }

  validateProps(
    idOrAlias: string,
    props: Record<string, unknown>,
  ): { valid: boolean; errors: string[] } {
    const def = this.get(idOrAlias);
    if (!def) {
      return { valid: false, errors: [`Unknown template "${idOrAlias}"`] };
    }
    const errors: string[] = [];
    for (const [key, val] of Object.entries(props)) {
      const check = this.validateProperty(def.manifest.id, key, val);
      if (!check.valid && check.error) {
        errors.push(check.error);
      }
    }
    if (def.validateProps) {
      const custom = def.validateProps(props);
      if (!custom.valid) errors.push(...custom.errors);
    }
    return { valid: errors.length === 0, errors };
  }

  collectDependencies(templateIds: string[]): string[] {
    const deps = new Set<string>();
    for (const id of templateIds) {
      const def = this.get(id);
      if (def) {
        for (const dep of def.manifest.dependencies) deps.add(dep);
      }
    }
    return Array.from(deps).sort();
  }

  resolveTemplateRequires(idOrAlias: string): string[] {
    const visited = new Set<string>();
    const ordered: string[] = [];
    const visit = (target: string) => {
      const canonical = this.resolveId(target);
      if (!canonical || visited.has(canonical)) return;
      visited.add(canonical);
      const def = this.templates.get(canonical);
      if (def?.manifest.requires) {
        for (const req of def.manifest.requires) {
          visit(req);
        }
      }
      ordered.push(canonical);
    };
    visit(idOrAlias);
    return ordered;
  }

  checkCompatibility(
    existingTemplateIds: string[],
    candidateIdOrAlias: string,
  ): { compatible: boolean; conflicts: string[]; missingRequires: string[] } {
    const canonical = this.resolveId(candidateIdOrAlias);
    if (!canonical) {
      return { compatible: false, conflicts: [`Unknown template "${candidateIdOrAlias}"`], missingRequires: [] };
    }
    const candidateDef = this.templates.get(canonical)!;
    const existingCanonical = new Set(
      existingTemplateIds.map((id) => this.resolveId(id) || id),
    );
    const conflicts: string[] = [];
    for (const inc of candidateDef.manifest.incompatibleWith || []) {
      const incCanonical = this.resolveId(inc) || inc;
      if (existingCanonical.has(incCanonical)) {
        conflicts.push(
          `Template "${canonical}" is incompatible with active template "${incCanonical}"`,
        );
      }
    }
    for (const existingId of existingCanonical) {
      const exDef = this.templates.get(existingId);
      if (!exDef?.manifest.incompatibleWith) continue;
      for (const inc of exDef.manifest.incompatibleWith) {
        const incCanonical = this.resolveId(inc) || inc;
        if (incCanonical === canonical) {
          conflicts.push(
            `Active template "${existingId}" is incompatible with "${canonical}"`,
          );
        }
      }
    }
    const missingRequires: string[] = [];
    for (const req of candidateDef.manifest.requires || []) {
      const reqCanonical = this.resolveId(req) || req;
      if (!existingCanonical.has(reqCanonical) && !this.templates.has(reqCanonical)) {
        missingRequires.push(reqCanonical);
      }
    }
    return {
      compatible: conflicts.length === 0 && missingRequires.length === 0,
      conflicts,
      missingRequires,
    };
  }

  generateTemplateLock(project: Project): TemplateLockFile {
    const usedIds = new Set<string>();
    for (const page of project.pages) {
      for (const comp of Object.values(page.components)) {
        const canonical = this.resolveId(comp.templateId) || comp.templateId;
        usedIds.add(canonical);
      }
    }
    const templates: TemplateLockFile['templates'] = {};
    for (const id of Array.from(usedIds).sort()) {
      const def = this.templates.get(id);
      templates[id] = {
        version: def?.manifest.version || project.templateVersions[id] || '1.0.0',
        category: def?.manifest.category || 'UI',
        requires: (def?.manifest.requires || []).map((r) => this.resolveId(r) || r),
        dependencies: def?.manifest.dependencies || [],
      };
    }
    return {
      lockfileVersion: 1,
      projectId: project.id,
      generatedAt: project.updatedAt,
      templates,
    };
  }

  verifyTemplateLock(project: Project, lockfile: TemplateLockFile): TemplateLockVerificationResult {
    return verifyTemplateLock(project, lockfile, this);
  }
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

function parseSemver(version: string): ParsedSemver | null {
  if (typeof version !== 'string') return null;
  const trimmed = version.trim();
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(trimmed);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function sameStringSet(a: string[], b: string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

/**
 * Verifies template lockfile integrity against a project and active template registry.
 *
 * Detects missing templates (unpinned or unregistered), major-version drift,
 * malformed semantic versions, alias resolution, and tampered lockfile metadata.
 * Compatible minor/patch updates within the same major version are allowed with warnings.
 */
export function verifyTemplateLock<TRendered = unknown>(
  project: Project,
  lockfile: TemplateLockFile,
  registry: TemplateRegistry<TRendered>,
): TemplateLockVerificationResult {
  assertSafeObject(lockfile, 'template-lock');

  const missingSet = new Set<string>();
  const versionMismatches: TemplateLockVersionMismatch[] = [];
  const warnings: string[] = [];
  let tampered = false;

  const usedCanonicalIds = new Set<string>();
  const unknownProjectIds = new Set<string>();

  for (const page of project.pages || []) {
    for (const comp of Object.values(page.components || {})) {
      const canonical = registry.resolveId(comp.templateId);
      if (canonical) {
        usedCanonicalIds.add(canonical);
      } else {
        const rawId = comp.templateId.includes('@') ? comp.templateId.split('@')[0] : comp.templateId;
        unknownProjectIds.add(rawId);
        missingSet.add(rawId);
      }
    }
  }

  for (const unknownId of Array.from(unknownProjectIds).sort()) {
    warnings.push(`Project references unknown template "${unknownId}" which is not registered in the registry.`);
  }

  if (!lockfile || typeof lockfile !== 'object' || Array.isArray(lockfile)) {
    warnings.push('Invalid template lockfile: expected a JSON object.');
    for (const id of usedCanonicalIds) missingSet.add(id);
    return {
      valid: false,
      missing: Array.from(missingSet).sort(),
      versionMismatches,
      warnings,
    };
  }

  if (lockfile.lockfileVersion !== 1) {
    tampered = true;
    warnings.push(
      `Unsupported lockfileVersion: expected 1, got "${String((lockfile as unknown as Record<string, unknown>).lockfileVersion)}".`,
    );
  }

  if (typeof lockfile.projectId !== 'string' || lockfile.projectId !== project.id) {
    tampered = true;
    warnings.push(
      `Lockfile projectId "${String((lockfile as unknown as Record<string, unknown>).projectId ?? '')}" does not match project id "${project.id}".`,
    );
  }

  if (!lockfile.templates || typeof lockfile.templates !== 'object' || Array.isArray(lockfile.templates)) {
    warnings.push('Invalid template lockfile: "templates" must be a record object.');
    for (const id of usedCanonicalIds) missingSet.add(id);
    return {
      valid: false,
      missing: Array.from(missingSet).sort(),
      versionMismatches,
      warnings,
    };
  }

  const resolvedLockEntries = new Map<string, { rawKey: string; entry: TemplateLockEntry }>();
  for (const rawKey of Object.keys(lockfile.templates).sort()) {
    const entry = lockfile.templates[rawKey];
    const canonical = registry.resolveId(rawKey);
    if (!canonical) {
      const cleanId = rawKey.includes('@') ? rawKey.split('@')[0] : rawKey;
      missingSet.add(cleanId);
      if (!unknownProjectIds.has(cleanId)) {
        warnings.push(`Lockfile references unknown template "${rawKey}" which is not registered in the registry.`);
      }
      continue;
    }

    if (rawKey !== canonical) {
      warnings.push(`Lockfile entry "${rawKey}" uses an alias for canonical template "${canonical}".`);
    }

    const existing = resolvedLockEntries.get(canonical);
    if (existing) {
      warnings.push(
        `Duplicate lockfile entries for canonical template "${canonical}" ("${existing.rawKey}" and "${rawKey}").`,
      );
      if (existing.entry?.version !== entry?.version) {
        tampered = true;
        warnings.push(
          `Conflicting locked versions for "${canonical}": "${String(existing.entry?.version)}" vs "${String(entry?.version)}".`,
        );
      }
      if (rawKey === canonical) {
        resolvedLockEntries.set(canonical, { rawKey, entry });
      }
      continue;
    }

    resolvedLockEntries.set(canonical, { rawKey, entry });
  }

  for (const id of Array.from(usedCanonicalIds).sort()) {
    if (!resolvedLockEntries.has(id)) {
      missingSet.add(id);
    }
  }

  for (const id of Array.from(resolvedLockEntries.keys()).sort()) {
    const { entry } = resolvedLockEntries.get(id)!;
    const def = registry.get(id);
    if (!def) {
      missingSet.add(id);
      continue;
    }

    if (!usedCanonicalIds.has(id)) {
      warnings.push(`Lockfile contains unused template "${id}" not referenced by project "${project.id}".`);
    }

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      tampered = true;
      warnings.push(`Tampered lockfile entry for "${id}": expected an object.`);
      continue;
    }

    const actualVersion = def.manifest.version;
    const expectedVersion = typeof entry.version === 'string' ? entry.version : '';
    const parsedExpected = parseSemver(expectedVersion);
    const parsedActual = parseSemver(actualVersion);

    let exactVersionMatch = false;
    if (!parsedExpected || !parsedActual) {
      versionMismatches.push({ id, expected: expectedVersion, actual: actualVersion });
      warnings.push(
        `Template "${id}" has invalid semantic version (lockfile: "${expectedVersion}", registry: "${actualVersion}").`,
      );
    } else if (parsedExpected.major !== parsedActual.major) {
      versionMismatches.push({ id, expected: expectedVersion, actual: actualVersion });
    } else if (
      parsedExpected.minor !== parsedActual.minor ||
      parsedExpected.patch !== parsedActual.patch ||
      parsedExpected.prerelease !== parsedActual.prerelease
    ) {
      warnings.push(
        `Template "${id}" has compatible minor/patch version drift within major v${parsedActual.major} (lockfile: ${expectedVersion}, registry: ${actualVersion}).`,
      );
    } else {
      exactVersionMatch = true;
    }

    if (entry.category !== def.manifest.category) {
      tampered = true;
      warnings.push(
        `Tampered lockfile entry for "${id}": category "${String(entry.category)}" does not match registry category "${def.manifest.category}".`,
      );
    }

    if (!Array.isArray(entry.dependencies) || entry.dependencies.some((d) => typeof d !== 'string')) {
      tampered = true;
      warnings.push(`Tampered lockfile entry for "${id}": dependencies must be an array of strings.`);
    } else {
      const depCheck = validateDependencies(entry.dependencies);
      if (!depCheck.valid) {
        tampered = true;
        warnings.push(
          `Tampered lockfile entry for "${id}": unapproved dependencies detected (${depCheck.disallowed.join(', ')}).`,
        );
      } else if (!sameStringSet(entry.dependencies, def.manifest.dependencies)) {
        if (exactVersionMatch) {
          tampered = true;
          warnings.push(
            `Tampered lockfile entry for "${id}": dependencies do not match registry manifest for version ${actualVersion}.`,
          );
        } else {
          warnings.push(
            `Template "${id}" dependencies changed between locked version ${expectedVersion} and registry version ${actualVersion}.`,
          );
        }
      }
    }

    if (!Array.isArray(entry.requires) || entry.requires.some((r) => typeof r !== 'string')) {
      tampered = true;
      warnings.push(`Tampered lockfile entry for "${id}": requires must be an array of strings.`);
    } else {
      const expectedRequires = entry.requires.map((r) => registry.resolveId(r) || r);
      const actualRequires = (def.manifest.requires || []).map((r) => registry.resolveId(r) || r);
      if (!sameStringSet(expectedRequires, actualRequires)) {
        if (exactVersionMatch) {
          tampered = true;
          warnings.push(
            `Tampered lockfile entry for "${id}": requires do not match registry manifest for version ${actualVersion}.`,
          );
        } else {
          warnings.push(
            `Template "${id}" requires changed between locked version ${expectedVersion} and registry version ${actualVersion}.`,
          );
        }
      }
    }
  }

  const missing = Array.from(missingSet).sort();
  versionMismatches.sort((a, b) => a.id.localeCompare(b.id));
  const valid = !tampered && missing.length === 0 && versionMismatches.length === 0;

  return {
    valid,
    missing,
    versionMismatches,
    warnings,
  };
}

function validatePropValue(
  property: string,
  schema: PropertySchema,
  value: unknown,
): { valid: boolean; error?: string; coerced?: unknown } {
  if (value === undefined) return { valid: true, coerced: schema.default };
  if (value === null) {
    if (schema.required) {
      return { valid: false, error: `Property "${property}" is required.` };
    }
    return { valid: true, coerced: null };
  }

  switch (schema.type) {
    case 'string':
    case 'textarea':
    case 'icon':
    case 'collection':
    case 'field':
    case 'page': {
      if (typeof value !== 'string') {
        return { valid: false, error: `Property "${property}" must be a string.` };
      }
      if ((property === 'src' || property === 'url' || property === 'href') && !isSafeUrl(value)) {
        return { valid: false, error: `Property "${property}" contains an unsafe URL.` };
      }
      return { valid: true, coerced: value };
    }
    case 'color': {
      if (typeof value !== 'string' || !isSafeColor(value)) {
        return { valid: false, error: `Property "${property}" must be a valid safe color.` };
      }
      return { valid: true, coerced: value };
    }
    case 'number': {
      const num = typeof value === 'number' ? value : Number(value);
      if (Number.isNaN(num) || !Number.isFinite(num)) {
        return { valid: false, error: `Property "${property}" must be a valid number.` };
      }
      if (schema.min !== undefined && num < schema.min) {
        return { valid: false, error: `Property "${property}" must be >= ${schema.min}.` };
      }
      if (schema.max !== undefined && num > schema.max) {
        return { valid: false, error: `Property "${property}" must be <= ${schema.max}.` };
      }
      return { valid: true, coerced: num };
    }
    case 'boolean': {
      if (typeof value === 'boolean') return { valid: true, coerced: value };
      if (value === 'true' || value === 'false') {
        return { valid: true, coerced: value === 'true' };
      }
      return { valid: false, error: `Property "${property}" must be a boolean.` };
    }
    case 'select': {
      if (typeof value !== 'string') {
        return { valid: false, error: `Property "${property}" must be a string option.` };
      }
      if (schema.options && schema.options.length > 0 && !schema.options.includes(value)) {
        return {
          valid: false,
          error: `Property "${property}" must be one of: ${schema.options.join(', ')}`,
        };
      }
      return { valid: true, coerced: value };
    }
    case 'action':
    case 'json': {
      return { valid: true, coerced: value };
    }
    default:
      return { valid: true, coerced: value };
  }
}
