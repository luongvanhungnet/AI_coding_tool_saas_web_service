export const INVALID_ORDER_TRANSITION_CODE = 'INVALID_ORDER_TRANSITION' as const;

export const ALLOWED_ORDER_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'processing', 'cancelled', 'expired'] as const),
  paid: Object.freeze(['processing', 'shipped', 'refunded'] as const),
  processing: Object.freeze(['shipped', 'cancelled'] as const),
  shipped: Object.freeze(['delivered', 'refunded'] as const),
  delivered: Object.freeze([] as const),
  cancelled: Object.freeze([] as const),
  expired: Object.freeze([] as const),
  refunded: Object.freeze([] as const),
});

export type OrderLifecycleStatus = keyof typeof ALLOWED_ORDER_TRANSITIONS;

export const TERMINAL_ORDER_STATUSES = Object.freeze([
  'delivered',
  'cancelled',
  'expired',
  'refunded',
] as const);

export const RESTOCK_ORDER_STATUSES = Object.freeze([
  'cancelled',
  'expired',
  'refunded',
] as const);

export const GENERATED_SALES_SERVER_MJS = String.raw`import crypto from 'node:crypto';

export const INVALID_ORDER_TRANSITION_CODE = 'INVALID_ORDER_TRANSITION';

export const ALLOWED_ORDER_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'processing', 'cancelled', 'expired']),
  paid: Object.freeze(['processing', 'shipped', 'refunded']),
  processing: Object.freeze(['shipped', 'cancelled']),
  shipped: Object.freeze(['delivered', 'refunded']),
  delivered: Object.freeze([]),
  cancelled: Object.freeze([]),
  expired: Object.freeze([]),
  refunded: Object.freeze([]),
});

export const TERMINAL_ORDER_STATUSES = Object.freeze(['delivered', 'cancelled', 'expired', 'refunded']);
export const RESTOCK_ORDER_STATUSES = Object.freeze(['cancelled', 'expired', 'refunded']);

const ORDER_STATUS_DISPLAY = Object.freeze({
  pending: 'Pending',
  paid: 'Paid',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Expired',
  refunded: 'Refunded',
});

const RESTOCK_STATUS_SET = new Set(RESTOCK_ORDER_STATUSES);

export function normalizeOrderStatus(raw) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ALLOWED_ORDER_TRANSITIONS, key) ? key : null;
}

export function formatOrderStatus(raw) {
  const key = normalizeOrderStatus(raw);
  return key ? ORDER_STATUS_DISPLAY[key] : null;
}

export function isTerminalOrderStatus(raw) {
  const key = normalizeOrderStatus(raw);
  return key !== null && ALLOWED_ORDER_TRANSITIONS[key].length === 0;
}

export function canTransitionOrderStatus(fromStatus, toStatus) {
  const from = normalizeOrderStatus(fromStatus);
  const to = normalizeOrderStatus(toStatus);
  if (!from || !to) return false;
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export function validateOrderTransition(fromStatus, toStatus) {
  const from = normalizeOrderStatus(fromStatus);
  const to = normalizeOrderStatus(toStatus);
  if (!to) {
    return { ok: false, status: 400, code: 'INVALID_ORDER_STATUS', error: 'Invalid order status.' };
  }
  if (!from) {
    return {
      ok: false,
      status: 409,
      code: INVALID_ORDER_TRANSITION_CODE,
      error: 'Order has an unrecognized current status.',
      from: String(fromStatus ?? ''),
      to,
      allowed: [],
    };
  }
  const allowed = ALLOWED_ORDER_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      status: 409,
      code: INVALID_ORDER_TRANSITION_CODE,
      error: 'Cannot transition order from "' + ORDER_STATUS_DISPLAY[from] + '" to "' + ORDER_STATUS_DISPLAY[to] + '".',
      from,
      to,
      allowed: [...allowed],
    };
  }
  return {
    ok: true,
    from,
    to,
    canonicalStatus: ORDER_STATUS_DISPLAY[to],
    shouldRestock: RESTOCK_STATUS_SET.has(to),
  };
}

function toMinorUnits(amount) {
  const n = Number(amount || 0);
  return Math.round((Number.isFinite(n) ? n : 0) * 100);
}

function fromMinorUnits(minor) {
  return Math.round(Number(minor || 0)) / 100;
}

export function computeEffectiveUnitPriceMinor(basePriceMinor, discountType, discountValue) {
  const safeBase = Math.max(0, Math.round(Number.isFinite(basePriceMinor) ? basePriceMinor : 0));
  const val = Number(discountValue);
  if (!Number.isFinite(val) || val < 0) return safeBase;
  if (discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, val));
    return Math.max(0, safeBase - Math.round((safeBase * pct) / 100));
  }
  if (discountType === 'fixed') {
    return Math.max(0, safeBase - toMinorUnits(val));
  }
  if (discountType === 'fixed_price') {
    return Math.min(safeBase, Math.max(0, toMinorUnits(val)));
  }
  return safeBase;
}

export function isWithinSaleWindow(startsAt, endsAt, nowMs) {
  const startMs = Date.parse(startsAt);
  const endMs = Date.parse(endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(nowMs)) return false;
  if (endMs <= startMs) return false;
  return nowMs >= startMs && nowMs < endMs;
}

export function evaluateFlashSaleStatus(row, nowMs) {
  if (!row || Number(row.active) !== 1) return 'inactive';
  const startMs = Date.parse(row.starts_at ?? row.startsAt);
  const endMs = Date.parse(row.ends_at ?? row.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 'inactive';
  if (nowMs >= endMs) return 'ended';
  const quotaTotal = Number(row.quota_total ?? row.quotaTotal ?? 0);
  const quotaUsed = Number(row.quota_used ?? row.quotaUsed ?? 0);
  if (quotaUsed >= quotaTotal) return 'sold_out';
  if (nowMs < startMs) return 'upcoming';
  return 'active';
}

/**
 * Aggregate duplicate product lines before stock and flash-sale quota validation.
 * Client-supplied pricing fields are discarded completely.
 */
export function aggregateCheckoutItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, status: 400, error: 'Cart is empty.' };
  }
  const byProduct = new Map();
  for (const raw of rawItems) {
    const productId = String(raw?.productId ?? '').trim();
    if (!productId) {
      return { ok: false, status: 400, error: 'Each checkout item must specify a productId.' };
    }
    const qtyRaw = raw?.quantity === undefined || raw?.quantity === null ? 1 : Number(raw.quantity);
    if (!Number.isFinite(qtyRaw) || !Number.isInteger(qtyRaw) || qtyRaw < 1) {
      return { ok: false, status: 400, error: 'Item quantity must be a positive integer.' };
    }
    const flashSaleId = raw?.flashSaleId ? String(raw.flashSaleId).trim() : null;
    const existing = byProduct.get(productId);
    if (existing) {
      if (flashSaleId && existing.flashSaleId && existing.flashSaleId !== flashSaleId) {
        return { ok: false, status: 400, error: 'Conflicting flash sale IDs for duplicate product line.' };
      }
      existing.quantity += qtyRaw;
      if (!existing.flashSaleId && flashSaleId) existing.flashSaleId = flashSaleId;
    } else {
      byProduct.set(productId, { productId, quantity: qtyRaw, flashSaleId });
    }
  }
  return { ok: true, items: Array.from(byProduct.values()) };
}

export function ensureOrderLifecycleSchema(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS order_lifecycle (' +
      'id TEXT PRIMARY KEY,' +
      "status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'expired', 'refunded'))," +
      "payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery'," +
      "items_snapshot_json TEXT NOT NULL DEFAULT '[]'," +
      'expires_at TEXT,' +
      'restocked_at TEXT,' +
      'created_at TEXT NOT NULL,' +
      'updated_at TEXT NOT NULL' +
    ');' +
    'CREATE INDEX IF NOT EXISTS idx_order_lifecycle_status_expires ON order_lifecycle (status, expires_at);',
  );
}

export function ensureSalesSchema(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS flash_sales (' +
      'id TEXT PRIMARY KEY,' +
      'title TEXT NOT NULL,' +
      'product_id TEXT NOT NULL,' +
      "discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed', 'fixed_price'))," +
      'discount_value REAL NOT NULL,' +
      'starts_at TEXT NOT NULL,' +
      'ends_at TEXT NOT NULL,' +
      'quota_total INTEGER NOT NULL CHECK (quota_total > 0),' +
      'quota_used INTEGER NOT NULL DEFAULT 0 CHECK (quota_used >= 0 AND quota_used <= quota_total),' +
      'max_per_order INTEGER CHECK (max_per_order IS NULL OR max_per_order > 0),' +
      'active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),' +
      'created_at TEXT NOT NULL,' +
      'updated_at TEXT NOT NULL' +
    ');' +
    'CREATE INDEX IF NOT EXISTS idx_flash_sales_product_window ON flash_sales (product_id, active, starts_at, ends_at);' +
    'CREATE TABLE IF NOT EXISTS flash_sale_allocations (' +
      'id TEXT PRIMARY KEY,' +
      'order_id TEXT NOT NULL,' +
      'sale_id TEXT NOT NULL,' +
      'product_id TEXT NOT NULL,' +
      'quantity INTEGER NOT NULL CHECK (quantity > 0),' +
      "status TEXT NOT NULL CHECK (status IN ('pending', 'committed', 'restored'))," +
      'created_at TEXT NOT NULL,' +
      'updated_at TEXT NOT NULL' +
    ');' +
    'CREATE INDEX IF NOT EXISTS idx_flash_sale_allocations_order ON flash_sale_allocations (order_id);' +
    'CREATE INDEX IF NOT EXISTS idx_flash_sale_allocations_sale ON flash_sale_allocations (sale_id);',
  );
  ensureOrderLifecycleSchema(db);
}

function compareDeterministicCandidates(a, b) {
  if (a.effectiveUnitPriceMinor !== b.effectiveUnitPriceMinor) {
    return a.effectiveUnitPriceMinor - b.effectiveUnitPriceMinor;
  }
  const endDiff = Date.parse(a.row.ends_at) - Date.parse(b.row.ends_at);
  if (endDiff !== 0) return endDiff;
  const startDiff = Date.parse(a.row.starts_at) - Date.parse(b.row.starts_at);
  if (startDiff !== 0) return startDiff;
  const createdDiff = String(a.row.created_at).localeCompare(String(b.row.created_at));
  if (createdDiff !== 0) return createdDiff;
  return String(a.row.id).localeCompare(String(b.row.id));
}

function formatSaleRow(row, prod, nowMs) {
  const baseMinor = prod ? toMinorUnits(prod.price) : null;
  const effectiveMinor = baseMinor !== null
    ? computeEffectiveUnitPriceMinor(baseMinor, row.discount_type, row.discount_value)
    : null;
  const quotaTotal = Number(row.quota_total);
  const quotaUsed = Number(row.quota_used);
  return {
    id: String(row.id),
    title: String(row.title),
    productId: String(row.product_id),
    productName: prod ? String(prod.name || prod.title || row.product_id) : String(row.product_id),
    discountType: String(row.discount_type),
    discountValue: Number(row.discount_value),
    originalUnitPrice: baseMinor !== null ? fromMinorUnits(baseMinor) : null,
    effectiveUnitPrice: effectiveMinor !== null ? fromMinorUnits(effectiveMinor) : null,
    startsAt: String(row.starts_at),
    endsAt: String(row.ends_at),
    quotaTotal,
    quotaUsed,
    quotaRemaining: Math.max(0, quotaTotal - quotaUsed),
    maxPerOrder: row.max_per_order === null || row.max_per_order === undefined ? null : Number(row.max_per_order),
    active: Number(row.active) === 1,
    status: evaluateFlashSaleStatus(row, nowMs),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createSalesService({
  db,
  getProduct,
  listProducts,
  upsertProduct = null,
  getOrder = null,
  upsertOrder = null,
  now = () => Date.now(),
  logAudit = () => {},
}) {
  ensureSalesSchema(db);

  function getNowMs() {
    const t = Number(now());
    return Number.isFinite(t) ? t : Date.now();
  }

  function getServerTime() {
    return new Date(getNowMs()).toISOString();
  }

  function validateCampaignPayload(input, minQuotaUsed = 0) {
    const title = String(input?.title ?? '').trim();
    if (!title || title.length > 160) {
      return { ok: false, status: 400, error: 'Campaign title is required (1-160 chars).' };
    }
    const productId = String(input?.productId ?? '').trim();
    if (!productId) {
      return { ok: false, status: 400, error: 'productId is required.' };
    }
    const prod = getProduct(productId);
    if (!prod) {
      return { ok: false, status: 404, error: 'Product ' + productId + ' not found.' };
    }
    const discountType = String(input?.discountType ?? '').trim();
    if (!['percent', 'fixed', 'fixed_price'].includes(discountType)) {
      return { ok: false, status: 400, error: 'discountType must be percent, fixed, or fixed_price.' };
    }
    const discountValue = Number(input?.discountValue);
    if (!Number.isFinite(discountValue)) {
      return { ok: false, status: 400, error: 'discountValue must be a finite number.' };
    }
    const basePriceMinor = toMinorUnits(prod.price);
    if (discountType === 'percent') {
      if (discountValue <= 0 || discountValue > 100) {
        return { ok: false, status: 400, error: 'percent discountValue must be > 0 and <= 100.' };
      }
    } else if (discountType === 'fixed') {
      if (discountValue <= 0 || toMinorUnits(discountValue) > basePriceMinor) {
        return { ok: false, status: 400, error: 'fixed discountValue must be > 0 and <= product price.' };
      }
    } else if (discountType === 'fixed_price') {
      if (discountValue < 0 || toMinorUnits(discountValue) > basePriceMinor) {
        return { ok: false, status: 400, error: 'fixed_price discountValue must be >= 0 and <= product price.' };
      }
    }

    const startMs = Date.parse(String(input?.startsAt ?? ''));
    const endMs = Date.parse(String(input?.endsAt ?? ''));
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return { ok: false, status: 400, error: 'Valid ISO startsAt and endsAt (endsAt > startsAt) required.' };
    }

    const quotaTotal = Number(input?.quotaTotal);
    if (!Number.isFinite(quotaTotal) || !Number.isInteger(quotaTotal) || quotaTotal <= 0) {
      return { ok: false, status: 400, error: 'quotaTotal must be a positive integer.' };
    }
    if (quotaTotal < minQuotaUsed) {
      return { ok: false, status: 400, error: 'quotaTotal cannot be less than quotaUsed (' + minQuotaUsed + ').' };
    }

    let maxPerOrder = null;
    if (input?.maxPerOrder !== undefined && input?.maxPerOrder !== null && input?.maxPerOrder !== '') {
      const mpo = Number(input.maxPerOrder);
      if (!Number.isFinite(mpo) || !Number.isInteger(mpo) || mpo <= 0 || mpo > quotaTotal) {
        return { ok: false, status: 400, error: 'maxPerOrder must be an integer between 1 and quotaTotal.' };
      }
      maxPerOrder = mpo;
    }

    const active = input?.active === undefined ? true : Boolean(input.active);
    return {
      ok: true,
      prod,
      data: {
        title,
        productId,
        discountType,
        discountValue,
        startsAt: new Date(startMs).toISOString(),
        endsAt: new Date(endMs).toISOString(),
        quotaTotal,
        maxPerOrder,
        active: active ? 1 : 0,
      },
    };
  }

  function listAdminSales() {
    const nowMs = getNowMs();
    const rows = db.prepare('SELECT * FROM flash_sales ORDER BY created_at DESC, id ASC').all();
    const prodMap = new Map(listProducts().map((p) => [String(p.id), p]));
    return rows.map((row) => formatSaleRow(row, prodMap.get(String(row.product_id)) || null, nowMs));
  }

  function getSaleById(id) {
    const row = db.prepare('SELECT * FROM flash_sales WHERE id = ?').get(String(id));
    if (!row) return null;
    return formatSaleRow(row, getProduct(String(row.product_id)), getNowMs());
  }

  function createSale(input, actorEmail = 'admin') {
    const v = validateCampaignPayload(input, 0);
    if (!v.ok) return v;
    const nowIso = new Date(getNowMs()).toISOString();
    const id = String(input?.id || 'fs_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex'));
    if (db.prepare('SELECT id FROM flash_sales WHERE id = ?').get(id)) {
      return { ok: false, status: 409, error: 'Flash sale ID already exists.' };
    }
    db.prepare(
      'INSERT INTO flash_sales (id, title, product_id, discount_type, discount_value, starts_at, ends_at, quota_total, quota_used, max_per_order, active, created_at, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)',
    ).run(
      id,
      v.data.title,
      v.data.productId,
      v.data.discountType,
      v.data.discountValue,
      v.data.startsAt,
      v.data.endsAt,
      v.data.quotaTotal,
      v.data.maxPerOrder,
      v.data.active,
      nowIso,
      nowIso,
    );
    logAudit(actorEmail, 'CREATE_FLASH_SALE', id);
    const row = db.prepare('SELECT * FROM flash_sales WHERE id = ?').get(id);
    return { ok: true, status: 201, sale: formatSaleRow(row, v.prod, getNowMs()) };
  }

  function updateSale(id, patch, actorEmail = 'admin') {
    const existing = db.prepare('SELECT * FROM flash_sales WHERE id = ?').get(String(id));
    if (!existing) return { ok: false, status: 404, error: 'Flash sale not found.' };
    const merged = {
      title: patch?.title !== undefined ? patch.title : existing.title,
      productId: patch?.productId !== undefined ? patch.productId : existing.product_id,
      discountType: patch?.discountType !== undefined ? patch.discountType : existing.discount_type,
      discountValue: patch?.discountValue !== undefined ? patch.discountValue : existing.discount_value,
      startsAt: patch?.startsAt !== undefined ? patch.startsAt : existing.starts_at,
      endsAt: patch?.endsAt !== undefined ? patch.endsAt : existing.ends_at,
      quotaTotal: patch?.quotaTotal !== undefined ? patch.quotaTotal : existing.quota_total,
      maxPerOrder: patch?.maxPerOrder !== undefined ? patch.maxPerOrder : existing.max_per_order,
      active: patch?.active !== undefined ? patch.active : Number(existing.active) === 1,
    };
    const v = validateCampaignPayload(merged, Number(existing.quota_used));
    if (!v.ok) return v;
    const nowIso = new Date(getNowMs()).toISOString();
    db.prepare(
      'UPDATE flash_sales SET title = ?, product_id = ?, discount_type = ?, discount_value = ?, starts_at = ?, ends_at = ?, quota_total = ?, max_per_order = ?, active = ?, updated_at = ? WHERE id = ?',
    ).run(
      v.data.title,
      v.data.productId,
      v.data.discountType,
      v.data.discountValue,
      v.data.startsAt,
      v.data.endsAt,
      v.data.quotaTotal,
      v.data.maxPerOrder,
      v.data.active,
      nowIso,
      String(id),
    );
    logAudit(actorEmail, 'UPDATE_FLASH_SALE', String(id));
    const row = db.prepare('SELECT * FROM flash_sales WHERE id = ?').get(String(id));
    return { ok: true, status: 200, sale: formatSaleRow(row, v.prod, getNowMs()) };
  }

  function deleteSale(id, actorEmail = 'admin') {
    const existing = db.prepare('SELECT id FROM flash_sales WHERE id = ?').get(String(id));
    if (!existing) return { ok: false, status: 404, error: 'Flash sale not found.' };
    db.prepare('DELETE FROM flash_sales WHERE id = ?').run(String(id));
    logAudit(actorEmail, 'DELETE_FLASH_SALE', String(id));
    return { ok: true, status: 200 };
  }

  function selectWinningActiveRowForProduct(productId, basePriceMinor, nowMs) {
    const rows = db.prepare('SELECT * FROM flash_sales WHERE product_id = ? AND active = 1 AND quota_used < quota_total').all(String(productId));
    const candidates = [];
    for (const row of rows) {
      if (!isWithinSaleWindow(row.starts_at, row.ends_at, nowMs)) continue;
      candidates.push({
        row,
        effectiveUnitPriceMinor: computeEffectiveUnitPriceMinor(basePriceMinor, row.discount_type, row.discount_value),
      });
    }
    if (candidates.length === 0) return null;
    candidates.sort(compareDeterministicCandidates);
    return candidates[0];
  }

  function getPublicOffers(nowMs = getNowMs()) {
    const prodMap = new Map(listProducts().map((p) => [String(p.id), p]));
    const rows = db.prepare('SELECT * FROM flash_sales WHERE active = 1 AND quota_used < quota_total').all();
    const activeByProduct = new Map();
    const upcoming = [];

    for (const row of rows) {
      const prod = prodMap.get(String(row.product_id));
      if (!prod) continue;
      const startMs = Date.parse(row.starts_at);
      const endMs = Date.parse(row.ends_at);
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

      if (nowMs >= startMs && nowMs < endMs) {
        const baseMinor = toMinorUnits(prod.price);
        const effectiveUnitPriceMinor = computeEffectiveUnitPriceMinor(baseMinor, row.discount_type, row.discount_value);
        const candidate = { row, prod, effectiveUnitPriceMinor };
        const prev = activeByProduct.get(String(row.product_id));
        if (!prev || compareDeterministicCandidates(candidate, prev) < 0) {
          activeByProduct.set(String(row.product_id), candidate);
        }
      } else if (nowMs < startMs) {
        upcoming.push(formatSaleRow(row, prod, nowMs));
      }
    }

    const active = Array.from(activeByProduct.values())
      .map((c) => formatSaleRow(c.row, c.prod, nowMs))
      .sort((a, b) => {
        const diff = Date.parse(a.endsAt) - Date.parse(b.endsAt);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });

    upcoming.sort((a, b) => {
      const diff = Date.parse(a.startsAt) - Date.parse(b.startsAt);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    return {
      ok: true,
      serverTime: new Date(nowMs).toISOString(),
      active,
      upcoming,
    };
  }

  function previewItemPrice(productId, basePriceMinor, quantity, nowMs = getNowMs()) {
    const winner = selectWinningActiveRowForProduct(productId, basePriceMinor, nowMs);
    if (!winner) {
      return { offer: null, unitPriceMinor: basePriceMinor, discountMinor: 0 };
    }
    const row = winner.row;
    const remaining = Math.max(0, Number(row.quota_total) - Number(row.quota_used));
    const mpo = row.max_per_order === null || row.max_per_order === undefined ? null : Number(row.max_per_order);
    if (quantity > remaining || (mpo !== null && quantity > mpo)) {
      return { offer: null, unitPriceMinor: basePriceMinor, discountMinor: 0 };
    }
    return {
      offer: formatSaleRow(row, getProduct(String(productId)), nowMs),
      unitPriceMinor: winner.effectiveUnitPriceMinor,
      discountMinor: Math.max(0, basePriceMinor - winner.effectiveUnitPriceMinor),
    };
  }

  function resolveOfferForCheckout(productId, basePriceMinor, quantity, opts = {}) {
    const nowMs = opts.nowMs ?? getNowMs();
    const requestedSaleId = opts.requestedSaleId ? String(opts.requestedSaleId).trim() : null;
    const label = String(opts.productName || productId);

    let row = null;
    let effectiveUnitPriceMinor = basePriceMinor;

    if (requestedSaleId) {
      row = db.prepare('SELECT * FROM flash_sales WHERE id = ?').get(requestedSaleId);
      if (!row || String(row.product_id) !== String(productId) || Number(row.active) !== 1 || !isWithinSaleWindow(row.starts_at, row.ends_at, nowMs)) {
        return { ok: false, status: 409, error: 'Flash sale offer is no longer active for ' + label + '.' };
      }
      effectiveUnitPriceMinor = computeEffectiveUnitPriceMinor(basePriceMinor, row.discount_type, row.discount_value);
    } else {
      const winner = selectWinningActiveRowForProduct(productId, basePriceMinor, nowMs);
      if (!winner) {
        return { ok: true, offer: null, unitPriceMinor: basePriceMinor, discountMinor: 0 };
      }
      row = winner.row;
      effectiveUnitPriceMinor = winner.effectiveUnitPriceMinor;
    }

    const maxPerOrder = row.max_per_order === null || row.max_per_order === undefined ? null : Number(row.max_per_order);
    if (maxPerOrder !== null && quantity > maxPerOrder) {
      return { ok: false, status: 409, error: 'Flash sale limit of ' + maxPerOrder + ' per order exceeded for ' + label + '.' };
    }
    if (Number(row.quota_used) + quantity > Number(row.quota_total)) {
      return { ok: false, status: 409, error: 'Insufficient flash sale quota for ' + label + '.' };
    }

    return {
      ok: true,
      offer: formatSaleRow(row, getProduct(String(productId)), nowMs),
      unitPriceMinor: effectiveUnitPriceMinor,
      discountMinor: Math.max(0, basePriceMinor - effectiveUnitPriceMinor),
    };
  }

  function consumeQuotaInTx({ orderId, saleId, productId, quantity, allocationStatus = 'committed', nowMs = getNowMs() }) {
    if (!['pending', 'committed'].includes(allocationStatus)) {
      return { ok: false, status: 400, error: 'Invalid allocation status.' };
    }
    const qty = Math.floor(Number(quantity));
    if (!Number.isInteger(qty) || qty <= 0) {
      return { ok: false, status: 400, error: 'Allocation quantity must be positive.' };
    }
    const nowIso = new Date(nowMs).toISOString();
    const res = db.prepare(
      'UPDATE flash_sales SET quota_used = quota_used + ?, updated_at = ? WHERE id = ? AND active = 1 AND quota_used + ? <= quota_total',
    ).run(qty, nowIso, String(saleId), qty);
    if (Number(res.changes) !== 1) {
      return { ok: false, status: 409, error: 'Flash sale quota exhausted.' };
    }
    const allocationId = 'fsa_' + Date.now().toString(36) + '_' + crypto.randomBytes(2).toString('hex');
    db.prepare(
      'INSERT INTO flash_sale_allocations (id, order_id, sale_id, product_id, quantity, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(allocationId, String(orderId), String(saleId), String(productId), qty, allocationStatus, nowIso, nowIso);
    return { ok: true, allocationId, status: allocationStatus };
  }

  function restoreOrderQuotaInTx(orderId, nowMs = getNowMs()) {
    const nowIso = new Date(nowMs).toISOString();
    const rows = db.prepare("SELECT * FROM flash_sale_allocations WHERE order_id = ? AND status IN ('pending', 'committed')").all(String(orderId));
    let restoredCount = 0;
    let restoredUnits = 0;
    for (const alloc of rows) {
      const upd = db.prepare("UPDATE flash_sale_allocations SET status = 'restored', updated_at = ? WHERE id = ? AND status IN ('pending', 'committed')").run(nowIso, alloc.id);
      if (Number(upd.changes) === 1) {
        db.prepare('UPDATE flash_sales SET quota_used = MAX(0, quota_used - ?), updated_at = ? WHERE id = ?').run(Number(alloc.quantity), nowIso, alloc.sale_id);
        restoredCount += 1;
        restoredUnits += Number(alloc.quantity);
      }
    }
    return { ok: true, restoredCount, restoredUnits };
  }

  function commitOrderQuotaInTx(orderId) {
    db.prepare("UPDATE flash_sale_allocations SET status = 'committed', updated_at = ? WHERE order_id = ? AND status = 'pending'").run(new Date(getNowMs()).toISOString(), orderId);
  }

  function hasPaymentsTable() {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'payments'")
      .get();
    return Boolean(row);
  }

  function parseItemsSnapshotJson(rawJson) {
    if (typeof rawJson !== 'string' || !rawJson.trim()) return [];
    try {
      const parsed = JSON.parse(rawJson);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((item) => ({
          productId: String(item?.productId ?? '').trim(),
          quantity: Math.max(0, Math.floor(Number(item?.quantity || 0))),
          stockField: item?.stockField === 'quantity' ? 'quantity' : 'stock',
        }))
        .filter((item) => item.productId && item.quantity > 0);
    } catch {
      return [];
    }
  }

  function extractOrderItemsSnapshot(order, lifecycleRow) {
    const fromLifecycle = parseItemsSnapshotJson(lifecycleRow?.items_snapshot_json);
    if (fromLifecycle.length > 0) return fromLifecycle;
    if (hasPaymentsTable() && (lifecycleRow?.id || order?.id)) {
      const paymentRow = db
        .prepare('SELECT items_snapshot_json FROM payments WHERE order_id = ? LIMIT 1')
        .get(String(lifecycleRow?.id || order?.id));
      const fromPayment = parseItemsSnapshotJson(paymentRow?.items_snapshot_json);
      if (fromPayment.length > 0) return fromPayment;
    }
    return parseItemsSnapshotJson(order?.itemsJson);
  }

  function formatOrderLifecycleRow(row) {
    if (!row) return null;
    return {
      id: String(row.id),
      status: String(row.status),
      paymentMethod: String(row.payment_method || 'Cash on Delivery'),
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      restockedAt: row.restocked_at ? String(row.restocked_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  function getOrderLifecycle(orderId) {
    const row = db.prepare('SELECT * FROM order_lifecycle WHERE id = ?').get(String(orderId));
    return formatOrderLifecycleRow(row);
  }

  function registerOrderLifecycleInTx({
    orderId,
    status = 'Pending',
    paymentMethod = 'Cash on Delivery',
    itemsSnapshot = [],
    expiresAt = null,
    nowMs = getNowMs(),
  }) {
    const normalized = normalizeOrderStatus(status) || 'pending';
    const nowIso = new Date(nowMs).toISOString();
    const cleanSnapshot = Array.isArray(itemsSnapshot)
      ? itemsSnapshot
          .map((item) => ({
            productId: String(item?.productId ?? '').trim(),
            quantity: Math.max(0, Math.floor(Number(item?.quantity || 0))),
            stockField: item?.stockField === 'quantity' ? 'quantity' : 'stock',
          }))
          .filter((item) => item.productId && item.quantity > 0)
      : [];
    db.prepare(
      'INSERT OR IGNORE INTO order_lifecycle (' +
        'id, status, payment_method, items_snapshot_json, expires_at, restocked_at, created_at, updated_at' +
      ') VALUES (?, ?, ?, ?, ?, NULL, ?, ?)',
    ).run(
      String(orderId),
      normalized,
      String(paymentMethod || 'Cash on Delivery'),
      JSON.stringify(cleanSnapshot),
      expiresAt ? String(expiresAt) : null,
      nowIso,
      nowIso,
    );
    return getOrderLifecycle(orderId);
  }

  function ensureLifecycleRowInTx(orderId, order, nowIso) {
    let row = db.prepare('SELECT * FROM order_lifecycle WHERE id = ?').get(String(orderId));
    if (row) return row;
    if (!order) return null;
    const normalized = normalizeOrderStatus(order.status) || 'pending';
    const snapshot = extractOrderItemsSnapshot(order, null);
    let restockedAt = order.restockedAt ? String(order.restockedAt) : null;
    if (!restockedAt && hasPaymentsTable()) {
      const pRow = db
        .prepare('SELECT stock_restored, updated_at FROM payments WHERE order_id = ? LIMIT 1')
        .get(String(orderId));
      if (pRow && Number(pRow.stock_restored) === 1) {
        restockedAt = String(pRow.updated_at || nowIso);
      }
    }
    db.prepare(
      'INSERT OR IGNORE INTO order_lifecycle (' +
        'id, status, payment_method, items_snapshot_json, expires_at, restocked_at, created_at, updated_at' +
      ') VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      String(orderId),
      normalized,
      String(order.paymentMethod || 'Cash on Delivery'),
      JSON.stringify(snapshot),
      order.expiresAt ? String(order.expiresAt) : null,
      restockedAt,
      String(order.createdAt || nowIso),
      nowIso,
    );
    row = db.prepare('SELECT * FROM order_lifecycle WHERE id = ?').get(String(orderId));
    return row || null;
  }

  function restockOrderInTx(orderId, { order = null, itemsSnapshot = null, nowMs = getNowMs() } = {}) {
    const id = String(orderId);
    const nowIso = new Date(nowMs).toISOString();
    const resolvedOrder = order || (getOrder ? getOrder(id) : null);
    ensureLifecycleRowInTx(id, resolvedOrder, nowIso);

    const claim = db
      .prepare('UPDATE order_lifecycle SET restocked_at = ?, updated_at = ? WHERE id = ? AND restocked_at IS NULL')
      .run(nowIso, nowIso, id);
    if (Number(claim.changes) !== 1) {
      const existing = db.prepare('SELECT restocked_at FROM order_lifecycle WHERE id = ?').get(id);
      return {
        ok: true,
        restocked: false,
        restockedAt: existing?.restocked_at ? String(existing.restocked_at) : null,
        restoredQuotaUnits: 0,
        restoredStockUnits: 0,
      };
    }

    const quotaRes = restoreOrderQuotaInTx(id, nowMs);
    const lifecycleRow = db.prepare('SELECT * FROM order_lifecycle WHERE id = ?').get(id);
    const snapshot =
      Array.isArray(itemsSnapshot) && itemsSnapshot.length > 0
        ? itemsSnapshot
        : extractOrderItemsSnapshot(resolvedOrder, lifecycleRow);
    let restoredStockUnits = 0;
    for (const item of snapshot) {
      const qty = Math.max(0, Math.floor(Number(item?.quantity || 0)));
      if (qty <= 0 || !item?.productId) continue;
      const prod = getProduct(String(item.productId));
      if (!prod) continue;
      const sf = item.stockField === 'quantity' ? 'quantity' : ('stock' in prod ? 'stock' : 'quantity');
      const currentStock = Math.max(0, Math.floor(Number(prod[sf] ?? 0)));
      if (upsertProduct) {
        upsertProduct(String(prod.id), { ...prod, [sf]: currentStock + qty });
      }
      restoredStockUnits += qty;
    }

    return {
      ok: true,
      restocked: true,
      restockedAt: nowIso,
      restoredQuotaUnits: quotaRes.restoredUnits,
      restoredStockUnits,
    };
  }

  function transitionOrderInTx({
    orderId,
    toStatus,
    actor = 'system',
    auditAction = null,
    orderPatch = null,
    syncPayment = true,
    nowMs = getNowMs(),
  }) {
    const id = String(orderId);
    const nowIso = new Date(nowMs).toISOString();
    const order = getOrder ? getOrder(id) : null;
    const lifecycleRow = ensureLifecycleRowInTx(id, order, nowIso);
    if (!order && !lifecycleRow) {
      return { ok: false, status: 404, error: 'Order not found.' };
    }

    const currentStatus = lifecycleRow ? lifecycleRow.status : order.status;
    const check = validateOrderTransition(currentStatus, toStatus);
    if (!check.ok) {
      return check;
    }

    if (lifecycleRow) {
      const upd = db
        .prepare('UPDATE order_lifecycle SET status = ?, updated_at = ? WHERE id = ? AND status = ?')
        .run(check.to, nowIso, id, check.from);
      if (Number(upd.changes) !== 1) {
        return {
          ok: false,
          status: 409,
          code: INVALID_ORDER_TRANSITION_CODE,
          error: 'Concurrent order status conflict.',
          from: check.from,
          to: check.to,
          allowed: [...ALLOWED_ORDER_TRANSITIONS[check.from]],
        };
      }
    }

    if (check.to === 'paid' || check.to === 'processing') {
      commitOrderQuotaInTx(id);
    }

    let restockRes = null;
    if (check.shouldRestock) {
      restockRes = restockOrderInTx(id, { order, nowMs });
    }

    let paymentSyncedStatus = null;
    if (syncPayment && hasPaymentsTable()) {
      if (check.to === 'cancelled' || check.to === 'expired') {
        const pRes = db
          .prepare(
            "UPDATE payments SET status = 'Cancelled', reconciliation_state = 'Reconciled', stock_restored = 1, updated_at = ? WHERE order_id = ? AND status = 'Pending'",
          )
          .run(nowIso, id);
        if (Number(pRes.changes) > 0) paymentSyncedStatus = 'Cancelled';
      } else if (check.to === 'paid') {
        const pRes = db
          .prepare(
            "UPDATE payments SET status = 'Paid', reconciliation_state = 'Reconciled', paid_at = COALESCE(paid_at, ?), updated_at = ? WHERE order_id = ? AND status = 'Pending'",
          )
          .run(nowIso, nowIso, id);
        if (Number(pRes.changes) > 0) paymentSyncedStatus = 'Paid';
      } else if (check.to === 'refunded') {
        db.prepare('UPDATE payments SET stock_restored = 1, updated_at = ? WHERE order_id = ?').run(nowIso, id);
      }
    }

    const effectiveRestockedAt =
      restockRes?.restockedAt || (lifecycleRow?.restocked_at ? String(lifecycleRow.restocked_at) : null);
    let updatedOrder = null;
    if (order && upsertOrder) {
      updatedOrder = {
        ...order,
        ...(orderPatch && typeof orderPatch === 'object' ? orderPatch : {}),
        status: check.canonicalStatus,
        updatedAt: nowIso,
        ...(effectiveRestockedAt ? { restockedAt: effectiveRestockedAt } : {}),
      };
      if (syncPayment && paymentSyncedStatus) {
        updatedOrder.paymentStatus = paymentSyncedStatus;
        updatedOrder.paymentUpdatedAt = nowIso;
      }
      upsertOrder(id, updatedOrder);
    }

    if (auditAction !== false) {
      logAudit(actor, auditAction || 'UPDATE_ORDER_STATUS:' + check.canonicalStatus, id);
    }

    return {
      ok: true,
      status: 200,
      from: check.from,
      to: check.to,
      canonicalStatus: check.canonicalStatus,
      order: updatedOrder,
      restocked: Boolean(restockRes?.restocked),
      restockedAt: effectiveRestockedAt,
    };
  }

  function transitionOrderStatus(params) {
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;
      const res = transitionOrderInTx(params);
      if (!res.ok) {
        db.exec('ROLLBACK');
        inTx = false;
        return res;
      }
      db.exec('COMMIT');
      inTx = false;
      return res;
    } catch (err) {
      if (inTx) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
      }
      throw err;
    }
  }

  function sweepExpiredOrders({ nowMs = getNowMs(), actor = 'system:expiry-sweep', orderIds = null } = {}) {
    const nowIso = new Date(nowMs).toISOString();
    const targets = Array.isArray(orderIds)
      ? orderIds.map((x) => String(x))
      : db
          .prepare(
            "SELECT id FROM order_lifecycle WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at ASC",
          )
          .all(nowIso)
          .map((r) => String(r.id));

    const expiredIds = [];
    const restockedIds = [];
    const conflicts = [];
    for (const orderId of targets) {
      const res = transitionOrderStatus({
        orderId,
        toStatus: 'expired',
        actor,
        auditAction: 'EXPIRE_ORDER',
        nowMs,
      });
      if (res.ok) {
        expiredIds.push(orderId);
        if (res.restocked) restockedIds.push(orderId);
      } else {
        conflicts.push({
          orderId,
          status: res.status || 409,
          code: res.code || INVALID_ORDER_TRANSITION_CODE,
          error: res.error,
        });
      }
    }

    return {
      ok: true,
      sweptAt: nowIso,
      expiredCount: expiredIds.length,
      expiredIds,
      restockedIds,
      conflicts,
    };
  }

  return {
    now: getNowMs,
    ALLOWED_ORDER_TRANSITIONS,
    normalizeOrderStatus,
    formatOrderStatus,
    canTransitionOrderStatus,
    validateOrderTransition,
    registerOrderLifecycleInTx,
    getOrderLifecycle,
    restockOrderInTx,
    transitionOrderInTx,
    transitionOrderStatus,
    sweepExpiredOrders,
    commitOrderQuotaInTx,
    getServerTime,
    listAdminSales,
    getSaleById,
    createSale,
    updateSale,
    deleteSale,
    getPublicOffers,
    previewItemPrice,
    resolveOfferForCheckout,
    consumeQuotaInTx,
    restoreOrderQuotaInTx,
  };
}

export function registerSalesRoutes(app, { salesService, requireAdmin }) {
  app.get('/api/server-time', async () => ({
    ok: true,
    serverTime: salesService.getServerTime(),
  }));

  app.get('/api/flash-sales', async () => salesService.getPublicOffers());

  app.get('/api/admin/flash-sales', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return {
      ok: true,
      serverTime: salesService.getServerTime(),
      sales: salesService.listAdminSales(),
    };
  });

  app.get('/api/admin/flash-sales/:id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const sale = salesService.getSaleById(req.params.id);
    if (!sale) return reply.status(404).send({ ok: false, error: 'Flash sale not found.' });
    return { ok: true, sale };
  });

  app.post('/api/admin/flash-sales', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;
    const res = salesService.createSale(req.body || {}, admin.email);
    if (!res.ok) return reply.status(res.status || 400).send({ ok: false, error: res.error });
    return reply.status(201).send({ ok: true, sale: res.sale });
  });

  app.patch('/api/admin/flash-sales/:id', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;
    const res = salesService.updateSale(req.params.id, req.body || {}, admin.email);
    if (!res.ok) return reply.status(res.status || 400).send({ ok: false, error: res.error });
    return { ok: true, sale: res.sale };
  });

  app.delete('/api/admin/flash-sales/:id', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;
    const res = salesService.deleteSale(req.params.id, admin.email);
    if (!res.ok) return reply.status(res.status || 404).send({ ok: false, error: res.error });
    return { ok: true };
  });
}
`;
