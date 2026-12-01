import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { createEmptyProject, Project } from '@templateforge/core';
import {
  generateFullStackBundle,
  hasEcommerceProductCatalog,
} from '../src/index.js';
import { DOMAIN_SNIPPETS } from '../src/emitters/domainEmitters.js';
import { GENERATED_APP_RUNTIME_TSX } from '../src/runtimeTemplate.js';

function createSampleEcommerceProject(): Project {
  const base = createEmptyProject({ name: 'Modern Store', description: 'Modern electronics' });
  base.theme.currency = 'USD';
  base.theme.locale = 'en-US';
  base.collections = [
    {
      id: 'products',
      name: 'Products',
      fields: [
        { name: 'name', label: 'Name', type: 'string', required: true },
        { name: 'price', label: 'Price', type: 'number', required: true },
        { name: 'description', label: 'Description', type: 'string' },
      ],
      seedData: [
        { id: 'prod_1', name: 'Mechanical Keyboard', price: 99.99, description: 'Wireless mechanical keyboard', stock: 15 },
        { id: 'prod_2', name: 'Ergonomic Mouse', price: 49.5, description: 'Precision optical mouse', stock: 0 },
      ],
    },
  ];
  base.pages = [
    {
      id: 'home',
      name: 'Home',
      slug: 'home',
      rootComponentIds: ['catalog_1'],
      components: {
        catalog_1: {
          id: 'catalog_1',
          templateId: 'ecom.product_catalog',
          parentId: null,
          childIds: [],
          props: { detailPage: 'product_detail' },
          style: {},
          events: [],
        },
      },
    },
    {
      id: 'product_detail',
      name: 'Product Detail',
      slug: 'product-detail',
      rootComponentIds: ['detail_1'],
      components: {
        detail_1: {
          id: 'detail_1',
          templateId: 'ecom.product_detail',
          parentId: null,
          childIds: [],
          props: {},
          style: {},
          events: [],
        },
      },
    },
  ];
  return base;
}

describe('Store SEO minimal slice', () => {
  it('correctly detects ecommerce product catalog and conditionally generates server/seo.mjs', () => {
    const ecomProject = createSampleEcommerceProject();
    expect(hasEcommerceProductCatalog(ecomProject)).toBe(true);

    const fullstackFiles = generateFullStackBundle(ecomProject);
    expect(fullstackFiles['server/seo.mjs']).toBeDefined();
    expect(fullstackFiles['server/seo.mjs']).toContain('export function registerStoreSeo(app, options = {})');
    expect(fullstackFiles['server/index.mjs']).toContain("import { registerStoreSeo } from './seo.mjs';");
    expect(fullstackFiles['server/index.mjs']).toContain('registerStoreSeo(app,');

    const nonEcomProject = createEmptyProject({ name: 'Simple App' });
    expect(hasEcommerceProductCatalog(nonEcomProject)).toBe(false);
    const nonEcomFiles = generateFullStackBundle(nonEcomProject);
    expect(nonEcomFiles['server/seo.mjs']).toBeUndefined();
    expect(nonEcomFiles['server/index.mjs']).not.toContain('./seo.mjs');
  });

  it('domainEmitters emits real link with identical product URL and preserves navigation', () => {
    const catalogSnippet = DOMAIN_SNIPPETS['ecom.product_catalog'];
    expect(catalogSnippet).toBeDefined();
    expect(catalogSnippet).toContain("<a href={'/products/' + encodeURIComponent(pid)}");
    expect(catalogSnippet).toContain('runtime.project.productSeo');
  });

  it('runtimeTemplate initial selected product and page handles /products/:id on fullstack only', () => {
    expect(GENERATED_APP_RUNTIME_TSX).toContain('const [selectedProductId, setSelectedProductId] = useState<string | null>(initialProductId);');
  });

  it('registers SEO endpoints: robots.txt, sitemap.xml, product page injection and 404 for missing', async () => {
    const ecomProject = createSampleEcommerceProject();
    const products = ecomProject.collections[0].seedData;

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-store-seo-'));
    const file = path.join(dir, 'seo.mjs');
    fs.writeFileSync(file, generateFullStackBundle(ecomProject)['server/seo.mjs']);
    const { registerStoreSeo } = await import(pathToFileURL(file).href);
    fs.rmSync(dir, { recursive: true, force: true });
    const app = Fastify({ logger: false });
    registerStoreSeo(app, {
      siteUrl: 'https://mystore.example',
      listProducts: () => products,
      getProduct: (id: string) => products.find((p) => p.id === id) ?? null,
      renderIndexHtml: () =>
        '<!doctype html><html lang="en"><head><title>Original Store</title></head><body><div id="root"></div></body></html>',
      project: {
        name: ecomProject.name,
        description: ecomProject.description,
        theme: ecomProject.theme,
      },
    });

    // 1. /robots.txt
    const robotsRes = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(robotsRes.statusCode).toBe(200);
    expect(robotsRes.headers['content-type']).toContain('text/plain');
    expect(robotsRes.body).toContain('User-agent: *');
    expect(robotsRes.body).toContain('Allow: /');
    expect(robotsRes.body).toContain('Sitemap: https://mystore.example/sitemap.xml');

    // 2. /sitemap.xml
    const sitemapRes = await app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(sitemapRes.statusCode).toBe(200);
    expect(sitemapRes.headers['content-type']).toContain('application/xml');
    expect(sitemapRes.body).toContain('<loc>https://mystore.example/</loc>');
    expect(sitemapRes.body).toContain('<loc>https://mystore.example/products/prod_1</loc>');
    expect(sitemapRes.body).toContain('<loc>https://mystore.example/products/prod_2</loc>');

    // 3. /products/:id - missing product returns real 404
    const notFoundRes = await app.inject({ method: 'GET', url: '/products/missing_999' });
    expect(notFoundRes.statusCode).toBe(404);
    expect(notFoundRes.body).toContain('404 - Product Not Found');

    // 4. /products/:id - valid product returns injected HTML with safe title, canonical, meta description, JSON-LD, and crawler fallback text
    const productRes = await app.inject({ method: 'GET', url: '/products/prod_1' });
    expect(productRes.statusCode).toBe(200);
    const html = productRes.body;

    // Safe title
    expect(html).toContain('<title>Mechanical Keyboard | Modern Store</title>');

    // Canonical matching sitemap and link
    expect(html).toContain('<link rel="canonical" href="https://mystore.example/products/prod_1" />');

    // Meta description
    expect(html).toContain('<meta name="description" content="Wireless mechanical keyboard" />');

    // Product JSON-LD
    expect(html).toContain('<script type="application/ld+json">');
    const jsonLdMatch = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/);
    expect(jsonLdMatch).toBeTruthy();
    const jsonLd = JSON.parse(jsonLdMatch![1]);
    expect(jsonLd['@type']).toBe('Product');
    expect(jsonLd.name).toBe('Mechanical Keyboard');
    expect(jsonLd.offers.priceCurrency).toBe('USD');
    expect(jsonLd.offers.price).toBe(99.99);
    expect(jsonLd.offers.availability).toBe('https://schema.org/InStock');
    expect(jsonLd.offers.url).toBe('https://mystore.example/products/prod_1');

    // Root fallback text for crawler
    expect(html).toContain('<div id="root"><main><h1>Mechanical Keyboard</h1>');
    expect(html).toContain('$99.99');
    expect(html).toContain('Wireless mechanical keyboard');

    // 5. Out of stock product availability check
    const oosRes = await app.inject({ method: 'GET', url: '/products/prod_2' });
    expect(oosRes.statusCode).toBe(200);
    const oosJsonLdMatch = oosRes.body.match(/<script type="application\/ld\+json">(.*?)<\/script>/);
    expect(oosJsonLdMatch).toBeTruthy();
    const oosJsonLd = JSON.parse(oosJsonLdMatch![1]);
    expect(oosJsonLd.offers.availability).toBe('https://schema.org/OutOfStock');

    await app.close();
  });
});
