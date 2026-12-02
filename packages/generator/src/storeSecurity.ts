export interface RateLimitRule {
  max: number;
  windowMs: number;
}

export interface StoreSecurityLimits {
  bodyLimitBytes: number;
  rateLimiterMaxEntries: number;
  sessionTtlMs: number;
  emailMaxLength: number;
  nameMinLength: number;
  nameMaxLength: number;
  passwordMinLength: number;
  passwordMaxLength: number;
  adminPasswordMinLength: number;
  reviewCommentMinLength: number;
  reviewCommentMaxLength: number;
  productIdMaxLength: number;
  checkoutMaxItems: number;
  checkoutFieldMaxLength: number;
  idempotencyKeyMaxLength: number;
  rateLimits: {
    login: RateLimitRule;
    register: RateLimitRule;
    reviews: RateLimitRule;
    checkout: RateLimitRule;
    cartWrite: RateLimitRule;
    recordsWrite: RateLimitRule;
    defaultWrite: RateLimitRule;
  };
}

export const DEFAULT_STORE_SECURITY_LIMITS: StoreSecurityLimits = {
  bodyLimitBytes: 128 * 1024,
  rateLimiterMaxEntries: 10_000,
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  emailMaxLength: 254,
  nameMinLength: 1,
  nameMaxLength: 100,
  passwordMinLength: 6,
  passwordMaxLength: 128,
  adminPasswordMinLength: 12,
  reviewCommentMinLength: 1,
  reviewCommentMaxLength: 1000,
  productIdMaxLength: 80,
  checkoutMaxItems: 50,
  checkoutFieldMaxLength: 200,
  idempotencyKeyMaxLength: 128,
  rateLimits: {
    login: { max: 10, windowMs: 60_000 },
    register: { max: 5, windowMs: 60_000 },
    reviews: { max: 5, windowMs: 60_000 },
    checkout: { max: 15, windowMs: 60_000 },
    cartWrite: { max: 30, windowMs: 60_000 },
    recordsWrite: { max: 20, windowMs: 60_000 },
    defaultWrite: { max: 60, windowMs: 60_000 },
  },
};

export const PUBLIC_READ_COLLECTIONS = ['products', 'reviews', 'categories'] as const;
export const DEDICATED_STORE_COLLECTIONS = ['products', 'orders', 'coupons', 'reviews'] as const;
export const ALLOWED_ORDER_STATUSES = [
  'Pending',
  'Paid',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
  'Refunded',
] as const;

export const STORE_CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export const STORE_SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': STORE_CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export const REQUEST_ID_HEADER = 'x-request-id';

export const STORE_LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'password',
  '*.password',
  '*.*.password',
  'apiKey',
  '*.apiKey',
  '*.*.apiKey',
  'vnp_SecureHash',
  '*.vnp_SecureHash',
  '*.*.vnp_SecureHash',
  'authorization',
  '*.authorization',
  'cookie',
  '*.cookie',
  'token',
  '*.token',
  'secret',
  '*.secret',
  'hash',
  '*.hash',
  'salt',
  '*.salt',
] as const;

const SECURITY_MODULE_BODY = String.raw`
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PUBLIC_READ_SET = new Set(PUBLIC_READ_COLLECTIONS);
const DEDICATED_SET = new Set(DEDICATED_STORE_COLLECTIONS);
const ORDER_STATUS_SET = new Set(ALLOWED_ORDER_STATUSES);
const WEAK_ADMIN_PASSWORDS = new Set([
  'admin1234!',
  'demo1234!',
  'password1234',
  'changeme1234',
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/;
const SAFE_REQUEST_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const ALLOWED_LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);
const SENSITIVE_QUERY_KEY_RE =
  /(?:password|passwd|pwd|secret|token|apikey|api[_-]?key|authorization|cookie|securehash|signature|email|phone|address|salt|hash)/i;
const SENSITIVE_VALUE_RE = /(?:^bearer\s+|^sk-[a-zA-Z0-9_-]{6,}|[^\s@]+@[^\s@]+\.[^\s@]+)/i;

export function resolveRequestId(headerValue, generate = () => crypto.randomUUID()) {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (SAFE_REQUEST_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return generate();
}

export function resolveLogLevel(env = process.env) {
  const raw = String(env?.LOG_LEVEL || '').trim().toLowerCase();
  if (ALLOWED_LOG_LEVELS.has(raw)) return raw;
  return 'info';
}

export function sanitizeUrlForLog(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return '/';
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return rawUrl;
  const pathname = rawUrl.slice(0, qIndex);
  const queryStr = rawUrl.slice(qIndex + 1);
  if (!queryStr) return pathname;
  const sanitizedParts = [];
  for (const part of queryStr.split('&')) {
    if (!part) continue;
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) {
      sanitizedParts.push(part);
      continue;
    }
    const rawKey = part.slice(0, eqIndex);
    const rawVal = part.slice(eqIndex + 1);
    let decodedKey = rawKey;
    let decodedVal = rawVal;
    try {
      decodedKey = decodeURIComponent(rawKey);
    } catch {
      decodedKey = rawKey;
    }
    try {
      decodedVal = decodeURIComponent(rawVal.replace(/\+/g, ' '));
    } catch {
      decodedVal = rawVal;
    }
    if (SENSITIVE_QUERY_KEY_RE.test(decodedKey) || SENSITIVE_VALUE_RE.test(decodedVal)) {
      sanitizedParts.push(rawKey + '=[REDACTED]');
    } else {
      sanitizedParts.push(part);
    }
  }
  return sanitizedParts.length > 0 ? pathname + '?' + sanitizedParts.join('&') : pathname;
}

function sanitizeErrorMessage(rawMessage) {
  if (typeof rawMessage !== 'string' || !rawMessage) return 'Error';
  return rawMessage
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, '[REDACTED]')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[REDACTED]')
    .replace(/(password|apiKey|vnp_SecureHash|authorization|cookie|secret|token)\s*[:=]\s*[^\s,&;]+/gi, '$1=[REDACTED]')
    .slice(0, 256);
}

export function buildFastifyLoggerOptions({ env = process.env, level, stream } = {}) {
  const resolvedLevel =
    typeof level === 'string' && ALLOWED_LOG_LEVELS.has(level.trim().toLowerCase())
      ? level.trim().toLowerCase()
      : resolveLogLevel(env);

  const options = {
    level: resolvedLevel,
    redact: {
      paths: [...STORE_LOG_REDACT_PATHS],
      censor: '[REDACTED]',
    },
    serializers: {
      req(request) {
        const headers = request?.headers && typeof request.headers === 'object' ? request.headers : {};
        const safeHeaders = {};
        if (headers.host !== undefined) safeHeaders.host = headers.host;
        if (request?.id !== undefined) {
          safeHeaders[REQUEST_ID_HEADER] = request.id;
        } else if (headers[REQUEST_ID_HEADER] !== undefined) {
          safeHeaders[REQUEST_ID_HEADER] = resolveRequestId(headers[REQUEST_ID_HEADER], () => 'redacted');
        }
        if (headers.authorization !== undefined) safeHeaders.authorization = headers.authorization;
        if (headers.cookie !== undefined) safeHeaders.cookie = headers.cookie;
        if (headers['x-api-key'] !== undefined) safeHeaders['x-api-key'] = headers['x-api-key'];
        return {
          method: request?.method,
          url: request?.url ? sanitizeUrlForLog(request.url) : undefined,
          headers: safeHeaders,
        };
      },
      res(reply) {
        return {
          statusCode: reply?.statusCode,
        };
      },
      err(error) {
        return {
          type: String(error?.name || 'Error'),
          code: error?.code ? String(error.code) : undefined,
          statusCode: typeof error?.statusCode === 'number' ? error.statusCode : undefined,
          message: sanitizeErrorMessage(error?.message),
        };
      },
    },
  };

  if (stream) {
    options.stream = stream;
  }

  return options;
}

export function checkDatabaseReadiness(db) {
  if (!db || typeof db.prepare !== 'function') {
    return { statusCode: 503, body: { ok: false, db: 'unavailable', migrationsApplied: 0 } };
  }
  try {
    const probe = db.prepare('SELECT 1 AS ok').get();
    if (!probe || Number(probe.ok) !== 1) {
      return { statusCode: 503, body: { ok: false, db: 'unavailable', migrationsApplied: 0 } };
    }
    const row = db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get();
    const migrationsApplied = Number(row?.count ?? 0);
    if (!Number.isInteger(migrationsApplied) || migrationsApplied < 0) {
      return { statusCode: 503, body: { ok: false, db: 'unavailable', migrationsApplied: 0 } };
    }
    return { statusCode: 200, body: { ok: true, db: 'ok', migrationsApplied } };
  } catch {
    return { statusCode: 503, body: { ok: false, db: 'unavailable', migrationsApplied: 0 } };
  }
}

export function isProductionEnv(env = process.env) {
  return String(env?.NODE_ENV || '').trim().toLowerCase() === 'production';
}

export function resolveBodyLimit(env = process.env) {
  const raw = Number(env?.BODY_LIMIT_BYTES);
  if (Number.isInteger(raw) && raw >= 1024 && raw <= 10 * 1024 * 1024) {
    return raw;
  }
  return SECURITY_LIMITS.bodyLimitBytes;
}

export function loadAuthSecret({ env = process.env, secretFile }) {
  const configured = typeof env?.AUTH_SECRET === 'string' ? env.AUTH_SECRET.trim() : '';
  const isPlaceholder =
    configured.startsWith('replace-with-') || configured === 'changeme' || configured === 'secret';

  if (isProductionEnv(env)) {
    if (!configured || configured.length < 32 || isPlaceholder) {
      throw new Error(
        'Production requires AUTH_SECRET to be set to a random string of at least 32 characters.',
      );
    }
    return configured;
  }

  if (configured && !isPlaceholder) return configured;
  if (secretFile && fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const generated = crypto.randomBytes(32).toString('hex');
  if (secretFile) {
    fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
  }
  return generated;
}

export function validateProductionCredentials({ env = process.env, hasExistingAdmin = false }) {
  const adminEmail =
    typeof env?.STORE_ADMIN_EMAIL === 'string' ? env.STORE_ADMIN_EMAIL.trim().toLowerCase() : '';
  const adminPassword = typeof env?.STORE_ADMIN_PASSWORD === 'string' ? env.STORE_ADMIN_PASSWORD : '';
  const prod = isProductionEnv(env);

  if (prod && !adminEmail && !adminPassword) {
    if (!hasExistingAdmin) {
      throw new Error(
        'Production requires STORE_ADMIN_EMAIL and STORE_ADMIN_PASSWORD to provision the store admin.',
      );
    }
    return { shouldProvisionAdmin: false, adminEmail: '', adminPassword: '' };
  }

  if (adminEmail || adminPassword) {
    if (
      !isValidEmail(adminEmail) ||
      adminPassword.length < SECURITY_LIMITS.adminPasswordMinLength ||
      adminPassword.length > SECURITY_LIMITS.passwordMaxLength
    ) {
      throw new Error(
        'Set STORE_ADMIN_EMAIL and a STORE_ADMIN_PASSWORD of 12 to 128 characters.',
      );
    }
    if (
      prod &&
      (WEAK_ADMIN_PASSWORDS.has(adminPassword.toLowerCase()) ||
        adminPassword.toLowerCase().startsWith('replace-with-'))
    ) {
      throw new Error('Production STORE_ADMIN_PASSWORD must not use a known default or placeholder.');
    }
    return { shouldProvisionAdmin: true, adminEmail, adminPassword };
  }

  return { shouldProvisionAdmin: false, adminEmail: '', adminPassword: '' };
}

export function shouldBootstrapDemoAccounts(env = process.env) {
  if (isProductionEnv(env)) return false;
  if (String(env?.DISABLE_DEMO_ACCOUNTS || '').trim().toLowerCase() === 'true') return false;
  return true;
}

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expectedHash) {
  if (typeof password !== 'string' || typeof salt !== 'string' || typeof expectedHash !== 'string') {
    return false;
  }
  const cand = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHash, 'hex');
  if (cand.length !== expected.length) return false;
  return crypto.timingSafeEqual(cand, expected);
}

export function ensureSessionSchema(db) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS sessions (' +
      'jti TEXT PRIMARY KEY, ' +
      'user_id TEXT NOT NULL, ' +
      'token_hash TEXT NOT NULL, ' +
      'expires_at INTEGER NOT NULL, ' +
      'revoked_at TEXT, ' +
      'created_at TEXT NOT NULL' +
      ');' +
      'CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);' +
      'CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);',
  );
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string' || aHex.length !== bHex.length) {
    return false;
  }
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseBearerToken(authHeader, secret) {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7).trim();
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.id !== 'string' || typeof parsed.jti !== 'string') return null;
    if (!Number.isFinite(parsed.exp)) return null;
    return { raw, parsed };
  } catch {
    return null;
  }
}

export function createSessionManager({ db, secret, ttlMs = SECURITY_LIMITS.sessionTtlMs }) {
  ensureSessionSchema(db);
  const insertStmt = db.prepare(
    'INSERT INTO sessions (jti, user_id, token_hash, expires_at, revoked_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)',
  );
  const pruneStmt = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const lookupStmt = db.prepare(
    'SELECT s.token_hash, s.expires_at, s.revoked_at, ' +
      'u.id AS user_id, u.name, u.email, u.role, u.created_at ' +
      'FROM sessions s JOIN users u ON u.id = s.user_id ' +
      'WHERE s.jti = ? AND s.user_id = ?',
  );
  const revokeStmt = db.prepare(
    'UPDATE sessions SET revoked_at = ? WHERE jti = ? AND revoked_at IS NULL',
  );

  return {
    issueToken(user) {
      const nowMs = Date.now();
      const jti = crypto.randomBytes(16).toString('hex');
      const exp = nowMs + ttlMs;
      const payload = Buffer.from(
        JSON.stringify({
          id: user.id,
          email: user.email,
          role: user.role,
          name: user.name,
          jti,
          exp,
        }),
      ).toString('base64url');
      const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
      const token = payload + '.' + sig;
      pruneStmt.run(nowMs);
      insertStmt.run(jti, String(user.id), sha256Hex(token), exp, new Date(nowMs).toISOString());
      return token;
    },

    authenticate(authHeader) {
      const verified = parseBearerToken(authHeader, secret);
      if (!verified) return null;
      const nowMs = Date.now();
      if (verified.parsed.exp <= nowMs) return null;
      const row = lookupStmt.get(verified.parsed.jti, verified.parsed.id);
      if (!row) return null;
      if (row.revoked_at !== null) return null;
      if (Number(row.expires_at) <= nowMs) return null;
      if (!timingSafeHexEqual(sha256Hex(verified.raw), row.token_hash)) return null;
      return {
        id: row.user_id,
        name: row.name,
        email: row.email,
        role: row.role,
        createdAt: row.created_at,
      };
    },

    revoke(authHeader) {
      const verified = parseBearerToken(authHeader, secret);
      if (!verified) return false;
      const row = lookupStmt.get(verified.parsed.jti, verified.parsed.id);
      if (!row || !timingSafeHexEqual(sha256Hex(verified.raw), row.token_hash)) return false;
      const res = revokeStmt.run(new Date().toISOString(), verified.parsed.jti);
      return Number(res?.changes || 0) > 0;
    },
  };
}

export function createRateLimiter({
  now = () => Date.now(),
  maxEntries = SECURITY_LIMITS.rateLimiterMaxEntries,
} = {}) {
  const entries = new Map();
  const cap = Math.max(1, Math.floor(Number(maxEntries) || SECURITY_LIMITS.rateLimiterMaxEntries));

  function pruneExpired(currentNow) {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= currentNow) {
        entries.delete(key);
      }
    }
  }

  function evictOldestIfNeeded() {
    while (entries.size >= cap) {
      const oldest = entries.keys().next();
      if (oldest.done) break;
      entries.delete(oldest.value);
    }
  }

  return {
    check(ip, bucket, rule) {
      const currentNow = now();
      const windowMs = Math.max(1000, Math.floor(Number(rule?.windowMs) || 60_000));
      const max = Math.max(1, Math.floor(Number(rule?.max) || 10));
      const key = String(ip || 'unknown') + ':' + String(bucket || 'default');
      const existing = entries.get(key);

      if (!existing || existing.resetAt <= currentNow) {
        if (existing) entries.delete(key);
        if (entries.size >= cap) pruneExpired(currentNow);
        if (entries.size >= cap) evictOldestIfNeeded();
        const resetAt = currentNow + windowMs;
        entries.set(key, { count: 1, resetAt });
        return {
          allowed: true,
          remaining: Math.max(0, max - 1),
          retryAfterSeconds: 0,
          resetAt,
        };
      }

      if (existing.count >= max) {
        const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - currentNow) / 1000));
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds,
          resetAt: existing.resetAt,
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, max - existing.count),
        retryAfterSeconds: 0,
        resetAt: existing.resetAt,
      };
    },

    size() {
      return entries.size;
    },

    clear() {
      entries.clear();
    },
  };
}

function readPositiveIntEnv(env, key, fallback) {
  const val = Number(env?.[key]);
  return Number.isInteger(val) && val > 0 ? val : fallback;
}

export function resolveRateLimitBucket(method, urlPath, env = process.env) {
  const upper = String(method || 'GET').toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') return null;
  const cleanPath = String(urlPath || '').split('?')[0];
  if (!cleanPath.startsWith('/api/')) return null;

  const windowMs = readPositiveIntEnv(env, 'RATE_LIMIT_WINDOW_MS', SECURITY_LIMITS.rateLimits.login.windowMs);
  if (upper === 'POST' && cleanPath === '/api/auth/login') {
    return {
      bucket: 'auth_login',
      rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_LOGIN_MAX', SECURITY_LIMITS.rateLimits.login.max), windowMs },
    };
  }
  if (upper === 'POST' && cleanPath === '/api/auth/register') {
    return {
      bucket: 'auth_register',
      rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_REGISTER_MAX', SECURITY_LIMITS.rateLimits.register.max), windowMs },
    };
  }
  if (upper === 'POST' && cleanPath === '/api/reviews') {
    return {
      bucket: 'reviews_create',
      rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_REVIEW_MAX', SECURITY_LIMITS.rateLimits.reviews.max), windowMs },
    };
  }
  if (upper === 'POST' && (cleanPath === '/api/checkout' || cleanPath === '/api/orders')) {
    return {
      bucket: 'checkout',
      rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_CHECKOUT_MAX', SECURITY_LIMITS.rateLimits.checkout.max), windowMs },
    };
  }
  if (cleanPath.startsWith('/api/cart')) {
    return {
      bucket: 'cart_write',
      rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_WRITE_MAX', SECURITY_LIMITS.rateLimits.cartWrite.max), windowMs },
    };
  }
  if (cleanPath.startsWith('/api/collections/')) {
    return {
      bucket: 'records_write',
      rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_WRITE_MAX', SECURITY_LIMITS.rateLimits.recordsWrite.max), windowMs },
    };
  }
  return {
    bucket: 'api_write',
    rule: { max: readPositiveIntEnv(env, 'RATE_LIMIT_WRITE_MAX', SECURITY_LIMITS.rateLimits.defaultWrite.max), windowMs },
  };
}

export function normalizeOrigin(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseTrustedOrigins(env = process.env) {
  const origins = new Set();
  for (const key of ['STOREFRONT_ORIGIN', 'TRUSTED_ORIGINS']) {
    const raw = typeof env?.[key] === 'string' ? env[key] : '';
    for (const part of raw.split(',')) {
      const norm = normalizeOrigin(part);
      if (norm) origins.add(norm);
    }
  }
  return origins;
}

function getHeader(headers, name) {
  if (!headers) return undefined;
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return typeof val === 'string' ? val : undefined;
}

export function evaluateOriginPolicy({
  method,
  headers,
  protocol = 'http',
  trustedOrigins = new Set(),
}) {
  const upper = String(method || 'GET').toUpperCase();
  const host = getHeader(headers, 'host');
  const proto = String(protocol || 'http').toLowerCase() === 'https' ? 'https' : 'http';
  const selfOrigin = host ? normalizeOrigin(proto + '://' + host) : null;
  const originHeader = getHeader(headers, 'origin');
  const secFetchSite = String(getHeader(headers, 'sec-fetch-site') || '').trim().toLowerCase();
  const refererHeader = getHeader(headers, 'referer');

  const isTrusted = (candidate) => {
    if (!candidate) return false;
    if (selfOrigin && candidate === selfOrigin) return true;
    return trustedOrigins.has(candidate);
  };

  if (upper === 'OPTIONS') {
    if (originHeader !== undefined) {
      const normalized = normalizeOrigin(originHeader);
      if (!isTrusted(normalized)) {
        return { allowed: false, preflight: true, status: 403, corsOrigin: null };
      }
      return { allowed: true, preflight: true, status: 204, corsOrigin: normalized };
    }
    return { allowed: true, preflight: true, status: 204, corsOrigin: null };
  }

  if (upper === 'GET' || upper === 'HEAD') {
    const normalized = originHeader !== undefined ? normalizeOrigin(originHeader) : null;
    return {
      allowed: true,
      preflight: false,
      status: 200,
      corsOrigin: isTrusted(normalized) ? normalized : null,
    };
  }

  if (originHeader !== undefined) {
    const normalized = normalizeOrigin(originHeader);
    if (!isTrusted(normalized)) {
      return { allowed: false, preflight: false, status: 403, corsOrigin: null };
    }
    return { allowed: true, preflight: false, status: 200, corsOrigin: normalized };
  }

  if (secFetchSite === 'cross-site') {
    return { allowed: false, preflight: false, status: 403, corsOrigin: null };
  }

  if (refererHeader !== undefined) {
    const refOrigin = normalizeOrigin(refererHeader);
    if (!isTrusted(refOrigin)) {
      return { allowed: false, preflight: false, status: 403, corsOrigin: null };
    }
  }

  return { allowed: true, preflight: false, status: 200, corsOrigin: null };
}

export function buildSecurityHeaders({ isHttps = false, isSensitiveApi = false } = {}) {
  const headers = { ...STORE_SECURITY_HEADERS };
  if (isSensitiveApi) {
    headers['Cache-Control'] = 'no-store';
  }
  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

export function isPlainObject(value, maxDepth = 8) {
  if (maxDepth < 0) return false;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) return false;
    const child = value[key];
    if (child !== null && typeof child === 'object') {
      if (Array.isArray(child)) {
        if (!hasSafeArrayElements(child, maxDepth - 1)) return false;
      } else if (!isPlainObject(child, maxDepth - 1)) {
        return false;
      }
    }
  }
  return true;
}

function hasSafeArrayElements(arr, maxDepth) {
  if (maxDepth < 0) return false;
  for (const item of arr) {
    if (item !== null && typeof item === 'object') {
      if (Array.isArray(item)) {
        if (!hasSafeArrayElements(item, maxDepth - 1)) return false;
      } else if (!isPlainObject(item, maxDepth - 1)) {
        return false;
      }
    }
  }
  return true;
}

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > SECURITY_LIMITS.emailMaxLength) return false;
  return EMAIL_RE.test(trimmed);
}

export function isSafeCollectionId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function isSafeRecordId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function sanitizeSessionKey(raw) {
  if (typeof raw !== 'string') return 'default_guest_session';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_.-]/g, '');
  if (!cleaned || cleaned.length > 80) return 'default_guest_session';
  return cleaned;
}

export function validateRegisterInput(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'Invalid request payload.' };
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (
    name.length < SECURITY_LIMITS.nameMinLength ||
    name.length > SECURITY_LIMITS.nameMaxLength ||
    !isValidEmail(email) ||
    password.length < SECURITY_LIMITS.passwordMinLength ||
    password.length > SECURITY_LIMITS.passwordMaxLength
  ) {
    return { ok: false, error: 'Valid name, email, and 6-128 char password required.' };
  }
  return { ok: true, value: { name, email, password } };
}

export function validateLoginInput(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'Invalid request payload.' };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (
    !isValidEmail(email) ||
    password.length < 1 ||
    password.length > SECURITY_LIMITS.passwordMaxLength
  ) {
    return { ok: false, error: 'Valid email and password required.' };
  }
  return { ok: true, value: { email, password } };
}

export function validateReviewInput(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'Invalid review payload.' };
  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  const rawRating = body.rating === undefined ? 5 : Number(body.rating);

  if (!productId || productId.length > SECURITY_LIMITS.productIdMaxLength || !isSafeRecordId(productId)) {
    return { ok: false, error: 'Valid productId is required.' };
  }
  if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
    return { ok: false, error: 'Rating must be an integer between 1 and 5.' };
  }
  if (
    comment.length < SECURITY_LIMITS.reviewCommentMinLength ||
    comment.length > SECURITY_LIMITS.reviewCommentMaxLength
  ) {
    return { ok: false, error: 'Review comment must be between 1 and 1000 characters.' };
  }
  return { ok: true, value: { productId, rating: rawRating, comment } };
}

export function validateCheckoutInput(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'Invalid checkout payload.' };
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const customerEmail =
    typeof body.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase() : '';
  const shippingAddress =
    typeof body.shippingAddress === 'string' ? body.shippingAddress.trim() : '';
  const paymentMethod =
    typeof body.paymentMethod === 'string' && body.paymentMethod.trim()
      ? body.paymentMethod.trim().slice(0, 64)
      : 'Cash on Delivery';
  const couponCode =
    typeof body.couponCode === 'string' ? body.couponCode.trim().toUpperCase().slice(0, 64) : '';
  const idempotencyKey =
    typeof body.idempotencyKey === 'string'
      ? body.idempotencyKey.trim()
      : '';

  if (
    !customerName ||
    customerName.length > SECURITY_LIMITS.checkoutFieldMaxLength ||
    !isValidEmail(customerEmail) ||
    !shippingAddress ||
    shippingAddress.length > SECURITY_LIMITS.checkoutFieldMaxLength
  ) {
    return {
      ok: false,
      error: 'Customer name, valid email, and shipping address required.',
    };
  }
  if (idempotencyKey.length > SECURITY_LIMITS.idempotencyKeyMaxLength) {
    return { ok: false, error: 'Invalid idempotency key.' };
  }

  let items = null;
  if (body.items !== undefined) {
    if (!Array.isArray(body.items) || body.items.length > SECURITY_LIMITS.checkoutMaxItems) {
      return { ok: false, error: 'Invalid order items.' };
    }
    items = [];
    for (const item of body.items) {
      if (!isPlainObject(item)) return { ok: false, error: 'Invalid order item.' };
      const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
      const quantity = Number(item.quantity ?? 1);
      if (
        !productId ||
        productId.length > SECURITY_LIMITS.productIdMaxLength ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 1000
      ) {
        return { ok: false, error: 'Invalid order item quantity or product.' };
      }
      const flashSaleId = typeof item.flashSaleId === 'string' ? item.flashSaleId.trim() : '';
      if (flashSaleId && !isSafeRecordId(flashSaleId)) return { ok: false, error: 'Invalid sale ID.' };
      items.push({ productId, quantity, ...(flashSaleId ? { flashSaleId } : {}) });
    }
  }

  return {
    ok: true,
    value: {
      customerName,
      customerEmail,
      shippingAddress,
      paymentMethod,
      couponCode,
      idempotencyKey,
      items,
    },
  };
}

export function validateGenericRecordPayload(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'Invalid record payload.' };
  const keys = Object.keys(body);
  if (keys.length > 50) return { ok: false, error: 'Too many fields in record.' };
  if (body.id !== undefined && !isSafeRecordId(String(body.id))) {
    return { ok: false, error: 'Invalid record id.' };
  }
  const serialized = JSON.stringify(body);
  if (serialized.length > 32 * 1024) {
    return { ok: false, error: 'Record payload exceeds maximum size.' };
  }
  return { ok: true, value: body };
}

export function isOrderOwner(order, user) {
  if (!order || !user) return false;
  if (user.role === 'admin') return true;
  return Boolean(order.userId && user.id && String(order.userId) === String(user.id));
}

export function canReadCollectionPublicly(collectionId) {
  return PUBLIC_READ_SET.has(String(collectionId || ''));
}

export function isDedicatedStoreCollection(collectionId) {
  return DEDICATED_SET.has(String(collectionId || ''));
}

export function isAllowedOrderStatus(status) {
  return typeof status === 'string' && ORDER_STATUS_SET.has(status.trim());
}
`;

export function buildServerSecurityModule(): string {
  return `import crypto from 'node:crypto';
import fs from 'node:fs';

export const SECURITY_LIMITS = ${JSON.stringify(DEFAULT_STORE_SECURITY_LIMITS, null, 2)};
export const PUBLIC_READ_COLLECTIONS = ${JSON.stringify(PUBLIC_READ_COLLECTIONS)};
export const DEDICATED_STORE_COLLECTIONS = ${JSON.stringify(DEDICATED_STORE_COLLECTIONS)};
export const ALLOWED_ORDER_STATUSES = ${JSON.stringify(ALLOWED_ORDER_STATUSES)};
export const STORE_SECURITY_HEADERS = ${JSON.stringify(STORE_SECURITY_HEADERS, null, 2)};
export const REQUEST_ID_HEADER = ${JSON.stringify(REQUEST_ID_HEADER)};
export const STORE_LOG_REDACT_PATHS = ${JSON.stringify(STORE_LOG_REDACT_PATHS, null, 2)};
${SECURITY_MODULE_BODY}`;
}

export const emitStoreSecurityModule = buildServerSecurityModule;
