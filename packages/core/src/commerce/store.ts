import { DataEngine, MemoryStorageAdapter, type StorageAdapter } from '../data/store.js';
import type { CartItem, CartTotals, CheckoutInput, StoreAnalytics } from '../registry/types.js';
import { deepClone, sanitizeText } from '../security/validators.js';

/** ISO 4217 zero-decimal currencies whose minor unit equals 1 major unit (exponent = 0). */
const ZERO_DECIMAL_CURRENCIES = new Set<string>([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

/**
 * Return the minor-unit decimal exponent for an ISO currency code:
 * `0` for zero-decimal currencies (`VND`, `JPY`, `KRW`, ...), `2` otherwise (`USD`, `EUR`, ...).
 */
export function currencyExponent(code?: string): 0 | 2 {
  const normalized = String(code ?? 'USD').trim().toUpperCase();
  return ZERO_DECIMAL_CURRENCIES.has(normalized) ? 0 : 2;
}

/** Parse a finite JS number's exact decimal string representation into a BigInt rational. */
function parseDecimalToRational(value: number): { num: bigint; den: bigint } {
  if (!Number.isFinite(value) || value === 0) return { num: 0n, den: 1n };
  const str = value.toString().toLowerCase();
  const neg = str.startsWith('-');
  const unsigned = neg ? str.slice(1) : str;
  const [mantissa, expPart] = unsigned.split('e');
  const exp = expPart ? parseInt(expPart, 10) : 0;
  const [intPart, fracPart = ''] = mantissa.split('.');
  const digits = (intPart + fracPart).replace(/^0+/, '') || '0';
  const totalExp = exp - fracPart.length;
  let num = BigInt(digits);
  if (neg && num !== 0n) num = -num;
  if (totalExp >= 0) {
    return { num: num * 10n ** BigInt(totalExp), den: 1n };
  }
  return { num, den: 10n ** BigInt(-totalExp) };
}

/** Exact half-up (half away from zero) integer rounding of `num / den` (`den > 0n`). */
function roundHalfUpBigInt(num: bigint, den: bigint): number {
  if (num === 0n || den === 0n) return 0;
  const neg = num < 0n;
  const absNum = neg ? -num : num;
  const quotient = absNum / den;
  const remainder = absNum % den;
  const roundedAbs = remainder * 2n >= den ? quotient + 1n : quotient;
  if (roundedAbs === 0n) return 0;
  const signed = neg ? -roundedAbs : roundedAbs;
  const result = Number(signed);
  return result === 0 ? 0 : result;
}

/**
 * Exact half-up (half away from zero) integer rounding for finite decimal values.
 * Avoids IEEE-754 representation drift (e.g., `1.005`, `35.855`).
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const { num, den } = parseDecimalToRational(value);
  return roundHalfUpBigInt(num, den);
}

/**
 * Exact half-up integer rounding for `minorUnits * rateNumerator / rateDenominator`.
 * Eliminates floating-point drift on percentage discounts and tax rates (e.g., `50 * 0.29 = 14.5 -> 15`).
 */
export function roundHalfUpRatio(
  minorUnits: number,
  rateNumerator: number,
  rateDenominator = 1,
): number {
  if (
    !Number.isFinite(minorUnits) ||
    !Number.isFinite(rateNumerator) ||
    !Number.isFinite(rateDenominator) ||
    rateDenominator === 0
  ) {
    return 0;
  }
  const safeMinor = BigInt(roundHalfUp(minorUnits));
  if (safeMinor === 0n) return 0;
  const numRat = parseDecimalToRational(rateNumerator);
  const denRat = parseDecimalToRational(rateDenominator);
  let totalNum = safeMinor * numRat.num * denRat.den;
  let totalDen = numRat.den * denRat.num;
  if (totalDen < 0n) {
    totalNum = -totalNum;
    totalDen = -totalDen;
  }
  return roundHalfUpBigInt(totalNum, totalDen);
}

/**
 * Convert a currency display amount to integer minor units for the specified currency
 * (`USD`/`EUR` -> cents via exponent 2; `VND`/`JPY`/`KRW` -> integer via exponent 0)
 * using exact half-up rounding with zero floating-point drift.
 */
export function toMinorUnits(amount: number, currency?: string): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  const exp = currencyExponent(currency);
  const scale = exp === 0 ? 1n : 100n;
  const { num, den } = parseDecimalToRational(amount);
  return roundHalfUpBigInt(num * scale, den);
}

/**
 * Convert integer minor units back to a display currency number respecting `currencyExponent(currency)`.
 */
export function fromMinorUnits(minor: number, currency?: string): number {
  if (!Number.isFinite(minor) || minor === 0) return 0;
  const safeMinor = roundHalfUp(minor);
  if (safeMinor === 0) return 0;
  const exp = currencyExponent(currency);
  return exp === 0 ? safeMinor : safeMinor / 100;
}

export type CouponStackingPolicy =
  | 'stack_on_discounted'
  | 'no_stack'
  | 'non_sale_items_only';

export interface CouponDefinition {
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  minOrder?: number;
  active?: boolean;
  /** When explicitly `false`, the coupon cannot stack with any active flash-sale item. */
  stackableWithFlashSale?: boolean;
}

export interface StackingValidationInput {
  subtotalMinor: number;
  flashSaleSubtotalMinor: number;
  nonSaleSubtotalMinor: number;
  /** Explicit flag indicating at least one line item carries an active flash sale (even if discounted to 0). */
  hasFlashSaleItems?: boolean;
  coupon: CouponDefinition | null;
  currency?: string;
  policy?: CouponStackingPolicy;
}

export interface StackingValidationResult {
  allowed: boolean;
  applied: boolean;
  reason?: string;
  eligibleSubtotalMinor: number;
  couponDiscountMinor: number;
  finalSubtotalMinor: number;
}

/**
 * Explicitly validate and compute coupon discount under the active coupon + flash-sale stacking policy.
 * Guarantees `0 <= couponDiscountMinor <= eligibleSubtotalMinor <= subtotalMinor` and `finalSubtotalMinor >= 0`.
 */
export function validateCouponFlashSaleStacking(
  input: StackingValidationInput,
): StackingValidationResult {
  const currency = input.currency ?? 'USD';
  const safeSub = Math.max(0, roundHalfUp(Number.isFinite(input.subtotalMinor) ? input.subtotalMinor : 0));
  const safeSaleSub = Math.min(
    safeSub,
    Math.max(0, roundHalfUp(Number.isFinite(input.flashSaleSubtotalMinor) ? input.flashSaleSubtotalMinor : 0)),
  );
  const safeNonSaleSub = Math.min(
    safeSub - safeSaleSub,
    Math.max(0, roundHalfUp(Number.isFinite(input.nonSaleSubtotalMinor) ? input.nonSaleSubtotalMinor : 0)),
  );
  const hasFlashSaleItems = input.hasFlashSaleItems ?? safeSaleSub > 0;

  if (!input.coupon) {
    return {
      allowed: true,
      applied: false,
      eligibleSubtotalMinor: safeSub,
      couponDiscountMinor: 0,
      finalSubtotalMinor: safeSub,
    };
  }

  if (input.coupon.active === false) {
    return {
      allowed: false,
      applied: false,
      reason: `Promo code "${input.coupon.code}" is inactive.`,
      eligibleSubtotalMinor: 0,
      couponDiscountMinor: 0,
      finalSubtotalMinor: safeSub,
    };
  }

  const effectivePolicy: CouponStackingPolicy =
    input.coupon.stackableWithFlashSale === false
      ? 'no_stack'
      : (input.policy ?? 'stack_on_discounted');

  let eligibleSubtotalMinor = safeSub;
  if (hasFlashSaleItems) {
    if (effectivePolicy === 'no_stack') {
      return {
        allowed: false,
        applied: false,
        reason: `Promo code "${input.coupon.code}" cannot be stacked with active flash-sale items.`,
        eligibleSubtotalMinor: 0,
        couponDiscountMinor: 0,
        finalSubtotalMinor: safeSub,
      };
    }
    if (effectivePolicy === 'non_sale_items_only') {
      eligibleSubtotalMinor = safeNonSaleSub;
      if (eligibleSubtotalMinor <= 0) {
        return {
          allowed: false,
          applied: false,
          reason: `Promo code "${input.coupon.code}" applies only to non-flash-sale items.`,
          eligibleSubtotalMinor: 0,
          couponDiscountMinor: 0,
          finalSubtotalMinor: safeSub,
        };
      }
    }
  }

  const minOrderMinor = Math.max(0, toMinorUnits(Number(input.coupon.minOrder ?? 0), currency));
  if (eligibleSubtotalMinor < minOrderMinor) {
    const exp = currencyExponent(currency);
    const normCode = String(currency || 'USD').trim().toUpperCase();
    const formattedMin =
      exp === 0
        ? `${minOrderMinor} ${normCode}`
        : normCode === 'USD'
          ? `$${fromMinorUnits(minOrderMinor, currency).toFixed(2)}`
          : `${fromMinorUnits(minOrderMinor, currency).toFixed(2)} ${normCode}`;
    return {
      allowed: false,
      applied: false,
      reason: `Minimum order of ${formattedMin} required for "${input.coupon.code}".`,
      eligibleSubtotalMinor,
      couponDiscountMinor: 0,
      finalSubtotalMinor: safeSub,
    };
  }

  const rawVal = Number(input.coupon.value ?? 0);
  if (!Number.isFinite(rawVal) || rawVal < 0) {
    return {
      allowed: false,
      applied: false,
      reason: `Promo code "${input.coupon.code}" has an invalid discount value.`,
      eligibleSubtotalMinor,
      couponDiscountMinor: 0,
      finalSubtotalMinor: safeSub,
    };
  }

  let couponDiscountMinor = 0;
  if (String(input.coupon.type || 'percent').toLowerCase() === 'fixed') {
    couponDiscountMinor = Math.min(eligibleSubtotalMinor, Math.max(0, toMinorUnits(rawVal, currency)));
  } else {
    const pct = Math.min(100, Math.max(0, rawVal));
    couponDiscountMinor = Math.min(
      eligibleSubtotalMinor,
      Math.max(0, roundHalfUpRatio(eligibleSubtotalMinor, pct, 100)),
    );
  }

  const finalSubtotalMinor = Math.max(0, safeSub - couponDiscountMinor);
  return {
    allowed: true,
    applied: true,
    eligibleSubtotalMinor,
    couponDiscountMinor,
    finalSubtotalMinor,
  };
}

export interface CartTotalsOptions {
  currency?: string;
  taxRate?: number;
  shippingFee?: number;
  freeShippingMin?: number;
  /** Optional map of productId -> flash-sale unit price (display currency), strictly clamped to [0, basePrice]. */
  flashSalePrices?: Record<string, number>;
  couponStackingPolicy?: CouponStackingPolicy;
}

export interface CommerceCheckoutInput extends CheckoutInput {
  currency?: string;
  flashSalePrices?: Record<string, number>;
  couponStackingPolicy?: CouponStackingPolicy;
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
  private currency: string;
  private state: PersistedCommerceState = { cart: [], wishlist: [], couponCode: null };

  constructor(options: {
    dataEngine: DataEngine;
    namespace: string;
    storage?: StorageAdapter;
    currency?: string;
  }) {
    this.dataEngine = options.dataEngine;
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.stateKey = `tf_cart_${options.namespace}`;
    this.currency = options.currency || 'USD';
    this.load();
  }

  getCurrency(): string {
    return this.currency;
  }

  setCurrency(currency: string): void {
    this.currency = currency || 'USD';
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

  private computeCartSubtotalsMinor(
    currency: string,
    flashSalePrices?: Record<string, number>,
  ): {
    itemCount: number;
    subtotalMinor: number;
    flashSaleSubtotalMinor: number;
    nonSaleSubtotalMinor: number;
    hasFlashSaleItems: boolean;
  } {
    let itemCount = 0;
    let subtotalMinor = 0;
    let flashSaleSubtotalMinor = 0;
    let nonSaleSubtotalMinor = 0;
    let hasFlashSaleItems = false;

    for (const item of this.state.cart) {
      const qty = Math.max(0, Math.floor(Number.isFinite(item.quantity) ? item.quantity : 0));
      const liveProd = this.findProduct(item.productId);
      const rawBasePrice = liveProd ? Number(liveProd.price ?? item.price) : item.price;
      const baseUnitPriceMinor = Math.max(0, toMinorUnits(rawBasePrice, currency));

      let effectiveUnitPriceMinor = baseUnitPriceMinor;
      let onFlashSale = false;
      if (
        flashSalePrices &&
        Object.prototype.hasOwnProperty.call(flashSalePrices, item.productId)
      ) {
        const rawOverride = Number(flashSalePrices[item.productId]);
        if (Number.isFinite(rawOverride) && rawOverride >= 0) {
          const overrideMinor = Math.min(baseUnitPriceMinor, toMinorUnits(rawOverride, currency));
          effectiveUnitPriceMinor = Math.max(0, overrideMinor);
          if (effectiveUnitPriceMinor < baseUnitPriceMinor) {
            onFlashSale = true;
          }
        }
      }

      const lineMinor = effectiveUnitPriceMinor * qty;
      itemCount += qty;
      subtotalMinor += lineMinor;
      if (onFlashSale && qty > 0) {
        hasFlashSaleItems = true;
        flashSaleSubtotalMinor += lineMinor;
      } else {
        nonSaleSubtotalMinor += lineMinor;
      }
    }

    return {
      itemCount,
      subtotalMinor,
      flashSaleSubtotalMinor,
      nonSaleSubtotalMinor,
      hasFlashSaleItems,
    };
  }

  private toCouponDefinition(record: Record<string, unknown>, fallbackCode: string): CouponDefinition {
    const rawType = String(record.type || 'percent').toLowerCase();
    return {
      code: String(record.code || fallbackCode).trim().toUpperCase(),
      type: rawType === 'fixed' ? 'fixed' : 'percent',
      value: Number(record.value ?? 0),
      minOrder: Number(record.minOrder ?? 0),
      active: record.active !== false,
      stackableWithFlashSale:
        record.stackableWithFlashSale === false ? false : undefined,
    };
  }

  applyCoupon(
    rawCode: string,
    opts?: {
      currency?: string;
      flashSalePrices?: Record<string, number>;
      couponStackingPolicy?: CouponStackingPolicy;
    },
  ): { ok: boolean; error?: string } {
    const code = rawCode.trim().toUpperCase();
    if (!code) return { ok: false, error: 'Enter a promo code.' };
    const coupons = this.dataEngine.listRecords('coupons');
    const found = coupons.find((c) => String(c.code || '').trim().toUpperCase() === code);
    if (!found) return { ok: false, error: `Promo code "${code}" not found.` };
    if (found.active === false) return { ok: false, error: `Promo code "${code}" is inactive.` };

    const currency = opts?.currency ?? this.currency;
    const subtotals = this.computeCartSubtotalsMinor(currency, opts?.flashSalePrices);
    const validation = validateCouponFlashSaleStacking({
      subtotalMinor: subtotals.subtotalMinor,
      flashSaleSubtotalMinor: subtotals.flashSaleSubtotalMinor,
      nonSaleSubtotalMinor: subtotals.nonSaleSubtotalMinor,
      hasFlashSaleItems: subtotals.hasFlashSaleItems,
      coupon: this.toCouponDefinition(found, code),
      currency,
      policy: opts?.couponStackingPolicy,
    });
    if (!validation.allowed) {
      return { ok: false, error: validation.reason || `Promo code "${code}" cannot be applied.` };
    }
    this.state.couponCode = code;
    this.persist();
    return { ok: true };
  }

  removeCoupon(): void {
    this.state.couponCode = null;
    this.persist();
  }

  getCartTotals(opts?: CartTotalsOptions): CartTotals {
    const currency = opts?.currency ?? this.currency;
    const rawTaxRate = opts?.taxRate ?? 0.08;
    const taxRate = Number.isFinite(rawTaxRate) ? Math.max(0, rawTaxRate) : 0;
    const shippingFee = opts?.shippingFee ?? 9.99;
    const freeShippingMin = opts?.freeShippingMin ?? 100;

    const subtotals = this.computeCartSubtotalsMinor(currency, opts?.flashSalePrices);
    const { itemCount, subtotalMinor, flashSaleSubtotalMinor, nonSaleSubtotalMinor, hasFlashSaleItems } =
      subtotals;

    let discountMinor = 0;
    let activeCode = this.state.couponCode;
    if (activeCode && subtotalMinor > 0) {
      const coupons = this.dataEngine.listRecords('coupons');
      const found = coupons.find(
        (c) => String(c.code || '').trim().toUpperCase() === activeCode && c.active !== false,
      );
      if (found) {
        const stacking = validateCouponFlashSaleStacking({
          subtotalMinor,
          flashSaleSubtotalMinor,
          nonSaleSubtotalMinor,
          hasFlashSaleItems,
          coupon: this.toCouponDefinition(found, activeCode),
          currency,
          policy: opts?.couponStackingPolicy,
        });
        if (stacking.allowed && stacking.applied) {
          discountMinor = stacking.couponDiscountMinor;
        } else {
          activeCode = null;
        }
      } else {
        activeCode = null;
      }
    }

    const discountedSubMinor = Math.max(0, subtotalMinor - discountMinor);
    const freeShippingMinMinor = Math.max(0, toMinorUnits(freeShippingMin, currency));
    const shippingFeeMinor = Math.max(0, toMinorUnits(shippingFee, currency));
    const shippingMinor =
      subtotalMinor === 0
        ? 0
        : discountedSubMinor >= freeShippingMinMinor
          ? 0
          : shippingFeeMinor;
    const taxMinor = Math.max(0, roundHalfUpRatio(discountedSubMinor, taxRate, 1));
    const totalMinor = Math.max(0, discountedSubMinor + shippingMinor + taxMinor);

    return {
      itemCount,
      subtotal: fromMinorUnits(subtotalMinor, currency),
      discount: fromMinorUnits(discountMinor, currency),
      shipping: fromMinorUnits(shippingMinor, currency),
      tax: fromMinorUnits(taxMinor, currency),
      total: fromMinorUnits(totalMinor, currency),
      couponCode: activeCode,
    };
  }

  placeOrder(input: CommerceCheckoutInput): {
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

    const currency = input.currency ?? this.currency;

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
      const baseMinor = Math.max(0, toMinorUnits(Number(prod.price ?? item.price), currency));
      let effectiveMinor = baseMinor;
      if (
        input.flashSalePrices &&
        Object.prototype.hasOwnProperty.call(input.flashSalePrices, item.productId)
      ) {
        const rawOverride = Number(input.flashSalePrices[item.productId]);
        if (Number.isFinite(rawOverride) && rawOverride >= 0) {
          effectiveMinor = Math.max(0, Math.min(baseMinor, toMinorUnits(rawOverride, currency)));
        }
      }
      verifiedItems.push({
        productId: item.productId,
        title: String(prod.name || prod.title || item.title),
        price: fromMinorUnits(effectiveMinor, currency),
        quantity: item.quantity,
        stockField: this.getStockField(prod),
        remaining: stock - item.quantity,
      });
    }

    const totals = this.getCartTotals({
      currency,
      taxRate: input.taxRate,
      shippingFee: input.shippingFee,
      freeShippingMin: input.freeShippingMin,
      flashSalePrices: input.flashSalePrices,
      couponStackingPolicy: input.couponStackingPolicy,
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

  getStoreAnalytics(opts?: { currency?: string }): StoreAnalytics {
    const currency = opts?.currency ?? this.currency;
    const orders = this.dataEngine.listRecords('orders');
    const products = this.dataEngine.listRecords('products');
    let actualMinor = 0;
    let pendingMinor = 0;
    let paidOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;

    for (const o of orders) {
      const status = String(o.status || 'Paid').toLowerCase();
      const totalMinor = Math.max(0, toMinorUnits(Number(o.total ?? 0), currency));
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
      totalRevenue: fromMinorUnits(actualMinor, currency),
      pendingRevenue: fromMinorUnits(pendingMinor, currency),
      estimatedProfit: fromMinorUnits(roundHalfUpRatio(actualMinor, 35, 100), currency),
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
