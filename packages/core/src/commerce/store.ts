import { DataEngine, MemoryStorageAdapter, type StorageAdapter } from '../data/store.js';
import type { CartItem, CartTotals, CheckoutInput, StoreAnalytics } from '../registry/types.js';
import { deepClone, sanitizeText } from '../security/validators.js';

/** Convert decimal currency amount to integer minor units (cents) to avoid floating-point errors */
export function toMinorUnits(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100);
}

/** Convert integer minor units (cents) back to 2-decimal currency number */
export function fromMinorUnits(minor: number): number {
  return Math.round(minor) / 100;
}

interface PersistedCommerceState {
  cart: CartItem[];
  wishlist: string[];
  couponCode: string | null;
  processedIdempotencyKeys?: Record<string, string>;
}

export class CommerceEngine {
  private dataEngine: DataEngine;
  private storage: StorageAdapter;
  private stateKey: string;
  private state: PersistedCommerceState = { cart: [], wishlist: [], couponCode: null };

  constructor(options: {
    dataEngine: DataEngine;
    namespace: string;
    storage?: StorageAdapter;
  }) {
    this.dataEngine = options.dataEngine;
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.stateKey = `tf_cart_${options.namespace}`;
    this.load();
  }

  private load(): void {
    try {
      const raw = this.storage.getItem(this.stateKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedCommerceState>;
        this.state = {
          cart: Array.isArray(parsed.cart) ? parsed.cart : [],
          wishlist: Array.isArray(parsed.wishlist) ? parsed.wishlist : [],
          couponCode: typeof parsed.couponCode === 'string' ? parsed.couponCode : null,
          processedIdempotencyKeys:
            parsed.processedIdempotencyKeys && typeof parsed.processedIdempotencyKeys === 'object'
              ? parsed.processedIdempotencyKeys
              : {},
        };
      }
    } catch {
      this.state = { cart: [], wishlist: [], couponCode: null, processedIdempotencyKeys: {} };
    }
  }

  private persist(): void {
    this.storage.setItem(this.stateKey, JSON.stringify(this.state));
  }

  getCart(): CartItem[] {
    return deepClone(this.state.cart);
  }

  getWishlist(): string[] {
    return [...this.state.wishlist];
  }

  getAppliedCoupon(): string | null {
    return this.state.couponCode;
  }

  private findProduct(productId: string): Record<string, unknown> | undefined {
    const rows = this.dataEngine.listRecords('products');
    return rows.find((r) => String(r.id) === String(productId));
  }

  private getProductStock(product: Record<string, unknown>): number {
    const raw = product.stock ?? product.quantity;
    if (raw === undefined || raw === null) return 999;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }

  private getStockField(product: Record<string, unknown>): 'stock' | 'quantity' {
    return 'stock' in product ? 'stock' : 'quantity';
  }

  addToCart(productId: string, quantity = 1): { ok: boolean; error?: string } {
    const qty = Math.max(1, Math.floor(quantity));
    const product = this.findProduct(productId);
    if (!product) {
      return { ok: false, error: 'Product not found in catalog.' };
    }
    const available = this.getProductStock(product);
    const existing = this.state.cart.find((c) => c.productId === productId);
    const desired = (existing?.quantity || 0) + qty;
    if (desired > available) {
      return { ok: false, error: `Only ${available} unit(s) available in stock.` };
    }
    const title = String(product.name || product.title || 'Product');
    const price = Number(product.price ?? 0);
    const sku = product.sku ? String(product.sku) : undefined;
    const image = product.image ? String(product.image) : undefined;

    if (existing) {
      existing.quantity = desired;
      existing.price = price;
      existing.title = title;
    } else {
      this.state.cart.push({ productId, title, sku, price, image, quantity: desired });
    }
    this.persist();
    return { ok: true };
  }

  updateCartQuantity(productId: string, quantity: number): void {
    const qty = Math.floor(quantity);
    if (qty <= 0) {
      this.removeFromCart(productId);
      return;
    }
    const item = this.state.cart.find((c) => c.productId === productId);
    if (!item) return;
    const product = this.findProduct(productId);
    const maxStock = product ? this.getProductStock(product) : qty;
    item.quantity = Math.min(qty, Math.max(1, maxStock));
    this.persist();
  }

  removeFromCart(productId: string): void {
    this.state.cart = this.state.cart.filter((c) => c.productId !== productId);
    if (this.state.cart.length === 0) this.state.couponCode = null;
    this.persist();
  }

  clearCart(): void {
    this.state.cart = [];
    this.state.couponCode = null;
    this.persist();
  }

  toggleWishlist(productId: string): boolean {
    if (this.state.wishlist.includes(productId)) {
      this.state.wishlist = this.state.wishlist.filter((id) => id !== productId);
      this.persist();
      return false;
    }
    this.state.wishlist.push(productId);
    this.persist();
    return true;
  }

  applyCoupon(rawCode: string): { ok: boolean; error?: string } {
    const code = rawCode.trim().toUpperCase();
    if (!code) return { ok: false, error: 'Enter a promo code.' };
    const coupons = this.dataEngine.listRecords('coupons');
    const found = coupons.find((c) => String(c.code || '').trim().toUpperCase() === code);
    if (!found) return { ok: false, error: `Promo code "${code}" not found.` };
    if (found.active === false) return { ok: false, error: `Promo code "${code}" is inactive.` };
    const subtotal = this.state.cart.reduce((s, item) => s + item.price * item.quantity, 0);
    const minOrder = Number(found.minOrder ?? 0);
    if (subtotal < minOrder) {
      return { ok: false, error: `Minimum order of $${minOrder.toFixed(2)} required for "${code}".` };
    }
    this.state.couponCode = code;
    this.persist();
    return { ok: true };
  }

  removeCoupon(): void {
    this.state.couponCode = null;
    this.persist();
  }

  getCartTotals(opts?: {
    taxRate?: number;
    shippingFee?: number;
    freeShippingMin?: number;
  }): CartTotals {
    const taxRate = opts?.taxRate ?? 0.08;
    const shippingFee = opts?.shippingFee ?? 9.99;
    const freeShippingMin = opts?.freeShippingMin ?? 100;

    let itemCount = 0;
    let subtotalMinor = 0;
    for (const item of this.state.cart) {
      const liveProd = this.findProduct(item.productId);
      const unitPriceMinor = toMinorUnits(
        liveProd ? Number(liveProd.price ?? item.price) : item.price,
      );
      itemCount += item.quantity;
      subtotalMinor += unitPriceMinor * item.quantity;
    }

    let discountMinor = 0;
    let activeCode = this.state.couponCode;
    if (activeCode && subtotalMinor > 0) {
      const coupons = this.dataEngine.listRecords('coupons');
      const found = coupons.find(
        (c) => String(c.code || '').trim().toUpperCase() === activeCode && c.active !== false,
      );
      if (found && subtotalMinor >= toMinorUnits(Number(found.minOrder ?? 0))) {
        const val = Number(found.value ?? 0);
        discountMinor =
          String(found.type || 'percent').toLowerCase() === 'fixed'
            ? Math.min(subtotalMinor, toMinorUnits(val))
            : Math.min(subtotalMinor, Math.round((subtotalMinor * val) / 100));
      } else {
        activeCode = null;
      }
    }

    const discountedSubMinor = Math.max(0, subtotalMinor - discountMinor);
    const shippingMinor =
      subtotalMinor === 0
        ? 0
        : discountedSubMinor >= toMinorUnits(freeShippingMin)
          ? 0
          : toMinorUnits(shippingFee);
    const taxMinor = Math.round(discountedSubMinor * taxRate);
    const totalMinor = discountedSubMinor + shippingMinor + taxMinor;

    return {
      itemCount,
      subtotal: fromMinorUnits(subtotalMinor),
      discount: fromMinorUnits(discountMinor),
      shipping: fromMinorUnits(shippingMinor),
      tax: fromMinorUnits(taxMinor),
      total: fromMinorUnits(totalMinor),
      couponCode: activeCode,
    };
  }

  placeOrder(input: CheckoutInput): {
    ok: boolean;
    order?: Record<string, unknown>;
    error?: string;
    duplicate?: boolean;
  } {
    if (input.idempotencyKey) {
      const existingOrderId = this.state.processedIdempotencyKeys?.[input.idempotencyKey];
      if (existingOrderId) {
        const existingOrder = this.dataEngine
          .listRecords('orders')
          .find((o) => String(o.id) === existingOrderId);
        if (existingOrder) {
          return { ok: true, order: existingOrder, duplicate: true };
        }
      }
    }

    if (this.state.cart.length === 0) {
      return { ok: false, error: 'Your cart is empty.' };
    }
    const customerName = sanitizeText(input.customerName.trim());
    const customerEmail = input.customerEmail.trim().toLowerCase();
    const shippingAddress = sanitizeText(input.shippingAddress.trim());
    if (!customerName) return { ok: false, error: 'Customer name is required.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return { ok: false, error: 'Valid email address is required.' };
    }
    if (!shippingAddress) return { ok: false, error: 'Shipping address is required.' };

    // Verify all product stock atomically before deducting
    const verifiedItems: Array<{
      productId: string;
      title: string;
      price: number;
      quantity: number;
      stockField: 'stock' | 'quantity';
      remaining: number;
    }> = [];

    for (const item of this.state.cart) {
      const prod = this.findProduct(item.productId);
      if (!prod) {
        return { ok: false, error: `Product "${item.title}" is no longer available.` };
      }
      const stock = this.getProductStock(prod);
      if (stock < item.quantity) {
        return {
          ok: false,
          error: `Insufficient stock for "${item.title}" (requested ${item.quantity}, available ${stock}).`,
        };
      }
      verifiedItems.push({
        productId: item.productId,
        title: String(prod.name || prod.title || item.title),
        price: Number(prod.price ?? item.price),
        quantity: item.quantity,
        stockField: this.getStockField(prod),
        remaining: stock - item.quantity,
      });
    }

    const totals = this.getCartTotals({
      taxRate: input.taxRate,
      shippingFee: input.shippingFee,
      freeShippingMin: input.freeShippingMin,
    });

    // Deduct stock
    for (const vi of verifiedItems) {
      this.dataEngine.updateRecord('products', vi.productId, {
        [vi.stockField]: vi.remaining,
      });
    }

    const orderNumber = `ORD-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const itemsSummary = verifiedItems
      .map((i) => `${i.quantity}x ${i.title}`)
      .join(', ');

    const created = this.dataEngine.createRecord('orders', {
      orderNumber,
      customerName,
      customerEmail,
      shippingAddress,
      paymentMethod: sanitizeText(input.paymentMethod || 'Card'),
      itemsSummary,
      itemsJson: JSON.stringify(
        verifiedItems.map(({ productId, title, price, quantity }) => ({
          productId,
          productName: title,
          title,
          unitPrice: price,
          price,
          discount: totals.discount,
          quantity,
        })),
      ),
      couponCode: totals.couponCode || '',
      subtotal: totals.subtotal,
      discount: totals.discount,
      shipping: totals.shipping,
      tax: totals.tax,
      total: totals.total,
      status:
        (input.paymentMethod || '').toLowerCase().includes('cash') ||
        (input.paymentMethod || '').toLowerCase().includes('bank')
          ? 'Pending'
          : 'Paid',
      createdAt: new Date().toISOString().slice(0, 10),
    });

    if (!created.ok) {
      return { ok: false, error: created.error || 'Could not record order.' };
    }

    if (input.idempotencyKey && created.record?.id) {
      this.state.processedIdempotencyKeys = this.state.processedIdempotencyKeys || {};
      this.state.processedIdempotencyKeys[input.idempotencyKey] = String(created.record.id);
    }

    this.clearCart();
    return { ok: true, order: created.record };
  }

  getStoreAnalytics(): StoreAnalytics {
    const orders = this.dataEngine.listRecords('orders');
    const products = this.dataEngine.listRecords('products');
    let actualMinor = 0;
    let pendingMinor = 0;
    let paidOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;

    for (const o of orders) {
      const status = String(o.status || 'Paid').toLowerCase();
      const totalMinor = toMinorUnits(Number(o.total ?? 0));
      if (status === 'cancelled' || status === 'refunded') {
        cancelledOrders += 1;
      } else if (status === 'pending') {
        pendingOrders += 1;
        pendingMinor += totalMinor;
      } else {
        paidOrders += 1;
        actualMinor += totalMinor;
      }
    }

    const lowStockProducts = products.filter((p) => this.getProductStock(p) <= 5).length;

    return {
      totalRevenue: fromMinorUnits(actualMinor),
      pendingRevenue: fromMinorUnits(pendingMinor),
      estimatedProfit: fromMinorUnits(Math.round(actualMinor * 0.35)),
      totalOrders: orders.length,
      paidOrders,
      pendingOrders,
      cancelledOrders,
      lowStockProducts,
    };
  }

  updateOrderStatus(orderId: string, status: string): { ok: boolean; error?: string } {
    return this.dataEngine.updateRecord('orders', orderId, { status });
  }

  reset(): void {
    this.storage.removeItem(this.stateKey);
    this.state = { cart: [], wishlist: [], couponCode: null };
  }
}
