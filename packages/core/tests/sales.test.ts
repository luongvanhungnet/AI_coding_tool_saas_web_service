import { describe, expect, it } from 'vitest';
import {
  CommerceEngine,
  computeEffectiveUnitPriceMinor,
  currencyExponent,
  DataEngine,
  evaluateFlashSaleStatus,
  exportOrdersToCsv,
  fromMinorUnits,
  isWithinSaleWindow,
  LocalPersonalizationStore,
  MemoryStorageAdapter,
  ORDER_CSV_COLUMNS,
  PERSONALIZATION_STORAGE_PREFIX,
  personalizationStorageKey,
  priceCartWithFlashSalesAndCoupon,
  roundHalfUp,
  roundHalfUpRatio,
  sanitizeCsvCell,
  selectActiveOfferForProduct,
  toMinorUnits,
  validateCouponFlashSaleStacking,
  type CouponErrorCode,
  type CouponStackingPolicy,
  type FlashSaleCampaign,
} from '../src/index.js';

function makeCampaign(overrides: Partial<FlashSaleCampaign> = {}): FlashSaleCampaign {
  return {
    id: 'fs_1',
    title: 'Flash Deal',
    productId: 'p1',
    discountType: 'percent',
    discountValue: 20,
    startsAt: '2026-11-01T10:00:00.000Z',
    endsAt: '2026-11-01T12:00:00.000Z',
    quotaTotal: 10,
    quotaUsed: 0,
    maxPerOrder: null,
    active: true,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-11-01T09:00:00.000Z',
    ...overrides,
  };
}

describe('packages/core — flash sale contracts and helpers', () => {
  it('computes effective minor-unit prices for percent, fixed, and fixed_price discounts', () => {
    expect(computeEffectiveUnitPriceMinor(18900, 'percent', 25)).toBe(14175);
    expect(computeEffectiveUnitPriceMinor(18900, 'fixed', 20)).toBe(16900);
    expect(computeEffectiveUnitPriceMinor(18900, 'fixed', 300)).toBe(0);
    expect(computeEffectiveUnitPriceMinor(18900, 'fixed_price', 99)).toBe(9900);
    expect(computeEffectiveUnitPriceMinor(18900, 'fixed_price', 250)).toBe(18900);
  });

  it('enforces strict half-open [startsAt, endsAt) window boundaries', () => {
    const startIso = '2026-11-01T10:00:00.000Z';
    const endIso = '2026-11-01T12:00:00.000Z';
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);

    expect(isWithinSaleWindow(startIso, endIso, startMs - 1)).toBe(false);
    expect(isWithinSaleWindow(startIso, endIso, startMs)).toBe(true);
    expect(isWithinSaleWindow(startIso, endIso, startMs + 60_000)).toBe(true);
    expect(isWithinSaleWindow(startIso, endIso, endMs - 1)).toBe(true);
    expect(isWithinSaleWindow(startIso, endIso, endMs)).toBe(false);
    expect(isWithinSaleWindow(startIso, endIso, endMs + 1)).toBe(false);

    expect(evaluateFlashSaleStatus(makeCampaign(), startMs - 1)).toBe('upcoming');
    expect(evaluateFlashSaleStatus(makeCampaign(), startMs)).toBe('active');
    expect(evaluateFlashSaleStatus(makeCampaign(), endMs)).toBe('ended');
    expect(evaluateFlashSaleStatus(makeCampaign({ quotaUsed: 10 }), startMs)).toBe('sold_out');
    expect(evaluateFlashSaleStatus(makeCampaign({ active: false }), startMs)).toBe('inactive');
  });

  it('selects one deterministic active offer per product', () => {
    const nowMs = Date.parse('2026-11-01T11:00:00.000Z');
    const baseMinor = 10000;

    const campaigns: FlashSaleCampaign[] = [
      // Inactive or out-of-window or sold-out should be skipped
      makeCampaign({ id: 'fs_inactive', discountType: 'fixed_price', discountValue: 1, active: false }),
      makeCampaign({ id: 'fs_sold_out', discountType: 'fixed_price', discountValue: 1, quotaTotal: 5, quotaUsed: 5 }),
      makeCampaign({ id: 'fs_ended', discountType: 'fixed_price', discountValue: 1, endsAt: '2026-11-01T10:59:59.000Z' }),
      makeCampaign({ id: 'fs_upcoming', discountType: 'fixed_price', discountValue: 1, startsAt: '2026-11-01T11:00:01.000Z' }),
      // Valid overlapping candidates
      makeCampaign({ id: 'fs_10pct', discountType: 'percent', discountValue: 10 }), // 9000
      makeCampaign({ id: 'fs_25pct_later_end', discountType: 'percent', discountValue: 25, endsAt: '2026-11-01T14:00:00.000Z' }), // 7500
      makeCampaign({ id: 'fs_25pct_earlier_end_b', discountType: 'fixed', discountValue: 25, endsAt: '2026-11-01T12:00:00.000Z', createdAt: '2026-11-01T08:00:00.000Z' }), // 7500
      makeCampaign({ id: 'fs_25pct_earlier_end_a', discountType: 'fixed_price', discountValue: 75, endsAt: '2026-11-01T12:00:00.000Z', createdAt: '2026-11-01T08:00:00.000Z' }), // 7500, smallest id
    ];

    const selected = selectActiveOfferForProduct(campaigns, 'p1', baseMinor, nowMs);
    expect(selected).not.toBeNull();
    expect(selected!.effectiveUnitPriceMinor).toBe(7500);
    expect(selected!.campaign.id).toBe('fs_25pct_earlier_end_a');
  });
});

describe('packages/core — LocalPersonalizationStore', () => {
  it('stores recent views locally without PII, supports delete and opt-out, and recommends deterministically', () => {
    const storage = new MemoryStorageAdapter();
    const store = new LocalPersonalizationStore({ namespace: 'demo-shop', storage });

    expect(personalizationStorageKey('demo-shop')).toBe(`${PERSONALIZATION_STORAGE_PREFIX}demo-shop`);
    expect(personalizationStorageKey('demo-shop').startsWith('tf_app_')).toBe(false);

    store.recordView({ id: 'p1', category: 'Audio' }, '2026-11-01T10:00:00.000Z');
    store.recordView({ id: 'p2', category: 'Accessories' }, '2026-11-01T10:01:00.000Z');
    store.recordView({ id: 'p1', category: 'Audio' }, '2026-11-01T10:02:00.000Z');

    const recent = store.getRecentlyViewed();
    expect(recent.map((r) => r.productId)).toEqual(['p1', 'p2']);

    const persisted = JSON.parse(storage.getItem(personalizationStorageKey('demo-shop')) || '{}');
    expect(Object.keys(persisted).sort()).toEqual(['optedOut', 'recent']);
    expect(Object.keys(persisted.recent[0]).sort()).toEqual(['category', 'productId', 'viewedAt']);

    const catalog = [
      { id: 'p1', name: 'Headphones', category: 'Audio', price: 150, stock: 5 },
      { id: 'p2', name: 'Cable', category: 'Accessories', price: 20, stock: 10 },
      { id: 'p3', name: 'Studio Mic', category: 'Audio', price: 120, stock: 4 },
      { id: 'p4', name: 'Out of Stock Speaker', category: 'Audio', price: 200, stock: 0 },
      { id: 'p5', name: 'Travel Case', category: 'Accessories', price: 35, stock: 8 },
    ];

    const recs = store.getRecommendations(catalog, { limit: 3 });
    expect(recs.map((p) => p.id)).toEqual(['p3', 'p5']);

    // Delete single item
    store.removeViewed('p2');
    expect(store.getRecentlyViewed().map((r) => r.productId)).toEqual(['p1']);

    // Clear all history
    store.clearHistory();
    expect(store.getRecentlyViewed()).toEqual([]);

    // Opt out clears views, blocks future recording, and suppresses recommendations
    store.recordView({ id: 'p1', category: 'Audio' }, '2026-11-01T10:05:00.000Z');
    expect(store.getRecentlyViewed()).toHaveLength(1);
    store.setOptOut(true);
    expect(store.isOptedOut()).toBe(true);
    expect(store.getRecentlyViewed()).toEqual([]);
    store.recordView({ id: 'p2', category: 'Accessories' }, '2026-11-01T10:06:00.000Z');
    expect(store.getRecentlyViewed()).toEqual([]);
    expect(store.getRecommendations(catalog)).toEqual([]);

    // Re-enabling allows recording again
    store.setOptOut(false);
    store.recordView({ id: 'p2', category: 'Accessories' }, '2026-11-01T10:07:00.000Z');
    expect(store.getRecentlyViewed().map((r) => r.productId)).toEqual(['p2']);
  });
});

function createCommerceFixture(options: {
  currency?: string;
  now?: () => number;
  products: Array<{ id: string; name: string; price: number; stock: number }>;
  coupons?: Array<{
    id: string;
    code: string;
    type: 'percent' | 'fixed';
    value: number;
    minOrder?: number;
    minSubtotal?: number;
    expiresAt?: string | number | null;
    maxUses?: number | null;
    usedCount?: number;
    maxUsesPerCustomer?: number | null;
    active?: boolean;
    stackableWithFlashSale?: boolean;
  }>;
}) {
  const storage = new MemoryStorageAdapter();
  const dataEngine = new DataEngine({
    namespace: `t08-${options.currency || 'USD'}`,
    storage,
    collections: [
      {
        id: 'products',
        name: 'Products',
        fields: [
          { name: 'id', label: 'ID', type: 'string' },
          { name: 'name', label: 'Name', type: 'string', required: true },
          { name: 'price', label: 'Price', type: 'number', required: true },
          { name: 'stock', label: 'Stock', type: 'number', required: true },
        ],
        seedData: options.products,
      },
      {
        id: 'coupons',
        name: 'Coupons',
        fields: [
          { name: 'id', label: 'ID', type: 'string' },
          { name: 'code', label: 'Code', type: 'string', required: true },
          { name: 'type', label: 'Type', type: 'select', options: ['percent', 'fixed'] },
          { name: 'value', label: 'Value', type: 'number', required: true },
          { name: 'minOrder', label: 'Min Order', type: 'number' },
          { name: 'minSubtotal', label: 'Min Subtotal', type: 'number' },
          { name: 'expiresAt', label: 'Expires At', type: 'string' },
          { name: 'maxUses', label: 'Max Uses', type: 'number' },
          { name: 'usedCount', label: 'Used Count', type: 'number' },
          { name: 'maxUsesPerCustomer', label: 'Max Uses Per Customer', type: 'number' },
          { name: 'active', label: 'Active', type: 'boolean' },
          { name: 'stackableWithFlashSale', label: 'Stackable', type: 'boolean' },
        ],
        seedData: options.coupons ?? [],
      },
      {
        id: 'orders',
        name: 'Orders',
        fields: [
          { name: 'id', label: 'ID', type: 'string' },
          { name: 'orderNumber', label: 'Order #', type: 'string' },
          { name: 'customerName', label: 'Customer', type: 'string' },
          { name: 'customerEmail', label: 'Email', type: 'string' },
          { name: 'shippingAddress', label: 'Address', type: 'string' },
          { name: 'total', label: 'Total', type: 'number' },
          { name: 'status', label: 'Status', type: 'string' },
        ],
        seedData: [],
      },
    ],
  });
  const commerce = new CommerceEngine({
    dataEngine,
    namespace: `t08-${options.currency || 'USD'}`,
    storage,
    currency: options.currency,
    now: options.now,
  });
  return { commerce, dataEngine };
}

describe('packages/core — multi-currency minor units & half-up rounding policy', () => {
  it('centralizes currencyExponent lookup for zero-decimal and two-decimal currencies', () => {
    expect(currencyExponent('VND')).toBe(0);
    expect(currencyExponent('vnd')).toBe(0);
    expect(currencyExponent('  JPY  ')).toBe(0);
    expect(currencyExponent('KRW')).toBe(0);
    expect(currencyExponent('USD')).toBe(2);
    expect(currencyExponent('EUR')).toBe(2);
    expect(currencyExponent('eur')).toBe(2);
    expect(currencyExponent('')).toBe(2);
    expect(currencyExponent(undefined)).toBe(2);
  });

  it('converts minor units consistently across VND, JPY, KRW, USD, EUR with zero floating-point drift', () => {
    // Zero-decimal currencies keep integer minor units unchanged
    expect(toMinorUnits(199000, 'VND')).toBe(199000);
    expect(fromMinorUnits(199000, 'VND')).toBe(199000);
    expect(toMinorUnits(199000.5, 'VND')).toBe(199001);
    expect(toMinorUnits(1500, 'JPY')).toBe(1500);
    expect(fromMinorUnits(1500, 'JPY')).toBe(1500);
    expect(toMinorUnits(29000, 'KRW')).toBe(29000);
    expect(fromMinorUnits(29000, 'KRW')).toBe(29000);

    // Two-decimal currencies defeat IEEE-754 float traps (0.1 + 0.2, 1.005, 35.855, 19.99, 0.01)
    expect(toMinorUnits(0.1 + 0.2, 'USD')).toBe(30);
    expect(fromMinorUnits(toMinorUnits(0.1 + 0.2, 'USD'), 'USD')).toBe(0.3);
    expect(toMinorUnits(1.005, 'USD')).toBe(101);
    expect(toMinorUnits(35.855, 'EUR')).toBe(3586);
    expect(toMinorUnits(19.99, 'USD')).toBe(1999);
    expect(fromMinorUnits(1999, 'USD')).toBe(19.99);
    expect(toMinorUnits(0.01, 'EUR')).toBe(1);
    expect(fromMinorUnits(1, 'EUR')).toBe(0.01);

    // Non-finite and negative zero hygiene
    expect(toMinorUnits(NaN, 'USD')).toBe(0);
    expect(toMinorUnits(Infinity, 'VND')).toBe(0);
    expect(Object.is(toMinorUnits(-0, 'USD'), 0)).toBe(true);
    expect(Object.is(fromMinorUnits(-0, 'VND'), 0)).toBe(true);
    expect(fromMinorUnits(NaN, 'JPY')).toBe(0);
  });

  it('enforces exact half-up integer rounding without IEEE-754 drift', () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(1.5)).toBe(2);
    expect(roundHalfUp(2.4999)).toBe(2);
    expect(roundHalfUp(-0.5)).toBe(-1);
    expect(Object.is(roundHalfUp(-0.4), 0)).toBe(true);

    // Classic JS float traps where Math.round(minor * rate) under-rounds:
    // 50 * 0.29 === 14.499999999999998 in IEEE-754, exact is 14.5 -> 15
    expect(roundHalfUpRatio(50, 0.29, 1)).toBe(15);
    // 50 * 0.57 === 28.499999999999996 in IEEE-754, exact is 28.5 -> 29
    expect(roundHalfUpRatio(50, 0.57, 1)).toBe(29);
    // 25 * 0.58 === 14.499999999999998 in IEEE-754, exact is 14.5 -> 15
    expect(roundHalfUpRatio(25, 0.58, 1)).toBe(15);
    // Odd cent / VND half-up checks
    expect(roundHalfUpRatio(1, 50, 100)).toBe(1);
    expect(roundHalfUpRatio(1999, 15, 100)).toBe(300);
    expect(roundHalfUpRatio(199005, 10, 100)).toBe(19901);
  });

  it('handles multi-currency cart totals, minOrder float edge cases, 0%/100% coupons, and free-shipping boundaries', () => {
    // 1. Float drift in minOrder: 3 * 0.29 = 0.8699999999999999 in JS, must satisfy minOrder 0.87
    const usdFixture = createCommerceFixture({
      currency: 'USD',
      products: [
        { id: 'p_tiny', name: 'Sticker', price: 0.29, stock: 20 },
        { id: 'p_penny', name: 'Pin', price: 0.01, stock: 20 },
        { id: 'p_odd', name: 'Shirt', price: 19.99, stock: 20 },
      ],
      coupons: [
        { id: 'c_min', code: 'EXACT87', type: 'percent', value: 10, minOrder: 0.87, active: true },
        { id: 'c_zero', code: 'ZERO0', type: 'percent', value: 0, minOrder: 0, active: true },
        { id: 'c_full', code: 'FREE100', type: 'percent', value: 100, minOrder: 0, active: true },
        { id: 'c_over', code: 'OVER200', type: 'percent', value: 200, minOrder: 0, active: true },
      ],
    });

    expect(usdFixture.commerce.addToCart('p_tiny', 3).ok).toBe(true);
    expect(usdFixture.commerce.applyCoupon('EXACT87').ok).toBe(true);
    const t87 = usdFixture.commerce.getCartTotals({ taxRate: 0.08, shippingFee: 0.2, freeShippingMin: 10 });
    expect(t87.subtotal).toBe(0.87);
    expect(t87.discount).toBe(0.09); // 87 * 10% = 8.7 -> 9 cents
    expect(t87.shipping).toBe(0.2);
    expect(t87.tax).toBe(0.06); // 78 * 0.08 = 6.24 -> 6 cents
    expect(t87.total).toBe(1.04); // 87 - 9 + 20 + 6 = 104 cents

    // 0% coupon
    expect(usdFixture.commerce.applyCoupon('ZERO0').ok).toBe(true);
    const tZero = usdFixture.commerce.getCartTotals({ taxRate: 0.29, shippingFee: 0, freeShippingMin: 0 });
    expect(tZero.discount).toBe(0);
    expect(tZero.tax).toBe(0.25); // 87 * 0.29 = 25.23 -> 25
    expect(tZero.total).toBe(1.12);

    // 100% coupon on odd price (19.99)
    usdFixture.commerce.clearCart();
    usdFixture.commerce.addToCart('p_odd', 3); // 59.97
    expect(usdFixture.commerce.applyCoupon('FREE100').ok).toBe(true);
    const tFull = usdFixture.commerce.getCartTotals({ taxRate: 0.1, shippingFee: 5.5, freeShippingMin: 50 });
    expect(tFull.subtotal).toBe(59.97);
    expect(tFull.discount).toBe(59.97);
    expect(tFull.tax).toBe(0);
    expect(tFull.shipping).toBe(5.5); // post-discount 0 < 50
    expect(tFull.total).toBe(5.5);

    // >100% coupon clamped cleanly so total never goes negative
    expect(usdFixture.commerce.applyCoupon('OVER200').ok).toBe(true);
    const tOver = usdFixture.commerce.getCartTotals({ taxRate: 0.1, shippingFee: 0, freeShippingMin: 0 });
    expect(tOver.discount).toBe(59.97);
    expect(tOver.total).toBe(0);

    // 2. Zero-decimal currency VND with 199000 price, half-up discount/tax, free-shipping threshold
    const vndFixture = createCommerceFixture({
      currency: 'VND',
      products: [
        { id: 'v1', name: 'Ao Khoac', price: 199000, stock: 10 },
        { id: 'v2', name: 'Tat', price: 1, stock: 10 },
      ],
      coupons: [
        { id: 'vc1', code: 'GIAM15', type: 'percent', value: 15, minOrder: 100000, active: true },
        { id: 'vc2', code: 'GIAM50K', type: 'fixed', value: 50000, minOrder: 150000, active: true },
      ],
    });

    vndFixture.commerce.addToCart('v1', 2); // 398000 VND
    expect(vndFixture.commerce.applyCoupon('GIAM15').ok).toBe(true);
    const vndBelowThreshold = vndFixture.commerce.getCartTotals({
      taxRate: 0.08,
      shippingFee: 30000,
      freeShippingMin: 338301,
    });
    expect(vndBelowThreshold.subtotal).toBe(398000);
    expect(vndBelowThreshold.discount).toBe(59700); // 398000 * 15% = 59700
    expect(vndBelowThreshold.shipping).toBe(30000); // 338300 < 338301
    expect(vndBelowThreshold.tax).toBe(27064); // 338300 * 0.08 = 27064
    expect(vndBelowThreshold.total).toBe(395364);
    expect(
      vndBelowThreshold.subtotal -
        vndBelowThreshold.discount +
        vndBelowThreshold.shipping +
        vndBelowThreshold.tax,
    ).toBe(vndBelowThreshold.total);

    // Exact free-shipping threshold boundary: 338300 >= 338300 -> shipping = 0
    const vndAtThreshold = vndFixture.commerce.getCartTotals({
      taxRate: 0.08,
      shippingFee: 30000,
      freeShippingMin: 338300,
    });
    expect(vndAtThreshold.shipping).toBe(0);
    expect(vndAtThreshold.total).toBe(365364);

    // Fixed VND coupon: 50000 VND (NOT 50000 * 100!)
    expect(vndFixture.commerce.applyCoupon('GIAM50K').ok).toBe(true);
    const vndFixed = vndFixture.commerce.getCartTotals({
      taxRate: 0.1,
      shippingFee: 25000,
      freeShippingMin: 500000,
    });
    expect(vndFixed.discount).toBe(50000);
    expect(vndFixed.tax).toBe(34800); // (398000 - 50000) * 0.1 = 34800
    expect(vndFixed.total).toBe(407800);
  });

  it('bounds flash-sale effective unit prices to [0, basePrice] across currencies and invalid inputs', () => {
    // Zero-decimal VND: fixed and fixed_price must NOT multiply by 100
    expect(computeEffectiveUnitPriceMinor(199000, 'fixed', 50000, 'VND')).toBe(149000);
    expect(computeEffectiveUnitPriceMinor(199000, 'fixed', 250000, 'VND')).toBe(0);
    expect(computeEffectiveUnitPriceMinor(199000, 'fixed_price', 149000, 'VND')).toBe(149000);
    expect(computeEffectiveUnitPriceMinor(199000, 'fixed_price', 250000, 'VND')).toBe(199000);
    expect(computeEffectiveUnitPriceMinor(199000, 'percent', 15, 'VND')).toBe(169150);

    // Zero-decimal JPY
    expect(computeEffectiveUnitPriceMinor(3500, 'fixed', 500, 'JPY')).toBe(3000);
    expect(computeEffectiveUnitPriceMinor(3500, 'fixed_price', 4000, 'JPY')).toBe(3500);

    // Percent half-up IEEE-754 trap: 50 minor units at 29% off -> discount 15 -> effective 35
    expect(computeEffectiveUnitPriceMinor(50, 'percent', 29, 'USD')).toBe(35);

    // Invalid / adversarial values never exceed base or go negative
    expect(computeEffectiveUnitPriceMinor(1999, 'percent', -25, 'USD')).toBe(1999);
    expect(computeEffectiveUnitPriceMinor(1999, 'percent', 150, 'USD')).toBe(0);
    expect(computeEffectiveUnitPriceMinor(1999, 'fixed', -10, 'USD')).toBe(1999);
    expect(computeEffectiveUnitPriceMinor(1999, 'fixed_price', -5, 'USD')).toBe(1999);
    expect(computeEffectiveUnitPriceMinor(1999, 'percent', NaN, 'USD')).toBe(1999);
    expect(computeEffectiveUnitPriceMinor(1999, 'fixed', Infinity, 'USD')).toBe(1999);
    expect(computeEffectiveUnitPriceMinor(-500, 'percent', 10, 'USD')).toBe(0);

    // selectActiveOfferForProduct respects currency for VND campaigns
    const nowMs = Date.parse('2026-11-01T11:00:00.000Z');
    const vndSelected = selectActiveOfferForProduct(
      [
        makeCampaign({ id: 'vnd_fixed_price', discountType: 'fixed_price', discountValue: 150000 }),
        makeCampaign({ id: 'vnd_fixed_off', discountType: 'fixed', discountValue: 60000 }),
        makeCampaign({ id: 'vnd_pct', discountType: 'percent', discountValue: 20 }),
      ],
      'p1',
      199000,
      nowMs,
      'VND',
    );
    expect(vndSelected).not.toBeNull();
    expect(vndSelected!.campaign.id).toBe('vnd_fixed_off');
    expect(vndSelected!.effectiveUnitPriceMinor).toBe(139000);
  });

  it('validates explicit coupon + flash-sale stacking rules across all policies', () => {
    const nowMs = Date.parse('2026-11-01T11:00:00.000Z');
    const campaigns: FlashSaleCampaign[] = [
      makeCampaign({ id: 'fs_p1', productId: 'p1', discountType: 'percent', discountValue: 20 }),
    ];
    const items = [
      { productId: 'p1', baseUnitPrice: 100, quantity: 1 }, // flash sale -> $80
      { productId: 'p2', baseUnitPrice: 50, quantity: 1 }, // regular -> $50
    ];
    const coupon = { code: 'SAVE10', type: 'percent' as const, value: 10, minOrder: 0, active: true };

    // 1. stack_on_discounted: 10% off $130 = $13 -> $117
    const stacked = priceCartWithFlashSalesAndCoupon({
      items,
      currency: 'USD',
      campaigns,
      nowMs,
      coupon,
      couponStackingPolicy: 'stack_on_discounted',
      taxRate: 0.1,
      shippingFee: 10,
      freeShippingMin: 200,
    });
    expect(stacked.stacking.allowed).toBe(true);
    expect(stacked.subtotal).toBe(130);
    expect(stacked.discount).toBe(13);
    expect(stacked.shipping).toBe(10);
    expect(stacked.tax).toBe(11.7); // 11700 * 0.1 = 1170
    expect(stacked.total).toBe(138.7);
    expect(stacked.totalMinor).toBe(
      stacked.subtotalMinor - stacked.couponDiscountMinor + stacked.shippingMinor + stacked.taxMinor,
    );

    // 2. no_stack: coupon rejected when any flash-sale item is present
    const noStack = priceCartWithFlashSalesAndCoupon({
      items,
      currency: 'USD',
      campaigns,
      nowMs,
      coupon,
      couponStackingPolicy: 'no_stack',
      taxRate: 0.1,
      shippingFee: 10,
      freeShippingMin: 200,
    });
    expect(noStack.stacking.allowed).toBe(false);
    expect(noStack.stacking.reason).toMatch(/stack/i);
    expect(noStack.discount).toBe(0);
    expect(noStack.couponCode).toBeNull();
    expect(noStack.tax).toBe(13);
    expect(noStack.total).toBe(153);

    // 3. non_sale_items_only: 10% applies only to $50 non-sale item = $5
    const nonSaleOnly = priceCartWithFlashSalesAndCoupon({
      items,
      currency: 'USD',
      campaigns,
      nowMs,
      coupon,
      couponStackingPolicy: 'non_sale_items_only',
      taxRate: 0.1,
      shippingFee: 10,
      freeShippingMin: 200,
    });
    expect(nonSaleOnly.stacking.allowed).toBe(true);
    expect(nonSaleOnly.stacking.eligibleSubtotalMinor).toBe(5000);
    expect(nonSaleOnly.discount).toBe(5);
    expect(nonSaleOnly.tax).toBe(12.5); // 12500 * 0.1 = 1250
    expect(nonSaleOnly.total).toBe(147.5);

    // 4. Per-coupon stackableWithFlashSale: false overrides default stack_on_discounted
    const nonStackableCoupon = validateCouponFlashSaleStacking({
      subtotalMinor: 13000,
      flashSaleSubtotalMinor: 8000,
      nonSaleSubtotalMinor: 5000,
      hasFlashSaleItems: true,
      coupon: { ...coupon, stackableWithFlashSale: false },
      currency: 'USD',
      policy: 'stack_on_discounted',
    });
    expect(nonStackableCoupon.allowed).toBe(false);
    expect(nonStackableCoupon.couponDiscountMinor).toBe(0);

    // 5. 100%-off flash sale (flashSaleSubtotalMinor === 0, hasFlashSaleItems === true) still respects no_stack
    const freeFlashNoStack = validateCouponFlashSaleStacking({
      subtotalMinor: 5000,
      flashSaleSubtotalMinor: 0,
      nonSaleSubtotalMinor: 5000,
      hasFlashSaleItems: true,
      coupon,
      currency: 'USD',
      policy: 'no_stack',
    });
    expect(freeFlashNoStack.allowed).toBe(false);
    expect(freeFlashNoStack.couponDiscountMinor).toBe(0);

    // 6. CommerceEngine enforces stacking policy consistently in applyCoupon and getCartTotals
    const fixture = createCommerceFixture({
      currency: 'USD',
      products: [
        { id: 'p1', name: 'Jacket', price: 100, stock: 10 },
        { id: 'p2', name: 'Cap', price: 50, stock: 10 },
      ],
      coupons: [
        { id: 'c1', code: 'NOSTACK', type: 'percent', value: 10, minOrder: 0, active: true, stackableWithFlashSale: false },
      ],
    });
    fixture.commerce.addToCart('p1', 1);
    fixture.commerce.addToCart('p2', 1);
    const applyRes = fixture.commerce.applyCoupon('NOSTACK', {
      flashSalePrices: { p1: 80 },
    });
    expect(applyRes.ok).toBe(false);
    expect(applyRes.error).toMatch(/stack/i);

    // 7. CommerceEngine clamps flashSalePrices to [0, basePrice] and persists exact VND order & analytics totals
    const vndOrderFix = createCommerceFixture({
      currency: 'VND',
      products: [{ id: 'vp1', name: 'Pho Bowl', price: 199000, stock: 5 }],
      coupons: [{ id: 'vc1', code: 'OFF10', type: 'percent', value: 10, minOrder: 0, active: true }],
    });
    vndOrderFix.commerce.addToCart('vp1', 2);
    expect(vndOrderFix.commerce.applyCoupon('OFF10').ok).toBe(true);
    // Out-of-bounds flashSalePrices (> base or negative) must clamp to base 199000
    const clampedHigh = vndOrderFix.commerce.getCartTotals({
      flashSalePrices: { vp1: 250000 },
      taxRate: 0.1,
      shippingFee: 30000,
      freeShippingMin: 500000,
    });
    expect(clampedHigh.subtotal).toBe(398000);
    const clampedNeg = vndOrderFix.commerce.getCartTotals({
      flashSalePrices: { vp1: -5000 },
      taxRate: 0.1,
      shippingFee: 30000,
      freeShippingMin: 500000,
    });
    expect(clampedNeg.subtotal).toBe(398000);

    const placed = vndOrderFix.commerce.placeOrder({
      customerName: 'Minh Nguyen',
      customerEmail: 'minh@example.com',
      shippingAddress: '1 Le Loi, HCMC',
      taxRate: 0.1,
      shippingFee: 30000,
      freeShippingMin: 500000,
      flashSalePrices: { vp1: 150000 },
      couponStackingPolicy: 'stack_on_discounted',
    });
    expect(placed.ok).toBe(true);
    // 2 * 150000 = 300000; 10% coupon = 30000 -> 270000; shipping = 30000; tax 10% of 270000 = 27000; total = 327000
    expect(placed.order?.subtotal).toBe(300000);
    expect(placed.order?.discount).toBe(30000);
    expect(placed.order?.shipping).toBe(30000);
    expect(placed.order?.tax).toBe(27000);
    expect(placed.order?.total).toBe(327000);

    const analytics = vndOrderFix.commerce.getStoreAnalytics();
    expect(analytics.totalRevenue).toBe(327000);
    expect(analytics.estimatedProfit).toBe(114450); // 327000 * 0.35 = 114450 exact integer VND
  });

  it('satisfies exact minor-unit accounting and non-negativity invariants across currency/price/coupon/qty/tax matrix', () => {
    const currencies = ['VND', 'JPY', 'KRW', 'USD', 'EUR'] as const;
    const priceSets: Record<(typeof currencies)[number], number[]> = {
      VND: [1, 199000, 199005],
      JPY: [1, 999, 12500],
      KRW: [10, 19900, 199000],
      USD: [0.01, 0.1, 0.2, 19.99, 100.01],
      EUR: [0.01, 0.29, 19.99, 35.85],
    };
    const quantities = [1, 2, 3, 7];
    const couponSpecs = [
      null,
      { code: 'P0', type: 'percent' as const, value: 0, active: true },
      { code: 'P15', type: 'percent' as const, value: 15, active: true },
      { code: 'P29', type: 'percent' as const, value: 29, active: true },
      { code: 'P100', type: 'percent' as const, value: 100, active: true },
      { code: 'F_SM', type: 'fixed' as const, value: 5, active: true },
      { code: 'F_HUGE', type: 'fixed' as const, value: 1_000_000, active: true },
    ];
    const taxRates = [0, 0.08, 0.085, 0.1, 0.29];
    const policies: CouponStackingPolicy[] = ['stack_on_discounted', 'no_stack', 'non_sale_items_only'];
    const nowMs = Date.parse('2026-11-01T11:00:00.000Z');

    for (const currency of currencies) {
      const exp = currencyExponent(currency);
      const shippingFee = exp === 0 ? 30000 : 9.99;
      const freeShippingMin = exp === 0 ? 200000 : 50;

      for (const price of priceSets[currency]) {
        const campaign = makeCampaign({
          id: `fs_${currency}_${price}`,
          productId: 'p1',
          discountType: 'percent',
          discountValue: 17,
        });

        for (const qty of quantities) {
          for (const coupon of couponSpecs) {
            for (const taxRate of taxRates) {
              for (const policy of policies) {
                const res = priceCartWithFlashSalesAndCoupon({
                  items: [
                    { productId: 'p1', baseUnitPrice: price, quantity: qty },
                    { productId: 'p2', baseUnitPrice: price, quantity: 1 },
                  ],
                  currency,
                  campaigns: [campaign],
                  nowMs,
                  coupon,
                  couponStackingPolicy: policy,
                  taxRate,
                  shippingFee,
                  freeShippingMin,
                });

                // 1. Flash-sale unit price bounds: 0 <= effective <= base
                for (const line of res.items) {
                  expect(line.effectiveUnitPriceMinor).toBeGreaterThanOrEqual(0);
                  expect(line.effectiveUnitPriceMinor).toBeLessThanOrEqual(line.baseUnitPriceMinor);
                  expect(Number.isInteger(line.effectiveUnitPriceMinor)).toBe(true);
                }

                // 2. Exact minor-unit identity and non-negativity
                expect(res.totalMinor).toBeGreaterThanOrEqual(0);
                expect(res.couponDiscountMinor).toBeGreaterThanOrEqual(0);
                expect(res.couponDiscountMinor).toBeLessThanOrEqual(res.subtotalMinor);
                expect(res.totalMinor).toBe(
                  res.subtotalMinor - res.couponDiscountMinor + res.shippingMinor + res.taxMinor,
                );

                // 3. Zero drift between display totals and minor-unit totals
                const recomputedMinor =
                  toMinorUnits(res.subtotal, currency) -
                  toMinorUnits(res.discount, currency) +
                  toMinorUnits(res.shipping, currency) +
                  toMinorUnits(res.tax, currency);
                expect(recomputedMinor).toBe(res.totalMinor);
                expect(fromMinorUnits(recomputedMinor, currency)).toBe(res.total);
                expect(res.total).toBeGreaterThanOrEqual(0);

                // 4. Zero-decimal currencies never emit fractional display values
                if (exp === 0) {
                  expect(Number.isInteger(res.subtotal)).toBe(true);
                  expect(Number.isInteger(res.discount)).toBe(true);
                  expect(Number.isInteger(res.shipping)).toBe(true);
                  expect(Number.isInteger(res.tax)).toBe(true);
                  expect(Number.isInteger(res.total)).toBe(true);
                  expect(res.subtotal - res.discount + res.shipping + res.tax).toBe(res.total);
                }
              }
            }
          }
        }
      }
    }
  });
});

describe('packages/core — coupon redemption caps, minSubtotal, expiration & CSV export hardening (T25)', () => {
  it('enforces coupon expiresAt boundaries during applyCoupon, getCartTotals, and placeOrder with COUPON_EXPIRED', () => {
    const expiresIso = '2026-12-01T12:00:00.000Z';
    const expiresMs = Date.parse(expiresIso);
    let currentNowMs = expiresMs - 1;

    const { commerce, dataEngine } = createCommerceFixture({
      currency: 'USD',
      now: () => currentNowMs,
      products: [{ id: 'p1', name: 'Espresso Grinder', price: 100, stock: 5 }],
      coupons: [
        { id: 'c_exp', code: 'TIMED20', type: 'percent', value: 20, expiresAt: expiresIso, active: true },
        { id: 'c_bad_date', code: 'BADDATE', type: 'percent', value: 10, expiresAt: 'not-a-timestamp', active: true },
      ],
    });

    commerce.addToCart('p1', 1);

    // 1ms before expiration: allowed
    const beforeRes = commerce.applyCoupon('TIMED20', { nowMs: expiresMs - 1 });
    expect(beforeRes.ok).toBe(true);
    expect(beforeRes.errorCode).toBeUndefined();

    // Unparseable expiresAt fails closed with COUPON_EXPIRED
    const badDateRes = commerce.applyCoupon('BADDATE', { nowMs: expiresMs - 10_000 });
    expect(badDateRes.ok).toBe(false);
    expect(badDateRes.errorCode).toBe('COUPON_EXPIRED' satisfies CouponErrorCode);

    // At exact expiration timestamp (nowMs === expiresMs): applyCoupon rejects with COUPON_EXPIRED
    const atExpiryRes = commerce.applyCoupon('TIMED20', { nowMs: expiresMs });
    expect(atExpiryRes.ok).toBe(false);
    expect(atExpiryRes.errorCode).toBe('COUPON_EXPIRED');

    // Past expiration timestamp: getCartTotals drops expired coupon while keeping minor-unit invariant
    const totalsAtExpiry = commerce.getCartTotals({ nowMs: expiresMs, taxRate: 0.1, shippingFee: 10, freeShippingMin: 200 });
    expect(totalsAtExpiry.couponCode).toBeNull();
    expect(totalsAtExpiry.discount).toBe(0);
    expect(toMinorUnits(totalsAtExpiry.total, 'USD')).toBe(
      toMinorUnits(totalsAtExpiry.subtotal, 'USD') -
        toMinorUnits(totalsAtExpiry.discount, 'USD') +
        toMinorUnits(totalsAtExpiry.shipping, 'USD') +
        toMinorUnits(totalsAtExpiry.tax, 'USD'),
    );

    // Checkout after coupon applied earlier expires before checkout -> rejected with COUPON_EXPIRED, stock untouched
    currentNowMs = expiresMs;
    const checkoutExpired = commerce.placeOrder({
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      shippingAddress: '100 Main St',
      nowMs: expiresMs,
    });
    expect(checkoutExpired.ok).toBe(false);
    expect(checkoutExpired.errorCode).toBe('COUPON_EXPIRED');
    expect(dataEngine.listRecords('orders')).toHaveLength(0);
    expect(dataEngine.listRecords('products').find((p) => p.id === 'p1')?.stock).toBe(5);

    // Checkout 1ms before expiration succeeds and preserves exact minor-unit invariant
    currentNowMs = expiresMs - 1;
    const checkoutOk = commerce.placeOrder({
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      shippingAddress: '100 Main St',
      taxRate: 0.08,
      shippingFee: 9.99,
      freeShippingMin: 100,
      nowMs: expiresMs - 1,
    });
    expect(checkoutOk.ok).toBe(true);
    expect(checkoutOk.order?.discount).toBe(20);
    expect(toMinorUnits(Number(checkoutOk.order?.total), 'USD')).toBe(
      toMinorUnits(Number(checkoutOk.order?.subtotal), 'USD') -
        toMinorUnits(Number(checkoutOk.order?.discount), 'USD') +
        toMinorUnits(Number(checkoutOk.order?.shipping), 'USD') +
        toMinorUnits(Number(checkoutOk.order?.tax), 'USD'),
    );
  });

  it('enforces minSubtotal (and legacy minOrder) boundaries during applyCoupon and checkout with COUPON_MIN_SUBTOTAL', () => {
    const usd = createCommerceFixture({
      currency: 'USD',
      products: [
        { id: 'p_4999', name: 'Kettle', price: 49.99, stock: 10 },
        { id: 'p_0001', name: 'Filter', price: 0.01, stock: 10 },
      ],
      coupons: [
        { id: 'c_minsub', code: 'MIN50', type: 'fixed', value: 10, minSubtotal: 50, active: true },
        { id: 'c_minord', code: 'LEGACY50', type: 'percent', value: 10, minOrder: 50, active: true },
      ],
    });

    // 1 cent below minSubtotal ($49.99 < $50.00) -> rejected with COUPON_MIN_SUBTOTAL
    usd.commerce.addToCart('p_4999', 1);
    const belowMinSub = usd.commerce.applyCoupon('MIN50');
    expect(belowMinSub.ok).toBe(false);
    expect(belowMinSub.errorCode).toBe('COUPON_MIN_SUBTOTAL');

    const belowLegacy = usd.commerce.applyCoupon('LEGACY50');
    expect(belowLegacy.ok).toBe(false);
    expect(belowLegacy.errorCode).toBe('COUPON_MIN_SUBTOTAL');

    // Exact boundary ($49.99 + $0.01 = $50.00) -> allowed
    usd.commerce.addToCart('p_0001', 1);
    expect(usd.commerce.applyCoupon('MIN50').ok).toBe(true);

    // Cart mutated below minSubtotal before checkout -> placeOrder rejects with COUPON_MIN_SUBTOTAL & preserves stock
    usd.commerce.removeFromCart('p_0001');
    const failedCheckout = usd.commerce.placeOrder({
      customerName: 'Bob',
      customerEmail: 'bob@example.com',
      shippingAddress: '200 Oak Ave',
      taxRate: 0.08,
      shippingFee: 5,
      freeShippingMin: 100,
    });
    expect(failedCheckout.ok).toBe(false);
    expect(failedCheckout.errorCode).toBe('COUPON_MIN_SUBTOTAL');
    expect(usd.dataEngine.listRecords('orders')).toHaveLength(0);
    expect(usd.dataEngine.listRecords('products').find((p) => p.id === 'p_4999')?.stock).toBe(10);

    // Restore exact $50.00 subtotal -> checkout succeeds with exact integer arithmetic
    usd.commerce.addToCart('p_0001', 1);
    const okCheckout = usd.commerce.placeOrder({
      customerName: 'Bob',
      customerEmail: 'bob@example.com',
      shippingAddress: '200 Oak Ave',
      taxRate: 0.085,
      shippingFee: 7.5,
      freeShippingMin: 100,
    });
    expect(okCheckout.ok).toBe(true);
    expect(okCheckout.order?.subtotal).toBe(50);
    expect(okCheckout.order?.discount).toBe(10);
    expect(toMinorUnits(Number(okCheckout.order?.total), 'USD')).toBe(
      toMinorUnits(Number(okCheckout.order?.subtotal), 'USD') -
        toMinorUnits(Number(okCheckout.order?.discount), 'USD') +
        toMinorUnits(Number(okCheckout.order?.shipping), 'USD') +
        toMinorUnits(Number(okCheckout.order?.tax), 'USD'),
    );

    // Zero-decimal VND boundary: 99,999 < 100,000 fails; 100,000 succeeds
    const vnd = createCommerceFixture({
      currency: 'VND',
      products: [
        { id: 'v_99999', name: 'Ca Phe', price: 99999, stock: 5 },
        { id: 'v_1', name: 'Duong', price: 1, stock: 5 },
      ],
      coupons: [{ id: 'vc_min', code: 'VND100K', type: 'fixed', value: 15000, minSubtotal: 100000, active: true }],
    });
    vnd.commerce.addToCart('v_99999', 1);
    const vndBelow = vnd.commerce.applyCoupon('VND100K');
    expect(vndBelow.ok).toBe(false);
    expect(vndBelow.errorCode).toBe('COUPON_MIN_SUBTOTAL');
    vnd.commerce.addToCart('v_1', 1);
    expect(vnd.commerce.applyCoupon('VND100K').ok).toBe(true);
  });

  it('enforces global maxUses and per-customer maxUsesPerCustomer caps with COUPON_USAGE_LIMIT', () => {
    const { commerce, dataEngine } = createCommerceFixture({
      currency: 'USD',
      products: [{ id: 'p1', name: 'Mechanical Keyboard', price: 80, stock: 10 }],
      coupons: [
        { id: 'c_cap2', code: 'CAP2', type: 'fixed', value: 15, maxUses: 2, active: true },
        { id: 'c_zero', code: 'ZEROUSES', type: 'percent', value: 10, maxUses: 0, active: true },
        { id: 'c_seeded', code: 'EXHAUSTED', type: 'percent', value: 10, maxUses: 3, usedCount: 3, active: true },
        {
          id: 'c_per_cust',
          code: 'ONCEPERUSER',
          type: 'percent',
          value: 25,
          maxUses: 5,
          maxUsesPerCustomer: 1,
          active: true,
        },
      ],
    });

    commerce.addToCart('p1', 1);

    // maxUses: 0 and seeded usedCount >= maxUses immediately fail with COUPON_USAGE_LIMIT
    const zeroRes = commerce.applyCoupon('ZEROUSES');
    expect(zeroRes.ok).toBe(false);
    expect(zeroRes.errorCode).toBe('COUPON_USAGE_LIMIT');

    const seededRes = commerce.applyCoupon('EXHAUSTED');
    expect(seededRes.ok).toBe(false);
    expect(seededRes.errorCode).toBe('COUPON_USAGE_LIMIT');

    // Global maxUses: 2 -> first two redemptions succeed, third fails
    expect(commerce.applyCoupon('CAP2').ok).toBe(true);
    const order1 = commerce.placeOrder({
      customerName: 'User One',
      customerEmail: 'one@example.com',
      shippingAddress: '1 First St',
      idempotencyKey: 'cap2-order-1',
    });
    expect(order1.ok).toBe(true);
    expect(order1.order?.discount).toBe(15);
    expect(dataEngine.listRecords('coupons').find((c) => c.id === 'c_cap2')?.usedCount).toBe(1);

    // Idempotent retry of order 1 still returns existing order cleanly
    const order1Retry = commerce.placeOrder({
      customerName: 'User One',
      customerEmail: 'one@example.com',
      shippingAddress: '1 First St',
      idempotencyKey: 'cap2-order-1',
    });
    expect(order1Retry.ok).toBe(true);
    expect(order1Retry.duplicate).toBe(true);
    expect(order1Retry.order?.id).toBe(order1.order?.id);

    // Second redemption hits cap = 2
    commerce.addToCart('p1', 1);
    expect(commerce.applyCoupon('CAP2').ok).toBe(true);
    const order2 = commerce.placeOrder({
      customerName: 'User Two',
      customerEmail: 'two@example.com',
      shippingAddress: '2 Second St',
      idempotencyKey: 'cap2-order-2',
    });
    expect(order2.ok).toBe(true);
    expect(dataEngine.listRecords('coupons').find((c) => c.id === 'c_cap2')?.usedCount).toBe(2);

    // Third attempt fails at applyCoupon with COUPON_USAGE_LIMIT
    commerce.addToCart('p1', 1);
    const thirdApply = commerce.applyCoupon('CAP2');
    expect(thirdApply.ok).toBe(false);
    expect(thirdApply.errorCode).toBe('COUPON_USAGE_LIMIT');

    // Per-customer cap (maxUsesPerCustomer: 1): Alice succeeds once, blocked on 2nd attempt; Bob still allowed
    expect(commerce.applyCoupon('ONCEPERUSER', { customerEmail: 'alice@example.com' }).ok).toBe(true);
    const aliceOrder1 = commerce.placeOrder({
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      shippingAddress: '10 Pine Rd',
    });
    expect(aliceOrder1.ok).toBe(true);
    expect(aliceOrder1.order?.discount).toBe(20); // 25% of $80

    // Alice blocked at applyCoupon when email is provided (case-insensitive)
    commerce.addToCart('p1', 1);
    const aliceApply2 = commerce.applyCoupon('ONCEPERUSER', { customerEmail: 'ALICE@example.com' });
    expect(aliceApply2.ok).toBe(false);
    expect(aliceApply2.errorCode).toBe('COUPON_USAGE_LIMIT');

    // Even if applied without email, checkout enforces per-customer cap and leaves stock intact
    const stockBeforeBlockedCheckout = Number(
      dataEngine.listRecords('products').find((p) => p.id === 'p1')?.stock,
    );
    expect(commerce.applyCoupon('ONCEPERUSER').ok).toBe(true);
    const aliceOrder2 = commerce.placeOrder({
      customerName: 'Alice',
      customerEmail: 'ALICE@example.com',
      shippingAddress: '10 Pine Rd',
    });
    expect(aliceOrder2.ok).toBe(false);
    expect(aliceOrder2.errorCode).toBe('COUPON_USAGE_LIMIT');
    expect(dataEngine.listRecords('products').find((p) => p.id === 'p1')?.stock).toBe(
      stockBeforeBlockedCheckout,
    );

    // Bob (distinct customer) succeeds with the same coupon
    const bobOrder = commerce.placeOrder({
      customerName: 'Bob',
      customerEmail: 'bob@example.com',
      shippingAddress: '20 Maple Rd',
    });
    expect(bobOrder.ok).toBe(true);
    expect(bobOrder.order?.discount).toBe(20);

    // Exhaustion between applyCoupon and placeOrder (race simulation): coupon capped while in cart
    dataEngine.createRecord('coupons', {
      id: 'c_race',
      code: 'RACE1',
      type: 'fixed',
      value: 5,
      maxUses: 1,
      usedCount: 0,
      active: true,
    });
    commerce.addToCart('p1', 1);
    expect(commerce.applyCoupon('RACE1').ok).toBe(true);
    // Simulate another checkout consuming the final slot before placeOrder executes
    dataEngine.updateRecord('coupons', 'c_race', { usedCount: 1 });
    const stockBeforeRace = Number(dataEngine.listRecords('products').find((p) => p.id === 'p1')?.stock);
    const raceCheckout = commerce.placeOrder({
      customerName: 'Charlie',
      customerEmail: 'charlie@example.com',
      shippingAddress: '30 Cedar Ave',
    });
    expect(raceCheckout.ok).toBe(false);
    expect(raceCheckout.errorCode).toBe('COUPON_USAGE_LIMIT');
    expect(dataEngine.listRecords('products').find((p) => p.id === 'p1')?.stock).toBe(stockBeforeRace);

    // Deterministic validation precedence: expired takes priority over usage limit and minSubtotal
    const precedence = validateCouponFlashSaleStacking({
      subtotalMinor: 1000,
      flashSaleSubtotalMinor: 0,
      nonSaleSubtotalMinor: 1000,
      coupon: {
        code: 'MULTI',
        type: 'percent',
        value: 10,
        minSubtotal: 50,
        expiresAt: '2026-01-01T00:00:00.000Z',
        maxUses: 1,
        usedCount: 1,
        active: true,
      },
      nowMs: Date.parse('2026-06-01T00:00:00.000Z'),
      currency: 'USD',
    });
    expect(precedence.allowed).toBe(false);
    expect(precedence.errorCode).toBe('COUPON_EXPIRED');
  });

  it('sanitizes formula-injection payloads across customer, product, and address cells in CSV order export', () => {
    const { commerce, dataEngine } = createCommerceFixture({
      currency: 'USD',
      products: [
        { id: 'p_evil', name: '=CMD|"/C calc"!A0', price: 50, stock: 5 },
      ],
      coupons: [
        { id: 'c_ok', code: 'SAFE10', type: 'percent', value: 10, minSubtotal: 20, active: true },
      ],
    });

    commerce.addToCart('p_evil', 2);
    expect(commerce.applyCoupon('SAFE10').ok).toBe(true);

    const evilCustomer = '=CMD|"/C calc"!A0';
    const evilAddress = '@SUM(1+1)*cmd|"/C calc"!A0, "Suite 9"\nLine 2';
    const evilPayment = '+HYPERLINK("https://evil.example","Pay")';

    const placed = commerce.placeOrder({
      customerName: evilCustomer,
      customerEmail: 'buyer@example.com',
      shippingAddress: evilAddress,
      paymentMethod: evilPayment,
      taxRate: 0.08,
      shippingFee: 9.99,
      freeShippingMin: 200,
    });
    expect(placed.ok).toBe(true);

    // Also seed a raw order with leading-whitespace/control formula triggers in itemsSummary & customerName
    dataEngine.createRecord('orders', {
      id: 'ord_raw_inject',
      orderNumber: '-2+3',
      customerName: '\t=1+1',
      customerEmail: '  =evil@example.com',
      shippingAddress: '\r@SUM(A1:A2)',
      paymentMethod: '-Cash',
      itemsSummary: '=CMD|"/C powershell"!A0',
      productNames: '+CMD|"/C calc"!A0',
      couponCode: '=COUPON()',
      subtotal: 100,
      discount: 10,
      shipping: 5,
      tax: 7.2,
      total: 102.2,
      status: 'Pending',
      createdAt: '2026-12-01',
    });

    const csv = commerce.exportOrdersCsv();
    const firstLine = csv.split('\n')[0];
    expect(firstLine).toBe(ORDER_CSV_COLUMNS.map((c) => sanitizeCsvCell(c)).join(','));

    // Every formula-injection string must be neutralized via sanitizeCsvCell()
    expect(csv).toContain(sanitizeCsvCell(evilCustomer));
    expect(csv).toContain(sanitizeCsvCell(evilAddress));
    expect(csv).toContain(sanitizeCsvCell(evilPayment));
    expect(csv).toContain(sanitizeCsvCell('=CMD|"/C calc"!A0'));
    expect(csv).toContain(sanitizeCsvCell('\t=1+1'));
    expect(csv).toContain(sanitizeCsvCell('\r@SUM(A1:A2)'));
    expect(csv).toContain(sanitizeCsvCell('=CMD|"/C powershell"!A0'));
    expect(csv).toContain(sanitizeCsvCell('+CMD|"/C calc"!A0'));
    expect(csv).toContain(sanitizeCsvCell('-2+3'));
    expect(csv).toContain(sanitizeCsvCell('=COUPON()'));

    // Raw unescaped formula cell starters must never appear right after a delimiter or newline
    expect(csv).not.toContain(',=CMD|');
    expect(csv).not.toContain(',@SUM(');
    expect(csv).not.toContain(',+HYPERLINK(');
    expect(csv).not.toContain(',-2+3,');

    // Exact numeric totals remain uncorrupted and satisfy minor-unit accounting invariant
    expect(placed.order?.subtotal).toBe(100);
    expect(placed.order?.discount).toBe(10);
    expect(placed.order?.shipping).toBe(9.99);
    expect(placed.order?.tax).toBe(7.2);
    expect(placed.order?.total).toBe(107.19);
    expect(csv).toContain(',100,10,9.99,7.2,107.19');

    // Standalone exportOrdersToCsv supports status filtering and custom sanitized columns
    const filteredCsv = exportOrdersToCsv(dataEngine.listRecords('orders'), {
      status: 'pending',
      columns: ['orderNumber', '=evilHeader', 'customerName'],
    });
    const filteredLines = filteredCsv.split('\n');
    expect(filteredLines).toHaveLength(2);
    expect(filteredLines[0]).toBe("orderNumber,'=evilHeader,customerName");
    expect(filteredLines[1]).toBe("'-2+3,,'\t=1+1");
  });
});
