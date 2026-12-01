import { describe, expect, it } from 'vitest';
import {
  computeEffectiveUnitPriceMinor,
  evaluateFlashSaleStatus,
  isWithinSaleWindow,
  LocalPersonalizationStore,
  MemoryStorageAdapter,
  PERSONALIZATION_STORAGE_PREFIX,
  personalizationStorageKey,
  selectActiveOfferForProduct,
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
