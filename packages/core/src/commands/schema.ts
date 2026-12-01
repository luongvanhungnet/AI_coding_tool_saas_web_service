import { DemoPackIdSchema, DemoProductsSchema, PresentationSchema } from '../demo/catalog.js';
import { z } from 'zod';
import {
  ActionStepSchema,
  DataBindingSchema,
  EventTypeSchema,
  FieldDefinitionSchema,
  ThemeModeSchema,
} from '../schema/project.js';
import { isSafeColor } from '../security/validators.js';

export const CreateAppCommandSchema = z.object({
  operation: z.literal('CREATE_APP'),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  currency: z.string().min(1).max(10).optional(),
});

export const StartProjectCommandSchema = z.object({
  operation: z.literal('START_PROJECT'),
  templateId: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(120).optional(),
});

export const AddPageCommandSchema = z.object({
  operation: z.literal('ADD_PAGE'),
  name: z.string().min(1).max(80),
  icon: z.string().max(40).optional(),
  pageId: z.string().max(80).optional(),
});

export const RemovePageCommandSchema = z.object({
  operation: z.literal('REMOVE_PAGE'),
  page: z.string().min(1),
});

export const RenamePageCommandSchema = z.object({
  operation: z.literal('RENAME_PAGE'),
  page: z.string().min(1),
  newName: z.string().min(1).max(80),
});

export const AddTemplateCommandSchema = z.object({
  operation: z.literal('ADD_TEMPLATE'),
  templateId: z.string().min(1),
  page: z.string().min(1),
  parentId: z.string().nullable().optional(),
  componentId: z.string().max(80).optional(),
  index: z.number().int().min(0).optional(),
  props: z.record(z.unknown()).optional(),
});

export const RemoveTemplateCommandSchema = z.object({
  operation: z.literal('REMOVE_TEMPLATE'),
  componentId: z.string().min(1),
});

export const MoveTemplateCommandSchema = z.object({
  operation: z.literal('MOVE_TEMPLATE'),
  componentId: z.string().min(1),
  targetPage: z.string().optional(),
  targetParentId: z.string().nullable().optional(),
  index: z.number().int().min(0).optional(),
});

export const UpdatePropertyCommandSchema = z.object({
  operation: z.literal('UPDATE_PROPERTY'),
  componentId: z.string().min(1),
  property: z.string().min(1),
  value: z.unknown(),
});

export const ConnectDataCommandSchema = z.object({
  operation: z.literal('CONNECT_DATA'),
  componentId: z.string().min(1),
  dataBinding: DataBindingSchema,
});

export const ConnectActionCommandSchema = z.object({
  operation: z.literal('CONNECT_ACTION'),
  componentId: z.string().min(1),
  event: EventTypeSchema,
  actions: z.array(ActionStepSchema).min(1),
  replace: z.boolean().optional(),
});

export const SetThemeCommandSchema = z.object({
  operation: z.literal('SET_THEME'),
  mode: ThemeModeSchema.optional(),
  primaryColor: z.string().refine(isSafeColor, 'Invalid primary color').optional(),
  accentColor: z.string().refine(isSafeColor, 'Invalid accent color').optional(),
  backgroundColor: z.string().refine(isSafeColor, 'Invalid background color').optional(),
  surfaceColor: z.string().refine(isSafeColor, 'Invalid surface color').optional(),
  textColor: z.string().refine(isSafeColor, 'Invalid text color').optional(),
  currency: z.string().min(1).max(10).optional(),
  locale: z.string().min(2).max(20).optional(),
  borderRadius: z.number().min(0).max(32).optional(),
});

export const EnableFeatureCommandSchema = z.object({
  operation: z.literal('ENABLE_FEATURE'),
  feature: z.string().min(1).max(80),
});

export const DisableFeatureCommandSchema = z.object({
  operation: z.literal('DISABLE_FEATURE'),
  feature: z.string().min(1).max(80),
});

export const AddCollectionCommandSchema = z.object({
  operation: z.literal('ADD_COLLECTION'),
  id: z.string().min(1).max(64).regex(/^[a-zA-Z_][a-zA-Z0-9_-]*$/),
  name: z.string().min(1).max(100),
  fields: z.array(FieldDefinitionSchema).min(1),
  seedData: z.array(z.record(z.unknown())).optional(),
});

export const SetFieldOptionsCommandSchema = z.object({
  operation: z.literal('SET_FIELD_OPTIONS'),
  collectionId: z.string().min(1),
  field: z.string().min(1),
  options: z.array(z.string().trim().min(1)).min(1),
});

export const SetSeedCommandSchema = z.object({
  operation: z.literal('SET_SEED'),
  collectionId: z.string().min(1),
  records: z.array(z.record(z.unknown()).and(z.object({ id: z.string().min(1).max(120) }))),
});

export const AddFieldCommandSchema = z.object({
  operation: z.literal('ADD_FIELD'),
  collectionId: z.string().min(1),
  field: FieldDefinitionSchema,
});

export const RemoveCollectionCommandSchema = z.object({
  operation: z.literal('REMOVE_COLLECTION'),
  collectionId: z.string().min(1),
});

export const CommandSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('SET_PRESENTATION'), presentation: PresentationSchema }),
  z.object({ operation: z.literal('SET_DEMO_PACK'), packId: DemoPackIdSchema, products: DemoProductsSchema.optional() }),
  CreateAppCommandSchema,
  StartProjectCommandSchema,
  AddPageCommandSchema,
  RemovePageCommandSchema,
  RenamePageCommandSchema,
  AddTemplateCommandSchema,
  RemoveTemplateCommandSchema,
  MoveTemplateCommandSchema,
  UpdatePropertyCommandSchema,
  ConnectDataCommandSchema,
  ConnectActionCommandSchema,
  SetThemeCommandSchema,
  EnableFeatureCommandSchema,
  DisableFeatureCommandSchema,
  AddCollectionCommandSchema,
  AddFieldCommandSchema,
  SetSeedCommandSchema,
  SetFieldOptionsCommandSchema,
  RemoveCollectionCommandSchema,
]);

export type Command = z.infer<typeof CommandSchema>;
export type CommandOperation = Command['operation'];

export const SUPPORTED_OPERATIONS: CommandOperation[] = [
  'CREATE_APP',
  'START_PROJECT',
  'ADD_PAGE',
  'REMOVE_PAGE',
  'RENAME_PAGE',
  'ADD_TEMPLATE',
  'REMOVE_TEMPLATE',
  'MOVE_TEMPLATE',
  'UPDATE_PROPERTY',
  'CONNECT_DATA',
  'CONNECT_ACTION',
  'SET_THEME',
  'ENABLE_FEATURE',
  'DISABLE_FEATURE',
  'ADD_COLLECTION',
  'ADD_FIELD',
  'SET_SEED',
  'SET_PRESENTATION',
  'SET_DEMO_PACK',
  'SET_FIELD_OPTIONS',
  'REMOVE_COLLECTION',
];
