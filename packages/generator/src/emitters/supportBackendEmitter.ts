import type { Project } from '@templateforge/core';
import {
  ALLOWED_TICKET_TRANSITIONS,
  buildDefaultStorePolicies,
  INVALID_TICKET_TRANSITION_CODE,
  SUPPORT_LIMITS,
  TERMINAL_TICKET_STATUSES,
} from './supportContracts.js';

export function buildPoliciesJson(project: Project): string {
  return JSON.stringify(buildDefaultStorePolicies(project), null, 2);
}

export const SUPPORT_MIGRATION_SQL = `-- SQLite Support & Customer Service Schema Migration (002_support.sql)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  ticket_code TEXT UNIQUE NOT NULL,
  user_id TEXT,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  category TEXT NOT NULL,
  order_ref TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_updated
  ON support_tickets (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_updated
  ON support_tickets (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_created
  ON support_messages (ticket_id, created_at ASC);

CREATE TABLE IF NOT EXISTS support_rate_limits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_key TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_support_rate_limits_actor_time
  ON support_rate_limits (actor_key, created_at_ms);
`;

export const SUPPORT_BACKEND_MJS = String.raw`import crypto from 'node:crypto';
import fs from 'node:fs';

const ALLOWED_CATEGORIES = new Set(['order', 'shipping', 'returns', 'payment', 'product', 'other']);
const ALLOWED_STATUSES = new Set(['open', 'in_progress', 'waiting_customer', 'resolved', 'closed']);

export const INVALID_TICKET_TRANSITION_CODE = ${JSON.stringify(INVALID_TICKET_TRANSITION_CODE)};
export const ALLOWED_TICKET_TRANSITIONS = Object.freeze(${JSON.stringify(ALLOWED_TICKET_TRANSITIONS)});
export const TERMINAL_TICKET_STATUSES = Object.freeze(${JSON.stringify(TERMINAL_TICKET_STATUSES)});

const LIMITS = {
  minSubjectLength: ${SUPPORT_LIMITS.minSubjectLength},
  maxSubjectLength: ${SUPPORT_LIMITS.maxSubjectLength},
  minMessageLength: ${SUPPORT_LIMITS.minMessageLength},
  maxMessageLength: ${SUPPORT_LIMITS.maxMessageLength},
  minNameLength: ${SUPPORT_LIMITS.minNameLength},
  maxNameLength: ${SUPPORT_LIMITS.maxNameLength},
  maxEmailLength: ${SUPPORT_LIMITS.maxEmailLength},
  maxOrderRefLength: ${SUPPORT_LIMITS.maxOrderRefLength},
  maxTicketsList: ${SUPPORT_LIMITS.maxTicketsList},
  maxMessagesPerTicket: ${SUPPORT_LIMITS.maxMessagesPerTicket},
  rateLimitWindowMs: ${SUPPORT_LIMITS.rateLimitWindowMs},
  rateLimitMaxWrites: ${SUPPORT_LIMITS.rateLimitMaxWrites},
};

export function normalizeTicketStatus(raw) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ALLOWED_TICKET_TRANSITIONS, key) ? key : null;
}

export function canTransitionTicketStatus(fromStatus, toStatus) {
  const from = normalizeTicketStatus(fromStatus);
  const to = normalizeTicketStatus(toStatus);
  if (!from || !to) return false;
  return ALLOWED_TICKET_TRANSITIONS[from].includes(to);
}

export function validateTicketTransition(fromStatus, toStatus) {
  const to = normalizeTicketStatus(toStatus);
  if (!to) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TICKET_STATUS',
      error: 'Trạng thái phiếu không hợp lệ.',
    };
  }
  const from = normalizeTicketStatus(fromStatus);
  if (!from) {
    return {
      ok: false,
      status: 409,
      code: INVALID_TICKET_TRANSITION_CODE,
      error: 'Trạng thái hiện tại của phiếu không hợp lệ.',
      from: String(fromStatus ?? ''),
      to,
      allowed: [],
    };
  }
  const allowed = ALLOWED_TICKET_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      status: 409,
      code: INVALID_TICKET_TRANSITION_CODE,
      error: 'Không thể chuyển trạng thái phiếu từ "' + from + '" sang "' + to + '".',
      from,
      to,
      allowed: [...allowed],
    };
  }
  return { ok: true, from, to };
}

export function sanitizeSupportText(raw) {
  let text = String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

  for (let i = 0; i < 5; i += 1) {
    const next = text
      .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
      .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
      .replace(/<\/?[a-zA-Z!][^>]*>/g, '')
      .replace(/\b(?:javascript|vbscript)\s*:/gi, '')
      .replace(/\bdata\s*:\s*text\/html/gi, '');
    if (next === text) break;
    text = next;
  }

  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;').trim();
}

const FALLBACK_POLICIES = {
  locale: 'vi-VN',
  isSampleTemplate: true,
  disclaimer:
    'Đây là bộ nội dung chính sách mẫu tham khảo, không phải tư vấn pháp lý hay xác nhận đạt chuẩn quy định.',
  lastUpdated: new Date().toISOString().slice(0, 10),
  merchant: {
    storeName: 'Cửa hàng trực tuyến',
    legalEntityName: 'Điền tên đơn vị kinh doanh thực tế',
    hotline: '1900 0000',
    supportEmail: 'hotro@example.com',
    businessAddress: 'Cập nhật địa chỉ cửa hàng',
    supportHours: 'Thứ 2 - Thứ 7, 08:30 - 17:30',
    responseTarget: 'Phản hồi dự kiến trong giờ làm việc',
  },
  policies: [],
};

function readPoliciesConfig(policiesFile) {
  if (policiesFile && fs.existsSync(policiesFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(policiesFile, 'utf8'));
      if (parsed && Array.isArray(parsed.policies)) {
        return parsed;
      }
    } catch {
      // Fall back to safe built-in structure if edited JSON is temporarily invalid
    }
  }
  return FALLBACK_POLICIES;
}

function cleanText(val, maxLen) {
  return sanitizeSupportText(val).slice(0, maxLen + 1);
}

function isValidEmail(email) {
  return email.length <= LIMITS.maxEmailLength && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function clampListLimit(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return LIMITS.maxTicketsList;
  return Math.min(LIMITS.maxTicketsList, Math.floor(num));
}

function clampOffset(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

// Public (unauthenticated) guest ticket projection: never exposes customer email, phone, or name PII.
function serializeGuestTicket(row) {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    category: row.category,
    orderRef: sanitizeSupportText(row.order_ref),
    subject: sanitizeSupportText(row.subject),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializePublicTicket(row, publicMessageCount) {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    category: row.category,
    orderRef: sanitizeSupportText(row.order_ref),
    subject: sanitizeSupportText(row.subject),
    status: row.status,
    customerName: sanitizeSupportText(row.customer_name),
    customerEmail: row.customer_email,
    messageCount: Number(publicMessageCount || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeAdminTicket(row, totalMessageCount) {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    userId: row.user_id || null,
    category: row.category,
    orderRef: sanitizeSupportText(row.order_ref),
    subject: sanitizeSupportText(row.subject),
    status: row.status,
    customerName: sanitizeSupportText(row.customer_name),
    customerEmail: row.customer_email,
    messageCount: Number(totalMessageCount || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializePublicMessage(row) {
  const isStaff = row.sender_role === 'admin';
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderRole: isStaff ? 'staff' : 'customer',
    senderName: isStaff ? 'Hỗ trợ cửa hàng' : sanitizeSupportText(row.sender_name),
    body: sanitizeSupportText(row.body),
    isInternal: false,
    createdAt: row.created_at,
  };
}

function serializeAdminMessage(row) {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderRole: row.sender_role,
    senderName: sanitizeSupportText(row.sender_name),
    body: sanitizeSupportText(row.body),
    isInternal: Boolean(row.is_internal),
    createdAt: row.created_at,
  };
}

function escapeLike(term) {
  return term.replace(/[\\%_]/g, '\\$&');
}

export function registerSupportRoutes(app, deps) {
  const { db, verifyToken, requireAdmin, logAudit, policiesFile } = deps;

  const rateLimitWindowMs = Number(
    deps.rateLimitWindowMs ?? process.env.SUPPORT_RATE_LIMIT_WINDOW_MS ?? LIMITS.rateLimitWindowMs,
  );
  const rateLimitMaxWrites = Number(
    deps.rateLimitMaxWrites ?? process.env.SUPPORT_RATE_LIMIT_MAX_WRITES ?? LIMITS.rateLimitMaxWrites,
  );

  db.exec(` + "`" + `
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_code TEXT UNIQUE NOT NULL,
      user_id TEXT,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      category TEXT NOT NULL,
      order_ref TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_support_tickets_user_updated
      ON support_tickets (user_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_status_updated
      ON support_tickets (status, updated_at DESC);
    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      body TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_created
      ON support_messages (ticket_id, created_at ASC);
    CREATE TABLE IF NOT EXISTS support_rate_limits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_key TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_support_rate_limits_actor_time
      ON support_rate_limits (actor_key, created_at_ms);
  ` + "`" + `);

  function checkRateLimit(actorKey, reply, maxWritesOverride) {
    const now = Date.now();
    const cutoff = now - rateLimitWindowMs;
    const cap = maxWritesOverride ?? rateLimitMaxWrites;
    db.prepare('DELETE FROM support_rate_limits WHERE created_at_ms < ?').run(cutoff);
    const row = db
      .prepare('SELECT COUNT(*) AS cnt, MIN(created_at_ms) AS oldest FROM support_rate_limits WHERE actor_key = ? AND created_at_ms >= ?')
      .get(actorKey, cutoff);
    if (Number(row?.cnt || 0) >= cap) {
      const oldest = Number(row?.oldest || now);
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + rateLimitWindowMs - now) / 1000));
      reply.status(429).send({
        ok: false,
        error: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.',
        retryAfterSeconds,
      });
      return false;
    }
    db.prepare('INSERT INTO support_rate_limits (actor_key, created_at_ms) VALUES (?, ?)').run(actorKey, now);
    return true;
  }

  function countMessages(ticketId, includeInternal) {
    if (includeInternal) {
      return Number(db.prepare('SELECT COUNT(*) AS cnt FROM support_messages WHERE ticket_id = ?').get(ticketId)?.cnt || 0);
    }
    return Number(
      db.prepare('SELECT COUNT(*) AS cnt FROM support_messages WHERE ticket_id = ? AND is_internal = 0').get(ticketId)?.cnt || 0,
    );
  }

  // Public editable policies endpoints
  app.get('/api/policies', async () => {
    const cfg = readPoliciesConfig(policiesFile);
    return { ok: true, ...cfg };
  });

  app.get('/api/policies/:slug', async (req, reply) => {
    const cfg = readPoliciesConfig(policiesFile);
    const slug = String(req.params?.slug || '').trim().toLowerCase();
    const policy = (cfg.policies || []).find((p) => String(p.slug) === slug);
    if (!policy) {
      return reply.status(404).send({ ok: false, error: 'Không tìm thấy chính sách yêu cầu.' });
    }
    return {
      ok: true,
      locale: cfg.locale,
      isSampleTemplate: Boolean(cfg.isSampleTemplate),
      disclaimer: cfg.disclaimer,
      lastUpdated: cfg.lastUpdated,
      merchant: cfg.merchant,
      policy,
    };
  });

  // Create support ticket (guest or signed-in customer)
  app.post('/api/support/tickets', async (req, reply) => {
    const authUser = verifyToken(req.headers.authorization);
    const body = req.body || {};

    const category = String(body.category || 'other').trim().toLowerCase();
    if (!ALLOWED_CATEGORIES.has(category)) {
      return reply.status(400).send({ ok: false, error: 'Danh mục hỗ trợ không hợp lệ.' });
    }

    const rawSubject = String(body.subject ?? '').trim();
    const subject = sanitizeSupportText(rawSubject);
    if (
      rawSubject.length > LIMITS.maxSubjectLength ||
      subject.length < LIMITS.minSubjectLength ||
      subject.length > LIMITS.maxSubjectLength
    ) {
      return reply.status(400).send({
        ok: false,
        error: 'Tiêu đề yêu cầu phải từ ' + LIMITS.minSubjectLength + ' đến ' + LIMITS.maxSubjectLength + ' ký tự.',
      });
    }

    const rawMessageText = String(body.message ?? body.body ?? '').trim();
    const messageText = sanitizeSupportText(rawMessageText);
    if (
      rawMessageText.length > LIMITS.maxMessageLength ||
      messageText.length < LIMITS.minMessageLength ||
      messageText.length > LIMITS.maxMessageLength
    ) {
      return reply.status(400).send({
        ok: false,
        error: 'Nội dung chi tiết phải từ ' + LIMITS.minMessageLength + ' đến ' + LIMITS.maxMessageLength + ' ký tự.',
      });
    }

    const rawOrderRef = String(body.orderRef ?? '').trim();
    const orderRef = sanitizeSupportText(rawOrderRef);
    if (rawOrderRef.length > LIMITS.maxOrderRefLength || orderRef.length > LIMITS.maxOrderRefLength) {
      return reply.status(400).send({
        ok: false,
        error: 'Mã đơn hàng tham chiếu tối đa ' + LIMITS.maxOrderRefLength + ' ký tự.',
      });
    }

    let userId = null;
    let customerName = '';
    let customerEmail = '';

    if (authUser) {
      userId = String(authUser.id);
      customerName = cleanText(authUser.name || 'Khách hàng', LIMITS.maxNameLength).slice(0, LIMITS.maxNameLength) || 'Khách hàng';
      customerEmail = String(authUser.email || '').trim().toLowerCase();
      if (!isValidEmail(customerEmail)) {
        return reply.status(400).send({ ok: false, error: 'Tài khoản thiếu email hợp lệ.' });
      }
    } else {
      const rawCustomerName = String(body.customerName ?? '').trim();
      customerName = sanitizeSupportText(rawCustomerName);
      customerEmail = String(body.customerEmail ?? '').trim().toLowerCase();
      if (
        rawCustomerName.length > LIMITS.maxNameLength ||
        customerName.length < LIMITS.minNameLength ||
        customerName.length > LIMITS.maxNameLength
      ) {
        return reply.status(400).send({
          ok: false,
          error: 'Họ tên phải từ ' + LIMITS.minNameLength + ' đến ' + LIMITS.maxNameLength + ' ký tự.',
        });
      }
      if (!isValidEmail(customerEmail)) {
        return reply.status(400).send({ ok: false, error: 'Vui lòng nhập địa chỉ email hợp lệ.' });
      }
    }

    const actorKey = authUser ? 'user:' + userId : 'guest:' + String(req.ip || 'unknown');
    if (!checkRateLimit(actorKey, reply)) return;

    const now = new Date().toISOString();
    const ticketId = 'sup_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const ticketCode = 'SUP-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const messageId = 'msg_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');

    db.exec('BEGIN');
    try {
      db.prepare(
        'INSERT INTO support_tickets (id, ticket_code, user_id, customer_name, customer_email, category, order_ref, subject, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(ticketId, ticketCode, userId, customerName, customerEmail, category, orderRef, subject, 'open', now, now);

      db.prepare(
        'INSERT INTO support_messages (id, ticket_id, sender_role, sender_name, body, is_internal, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      ).run(messageId, ticketId, 'customer', customerName, messageText, now);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return reply.status(500).send({ ok: false, error: err instanceof Error ? err.message : 'Không thể tạo phiếu hỗ trợ.' });
    }

    const ticketRow = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId);
    const msgRow = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(messageId);

    if (!authUser) {
      return reply.status(201).send({
        ok: true,
        ticket: serializeGuestTicket(ticketRow),
      });
    }

    return reply.status(201).send({
      ok: true,
      ticket: serializePublicTicket(ticketRow, 1),
      message: serializePublicMessage(msgRow),
    });
  });

  // Signed-in customer: list own tickets only
  app.get('/api/support/tickets', async (req, reply) => {
    const user = verifyToken(req.headers.authorization);
    if (!user) return reply.status(401).send({ ok: false, error: 'Vui lòng đăng nhập để xem lịch sử hỗ trợ.' });

    const limit = clampListLimit(req.query?.limit);
    const offset = clampOffset(req.query?.offset);
    const rows = db
      .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?')
      .all(String(user.id), limit, offset);

    const tickets = rows.map((row) => serializePublicTicket(row, countMessages(row.id, false)));
    return { ok: true, tickets };
  });

  // Signed-in customer: get own ticket detail (public messages only, no internal notes)
  app.get('/api/support/tickets/:id', async (req, reply) => {
    const user = verifyToken(req.headers.authorization);
    if (!user) return reply.status(401).send({ ok: false, error: 'Vui lòng đăng nhập để xem chi tiết phiếu hỗ trợ.' });

    const ticketRow = db
      .prepare('SELECT * FROM support_tickets WHERE id = ? AND user_id = ?')
      .get(String(req.params?.id || ''), String(user.id));

    if (!ticketRow) {
      return reply.status(404).send({ ok: false, error: 'Không tìm thấy phiếu hỗ trợ.' });
    }

    const msgRows = db
      .prepare('SELECT * FROM support_messages WHERE ticket_id = ? AND is_internal = 0 ORDER BY created_at ASC LIMIT ?')
      .all(ticketRow.id, LIMITS.maxMessagesPerTicket);

    return {
      ok: true,
      ticket: serializePublicTicket(ticketRow, msgRows.length),
      messages: msgRows.map(serializePublicMessage),
    };
  });

  // Signed-in customer: reply on own open/waiting/resolved ticket
  app.post('/api/support/tickets/:id/messages', async (req, reply) => {
    const user = verifyToken(req.headers.authorization);
    if (!user) return reply.status(401).send({ ok: false, error: 'Vui lòng đăng nhập để gửi phản hồi.' });

    const ticketRow = db
      .prepare('SELECT * FROM support_tickets WHERE id = ? AND user_id = ?')
      .get(String(req.params?.id || ''), String(user.id));

    if (!ticketRow) {
      return reply.status(404).send({ ok: false, error: 'Không tìm thấy phiếu hỗ trợ.' });
    }

    if (ticketRow.status === 'closed') {
      return reply.status(409).send({ ok: false, error: 'Phiếu hỗ trợ đã đóng, vui lòng tạo yêu cầu mới nếu cần.' });
    }

    const rawBodyText = String(req.body?.body ?? req.body?.message ?? '').trim();
    const bodyText = sanitizeSupportText(rawBodyText);
    if (
      rawBodyText.length > LIMITS.maxMessageLength ||
      bodyText.length < LIMITS.minMessageLength ||
      bodyText.length > LIMITS.maxMessageLength
    ) {
      return reply.status(400).send({
        ok: false,
        error: 'Nội dung phản hồi phải từ ' + LIMITS.minMessageLength + ' đến ' + LIMITS.maxMessageLength + ' ký tự.',
      });
    }

    if (!checkRateLimit('user:' + String(user.id), reply)) return;

    if (countMessages(ticketRow.id, true) >= LIMITS.maxMessagesPerTicket) {
      return reply.status(409).send({ ok: false, error: 'Phiếu hỗ trợ đã đạt giới hạn tin nhắn tối đa.' });
    }

    const now = new Date().toISOString();
    const messageId = 'msg_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const senderName = cleanText(user.name || ticketRow.customer_name, LIMITS.maxNameLength).slice(0, LIMITS.maxNameLength) || 'Khách hàng';
    const nextStatus =
      ticketRow.status === 'waiting_customer' || ticketRow.status === 'resolved' ? 'open' : ticketRow.status;

    db.exec('BEGIN');
    try {
      db.prepare(
        'INSERT INTO support_messages (id, ticket_id, sender_role, sender_name, body, is_internal, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      ).run(messageId, ticketRow.id, 'customer', senderName, bodyText, now);

      db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, ticketRow.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return reply.status(500).send({ ok: false, error: err instanceof Error ? err.message : 'Không thể gửi phản hồi.' });
    }

    const updatedTicket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketRow.id);
    const msgRow = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(messageId);

    return reply.status(201).send({
      ok: true,
      ticket: serializePublicTicket(updatedTicket, countMessages(ticketRow.id, false)),
      message: serializePublicMessage(msgRow),
    });
  });

  // Admin: list support inbox
  app.get('/api/admin/support/tickets', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;

    const statusParam = String(req.query?.status || '').trim().toLowerCase();
    if (statusParam && statusParam !== 'all' && !ALLOWED_STATUSES.has(statusParam)) {
      return reply.status(400).send({ ok: false, error: 'Trạng thái lọc không hợp lệ.' });
    }

    const search = String(req.query?.search || '').trim().slice(0, 100);
    const limit = clampListLimit(req.query?.limit);
    const offset = clampOffset(req.query?.offset);

    const conditions = [];
    const params = [];
    if (statusParam && statusParam !== 'all') {
      conditions.push('status = ?');
      params.push(statusParam);
    }
    if (search) {
      const pattern = '%' + escapeLike(search) + '%';
      conditions.push(
        "(ticket_code LIKE ? ESCAPE '\\' OR subject LIKE ? ESCAPE '\\' OR customer_name LIKE ? ESCAPE '\\' OR customer_email LIKE ? ESCAPE '\\' OR order_ref LIKE ? ESCAPE '\\')",
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';
    const rows = db
      .prepare('SELECT * FROM support_tickets ' + whereClause + ' ORDER BY updated_at DESC LIMIT ? OFFSET ?')
      .all(...params, limit, offset);

    const countRows = db.prepare('SELECT status, COUNT(*) AS cnt FROM support_tickets GROUP BY status').all();
    const counts = { open: 0, in_progress: 0, waiting_customer: 0, resolved: 0, closed: 0, total: 0 };
    for (const c of countRows) {
      if (Object.prototype.hasOwnProperty.call(counts, c.status)) {
        counts[c.status] = Number(c.cnt || 0);
      }
      counts.total += Number(c.cnt || 0);
    }

    const tickets = rows.map((row) => serializeAdminTicket(row, countMessages(row.id, true)));
    return { ok: true, tickets, counts };
  });

  // Admin: get full ticket detail including internal notes
  app.get('/api/admin/support/tickets/:id', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;

    const ticketRow = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(String(req.params?.id || ''));
    if (!ticketRow) {
      return reply.status(404).send({ ok: false, error: 'Không tìm thấy phiếu hỗ trợ.' });
    }

    const msgRows = db
      .prepare('SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC LIMIT ?')
      .all(ticketRow.id, LIMITS.maxMessagesPerTicket);

    return {
      ok: true,
      ticket: serializeAdminTicket(ticketRow, msgRows.length),
      messages: msgRows.map(serializeAdminMessage),
    };
  });

  // Admin: reply or add internal note
  app.post('/api/admin/support/tickets/:id/messages', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;

    const ticketRow = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(String(req.params?.id || ''));
    if (!ticketRow) {
      return reply.status(404).send({ ok: false, error: 'Không tìm thấy phiếu hỗ trợ.' });
    }

    const body = req.body || {};
    const rawBodyText = String(body.body ?? body.message ?? '').trim();
    const bodyText = sanitizeSupportText(rawBodyText);
    if (
      rawBodyText.length > LIMITS.maxMessageLength ||
      bodyText.length < LIMITS.minMessageLength ||
      bodyText.length > LIMITS.maxMessageLength
    ) {
      return reply.status(400).send({
        ok: false,
        error: 'Nội dung phản hồi phải từ ' + LIMITS.minMessageLength + ' đến ' + LIMITS.maxMessageLength + ' ký tự.',
      });
    }

    const isInternal = Boolean(body.isInternal);
    if (!isInternal && ticketRow.status === 'closed') {
      return reply.status(409).send({
        ok: false,
        code: INVALID_TICKET_TRANSITION_CODE,
        error: 'Không thể gửi phản hồi công khai cho phiếu hỗ trợ đã đóng.',
        from: 'closed',
        to: 'closed',
        allowed: [],
      });
    }

    let nextStatus = ticketRow.status;
    if (body.status !== undefined && body.status !== '') {
      const requestedStatus = normalizeTicketStatus(body.status);
      if (!requestedStatus) {
        return reply.status(400).send({
          ok: false,
          code: 'INVALID_TICKET_STATUS',
          error: 'Trạng thái phiếu không hợp lệ.',
        });
      }
      if (requestedStatus !== ticketRow.status) {
        const transition = validateTicketTransition(ticketRow.status, requestedStatus);
        if (!transition.ok) {
          return reply.status(transition.status).send({
            ok: false,
            code: transition.code,
            error: transition.error,
            from: transition.from,
            to: transition.to,
            allowed: transition.allowed,
          });
        }
      }
      nextStatus = requestedStatus;
    } else if (!isInternal && ticketRow.status === 'open') {
      nextStatus = 'waiting_customer';
    }

    if (!checkRateLimit('admin:' + String(admin.id), reply, Math.max(rateLimitMaxWrites, 60))) return;

    if (countMessages(ticketRow.id, true) >= LIMITS.maxMessagesPerTicket) {
      return reply.status(409).send({ ok: false, error: 'Phiếu hỗ trợ đã đạt giới hạn tin nhắn tối đa.' });
    }

    const now = new Date().toISOString();
    const messageId = 'msg_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const adminName = cleanText(admin.name || 'Hỗ trợ cửa hàng', LIMITS.maxNameLength).slice(0, LIMITS.maxNameLength) || 'Hỗ trợ cửa hàng';

    db.exec('BEGIN');
    try {
      db.prepare(
        'INSERT INTO support_messages (id, ticket_id, sender_role, sender_name, body, is_internal, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(messageId, ticketRow.id, 'admin', adminName, bodyText, isInternal ? 1 : 0, now);

      db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, ticketRow.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return reply.status(500).send({ ok: false, error: err instanceof Error ? err.message : 'Không thể lưu phản hồi.' });
    }

    logAudit(admin.email, isInternal ? 'SUPPORT_INTERNAL_NOTE' : 'SUPPORT_ADMIN_REPLY', ticketRow.id);

    const updatedTicket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketRow.id);
    const msgRow = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(messageId);

    return reply.status(201).send({
      ok: true,
      ticket: serializeAdminTicket(updatedTicket, countMessages(ticketRow.id, true)),
      message: serializeAdminMessage(msgRow),
    });
  });

  // Admin: update ticket status
  app.patch('/api/admin/support/tickets/:id/status', async (req, reply) => {
    const admin = requireAdmin(req, reply);
    if (!admin) return;

    const ticketRow = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(String(req.params?.id || ''));
    if (!ticketRow) {
      return reply.status(404).send({ ok: false, error: 'Không tìm thấy phiếu hỗ trợ.' });
    }

    const transition = validateTicketTransition(ticketRow.status, req.body?.status);
    if (!transition.ok) {
      return reply.status(transition.status).send({
        ok: false,
        code: transition.code,
        error: transition.error,
        ...(transition.from !== undefined ? { from: transition.from } : {}),
        ...(transition.to !== undefined ? { to: transition.to } : {}),
        ...(transition.allowed !== undefined ? { allowed: transition.allowed } : {}),
      });
    }
    const nextStatus = transition.to;

    const now = new Date().toISOString();
    db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, ticketRow.id);
    logAudit(admin.email, 'SUPPORT_STATUS:' + nextStatus, ticketRow.id);

    const updatedTicket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketRow.id);
    return {
      ok: true,
      ticket: serializeAdminTicket(updatedTicket, countMessages(ticketRow.id, true)),
    };
  });
}
`;
