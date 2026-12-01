import {
  applyCommands,
  Command,
  createEmptyProject,
  Project,
  TemplateDefinition,
  TemplateRegistry,
} from '@templateforge/core';
import React from 'react';

export interface CompleteProjectTemplateMeta {
  id: string;
  name: string;
  description: string;
  icon: string;
  build: (registry: TemplateRegistry<React.ReactNode>, customName?: string) => Project;
}

function buildViaCommands(
  registry: TemplateRegistry<React.ReactNode>,
  name: string,
  description: string,
  commands: Command[],
): Project {
  const base = createEmptyProject({ name, description });
  const res = applyCommands(base, commands, registry as TemplateRegistry<unknown>);
  if (!res.ok) {
    throw new Error(
      `Failed to assemble project template "${name}": ${res.errors.map((e) => e.message).join('; ')}`,
    );
  }
  return res.project;
}

function buildSpecializedEcommerceStore(
  registry: TemplateRegistry<React.ReactNode>,
  config: {
    storeName: string;
    description: string;
    primaryColor: string;
    mode?: 'light' | 'dark';
    heroBadge: string;
    heroHeadline: string;
    heroSubtitle: string;
    categories: string[];
    extraFields: Array<{ name: string; label: string; type: 'string' | 'number' | 'select'; options?: string[] }>;
    products: Array<Record<string, unknown>>;
  },
): Project {
  return buildViaCommands(registry, config.storeName, config.description, [
    { operation: 'CREATE_APP', name: config.storeName },
    {
      operation: 'SET_THEME',
      mode: config.mode || 'light',
      primaryColor: config.primaryColor,
      currency: 'USD',
    },
    { operation: 'ENABLE_FEATURE', feature: 'local_storage' },
    { operation: 'ENABLE_FEATURE', feature: 'export.csv' },
    { operation: 'ENABLE_FEATURE', feature: 'guest_checkout' },
    {
      operation: 'ADD_COLLECTION',
      id: 'products',
      name: 'Products',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'sku', label: 'SKU', type: 'string', required: true },
        { name: 'name', label: 'Product Name', type: 'string', required: true },
        { name: 'category', label: 'Category', type: 'select', options: config.categories },
        { name: 'price', label: 'Price', type: 'number', required: true, min: 0.01 },
        { name: 'stock', label: 'Stock', type: 'number', required: true, min: 0 },
        ...config.extraFields,
        { name: 'description', label: 'Description', type: 'string' },
      ],
      seedData: config.products,
    },
    {
      operation: 'ADD_COLLECTION',
      id: 'coupons',
      name: 'Coupons',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'code', label: 'Code', type: 'string', required: true },
        { name: 'type', label: 'Type', type: 'select', options: ['percent', 'fixed'] },
        { name: 'value', label: 'Value', type: 'number', required: true },
        { name: 'minOrder', label: 'Min Order', type: 'number' },
        { name: 'active', label: 'Active', type: 'boolean' },
      ],
      seedData: [
        { id: 'cpn_1', code: 'SAVE10', type: 'percent', value: 10, minOrder: 20, active: true },
        { id: 'cpn_2', code: 'WELCOME15', type: 'fixed', value: 15, minOrder: 100, active: true },
      ],
    },
    {
      operation: 'ADD_COLLECTION',
      id: 'orders',
      name: 'Orders',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'orderNumber', label: 'Order #', type: 'string', required: true },
        { name: 'customerName', label: 'Customer', type: 'string', required: true },
        { name: 'customerEmail', label: 'Email', type: 'string', required: true },
        { name: 'shippingAddress', label: 'Address', type: 'string', required: true },
        { name: 'itemsSummary', label: 'Items', type: 'string' },
        { name: 'total', label: 'Total', type: 'number', required: true },
        {
          name: 'status',
          label: 'Status',
          type: 'select',
          options: ['Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
        },
        { name: 'createdAt', label: 'Date', type: 'date' },
      ],
      seedData: [
        {
          id: 'ord_seed_1',
          orderNumber: 'ORD-1001',
          customerName: 'Mia Chen',
          customerEmail: 'mia@example.com',
          shippingAddress: '450 Pine St, Seattle',
          itemsSummary: `1x ${String(config.products[0]?.name || 'Item')}`,
          total: Number(config.products[0]?.price || 49),
          status: 'Shipped',
          createdAt: '2026-11-20',
        },
      ],
    },
    {
      operation: 'ADD_COLLECTION',
      id: 'reviews',
      name: 'Reviews',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'productId', label: 'Product ID', type: 'string' },
        { name: 'author', label: 'Author', type: 'string', required: true },
        { name: 'rating', label: 'Rating', type: 'number', required: true, min: 1, max: 5 },
        { name: 'comment', label: 'Comment', type: 'string', required: true },
        { name: 'createdAt', label: 'Date', type: 'date' },
      ],
      seedData: [
        {
          id: 'rev_1',
          productId: String(config.products[0]?.id || 'prod_1'),
          author: 'Mia Chen',
          rating: 5,
          comment: 'Fast delivery and top quality!',
          createdAt: '2026-11-20',
        },
      ],
    },
    { operation: 'RENAME_PAGE', page: 'Dashboard', newName: 'Storefront' },
    { operation: 'ADD_PAGE', name: 'Product Details', icon: 'Tag' },
    { operation: 'ADD_PAGE', name: 'Cart & Checkout', icon: 'ShoppingCart' },
    { operation: 'ADD_PAGE', name: 'Orders', icon: 'PackageCheck' },
    { operation: 'ADD_PAGE', name: 'Admin Panel', icon: 'Shield' },
    { operation: 'ADD_PAGE', name: 'Account', icon: 'User' },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.store_navbar',
      page: 'Storefront',
      componentId: 'ec_nav_1',
      props: { brandName: config.storeName, cartPage: 'Cart & Checkout', accountPage: 'Account' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.hero_banner',
      page: 'Storefront',
      componentId: 'ec_hero',
      props: {
        badge: config.heroBadge,
        headline: config.heroHeadline,
        subtitle: config.heroSubtitle,
        promoHint: 'Use code SAVE10 for 10% off',
        ctaLabel: 'View Cart',
        ctaPage: 'Cart & Checkout',
      },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.product_catalog',
      page: 'Storefront',
      componentId: 'ec_catalog',
      props: { title: 'Featured Catalog', detailPage: 'Product Details', columns: 3 },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.store_navbar',
      page: 'Product Details',
      componentId: 'ec_nav_2',
      props: { brandName: config.storeName, cartPage: 'Cart & Checkout', accountPage: 'Account' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.product_detail',
      page: 'Product Details',
      componentId: 'ec_detail',
      props: { checkoutPage: 'Cart & Checkout', catalogPage: 'Storefront' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.product_reviews',
      page: 'Product Details',
      componentId: 'ec_reviews',
      props: { title: 'Verified Customer Reviews' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.store_navbar',
      page: 'Cart & Checkout',
      componentId: 'ec_nav_3',
      props: { brandName: config.storeName, cartPage: 'Cart & Checkout', accountPage: 'Account' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'layout.grid',
      page: 'Cart & Checkout',
      componentId: 'ec_cart_grid',
      props: { columns: 2, gap: 16 },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.cart_panel',
      page: 'Cart & Checkout',
      parentId: 'ec_cart_grid',
      componentId: 'ec_cart',
      props: { title: 'Shopping Cart', shopPage: 'Storefront' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.checkout_form',
      page: 'Cart & Checkout',
      parentId: 'ec_cart_grid',
      componentId: 'ec_checkout',
      props: { title: 'Shipping & Payment', ordersPage: 'Orders' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.store_navbar',
      page: 'Orders',
      componentId: 'ec_nav_4',
      props: { brandName: config.storeName, cartPage: 'Cart & Checkout', accountPage: 'Account' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.order_history',
      page: 'Orders',
      componentId: 'ec_orders',
      props: { title: 'Order History' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.store_navbar',
      page: 'Admin Panel',
      componentId: 'ec_nav_5',
      props: { brandName: config.storeName, cartPage: 'Cart & Checkout', accountPage: 'Account' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'auth.protected_section',
      page: 'Admin Panel',
      componentId: 'ec_admin_gate',
      props: {
        requiredRole: 'admin',
        lockedTitle: 'Merchant Admin Access Required',
        lockedMessage: 'Sign in on the Account page using admin@store.com / Admin1234!.',
        loginPage: 'Account',
      },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.admin_orders',
      page: 'Admin Panel',
      parentId: 'ec_admin_gate',
      componentId: 'ec_admin_ord_tbl',
      props: { title: 'Order Fulfillment Queue' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.coupon_bar',
      page: 'Admin Panel',
      parentId: 'ec_admin_gate',
      componentId: 'ec_admin_coupons',
      props: { title: 'Manage Promo Codes' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'data.crud_form',
      page: 'Admin Panel',
      parentId: 'ec_admin_gate',
      componentId: 'ec_admin_add_prod',
      props: { title: 'Add New Product', collectionId: 'products', submitLabel: 'Publish Product' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'ecom.store_navbar',
      page: 'Account',
      componentId: 'ec_nav_6',
      props: { brandName: config.storeName, cartPage: 'Cart & Checkout', accountPage: 'Account' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'auth.profile_bar',
      page: 'Account',
      componentId: 'ec_profile',
      props: { loginPage: 'Account', signedOutText: 'Sign in to track orders or manage store inventory' },
    },
    {
      operation: 'ADD_TEMPLATE',
      templateId: 'auth.login_form',
      page: 'Account',
      componentId: 'ec_login',
      props: {
        title: 'Account Sign In',
        subtitle: 'Customers & Store Admins',
        redirectPage: 'Storefront',
        enableDemoAccount: true,
        demoName: 'Store Admin',
        demoEmail: 'admin@store.com',
        demoPassword: 'Admin1234!',
        demoRole: 'admin',
      },
    },
  ]);
}

export const COMPLETE_PROJECT_TEMPLATES: CompleteProjectTemplateMeta[] = [
  {
    id: 'project.expense_manager',
    name: 'Expense Manager',
    description: 'Track expenses by category with live totals, pie & bar charts, CRUD form, search/filter, and CSV export.',
    icon: 'Wallet',
    build: (registry, customName) =>
      buildViaCommands(
        registry,
        customName || 'Expense Manager',
        'Personal & business expense tracker built with reusable TemplateForge blocks.',
        [
          { operation: 'CREATE_APP', name: customName || 'Expense Manager' },
          { operation: 'SET_THEME', mode: 'light', primaryColor: '#2563EB', currency: 'USD' },
          { operation: 'ENABLE_FEATURE', feature: 'local_storage' },
          { operation: 'ENABLE_FEATURE', feature: 'export.csv' },
          {
            operation: 'ADD_COLLECTION',
            id: 'expenses',
            name: 'Expenses',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'title', label: 'Title', type: 'string', required: true },
              { name: 'amount', label: 'Amount', type: 'number', required: true, min: 0.01 },
              { name: 'category', label: 'Category', type: 'select', required: true, options: ['Food', 'Transport', 'Utilities', 'Office', 'Health', 'Other'] },
              { name: 'date', label: 'Date', type: 'date', required: true },
            ],
            seedData: [
              { id: 'exp_1', title: 'Team Lunch', amount: 48.5, category: 'Food', date: '2026-11-18' },
              { id: 'exp_2', title: 'Metro Pass', amount: 32, category: 'Transport', date: '2026-11-19' },
              { id: 'exp_3', title: 'Cloud Hosting', amount: 24, category: 'Utilities', date: '2026-11-20' },
              { id: 'exp_4', title: 'Printer Paper', amount: 18.75, category: 'Office', date: '2026-11-21' },
            ],
          },
          {
            operation: 'ADD_COLLECTION',
            id: 'categories',
            name: 'Categories',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'name', label: 'Name', type: 'string', required: true },
            ],
            seedData: [
              { id: 'cat_1', name: 'Food' },
              { id: 'cat_2', name: 'Transport' },
              { id: 'cat_3', name: 'Utilities' },
              { id: 'cat_4', name: 'Office' },
            ],
          },
          { operation: 'ADD_PAGE', name: 'Expenses', icon: 'Receipt' },
          { operation: 'ADD_PAGE', name: 'Settings & Backup', icon: 'Settings' },
          // Page 1: Dashboard
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Dashboard', componentId: 'exp_header', props: { title: customName || 'Expense Manager', subtitle: 'Local-first spending tracker', showPages: true } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Dashboard', componentId: 'exp_kpi_grid', props: { columns: 3, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'exp_kpi_grid', componentId: 'exp_total_card', props: { title: 'Total Spending', collectionId: 'expenses', field: 'amount', aggregation: 'sum', format: 'currency', icon: 'DollarSign', accentColor: '#2563EB' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'exp_kpi_grid', componentId: 'exp_avg_card', props: { title: 'Average Expense', collectionId: 'expenses', field: 'amount', aggregation: 'avg', format: 'currency', icon: 'TrendingUp', accentColor: '#0EA5E9' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'exp_kpi_grid', componentId: 'exp_count_card', props: { title: 'Total Entries', collectionId: 'expenses', field: 'amount', aggregation: 'count', format: 'integer', icon: 'ListChecks', accentColor: '#10B981' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Dashboard', componentId: 'exp_chart_grid', props: { columns: 2, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'chart.pie', page: 'Dashboard', parentId: 'exp_chart_grid', componentId: 'exp_pie', props: { title: 'Expenses by Category', collectionId: 'expenses', groupByField: 'category', valueField: 'amount' } },
          { operation: 'ADD_TEMPLATE', templateId: 'chart.bar', page: 'Dashboard', parentId: 'exp_chart_grid', componentId: 'exp_bar', props: { title: 'Category Totals', collectionId: 'expenses', groupByField: 'category', valueField: 'amount' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.expense_tracker', page: 'Dashboard', componentId: 'exp_quick_widget', props: { title: 'Quick Add Expense', collectionId: 'expenses' } },
          // Page 2: Expenses
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Expenses', componentId: 'exp_p2_header', props: { title: customName || 'Expense Manager', subtitle: 'Manage & export records', showPages: true } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.crud_form', page: 'Expenses', componentId: 'exp_form', props: { title: 'Add Expense', collectionId: 'expenses', submitLabel: 'Save Expense' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.row', page: 'Expenses', componentId: 'exp_toolbar', props: { gap: 12, justify: 'between', align: 'center' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.search', page: 'Expenses', parentId: 'exp_toolbar', componentId: 'exp_search', props: { collectionId: 'expenses', placeholder: 'Search expenses...' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.filter', page: 'Expenses', parentId: 'exp_toolbar', componentId: 'exp_filter', props: { collectionId: 'expenses', field: 'category', allLabel: 'All Categories' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.csv_export', page: 'Expenses', parentId: 'exp_toolbar', componentId: 'exp_csv_export', props: { label: 'Export Expenses CSV', collectionId: 'expenses', filename: 'expenses.csv' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.table', page: 'Expenses', componentId: 'exp_table', props: { title: 'All Expenses', collectionId: 'expenses', pageSize: 10, allowDelete: true } },
          // Page 3: Settings & Backup
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Settings & Backup', componentId: 'exp_p3_header', props: { title: customName || 'Expense Manager', subtitle: 'Backup & Categories', showPages: true } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.category_manager', page: 'Settings & Backup', componentId: 'exp_cat_mgr', props: { title: 'Manage Categories', collectionId: 'categories' } },
          { operation: 'ADD_TEMPLATE', templateId: 'device.local_storage', page: 'Settings & Backup', componentId: 'exp_local_info', props: { label: 'Expense data is stored safely offline on your device.' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.row', page: 'Settings & Backup', componentId: 'exp_backup_row', props: { gap: 12 } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.backup', page: 'Settings & Backup', parentId: 'exp_backup_row', componentId: 'exp_backup_btn' },
          { operation: 'ADD_TEMPLATE', templateId: 'data.restore', page: 'Settings & Backup', parentId: 'exp_backup_row', componentId: 'exp_restore_btn' },
          { operation: 'ADD_TEMPLATE', templateId: 'data.csv_import', page: 'Settings & Backup', parentId: 'exp_backup_row', componentId: 'exp_import_btn', props: { collectionId: 'expenses' } },
        ],
      ),
  },
  {
    id: 'project.inventory_manager',
    name: 'Inventory Manager',
    description: 'Manage product stock, low-stock alerts, SKUs, and inventory valuation.',
    icon: 'Package',
    build: (registry, customName) =>
      buildViaCommands(
        registry,
        customName || 'Inventory Manager',
        'Local-first stock & product catalog manager.',
        [
          { operation: 'CREATE_APP', name: customName || 'Inventory Manager' },
          { operation: 'SET_THEME', mode: 'light', primaryColor: '#0F766E', currency: 'USD' },
          { operation: 'ENABLE_FEATURE', feature: 'local_storage' },
          { operation: 'ENABLE_FEATURE', feature: 'export.csv' },
          {
            operation: 'ADD_COLLECTION',
            id: 'products',
            name: 'Products',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'sku', label: 'SKU', type: 'string', required: true },
              { name: 'name', label: 'Product Name', type: 'string', required: true },
              { name: 'category', label: 'Category', type: 'select', options: ['Electronics', 'Furniture', 'Supplies', 'Apparel'] },
              { name: 'quantity', label: 'Stock Qty', type: 'number', required: true, min: 0 },
              { name: 'price', label: 'Unit Price', type: 'number', required: true, min: 0 },
            ],
            seedData: [
              { id: 'p_1', sku: 'SKU-101', name: 'Wireless Mouse', category: 'Electronics', quantity: 24, price: 29.99 },
              { id: 'p_2', sku: 'SKU-102', name: 'Standing Desk', category: 'Furniture', quantity: 3, price: 399 },
              { id: 'p_3', sku: 'SKU-103', name: 'USB-C Hub', category: 'Electronics', quantity: 14, price: 45 },
            ],
          },
          { operation: 'ADD_PAGE', name: 'Inventory', icon: 'Boxes' },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Dashboard', componentId: 'inv_hdr', props: { title: customName || 'Inventory Manager', subtitle: 'Stock overview & valuation' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Dashboard', componentId: 'inv_grid', props: { columns: 3, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'inv_grid', componentId: 'inv_skus', props: { title: 'Total SKUs', collectionId: 'products', field: 'quantity', aggregation: 'count', format: 'integer', icon: 'Package', accentColor: '#0F766E' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'inv_grid', componentId: 'inv_units', props: { title: 'Units in Stock', collectionId: 'products', field: 'quantity', aggregation: 'sum', format: 'integer', icon: 'Layers', accentColor: '#2563EB' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'inv_grid', componentId: 'inv_avg_price', props: { title: 'Avg Unit Price', collectionId: 'products', field: 'price', aggregation: 'avg', format: 'currency', icon: 'Tag', accentColor: '#F59E0B' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.inventory_list', page: 'Dashboard', componentId: 'inv_stock_list', props: { title: 'Quick Stock Adjust', collectionId: 'products', lowStockThreshold: 5 } },
          { operation: 'ADD_TEMPLATE', templateId: 'chart.bar', page: 'Dashboard', componentId: 'inv_chart', props: { title: 'Stock by Category', collectionId: 'products', groupByField: 'category', valueField: 'quantity' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Inventory', componentId: 'inv_p2_hdr', props: { title: customName || 'Inventory Manager', subtitle: 'Add & export products' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.crud_form', page: 'Inventory', componentId: 'inv_form', props: { title: 'Add Product', collectionId: 'products', submitLabel: 'Save Product' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.row', page: 'Inventory', componentId: 'inv_tools', props: { gap: 12 } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.search', page: 'Inventory', parentId: 'inv_tools', componentId: 'inv_search', props: { collectionId: 'products' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.filter', page: 'Inventory', parentId: 'inv_tools', componentId: 'inv_filter', props: { collectionId: 'products', field: 'category' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.csv_export', page: 'Inventory', parentId: 'inv_tools', componentId: 'inv_export', props: { label: 'Export Inventory CSV', collectionId: 'products', filename: 'inventory.csv' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.table', page: 'Inventory', componentId: 'inv_table', props: { title: 'Product Catalog', collectionId: 'products' } },
        ],
      ),
  },
  {
    id: 'project.todo_manager',
    name: 'Task Manager',
    description: 'Organize tasks with completion progress bar, priorities, and filters.',
    icon: 'CheckSquare',
    build: (registry, customName) =>
      buildViaCommands(
        registry,
        customName || 'Task Manager',
        'Productivity task list built with TemplateForge reusable blocks.',
        [
          { operation: 'CREATE_APP', name: customName || 'Task Manager' },
          { operation: 'SET_THEME', mode: 'light', primaryColor: '#4F46E5', currency: 'USD' },
          {
            operation: 'ADD_COLLECTION',
            id: 'tasks',
            name: 'Tasks',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'title', label: 'Task Title', type: 'string', required: true },
              { name: 'priority', label: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'] },
              { name: 'dueDate', label: 'Due Date', type: 'date' },
              { name: 'completed', label: 'Completed', type: 'boolean' },
            ],
            seedData: [
              { id: 't_1', title: 'Review Q4 budget sheet', priority: 'High', dueDate: '2026-11-23', completed: true },
              { id: 't_2', title: 'Prepare client proposal', priority: 'High', dueDate: '2026-11-24', completed: false },
              { id: 't_3', title: 'Order office supplies', priority: 'Low', dueDate: '2026-11-26', completed: false },
            ],
          },
          { operation: 'ADD_PAGE', name: 'All Tasks', icon: 'ListTodo' },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Dashboard', componentId: 'todo_hdr', props: { title: customName || 'Task Manager', subtitle: 'Stay focused & organized' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ui.progress_bar', page: 'Dashboard', componentId: 'todo_prog', props: { label: 'Overall Task Completion', collectionId: 'tasks', booleanField: 'completed' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.task_tracker', page: 'Dashboard', componentId: 'todo_tracker', props: { title: 'Active Checklist', collectionId: 'tasks' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.crud_form', page: 'Dashboard', componentId: 'todo_form', props: { title: 'New Task', collectionId: 'tasks', submitLabel: 'Add Task' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'All Tasks', componentId: 'todo_p2_hdr', props: { title: customName || 'Task Manager', subtitle: 'Filter & export tasks' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.row', page: 'All Tasks', componentId: 'todo_bar', props: { gap: 12 } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.search', page: 'All Tasks', parentId: 'todo_bar', componentId: 'todo_search', props: { collectionId: 'tasks' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.filter', page: 'All Tasks', parentId: 'todo_bar', componentId: 'todo_filter', props: { collectionId: 'tasks', field: 'priority', allLabel: 'All Priorities' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.csv_export', page: 'All Tasks', parentId: 'todo_bar', componentId: 'todo_csv', props: { collectionId: 'tasks', filename: 'tasks.csv' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.table', page: 'All Tasks', componentId: 'todo_table', props: { title: 'Task Table', collectionId: 'tasks' } },
        ],
      ),
  },
  {
    id: 'project.customer_manager',
    name: 'Customer Manager',
    description: 'Simple CRM directory with contact cards, lead status filter, and CSV export.',
    icon: 'Users',
    build: (registry, customName) =>
      buildViaCommands(
        registry,
        customName || 'Customer Manager',
        'Customer directory & lightweight CRM.',
        [
          { operation: 'CREATE_APP', name: customName || 'Customer Manager' },
          { operation: 'SET_THEME', mode: 'light', primaryColor: '#0284C7', currency: 'USD' },
          {
            operation: 'ADD_COLLECTION',
            id: 'customers',
            name: 'Customers',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'name', label: 'Full Name', type: 'string', required: true },
              { name: 'email', label: 'Email', type: 'string', required: true },
              { name: 'phone', label: 'Phone', type: 'string' },
              { name: 'status', label: 'Status', type: 'select', options: ['Active', 'Lead', 'VIP', 'Inactive'] },
            ],
            seedData: [
              { id: 'c_1', name: 'Alice Nguyen', email: 'alice@example.com', phone: '555-0101', status: 'VIP' },
              { id: 'c_2', name: 'David Tran', email: 'david@example.com', phone: '555-0142', status: 'Active' },
              { id: 'c_3', name: 'Sofia Patel', email: 'sofia@example.com', phone: '555-0188', status: 'Lead' },
            ],
          },
          { operation: 'ADD_PAGE', name: 'Add Customer', icon: 'UserPlus' },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Dashboard', componentId: 'crm_hdr', props: { title: customName || 'Customer Manager', subtitle: 'Contacts & relationships' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', componentId: 'crm_count', props: { title: 'Total Customers', collectionId: 'customers', field: 'name', aggregation: 'count', format: 'integer', icon: 'Users', accentColor: '#0284C7' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.row', page: 'Dashboard', componentId: 'crm_bar', props: { gap: 12 } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.search', page: 'Dashboard', parentId: 'crm_bar', componentId: 'crm_search', props: { collectionId: 'customers', placeholder: 'Search customers...' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.filter', page: 'Dashboard', parentId: 'crm_bar', componentId: 'crm_filter', props: { collectionId: 'customers', field: 'status', allLabel: 'All Statuses' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.csv_export', page: 'Dashboard', parentId: 'crm_bar', componentId: 'crm_csv', props: { collectionId: 'customers', filename: 'customers.csv' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.customer_info', page: 'Dashboard', componentId: 'crm_cards', props: { collectionId: 'customers' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Add Customer', componentId: 'crm_p2_hdr', props: { title: customName || 'Customer Manager', subtitle: 'Register new customer' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.crud_form', page: 'Add Customer', componentId: 'crm_form', props: { title: 'New Customer', collectionId: 'customers', submitLabel: 'Save Customer' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.table', page: 'Add Customer', componentId: 'crm_table', props: { title: 'Customer Table', collectionId: 'customers' } },
        ],
      ),
  },
  {
    id: 'project.personal_finance',
    name: 'Personal Finance Dashboard',
    description: 'Track income, expenses, category allocation, and full transaction ledger.',
    icon: 'PiggyBank',
    build: (registry, customName) =>
      buildViaCommands(
        registry,
        customName || 'Personal Finance Dashboard',
        'Income, expenses, and cashflow analytics.',
        [
          { operation: 'CREATE_APP', name: customName || 'Personal Finance Dashboard' },
          { operation: 'SET_THEME', mode: 'light', primaryColor: '#2563EB', currency: 'USD' },
          {
            operation: 'ADD_COLLECTION',
            id: 'incomes',
            name: 'Income',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'title', label: 'Source', type: 'string', required: true },
              { name: 'amount', label: 'Amount', type: 'number', required: true, min: 0 },
              { name: 'category', label: 'Category', type: 'select', options: ['Salary', 'Freelance', 'Investments', 'Other'] },
              { name: 'date', label: 'Date', type: 'date' },
            ],
            seedData: [
              { id: 'inc_1', title: 'Monthly Salary', amount: 3400, category: 'Salary', date: '2026-11-01' },
              { id: 'inc_2', title: 'Design Consulting', amount: 650, category: 'Freelance', date: '2026-11-12' },
            ],
          },
          {
            operation: 'ADD_COLLECTION',
            id: 'expenses',
            name: 'Expenses',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'title', label: 'Expense', type: 'string', required: true },
              { name: 'amount', label: 'Amount', type: 'number', required: true, min: 0 },
              { name: 'category', label: 'Category', type: 'select', options: ['Housing', 'Food', 'Transport', 'Savings', 'Other'] },
              { name: 'date', label: 'Date', type: 'date' },
            ],
            seedData: [
              { id: 'f_exp_1', title: 'Apartment Rent', amount: 1200, category: 'Housing', date: '2026-11-02' },
              { id: 'f_exp_2', title: 'Groceries', amount: 210, category: 'Food', date: '2026-11-10' },
              { id: 'f_exp_3', title: 'Commute Card', amount: 60, category: 'Transport', date: '2026-11-14' },
            ],
          },
          { operation: 'ADD_PAGE', name: 'Income & Expenses', icon: 'ArrowUpDown' },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Dashboard', componentId: 'fin_hdr', props: { title: customName || 'Personal Finance Dashboard', subtitle: 'Monthly cashflow summary' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Dashboard', componentId: 'fin_grid', props: { columns: 2, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'fin_grid', componentId: 'fin_inc_card', props: { title: 'Total Income', collectionId: 'incomes', field: 'amount', aggregation: 'sum', format: 'currency', icon: 'TrendingUp', accentColor: '#10B981' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', parentId: 'fin_grid', componentId: 'fin_exp_card', props: { title: 'Total Expenses', collectionId: 'expenses', field: 'amount', aggregation: 'sum', format: 'currency', icon: 'TrendingDown', accentColor: '#EF4444' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Dashboard', componentId: 'fin_charts', props: { columns: 2, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'chart.pie', page: 'Dashboard', parentId: 'fin_charts', componentId: 'fin_pie', props: { title: 'Expense Allocation', collectionId: 'expenses', groupByField: 'category', valueField: 'amount' } },
          { operation: 'ADD_TEMPLATE', templateId: 'chart.line', page: 'Dashboard', parentId: 'fin_charts', componentId: 'fin_line', props: { title: 'Spending Timeline', collectionId: 'expenses', groupByField: 'date', valueField: 'amount' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.header', page: 'Income & Expenses', componentId: 'fin_p2_hdr', props: { title: customName || 'Personal Finance Dashboard', subtitle: 'Record income & expenses' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Income & Expenses', componentId: 'fin_trackers', props: { columns: 2, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.income_tracker', page: 'Income & Expenses', parentId: 'fin_trackers', componentId: 'fin_inc_trk', props: { collectionId: 'incomes' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.expense_tracker', page: 'Income & Expenses', parentId: 'fin_trackers', componentId: 'fin_exp_trk', props: { collectionId: 'expenses' } },
        ],
      ),
  },
  {
    id: 'project.ecommerce_store',
    name: 'Full-Stack E-Commerce Store',
    description: 'Complete online store with product catalog, detail view, cart, promo coupons, checkout, order history, customer accounts & protected Admin Panel.',
    icon: 'ShoppingBag',
    build: (registry, customName) =>
      buildViaCommands(
        registry,
        customName || 'NovaStore E-Commerce',
        'Full-stack storefront, cart, checkout, orders, coupons, and merchant admin dashboard.',
        [
          { operation: 'CREATE_APP', name: customName || 'NovaStore E-Commerce' },
          { operation: 'SET_THEME', mode: 'light', primaryColor: '#2563EB', currency: 'USD' },
          { operation: 'ENABLE_FEATURE', feature: 'local_storage' },
          { operation: 'ENABLE_FEATURE', feature: 'export.csv' },
          {
            operation: 'ADD_COLLECTION',
            id: 'products',
            name: 'Products',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'sku', label: 'SKU', type: 'string', required: true },
              { name: 'name', label: 'Product Name', type: 'string', required: true },
              { name: 'category', label: 'Category', type: 'select', options: ['Electronics', 'Workspace', 'Apparel', 'Accessories'] },
              { name: 'price', label: 'Price', type: 'number', required: true, min: 0.01 },
              { name: 'stock', label: 'Stock', type: 'number', required: true, min: 0 },
              { name: 'description', label: 'Description', type: 'string' },
            ],
            seedData: [
              { id: 'prod_1', sku: 'NS-101', name: 'Studio Wireless Headphones', category: 'Electronics', price: 149, stock: 18, description: 'Active noise cancellation with 40-hour battery life.' },
              { id: 'prod_2', sku: 'NS-102', name: 'Ergonomic Mechanical Keyboard', category: 'Workspace', price: 119, stock: 12, description: 'Hot-swappable tactile switches with aluminum frame.' },
              { id: 'prod_3', sku: 'NS-103', name: 'Minimalist Laptop Sleeve', category: 'Accessories', price: 39, stock: 30, description: 'Water-resistant recycled fabric sleeve for 14-16 inch laptops.' },
              { id: 'prod_4', sku: 'NS-104', name: 'USB-C 8-in-1 Hub', category: 'Electronics', price: 59, stock: 24, description: '4K HDMI, Gigabit Ethernet, and 100W PD charging.' },
              { id: 'prod_5', sku: 'NS-105', name: 'Merino Crewneck Sweater', category: 'Apparel', price: 89, stock: 9, description: 'Breathable everyday merino knit in slate navy.' },
              { id: 'prod_6', sku: 'NS-106', name: 'Desk Ambient Light Bar', category: 'Workspace', price: 65, stock: 15, description: 'Asymmetric glare-free monitor light with rotary dimmer.' },
            ],
          },
          {
            operation: 'ADD_COLLECTION',
            id: 'coupons',
            name: 'Coupons',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'code', label: 'Code', type: 'string', required: true },
              { name: 'type', label: 'Type', type: 'select', options: ['percent', 'fixed'] },
              { name: 'value', label: 'Value', type: 'number', required: true },
              { name: 'minOrder', label: 'Min Order', type: 'number' },
              { name: 'active', label: 'Active', type: 'boolean' },
            ],
            seedData: [
              { id: 'cpn_1', code: 'SAVE10', type: 'percent', value: 10, minOrder: 20, active: true },
              { id: 'cpn_2', code: 'WELCOME15', type: 'fixed', value: 15, minOrder: 100, active: true },
            ],
          },
          {
            operation: 'ADD_COLLECTION',
            id: 'orders',
            name: 'Orders',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'orderNumber', label: 'Order #', type: 'string', required: true },
              { name: 'customerName', label: 'Customer', type: 'string', required: true },
              { name: 'customerEmail', label: 'Email', type: 'string', required: true },
              { name: 'shippingAddress', label: 'Address', type: 'string', required: true },
              { name: 'itemsSummary', label: 'Items', type: 'string' },
              { name: 'total', label: 'Total', type: 'number', required: true },
              { name: 'status', label: 'Status', type: 'select', options: ['Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled'] },
              { name: 'createdAt', label: 'Date', type: 'date' },
            ],
            seedData: [
              { id: 'ord_seed_1', orderNumber: 'ORD-1001', customerName: 'Mia Chen', customerEmail: 'mia@example.com', shippingAddress: '450 Pine St, Seattle', itemsSummary: '1x Studio Wireless Headphones', total: 160.92, status: 'Shipped', createdAt: '2026-11-20' },
              { id: 'ord_seed_2', orderNumber: 'ORD-1002', customerName: 'Liam Novak', customerEmail: 'liam@example.com', shippingAddress: '88 Oak Ave, Austin', itemsSummary: '2x Minimalist Laptop Sleeve', total: 94.24, status: 'Processing', createdAt: '2026-11-21' },
            ],
          },
          {
            operation: 'ADD_COLLECTION',
            id: 'reviews',
            name: 'Reviews',
            fields: [
              { name: 'id', label: 'ID', type: 'string' },
              { name: 'productId', label: 'Product ID', type: 'string' },
              { name: 'author', label: 'Author', type: 'string', required: true },
              { name: 'rating', label: 'Rating', type: 'number', required: true, min: 1, max: 5 },
              { name: 'comment', label: 'Comment', type: 'string', required: true },
              { name: 'createdAt', label: 'Date', type: 'date' },
            ],
            seedData: [
              { id: 'rev_1', productId: 'prod_1', author: 'Mia Chen', rating: 5, comment: 'Crisp audio and super comfortable for long work sessions.', createdAt: '2026-11-20' },
              { id: 'rev_2', productId: 'prod_2', author: 'Alex Rivera', rating: 5, comment: 'Solid aluminum chassis and snappy switches.', createdAt: '2026-11-21' },
            ],
          },
          { operation: 'RENAME_PAGE', page: 'Dashboard', newName: 'Storefront' },
          { operation: 'ADD_PAGE', name: 'Product Details', icon: 'Tag' },
          { operation: 'ADD_PAGE', name: 'Cart & Checkout', icon: 'ShoppingCart' },
          { operation: 'ADD_PAGE', name: 'Orders', icon: 'PackageCheck' },
          { operation: 'ADD_PAGE', name: 'Admin Panel', icon: 'Shield' },
          { operation: 'ADD_PAGE', name: 'Account', icon: 'User' },
          // Page 1: Storefront
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.store_navbar', page: 'Storefront', componentId: 'ec_nav_1', props: { brandName: customName || 'NovaStore', cartPage: 'Cart & Checkout', accountPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.hero_banner', page: 'Storefront', componentId: 'ec_hero', props: { badge: 'New Season Drop', headline: 'Modern Essentials & Workspace Tech', subtitle: 'Free shipping over $100. Full-stack SQLite API + local offline fallback ready.', promoHint: 'Code: SAVE10 (10% off)', ctaLabel: 'View Cart', ctaPage: 'Cart & Checkout' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.product_catalog', page: 'Storefront', componentId: 'ec_catalog', props: { title: 'Shop All Products', detailPage: 'Product Details', columns: 3 } },
          // Page 2: Product Details
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.store_navbar', page: 'Product Details', componentId: 'ec_nav_2', props: { brandName: customName || 'NovaStore', cartPage: 'Cart & Checkout', accountPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.product_detail', page: 'Product Details', componentId: 'ec_detail', props: { checkoutPage: 'Cart & Checkout', catalogPage: 'Storefront' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.product_reviews', page: 'Product Details', componentId: 'ec_reviews', props: { title: 'Verified Customer Reviews' } },
          // Page 3: Cart & Checkout
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.store_navbar', page: 'Cart & Checkout', componentId: 'ec_nav_3', props: { brandName: customName || 'NovaStore', cartPage: 'Cart & Checkout', accountPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Cart & Checkout', componentId: 'ec_cart_grid', props: { columns: 2, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.cart_panel', page: 'Cart & Checkout', parentId: 'ec_cart_grid', componentId: 'ec_cart', props: { title: 'Shopping Cart', shopPage: 'Storefront' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.checkout_form', page: 'Cart & Checkout', parentId: 'ec_cart_grid', componentId: 'ec_checkout', props: { title: 'Shipping & Payment', ordersPage: 'Orders' } },
          // Page 4: Orders
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.store_navbar', page: 'Orders', componentId: 'ec_nav_4', props: { brandName: customName || 'NovaStore', cartPage: 'Cart & Checkout', accountPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.order_history', page: 'Orders', componentId: 'ec_orders', props: { title: 'Order History' } },
          // Page 5: Admin Panel (role-protected)
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.store_navbar', page: 'Admin Panel', componentId: 'ec_nav_5', props: { brandName: customName || 'NovaStore', cartPage: 'Cart & Checkout', accountPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'auth.protected_section', page: 'Admin Panel', componentId: 'ec_admin_gate', props: { requiredRole: 'admin', lockedTitle: 'Merchant Admin Access Required', lockedMessage: 'Sign in on the Account page using the admin demo account (admin@store.com / Admin1234!).', loginPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'layout.grid', page: 'Admin Panel', parentId: 'ec_admin_gate', componentId: 'ec_admin_kpis', props: { columns: 3, gap: 16 } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Admin Panel', parentId: 'ec_admin_kpis', componentId: 'ec_rev_card', props: { title: 'Gross Revenue', collectionId: 'orders', field: 'total', aggregation: 'sum', format: 'currency', icon: 'DollarSign', accentColor: '#2563EB' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Admin Panel', parentId: 'ec_admin_kpis', componentId: 'ec_ord_cnt', props: { title: 'Total Orders', collectionId: 'orders', field: 'total', aggregation: 'count', format: 'integer', icon: 'ShoppingBag', accentColor: '#10B981' } },
          { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Admin Panel', parentId: 'ec_admin_kpis', componentId: 'ec_prod_cnt', props: { title: 'Catalog SKUs', collectionId: 'products', field: 'stock', aggregation: 'count', format: 'integer', icon: 'Package', accentColor: '#F59E0B' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.admin_orders', page: 'Admin Panel', parentId: 'ec_admin_gate', componentId: 'ec_admin_ord_tbl', props: { title: 'Order Fulfillment Queue' } },
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.coupon_bar', page: 'Admin Panel', parentId: 'ec_admin_gate', componentId: 'ec_admin_coupons', props: { title: 'Manage Promo Codes' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.crud_form', page: 'Admin Panel', parentId: 'ec_admin_gate', componentId: 'ec_admin_add_prod', props: { title: 'Add New Product', collectionId: 'products', submitLabel: 'Publish Product' } },
          { operation: 'ADD_TEMPLATE', templateId: 'data.csv_export', page: 'Admin Panel', parentId: 'ec_admin_gate', componentId: 'ec_admin_export', props: { label: 'Export Orders CSV', collectionId: 'orders', filename: 'orders.csv' } },
          // Page 6: Account
          { operation: 'ADD_TEMPLATE', templateId: 'ecom.store_navbar', page: 'Account', componentId: 'ec_nav_6', props: { brandName: customName || 'NovaStore', cartPage: 'Cart & Checkout', accountPage: 'Account' } },
          { operation: 'ADD_TEMPLATE', templateId: 'auth.profile_bar', page: 'Account', componentId: 'ec_profile', props: { loginPage: 'Account', signedOutText: 'Sign in to track orders or manage store inventory' } },
          { operation: 'ADD_TEMPLATE', templateId: 'auth.login_form', page: 'Account', componentId: 'ec_login', props: { title: 'Account Sign In', subtitle: 'Customers & Store Admins', redirectPage: 'Storefront', enableDemoAccount: true, demoName: 'Store Admin', demoEmail: 'admin@store.com', demoPassword: 'Admin1234!', demoRole: 'admin' } },
          { operation: 'ADD_TEMPLATE', templateId: 'auth.register_form', page: 'Account', componentId: 'ec_register', props: { title: 'Create Account', redirectPage: 'Storefront' } },
        ],
      ),
  },
  {
    id: 'project.clothing_store',
    name: 'Clothing & Fashion Store',
    description: 'Apparel & fashion e-commerce store with Size, Color, and Material product attributes, lookbook hero, cart, and COD/Card checkout.',
    icon: 'Shirt',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'VogueThread Apparel',
        description: 'Contemporary clothing & fashion storefront with size/color/material variants.',
        primaryColor: '#18181b',
        heroBadge: 'Autumn / Winter Lookbook',
        heroHeadline: 'Timeless Tailoring & Everyday Comfort',
        heroSubtitle: 'Sustainable fabrics crafted for modern wardrobes. Free express shipping over $100.',
        categories: ['Outerwear', 'Tops', 'Denim', 'Footwear'],
        extraFields: [
          { name: 'size', label: 'Size', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL'] },
          { name: 'color', label: 'Color', type: 'string' },
          { name: 'material', label: 'Material', type: 'string' },
        ],
        products: [
          { id: 'cl_1', sku: 'VT-101', name: 'Merino Wool Overcoat', category: 'Outerwear', price: 189, stock: 12, size: 'L', color: 'Charcoal', material: '100% Merino Wool', description: 'Tailored double-breasted wool coat.' },
          { id: 'cl_2', sku: 'VT-102', name: 'Organic Cotton Oxford Shirt', category: 'Tops', price: 68, stock: 25, size: 'M', color: 'Sky Blue', material: 'Organic Cotton', description: 'Crisp breathable everyday button-down.' },
          { id: 'cl_3', sku: 'VT-103', name: 'Selvedge Tapered Denim', category: 'Denim', price: 125, stock: 16, size: 'M', color: 'Raw Indigo', material: '14oz Japanese Denim', description: 'Classic mid-rise tapered selvedge jeans.' },
        ],
      }),
  },
  {
    id: 'project.electronics_store',
    name: 'Electronics Store',
    description: 'Tech & gadget store with Brand, Model, and Warranty attributes, specification views, and inventory management.',
    icon: 'Cpu',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'CircuitPulse Electronics',
        description: 'Consumer electronics store with brand, model, and warranty coverage.',
        primaryColor: '#2563EB',
        heroBadge: 'Pro Tech Deals',
        heroHeadline: 'Next-Gen Audio, Computing & Smart Devices',
        heroSubtitle: 'Authorized dealer with 2-year warranty and instant stock verification.',
        categories: ['Audio', 'Laptops', 'Accessories', 'Monitors'],
        extraFields: [
          { name: 'brand', label: 'Brand', type: 'string' },
          { name: 'model', label: 'Model', type: 'string' },
          { name: 'warranty', label: 'Warranty', type: 'string' },
        ],
        products: [
          { id: 'el_1', sku: 'CP-201', name: 'ANC Pro Wireless Headphones', category: 'Audio', price: 249, stock: 15, brand: 'AcoustiX', model: 'AX-900', warranty: '24 Months', description: 'Lossless spatial audio with 45-hour battery.' },
          { id: 'el_2', sku: 'CP-202', name: '4K UltraSharp 27" Monitor', category: 'Monitors', price: 429, stock: 8, brand: 'ViewCore', model: 'VC-27U', warranty: '36 Months', description: '99% sRGB IPS panel with 90W USB-C hub.' },
          { id: 'el_3', sku: 'CP-203', name: 'GaN 140W Fast Charger', category: 'Accessories', price: 59, stock: 40, brand: 'VoltEdge', model: 'VE-140', warranty: '12 Months', description: '3-port USB-C PD 3.1 compact travel charger.' },
        ],
      }),
  },
  {
    id: 'project.bookstore',
    name: 'Online Bookstore',
    description: 'Independent bookstore with Author, Publisher, and ISBN attributes, reader reviews, and curated genres.',
    icon: 'BookOpen',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'PageTurner Books',
        description: 'Curated bookstore featuring author, publisher, and ISBN catalog attributes.',
        primaryColor: '#1E3A8A',
        heroBadge: 'Staff Picks',
        heroHeadline: 'Stories, Science & Timeless Classics',
        heroSubtitle: 'Independent bookstore shipping nationwide. Free bookmark with every order.',
        categories: ['Fiction', 'Technology', 'Business', 'Design'],
        extraFields: [
          { name: 'author', label: 'Author', type: 'string' },
          { name: 'publisher', label: 'Publisher', type: 'string' },
          { name: 'isbn', label: 'ISBN', type: 'string' },
        ],
        products: [
          { id: 'bk_1', sku: 'BK-301', name: 'pragmatic Systems Architecture', category: 'Technology', price: 42, stock: 22, author: 'Elena Vance', publisher: 'TechPress', isbn: '978-0-13-468599-1', description: 'Hands-on guide to resilient full-stack systems.' },
          { id: 'bk_2', sku: 'BK-302', name: 'The Glass Observatory', category: 'Fiction', price: 24, stock: 35, author: 'Marcus Sterling', publisher: 'Northwind House', isbn: '978-1-52-476313-8', description: 'Award-winning literary mystery.' },
          { id: 'bk_3', sku: 'BK-303', name: 'Design Systems That Scale', category: 'Design', price: 38, stock: 19, author: 'Hana Kim', publisher: 'Forma Books', isbn: '978-0-59-651774-8', description: 'Patterns for reusable UI component libraries.' },
        ],
      }),
  },
  {
    id: 'project.grocery_store',
    name: 'Grocery & Mini Supermarket',
    description: 'Local grocery and fresh produce store with Unit Weight and Organic status.',
    icon: 'Apple',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'GreenBasket Market',
        description: 'Fresh organic produce, pantry staples, and same-day local delivery.',
        primaryColor: '#059669',
        heroBadge: 'Farm Fresh Daily',
        heroHeadline: 'Organic Produce & Pantry Essentials',
        heroSubtitle: 'Harvested locally and delivered straight to your kitchen door.',
        categories: ['Produce', 'Bakery', 'Pantry', 'Beverages'],
        extraFields: [
          { name: 'unitWeight', label: 'Unit / Weight', type: 'string' },
          { name: 'origin', label: 'Origin', type: 'string' },
        ],
        products: [
          { id: 'gr_1', sku: 'GB-401', name: 'Organic Hass Avocados (4-Pack)', category: 'Produce', price: 6.5, stock: 50, unitWeight: '600g', origin: 'Local Valley Farm', description: 'Creamy ripe certified organic avocados.' },
          { id: 'gr_2', sku: 'GB-402', name: 'Artisan Sourdough Loaf', category: 'Bakery', price: 7.25, stock: 24, unitWeight: '750g', origin: 'In-House Bakery', description: '36-hour naturally fermented country loaf.' },
          { id: 'gr_3', sku: 'GB-403', name: 'Cold-Pressed Extra Virgin Olive Oil', category: 'Pantry', price: 18.9, stock: 30, unitWeight: '500ml', origin: 'Mediterranean Grove', description: 'First cold press unfiltered olive oil.' },
        ],
      }),
  },
  {
    id: 'project.cosmetic_store',
    name: 'Cosmetic & Beauty Store',
    description: 'Skincare and beauty storefront with Skin Type and Volume attributes.',
    icon: 'Sparkles',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'Lumiere Botanicals',
        description: 'Clean skincare and botanical beauty essentials.',
        primaryColor: '#EC4899',
        heroBadge: 'Clean Beauty',
        heroHeadline: 'Radiant Skincare Powered by Botanicals',
        heroSubtitle: 'Cruelty-free, dermatologist-tested formulas for every skin type.',
        categories: ['Skincare', 'Serums', 'Cleansers', 'Suncare'],
        extraFields: [
          { name: 'skinType', label: 'Skin Type', type: 'string' },
          { name: 'volume', label: 'Volume', type: 'string' },
        ],
        products: [
          { id: 'cs_1', sku: 'LB-501', name: 'Vitamin C + Hyaluronic Glow Serum', category: 'Serums', price: 46, stock: 28, skinType: 'All Skin Types', volume: '30ml', description: 'Brightening antioxidant daily serum.' },
          { id: 'cs_2', sku: 'LB-502', name: 'Ceramide Barrier Repair Cream', category: 'Skincare', price: 38, stock: 20, skinType: 'Dry / Sensitive', volume: '50ml', description: 'Deep hydration with 5 essential ceramides.' },
        ],
      }),
  },
  {
    id: 'project.furniture_store',
    name: 'Furniture & Home Decor Store',
    description: 'Home living & furniture shop with Dimensions, Material, and Room category.',
    icon: 'Armchair',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'Oak & Hearth Living',
        description: 'Handcrafted solid wood furniture and minimalist home decor.',
        primaryColor: '#B45309',
        heroBadge: 'Interior Collection',
        heroHeadline: 'Crafted Spaces for Modern Living',
        heroSubtitle: 'Sustainable solid oak, walnut, and linen pieces built to last generations.',
        categories: ['Living Room', 'Office', 'Dining', 'Lighting'],
        extraFields: [
          { name: 'dimensions', label: 'Dimensions', type: 'string' },
          { name: 'material', label: 'Material', type: 'string' },
        ],
        products: [
          { id: 'fn_1', sku: 'OH-601', name: 'Nordic Solid Oak Dining Table', category: 'Dining', price: 690, stock: 5, dimensions: '180x90x75 cm', material: 'Solid White Oak', description: 'Seats 6 comfortably with chamfered edges.' },
          { id: 'fn_2', sku: 'OH-602', name: 'Boucle Lounge Accent Chair', category: 'Living Room', price: 340, stock: 9, dimensions: '78x82x74 cm', material: 'Walnut & Cream Boucle', description: 'Mid-century silhouette with plush seat cushion.' },
        ],
      }),
  },
  {
    id: 'project.food_store',
    name: 'Food & Restaurant Ordering Store',
    description: 'Online menu, combo meals, pickup/delivery checkout, and live kitchen order queue.',
    icon: 'Utensils',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'Bistro Ember Kitchen',
        description: 'Direct online food ordering with prep time and spice level info.',
        primaryColor: '#EA580C',
        heroBadge: 'Hot & Fresh Delivery',
        heroHeadline: 'Wood-Fired Artisanal Bowls & Pizzas',
        heroSubtitle: 'Order direct with zero commission fees. Ready in 25 minutes.',
        categories: ['Mains', 'Wood-Fired Pizza', 'Sides', 'Drinks'],
        extraFields: [
          { name: 'prepTime', label: 'Prep Time', type: 'string' },
          { name: 'dietary', label: 'Dietary Info', type: 'string' },
        ],
        products: [
          { id: 'fd_1', sku: 'BE-701', name: 'Truffle Mushroom Wood-Fired Pizza', category: 'Wood-Fired Pizza', price: 19.5, stock: 40, prepTime: '15 mins', dietary: 'Vegetarian', description: 'Wild mushrooms, fior di latte, and white truffle oil.' },
          { id: 'fd_2', sku: 'BE-702', name: 'Chargrilled Salmon Grain Bowl', category: 'Mains', price: 22, stock: 25, prepTime: '18 mins', dietary: 'Gluten-Free', description: 'Quinoa, avocado, edamame, and miso sesame glaze.' },
        ],
      }),
  },
  {
    id: 'project.handmade_store',
    name: 'Handmade & Craft Store',
    description: 'Artisan marketplace for ceramics, jewelry, and custom crafts.',
    icon: 'Palette',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'TerraCraft Studio',
        description: 'Small-batch handmade ceramics, textiles, and artisan gifts.',
        primaryColor: '#0D9488',
        heroBadge: 'Small-Batch Artisan',
        heroHeadline: 'Wheel-Thrown Ceramics & Woven Goods',
        heroSubtitle: 'Every piece is shaped and glazed by hand in our studio.',
        categories: ['Ceramics', 'Textiles', 'Candles', 'Jewelry'],
        extraFields: [
          { name: 'artisan', label: 'Maker / Studio', type: 'string' },
          { name: 'technique', label: 'Craft Technique', type: 'string' },
        ],
        products: [
          { id: 'hm_1', sku: 'TC-801', name: 'Speckled Stoneware Pour-Over Set', category: 'Ceramics', price: 54, stock: 11, artisan: 'Maya Lin', technique: 'Wheel-Thrown', description: 'Dishwasher-safe ceramic dripper and carafe.' },
          { id: 'hm_2', sku: 'TC-802', name: 'Hand-Loomed Linen Table Runner', category: 'Textiles', price: 48, stock: 14, artisan: 'Sora Weaver', technique: 'Hand-Loomed', description: 'Natural flax linen with fringed edges.' },
        ],
      }),
  },
  {
    id: 'project.digital_store',
    name: 'Digital Product Store',
    description: 'Sell digital templates, UI kits, e-books, and audio packs with instant license fulfillment.',
    icon: 'Download',
    build: (registry, customName) =>
      buildSpecializedEcommerceStore(registry, {
        storeName: customName || 'PixelVault Digital',
        description: 'Instant-download digital assets, design kits, and developer templates.',
        primaryColor: '#6366F1',
        mode: 'dark',
        heroBadge: 'Instant Download',
        heroHeadline: 'Premium UI Kits, Icons & Creator Assets',
        heroSubtitle: 'Commercial license included with lifetime updates.',
        categories: ['UI Kits', '3D Assets', 'Icon Packs', 'E-Books'],
        extraFields: [
          { name: 'fileFormat', label: 'File Format', type: 'string' },
          { name: 'licenseType', label: 'License', type: 'string' },
        ],
        products: [
          { id: 'dg_1', sku: 'PV-901', name: 'SaaS Dashboard Design System', category: 'UI Kits', price: 79, stock: 999, fileFormat: 'Figma + React TSX', licenseType: 'Commercial Unlimited', description: '400+ responsive components and dark mode tokens.' },
          { id: 'dg_2', sku: 'PV-902', name: '2,000 Vector Duotone Icons', category: 'Icon Packs', price: 39, stock: 999, fileFormat: 'SVG + Figma', licenseType: 'Commercial Unlimited', description: 'Pixel-aligned 24px grid icons across 32 categories.' },
        ],
      }),
  },
];

export function createCompleteProjectDefinitions(registry: TemplateRegistry<React.ReactNode>): Array<TemplateDefinition<React.ReactNode>> {
  return COMPLETE_PROJECT_TEMPLATES.map((meta) => ({
    manifest: {
      id: meta.id,
      name: meta.name,
      category: 'CompleteProject',
      description: meta.description,
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        appName: { type: 'string', label: 'Application Name', default: meta.name },
      },
    },
    buildProject: (name) => meta.build(registry, name),
    render: ({ instance }) =>
      React.createElement(
        'div',
        { className: 'border rounded-xl p-4 text-sm' },
        React.createElement(
          'div',
          { className: 'font-semibold' },
          String(instance.props.appName || meta.name),
        ),
        React.createElement('div', { className: 'text-xs opacity-70' }, meta.description),
      ),
  }));
}