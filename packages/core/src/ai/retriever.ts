import type { TemplateManifest } from '../registry/types.js';
import type { TemplateRegistry } from '../registry/registry.js';

export interface CompactTemplateSpec {
  id: string;
  name: string;
  category: string;
  description: string;
  isContainer: boolean;
  properties: Array<{
    name: string;
    type: string;
    default: unknown;
    options?: string[];
  }>;
}

const DOMAIN_KEYWORDS: Record<string, string[]> = {
  expense: ['business.expense_tracker', 'business.summary_card', 'chart.pie', 'chart.bar', 'data.table', 'data.crud_form', 'data.csv_export', 'business.category_manager'],
  income: ['business.income_tracker', 'business.summary_card', 'chart.line', 'chart.bar', 'business.transaction_history'],
  finance: ['business.dashboard', 'business.summary_card', 'business.expense_tracker', 'business.income_tracker', 'business.transaction_history', 'chart.pie', 'chart.line'],
  inventory: ['business.inventory_list', 'business.product_info', 'data.table', 'data.crud_form', 'data.search', 'data.filter', 'data.csv_export'],
  product: ['business.product_info', 'business.inventory_list', 'data.table', 'data.crud_form', 'data.search', 'data.filter'],
  task: ['business.task_tracker', 'ui.progress_bar', 'ui.checkbox', 'data.list', 'data.crud_form'],
  todo: ['business.task_tracker', 'ui.progress_bar', 'ui.checkbox', 'data.list'],
  customer: ['business.customer_info', 'data.table', 'data.crud_form', 'data.search'],
  chart: ['chart.pie', 'chart.bar', 'chart.line', 'chart.stats_card'],
  export: ['data.csv_export', 'data.backup', 'device.file_download', 'ui.button'],
  import: ['data.csv_import', 'data.restore', 'device.file_picker'],
  search: ['ui.search_bar', 'data.search', 'data.filter', 'data.sort'],
  filter: ['data.filter', 'data.search', 'data.sort', 'ui.dropdown'],
  button: ['ui.button', 'action.navigate', 'action.export_data', 'action.show_notification'],
  table: ['data.table', 'data.search', 'data.filter', 'data.sort', 'data.pagination'],
  form: ['data.crud_form', 'ui.text_input', 'ui.number_input', 'ui.date_picker', 'ui.dropdown', 'ui.button'],
  dark: ['layout.header', 'layout.sidebar', 'layout.card'],
  theme: ['layout.header', 'layout.card'],
  page: ['layout.page', 'layout.header', 'layout.sidebar', 'layout.bottom_nav', 'layout.tabs'],
  navigation: ['layout.sidebar', 'layout.bottom_nav', 'layout.tabs', 'layout.header'],
  card: ['layout.card', 'business.summary_card', 'chart.stats_card'],
  modal: ['layout.modal', 'action.open_modal', 'action.close_modal'],
  login: ['auth.login_form', 'auth.register_form', 'auth.profile_bar', 'auth.protected_section'],
  signin: ['auth.login_form', 'auth.profile_bar'],
  auth: ['auth.login_form', 'auth.register_form', 'auth.profile_bar', 'auth.protected_section'],
  authentication: ['auth.login_form', 'auth.register_form', 'auth.profile_bar', 'auth.protected_section'],
  account: ['auth.login_form', 'auth.register_form', 'auth.profile_bar'],
  password: ['auth.login_form', 'auth.register_form'],
  register: ['auth.register_form', 'auth.login_form'],
  signup: ['auth.register_form', 'auth.login_form'],
  logout: ['auth.profile_bar', 'auth.login_form'],
  session: ['auth.profile_bar', 'auth.protected_section'],
  protect: ['auth.protected_section', 'auth.login_form'],
  demo: ['auth.login_form'],
  test: ['auth.login_form'],
  ecommerce: ['ecom.store_navbar', 'ecom.hero_banner', 'ecom.product_catalog', 'ecom.product_detail', 'ecom.cart_panel', 'ecom.checkout_form', 'ecom.order_history', 'ecom.admin_orders', 'ecom.coupon_bar', 'ecom.product_reviews'],
  shop: ['ecom.store_navbar', 'ecom.hero_banner', 'ecom.product_catalog', 'ecom.cart_panel', 'ecom.checkout_form'],
  store: ['ecom.store_navbar', 'ecom.hero_banner', 'ecom.product_catalog', 'ecom.cart_panel', 'ecom.checkout_form', 'ecom.admin_orders'],
  storefront: ['ecom.store_navbar', 'ecom.hero_banner', 'ecom.product_catalog'],
  catalog: ['ecom.product_catalog', 'ecom.product_detail', 'ecom.product_reviews'],
  cart: ['ecom.cart_panel', 'ecom.store_navbar', 'ecom.checkout_form'],
  checkout: ['ecom.checkout_form', 'ecom.cart_panel', 'ecom.order_history'],
  order: ['ecom.order_history', 'ecom.admin_orders', 'ecom.checkout_form'],
  orders: ['ecom.order_history', 'ecom.admin_orders'],
  coupon: ['ecom.coupon_bar', 'ecom.cart_panel'],
  discount: ['ecom.coupon_bar', 'ecom.hero_banner', 'ecom.cart_panel'],
  promo: ['ecom.coupon_bar', 'ecom.hero_banner'],
  wishlist: ['ecom.product_catalog', 'ecom.product_detail'],
  shipping: ['ecom.checkout_form', 'ecom.cart_panel'],
  payment: ['ecom.checkout_form'],
  hero: ['ecom.hero_banner'],
  banner: ['ecom.hero_banner'],
  review: ['ecom.product_reviews', 'ecom.product_detail'],
  admin: ['ecom.admin_orders', 'ecom.coupon_bar', 'auth.protected_section'],
};

const CORE_LAYOUT_BASICS = [
  'layout.header',
  'layout.sidebar',
  'layout.card',
  'layout.grid',
  'ui.heading',
  'ui.text',
  'ui.button',
];

export function retrieveRelevantTemplates<RenderResult>(
  instruction: string,
  registry: TemplateRegistry<RenderResult>,
  limit = 18,
): CompactTemplateSpec[] {
  const lower = instruction.toLowerCase();
  const words = lower.split(/[^a-z0-9_]+/).filter((w) => w.length >= 2);
  const manifests = registry.listManifests().filter((m) => m.category !== 'CompleteProject');

  const scored: Array<{ manifest: TemplateManifest; score: number }> = manifests.map((m) => {
    let score = 0;
    const haystack = `${m.id} ${m.name} ${m.category} ${m.description} ${(m.tags || []).join(' ')}`.toLowerCase();

    for (const w of words) {
      if (m.id.toLowerCase().includes(w)) score += 6;
      if (m.name.toLowerCase().includes(w)) score += 5;
      if (haystack.includes(w)) score += 2;
    }

    for (const [kw, boostedIds] of Object.entries(DOMAIN_KEYWORDS)) {
      if (lower.includes(kw) && boostedIds.includes(m.id)) {
        score += 10;
      }
    }

    if (CORE_LAYOUT_BASICS.includes(m.id)) {
      score += 3;
    }

    return { manifest: m, score };
  });

  scored.sort((a, b) => b.score - a.score || a.manifest.id.localeCompare(b.manifest.id));
  return scored.slice(0, limit).map(({ manifest }) => ({
    id: manifest.id,
    name: manifest.name,
    category: manifest.category,
    description: manifest.description,
    isContainer: Boolean(manifest.isContainer),
    properties: Object.entries(manifest.properties).map(([name, schema]) => ({
      name,
      type: schema.type,
      default: schema.default,
      ...(schema.options ? { options: schema.options } : {}),
    })),
  }));
}
