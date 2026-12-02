import { MemoryStorageAdapter, type StorageAdapter } from '../data/store.js';
import {
  currencyExponent,
  fromMinorUnits,
  roundHalfUp,
  roundHalfUpRatio,
  toMinorUnits,
  validateCouponFlashSaleStacking,
  type CouponDefinition,
  type CouponStackingPolicy,
  type StackingValidationResult,
} from './store.js';

export type FlashSaleDiscountType = 'percent' | 'fixed' | 'fixed_price';

export type FlashSaleStatus = 'upcoming' | 'active' | 'ended' | 'sold_out' | 'inactive';

export interface FlashSaleCampaign {
  id: string;
  title: string;
  productId: string;
  discountType: FlashSaleDiscountType;
  discountValue: number;
  startsAt: string;
  endsAt: string;
  quotaTotal: number;
  quotaUsed: number;
  maxPerOrder: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicFlashSaleOffer {
  id: string;
  title: string;
  productId: string;
  productName: string;
  discountType: FlashSaleDiscountType;
  discountValue: number;
  originalUnitPrice: number;
  effectiveUnitPrice: number;
  startsAt: string;
  endsAt: string;
  quotaTotal: number;
  quotaUsed: number;
  quotaRemaining: number;
  maxPerOrder: number | null;
  status: 'active' | 'upcoming';
}

export interface PublicOffersResponse {
  ok: boolean;
  serverTime: string;
  active: PublicFlashSaleOffer[];
  upcoming: PublicFlashSaleOffer[];
}

export interface FlashSaleOrderAllocation {
  id: string;
  orderId: string;
  saleId: string;
  productId: string;
  quantity: number;
  status: 'pending' | 'committed' | 'restored';
  createdAt: string;
  updatedAt: string;
}

export interface ViewedProductEntry {
  productId: string;
  category: string;
  viewedAt: string;
}

export interface LocalPersonalizationState {
  optedOut: boolean;
  recent: ViewedProductEntry[];
}

export const PERSONALIZATION_STORAGE_PREFIX = 'tf_device_personalization_';

export function personalizationStorageKey(namespace: string): string {
  return `${PERSONALIZATION_STORAGE_PREFIX}${namespace}`;
}

/**
 * Compute deterministic effective unit price in integer minor units for the given currency.
 * Enforces explicit half-up rounding for percentage discounts and strictly guarantees
 * `0 <= result <= safeBase` (never exceeds base product price and never goes negative).
 */
export function computeEffectiveUnitPriceMinor(
  basePriceMinor: number,
  discountType: FlashSaleDiscountType,
  discountValue: number,
  currency = 'USD',
): number {
  const safeBase = Math.max(0, roundHalfUp(Number.isFinite(basePriceMinor) ? basePriceMinor : 0));
  const rawVal = Number(discountValue);
  if (!Number.isFinite(rawVal) || rawVal < 0) return safeBase;
  if (discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, rawVal));
    const discountMinor = Math.max(0, roundHalfUpRatio(safeBase, pct, 100));
    return Math.min(safeBase, Math.max(0, safeBase - discountMinor));
  }
  if (discountType === 'fixed') {
    const discountMinor = Math.max(0, toMinorUnits(rawVal, currency));
    return Math.min(safeBase, Math.max(0, safeBase - discountMinor));
  }
  if (discountType === 'fixed_price') {
    const targetMinor = Math.max(0, toMinorUnits(rawVal, currency));
    return Math.min(safeBase, targetMinor);
  }
  return safeBase;
}

/**
 * Authoritative half-open campaign window check: [startsAt, endsAt).
 */
export function isWithinSaleWindow(startsAt: string, endsAt: string, nowMs: number): boolean {
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  if (endMs <= startMs) return false;
  return nowMs >= startMs && nowMs < endMs;
}

export function evaluateFlashSaleStatus(
  campaign: Pick<FlashSaleCampaign, 'active' | 'startsAt' | 'endsAt' | 'quotaTotal' | 'quotaUsed'>,
  nowMs: number,
): FlashSaleStatus {
  if (!campaign.active) return 'inactive';
  const startMs = Date.parse(campaign.startsAt);
  const endMs = Date.parse(campaign.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 'inactive';
  }
  if (nowMs >= endMs) return 'ended';
  if (campaign.quotaUsed >= campaign.quotaTotal) return 'sold_out';
  if (nowMs < startMs) return 'upcoming';
  return 'active';
}

/**
 * Select at most one active campaign per product using deterministic ordering:
 * 1. Lowest effective unit price
 * 2. Earliest endsAt
 * 3. Earliest startsAt
 * 4. Earliest createdAt
 * 5. Smallest id (lexicographical)
 */
export function selectActiveOfferForProduct(
  campaigns: FlashSaleCampaign[],
  productId: string,
  basePriceMinor: number,
  nowMs: number,
  currency = 'USD',
): { campaign: FlashSaleCampaign; effectiveUnitPriceMinor: number } | null {
  const candidates: Array<{ campaign: FlashSaleCampaign; effectiveUnitPriceMinor: number }> = [];
  for (const c of campaigns) {
    if (String(c.productId) !== String(productId)) continue;
    if (!c.active) continue;
    if (c.quotaUsed >= c.quotaTotal) continue;
    if (!isWithinSaleWindow(c.startsAt, c.endsAt, nowMs)) continue;
    const effectiveUnitPriceMinor = computeEffectiveUnitPriceMinor(
      basePriceMinor,
      c.discountType,
      c.discountValue,
      currency,
    );
    candidates.push({ campaign: c, effectiveUnitPriceMinor });
  }
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.effectiveUnitPriceMinor !== b.effectiveUnitPriceMinor) {
      return a.effectiveUnitPriceMinor - b.effectiveUnitPriceMinor;
    }
    const endDiff = Date.parse(a.campaign.endsAt) - Date.parse(b.campaign.endsAt);
    if (endDiff !== 0) return endDiff;
    const startDiff = Date.parse(a.campaign.startsAt) - Date.parse(b.campaign.startsAt);
    if (startDiff !== 0) return startDiff;
    const createdDiff = a.campaign.createdAt.localeCompare(b.campaign.createdAt);
    if (createdDiff !== 0) return createdDiff;
    return a.campaign.id.localeCompare(b.campaign.id);
  });

  return candidates[0];
}

export interface PricedCartItemInput {
  productId: string;
  baseUnitPrice: number;
  quantity: number;
}

export interface PricedCartItemResult {
  productId: string;
  quantity: number;
  baseUnitPriceMinor: number;
  effectiveUnitPriceMinor: number;
  lineSubtotalMinor: number;
  flashSaleId: string | null;
  flashSaleDiscountMinor: number;
}

export interface CartPricingInput {
  items: PricedCartItemInput[];
  currency?: string;
  campaigns?: FlashSaleCampaign[];
  nowMs?: number;
  coupon?: CouponDefinition | null;
  couponStackingPolicy?: CouponStackingPolicy;
  taxRate?: number;
  shippingFee?: number;
  freeShippingMin?: number;
}

export interface CartPricingResult {
  currency: string;
  exponent: 0 | 2;
  itemCount: number;
  items: PricedCartItemResult[];
  baseSubtotalMinor: number;
  flashSaleDiscountMinor: number;
  subtotalMinor: number;
  couponDiscountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  totalMinor: number;
  stacking: StackingValidationResult;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  couponCode: string | null;
}

/**
 * Deterministic end-to-end integer minor-unit cart pricing combining flash sales,
 * explicit coupon + flash-sale stacking validation, free-shipping thresholds, and half-up tax.
 * Guarantees `totalMinor === subtotalMinor - couponDiscountMinor + shippingMinor + taxMinor` and `totalMinor >= 0`.
 */
export function priceCartWithFlashSalesAndCoupon(input: CartPricingInput): CartPricingResult {
  const currency = String(input.currency ?? 'USD').trim().toUpperCase() || 'USD';
  const exponent = currencyExponent(currency);
  const campaigns = Array.isArray(input.campaigns) ? input.campaigns : [];
  const nowMs = Number.isFinite(input.nowMs) ? Number(input.nowMs) : Date.now();
  const rawTaxRate = input.taxRate ?? 0.08;
  const taxRate = Number.isFinite(rawTaxRate) ? Math.max(0, rawTaxRate) : 0;
  const shippingFeeMinor = Math.max(0, toMinorUnits(input.shippingFee ?? 9.99, currency));
  const freeShippingMinMinor = Math.max(0, toMinorUnits(input.freeShippingMin ?? 100, currency));

  const pricedItems: PricedCartItemResult[] = [];
  let itemCount = 0;
  let baseSubtotalMinor = 0;
  let flashSaleDiscountMinor = 0;
  let subtotalMinor = 0;
  let flashSaleSubtotalMinor = 0;
  let nonSaleSubtotalMinor = 0;
  let hasFlashSaleItems = false;

  for (const rawItem of input.items) {
    const qty = Math.max(0, Math.floor(Number.isFinite(rawItem.quantity) ? rawItem.quantity : 0));
    const baseUnitPriceMinor = Math.max(0, toMinorUnits(rawItem.baseUnitPrice, currency));
    const activeOffer =
      qty > 0 && campaigns.length > 0
        ? selectActiveOfferForProduct(campaigns, rawItem.productId, baseUnitPriceMinor, nowMs, currency)
        : null;
    const effectiveUnitPriceMinor = activeOffer
      ? Math.min(baseUnitPriceMinor, Math.max(0, activeOffer.effectiveUnitPriceMinor))
      : baseUnitPriceMinor;
    const unitDiscountMinor = Math.max(0, baseUnitPriceMinor - effectiveUnitPriceMinor);
    const lineBaseMinor = baseUnitPriceMinor * qty;
    const lineSubtotalMinor = effectiveUnitPriceMinor * qty;
    const lineFlashDiscountMinor = unitDiscountMinor * qty;
    const isFlashSale = Boolean(activeOffer && effectiveUnitPriceMinor < baseUnitPriceMinor && qty > 0);

    pricedItems.push({
      productId: rawItem.productId,
      quantity: qty,
      baseUnitPriceMinor,
      effectiveUnitPriceMinor,
      lineSubtotalMinor,
      flashSaleId: isFlashSale && activeOffer ? activeOffer.campaign.id : null,
      flashSaleDiscountMinor: lineFlashDiscountMinor,
    });

    itemCount += qty;
    baseSubtotalMinor += lineBaseMinor;
    flashSaleDiscountMinor += lineFlashDiscountMinor;
    subtotalMinor += lineSubtotalMinor;
    if (isFlashSale) {
      hasFlashSaleItems = true;
      flashSaleSubtotalMinor += lineSubtotalMinor;
    } else {
      nonSaleSubtotalMinor += lineSubtotalMinor;
    }
  }

  const stacking = validateCouponFlashSaleStacking({
    subtotalMinor,
    flashSaleSubtotalMinor,
    nonSaleSubtotalMinor,
    hasFlashSaleItems,
    coupon: input.coupon ?? null,
    currency,
    policy: input.couponStackingPolicy,
  });

  const couponDiscountMinor = stacking.applied ? stacking.couponDiscountMinor : 0;
  const discountedSubMinor = Math.max(0, subtotalMinor - couponDiscountMinor);
  const shippingMinor =
    subtotalMinor === 0
      ? 0
      : discountedSubMinor >= freeShippingMinMinor
        ? 0
        : shippingFeeMinor;
  const taxMinor = Math.max(0, roundHalfUpRatio(discountedSubMinor, taxRate, 1));
  const totalMinor = Math.max(0, discountedSubMinor + shippingMinor + taxMinor);

  return {
    currency,
    exponent,
    itemCount,
    items: pricedItems,
    baseSubtotalMinor,
    flashSaleDiscountMinor,
    subtotalMinor,
    couponDiscountMinor,
    shippingMinor,
    taxMinor,
    totalMinor,
    stacking,
    subtotal: fromMinorUnits(subtotalMinor, currency),
    discount: fromMinorUnits(couponDiscountMinor, currency),
    shipping: fromMinorUnits(shippingMinor, currency),
    tax: fromMinorUnits(taxMinor, currency),
    total: fromMinorUnits(totalMinor, currency),
    couponCode: stacking.applied && input.coupon ? input.coupon.code.trim().toUpperCase() : null,
  };
}

/**
 * Compute deterministic, non-PII local product recommendations based on recently viewed categories.
 */
export function computeLocalRecommendations(
  products: Array<Record<string, unknown>>,
  recent: ViewedProductEntry[],
  opts?: { excludeProductId?: string | null; limit?: number },
): Array<Record<string, unknown>> {
  const limit = Math.max(1, Math.min(12, Math.floor(opts?.limit ?? 4)));
  if (!Array.isArray(recent) || recent.length === 0 || !Array.isArray(products) || products.length === 0) {
    return [];
  }

  const viewedIds = new Set(recent.map((r) => String(r.productId)));
  if (opts?.excludeProductId) {
    viewedIds.add(String(opts.excludeProductId));
  }

  const categoryWeight = new Map<string, number>();
  recent.forEach((entry, idx) => {
    const cat = String(entry.category || '').trim().toLowerCase();
    if (!cat) return;
    const weight = recent.length - idx;
    categoryWeight.set(cat, (categoryWeight.get(cat) ?? 0) + weight);
  });

  const candidates = products
    .filter((p) => {
      const pid = String(p.id || '');
      if (!pid || viewedIds.has(pid)) return false;
      const stockRaw = p.stock ?? p.quantity;
      const stock = stockRaw === undefined || stockRaw === null ? 1 : Number(stockRaw);
      return Number.isFinite(stock) && stock > 0;
    })
    .map((p) => {
      const cat = String(p.category || '').trim().toLowerCase();
      const score = categoryWeight.get(cat) ?? 0;
      return { product: p, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.product.id).localeCompare(String(b.product.id));
    });

  return candidates.slice(0, limit).map((c) => c.product);
}

/**
 * Device-local-only personalization store for recently viewed products and local recommendations.
 * Stores zero PII and honors immediate history deletion and opt-out.
 */
export class LocalPersonalizationStore {
  private storage: StorageAdapter;
  private key: string;
  private maxRecent: number;
  private state: LocalPersonalizationState = { optedOut: false, recent: [] };

  constructor(options: { namespace: string; storage?: StorageAdapter; maxRecent?: number }) {
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.key = personalizationStorageKey(options.namespace);
    this.maxRecent = Math.max(1, Math.min(30, Math.floor(options.maxRecent ?? 12)));
    this.load();
  }

  private load(): void {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<LocalPersonalizationState>;
      const optedOut = Boolean(parsed?.optedOut);
      const recent = !optedOut && Array.isArray(parsed?.recent)
        ? parsed.recent
            .filter((r) => r && typeof r.productId === 'string' && r.productId.trim() !== '')
            .map((r) => ({
              productId: String(r.productId),
              category: String(r.category || ''),
              viewedAt: String(r.viewedAt || ''),
            }))
            .slice(0, this.maxRecent)
        : [];
      this.state = { optedOut, recent };
    } catch {
      this.state = { optedOut: false, recent: [] };
    }
  }

  private persist(): void {
    try {
      this.storage.setItem(
        this.key,
        JSON.stringify({
          optedOut: this.state.optedOut,
          recent: this.state.optedOut ? [] : this.state.recent,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }

  getState(): LocalPersonalizationState {
    return {
      optedOut: this.state.optedOut,
      recent: this.state.optedOut ? [] : this.state.recent.map((r) => ({ ...r })),
    };
  }

  isOptedOut(): boolean {
    return this.state.optedOut;
  }

  getRecentlyViewed(): ViewedProductEntry[] {
    if (this.state.optedOut) return [];
    return this.state.recent.map((r) => ({ ...r }));
  }

  recordView(product: { id: string; category?: string }, nowIso = new Date().toISOString()): void {
    if (this.state.optedOut) return;
    const productId = String(product.id || '').trim();
    if (!productId) return;
    const entry: ViewedProductEntry = {
      productId,
      category: String(product.category || ''),
      viewedAt: String(nowIso),
    };
    this.state.recent = [
      entry,
      ...this.state.recent.filter((r) => r.productId !== productId),
    ].slice(0, this.maxRecent);
    this.persist();
  }

  removeViewed(productId: string): void {
    const pid = String(productId || '').trim();
    if (!pid) return;
    this.state.recent = this.state.recent.filter((r) => r.productId !== pid);
    this.persist();
  }

  clearHistory(): void {
    this.state.recent = [];
    this.persist();
  }

  setOptOut(optedOut: boolean): void {
    this.state.optedOut = Boolean(optedOut);
    if (this.state.optedOut) {
      this.state.recent = [];
    }
    this.persist();
  }

  getRecommendations(
    products: Array<Record<string, unknown>>,
    opts?: { excludeProductId?: string | null; limit?: number },
  ): Array<Record<string, unknown>> {
    if (this.state.optedOut) return [];
    return computeLocalRecommendations(products, this.state.recent, opts);
  }
}
