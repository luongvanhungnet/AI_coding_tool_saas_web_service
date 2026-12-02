import type { ComponentInstance, DataBinding, EventType, Project } from '../schema/project.js';

export type TemplateCategory =
  | 'Layout'
  | 'UI'
  | 'Data'
  | 'Business'
  | 'Visualization'
  | 'Action'
  | 'Device'
  | 'Auth'
  | 'Ecommerce'
  | 'CompleteProject';

export interface CartItem {
  productId: string;
  title: string;
  sku?: string;
  price: number;
  image?: string;
  quantity: number;
}

export interface CartTotals {
  itemCount: number;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  couponCode: string | null;
}

export interface CheckoutInput {
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  paymentMethod?: string;
  taxRate?: number;
  shippingFee?: number;
  freeShippingMin?: number;
  idempotencyKey?: string;
}

export interface StoreAnalytics {
  totalRevenue: number;
  pendingRevenue: number;
  estimatedProfit: number;
  totalOrders: number;
  paidOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  lowStockProducts: number;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export type PlatformTarget = 'web' | 'android';

export type PropertyFieldType =
  | 'string'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'color'
  | 'select'
  | 'icon'
  | 'collection'
  | 'field'
  | 'page'
  | 'action'
  | 'json';

export interface PropertySchema {
  type: PropertyFieldType;
  label: string;
  default: unknown;
  description?: string;
  required?: boolean;
  options?: string[];
  min?: number;
  max?: number;
}

export interface PortDefinition {
  name: string;
  type: string;
  description?: string;
}

export interface TemplateManifest {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  version: string;
  platforms: PlatformTarget[];
  tier?: 'free' | 'pro';
  isContainer?: boolean;
  tags?: string[];
  aliases?: string[];
  requires?: string[];
  incompatibleWith?: string[];
  dependencies: string[];
  supportedEvents?: EventType[];
  inputs?: PortDefinition[];
  outputs?: PortDefinition[];
  defaultBinding?: DataBinding;
  properties: Record<string, PropertySchema>;
}

export interface RuntimeActionDispatcher {
  navigate: (pageIdOrName: string) => void;
  openModal: (componentId: string) => void;
  closeModal: (componentId?: string) => void;
  createRecord: (collectionId: string, record: Record<string, unknown>) => { ok: boolean; record?: Record<string, unknown>; error?: string };
  updateRecord: (collectionId: string, id: string, patch: Record<string, unknown>) => { ok: boolean; error?: string };
  deleteRecord: (collectionId: string, id: string) => boolean;
  getRecords: (collectionId: string) => Record<string, unknown>[];
  aggregate: (collectionId: string, field: string, op: 'sum' | 'avg' | 'count' | 'min' | 'max') => number;
  groupAggregate: (collectionId: string, groupField: string, valueField: string, op?: 'sum' | 'count') => Array<{ label: string; value: number }>;
  showNotification: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
  getVariable: (name: string) => unknown;
  setVariable: (name: string, value: unknown) => void;
  exportCsv: (collectionId: string) => string;
  importCsv: (collectionId: string, csvText: string) => { imported: number; errors: string[] };
  exportBackup: () => string;
  restoreBackup: (jsonText: string) => { ok: boolean; error?: string };
  getSearchQuery: (collectionId: string) => string;
  setSearchQuery: (collectionId: string, query: string) => void;
  getFilter: (collectionId: string) => { field: string; value: string } | null;
  setFilter: (collectionId: string, filter: { field: string; value: string } | null) => void;
  getSort: (collectionId: string) => { field: string; dir: 'asc' | 'desc' } | null;
  setSort: (collectionId: string, sort: { field: string; dir: 'asc' | 'desc' } | null) => void;
  getPageIndex: (collectionId: string) => number;
  setPageIndex: (collectionId: string, page: number) => void;
  getFormState: (formId: string) => Record<string, unknown>;
  setFormField: (formId: string, field: string, value: unknown) => void;
  resetForm: (formId: string) => void;
  triggerEvent: (component: ComponentInstance, event: EventType, payload?: Record<string, unknown>) => void;
  executeActionStep: (type: string, params: Record<string, unknown>, payload?: Record<string, unknown>) => void;
  isModalOpen: (componentId: string) => boolean;
  currentUser: AuthUser | null;
  login: (email: string, password: string) => Promise<{ ok: boolean; user?: AuthUser; error?: string }>;
  register: (input: { name: string; email: string; password: string; role?: string }) => Promise<{ ok: boolean; user?: AuthUser; error?: string }>;
  logout: () => void;
  ensureDemoUser: (demo: { name: string; email: string; password: string; role?: string }) => Promise<void>;
  listAuthUsers: () => AuthUser[];
  cart: CartItem[];
  wishlist: string[];
  appliedCoupon: string | null;
  selectedProductId: string | null;
  selectProduct: (productId: string | null) => void;
  addToCart: (productId: string, quantity?: number) => { ok: boolean; error?: string };
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  toggleWishlist: (productId: string) => boolean;
  applyCoupon: (code: string) => { ok: boolean; error?: string };
  removeCoupon: () => void;
  getCartTotals: (opts?: { taxRate?: number; shippingFee?: number; freeShippingMin?: number }) => CartTotals;
  placeOrder: (input: CheckoutInput) => { ok: boolean; order?: Record<string, unknown>; error?: string };
  updateOrderStatus: (orderId: string, status: string) => { ok: boolean; error?: string };
  activePageId: string;
  project: Project;
  isDesignMode: boolean;
}

export interface TemplateDefinition<TRendered = unknown> {
  manifest: TemplateManifest;
  buildProject?: (name?: string) => Project;
  codeGenTemplateId?: string;
  validateProps?: (props: Record<string, unknown>) => { valid: boolean; errors: string[] };
  render: (context: {
    instance: ComponentInstance;
    runtime: RuntimeActionDispatcher;
    children?: TRendered;
  }) => TRendered;
}

export interface TemplateLockEntry {
  version: string;
  category: TemplateCategory;
  requires: string[];
  dependencies: string[];
}

export interface TemplateLockFile {
  lockfileVersion: 1;
  projectId: string;
  generatedAt: string;
  templates: Record<string, TemplateLockEntry>;
}

export interface TemplateLockVersionMismatch {
  id: string;
  expected: string;
  actual: string;
}

export interface TemplateLockVerificationResult {
  valid: boolean;
  missing: string[];
  versionMismatches: TemplateLockVersionMismatch[];
  warnings: string[];
}
