import React, { useMemo, useRef, useState } from 'react';
import { DEMO_PACKS, mediaPath, STOREFRONT_STORIES, type TemplateDefinition } from '@templateforge/core';
import {
  computeInlineStyle,
  formatCurrency,
  isVisible,
  renderLucideIcon,
} from '../runtime/helpers.js';

export const ecommerceTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'ecom.store_navbar',
      name: 'Store Navigation Bar',
      category: 'Ecommerce',
      description: 'E-commerce header bar with store brand, page links, live shopping cart count badge, and user badge.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['ecommerce.navbar', 'shop.navbar', 'navigation.header', 'navigation.mega_menu', 'navigation.breadcrumb'],
      tags: ['ecommerce', 'shop', 'store', 'navbar', 'cart'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        brandName: { type: 'string', label: 'Store Name', default: 'NovaStore' },
        cartPage: { type: 'page', label: 'Cart / Checkout Page', default: 'Cart & Checkout' },
        accountPage: { type: 'page', label: 'Account Page', default: 'Account' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const { theme, pages, presentation } = runtime.project;
      const isDark = theme.mode === 'dark';
      const brand = String(instance.props.brandName || runtime.project.name);
      const cartPage = String(instance.props.cartPage || '');
      const totals = runtime.getCartTotals();
      const cinematic = presentation === 'cinematic';
      const isAdmin = runtime.currentUser?.role === 'admin';
      const navPages = cinematic
        ? pages.filter((p) => isAdmin || !/admin/i.test(p.name || p.id || p.slug || ''))
        : pages;

      if (!cinematic) {
        return (
          <header
            style={computeInlineStyle(instance, {
              backgroundColor: theme.surfaceColor,
              borderRadius: `${theme.borderRadius}px`,
            })}
            className={`tf-store-navbar w-full border px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm ${
              isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center text-white"
                style={{ backgroundColor: theme.primaryColor }}
              >
                {renderLucideIcon('ShoppingBag', 16)}
              </span>
              <span className="font-bold text-base tracking-tight">{brand}</span>
            </div>

            <nav className="flex flex-wrap items-center gap-1.5">
              {pages.map((p) => {
                const active = p.id === runtime.activePageId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => runtime.navigate(p.id)}
                    data-cinematic-role="nav"
                    aria-current={active ? 'page' : undefined}
                    style={active ? { backgroundColor: theme.primaryColor, color: '#ffffff' } : undefined}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      active ? '' : isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              {runtime.currentUser && (
                <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 font-medium">
                  {runtime.currentUser.name}
                </span>
              )}
              <button
                type="button"
                onClick={() => cartPage && runtime.navigate(cartPage)}
                style={{ borderColor: theme.primaryColor }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold hover:bg-slate-500/10"
              >
                {renderLucideIcon('ShoppingCart', 14)}
                <span>Cart ({totals.itemCount})</span>
              </button>
            </div>
          </header>
        );
      }

      return (
        <header
          style={computeInlineStyle(instance, {
            backgroundColor: theme.surfaceColor,
            borderRadius: `${theme.borderRadius}px`,
          })}
          className={`tf-store-navbar w-full border px-4 py-3 flex items-center justify-between gap-3 shadow-sm ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white"
              style={{ backgroundColor: theme.primaryColor }}
            >
              {renderLucideIcon('ShoppingBag', 16)}
            </span>
            <span className="font-bold text-base tracking-tight">{brand}</span>
          </div>

          <nav className="tf-nav-desktop flex flex-wrap items-center gap-1.5">
            {navPages.map((p) => {
              const active = p.id === runtime.activePageId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => runtime.navigate(p.id)}
                  data-cinematic-role="nav"
                  aria-current={active ? 'page' : undefined}
                  style={active ? { backgroundColor: theme.primaryColor, color: '#ffffff' } : undefined}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                    active ? '' : isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {runtime.currentUser && (
              <span className="tf-user-badge text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 font-medium">
                {runtime.currentUser.name}
              </span>
            )}
            <button
              type="button"
              onClick={() => cartPage && runtime.navigate(cartPage)}
              style={{ borderColor: theme.primaryColor }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold hover:bg-slate-500/10"
            >
              {renderLucideIcon('ShoppingCart', 14)}
              <span>Cart ({totals.itemCount})</span>
            </button>
            <details className="tf-nav-disclosure" data-cinematic-role="details">
              <summary
                aria-label="Navigation menu"
                data-cinematic-role="details"
                className="cursor-pointer p-1.5 rounded-lg border text-xs font-medium hover:bg-slate-500/10 list-none inline-flex items-center justify-center"
              >
                {renderLucideIcon('Menu', 16)}
              </summary>
              <nav className="tf-nav-menu">
                {navPages.map((p) => {
                  const active = p.id === runtime.activePageId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => runtime.navigate(p.id)}
                      data-cinematic-role="nav"
                      aria-current={active ? 'page' : undefined}
                      style={active ? { backgroundColor: theme.primaryColor, color: '#ffffff' } : undefined}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition text-left w-full ${
                        active ? '' : isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </nav>
            </details>
          </div>
        </header>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.hero_banner',
      name: 'Store Hero Banner',
      category: 'Ecommerce',
      description: 'Promotional storefront banner with headline, promo code pill, and shop CTA.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['marketing.hero', 'ecommerce.hero', 'shop.hero', 'marketing.flash_sale', 'marketing.bundle_offer', 'marketing.countdown'],
      tags: ['ecommerce', 'hero', 'banner', 'promo', 'storefront'],
      dependencies: ['react'],
      properties: {
        badge: { type: 'string', label: 'Promo Badge', default: 'New Season Collection' },
        headline: { type: 'string', label: 'Headline', default: 'Upgrade Your Workspace Gear' },
        subtitle: { type: 'string', label: 'Subtitle', default: 'Curated tech, apparel, and accessories. Free shipping on orders over $100.' },
        promoHint: { type: 'string', label: 'Promo Code Text', default: 'Use code SAVE10 for 10% off' },
        ctaLabel: { type: 'string', label: 'CTA Button Label', default: 'Browse Catalog' },
        ctaPage: { type: 'page', label: 'CTA Target Page', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const { theme, presentation, demoPack } = runtime.project;
      const pack = demoPack ? DEMO_PACKS[demoPack] : undefined;
      const showMedia = demoPack && presentation && presentation !== 'minimal';
      const showVideo = presentation === 'cinematic' && typeof window !== 'undefined'
        && window.matchMedia('(prefers-reduced-motion: no-preference) and (min-width: 768px)').matches;
      const headline = pack && instance.props.headline === 'Modern Essentials & Workspace Tech'
        ? pack.headline : instance.props.headline;
      const subtitle = pack && String(instance.props.subtitle).includes('SQLite API')
        ? pack.subtitle : instance.props.subtitle;
      const ctaPage = String(instance.props.ctaPage || '');
      const handleCta = () => {
        const activePage = runtime.project.pages.find((p) => p.id === runtime.activePageId);
        const isStorefront = ctaPage === runtime.activePageId
          || (activePage && activePage.name === ctaPage)
          || (!ctaPage && Boolean(runtime.activePageId));
        if (isStorefront && typeof document !== 'undefined') {
          const heading = document.querySelector<HTMLElement>('.tf-catalog-heading');
          if (heading) {
            heading.focus({ preventScroll: true });
            heading.scrollIntoView({
              block: 'start',
              behavior: typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            });
            return;
          }
        }
        if (ctaPage) {
          runtime.navigate(ctaPage);
        }
      };
      return (
        <div
          style={computeInlineStyle(instance, {
            background: `linear-gradient(135deg, ${theme.primaryColor}, ${theme.accentColor})`,
            borderRadius: `${theme.borderRadius}px`,
          })}
          onPointerMove={presentation === 'cinematic' ? event => {
            if (event.pointerType !== 'mouse' || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            event.currentTarget.style.setProperty('--tf-spot-x', (event.clientX - bounds.left) + 'px');
            event.currentTarget.style.setProperty('--tf-spot-y', (event.clientY - bounds.top) + 'px');
          } : undefined}
          className={`tf-store-hero tf-${presentation || 'standard'} rounded-2xl p-6 sm:p-8 text-white shadow-md flex flex-col gap-3`}
        >
          {showMedia && demoPack && (
            <div className="tf-store-media" aria-hidden="true">
              <img src={mediaPath('/', demoPack, 'jpg')} alt="" />
              {showVideo && <video src={mediaPath('/', demoPack, 'mp4')} autoPlay muted playsInline preload="none" />}
            </div>
          )}
          <div className="tf-store-content flex flex-col gap-3">
            {Boolean(instance.props.badge) && (
              <span className="tf-store-badge px-3 py-1 rounded-full bg-white/20 text-xs font-semibold w-fit">
                {String(instance.props.badge)}
              </span>
            )}
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {String(headline || 'Storefront')}
            </h1>
            <p className="text-sm text-white/90 max-w-2xl">
              {String(subtitle || '')}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {ctaPage && (
                <button
                  type="button"
                  data-cinematic-primary data-cinematic-role="hero"
                  onClick={handleCta}
                  className="px-4 py-2 rounded-lg bg-white text-slate-900 font-semibold text-xs shadow hover:opacity-95"
                >
                  {String(instance.props.ctaLabel || 'Shop Now')}
                  {presentation === 'cinematic' && <span className="tf-control-icon" aria-hidden="true">&#8599;</span>}
                </button>
              )}
              {Boolean(instance.props.promoHint) && (
                <span className="tf-store-promo text-xs font-mono bg-black/20 px-3 py-1.5 rounded-lg">
                  {String(instance.props.promoHint)}
                </span>
              )}
            </div>
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.product_catalog',
      name: 'Product Catalog Grid',
      category: 'Ecommerce',
      description: 'Searchable, filterable e-commerce product grid with wishlist, stock badge, and Add to Cart.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: [
        'ecommerce.catalog',
        'shop.products',
        'ecom.product_grid',
        'product.grid',
        'product.card',
        'product.list',
        'product.featured',
        'product.best_seller',
        'product.new_arrival',
        'product.related',
        'product.search',
        'product.filter',
        'product.wishlist',
      ],
      tags: ['ecommerce', 'catalog', 'products', 'shop', 'wishlist', 'cart', 'grid'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Section Title', default: 'Featured Products' },
        detailPage: { type: 'page', label: 'Product Detail Page', default: 'Product Details' },
        columns: { type: 'number', label: 'Grid Columns', default: 3, min: 1, max: 6 },
        showPrice: { type: 'boolean', label: 'Show Price', default: true },
        showRating: { type: 'boolean', label: 'Show Rating', default: true },
        cardStyle: {
          type: 'select',
          label: 'Card Style',
          default: 'modern',
          options: ['minimal', 'modern', 'classic'],
        },
      },
    },
    render: ({ instance, runtime }) => {
      const [search, setSearch] = useState('');
      const [category, setCategory] = useState('All');
      const [sort, setSort] = useState<'default' | 'price_asc' | 'price_desc'>('default');
      const rail = useRef<HTMLDivElement>(null);
      const catalogHeading = useRef<HTMLHeadingElement>(null);
      const reel = useRef<HTMLDivElement>(null);
      const [scene, setScene] = useState(0);
      const [position, setPosition] = useState({ signature: '', index: 0 });
      const cinematic = runtime.project.presentation === 'cinematic';
      if (!isVisible(instance, runtime)) return null;

      const isDark = runtime.project.theme.mode === 'dark';
      const detailPage = String(instance.props.detailPage || '');
      const allProducts = runtime.getRecords('products');
      const categories = [
        'All',
        ...Array.from(new Set(allProducts.map((p) => String(p.category || 'General')))),
      ];

      const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        let list = allProducts.filter((p) => {
          if (category !== 'All' && String(p.category || 'General') !== category) return false;
          if (
            q &&
            !String(p.name || p.title || '').toLowerCase().includes(q) &&
            !String(p.description || '').toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        });
        if (sort === 'price_asc') {
          list = [...list].sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        } else if (sort === 'price_desc') {
          list = [...list].sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        }
        return list;
      }, [allProducts, search, category, sort]);

      const cols = Math.max(1, Math.min(4, Number(instance.props.columns ?? 3)));
      const gridCls =
        cols === 1
          ? 'grid-cols-1'
          : cols === 2
            ? 'grid-cols-1 md:grid-cols-2'
            : cols === 4
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

      const signature = JSON.stringify(filtered.map(product => product.id));
      const visiblePosition = position.signature === signature ? position.index : 0;
      const goTo = (index: number, behavior: ScrollBehavior = 'auto') => {
        const track = rail.current;
        const card = track?.children[Math.min(Math.max(index, 0), filtered.length - 1)] as HTMLElement | undefined;
        if (track && card) track.scrollTo({ left: card.offsetLeft, behavior });
      };
      const syncPosition = () => {
        const track = rail.current;
        if (!track) return;
        const items = Array.from(track.children) as HTMLElement[];
        if (!items.length) return;
        const nearest = items.reduce((best, item, index) =>
          Math.abs(item.offsetLeft - track.scrollLeft) < Math.abs(items[best].offsetLeft - track.scrollLeft) ? index : best, 0);
        setPosition({ signature, index: nearest });
      };
      const homePage = runtime.project.pages[0];
      const firstCatalog = homePage && Object.values(homePage.components).find(component => component.templateId === 'ecom.product_catalog');
      const story = cinematic && homePage?.id === runtime.activePageId && firstCatalog?.id === instance.id ? STOREFRONT_STORIES[runtime.project.demoPack ?? 'default'] : undefined;
      const reelMediaRoot = '/demo-media/' + (runtime.project.demoPack ?? 'workspace');
      const storyImage = story ? reelMediaRoot + '-story.jpg' : undefined;
      const reelVideo = story && runtime.project.demoPack && typeof window !== 'undefined'
        && window.matchMedia('(prefers-reduced-motion: no-preference)').matches ? mediaPath('/', runtime.project.demoPack, 'mp4') : undefined;
      const goToScene = (index: number) => {
        const track = reel.current;
        if (!track || !story) return;
        const target = Math.max(0, Math.min(story.highlights.length - 1, index));
        track.scrollTo({ left: target * track.clientWidth });
      };
      const cartPage = story && runtime.project.pages.find(page => Object.values(page.components).some(component => component.templateId === 'ecom.cart_panel'));
      const browseCollection = () => {
        const heading = catalogHeading.current;
        if (!heading) return;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      };
      return (
        <div style={computeInlineStyle(instance)} className="flex flex-col gap-4 w-full">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 ref={catalogHeading} tabIndex={-1} className="tf-catalog-heading text-lg font-bold">{String(instance.props.title || 'Products')}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                placeholder="Search products..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`px-3 py-1.5 rounded-lg border text-xs outline-none ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as any)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                }`}
              >
                <option value="default">Featured</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                style={
                  category === cat
                    ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }
                    : undefined
                }
                className={`px-3 py-1 rounded-full text-xs font-medium border ${
                  category === cat
                    ? 'border-transparent'
                    : isDark
                      ? 'border-slate-700 text-slate-300'
                      : 'border-slate-300 text-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="border border-dashed rounded-xl p-8 text-center text-xs opacity-65">
              No products match your search or category filter.
            </div>
          ) : (
            <div key={cinematic ? signature : undefined} ref={rail} className={cinematic ? 'tf-product-rail' : 'grid gap-4 ' + gridCls}
          role={cinematic ? 'region' : undefined} aria-label={cinematic ? 'Product carousel' : undefined}
          tabIndex={cinematic ? 0 : undefined} onScroll={cinematic ? syncPosition : undefined}
          onKeyDown={cinematic ? event => {
            if (event.target !== event.currentTarget) return;
            const targets: Partial<Record<string, number>> = { ArrowRight: visiblePosition + 1, ArrowLeft: visiblePosition - 1, Home: 0, End: filtered.length - 1 };
            const target = targets[event.key];
            if (target === undefined) return;
            event.preventDefault();
            goTo(target);
          } : undefined}>
              {filtered.map((p) => {
                const pid = String(p.id);
                const stock = Number(p.stock ?? p.quantity ?? 0);
                const wished = runtime.wishlist.includes(pid);
                const out = stock <= 0;
                return (
                  <div
                    key={pid}
                    style={{
                      backgroundColor: runtime.project.theme.surfaceColor,
                      borderRadius: `${runtime.project.theme.borderRadius}px`,
                    }}
                    className={`tf-product-card border rounded-xl p-4 shadow-sm flex flex-col justify-between gap-3 ${
                      isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
                    }`}
                  >
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-500/10">
                          {String(p.category || 'Item')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (!runtime.isDesignMode) {
                              const added = runtime.toggleWishlist(pid);
                              runtime.showNotification(added ? 'Saved to wishlist' : 'Removed from wishlist', 'info');
                            }
                          }}
                          className={`text-xs px-2 py-0.5 rounded ${wished ? 'text-rose-500 font-bold' : 'opacity-50 hover:opacity-100'}`}
                          title="Toggle Wishlist"
                        >
                          {wished ? '♥' : '♡'}
                        </button>
                      </div>
                      {cinematic && runtime.project.demoPack === 'books' && <div className="tf-book-cover" aria-hidden="true"><span>{String(p.name || p.title)}</span></div>}
                      <h3 className="font-semibold text-base leading-snug">{String(p.name || p.title)}</h3>
                      <p className="text-xs opacity-70 line-clamp-2">{String(p.description || '')}</p>
                    </div>

                    <div className="flex flex-col gap-2.5 pt-2 border-t border-slate-500/15">
                      <div className="flex items-center justify-between">
                        <span className="text-lg font-bold" style={{ color: runtime.project.theme.primaryColor }}>
                          {formatCurrency(Number(p.price || 0), runtime.project.theme)}
                        </span>
                        <span className={`text-[11px] font-medium ${out ? 'text-red-500' : 'text-emerald-600'}`}>
                          {out ? 'Out of stock' : `${stock} in stock`}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          data-cinematic-primary data-cinematic-role="buy"
                          disabled={out}
                          onClick={() => {
                            if (runtime.isDesignMode) return;
                            const res = runtime.addToCart(pid, 1);
                            runtime.showNotification(
                              res.ok ? `Added "${String(p.name)}" to cart` : res.error || 'Could not add',
                              res.ok ? 'success' : 'error',
                            );
                          }}
                          style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                          className="flex-1 py-2 rounded-lg text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                        >
                          {out ? 'Sold Out' : 'Add to Cart'}
                          {cinematic && !out && <span className="tf-control-icon" aria-hidden="true">+</span>}
                        </button>
                        {detailPage && (
                          <button
                            type="button"
                            onClick={() => {
                              runtime.selectProduct(pid);
                              runtime.navigate(detailPage);
                            }}
                            data-cinematic-role="details"
                            className="px-3 py-2 rounded-lg border text-xs font-medium hover:bg-slate-500/10"
                          >
                            Details
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {cinematic && filtered.length > 1 && (
            <div className="tf-rail-controls" aria-label="Carousel navigation">
              <button type="button" className="tf-rail-arrow" aria-label="Previous product" disabled={visiblePosition === 0}
                onClick={() => goTo(visiblePosition - 1)}>&#8592;</button>
              <div className="tf-rail-console">
                <div className="tf-rail-scrubber" style={{ '--tf-rail-progress': (visiblePosition / (filtered.length - 1) * 100) + '%' } as React.CSSProperties}>
                  <input type="range" className="tf-rail-range" aria-label="Product position" min={0} max={filtered.length - 1}
                    value={visiblePosition} aria-valuetext={String(filtered[visiblePosition]?.name || filtered[visiblePosition]?.title || '')}
                    onChange={event => {
                      const index = Number(event.currentTarget.value);
                      setPosition({ signature, index });
                      goTo(index, 'instant');
                    }} />
                </div>
                <div className="tf-rail-points">
                  {filtered.map((product, index) => (
                    <button key={String(product.id)} type="button" className="tf-rail-point"
                      aria-label={'Show ' + String(product.name || product.title)} aria-pressed={visiblePosition === index}
                      onClick={() => goTo(index)} />
                  ))}
                </div>
              </div>
              <button type="button" className="tf-rail-arrow" aria-label="Next product" disabled={visiblePosition >= filtered.length - 1}
                onClick={() => goTo(visiblePosition + 1)}>&#8594;</button>
            </div>
          )}
          {story && (
            <div className="tf-landing">
              <section className="tf-landing-story tf-landing-reveal" aria-label="About the collection">
                {storyImage && <img src={storyImage} alt="" loading="lazy" />}
                <div className="tf-landing-story-body">
                  <h2>{story.title}</h2>
                  <p>{story.description}</p>
                  <button type="button" className="tf-landing-action" data-cinematic-role="discover" onClick={browseCollection}>Explore collection <span className="tf-control-icon" aria-hidden="true">&#8599;</span></button>
                </div>
              </section>
              <section className="tf-reel" aria-label="Collection scenes">
                <div ref={reel} className="tf-reel-track" aria-label="Swipe collection scenes" role="region" tabIndex={0}
                  onScroll={event => {
                    const track = event.currentTarget;
                    setScene(Math.max(0, Math.min(story.highlights.length - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth)))));
                  }}
                  onKeyDown={event => {
                    if (event.target !== event.currentTarget) return;
                    const destinations: Partial<Record<string, number>> = { ArrowLeft: scene - 1, ArrowRight: scene + 1, Home: 0, End: story.highlights.length - 1 };
                    const destination = destinations[event.key];
                    if (destination === undefined) return;
                    event.preventDefault();
                    goToScene(destination);
                  }}>
                  {story.highlights.map((highlight, index) => (
                    <article key={highlight.title} className="tf-reel-scene" aria-label={highlight.title}>
                      <div className="tf-reel-media" aria-hidden="true">
                        <img src={reelMediaRoot + '-scene-' + (index + 1) + '.jpg'} alt="" loading="lazy" />
                        {index === 1 && index === scene && reelVideo && (
                          <video src={reelVideo} poster={reelMediaRoot + '-scene-' + (index + 1) + '.jpg'} autoPlay muted playsInline preload="none" />
                        )}
                      </div>
                      <div className="tf-reel-copy">
                        <h3>{highlight.title}</h3>
                        <p>{highlight.description}</p>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="tf-reel-controls" aria-label="Scene navigation">
                  <button type="button" className="tf-rail-arrow" data-cinematic-role="reel-prev" aria-label="Previous scene" disabled={scene === 0} onClick={() => goToScene(scene - 1)}>&#8592;</button>
                  <div className="tf-reel-seek">
                    {story.highlights.map((highlight, index) => (
                      <button key={highlight.title} type="button" aria-label={'Jump to scene: ' + highlight.title} aria-current={scene === index}
                        onClick={() => goToScene(index)} />
                    ))}
                  </div>
                  <button type="button" className="tf-rail-arrow" data-cinematic-role="reel-next" aria-label="Next scene" disabled={scene === story.highlights.length - 1} onClick={() => goToScene(scene + 1)}>&#8594;</button>
                </div>
              </section>
              <section className="tf-landing-reveal" aria-label="Shopping questions">
                <h2>Before you order</h2>
                <div className="tf-faq">
                  <details><summary>How do I check availability?</summary><p>Each product card shows its current stock. Open the product details for more information.</p></details>
                  <details><summary>Can I change quantities?</summary><p>Use the controls in your cart to adjust quantities or remove an item before checkout.</p></details>
                  <details><summary>Which payment methods are available?</summary><p>Checkout shows the available payment methods before you place your order.</p></details>
                </div>
              </section>
              <footer className="tf-landing-footer">
                <h2>Ready to take a look?</h2>
                <div className="tf-landing-actions">
                  <button type="button" className="tf-landing-action" data-cinematic-primary onClick={browseCollection}>Browse products</button>
                  {cartPage && <button type="button" className="tf-landing-action" onClick={() => runtime.navigate(cartPage.name)}>View cart <span aria-hidden="true">&#8599;</span></button>}
                </div>
              </footer>
            </div>
          )}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.product_detail',
      name: 'Product Detail View',
      category: 'Ecommerce',
      description: 'Detailed product view displaying SKU, stock, quantity picker, Add to Cart, and Buy Now.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: [
        'ecommerce.product_detail',
        'shop.detail',
        'product.detail',
        'product.gallery',
        'product.variants',
        'product.specifications',
      ],
      tags: ['ecommerce', 'product', 'detail', 'buy'],
      dependencies: ['react'],
      properties: {
        checkoutPage: { type: 'page', label: 'Checkout Page', default: 'Cart & Checkout' },
        catalogPage: { type: 'page', label: 'Back to Catalog Page', default: 'Storefront' },
      },
    },
    render: ({ instance, runtime }) => {
      const [qty, setQty] = useState(1);
      if (!isVisible(instance, runtime)) return null;
      const products = runtime.getRecords('products');
      const product =
        products.find((p) => String(p.id) === runtime.selectedProductId) ?? products[0];
      if (!product) {
        return <div className="border rounded-xl p-6 text-xs opacity-70">No products available in catalog.</div>;
      }

      const pid = String(product.id);
      const stock = Number(product.stock ?? product.quantity ?? 0);
      const isDark = runtime.project.theme.mode === 'dark';
      const checkoutPage = String(instance.props.checkoutPage || '');
      const catalogPage = String(instance.props.catalogPage || '');

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-2xl p-6 shadow-sm flex flex-col gap-4 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-500/15 font-medium">
              {String(product.category || 'Product')} · SKU {String(product.sku || pid)}
            </span>
            {catalogPage && (
              <button
                type="button"
                onClick={() => runtime.navigate(catalogPage)}
                className="text-xs underline opacity-75 hover:opacity-100"
              >
                ← Back to Storefront
              </button>
            )}
          </div>

          <div>
            {runtime.project.presentation === 'cinematic' && runtime.project.demoPack === 'books' && <div className="tf-book-cover" aria-hidden="true"><span>{String(product.name || product.title)}</span></div>}
            <h2 className="text-2xl font-bold">{String(product.name || product.title)}</h2>
            <div className="text-2xl font-extrabold mt-1" style={{ color: runtime.project.theme.primaryColor }}>
              {formatCurrency(Number(product.price || 0), runtime.project.theme)}
            </div>
          </div>

          <p className="text-sm opacity-85 leading-relaxed">{String(product.description || 'Quality product ready for immediate dispatch.')}</p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <span>Qty:</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, stock)}
                value={qty}
                onChange={(e) => setQty(Math.max(1, Number(e.target.value)))}
                className="w-16 px-2 py-1.5 rounded-lg border text-sm bg-transparent"
              />
            </label>
            <button
              type="button"
              disabled={stock <= 0}
              onClick={() => {
                if (runtime.isDesignMode) return;
                const res = runtime.addToCart(pid, qty);
                runtime.showNotification(
                  res.ok ? `Added ${qty}x to cart` : res.error || 'Error',
                  res.ok ? 'success' : 'error',
                );
              }}
              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
              className="px-5 py-2 rounded-lg text-sm font-semibold disabled:opacity-40"
            >
              Add to Cart
            </button>
            {checkoutPage && (
              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => {
                  if (runtime.isDesignMode) return;
                  const res = runtime.addToCart(pid, qty);
                  if (res.ok) runtime.navigate(checkoutPage);
                  else runtime.showNotification(res.error || 'Out of stock', 'error');
                }}
                className="px-5 py-2 rounded-lg border text-sm font-semibold hover:bg-slate-500/10"
              >
                Buy Now
              </button>
            )}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.cart_panel',
      name: 'Shopping Cart & Coupon',
      category: 'Ecommerce',
      description: 'Interactive shopping cart with quantity +/- controls, promo code redemption, and live tax/shipping totals.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: [
        'ecommerce.cart',
        'shop.cart',
        'cart.standard',
        'cart.drawer',
        'cart.mini',
        'cart.summary',
        'cart.coupon',
      ],
      tags: ['ecommerce', 'cart', 'coupon', 'discount', 'checkout'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Cart Title', default: 'Your Shopping Cart' },
        taxRatePercent: { type: 'number', label: 'Tax Rate (%)', default: 8, min: 0, max: 30 },
        shippingFee: { type: 'number', label: 'Flat Shipping Fee', default: 10, min: 0 },
        freeShippingMin: { type: 'number', label: 'Free Shipping Threshold', default: 100, min: 0 },
        shopPage: { type: 'page', label: 'Continue Shopping Page', default: 'Storefront' },
      },
    },
    render: ({ instance, runtime }) => {
      const [couponInput, setCouponInput] = useState('');
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      const totals = runtime.getCartTotals({
        taxRate: Number(instance.props.taxRatePercent ?? 8) / 100,
        shippingFee: Number(instance.props.shippingFee ?? 10),
        freeShippingMin: Number(instance.props.freeShippingMin ?? 100),
      });

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-5 shadow-sm flex flex-col gap-4 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-base">
              {String(instance.props.title || 'Shopping Cart')} ({totals.itemCount})
            </h3>
            {runtime.cart.length > 0 && (
              <button
                type="button"
                onClick={() => !runtime.isDesignMode && runtime.clearCart()}
                className="text-xs text-red-500 hover:underline"
              >
                Clear Cart
              </button>
            )}
          </div>

          {runtime.cart.length === 0 ? (
            <div className="py-6 text-center text-xs opacity-70 flex flex-col items-center gap-2">
              <span>Your cart is empty.</span>
              {Boolean(instance.props.shopPage) && (
                <button
                  type="button"
                  onClick={() => runtime.navigate(String(instance.props.shopPage))}
                  style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                  className="px-4 py-1.5 rounded-lg font-medium"
                >
                  Browse Products
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-500/15">
                {runtime.cart.map((item) => (
                  <div key={item.productId} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-sm">{item.title}</div>
                      <div className="text-xs opacity-70">
                        {formatCurrency(item.price, runtime.project.theme)} each
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => runtime.updateCartQuantity(item.productId, item.quantity - 1)}
                        className="w-7 h-7 rounded border text-sm font-bold"
                      >
                        -
                      </button>
                      <span className="w-7 text-center text-sm font-semibold">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => runtime.updateCartQuantity(item.productId, item.quantity + 1)}
                        className="w-7 h-7 rounded border text-sm font-bold"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => runtime.removeFromCart(item.productId)}
                        className="ml-2 text-xs text-red-500 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Promo code (e.g. SAVE10)"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border text-xs bg-transparent"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (runtime.isDesignMode) return;
                    const res = runtime.applyCoupon(couponInput);
                    runtime.showNotification(
                      res.ok ? `Applied promo code ${couponInput.toUpperCase()}` : res.error || 'Invalid code',
                      res.ok ? 'success' : 'error',
                    );
                  }}
                  className="px-3.5 py-1.5 rounded-lg border text-xs font-semibold hover:bg-slate-500/10"
                >
                  Apply Code
                </button>
                {runtime.appliedCoupon && (
                  <button
                    type="button"
                    onClick={() => runtime.removeCoupon()}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-red-500"
                  >
                    Remove ({runtime.appliedCoupon})
                  </button>
                )}
              </div>

              <div className="border-t border-slate-500/15 pt-3 flex flex-col gap-1 text-xs">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatCurrency(totals.subtotal, runtime.project.theme)}</span>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-medium">
                    <span>Discount ({totals.couponCode})</span>
                    <span>-{formatCurrency(totals.discount, runtime.project.theme)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Shipping</span>
                  <span>
                    {totals.shipping === 0
                      ? 'Free'
                      : formatCurrency(totals.shipping, runtime.project.theme)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Estimated Tax</span>
                  <span>{formatCurrency(totals.tax, runtime.project.theme)}</span>
                </div>
                <div className="flex justify-between text-base font-bold pt-1 border-t border-slate-500/15">
                  <span>Total</span>
                  <span style={{ color: runtime.project.theme.primaryColor }}>
                    {formatCurrency(totals.total, runtime.project.theme)}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.checkout_form',
      name: 'Checkout & Order Form',
      category: 'Ecommerce',
      description: 'Complete shipping & payment checkout form creating confirmed orders and deducting stock atomically.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: [
        'ecommerce.checkout',
        'shop.checkout',
        'checkout.standard',
        'checkout.one_page',
        'checkout.multi_step',
        'checkout.guest',
        'checkout.cash_on_delivery',
        'checkout.bank_transfer',
        'checkout.card_placeholder',
        'checkout.ewallet_placeholder',
        'shipping.flat_rate',
        'shipping.free_threshold',
        'shipping.region_based',
        'shipping.pickup',
      ],
      tags: ['ecommerce', 'checkout', 'shipping', 'payment', 'order'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Checkout Details' },
        codOnly: { type: 'boolean', label: 'Cash on Delivery Only', default: false },
        ordersPage: { type: 'page', label: 'Orders Page', default: 'Orders' },
        taxRatePercent: { type: 'number', label: 'Tax Rate (%)', default: 8, min: 0, max: 30 },
        shippingFee: { type: 'number', label: 'Flat Shipping Fee', default: 10, min: 0 },
        amount: { type: 'number', label: 'Shipping Rate Amount', default: 10, min: 0 },
        freeShippingMin: { type: 'number', label: 'Free Shipping Threshold', default: 100, min: 0 },
      },
    },
    render: ({ instance, runtime }) => {
      const [name, setName] = useState(runtime.currentUser?.name || '');
      const [email, setEmail] = useState(runtime.currentUser?.email || '');
      const [address, setAddress] = useState('');
      const codOnly = instance.props.codOnly === true;
      const [selectedPayment, setPaymentMethod] = useState('Credit Card');
      const paymentMethod = codOnly ? 'Cash on Delivery' : selectedPayment;
      const [lastOrder, setLastOrder] = useState<Record<string, unknown> | null>(null);
      if (!isVisible(instance, runtime)) return null;

      const isDark = runtime.project.theme.mode === 'dark';
      const totals = runtime.getCartTotals({
        taxRate: Number(instance.props.taxRatePercent ?? 8) / 100,
        shippingFee: Number(instance.props.shippingFee ?? 10),
        freeShippingMin: Number(instance.props.freeShippingMin ?? 100),
      });

      const handleCheckout = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode) return;
        const res = runtime.placeOrder({
          customerName: name,
          customerEmail: email,
          shippingAddress: address,
          paymentMethod,
          taxRate: Number(instance.props.taxRatePercent ?? 8) / 100,
          shippingFee: Number(instance.props.shippingFee ?? 10),
          freeShippingMin: Number(instance.props.freeShippingMin ?? 100),
        });
        if (!res.ok) {
          runtime.showNotification(res.error || 'Checkout failed.', 'error');
          return;
        }
        setLastOrder(res.order || null);
        runtime.showNotification(`Order ${String(res.order?.orderNumber || '')} confirmed!`, 'success');
      };

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-5 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <h3 className="font-bold text-base">{String(instance.props.title || 'Checkout')}</h3>
          {lastOrder && (
            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs flex flex-col gap-1.5">
              <div className="font-bold text-emerald-700 text-sm">
                Order Confirmed: {String(lastOrder.orderNumber)}
              </div>
              <div>
                Total Paid: {formatCurrency(Number(lastOrder.total || 0), runtime.project.theme)} · Status:{' '}
                {String(lastOrder.status)}
              </div>
              {Boolean(instance.props.ordersPage) && (
                <button
                  type="button"
                  onClick={() => runtime.navigate(String(instance.props.ordersPage))}
                  className="text-left underline font-semibold text-emerald-700"
                >
                  View Order History →
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleCheckout} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-medium opacity-80">Full Name *</span>
              <input
                type="text"
                required
                placeholder="Jane Buyer"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="px-3 py-2 rounded-lg border text-sm bg-transparent"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium opacity-80">Email *</span>
              <input
                type="email"
                required
                placeholder="jane@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="px-3 py-2 rounded-lg border text-sm bg-transparent"
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="font-medium opacity-80">Shipping Address *</span>
              <input
                type="text"
                required
                placeholder="123 Market St, Suite 4B, Austin, TX"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="px-3 py-2 rounded-lg border text-sm bg-transparent"
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="font-medium opacity-80">Payment Method</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className={`px-3 py-2 rounded-lg border text-sm ${isDark ? 'bg-slate-800' : 'bg-white'}`}
              >
                {!codOnly && <option value="Credit Card">Credit Card</option>}
                <option value="Cash on Delivery">Cash on Delivery</option>
                {!codOnly && <option value="Bank Transfer">Bank Transfer</option>}
              </select>
            </label>
            <button
              type="submit"
              disabled={runtime.cart.length === 0}
              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
              className="sm:col-span-2 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-40"
            >
              Place Order ({formatCurrency(totals.total, runtime.project.theme)})
            </button>
          </form>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.order_history',
      name: 'Customer Order History',
      category: 'Ecommerce',
      description: 'Displays customer orders, line items, shipping destination, and live fulfillment status.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['ecommerce.orders', 'shop.orders', 'customer.orders', 'customer.order_tracking'],
      tags: ['ecommerce', 'orders', 'history', 'tracking'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Order History' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const orders = runtime.getRecords('orders');
      const isDark = runtime.project.theme.mode === 'dark';

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-5 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-bold text-base">
            {String(instance.props.title || 'Order History')} ({orders.length})
          </div>
          {orders.length === 0 ? (
            <div className="text-xs opacity-65 py-4">No orders placed yet.</div>
          ) : (
            <div className="divide-y divide-slate-500/15">
              {orders.map((ord) => (
                <div key={String(ord.id)} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm">
                      {String(ord.orderNumber || ord.id)} · {String(ord.customerName)}
                    </div>
                    <div className="text-xs opacity-70">{String(ord.itemsSummary || '')}</div>
                    <div className="text-[11px] opacity-60">
                      Ship to: {String(ord.shippingAddress || '')} · {String(ord.createdAt || '')}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-sm">
                      {formatCurrency(Number(ord.total || 0), runtime.project.theme)}
                    </div>
                    <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 mt-1">
                      {String(ord.status || 'Pending')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.admin_orders',
      name: 'Merchant Order Fulfillment',
      category: 'Ecommerce',
      description: 'Admin panel to filter orders and update fulfillment status (Paid, Processing, Shipped, Delivered).',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: [
        'ecommerce.admin_orders',
        'shop.admin_orders',
        'admin.orders',
        'admin.dashboard',
        'admin.products',
        'admin.inventory',
        'admin.customers',
        'admin.analytics',
        'analytics.revenue_chart',
        'analytics.top_products',
        'analytics.order_status',
        'analytics.customer_growth',
      ],
      tags: ['ecommerce', 'admin', 'orders', 'fulfillment'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Order Fulfillment Queue' },
      },
    },
    render: ({ instance, runtime }) => {
      const [statusFilter, setStatusFilter] = useState('All');
      if (!isVisible(instance, runtime)) return null;
      const allOrders = runtime.getRecords('orders');
      const orders =
        statusFilter === 'All'
          ? allOrders
          : allOrders.filter((o) => String(o.status) === statusFilter);
      const isDark = runtime.project.theme.mode === 'dark';

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sm">{String(instance.props.title || 'Orders Admin')}</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`px-2.5 py-1 rounded-lg border text-xs ${isDark ? 'bg-slate-800' : 'bg-white'}`}
            >
              {['All', 'Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="opacity-70 border-b border-slate-500/20">
                <tr>
                  <th className="py-2 pr-3">Order #</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Items</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-500/15">
                {orders.map((ord) => (
                  <tr key={String(ord.id)}>
                    <td className="py-2 pr-3 font-mono font-semibold">{String(ord.orderNumber || ord.id)}</td>
                    <td className="py-2 pr-3">{String(ord.customerName)}</td>
                    <td className="py-2 pr-3 max-w-[200px] truncate">{String(ord.itemsSummary || '')}</td>
                    <td className="py-2 pr-3 font-semibold">
                      {formatCurrency(Number(ord.total || 0), runtime.project.theme)}
                    </td>
                    <td className="py-2">
                      <select
                        value={String(ord.status || 'Pending')}
                        onChange={(e) => {
                          if (!runtime.isDesignMode) {
                            runtime.updateOrderStatus(String(ord.id), e.target.value);
                            runtime.showNotification(`Order status updated to ${e.target.value}`, 'success');
                          }
                        }}
                        className={`px-2 py-1 rounded border text-xs ${isDark ? 'bg-slate-800' : 'bg-white'}`}
                      >
                        {['Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.coupon_bar',
      name: 'Promo & Coupon Manager',
      category: 'Ecommerce',
      description: 'Create and manage store promo codes (percentage or fixed discount with minimum order).',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: [
        'ecommerce.coupons',
        'shop.coupons',
        'marketing.discount_codes',
        'marketing.newsletter',
        'admin.discounts',
        'seo.meta',
        'seo.structured_data',
        'seo.sitemap',
      ],
      tags: ['ecommerce', 'coupon', 'promo', 'discount'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Promo Codes' },
      },
    },
    render: ({ instance, runtime }) => {
      const [code, setCode] = useState('');
      const [type, setType] = useState<'percent' | 'fixed'>('percent');
      const [value, setValue] = useState('15');
      const [minOrder, setMinOrder] = useState('0');
      if (!isVisible(instance, runtime)) return null;

      const coupons = runtime.getRecords('coupons');
      const isDark = runtime.project.theme.mode === 'dark';

      const handleAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode || !code.trim()) return;
        const res = runtime.createRecord('coupons', {
          code: code.trim().toUpperCase(),
          type,
          value: Number(value || 10),
          minOrder: Number(minOrder || 0),
          active: true,
        });
        if (res.ok) {
          setCode('');
          runtime.showNotification('Promo code created', 'success');
        }
      };

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-bold text-sm">{String(instance.props.title || 'Promo Codes')}</div>
          <form onSubmit={handleAdd} className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <input
              type="text"
              placeholder="CODE (e.g. VIP20)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="px-2.5 py-1.5 rounded border bg-transparent"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as any)}
              className={`px-2 py-1.5 rounded border ${isDark ? 'bg-slate-800' : 'bg-white'}`}
            >
              <option value="percent">% Off</option>
              <option value="fixed">$ Fixed</option>
            </select>
            <input
              type="number"
              placeholder="Amount"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="px-2.5 py-1.5 rounded border bg-transparent"
            />
            <input
              type="number"
              placeholder="Min Order"
              value={minOrder}
              onChange={(e) => setMinOrder(e.target.value)}
              className="px-2.5 py-1.5 rounded border bg-transparent"
            />
            <button
              type="submit"
              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
              className="px-3 py-1.5 rounded font-semibold"
            >
              Add Coupon
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {coupons.map((c) => (
              <div key={String(c.id)} className="px-3 py-1.5 rounded-lg border text-xs flex items-center gap-2">
                <span className="font-mono font-bold">{String(c.code)}</span>
                <span>
                  ({String(c.type) === 'fixed' ? `$${c.value}` : `${c.value}%`} off, min ${String(c.minOrder || 0)})
                </span>
                <button
                  type="button"
                  onClick={() => !runtime.isDesignMode && runtime.deleteRecord('coupons', String(c.id))}
                  className="text-red-500 hover:underline"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ecom.product_reviews',
      name: 'Product Reviews',
      category: 'Ecommerce',
      description: 'Customer ratings & reviews widget bound to the reviews collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['ecommerce.reviews', 'shop.reviews', 'product.reviews'],
      tags: ['ecommerce', 'reviews', 'ratings', 'product'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Customer Reviews' },
      },
    },
    render: ({ instance, runtime }) => {
      const [author, setAuthor] = useState(runtime.currentUser?.name || '');
      const [rating, setRating] = useState(5);
      const [comment, setComment] = useState('');
      if (!isVisible(instance, runtime)) return null;

      const allReviews = runtime.getRecords('reviews');
      const pid = runtime.selectedProductId ?? String(runtime.getRecords('products')[0]?.id ?? '');
      const reviews = pid
        ? allReviews.filter((r) => String(r.productId) === pid)
        : allReviews;
      const avg =
        reviews.length > 0
          ? reviews.reduce((s, r) => s + Number(r.rating || 5), 0) / reviews.length
          : 5;
      const isDark = runtime.project.theme.mode === 'dark';

      const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode || !comment.trim()) return;
        const res = runtime.createRecord('reviews', {
          productId: pid || '',
          author: author.trim() || 'Verified Customer',
          rating,
          comment: comment.trim(),
          createdAt: new Date().toISOString().slice(0, 10),
        });
        if (res.ok) {
          setComment('');
          runtime.showNotification('Review submitted!', 'success');
        }
      };

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm">{String(instance.props.title || 'Customer Reviews')}</span>
            <span className="text-xs font-semibold text-amber-500">
              ★ {avg.toFixed(1)} ({reviews.length})
            </span>
          </div>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <input
              type="text"
              placeholder="Your name"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="px-2.5 py-1.5 rounded border bg-transparent"
            />
            <select
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              className={`px-2 py-1.5 rounded border ${isDark ? 'bg-slate-800' : 'bg-white'}`}
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} Stars
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Write a review..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="px-2.5 py-1.5 rounded border bg-transparent"
            />
            <button
              type="submit"
              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
              className="px-3 py-1.5 rounded font-semibold"
            >
              Post Review
            </button>
          </form>
          <div className="divide-y divide-slate-500/15 text-xs">
            {reviews.slice(0, 6).map((r) => (
              <div key={String(r.id)} className="py-2">
                <div className="flex justify-between font-semibold">
                  <span>{String(r.author || 'Customer')}</span>
                  <span className="text-amber-500">{'★'.repeat(Number(r.rating || 5))}</span>
                </div>
                <p className="opacity-80 mt-0.5">{String(r.comment || '')}</p>
              </div>
            ))}
          </div>
        </div>
      );
    },
  },
];
