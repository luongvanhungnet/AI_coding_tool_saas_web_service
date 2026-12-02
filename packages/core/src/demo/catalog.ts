import { z } from 'zod';
import { assertSafeObject, isSafeUrl, SECRET_FIELD_KEYS, slugify } from '../security/validators.js';

export const PresentationSchema = z.enum(['cinematic', 'editorial', 'minimal']);
export const DemoPackIdSchema = z.enum(['outdoor', 'books', 'workspace']);
export type DemoPackId = z.infer<typeof DemoPackIdSchema>;

export const DemoProductSchema = z.object({
  id: z.string().trim().min(1),
  sku: z.string().trim().min(1),
  slug: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  price: z.number().finite().positive(),
  stock: z.number().int().nonnegative(),
  description: z.string(),
  imageUrl: z.string().trim().min(1).optional(),
});
export type DemoProduct = z.infer<typeof DemoProductSchema>;

export const DemoProductsSchema = z.array(DemoProductSchema).min(1);

export const DemoPackSchema = z.object({
  id: DemoPackIdSchema,
  slug: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  description: z.string().trim().min(1),
  headline: z.string().trim().min(1),
  subtitle: z.string().trim().min(1),
  categories: z.array(z.string().trim().min(1)).optional(),
  collections: z.array(z.string().trim().min(1)).optional(),
  posterUrl: z.string().trim().min(1).optional(),
  videoUrl: z.string().trim().min(1).optional(),
  products: DemoProductsSchema,
});
export type DemoPack = z.infer<typeof DemoPackSchema>;

export const DEMO_PACKS: Record<DemoPackId, DemoPack> = {
  outdoor: {
    id: 'outdoor',
    slug: 'outdoor',
    name: 'Trail Supply',
    description: 'Camping, outdoor adventures, hiking and equipment stores.',
    headline: 'Make the outdoors yours.',
    subtitle: 'Trail-tested essentials for weekends under an open sky.',
    categories: ['Shelter', 'Sleep Gear', 'Camp Kitchen'],
    collections: ['weekend-camp', 'trail-essentials'],
    posterUrl: '/demo-media/outdoor.jpg',
    videoUrl: '/demo-media/outdoor.mp4',
    products: [
      {
        id: 'trail_tent',
        sku: 'OUT-101',
        slug: 'trailhead-tent',
        name: 'Trailhead Tent',
        price: 149,
        stock: 17,
        description: 'A freestanding two-person shelter with a compact carry bag.',
        imageUrl: '/demo-media/outdoor-scene-1.jpg',
      },
      {
        id: 'trail_bag',
        sku: 'OUT-102',
        slug: 'summit-sleeping-bag',
        name: 'Summit Sleeping Bag',
        price: 79,
        stock: 28,
        description: 'A lightweight synthetic sleeping bag for three-season camping.',
        imageUrl: '/demo-media/outdoor-scene-2.jpg',
      },
      {
        id: 'trail_stove',
        sku: 'OUT-103',
        slug: 'basecamp-stove',
        name: 'Basecamp Stove',
        price: 45,
        stock: 32,
        description: 'A compact folding stove for simple meals on the trail.',
        imageUrl: '/demo-media/outdoor-scene-3.jpg',
      },
    ],
  },
  books: {
    id: 'books',
    slug: 'books',
    name: 'Folio & Field',
    description: 'Bookstores, reading clubs, publishing and gifts for readers.',
    headline: 'Find your next good read.',
    subtitle: 'A small collection of stories and books to return to.',
    categories: ['Short Fiction', 'Journals', 'Essays'],
    collections: ['coastal-reads', 'reader-gifts'],
    posterUrl: '/demo-media/books.jpg',
    videoUrl: '/demo-media/books.mp4',
    products: [
      {
        id: 'folio_stories',
        sku: 'BKS-101',
        slug: 'the-quiet-coast',
        name: 'The Quiet Coast',
        price: 19,
        stock: 22,
        description: 'A collection of fictional short stories set beside the sea.',
        imageUrl: '/demo-media/books-scene-1.jpg',
      },
      {
        id: 'folio_journal',
        sku: 'BKS-102',
        slug: 'field-notes-for-readers',
        name: 'Field Notes for Readers',
        price: 14,
        stock: 38,
        description: 'A ruled reading journal with room for quotes and reflections.',
        imageUrl: '/demo-media/books-scene-2.jpg',
      },
      {
        id: 'folio_essay',
        sku: 'BKS-103',
        slug: 'between-the-shelves',
        name: 'Between the Shelves',
        price: 22,
        stock: 15,
        description: 'Illustrated essays on libraries and the people who keep them.',
        imageUrl: '/demo-media/books-scene-3.jpg',
      },
    ],
  },
  workspace: {
    id: 'workspace',
    slug: 'workspace',
    name: 'Form & Function',
    description: 'Desk accessories, electronics, home office and studio equipment.',
    headline: 'A better place to work.',
    subtitle: 'Useful objects for a quieter, more organized desk.',
    categories: ['Lighting', 'Desk Surfaces', 'Stands'],
    collections: ['focused-desk', 'studio-setup'],
    posterUrl: '/demo-media/workspace.jpg',
    videoUrl: '/demo-media/workspace.mp4',
    products: [
      {
        id: 'desk_light',
        sku: 'WRK-101',
        slug: 'pivot-desk-light',
        name: 'Pivot Desk Light',
        price: 89,
        stock: 14,
        description: 'A dimmable task lamp with an adjustable aluminum arm.',
        imageUrl: '/demo-media/workspace-scene-1.jpg',
      },
      {
        id: 'desk_mat',
        sku: 'WRK-102',
        slug: 'felt-desk-mat',
        name: 'Felt Desk Mat',
        price: 39,
        stock: 32,
        description: 'A soft recycled-felt surface with a non-slip backing.',
        imageUrl: '/demo-media/workspace-scene-2.jpg',
      },
      {
        id: 'desk_stand',
        sku: 'WRK-103',
        slug: 'oak-laptop-stand',
        name: 'Oak Laptop Stand',
        price: 62,
        stock: 18,
        description: 'A solid oak riser with room for cable routing.',
        imageUrl: '/demo-media/workspace-scene-3.jpg',
      },
    ],
  },
};

export interface DemoCatalogValidationIssue {
  code: string;
  path: string;
  message: string;
}

export interface DemoCatalogSummary {
  packCount: number;
  productCount: number;
  categoryCount: number;
  collectionCount: number;
  mediaUrlsChecked: number;
}

export interface DemoCatalogValidationResult {
  valid: boolean;
  errors: DemoCatalogValidationIssue[];
  summary: DemoCatalogSummary;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SENSITIVE_KEY_RE = /^(?:password|passwd|secret|token|apikey|api_key|private_?key|ssn|email|phone|mobile|street_?address|credit_?card)$/i;
const SECRET_OR_PII_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'API key token', regex: /\bsk-[A-Za-z0-9_-]{8,}\b/ },
  { label: 'credential assignment', regex: /\b(?:DEEPSEEK_API_KEY|VNP_HASH_SECRET|VNPAY_HASH_SECRET|AUTH_SECRET|STORE_ADMIN_PASSWORD)\b/i },
  { label: 'bearer token', regex: /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/i },
  { label: 'private key block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: 'email address', regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/ },
  { label: 'phone number', regex: /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/ },
  { label: 'SSN-like identifier', regex: /\b\d{3}-\d{2}-\d{4}\b/ },
];

export function isSafeDemoMediaUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^(mailto:|tel:|#)/i.test(trimmed)) return false;
  return isSafeUrl(trimmed);
}

export function normalizeDemoPack(pack: DemoPack): DemoPack {
  const seenProductIds = new Set<string>();
  const seenSkus = new Set<string>();
  const products: DemoProduct[] = [];

  for (const raw of pack.products) {
    const id = raw.id.trim();
    const sku = raw.sku.trim();
    const skuKey = sku.toLowerCase();
    if (seenProductIds.has(id) || seenSkus.has(skuKey)) continue;
    seenProductIds.add(id);
    seenSkus.add(skuKey);
    products.push({
      ...raw,
      id,
      sku,
      slug: (raw.slug ?? slugify(raw.name)).trim(),
      name: raw.name.trim(),
      imageUrl: (raw.imageUrl ?? `/demo-media/${pack.id}.jpg`).trim(),
    });
  }

  const seenCategories = new Set<string>();
  const categories: string[] = [];
  for (const raw of pack.categories ?? []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenCategories.has(key)) continue;
    seenCategories.add(key);
    categories.push(trimmed);
  }

  const seenCollections = new Set<string>();
  const collections: string[] = [];
  for (const raw of pack.collections ?? []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenCollections.has(key)) continue;
    seenCollections.add(key);
    collections.push(trimmed);
  }

  return {
    ...pack,
    slug: (pack.slug ?? pack.id).trim(),
    name: pack.name.trim(),
    description: pack.description.trim(),
    headline: pack.headline.trim(),
    subtitle: pack.subtitle.trim(),
    categories,
    collections,
    posterUrl: (pack.posterUrl ?? `/demo-media/${pack.id}.jpg`).trim(),
    videoUrl: (pack.videoUrl ?? `/demo-media/${pack.id}.mp4`).trim(),
    products,
  };
}

function scanForSecretsOrPii(
  value: unknown,
  currentPath: string,
  issues: DemoCatalogValidationIssue[],
): void {
  if (typeof value === 'string') {
    for (const pattern of SECRET_OR_PII_PATTERNS) {
      if (pattern.regex.test(value)) {
        issues.push({
          code: 'SECRET_OR_PII_DETECTED',
          path: currentPath,
          message: `Potential ${pattern.label} detected in demo catalog fixture.`,
        });
      }
    }
    return;
  }
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanForSecretsOrPii(value[i], `${currentPath}[${i}]`, issues);
    }
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const childPath = `${currentPath}.${key}`;
    if (SECRET_FIELD_KEYS.has(key) || SENSITIVE_KEY_RE.test(key)) {
      issues.push({
        code: 'SECRET_OR_PII_KEY',
        path: childPath,
        message: `Forbidden secret or PII field "${key}" in demo catalog fixture.`,
      });
    }
    scanForSecretsOrPii(child, childPath, issues);
  }
}

export function validateDemoCatalog(
  input: unknown = Object.values(DEMO_PACKS),
): DemoCatalogValidationResult {
  const errors: DemoCatalogValidationIssue[] = [];
  const summary: DemoCatalogSummary = {
    packCount: 0,
    productCount: 0,
    categoryCount: 0,
    collectionCount: 0,
    mediaUrlsChecked: 0,
  };

  if (input === null || input === undefined || typeof input !== 'object') {
    errors.push({
      code: 'INVALID_CATALOG',
      path: 'catalog',
      message: 'Demo catalog must be an array or record of demo packs.',
    });
    return { valid: false, errors, summary };
  }

  try {
    assertSafeObject(input, 'catalog');
  } catch (err) {
    errors.push({
      code: 'UNSAFE_OBJECT',
      path: 'catalog',
      message: err instanceof Error ? err.message : 'Unsafe catalog object.',
    });
    return { valid: false, errors, summary };
  }

  const rawPacks = Array.isArray(input)
    ? input
    : Object.values(input as Record<string, unknown>);

  if (rawPacks.length === 0) {
    errors.push({
      code: 'EMPTY_CATALOG',
      path: 'catalog',
      message: 'Demo catalog must contain at least one demo pack.',
    });
    return { valid: false, errors, summary };
  }

  scanForSecretsOrPii(rawPacks, 'catalog', errors);

  const seenPackIds = new Set<string>();
  const seenPackSlugs = new Set<string>();
  const seenProductIds = new Set<string>();
  const seenProductSkus = new Set<string>();

  for (let i = 0; i < rawPacks.length; i += 1) {
    const packPath = `catalog[${i}]`;
    const parsed = DemoPackSchema.safeParse(rawPacks[i]);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const subPath = issue.path.length > 0 ? `${packPath}.${issue.path.join('.')}` : packPath;
        errors.push({
          code: 'SCHEMA_INVALID',
          path: subPath,
          message: issue.message,
        });
      }
      continue;
    }

    const pack = parsed.data;
    summary.packCount += 1;

    if (seenPackIds.has(pack.id)) {
      errors.push({
        code: 'DUPLICATE_PACK_ID',
        path: `${packPath}.id`,
        message: `Duplicate demo pack id "${pack.id}".`,
      });
    } else {
      seenPackIds.add(pack.id);
    }

    const packSlug = (pack.slug ?? pack.id).trim();
    if (!packSlug || !SLUG_RE.test(packSlug)) {
      errors.push({
        code: 'INVALID_SLUG',
        path: `${packPath}.slug`,
        message: `Demo pack slug "${packSlug}" must be a non-empty lowercase kebab-case slug.`,
      });
    } else if (seenPackSlugs.has(packSlug)) {
      errors.push({
        code: 'DUPLICATE_PACK_SLUG',
        path: `${packPath}.slug`,
        message: `Duplicate demo pack slug "${packSlug}".`,
      });
    } else {
      seenPackSlugs.add(packSlug);
    }

    const posterUrl = pack.posterUrl ?? `/demo-media/${pack.id}.jpg`;
    summary.mediaUrlsChecked += 1;
    if (!isSafeDemoMediaUrl(posterUrl)) {
      errors.push({
        code: 'UNSAFE_URL',
        path: `${packPath}.posterUrl`,
        message: `Unsafe or empty posterUrl "${posterUrl}".`,
      });
    }

    const videoUrl = pack.videoUrl ?? `/demo-media/${pack.id}.mp4`;
    summary.mediaUrlsChecked += 1;
    if (!isSafeDemoMediaUrl(videoUrl)) {
      errors.push({
        code: 'UNSAFE_URL',
        path: `${packPath}.videoUrl`,
        message: `Unsafe or empty videoUrl "${videoUrl}".`,
      });
    }

    const seenCategories = new Set<string>();
    for (let c = 0; c < (pack.categories ?? []).length; c += 1) {
      const category = pack.categories![c].trim();
      const catKey = category.toLowerCase();
      if (seenCategories.has(catKey)) {
        errors.push({
          code: 'DUPLICATE_CATEGORY',
          path: `${packPath}.categories[${c}]`,
          message: `Duplicate category "${category}" in pack "${pack.id}".`,
        });
      } else {
        seenCategories.add(catKey);
        summary.categoryCount += 1;
      }
    }

    const seenCollections = new Set<string>();
    for (let colIdx = 0; colIdx < (pack.collections ?? []).length; colIdx += 1) {
      const collectionSlug = pack.collections![colIdx].trim();
      if (!SLUG_RE.test(collectionSlug)) {
        errors.push({
          code: 'INVALID_SLUG',
          path: `${packPath}.collections[${colIdx}]`,
          message: `Collection slug "${collectionSlug}" must be a non-empty lowercase kebab-case slug.`,
        });
        continue;
      }
      if (seenCollections.has(collectionSlug)) {
        errors.push({
          code: 'DUPLICATE_COLLECTION',
          path: `${packPath}.collections[${colIdx}]`,
          message: `Duplicate collection "${collectionSlug}" in pack "${pack.id}".`,
        });
      } else {
        seenCollections.add(collectionSlug);
        summary.collectionCount += 1;
      }
    }

    const seenPackProductSlugs = new Set<string>();
    for (let p = 0; p < pack.products.length; p += 1) {
      const product = pack.products[p];
      const prodPath = `${packPath}.products[${p}]`;
      summary.productCount += 1;

      if (seenProductIds.has(product.id)) {
        errors.push({
          code: 'DUPLICATE_PRODUCT_ID',
          path: `${prodPath}.id`,
          message: `Duplicate product id "${product.id}".`,
        });
      } else {
        seenProductIds.add(product.id);
      }

      const skuKey = product.sku.toLowerCase();
      if (seenProductSkus.has(skuKey)) {
        errors.push({
          code: 'DUPLICATE_PRODUCT_SKU',
          path: `${prodPath}.sku`,
          message: `Duplicate product SKU "${product.sku}".`,
        });
      } else {
        seenProductSkus.add(skuKey);
      }

      if (!product.slug || !SLUG_RE.test(product.slug)) {
        errors.push({
          code: 'INVALID_SLUG',
          path: `${prodPath}.slug`,
          message: `Product "${product.id}" must have a non-empty lowercase kebab-case slug.`,
        });
      } else if (seenPackProductSlugs.has(product.slug)) {
        errors.push({
          code: 'DUPLICATE_PRODUCT_SLUG',
          path: `${prodPath}.slug`,
          message: `Duplicate product slug "${product.slug}" in pack "${pack.id}".`,
        });
      } else {
        seenPackProductSlugs.add(product.slug);
      }

      summary.mediaUrlsChecked += 1;
      if (!product.imageUrl || !isSafeDemoMediaUrl(product.imageUrl)) {
        errors.push({
          code: 'UNSAFE_URL',
          path: `${prodPath}.imageUrl`,
          message: `Product "${product.id}" has a missing or unsafe imageUrl.`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    summary,
  };
}
