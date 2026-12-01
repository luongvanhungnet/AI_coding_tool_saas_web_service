# Template Development Guide

Every template in TemplateForge Studio is a self-contained module implementing `TemplateDefinition<React.ReactNode>` and registered once in `packages/templates`.

## 1. Template Manifest Contract
```ts
export interface TemplateManifest {
  id: string;                  // Canonical dot-separated ID, e.g. "ecom.product_catalog"
  name: string;                // Display name in Component Library
  category: TemplateCategory;  // Layout | UI | Data | Business | Visualization | Action | Device | Auth | Ecommerce | CompleteProject
  description: string;
  version: string;             // Semver, e.g. "1.0.0"
  platforms: ('web' | 'android')[];
  isContainer?: boolean;       // True if component accepts child components
  aliases?: string[];          // Shorthand aliases (e.g. "product.grid", "product.search")
  requires?: string[];         // Optional required template dependencies
  incompatibleWith?: string[]; // Optional mutually-exclusive template IDs
  dependencies: string[];      // Must be in APPROVED_TEMPLATE_DEPENDENCIES
  supportedEvents?: EventType[];
  defaultBinding?: DataBinding;
  properties: Record<string, PropertySchema>;
}
```

## 2. Dependency, Compatibility & Versioning Rules
- **`resolveTemplateRequires(templateId)`**: Computes the topological dependency order of required templates.
- **`checkCompatibility(existingTemplateIds, candidateId)`**: Automatically invoked by `ADD_TEMPLATE` in `interpreter.ts`. Rejects incompatible templates and rolls back the command batch cleanly.
- **`generateTemplateLock(project)`**: Emits `template-lock.json` locking exact semantic versions (`1.0.0`) of every template used in a project so template upgrades never silently break existing stores.

## 3. Adding a New E-Commerce or Business Template
1. Add your `TemplateDefinition` to `packages/templates/src/templates/ecommerce.tsx` (or another category file).
2. Add its standalone code snippet to `packages/generator/src/emitters/domainEmitters.ts` or `coreEmitters.ts`.
3. Run `npm run build && npm run typecheck && npm test` to verify manifest validation, default props validation, and standalone Vite build compilation.
