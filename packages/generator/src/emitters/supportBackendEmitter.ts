import type { Project } from '@templateforge/core';
import { buildDefaultStorePolicies, SUPPORT_LIMITS } from './supportContracts.js';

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

const LIMITS = {
  maxSubjectLength: ${SUPPORT_LIMITS.maxSubjectLength},
  maxMessageLength: ${SUPPORT_LIMITS.maxMessageLength},
  maxNameLength: ${SUPPORT_LIMITS.maxNameLength},
  maxEmailLength: ${SUPPORT_LIMITS.maxEmailLength},
  maxOrderRefLength: ${SUPPORT_LIMITS.maxOrderRefLength},
  maxTicketsList: ${SUPPORT_LIMITS.maxTicketsList},
  maxMessagesPerTicket: ${SUPPORT_LIMITS.maxMessagesPerTicket},
  rateLimitWindowMs: ${SUPPORT_LIMITS.rateLimitWindowMs},
  rateLimitMaxWrites: ${SUPPORT_LIMITS.rateLimitMaxWrites},
};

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
  return String(val ?? '').trim().slice(0, maxLen + 1);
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

function serializePublicTicket(row, publicMessageCount) {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    category: row.category,
    orderRef: row.order_ref,
    subject: row.subject,
    status: row.status,
    customerName: row.customer_name,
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
    orderRef: row.order_ref,
    subject: row.subject,
    status: row.status,
    customerName: row.customer_name,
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
    senderName: isStaff ? 'Hỗ trợ cửa hàng' : row.sender_name,
    body: row.body,
    isInternal: false,
    createdAt: row.created_at,
  };
}

function serializeAdminMessage(row) {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderRole: row.sender_role,
    senderName: row.sender_name,
    body: row.body,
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

    const subject = String(body.subject ?? '').trim();
    if (subject.length < 3 || subject.length > LIMITS.maxSubjectLength) {
      return reply.status(400).send({
        ok: false,
        error: 'Tiêu đề yêu cầu phải từ 3 đến ' + LIMITS.maxSubjectLength + ' ký tự.',
      });
    }

    const messageText = String(body.message ?? body.body ?? '').trim();
    if (messageText.length < 2 || messageText.length > LIMITS.maxMessageLength) {
      return reply.status(400).send({
        ok: false,
        error: 'Nội dung chi tiết phải từ 2 đến ' + LIMITS.maxMessageLength + ' ký tự.',
      });
    }

    const orderRef = String(body.orderRef ?? '').trim();
    if (orderRef.length > LIMITS.maxOrderRefLength) {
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
      customerName = cleanText(authUser.name || 'Khách hàng', LIMITS.maxNameLength).slice(0, LIMITS.maxNameLength);
      customerEmail = String(authUser.email || '').trim().toLowerCase();
      if (!isValidEmail(customerEmail)) {
        return reply.status(400).send({ ok: false, error: 'Tài khoản thiếu email hợp lệ.' });
      }
    } else {
      customerName = String(body.customerName ?? '').trim();
      customerEmail = String(body.customerEmail ?? '').trim().toLowerCase();
      if (customerName.length < 2 || customerName.length > LIMITS.maxNameLength) {
        return reply.status(400).send({
          ok: false,
          error: 'Họ tên phải từ 2 đến ' + LIMITS.maxNameLength + ' ký tự.',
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
        ticket: {
          id: ticketRow.id,
          ticketCode: ticketRow.ticket_code,
          category: ticketRow.category,
          orderRef: ticketRow.order_ref,
          subject: ticketRow.subject,
          status: ticketRow.status,
          createdAt: ticketRow.created_at,
          updatedAt: ticketRow.updated_at,
        },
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

    const bodyText = String(req.body?.body ?? req.body?.message ?? '').trim();
    if (bodyText.length < 2 || bodyText.length > LIMITS.maxMessageLength) {
      return reply.status(400).send({
        ok: false,
        error: 'Nội dung phản hồi phải từ 2 đến ' + LIMITS.maxMessageLength + ' ký tự.',
      });
    }

    if (!checkRateLimit('user:' + String(user.id), reply)) return;

    if (countMessages(ticketRow.id, true) >= LIMITS.maxMessagesPerTicket) {
      return reply.status(409).send({ ok: false, error: 'Phiếu hỗ trợ đã đạt giới hạn tin nhắn tối đa.' });
    }

    const now = new Date().toISOString();
    const messageId = 'msg_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const senderName = cleanText(user.name || ticketRow.customer_name, LIMITS.maxNameLength).slice(0, LIMITS.maxNameLength);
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
    const bodyText = String(body.body ?? body.message ?? '').trim();
    if (bodyText.length < 2 || bodyText.length > LIMITS.maxMessageLength) {
      return reply.status(400).send({
        ok: false,
        error: 'Nội dung phản hồi phải từ 2 đến ' + LIMITS.maxMessageLength + ' ký tự.',
      });
    }

    const isInternal = Boolean(body.isInternal);
    let nextStatus = ticketRow.status;
    if (body.status !== undefined && body.status !== '') {
      const requestedStatus = String(body.status).trim().toLowerCase();
      if (!ALLOWED_STATUSES.has(requestedStatus)) {
        return reply.status(400).send({ ok: false, error: 'Trạng thái phiếu không hợp lệ.' });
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
    const adminName = cleanText(admin.name || 'Hỗ trợ cửa hàng', LIMITS.maxNameLength).slice(0, LIMITS.maxNameLength);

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

    const nextStatus = String(req.body?.status || '').trim().toLowerCase();
    if (!ALLOWED_STATUSES.has(nextStatus)) {
      return reply.status(400).send({ ok: false, error: 'Trạng thái phiếu không hợp lệ.' });
    }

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
