import { DemoPackIdSchema, PresentationSchema } from '../demo/catalog.js';
import { z } from 'zod';
import { isSafeColor, isSafeUrl, isValidAndroidPackageId, slugify } from '../security/validators.js';

export const CURRENT_SCHEMA_VERSION = '1.1.0';

export const ThemeModeSchema = z.enum(['light', 'dark']);

export const ThemeSchema = z.object({
  mode: ThemeModeSchema.default('light'),
  primaryColor: z
    .string()
    .refine(isSafeColor, 'Invalid primary color')
    .default('#2563EB'),
  accentColor: z
    .string()
    .refine(isSafeColor, 'Invalid accent color')
    .default('#0EA5E9'),
  backgroundColor: z
    .string()
    .refine(isSafeColor, 'Invalid background color')
    .default('#F8FAFC'),
  surfaceColor: z
    .string()
    .refine(isSafeColor, 'Invalid surface color')
    .default('#FFFFFF'),
  textColor: z
    .string()
    .refine(isSafeColor, 'Invalid text color')
    .default('#0F172A'),
  currency: z.string().min(1).max(10).default('USD'),
  locale: z.string().min(2).max(20).default('en-US'),
  borderRadius: z.number().min(0).max(32).default(10),
});
export type ThemeConfig = z.infer<typeof ThemeSchema>;

export const VariableTypeSchema = z.enum(['string', 'number', 'boolean']);
export const VariableDefinitionSchema = z.object({
  type: VariableTypeSchema,
  defaultValue: z.union([z.string(), z.number(), z.boolean()]),
});
export type VariableDefinition = z.infer<typeof VariableDefinitionSchema>;

export const FieldTypeSchema = z.enum([
  'string',
  'number',
  'boolean',
  'date',
  'select',
  'relation',
]);
export type FieldType = z.infer<typeof FieldTypeSchema>;

export const FieldDefinitionSchema = z.object({
  name: z.string().min(1).max(64).regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Field name must be alphanumeric/underscore'),
  label: z.string().min(1).max(100),
  type: FieldTypeSchema,
  required: z.boolean().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().int().min(0).optional(),
  maxLength: z.number().int().min(1).optional(),
  options: z.array(z.string()).optional(),
  relationCollection: z.string().optional(),
  relationDisplayField: z.string().optional(),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
});
export type FieldDefinition = z.infer<typeof FieldDefinitionSchema>;

export const DataCollectionSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z_][a-zA-Z0-9_-]*$/),
  name: z.string().min(1).max(100),
  label: z.string().max(120).optional(),
  fields: z.array(FieldDefinitionSchema).min(1),
  seedData: z.array(z.record(z.unknown())).default([]),
});
export type DataCollection = z.infer<typeof DataCollectionSchema>;

export const ConditionOperatorSchema = z.enum([
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'isEmpty',
  'isNotEmpty',
]);
export type ConditionOperator = z.infer<typeof ConditionOperatorSchema>;

export const SimpleConditionSchema = z.object({
  leftSource: z.enum(['field', 'variable', 'form', 'payload']).default('variable'),
  leftKey: z.string().min(1),
  operator: ConditionOperatorSchema,
  rightValue: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
});
export type SimpleCondition = z.infer<typeof SimpleConditionSchema>;

export const ActionTypeSchema = z.enum([
  'action.navigate',
  'action.open_modal',
  'action.close_modal',
  'action.create_record',
  'action.update_record',
  'action.delete_record',
  'action.read_records',
  'action.show_notification',
  'action.update_variable',
  'action.calculate_sum',
  'action.calculate_average',
  'action.export_data',
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const ActionStepSchema = z.object({
  id: z.string().min(1),
  type: ActionTypeSchema,
  params: z.record(z.unknown()).default({}),
  targetComponentId: z.string().optional(),
  condition: SimpleConditionSchema.optional(),
});
export type ActionStep = z.infer<typeof ActionStepSchema>;

export const EventTypeSchema = z.enum([
  'onClick',
  'onSubmit',
  'onChange',
  'onRowClick',
  'onDelete',
  'onToggle',
  'onLoad',
]);
export type EventType = z.infer<typeof EventTypeSchema>;

export const EventBindingSchema = z.object({
  id: z.string().min(1),
  event: EventTypeSchema,
  actions: z.array(ActionStepSchema).default([]),
});
export type EventBinding = z.infer<typeof EventBindingSchema>;

export const ComponentStyleSchema = z.object({
  color: z.string().optional(),
  background: z.string().optional(),
  fontSize: z.string().optional(),
  fontWeight: z.string().optional(),
  textAlign: z.enum(['left', 'center', 'right']).optional(),
  width: z.string().optional(),
  height: z.string().optional(),
  margin: z.string().optional(),
  padding: z.string().optional(),
  border: z.string().optional(),
  borderRadius: z.string().optional(),
});
export type ComponentStyle = z.infer<typeof ComponentStyleSchema>;

export const DataBindingSchema = z.object({
  collectionId: z.string().optional(),
  field: z.string().optional(),
  aggregation: z.enum(['sum', 'avg', 'count', 'min', 'max']).optional(),
  groupByField: z.string().optional(),
  filterField: z.string().optional(),
  filterOperator: ConditionOperatorSchema.optional(),
  filterValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
});
export type DataBinding = z.infer<typeof DataBindingSchema>;

export const ValidationRuleSchema = z.object({
  rule: z.enum(['required', 'min', 'max', 'minLength', 'maxLength', 'pattern']),
  value: z.union([z.string(), z.number()]).optional(),
  message: z.string().optional(),
});
export type ValidationRule = z.infer<typeof ValidationRuleSchema>;

export const ComponentInstanceSchema = z.object({
  id: z.string().min(1).max(80),
  templateId: z.string().min(1).max(100),
  templateVersion: z.string().min(1).default('1.0.0'),
  parentId: z.string().nullable().default(null),
  childIds: z.array(z.string()).default([]),
  props: z.record(z.unknown()).default({}),
  style: ComponentStyleSchema.default({}),
  dataBinding: DataBindingSchema.optional(),
  events: z.array(EventBindingSchema).default([]),
  visibility: SimpleConditionSchema.optional(),
  validation: z.array(ValidationRuleSchema).optional(),
});
export type ComponentInstance = z.infer<typeof ComponentInstanceSchema>;

export const PageSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  slug: z.string().min(1).max(80),
  icon: z.string().max(40).optional(),
  rootComponentIds: z.array(z.string()).default([]),
  components: z.record(ComponentInstanceSchema).default({}),
});
export type Page = z.infer<typeof PageSchema>;

export const ProjectAssetSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  dataUrl: z.string().refine(isSafeUrl, 'Asset dataUrl must be a safe image URL'),
  sizeBytes: z.number().int().nonnegative().max(5 * 1024 * 1024),
  createdAt: z.string(),
});
export type ProjectAsset = z.infer<typeof ProjectAssetSchema>;

export const AndroidConfigSchema = z.object({
  appName: z.string().min(1).max(60).default('My Template App'),
  packageId: z
    .string()
    .refine(isValidAndroidPackageId, 'Package ID must look like com.company.app')
    .default('com.templateforge.app'),
  versionName: z.string().min(1).max(32).default('1.0.0'),
  versionCode: z.number().int().positive().default(1),
  permissions: z.array(z.string()).default([]),
  splashColor: z.string().refine(isSafeColor).default('#2563EB'),
  iconAssetId: z.string().optional(),
});
export type AndroidConfig = z.infer<typeof AndroidConfigSchema>;

export const WebPublishConfigSchema = z.object({
  siteTitle: z.string().min(1).max(100).default('TemplateForge App'),
  basePath: z.string().default('/'),
  defaultPort: z.number().int().min(1024).max(65535).default(4178),
});
export type WebPublishConfig = z.infer<typeof WebPublishConfigSchema>;

export const MonetizationMetaSchema = z.object({
  licenseTier: z.enum(['free', 'pro']).default('free'),
  allowedExportFormats: z
    .array(z.enum(['zip', 'json', 'txt', 'apk', 'aab']))
    .default(['zip', 'json', 'txt', 'apk', 'aab']),
});
export type MonetizationMeta = z.infer<typeof MonetizationMetaSchema>;

export const ProjectSchema = z.object({
  schemaVersion: z.string().default(CURRENT_SCHEMA_VERSION),
  presentation: PresentationSchema.optional(),
  demoPack: DemoPackIdSchema.optional(),
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  createdAt: z.string(),
  updatedAt: z.string(),
  templateVersions: z.record(z.string()).default({}),
  theme: ThemeSchema.default({}),
  features: z.array(z.string()).default(['local_storage']),
  variables: z.record(VariableDefinitionSchema).default({}),
  collections: z.array(DataCollectionSchema).default([]),
  pages: z.array(PageSchema).min(1),
  assets: z.array(ProjectAssetSchema).default([]),
  androidConfig: AndroidConfigSchema.default({}),
  webPublishConfig: WebPublishConfigSchema.default({}),
  monetizationMeta: MonetizationMetaSchema.default({}),
});
export type Project = z.infer<typeof ProjectSchema>;

export function getLightThemeDefaults(): ThemeConfig {
  return {
    mode: 'light',
    primaryColor: '#2563EB',
    accentColor: '#0EA5E9',
    backgroundColor: '#F8FAFC',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
    currency: 'USD',
    locale: 'en-US',
    borderRadius: 10,
  };
}

export function getDarkThemeDefaults(): ThemeConfig {
  return {
    mode: 'dark',
    primaryColor: '#3B82F6',
    accentColor: '#38BDF8',
    backgroundColor: '#0F172A',
    surfaceColor: '#1E293B',
    textColor: '#F8FAFC',
    currency: 'USD',
    locale: 'en-US',
    borderRadius: 10,
  };
}

export function createEmptyProject(options: {
  id?: string;
  name?: string;
  description?: string;
  firstPageName?: string;
} = {}): Project {
  const now = new Date().toISOString();
  const name = options.name?.trim() || 'Untitled Business App';
  const id = options.id?.trim() || `${slugify(name)}-${Math.random().toString(36).slice(2, 7)}`;
  const firstPageName = options.firstPageName?.trim() || 'Dashboard';
  const pkgSlug = slugify(name).replace(/[^a-z0-9]/g, '') || 'myapp';

  return ProjectSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id,
    name,
    description: options.description ?? 'Data-driven productivity application built with TemplateForge.',
    createdAt: now,
    updatedAt: now,
    templateVersions: {},
    theme: getLightThemeDefaults(),
    features: ['local_storage'],
    variables: {},
    collections: [],
    pages: [
      {
        id: 'page_1',
        name: firstPageName,
        slug: slugify(firstPageName),
        icon: 'LayoutDashboard',
        rootComponentIds: [],
        components: {},
      },
    ],
    assets: [],
    androidConfig: {
      appName: name.slice(0, 40),
      packageId: `com.templateforge.${pkgSlug.slice(0, 24)}`,
      versionName: '1.0.0',
      versionCode: 1,
      permissions: [],
      splashColor: '#2563EB',
    },
    webPublishConfig: {
      siteTitle: name,
      basePath: '/',
      defaultPort: 4178,
    },
    monetizationMeta: {
      licenseTier: 'free',
      allowedExportFormats: ['zip', 'json', 'txt', 'apk', 'aab'],
    },
  });
}
