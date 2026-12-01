import type { Project } from '@templateforge/core';

export function hasEcommerceProductCatalog(project: Project): boolean {
  return Boolean(
    project.collections?.some((c) => c.id === 'products') &&
    project.pages?.some((p) =>
      Object.values(p.components || {}).some((c: any) => c.templateId === 'ecom.product_catalog')
    )
  );
}

export function generateStoreSeoModule(project: Project): string {
  return `// Storefront search metadata
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatPrice(amount, currency = 'USD', locale = 'en-US') {
  const num = Number(amount || 0);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'VND' || currency === 'JPY' ? 0 : 2,
    }).format(num);
  } catch {
    return \`\${currency} \${num.toFixed(2)}\`;
  }
}

function getSiteOrigin(raw) {
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password
        || url.pathname !== '/' || url.search || url.hash) return '';
    return url.origin;
  } catch {
    return '';
  }
}

export function registerStoreSeo(app, options = {}) {
  const {
    listProducts = () => [],
    getProduct = () => null,
    renderIndexHtml = () => '<!doctype html><html lang="en"><head><title>Store</title></head><body><div id="root"></div></body></html>',
    project = ${JSON.stringify({ name: project.name, description: project.description || '', theme: project.theme })},
  } = options;

  app.get('/robots.txt', async (_req, reply) => {
    const siteUrl = getSiteOrigin(process.env.SITE_URL || options.siteUrl);
    const lines = ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /admin', 'Disallow: /account', 'Disallow: /cart'];
    if (siteUrl) {
      lines.push(\`Sitemap: \${siteUrl}/sitemap.xml\`);
    }
    return reply.type('text/plain; charset=utf-8').send(lines.join('\\n') + '\\n');
  });

  app.get('/sitemap.xml', async (req, reply) => {
    const siteUrl = getSiteOrigin(process.env.SITE_URL || options.siteUrl);
    const baseUrl = siteUrl;
    if (!baseUrl) return reply.status(404).send('Set SITE_URL to enable the sitemap.');
    const prods = await listProducts();
    const urls = [
      baseUrl ? \`  <url>\\n    <loc>\${escapeXml(baseUrl)}/</loc>\\n  </url>\` : '',
      ...prods.map((p) => {
        const prodUrl = \`\${baseUrl}/products/\${encodeURIComponent(String(p.id))}\`;
        return \`  <url>\\n    <loc>\${escapeXml(prodUrl)}</loc>\\n  </url>\`;
      }),
    ].filter(Boolean);

    const xml = \`<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\\n\${urls.join('\\n')}\\n</urlset>\\n\`;
    return reply.type('application/xml; charset=utf-8').send(xml);
  });

  app.get('/products/:id', async (req, reply) => {
    const { id } = req.params;
    const product = await getProduct(id);
    if (!product) {
      return reply.status(404).type('text/html; charset=utf-8').send(
        '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Product Not Found</title></head><body><h1>404 - Product Not Found</h1></body></html>'
      );
    }

    const siteUrl = getSiteOrigin(process.env.SITE_URL || options.siteUrl);
    const baseUrl = siteUrl;
    const canonicalUrl = \`\${baseUrl}/products/\${encodeURIComponent(String(product.id))}\`;

    const currency = project.theme?.currency || 'USD';
    const locale = project.theme?.locale || 'en-US';
    const priceFormatted = formatPrice(product.price, currency, locale);

    const prodName = String(product.name || product.title || 'Product');
    const prodDesc = String(product.description || '');
    const pageTitle = \`\${prodName} | \${project.name || 'Store'}\`;

    let html = (await renderIndexHtml(req)).replaceAll('="./assets/', '="/assets/');

    // Title
    if (/<title>[\\s\\S]*?<\\/title>/i.test(html)) {
      html = html.replace(/<title>[\\s\\S]*?<\\/title>/i, \`<title>\${escapeHtml(pageTitle)}</title>\`);
    } else {
      html = html.replace('</head>', \`  <title>\${escapeHtml(pageTitle)}</title>\\n</head>\`);
    }

    // Canonical
    const canonicalTag = \`<link rel="canonical" href="\${escapeHtml(canonicalUrl)}" />\`;
    if (/<link[^>]+rel=["']canonical["'][^>]*>/i.test(html)) {
      html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/i, canonicalTag);
    } else {
      html = html.replace('</head>', \`  \${canonicalTag}\\n</head>\`);
    }

    // Meta description
    const metaDescTag = \`<meta name="description" content="\${escapeHtml(prodDesc || prodName)}" />\`;
    if (/<meta[^>]+name=["']description["'][^>]*>/i.test(html)) {
      html = html.replace(/<meta[^>]+name=["']description["'][^>]*>/i, metaDescTag);
    } else {
      html = html.replace('</head>', \`  \${metaDescTag}\\n</head>\`);
    }

    // Product JSON-LD
    const stock = Number(product.stock ?? product.quantity ?? 0);
    const jsonLd = {
      '@context': 'https://schema.org/',
      '@type': 'Product',
      name: prodName,
      description: prodDesc,
      sku: String(product.sku || product.id),
      offers: {
        '@type': 'Offer',
        url: canonicalUrl,
        priceCurrency: currency,
        price: Number(product.price || 0),
        availability: stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      },
    };
    const image = String(product.imageUrl || product.image || '');
    if (/^https:\\/\\//i.test(image) || /^\\/(?!\\/)/.test(image)) {
      jsonLd.image = [image.startsWith('/') && baseUrl ? baseUrl + image : image];
    }
    const safeJsonLdString = JSON.stringify(jsonLd).replace(/</g, '\\\\u003c');
    const jsonLdTag = \`<script type="application/ld+json">\${safeJsonLdString}</script>\`;
    html = html.replace('</head>', \`  \${jsonLdTag}\\n</head>\`);

    if (baseUrl) {
      const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: project.name || 'Store', item: baseUrl + '/' },
        { '@type': 'ListItem', position: 2, name: prodName, item: canonicalUrl },
      ] };
      html = html.replace('</head>', () => '<script type="application/ld+json">' + JSON.stringify(crumbs).replace(/</g, '\\u003c') + '</script></head>');
    }

    // Fallback text in root for product crawler
    const fallbackText = \`<div id="root"><main><h1>\${escapeHtml(prodName)}</h1><p>\${escapeHtml(priceFormatted)}</p><p>\${escapeHtml(prodDesc)}</p></main></div>\`;
    if (/<div id="root"[^>]*>[\\s\\S]*?<\\/div>/i.test(html)) {
      html = html.replace(/<div id="root"[^>]*>[\\s\\S]*?<\\/div>/i, fallbackText);
    } else if (html.includes('<div id="root"></div>')) {
      html = html.replace('<div id="root"></div>', fallbackText);
    }

    return reply.type('text/html; charset=utf-8').send(html);
  });
}
`;
}
