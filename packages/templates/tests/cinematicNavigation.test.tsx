import { describe, it, expect } from 'vitest';
import React from 'react';
import { CINEMATIC_TYPOGRAPHY_CSS } from '@templateforge/core';
import { DOMAIN_SNIPPETS } from '../../generator/src/emitters/domainEmitters.js';
import { ecommerceTemplates } from '../src/templates/ecommerce.js';

describe('Responsive Cinematic Navigation Regression Test', () => {
  const storeNavbarDef = ecommerceTemplates.find((t) => t.manifest.id === 'ecom.store_navbar')!;

  function createMockRuntime(options: {
    presentation?: 'cinematic' | 'editorial' | 'minimal';
    role?: string;
    isLoggedIn?: boolean;
  }) {
    const pages = [
      { id: 'storefront', name: 'Storefront', slug: 'storefront', rootComponentIds: [], components: {} },
      { id: 'products', name: 'Product Details', slug: 'products', rootComponentIds: [], components: {} },
      { id: 'cart', name: 'Cart & Checkout', slug: 'cart', rootComponentIds: [], components: {} },
      { id: 'admin', name: 'Admin Panel', slug: 'admin', rootComponentIds: [], components: {} },
    ];

    return {
      project: {
        id: 'test-project',
        name: 'Test Store',
        description: 'Test description',
        schemaVersion: '1.0.0',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
        theme: {
          mode: 'light' as const,
          primaryColor: '#2563EB',
          accentColor: '#0EA5E9',
          backgroundColor: '#F8FAFC',
          surfaceColor: '#FFFFFF',
          textColor: '#0F172A',
          currency: 'USD',
          locale: 'en-US',
          borderRadius: 8,
        },
        androidConfig: {
          appName: 'Test Store',
          packageId: 'com.test.store',
          versionName: '1.0.0',
          versionCode: 1,
          permissions: [],
          splashColor: '#2563EB',
        },
        collections: [],
        pages,
        variables: {},
        templateVersions: {},
        presentation: options.presentation,
      },
      activePageId: 'storefront',
      currentUser: options.isLoggedIn
        ? {
            id: 'user_1',
            name: 'Test User',
            email: 'test@example.com',
            role: options.role ?? 'customer',
            createdAt: '2026-01-01',
          }
        : null,
      getCartTotals: () => ({
        itemCount: 2,
        subtotal: 50,
        discount: 0,
        shipping: 0,
        tax: 0,
        total: 50,
        couponCode: null,
      }),
      navigate: () => {},
      isDesignMode: false,
    } as any;
  }

  it('hides admin link for logged-out users in cinematic storefront but retains public navigation', () => {
    const runtime = createMockRuntime({ presentation: 'cinematic', isLoggedIn: false });
    const instance = {
      id: 'navbar_1',
      templateId: 'ecom.store_navbar',
      templateVersion: '1.0.0',
      parentId: null,
      childIds: [],
      props: { brandName: 'CinematicStore' },
      style: {},
      events: [],
    };

    const rendered = storeNavbarDef.render({ instance, runtime }) as React.ReactElement;
    expect(rendered).toBeDefined();

    const stringified = JSON.stringify(rendered);
    // Public pages are visible
    expect(stringified).toContain('Storefront');
    expect(stringified).toContain('Product Details');
    expect(stringified).toContain('Cart & Checkout');
    // Admin link is hidden
    expect(stringified).not.toContain('Admin Panel');
    // Native disclosure is rendered
    expect(stringified).toContain('tf-nav-disclosure');
    expect(stringified).toContain('tf-nav-desktop');
  });

  it('hides admin link for non-admin users in cinematic storefront', () => {
    const runtime = createMockRuntime({ presentation: 'cinematic', isLoggedIn: true, role: 'customer' });
    const instance = {
      id: 'navbar_1',
      templateId: 'ecom.store_navbar',
      templateVersion: '1.0.0',
      parentId: null,
      childIds: [],
      props: { brandName: 'CinematicStore' },
      style: {},
      events: [],
    };

    const rendered = storeNavbarDef.render({ instance, runtime }) as React.ReactElement;
    const stringified = JSON.stringify(rendered);
    expect(stringified).toContain('Storefront');
    expect(stringified).not.toContain('Admin Panel');
    expect(stringified).toContain('tf-nav-disclosure');
  });

  it('shows admin link for admin users in cinematic storefront', () => {
    const runtime = createMockRuntime({ presentation: 'cinematic', isLoggedIn: true, role: 'admin' });
    const instance = {
      id: 'navbar_1',
      templateId: 'ecom.store_navbar',
      templateVersion: '1.0.0',
      parentId: null,
      childIds: [],
      props: { brandName: 'CinematicStore' },
      style: {},
      events: [],
    };

    const rendered = storeNavbarDef.render({ instance, runtime }) as React.ReactElement;
    const stringified = JSON.stringify(rendered);
    expect(stringified).toContain('Storefront');
    expect(stringified).toContain('Admin Panel');
    expect(stringified).toContain('tf-nav-disclosure');
  });

  it('preserves non-cinematic layout and links', () => {
    const runtime = createMockRuntime({ presentation: undefined, isLoggedIn: false });
    const instance = {
      id: 'navbar_1',
      templateId: 'ecom.store_navbar',
      templateVersion: '1.0.0',
      parentId: null,
      childIds: [],
      props: { brandName: 'ClassicStore' },
      style: {},
      events: [],
    };

    const rendered = storeNavbarDef.render({ instance, runtime }) as React.ReactElement;
    const stringified = JSON.stringify(rendered);
    expect(stringified).toContain('Storefront');
    expect(stringified).toContain('Admin Panel');
    // Non-cinematic layout does not have cinematic disclosure
    expect(stringified).not.toContain('tf-nav-disclosure');
  });

  it('provides shared CSS for responsive disclosure and <=640px compact navigation', () => {
    expect(CINEMATIC_TYPOGRAPHY_CSS).toContain('.tf-brand-cinematic .tf-nav-disclosure');
    expect(CINEMATIC_TYPOGRAPHY_CSS).toContain('@media (max-width: 640px)');
    expect(CINEMATIC_TYPOGRAPHY_CSS).toContain('.tf-brand-cinematic .tf-nav-desktop { display: none !important; }');
  });

  it('keeps generator domain emitter ecom.store_navbar synchronized with responsive cinematic disclosure', () => {
    const emitterCode = DOMAIN_SNIPPETS['ecom.store_navbar'];
    expect(emitterCode).toBeDefined();
    expect(emitterCode).toContain('tf-nav-disclosure');
    expect(emitterCode).toContain('tf-nav-desktop');
    expect(emitterCode).toContain('/admin/i');
  });
});
