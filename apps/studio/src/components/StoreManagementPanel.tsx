import { designNamespace, previewNamespace, resetPreviewStore } from '../utils/previewNamespace';
import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Package,
  Plus,
  RotateCcw,
  ShoppingBag,
  Tag,
  Trash2,
  TrendingUp,
  Upload,
  Users,
} from 'lucide-react';
import {
  CommerceEngine,
  DataEngine,
  fromMinorUnits,
  toMinorUnits,
  WebStorageAdapter,
} from '@templateforge/core';
import { formatCurrency } from '@templateforge/templates';
import { useStudioStore } from '../store/useStudioStore';
import { downloadTextFile } from '../utils/download';

type StoreAdminTab = 'analytics' | 'products' | 'orders' | 'customers' | 'promotions';

export const StoreManagementPanel: React.FC = () => {
  const { history, commitProjectUpdate, notify } = useStudioStore();
  const project = history.present;
  const [tab, setTab] = useState<StoreAdminTab>('products');
  const [refreshTick, setRefreshTick] = useState(0);

  // Operational data engine shares the LivePreview namespace so orders placed in Preview
  // and products managed in Store Management are 100% synchronized and survive layout edits.
  const { previewEngine, designEngine, commerce } = useMemo(() => {
    const namespace = previewNamespace(project);
    const storage = new WebStorageAdapter();
    const pEngine = new DataEngine({
      collections: project.collections,
      namespace,
      storage,
    });
    const dEngine = new DataEngine({
      collections: project.collections,
      namespace: designNamespace(project.id),
      storage,
    });
    const cEngine = new CommerceEngine({
      dataEngine: pEngine,
      namespace,
      storage,
    });
    return { previewEngine: pEngine, designEngine: dEngine, commerce: cEngine };
  }, [project.id, project.collections, refreshTick]);

  // Product form state
  const [prodSku, setProdSku] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodStock, setProdStock] = useState('10');
  const [prodVariant, setProdVariant] = useState('');
  const [prodDesc, setProdDesc] = useState('');

  // Coupon form state
  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'fixed'>('percent');
  const [couponValue, setCouponValue] = useState('10');
  const [couponMinOrder, setCouponMinOrder] = useState('0');

  const products = previewEngine.listRecords('products');
  const orders = previewEngine.listRecords('orders');
  const coupons = previewEngine.listRecords('coupons');
  const analytics = commerce.getStoreAnalytics();

  const bump = () => setRefreshTick((t) => t + 1);

  const syncProductSeed = (updatedProducts: Array<Record<string, unknown>>) => {
    commitProjectUpdate((draft) => {
      let col = draft.collections.find((c) => c.id === 'products');
      if (!col) {
        col = {
          id: 'products',
          name: 'Products',
          fields: [
            { name: 'id', label: 'ID', type: 'string' },
            { name: 'sku', label: 'SKU', type: 'string', required: true },
            { name: 'name', label: 'Product Name', type: 'string', required: true },
            { name: 'category', label: 'Category', type: 'string' },
            { name: 'price', label: 'Price', type: 'number', required: true },
            { name: 'stock', label: 'Stock', type: 'number', required: true },
            { name: 'description', label: 'Description', type: 'string' },
          ],
          seedData: [],
        };
        draft.collections.push(col);
      }
      col.seedData = updatedProducts;
    });
  };

  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = prodName.trim();
    if (!cleanName) return;
    const priceNum = fromMinorUnits(toMinorUnits(Number(prodPrice || 0)));
    const stockNum = Math.max(0, Math.floor(Number(prodStock || 0)));
    const newProd: Record<string, unknown> = {
      id: `prod_${Date.now().toString(36)}`,
      sku: prodSku.trim() || `SKU-${Date.now().toString(36).toUpperCase().slice(-4)}`,
      name: cleanName,
      category: prodCategory.trim() || 'General',
      price: priceNum,
      stock: stockNum,
      ...(prodVariant.trim() ? { variant: prodVariant.trim() } : {}),
      description: prodDesc.trim(),
    };
    previewEngine.createRecord('products', newProd);
    designEngine.createRecord('products', newProd);
    syncProductSeed(previewEngine.listRecords('products'));
    setProdSku('');
    setProdName('');
    setProdPrice('');
    setProdStock('10');
    setProdVariant('');
    setProdDesc('');
    bump();
    notify(`Added product "${cleanName}" to store catalog`, 'success');
  };

  const handleUpdateStockOrPrice = (
    productId: string,
    patch: { price?: number; stock?: number },
  ) => {
    previewEngine.updateRecord('products', productId, patch);
    designEngine.updateRecord('products', productId, patch);
    syncProductSeed(previewEngine.listRecords('products'));
    bump();
  };

  const handleDeleteProduct = (productId: string) => {
    previewEngine.deleteRecord('products', productId);
    designEngine.deleteRecord('products', productId);
    syncProductSeed(previewEngine.listRecords('products'));
    bump();
    notify('Removed product from catalog', 'info');
  };

  const handleResetPreviewStore = () => {
    resetPreviewStore(project);
    previewEngine.resetToSeed();
    commerce.reset();
    bump();
    notify('Reset preview store data for this project to sample records', 'info');
  };

  const handleUpdateOrderStatus = (orderId: string, status: string) => {
    commerce.updateOrderStatus(orderId, status);
    bump();
    notify(`Updated order status to ${status}`, 'success');
  };

  const handleAddCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponCode.trim().toUpperCase();
    if (!code) return;
    const rec = {
      id: `cpn_${Date.now().toString(36)}`,
      code,
      type: couponType,
      value: Number(couponValue || 10),
      minOrder: Number(couponMinOrder || 0),
      active: true,
    };
    previewEngine.createRecord('coupons', rec);
    designEngine.createRecord('coupons', rec);
    setCouponCode('');
    bump();
    notify(`Created promo code ${code}`, 'success');
  };

  const customers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; email: string; address: string; orderCount: number; totalSpentMinor: number }
    >();
    for (const o of orders) {
      const email = String(o.customerEmail || 'guest@example.com').toLowerCase();
      const existing = map.get(email) || {
        name: String(o.customerName || 'Guest'),
        email,
        address: String(o.shippingAddress || ''),
        orderCount: 0,
        totalSpentMinor: 0,
      };
      existing.orderCount += 1;
      if (String(o.status) !== 'Cancelled') {
        existing.totalSpentMinor += toMinorUnits(Number(o.total || 0));
      }
      map.set(email, existing);
    }
    return Array.from(map.values());
  }, [orders]);

  return (
    <div
      data-testid="store-management-panel"
      className="flex-1 overflow-y-auto bg-slate-950 p-4 sm:p-6"
    >
      <div className="max-w-6xl mx-auto flex flex-col gap-5">
        {/* Top Store Operations Header */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShoppingBag size={18} className="text-blue-400" />
              <h1 className="text-base font-bold text-white">
                Store Administration Dashboard — {project.name}
              </h1>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Manage products, variants, inventory, orders, customers, promotions, and analytics independently of website design changes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="store-export-products-csv"
              onClick={() => {
                const csv = previewEngine.exportCsv('products');
                downloadTextFile('store-products.csv', csv, 'text/csv');
                notify('Exported products CSV', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
            >
              <Download size={13} /> Export Products CSV
            </button>
            <button
              type="button"
              data-testid="store-export-orders-csv"
              onClick={() => {
                const csv = previewEngine.exportCsv('orders');
                downloadTextFile('store-orders.csv', csv, 'text/csv');
                notify('Exported orders CSV', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
            >
              <Download size={13} /> Export Orders CSV
            </button>
            <button
              type="button"
              data-testid="store-reset-preview-btn"
              onClick={handleResetPreviewStore}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset Preview Store
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer">
              <Upload size={13} /> Import Products CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const res = previewEngine.importCsv('products', await file.text());
                  syncProductSeed(previewEngine.listRecords('products'));
                  bump();
                  notify(`Imported ${res.imported} product(s) from CSV`, 'success');
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        {/* Always-Visible Revenue & Profit KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-400">Confirmed Revenue (Paid/Shipped)</div>
            <div
              data-testid="store-kpi-revenue"
              className="text-lg font-extrabold text-emerald-400 mt-1"
            >
              {formatCurrency(analytics.totalRevenue, project.theme)}
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-400">Pending Order Value (COD/Unpaid)</div>
            <div
              data-testid="store-kpi-pending"
              className="text-lg font-extrabold text-amber-400 mt-1"
            >
              {formatCurrency(analytics.pendingRevenue, project.theme)}
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-400">Estimated Net Profit (35%)</div>
            <div
              data-testid="store-kpi-profit"
              className="text-lg font-extrabold text-blue-400 mt-1"
            >
              {formatCurrency(analytics.estimatedProfit, project.theme)}
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-400">Total Orders</div>
            <div data-testid="store-kpi-orders" className="text-lg font-extrabold text-white mt-1">
              {analytics.totalOrders} ({analytics.paidOrders} paid)
            </div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-400">Catalog SKUs / Low Stock</div>
            <div data-testid="store-kpi-skus" className="text-lg font-extrabold text-white mt-1">
              {products.length} SKUs ·{' '}
              <span className={analytics.lowStockProducts > 0 ? 'text-rose-400' : 'text-slate-400'}>
                {analytics.lowStockProducts} low
              </span>
            </div>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2">
          {[
            { id: 'products', label: `Products & Inventory (${products.length})`, icon: <Package size={14} /> },
            { id: 'orders', label: `Orders & Shipping (${orders.length})`, icon: <ShoppingBag size={14} /> },
            { id: 'customers', label: `Customers (${customers.length})`, icon: <Users size={14} /> },
            { id: 'promotions', label: `Promotions & Coupons (${coupons.length})`, icon: <Tag size={14} /> },
            { id: 'analytics', label: 'Revenue & Profit Analytics', icon: <BarChart3 size={14} /> },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`store-tab-${t.id}`}
              onClick={() => setTab(t.id as StoreAdminTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-blue-600 text-white shadow'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* TAB 1: PRODUCTS & INVENTORY */}
        {tab === 'products' && (
          <div className="flex flex-col gap-4">
            <form
              onSubmit={handleAddProduct}
              data-testid="store-add-product-form"
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-3"
            >
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Plus size={14} className="text-emerald-400" /> Add New Product to Catalog
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <input
                  data-testid="store-product-sku"
                  type="text"
                  placeholder="SKU (e.g. VT-205)"
                  value={prodSku}
                  onChange={(e) => setProdSku(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
                <input
                  data-testid="store-product-name"
                  type="text"
                  required
                  placeholder="Product Name *"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white sm:col-span-2"
                />
                <input
                  data-testid="store-product-category"
                  type="text"
                  placeholder="Category (e.g. Outerwear)"
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
                <input
                  data-testid="store-product-price"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="Price *"
                  value={prodPrice}
                  onChange={(e) => setProdPrice(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
                <input
                  data-testid="store-product-stock"
                  type="number"
                  min="0"
                  required
                  placeholder="Stock Qty *"
                  value={prodStock}
                  onChange={(e) => setProdStock(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                <input
                  data-testid="store-product-variant"
                  type="text"
                  placeholder="Variants / Attributes (e.g. Size: M, Color: Navy)"
                  value={prodVariant}
                  onChange={(e) => setProdVariant(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
                />
                <input
                  data-testid="store-product-desc"
                  type="text"
                  placeholder="Short description..."
                  value={prodDesc}
                  onChange={(e) => setProdDesc(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white sm:col-span-2"
                />
                <button
                  type="submit"
                  data-testid="store-product-submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                >
                  + Publish Product
                </button>
              </div>
            </form>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">SKU</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Price</th>
                    <th className="py-2 pr-3">Stock</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {products.map((p) => {
                    const pid = String(p.id);
                    const stockVal = Number(p.stock ?? p.quantity ?? 0);
                    return (
                      <tr key={pid} className="text-slate-200">
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-400">
                          {String(p.sku || pid)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-white">{String(p.name || p.title)}</div>
                          {Boolean(p.description) && (
                            <div className="text-[11px] text-slate-400 truncate max-w-xs">
                              {String(p.description)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">{String(p.category || 'General')}</td>
                        <td className="py-2.5 pr-3 font-semibold text-emerald-400">
                          {formatCurrency(Number(p.price || 0), project.theme)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Decrease stock for ${String(p.name || p.title)}`}
                              onClick={() =>
                                handleUpdateStockOrPrice(pid, { stock: Math.max(0, stockVal - 1) })
                              }
                              className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-center font-bold"
                            >
                              -
                            </button>
                            <span
                              data-testid={`store-stock-${pid}`}
                              className={`w-8 text-center font-semibold ${
                                stockVal <= 5 ? 'text-rose-400' : 'text-white'
                              }`}
                            >
                              {stockVal}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase stock for ${String(p.name || p.title)}`}
                              onClick={() =>
                                handleUpdateStockOrPrice(pid, { stock: stockVal + 1 })
                              }
                              className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-center font-bold"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            aria-label={`Delete product ${String(p.name || p.title)}`}
                            onClick={() => handleDeleteProduct(pid)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800"
                            title="Delete product"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: ORDERS & SHIPPING */}
        {tab === 'orders' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 overflow-x-auto">
            {orders.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No customer orders placed yet.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Order #</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Line Items (Historical Snapshot)</th>
                    <th className="py-2 pr-3">Payment</th>
                    <th className="py-2 pr-3">Total</th>
                    <th className="py-2">Shipping / Fulfillment Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {orders.map((ord) => {
                    const oid = String(ord.id);
                    return (
                      <tr key={oid} className="text-slate-200">
                        <td className="py-2.5 pr-3 font-mono font-bold text-white">
                          {String(ord.orderNumber || oid)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-white">{String(ord.customerName)}</div>
                          <div className="text-[11px] text-slate-400">
                            {String(ord.customerEmail)} · {String(ord.shippingAddress)}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">{String(ord.itemsSummary || '')}</td>
                        <td className="py-2.5 pr-3">{String(ord.paymentMethod || 'Card')}</td>
                        <td className="py-2.5 pr-3 font-bold text-emerald-400">
                          {formatCurrency(Number(ord.total || 0), project.theme)}
                        </td>
                        <td className="py-2.5">
                          <select
                            data-testid={`store-order-status-${oid}`}
                            value={String(ord.status || 'Pending')}
                            onChange={(e) => handleUpdateOrderStatus(oid, e.target.value)}
                            className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                          >
                            {[
                              'Pending',
                              'Paid',
                              'Processing',
                              'Shipped',
                              'Delivered',
                              'Cancelled',
                            ].map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 3: CUSTOMERS */}
        {tab === 'customers' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 overflow-x-auto">
            {customers.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Customer records appear automatically as orders are placed.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Customer Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Shipping Address</th>
                    <th className="py-2 pr-3">Orders</th>
                    <th className="py-2">Lifetime Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {customers.map((c) => (
                    <tr key={c.email} className="text-slate-200">
                      <td className="py-2.5 pr-3 font-semibold text-white">{c.name}</td>
                      <td className="py-2.5 pr-3">{c.email}</td>
                      <td className="py-2.5 pr-3">{c.address}</td>
                      <td className="py-2.5 pr-3">{c.orderCount}</td>
                      <td className="py-2.5 font-semibold text-emerald-400">
                        {formatCurrency(fromMinorUnits(c.totalSpentMinor), project.theme)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 4: PROMOTIONS & COUPONS */}
        {tab === 'promotions' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-4">
            <form onSubmit={handleAddCoupon} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
              <input
                type="text"
                placeholder="CODE (e.g. FLASH20)"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
              />
              <select
                value={couponType}
                onChange={(e) => setCouponType(e.target.value as 'percent' | 'fixed')}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Fixed Amount</option>
              </select>
              <input
                type="number"
                placeholder="Discount Value"
                value={couponValue}
                onChange={(e) => setCouponValue(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
              />
              <input
                type="number"
                placeholder="Min Order Subtotal"
                value={couponMinOrder}
                onChange={(e) => setCouponMinOrder(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-white"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
              >
                + Add Promo Code
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {coupons.map((c) => (
                <div
                  key={String(c.id)}
                  className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs flex items-center gap-2.5"
                >
                  <span className="font-mono font-bold text-emerald-400">{String(c.code)}</span>
                  <span className="text-slate-300">
                    {String(c.type) === 'fixed'
                      ? `${formatCurrency(Number(c.value || 0), project.theme)} off`
                      : `${c.value}% off`}{' '}
                    (min {formatCurrency(Number(c.minOrder || 0), project.theme)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      previewEngine.deleteRecord('coupons', String(c.id));
                      designEngine.deleteRecord('coupons', String(c.id));
                      bump();
                    }}
                    className="text-red-400 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: ANALYTICS */}
        {tab === 'analytics' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col gap-4 text-xs">
            <div className="flex items-center gap-2 font-bold text-sm text-white">
              <TrendingUp size={16} className="text-emerald-400" /> Financial & Fulfillment Breakdown
            </div>
            <p className="text-slate-400">
              All financial calculations use integer minor units (cents) to prevent floating-point rounding drift. Actual revenue counts only Paid, Processing, Shipped, and Delivered orders; Pending (unpaid COD/Bank Transfer) orders are tracked separately.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Paid / Fulfilled Orders</div>
                <div className="text-xl font-bold text-emerald-400 mt-1">
                  {analytics.paidOrders} orders · {formatCurrency(analytics.totalRevenue, project.theme)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Pending Collection (COD / Bank)</div>
                <div className="text-xl font-bold text-amber-400 mt-1">
                  {analytics.pendingOrders} orders · {formatCurrency(analytics.pendingRevenue, project.theme)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-slate-400">Cancelled / Refunded</div>
                <div className="text-xl font-bold text-rose-400 mt-1">
                  {analytics.cancelledOrders} orders
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
