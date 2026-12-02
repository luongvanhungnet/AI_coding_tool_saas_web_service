export interface PaymentMethodCapability {
  id: 'cash_on_delivery' | 'bank_transfer' | 'credit_card' | 'vnpay';
  label: string;
  enabled: boolean;
}

export interface PaymentConfig {
  currency: string;
  vnpayEnabled: boolean;
  methods: PaymentMethodCapability[];
}

export interface VnpayPaymentSummary {
  id: string;
  orderId: string;
  orderNumber: string;
  txnRef: string;
  provider: 'vnpay';
  currency: 'VND';
  amountVnd: number;
  amountVnp: number;
  status: 'Pending' | 'Paid' | 'Failed' | 'Cancelled';
  reconciliationState: 'None' | 'NeedsReconciliation' | 'Reconciled';
  providerTxnNo: string | null;
  responseCode: string | null;
  transactionStatus: string | null;
  updatedAt: string;
  paidAt: string | null;
}

export interface VnpayIpnResponse {
  RspCode: '00' | '01' | '02' | '04' | '97' | '99';
  Message: string;
}

export interface VnpayReturnPayload {
  ok: boolean;
  verified: boolean;
  mutated: false;
  status: string;
  txnRef: string;
  orderNumber: string | null;
  amountVnd: number | null;
  transactionNo: string | null;
  responseCode: string | null;
  message: string;
}

/**
 * Generates the standalone ES module (`server/vnpay.mjs`) for VNPay 2.1.0 sandbox checkout,
 * HMAC-SHA512 signing/verification, monotonic IPN state transitions, and read-only return handling.
 */
export function generateVnpayPaymentModule(): string {
  return String.raw`import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { INVALID_ORDER_TRANSITION_CODE, validateOrderTransition } from './sales.mjs';

const VNPAY_VERSION = '2.1.0';
const VNPAY_COMMAND = 'pay';
const VNPAY_CURRENCY = 'VND';
export const VNPAY_EXPIRY_MS = 15 * 60 * 1000;
const TMN_CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HEX_SHA512_RE = /^[0-9a-f]{128}$/i;
const POSITIVE_INTEGER_RE = /^[1-9]\d*$/;
const ALLOWED_SECURE_HASH_TYPES = new Set(['sha512', 'hmacsha512']);

const AMBIGUOUS_RESPONSE_CODES = new Set(['07']);
const AMBIGUOUS_TXN_STATUSES = new Set(['01', '04', '05', '06', '07']);
const TERMINAL_FAILURE_RESPONSE_CODES = new Set([
  '09', '10', '11', '12', '13', '24', '51', '65', '75', '79', '99',
]);
const TERMINAL_FAILURE_TXN_STATUSES = new Set(['02', '09']);

/**
 * Loads optional local .env from the generated app root without overwriting existing env vars.
 */
function isValidHttpUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password;
  } catch {
    return false;
  }
}

/**
 * Strictly enables VNPay only for VND stores with complete, valid server-side configuration.
 */
export function readVnpayConfig(env = process.env, project = null) {
  const currency = String(project?.theme?.currency || 'USD').trim().toUpperCase();
  const localeRaw = String(project?.theme?.locale || 'vi-VN').trim().toLowerCase();
  const locale = localeRaw.startsWith('en') ? 'en' : 'vn';

  if (currency !== VNPAY_CURRENCY) {
    return { enabled: false, currency, locale, reason: 'Store currency is not VND.' };
  }

  const tmnCode = String(env?.VNPAY_TMN_CODE || '').trim();
  const hashSecret = String(env?.VNPAY_HASH_SECRET || env?.VNP_HASH_SECRET || '').trim();
  const paymentUrl = String(env?.VNPAY_PAYMENT_URL || '').trim();
  const returnUrl = String(env?.VNPAY_RETURN_URL || '').trim();

  if (!TMN_CODE_RE.test(tmnCode)) {
    return { enabled: false, currency, locale, reason: 'Missing or invalid VNPAY_TMN_CODE.' };
  }
  if (hashSecret.length < 8 || /[\u0000-\u001F\u007F]/.test(hashSecret)) {
    return { enabled: false, currency, locale, reason: 'Missing or invalid VNPAY_HASH_SECRET.' };
  }
  if (!isValidHttpUrl(paymentUrl) || !['https://sandbox.vnpayment.vn', 'https://pay.vnpay.vn'].includes(new URL(paymentUrl).origin)) {
    return { enabled: false, currency, locale, reason: 'Missing or invalid VNPAY_PAYMENT_URL.' };
  }
  if (!isValidHttpUrl(returnUrl)) {
    return { enabled: false, currency, locale, reason: 'Missing or invalid VNPAY_RETURN_URL.' };
  }

  return {
    enabled: true,
    currency: VNPAY_CURRENCY,
    locale,
    tmnCode,
    hashSecret,
    paymentUrl,
    returnUrl,
  };
}

/**
 * Returns non-secret payment capabilities safe to expose to the storefront UI.
 */
export function getPublicPaymentConfig(vnpayConfig) {
  const enabled = Boolean(vnpayConfig?.enabled);
  const methods = [
    { id: 'cash_on_delivery', label: 'Cash on Delivery', enabled: true },
    { id: 'bank_transfer', label: 'Bank Transfer', enabled: true },
  ];
  if (enabled) {
    methods.push({ id: 'vnpay', label: 'VNPay', enabled: true });
  }
  return {
    currency: String(vnpayConfig?.currency || 'USD'),
    vnpayEnabled: enabled,
    methods,
  };
}

export function ensurePaymentsSchema(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS payments (' +
      'id TEXT PRIMARY KEY,' +
      'order_id TEXT NOT NULL,' +
      'order_number TEXT NOT NULL,' +
      'txn_ref TEXT UNIQUE NOT NULL,' +
      'provider TEXT NOT NULL,' +
      'currency TEXT NOT NULL,' +
      'amount_vnd INTEGER NOT NULL,' +
      'amount_vnp INTEGER NOT NULL,' +
      'status TEXT NOT NULL,' +
      "reconciliation_state TEXT NOT NULL DEFAULT 'None'," +
      'provider_txn_no TEXT,' +
      'bank_code TEXT,' +
      'bank_tran_no TEXT,' +
      'card_type TEXT,' +
      'pay_date TEXT,' +
      'response_code TEXT,' +
      'transaction_status TEXT,' +
      'stock_restored INTEGER NOT NULL DEFAULT 0,' +
      'items_snapshot_json TEXT NOT NULL,' +
      'created_at TEXT NOT NULL,' +
      'updated_at TEXT NOT NULL,' +
      'paid_at TEXT' +
    ');' +
    'CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);' +
    'CREATE INDEX IF NOT EXISTS idx_payments_txn_ref ON payments(txn_ref);' +
    'CREATE TABLE IF NOT EXISTS vnpay_ipn_events (' +
      'id TEXT PRIMARY KEY,' +
      'txn_ref TEXT NOT NULL,' +
      'ipn_fingerprint TEXT UNIQUE NOT NULL,' +
      'provider_txn_no TEXT,' +
      'response_code TEXT,' +
      'transaction_status TEXT,' +
      'outcome TEXT NOT NULL,' +
      'rsp_code TEXT NOT NULL,' +
      'created_at TEXT NOT NULL' +
    ');' +
    'CREATE INDEX IF NOT EXISTS idx_vnpay_ipn_events_txn_ref ON vnpay_ipn_events(txn_ref);' +
    'CREATE INDEX IF NOT EXISTS idx_vnpay_ipn_events_provider_txn ON vnpay_ipn_events(provider_txn_no);'
  );
}

/**
 * Formats a Date into VNPay's Asia/Ho_Chi_Minh YYYYMMDDHHmmss timestamp.
 */
export function formatVnpayDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return String(map.year) + String(map.month) + String(map.day) + String(hour) + String(map.minute) + String(map.second);
}

export function encodeVnpayParam(value) {
  return encodeURIComponent(String(value)).replace(/%20/g, '+');
}

export function buildVnpaySignData(params) {
  if (!params || typeof params !== 'object') {
    throw new Error('VNPay parameters must be an object.');
  }
  const keys = Object.keys(params)
    .filter((k) => {
      if (!k.startsWith('vnp_') || k === 'vnp_SecureHash' || k === 'vnp_SecureHashType') {
        return false;
      }
      const val = params[k];
      if (Array.isArray(val)) {
        throw new Error('Duplicate VNPay parameter: ' + k);
      }
      return val !== undefined && val !== null && String(val) !== '';
    })
    .sort();

  return keys
    .map((k) => encodeURIComponent(k) + '=' + encodeVnpayParam(params[k]))
    .join('&');
}

export function signVnpayParams(params, hashSecret) {
  const signData = buildVnpaySignData(params);
  const secureHash = crypto
    .createHmac('sha512', String(hashSecret))
    .update(Buffer.from(signData, 'utf8'))
    .digest('hex');
  return { signData, secureHash };
}

function timingSafeTextEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  return bufA.length > 0 && bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function verifyVnpaySignature(query, hashSecret) {
  if (typeof hashSecret !== 'string' || !hashSecret.trim() || !query || typeof query !== 'object') {
    return false;
  }
  const rawHashType = query.vnp_SecureHashType;
  if (rawHashType !== undefined && rawHashType !== null && rawHashType !== '') {
    if (typeof rawHashType !== 'string' || !ALLOWED_SECURE_HASH_TYPES.has(rawHashType.trim().toLowerCase())) {
      return false;
    }
  }
  const rawHash = query.vnp_SecureHash;
  if (typeof rawHash !== 'string' || !HEX_SHA512_RE.test(rawHash)) return false;
  try {
    const { signData, secureHash: expected } = signVnpayParams(query, hashSecret);
    if (!signData) return false;
    const providedBuf = Buffer.from(rawHash.toLowerCase(), 'hex');
    const expectedBuf = Buffer.from(expected.toLowerCase(), 'hex');
    return (
      providedBuf.length === 64 &&
      expectedBuf.length === 64 &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    );
  } catch {
    return false;
  }
}

export function validateVnpayAmount(rawAmount, expectedAmountVnp) {
  if (typeof rawAmount !== 'string' || !POSITIVE_INTEGER_RE.test(rawAmount)) {
    return false;
  }
  const numericAmount = Number(rawAmount);
  const expected = Number(expectedAmountVnp);
  if (!Number.isSafeInteger(numericAmount) || numericAmount <= 0) return false;
  if (!Number.isSafeInteger(expected) || expected <= 0) return false;
  return numericAmount === expected && rawAmount === String(expected);
}

export function resolveExpectedVnpayAmount(payment, order = null) {
  const paymentExpected = Number(payment?.amount_vnp);
  if (!Number.isSafeInteger(paymentExpected) || paymentExpected <= 0) {
    return null;
  }
  if (order && typeof order === 'object') {
    let orderExpected = null;
    if (order.totalMinor !== undefined && order.totalMinor !== null) {
      const minor = Number(order.totalMinor);
      if (!Number.isSafeInteger(minor) || minor <= 0) return null;
      orderExpected = minor * 100;
    } else if (order.total !== undefined && order.total !== null) {
      try {
        orderExpected = toVnpayAmount(order.total).amountVnp;
      } catch {
        return null;
      }
    }
    if (orderExpected !== null) {
      if (!Number.isSafeInteger(orderExpected) || orderExpected <= 0 || orderExpected !== paymentExpected) {
        return null;
      }
    }
  }
  return paymentExpected;
}

export function buildVnpayIpnFingerprint(query) {
  const signData = buildVnpaySignData(query);
  return crypto.createHash('sha256').update(Buffer.from(signData, 'utf8')).digest('hex');
}

/**
 * Converts authoritative VND order total to whole VND and VNPay x100 units.
 */
export function toVnpayAmount(orderTotal) {
  const wholeVnd = Math.round(Number(orderTotal));
  if (!Number.isSafeInteger(wholeVnd) || wholeVnd <= 0) {
    throw new Error('Order total must be a positive whole VND amount for VNPay.');
  }
  const amountVnp = wholeVnd * 100;
  if (!Number.isSafeInteger(amountVnp) || amountVnp <= 0) {
    throw new Error('VNPay amount exceeds safe integer bounds.');
  }
  return { amountVnd: wholeVnd, amountVnp };
}

/**
 * Resolves and validates checkout payment method; rejects unsupported methods and unconfigured VNPay.
 */
export function resolveCheckoutPaymentMethod(rawMethod, vnpayConfig) {
  const trimmed = String(rawMethod || '').trim();
  const normalized = (trimmed || 'Cash on Delivery').toLowerCase();

  if (normalized === 'cash on delivery' || normalized === 'cod') {
    return { ok: true, paymentMethod: 'Cash on Delivery', initialStatus: 'Pending', isVnpay: false };
  }
  if (normalized === 'bank transfer') {
    return { ok: true, paymentMethod: 'Bank Transfer', initialStatus: 'Pending', isVnpay: false };
  }
  if (normalized === 'credit card' || normalized === 'card') {
    return { ok: true, paymentMethod: 'Credit Card', initialStatus: 'Pending', isVnpay: false };
  }
  if (normalized === 'vnpay') {
    if (!vnpayConfig?.enabled) {
      return { ok: false, statusCode: 400, error: 'VNPay is not enabled for this store.' };
    }
    return { ok: true, paymentMethod: 'VNPay', initialStatus: 'Pending', isVnpay: true };
  }
  return { ok: false, statusCode: 400, error: 'Unsupported payment method.' };
}

export function normalizeClientIp(rawIp) {
  let ip = String(rawIp || '').split(',')[0].trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  if (!ip || ip.length > 45 || !/^[0-9a-fA-F:.]+$/.test(ip)) return '127.0.0.1';
  return ip;
}

export function sanitizeOrderInfo(orderNumber) {
  const clean = String(orderNumber || '').replace(/[^A-Za-z0-9_-]/g, '');
  return ('Payment for order ' + (clean || 'ORDER')).slice(0, 255);
}

export function createVnpayPaymentUrl({ vnpayConfig, orderNumber, txnRef, amountVnp, clientIp, now = new Date() }) {
  const createDate = formatVnpayDate(now);
  const expireDate = formatVnpayDate(new Date(now.getTime() + VNPAY_EXPIRY_MS));
  const params = {
    vnp_Version: VNPAY_VERSION,
    vnp_Command: VNPAY_COMMAND,
    vnp_TmnCode: vnpayConfig.tmnCode,
    vnp_Amount: String(amountVnp),
    vnp_CreateDate: createDate,
    vnp_ExpireDate: expireDate,
    vnp_CurrCode: VNPAY_CURRENCY,
    vnp_IpAddr: normalizeClientIp(clientIp),
    vnp_Locale: vnpayConfig.locale || 'vn',
    vnp_OrderInfo: sanitizeOrderInfo(orderNumber),
    vnp_OrderType: 'other',
    vnp_ReturnUrl: vnpayConfig.returnUrl,
    vnp_TxnRef: String(txnRef),
  };
  const { signData, secureHash } = signVnpayParams(params, vnpayConfig.hashSecret);
  const sep = vnpayConfig.paymentUrl.includes('?') ? '&' : '?';
  return vnpayConfig.paymentUrl + sep + signData + '&vnp_SecureHash=' + secureHash;
}

function toPublicPayment(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderId: row.order_id,
    orderNumber: row.order_number,
    txnRef: row.txn_ref,
    provider: row.provider,
    currency: row.currency,
    amountVnd: Number(row.amount_vnd),
    amountVnp: Number(row.amount_vnp),
    status: row.status,
    reconciliationState: row.reconciliation_state,
    providerTxnNo: row.provider_txn_no || null,
    responseCode: row.response_code || null,
    transactionStatus: row.transaction_status || null,
    updatedAt: row.updated_at,
    paidAt: row.paid_at || null,
  };
}

/**
 * Inserts a Pending payment record inside the active checkout SQLite transaction and returns paymentUrl.
 */
export function createPendingVnpayPayment({ db, vnpayConfig, order, verifiedItems, clientIp }) {
  const { amountVnd, amountVnp } = toVnpayAmount(order.total);
  const now = new Date();
  const nowIso = now.toISOString();
  const txnRef = String(order.orderNumber).replace(/[^A-Za-z0-9_-]/g, '');
  const paymentId = 'pay_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
  const snapshot = verifiedItems.map((v) => ({
    productId: String(v.prod.id),
    quantity: Number(v.qty),
    stockField: v.stockField === 'quantity' ? 'quantity' : 'stock',
  }));

  db.prepare(
    'INSERT INTO payments (' +
      'id, order_id, order_number, txn_ref, provider, currency, amount_vnd, amount_vnp, ' +
      'status, reconciliation_state, stock_restored, items_snapshot_json, created_at, updated_at' +
    ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)'
  ).run(
    paymentId,
    String(order.id),
    String(order.orderNumber),
    txnRef,
    'vnpay',
    VNPAY_CURRENCY,
    amountVnd,
    amountVnp,
    'Pending',
    'None',
    JSON.stringify(snapshot),
    nowIso,
    nowIso,
  );

  const row = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  const paymentUrl = createVnpayPaymentUrl({
    vnpayConfig,
    orderNumber: order.orderNumber,
    txnRef,
    amountVnp,
    clientIp,
    now,
  });

  return { payment: toPublicPayment(row), paymentUrl };
}

export function getPendingVnpayCheckoutPayload({ db, vnpayConfig, orderId, clientIp }) {
  const row = db.prepare("SELECT * FROM payments WHERE order_id = ? AND provider = 'vnpay'").get(String(orderId));
  if (!row) return null;
  const payment = toPublicPayment(row);
  const paymentUrl =
    row.status === 'Pending' && vnpayConfig?.enabled
      ? createVnpayPaymentUrl({
          vnpayConfig,
          orderNumber: row.order_number,
          txnRef: row.txn_ref,
          amountVnp: Number(row.amount_vnp),
          clientIp,
        })
      : undefined;
  return paymentUrl ? { payment, paymentUrl } : { payment };
}

export function classifyVnpayOutcome(responseCode, transactionStatus) {
  const rc = String(responseCode || '').trim();
  const ts = String(transactionStatus || '').trim();
  if (rc === '00' && ts === '00') {
    return { outcome: 'paid', paymentStatus: 'Paid', orderStatus: 'Paid' };
  }
  if (AMBIGUOUS_RESPONSE_CODES.has(rc) || AMBIGUOUS_TXN_STATUSES.has(ts)) {
    return { outcome: 'ambiguous', paymentStatus: 'Pending', orderStatus: 'Pending' };
  }
  if (rc === '00' || ts === '00') {
    return { outcome: 'ambiguous', paymentStatus: 'Pending', orderStatus: 'Pending' };
  }
  if (TERMINAL_FAILURE_RESPONSE_CODES.has(rc) || TERMINAL_FAILURE_TXN_STATUSES.has(ts)) {
    return {
      outcome: 'failed',
      paymentStatus: rc === '24' ? 'Cancelled' : 'Failed',
      orderStatus: 'Cancelled',
    };
  }
  return { outcome: 'ambiguous', paymentStatus: 'Pending', orderStatus: 'Pending' };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function singleQueryString(val) {
  return typeof val === 'string' ? val.trim() : '';
}

function safeRollback(db) {
  try {
    db.exec('ROLLBACK');
  } catch {
    // Ignore if transaction was already closed
  }
}

export function registerVnpayRoutes(app, deps) {
  const { db, distDir, getVnpayConfig, getColItem, upsertCol, logAudit, salesService } = deps;

  app.get('/api/payments/config', async () => ({
    ok: true,
    ...getPublicPaymentConfig(getVnpayConfig()),
  }));

  app.get('/api/payments/vnpay/status/:txnRef', async (req, reply) => {
    const txnRef = String(req.params?.txnRef || '').trim();
    if (!txnRef) {
      return reply.status(400).send({ ok: false, error: 'Missing transaction reference.' });
    }
    const row = db
      .prepare("SELECT * FROM payments WHERE txn_ref = ? AND provider = 'vnpay'")
      .get(txnRef);
    if (!row) {
      return reply.status(404).send({ ok: false, error: 'Payment not found.' });
    }
    return { ok: true, payment: toPublicPayment(row) };
  });

  // Read-only browser return handler: verifies signature/amount and renders/redirects without mutating DB
  app.get('/api/payments/vnpay/return', async (req, reply) => {
    const query = req.query && typeof req.query === 'object' ? req.query : {};
    const vnpayConfig = getVnpayConfig();
    const txnRef = singleQueryString(query.vnp_TxnRef);
    const responseCode = singleQueryString(query.vnp_ResponseCode) || null;
    const transactionStatus = singleQueryString(query.vnp_TransactionStatus) || null;
    const transactionNo = singleQueryString(query.vnp_TransactionNo) || null;
    const rawAmount = singleQueryString(query.vnp_Amount);
    const currCode = singleQueryString(query.vnp_CurrCode);
    const tmnCode = singleQueryString(query.vnp_TmnCode);

    const payment = txnRef
      ? db.prepare("SELECT * FROM payments WHERE txn_ref = ? AND provider = 'vnpay'").get(txnRef)
      : null;
    const order = payment ? getColItem('orders', payment.order_id) : null;
    const expectedAmountVnp = payment ? resolveExpectedVnpayAmount(payment, order) : null;

    const sigOk = vnpayConfig.enabled && verifyVnpaySignature(query, vnpayConfig.hashSecret);
    const tmnOk = vnpayConfig.enabled && timingSafeTextEqual(tmnCode, vnpayConfig.tmnCode);
    const currOk = !currCode || currCode === VNPAY_CURRENCY;
    const amountOk = Boolean(
      payment &&
      currOk &&
      expectedAmountVnp !== null &&
      validateVnpayAmount(rawAmount, expectedAmountVnp),
    );
    const verified = Boolean(sigOk && tmnOk && payment && amountOk);

    const lifecycle = payment && salesService?.getOrderLifecycle ? salesService.getOrderLifecycle(payment.order_id) : null;
    let transitionConflict = null;
    if (verified && payment && (responseCode || transactionStatus)) {
      const effectiveTxnStatus = transactionStatus || (responseCode === '00' ? '00' : '02');
      const claimed = classifyVnpayOutcome(responseCode, effectiveTxnStatus);
      const currentOrderStatus = String(lifecycle?.status || order?.status || payment.status || 'pending')
        .trim()
        .toLowerCase();
      const claimedOrderStatus = String(claimed.orderStatus || '').trim().toLowerCase();
      if (
        claimed.outcome !== 'ambiguous' &&
        claimedOrderStatus &&
        claimedOrderStatus !== currentOrderStatus
      ) {
        const validator = salesService?.validateOrderTransition || validateOrderTransition;
        const check = validator(currentOrderStatus, claimedOrderStatus);
        if (!check.ok) {
          transitionConflict = check;
        }
      }
    }

    const status = payment ? String(payment.status) : 'Unknown';
    const message = transitionConflict
      ? transitionConflict.error
      : !vnpayConfig.enabled
        ? 'VNPay is not enabled.'
        : !sigOk || !tmnOk
          ? 'Invalid VNPay return signature.'
          : !payment
            ? 'Payment reference not found.'
            : !amountOk
              ? 'Payment amount mismatch.'
              : status === 'Paid'
                ? 'Payment confirmed.'
                : status === 'Pending'
                  ? 'Payment is awaiting IPN confirmation.'
                  : 'Payment was not completed (' + status + ').';

    const payload = {
      ok: Boolean(verified && !transitionConflict),
      verified,
      mutated: false,
      ...(transitionConflict
        ? {
            code: transitionConflict.code || INVALID_ORDER_TRANSITION_CODE,
            error: transitionConflict.error,
          }
        : {}),
      status,
      txnRef,
      orderNumber: payment ? String(payment.order_number) : null,
      amountVnd: payment ? Number(payment.amount_vnd) : null,
      transactionNo: verified ? transactionNo : null,
      responseCode: verified ? responseCode : null,
      message,
    };

    const httpStatus = transitionConflict ? 409 : 200;
    const accept = String(req.headers.accept || '').toLowerCase();
    const wantsJson =
      singleQueryString(query.format) === 'json' ||
      (accept.includes('application/json') && !accept.includes('text/html'));
    if (wantsJson) {
      return reply.status(httpStatus).send(payload);
    }

    const indexPath = distDir ? path.join(distDir, 'index.html') : '';
    if (indexPath && fs.existsSync(indexPath) && !transitionConflict) {
      const target =
        '/?vnpayReturn=1&txnRef=' + encodeURIComponent(txnRef) +
        '&verified=' + (verified ? '1' : '0') +
        '&status=' + encodeURIComponent(status);
      return reply.redirect(target, 302);
    }

    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8" />' +
      '<title>VNPay Return Status</title></head><body>' +
      '<h1>VNPay Payment Status</h1>' +
      '<p>Reference: ' + escapeHtml(txnRef || 'N/A') + '</p>' +
      '<p>Verified: ' + (verified ? 'Yes' : 'No') + '</p>' +
      '<p>Status: ' + escapeHtml(status) + '</p>' +
      '<p>' + escapeHtml(message) + '</p>' +
      '</body></html>';
    return reply.status(httpStatus).type('text/html; charset=utf-8').send(html);
  });

  // Authoritative server-to-server VNPay IPN callback
  app.get('/api/payments/vnpay/ipn', async (req, reply) => {
    const query = req.query && typeof req.query === 'object' ? req.query : {};
    const vnpayConfig = getVnpayConfig();
    if (!vnpayConfig.enabled) {
      return reply.status(503).send({ RspCode: '99', Message: 'VNPay is not enabled' });
    }

    if (!verifyVnpaySignature(query, vnpayConfig.hashSecret)) {
      return reply.status(200).send({ RspCode: '97', Message: 'Invalid Checksum' });
    }

    const tmnCode = singleQueryString(query.vnp_TmnCode);
    if (!timingSafeTextEqual(tmnCode, vnpayConfig.tmnCode)) {
      return reply.status(200).send({ RspCode: '99', Message: 'Invalid merchant' });
    }

    const txnRef = singleQueryString(query.vnp_TxnRef);
    if (!txnRef) {
      return reply.status(200).send({ RspCode: '01', Message: 'Order not found' });
    }

    const rawAmount = singleQueryString(query.vnp_Amount);
    const currCode = singleQueryString(query.vnp_CurrCode);
    const responseCode = singleQueryString(query.vnp_ResponseCode);
    const transactionStatus = singleQueryString(query.vnp_TransactionStatus);
    const providerTxnNo = singleQueryString(query.vnp_TransactionNo) || null;
    const bankCode = singleQueryString(query.vnp_BankCode) || null;
    const bankTranNo = singleQueryString(query.vnp_BankTranNo) || null;
    const cardType = singleQueryString(query.vnp_CardType) || null;
    const payDate = singleQueryString(query.vnp_PayDate) || null;
    const ipnFingerprint = buildVnpayIpnFingerprint(query);

    const recordIpnEvent = (outcome, rspCode, nowIso) => {
      db.prepare(
        'INSERT INTO vnpay_ipn_events (' +
          'id, txn_ref, ipn_fingerprint, provider_txn_no, response_code, transaction_status, outcome, rsp_code, created_at' +
        ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        'ipn_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex'),
        txnRef,
        ipnFingerprint,
        providerTxnNo,
        responseCode || null,
        transactionStatus || null,
        outcome,
        rspCode,
        nowIso,
      );
    };

    db.exec('BEGIN IMMEDIATE');
    try {
      const payment = db
        .prepare("SELECT * FROM payments WHERE txn_ref = ? AND provider = 'vnpay'")
        .get(txnRef);
      if (!payment) {
        safeRollback(db);
        return reply.status(200).send({ RspCode: '01', Message: 'Order not found' });
      }

      const order = getColItem('orders', payment.order_id);
      if (!order) {
        safeRollback(db);
        return reply.status(200).send({ RspCode: '01', Message: 'Order not found' });
      }

      if (currCode && currCode !== VNPAY_CURRENCY) {
        safeRollback(db);
        return reply.status(200).send({ RspCode: '04', Message: 'Invalid currency' });
      }

      const expectedAmountVnp = resolveExpectedVnpayAmount(payment, order);
      if (expectedAmountVnp === null || !validateVnpayAmount(rawAmount, expectedAmountVnp)) {
        safeRollback(db);
        return reply.status(200).send({ RspCode: '04', Message: 'Invalid amount' });
      }

      if (payment.status !== 'Pending') {
        safeRollback(db);
        return reply.status(200).send({ RspCode: '02', Message: 'Order already confirmed' });
      }

      const lifecycle = salesService?.getOrderLifecycle ? salesService.getOrderLifecycle(payment.order_id) : null;
      const currentOrderStatus = String(lifecycle?.status || order?.status || 'pending').trim().toLowerCase();
      if (currentOrderStatus !== 'pending') {
        safeRollback(db);
        return reply.status(200).send({
          RspCode: '02',
          Message: 'Order already confirmed',
          code: INVALID_ORDER_TRANSITION_CODE,
        });
      }

      const seenEvent = db
        .prepare('SELECT id FROM vnpay_ipn_events WHERE ipn_fingerprint = ? LIMIT 1')
        .get(ipnFingerprint);
      if (seenEvent) {
        safeRollback(db);
        return reply.status(200).send({ RspCode: '02', Message: 'Duplicate IPN callback' });
      }

      if (providerTxnNo && providerTxnNo !== '0') {
        const conflictingPayment = db
          .prepare("SELECT txn_ref FROM payments WHERE provider = 'vnpay' AND provider_txn_no = ? AND txn_ref != ? LIMIT 1")
          .get(providerTxnNo, payment.txn_ref);
        const conflictingEvent = conflictingPayment
          ? conflictingPayment
          : db
              .prepare('SELECT txn_ref FROM vnpay_ipn_events WHERE provider_txn_no = ? AND txn_ref != ? LIMIT 1')
              .get(providerTxnNo, payment.txn_ref);
        if (conflictingEvent) {
          safeRollback(db);
          return reply.status(200).send({ RspCode: '02', Message: 'Transaction already processed' });
        }
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const decision = classifyVnpayOutcome(responseCode, transactionStatus);

      if (decision.outcome === 'paid') {
        const txRes = salesService.transitionOrderInTx({
          orderId: payment.order_id,
          toStatus: 'paid',
          actor: 'vnpay:ipn',
          auditAction: 'VNPAY_IPN_PAID',
          syncPayment: false,
          orderPatch: {
            paymentStatus: 'Paid',
            paymentTxnRef: payment.txn_ref,
            paymentTransactionNo: providerTxnNo,
            paymentResponseCode: responseCode || null,
            paymentUpdatedAt: nowIso,
          },
          nowMs,
        });
        if (!txRes.ok) {
          safeRollback(db);
          if (txRes.status === 404) {
            return reply.status(200).send({ RspCode: '01', Message: 'Order not found' });
          }
          return reply.status(200).send({
            RspCode: '02',
            Message: 'Order already confirmed',
            code: txRes.code || INVALID_ORDER_TRANSITION_CODE,
          });
        }

        db.prepare(
          'UPDATE payments SET status = ?, reconciliation_state = ?, provider_txn_no = ?, ' +
            'bank_code = ?, bank_tran_no = ?, card_type = ?, pay_date = ?, response_code = ?, ' +
            'transaction_status = ?, paid_at = ?, updated_at = ? WHERE id = ?'
        ).run(
          'Paid',
          'Reconciled',
          providerTxnNo,
          bankCode,
          bankTranNo,
          cardType,
          payDate,
          responseCode || null,
          transactionStatus || null,
          nowIso,
          nowIso,
          payment.id,
        );
        recordIpnEvent('paid', '00', nowIso);

        db.exec('COMMIT');
        return reply.status(200).send({ RspCode: '00', Message: 'Confirm Success' });
      }

      if (decision.outcome === 'failed') {
        const txRes = salesService.transitionOrderInTx({
          orderId: payment.order_id,
          toStatus: 'cancelled',
          actor: 'vnpay:ipn',
          auditAction: 'VNPAY_IPN_' + decision.paymentStatus.toUpperCase(),
          syncPayment: false,
          orderPatch: {
            paymentStatus: decision.paymentStatus,
            paymentTxnRef: payment.txn_ref,
            paymentTransactionNo: providerTxnNo,
            paymentResponseCode: responseCode || null,
            paymentUpdatedAt: nowIso,
          },
          nowMs,
        });
        if (!txRes.ok) {
          safeRollback(db);
          if (txRes.status === 404) {
            return reply.status(200).send({ RspCode: '01', Message: 'Order not found' });
          }
          return reply.status(200).send({
            RspCode: '02',
            Message: 'Order already confirmed',
            code: txRes.code || INVALID_ORDER_TRANSITION_CODE,
          });
        }

        db.prepare(
          'UPDATE payments SET status = ?, reconciliation_state = ?, provider_txn_no = ?, ' +
            'bank_code = ?, bank_tran_no = ?, card_type = ?, pay_date = ?, response_code = ?, ' +
            'transaction_status = ?, stock_restored = 1, updated_at = ? WHERE id = ?'
        ).run(
          decision.paymentStatus,
          'Reconciled',
          providerTxnNo,
          bankCode,
          bankTranNo,
          cardType,
          payDate,
          responseCode || null,
          transactionStatus || null,
          nowIso,
          payment.id,
        );
        recordIpnEvent('failed', '00', nowIso);

        db.exec('COMMIT');
        return reply.status(200).send({ RspCode: '00', Message: 'Confirm Success' });
      }

      // Ambiguous or intermediate status: record NeedsReconciliation while order remains Pending
      db.prepare(
        'UPDATE payments SET reconciliation_state = ?, provider_txn_no = ?, ' +
          'bank_code = ?, bank_tran_no = ?, card_type = ?, pay_date = ?, response_code = ?, ' +
          'transaction_status = ?, updated_at = ? WHERE id = ?'
      ).run(
        'NeedsReconciliation',
        providerTxnNo,
        bankCode,
        bankTranNo,
        cardType,
        payDate,
        responseCode || null,
        transactionStatus || null,
        nowIso,
        payment.id,
      );

      upsertCol('orders', payment.order_id, {
        ...order,
        status: 'Pending',
        paymentStatus: 'Pending',
        reconciliationState: 'NeedsReconciliation',
        paymentTxnRef: payment.txn_ref,
        paymentTransactionNo: providerTxnNo,
        paymentResponseCode: responseCode || null,
        paymentUpdatedAt: nowIso,
      });
      logAudit('vnpay:ipn', 'VNPAY_IPN_PENDING_RECONCILIATION', payment.order_id);
      recordIpnEvent('ambiguous', '00', nowIso);
      db.exec('COMMIT');
      return reply.status(200).send({ RspCode: '00', Message: 'Pending reconciliation' });
    } catch {
      safeRollback(db);
      return reply.status(200).send({ RspCode: '99', Message: 'System error' });
    }
  });
}
`;
}
