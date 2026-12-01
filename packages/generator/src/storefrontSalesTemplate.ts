export const STOREFRONT_SALES_TSX = String.raw`import React, { useEffect, useMemo, useState } from 'react';
import { ComponentNode, formatCurrency, useRuntime } from '../runtime/AppRuntime';

interface PublicOffer {
  id: string;
  title: string;
  productId: string;
  productName: string;
  discountType: 'percent' | 'fixed' | 'fixed_price';
  discountValue: number;
  originalUnitPrice: number | null;
  effectiveUnitPrice: number | null;
  startsAt: string;
  endsAt: string;
  quotaTotal: number;
  quotaUsed: number;
  quotaRemaining: number;
  maxPerOrder: number | null;
  status: 'active' | 'upcoming';
}

interface ViewedEntry {
  productId: string;
  category: string;
  viewedAt: string;
}

interface LocalPersonalizationState {
  optedOut: boolean;
  recent: ViewedEntry[];
}

const STORAGE_PREFIX = 'tf_device_personalization_';
const MAX_RECENT = 12;

function getStorageKey(projectId: string): string {
  return STORAGE_PREFIX + projectId;
}

function loadPersonalization(projectId: string): LocalPersonalizationState {
  try {
    const raw = localStorage.getItem(getStorageKey(projectId));
    if (!raw) return { optedOut: false, recent: [] };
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
          .slice(0, MAX_RECENT)
      : [];
    return { optedOut, recent };
  } catch {
    return { optedOut: false, recent: [] };
  }
}

function savePersonalization(projectId: string, state: LocalPersonalizationState): void {
  try {
    localStorage.setItem(
      getStorageKey(projectId),
      JSON.stringify({
        optedOut: state.optedOut,
        recent: state.optedOut ? [] : state.recent,
      }),
    );
  } catch {
    // ignore storage errors
  }
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function findDetailPageTarget(pages: Array<{ id: string; components: Record<string, unknown> }>): string | null {
  for (const page of pages) {
    const comps = Object.values((page.components || {}) as Record<string, ComponentNode>);
    if (comps.some((c) => c.templateId === 'ecom.product_detail')) {
      return page.id;
    }
  }
  return null;
}

export const StorefrontSalesPanel: React.FC<{ mode: 'catalog' | 'detail' }> = ({ mode }) => {
  const runtime = useRuntime();
  const projectId = runtime.project.id;
  const products = runtime.getRecords('products');
  const detailPageTarget = useMemo(
    () => findDetailPageTarget(runtime.project.pages),
    [runtime.project.pages],
  );

  const [offers, setOffers] = useState<{ active: PublicOffer[]; upcoming: PublicOffer[] }>({
    active: [],
    upcoming: [],
  });
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshTick, setRefreshTick] = useState(0);
  const [personalization, setPersonalization] = useState<LocalPersonalizationState>(() =>
    loadPersonalization(projectId),
  );

  useEffect(() => {
    setPersonalization(loadPersonalization(projectId));
  }, [projectId]);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    fetch('/api/flash-sales', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !data || !data.ok) return;
        const parsedServer = Date.parse(String(data.serverTime || ''));
        if (Number.isFinite(parsedServer)) {
          setClockOffsetMs(parsedServer - Date.now());
        }
        setOffers({
          active: Array.isArray(data.active) ? data.active : [],
          upcoming: Array.isArray(data.upcoming) ? data.upcoming : [],
        });
      })
      .catch(() => {
        // Static/offline mode without API server
      });
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [refreshTick]);

  useEffect(() => {
    if (offers.active.length === 0 && offers.upcoming.length === 0) return;
    const timer = window.setInterval(() => {
      const authoritativeNow = Date.now() + clockOffsetMs;
      setNowMs(authoritativeNow);
      const anyEnded = offers.active.some((o) => authoritativeNow >= Date.parse(o.endsAt));
      const anyStarted = offers.upcoming.some((o) => authoritativeNow >= Date.parse(o.startsAt));
      if (anyEnded || anyStarted) {
        setRefreshTick((t) => t + 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [offers, clockOffsetMs]);

  const activeDetailProduct = useMemo(() => {
    if (mode !== 'detail' || products.length === 0) return null;
    return products.find((p) => String(p.id) === runtime.selectedProductId) ?? products[0];
  }, [mode, products, runtime.selectedProductId]);

  const activeDetailId = activeDetailProduct ? String(activeDetailProduct.id) : '';
  const activeDetailCategory = activeDetailProduct ? String(activeDetailProduct.category || '') : '';

  useEffect(() => {
    if (mode !== 'detail' || !activeDetailId) return;
    setPersonalization((prev) => {
      if (prev.optedOut) return prev;
      const next: LocalPersonalizationState = {
        optedOut: false,
        recent: [
          { productId: activeDetailId, category: activeDetailCategory, viewedAt: new Date().toISOString() },
          ...prev.recent.filter((r) => r.productId !== activeDetailId),
        ].slice(0, MAX_RECENT),
      };
      savePersonalization(projectId, next);
      return next;
    });
  }, [mode, activeDetailId, activeDetailCategory, projectId]);

  const openProduct = (productId: string) => {
    runtime.selectProduct(productId);
    if (detailPageTarget) {
      runtime.navigate(detailPageTarget);
    }
  };

  const removeViewedItem = (productId: string) => {
    setPersonalization((prev) => {
      const next: LocalPersonalizationState = {
        optedOut: prev.optedOut,
        recent: prev.recent.filter((r) => r.productId !== productId),
      };
      savePersonalization(projectId, next);
      return next;
    });
  };

  const clearHistory = () => {
    setPersonalization((prev) => {
      const next: LocalPersonalizationState = { optedOut: prev.optedOut, recent: [] };
      savePersonalization(projectId, next);
      return next;
    });
  };

  const toggleOptOut = () => {
    setPersonalization((prev) => {
      const nextOptOut = !prev.optedOut;
      const next: LocalPersonalizationState = {
        optedOut: nextOptOut,
        recent: nextOptOut ? [] : prev.recent,
      };
      savePersonalization(projectId, next);
      return next;
    });
  };

  const recentProducts = useMemo(() => {
    if (personalization.optedOut) return [];
    const byId = new Map(products.map((p) => [String(p.id), p]));
    return personalization.recent
      .map((entry) => byId.get(entry.productId))
      .filter((p): p is Record<string, unknown> => Boolean(p));
  }, [personalization, products]);

  const recommendations = useMemo(() => {
    if (personalization.optedOut || personalization.recent.length === 0) return [];
    const excluded = new Set(personalization.recent.map((r) => r.productId));
    if (activeDetailId) excluded.add(activeDetailId);

    const catWeights = new Map<string, number>();
    let priceSum = 0;
    let priceCount = 0;
    const byId = new Map(products.map((p) => [String(p.id), p]));

    personalization.recent.forEach((entry, idx) => {
      const cat = entry.category.trim().toLowerCase();
      if (cat) catWeights.set(cat, (catWeights.get(cat) ?? 0) + (personalization.recent.length - idx));
      const p = byId.get(entry.productId);
      if (p && Number.isFinite(Number(p.price))) {
        priceSum += Number(p.price);
        priceCount += 1;
      }
    });
    const avgPrice = priceCount > 0 ? priceSum / priceCount : 0;

    return products
      .filter((p) => {
        const pid = String(p.id || '');
        if (!pid || excluded.has(pid)) return false;
        const stockRaw = p.stock ?? p.quantity;
        const stock = stockRaw === undefined || stockRaw === null ? 1 : Number(stockRaw);
        return Number.isFinite(stock) && stock > 0;
      })
      .map((p) => {
        const cat = String(p.category || '').trim().toLowerCase();
        const catScore = catWeights.get(cat) ?? 0;
        const priceDiff = avgPrice > 0 ? Math.abs(Number(p.price || 0) - avgPrice) : 0;
        return { product: p, catScore, priceDiff };
      })
      .sort((a, b) => {
        if (b.catScore !== a.catScore) return b.catScore - a.catScore;
        if (a.priceDiff !== b.priceDiff) return a.priceDiff - b.priceDiff;
        return String(a.product.id).localeCompare(String(b.product.id));
      })
      .slice(0, 3)
      .map((item) => item.product);
  }, [personalization, products, activeDetailId]);

  const detailOffer = useMemo(() => {
    if (!activeDetailId) return null;
    return offers.active.find((o) => o.productId === activeDetailId) ?? null;
  }, [offers.active, activeDetailId]);

  const showOffersSection = mode === 'catalog' && (offers.active.length > 0 || offers.upcoming.length > 0);
  const showDetailBanner = mode === 'detail' && Boolean(detailOffer);
  const showPersonalization = !personalization.optedOut
    ? recentProducts.length > 0 || recommendations.length > 0 || mode === 'catalog' || mode === 'detail'
    : true;

  return (
    <div className="flex flex-col gap-4 w-full" data-tf-storefront-sales={mode}>
      {showDetailBanner && detailOffer && (
        <section
          aria-label="Active flash sale offer"
          style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: String(runtime.project.theme.borderRadius) + 'px' }}
          className="border border-amber-500/40 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold uppercase tracking-wide text-amber-600">
              Flash Sale Live · {detailOffer.title}
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-extrabold" style={{ color: runtime.project.theme.primaryColor }}>
                {formatCurrency(Number(detailOffer.effectiveUnitPrice ?? 0))}
              </span>
              {detailOffer.originalUnitPrice !== null && (
                <span className="text-xs line-through opacity-60">
                  {formatCurrency(detailOffer.originalUnitPrice)}
                </span>
              )}
              <span className="text-xs opacity-75">
                · {detailOffer.quotaRemaining} of {detailOffer.quotaTotal} left
              </span>
            </div>
          </div>
          <div className="text-xs font-mono px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 font-semibold">
            Ends in {formatCountdown(Date.parse(detailOffer.endsAt) - nowMs)}
          </div>
        </section>
      )}

      {showOffersSection && (
        <section
          aria-label="Flash sales"
          style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: String(runtime.project.theme.borderRadius) + 'px' }}
          className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">Flash Sales &amp; Upcoming Drops</h2>
            <span className="text-xs opacity-70">Synced to server time</span>
          </div>

          {offers.active.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {offers.active.map((offer) => {
                const remainingMs = Math.max(0, Date.parse(offer.endsAt) - nowMs);
                return (
                  <div key={offer.id} className="border border-amber-500/35 rounded-xl p-3 flex flex-col justify-between gap-2">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700">
                          Ends in {formatCountdown(remainingMs)}
                        </span>
                        <span className="text-[11px] opacity-75">{offer.quotaRemaining} left</span>
                      </div>
                      <div className="font-semibold text-sm">{offer.productName}</div>
                      <div className="text-xs opacity-75">{offer.title}</div>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="font-bold text-base" style={{ color: runtime.project.theme.primaryColor }}>
                          {formatCurrency(Number(offer.effectiveUnitPrice ?? 0))}
                        </span>
                        {offer.originalUnitPrice !== null && (
                          <span className="text-xs line-through opacity-55">
                            {formatCurrency(offer.originalUnitPrice)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openProduct(offer.productId)}
                        className="px-3 py-1.5 rounded-lg border text-xs font-medium"
                      >
                        View Deal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const res = runtime.addToCart(offer.productId, 1, { id: offer.id, unitPrice: Number(offer.effectiveUnitPrice) });
                          runtime.showNotification(res.ok ? 'Added deal to cart' : res.error || 'Error', res.ok ? 'success' : 'error');
                        }}
                        style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                        className="flex-1 py-1.5 rounded-lg text-xs font-semibold"
                      >
                        Add Deal
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {offers.upcoming.length > 0 && (
            <div className="flex flex-col gap-2 pt-1">
              <div className="text-xs font-semibold uppercase tracking-wide opacity-70">Upcoming</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {offers.upcoming.map((offer) => {
                  const startsInMs = Math.max(0, Date.parse(offer.startsAt) - nowMs);
                  return (
                    <div key={offer.id} className="border border-slate-200/70 rounded-lg p-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold">{offer.productName}</div>
                        <div className="opacity-70">{offer.title} · Starts in {formatCountdown(startsInMs)}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openProduct(offer.productId)}
                        className="px-2.5 py-1 rounded border text-[11px] font-medium shrink-0"
                      >
                        View Product
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {showPersonalization && (
        <section
          aria-label="Device-local personalization"
          style={{ backgroundColor: runtime.project.theme.surfaceColor, borderRadius: String(runtime.project.theme.borderRadius) + 'px' }}
          className="border border-slate-200/70 rounded-xl p-4 shadow-sm flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold">On-Device Browsing History &amp; Picks</h2>
              <p className="text-[11px] opacity-70">Saved only on this device. No personal info collected or sent.</p>
            </div>
            <div className="flex items-center gap-2">
              {!personalization.optedOut && recentProducts.length > 0 && (
                <button
                  type="button"
                  onClick={clearHistory}
                  className="px-2.5 py-1 rounded border text-xs"
                >
                  Clear History
                </button>
              )}
              <button
                type="button"
                onClick={toggleOptOut}
                className="px-2.5 py-1 rounded border text-xs font-medium"
              >
                {personalization.optedOut ? 'Enable Personalization' : 'Opt Out'}
              </button>
            </div>
          </div>

          {personalization.optedOut ? (
            <div className="text-xs opacity-70">
              Personalization is turned off on this device. Browsing history has been cleared.
            </div>
          ) : (
            <>
              {recentProducts.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <div className="text-xs font-semibold opacity-75">Recently Viewed</div>
                  <div className="flex flex-wrap gap-2">
                    {recentProducts.map((prod) => {
                      const pid = String(prod.id);
                      return (
                        <div key={pid} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs">
                          <button
                            type="button"
                            onClick={() => openProduct(pid)}
                            className="font-medium hover:underline"
                          >
                            {String(prod.name || prod.title)} ({formatCurrency(Number(prod.price || 0))})
                          </button>
                          <button
                            type="button"
                            aria-label={'Remove ' + String(prod.name || prod.title) + ' from history'}
                            onClick={() => removeViewedItem(pid)}
                            className="opacity-60 hover:opacity-100 px-1"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {recommendations.length > 0 && (
                <div className="flex flex-col gap-2">
                  <div className="text-xs font-semibold opacity-75">Recommended For You</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {recommendations.map((prod) => {
                      const pid = String(prod.id);
                      return (
                        <div key={pid} className="border border-slate-200/70 rounded-lg p-3 flex flex-col justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold">{String(prod.name || prod.title)}</div>
                            <div className="opacity-70">{String(prod.category || 'Item')} · {formatCurrency(Number(prod.price || 0))}</div>
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => openProduct(pid)}
                              className="px-2.5 py-1 rounded border font-medium"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const r = runtime.addToCart(pid, 1);
                                runtime.showNotification(r.ok ? 'Added to cart' : r.error || 'Error', r.ok ? 'success' : 'error');
                              }}
                              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                              className="flex-1 py-1 rounded font-semibold"
                            >
                              Add to Cart
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
};
`;
