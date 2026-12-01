import { isSafeColor, isSafeUrl, validateDependencies } from '../security/validators.js';
import type { Project } from '../schema/project.js';
import type {
  PropertySchema,
  TemplateCategory,
  TemplateDefinition,
  TemplateManifest,
} from './types.js';

export interface TemplateLockFile {
  lockfileVersion: 1;
  projectId: string;
  generatedAt: string;
  templates: Record<
    string,
    {
      version: string;
      category: TemplateCategory;
      requires: string[];
      dependencies: string[];
    }
  >;
}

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
