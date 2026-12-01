import type { Project } from '@templateforge/core';
import { buildDefaultStorePolicies, SUPPORT_LIMITS } from './supportContracts.js';

export function buildStorePoliciesDataModule(project: Project): string {
  const config = buildDefaultStorePolicies(project);
  return `/**
 * Editable Vietnamese store policy & merchant contact configuration.
 * Chủ cửa hàng có thể chỉnh sửa trực tiếp MERCHANT_CONTACT và STORE_POLICIES tại đây
 * (đồng bộ với server/policies.json khi dùng bản full-stack).
 */

export type PolicySlug = 'shipping' | 'returns' | 'payment' | 'privacy' | 'terms' | 'contact';

export type TicketStatus = 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';

export type TicketCategory = 'order' | 'shipping' | 'returns' | 'payment' | 'product' | 'other';

export interface MerchantContactConfig {
  storeName: string;
  legalEntityName: string;
  hotline: string;
  supportEmail: string;
  businessAddress: string;
  supportHours: string;
  responseTarget: string;
}

export interface StorePolicySection {
  heading: string;
  points: string[];
}

export interface StorePolicyItem {
  slug: PolicySlug;
  title: string;
  shortTitle: string;
  summary: string;
  sections: StorePolicySection[];
}

export interface StorePoliciesConfig {
  locale: 'vi-VN';
  isSampleTemplate: boolean;
  disclaimer: string;
  lastUpdated: string;
  merchant: MerchantContactConfig;
  policies: StorePolicyItem[];
}

export interface SupportTicketSummary {
  id: string;
  ticketCode: string;
  userId?: string | null;
  category: TicketCategory;
  orderRef: string;
  subject: string;
  status: TicketStatus;
  customerName: string;
  customerEmail: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: string;
  ticketId: string;
  senderRole: 'customer' | 'staff' | 'admin';
  senderName: string;
  body: string;
  isInternal: boolean;
  createdAt: string;
}

export interface SupportTicketDetail {
  ticket: SupportTicketSummary;
  messages: SupportMessage[];
}

export const MERCHANT_CONTACT: MerchantContactConfig = ${JSON.stringify(config.merchant, null, 2)};

export const STORE_POLICIES: StorePoliciesConfig = ${JSON.stringify(config, null, 2)};
`;
}

export const SUPPORT_CENTER_TSX = String.raw`import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useRuntime } from '../runtime/AppRuntime';
import {
  PolicySlug,
  STORE_POLICIES,
  StorePoliciesConfig,
  SupportTicketDetail,
  SupportTicketSummary,
  TicketCategory,
  TicketStatus,
} from '../data/storePolicies';

const CATEGORY_LABELS: Record<TicketCategory, string> = {
  order: 'Đơn hàng',
  shipping: 'Giao hàng',
  returns: 'Đổi trả & Hoàn tiền',
  payment: 'Thanh toán',
  product: 'Sản phẩm',
  other: 'Vấn đề khác',
};

const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Mở',
  in_progress: 'Đang xử lý',
  waiting_customer: 'Chờ khách phản hồi',
  resolved: 'Đã giải quyết',
  closed: 'Đã đóng',
};

const MAX_SUBJECT = ${SUPPORT_LIMITS.maxSubjectLength};
const MAX_MESSAGE = ${SUPPORT_LIMITS.maxMessageLength};
const MAX_NAME = ${SUPPORT_LIMITS.maxNameLength};
const MAX_EMAIL = ${SUPPORT_LIMITS.maxEmailLength};
const MAX_ORDER_REF = ${SUPPORT_LIMITS.maxOrderRefLength};

function readToken(storageKey: string): string | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function readInitialHashIntent(): { open: boolean; tab: 'policies' | 'support' | 'admin'; slug?: PolicySlug } | null {
  try {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash.replace(/^#/, '').toLowerCase();
    if (!hash) return null;
    if (hash === 'support') return { open: true, tab: 'support' };
    if (hash === 'policies' || hash === 'help-policies') return { open: true, tab: 'policies' };
    if (hash.startsWith('policy-')) {
      const slug = hash.slice(7) as PolicySlug;
      return { open: true, tab: 'policies', slug };
    }
    return null;
  } catch {
    return null;
  }
}

function statusBadgeClass(status: TicketStatus): string {
  if (status === 'open') return 'bg-blue-500/15 text-blue-600 border-blue-500/30';
  if (status === 'in_progress') return 'bg-amber-500/15 text-amber-600 border-amber-500/30';
  if (status === 'waiting_customer') return 'bg-purple-500/15 text-purple-600 border-purple-500/30';
  if (status === 'resolved') return 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30';
  return 'bg-slate-500/15 text-slate-500 border-slate-500/30';
}

export const SupportCenter: React.FC = () => {
  const runtime = useRuntime();
  const baseId = useId();
  const panelId = baseId + '-panel';
  const tokenStorageKey = 'tf_app_' + runtime.project.id + '_token';

  const [policiesConfig, setPoliciesConfig] = useState<StorePoliciesConfig>(STORE_POLICIES);
  const [supportAvailable, setSupportAvailable] = useState<boolean>(false);
  const [panelOpen, setPanelOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'policies' | 'support' | 'admin'>('policies');
  const [selectedSlug, setSelectedSlug] = useState<PolicySlug>('shipping');

  // Ticket creation form state
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [category, setCategory] = useState<TicketCategory>('order');
  const [orderRef, setOrderRef] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Customer tickets state
  const [myTickets, setMyTickets] = useState<SupportTicketSummary[]>([]);
  const [myLoading, setMyLoading] = useState(false);
  const [myDetail, setMyDetail] = useState<SupportTicketDetail | null>(null);
  const [customerReply, setCustomerReply] = useState('');
  const [customerReplyBusy, setCustomerReplyBusy] = useState(false);
  const [customerReplyError, setCustomerReplyError] = useState<string | null>(null);

  // Admin inbox state
  const [adminTickets, setAdminTickets] = useState<SupportTicketSummary[]>([]);
  const [adminCounts, setAdminCounts] = useState<Record<string, number>>({});
  const [adminStatusFilter, setAdminStatusFilter] = useState<string>('all');
  const [adminSearch, setAdminSearch] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminDetail, setAdminDetail] = useState<SupportTicketDetail | null>(null);
  const [adminReply, setAdminReply] = useState('');
  const [adminInternal, setAdminInternal] = useState(false);
  const [adminActionBusy, setAdminActionBusy] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  const isAdmin = runtime.currentUser?.role === 'admin';
  const isCinematic = runtime.project.presentation === 'cinematic';
  const isDark = runtime.project.theme.mode === 'dark' || isCinematic;

  const accountPage = useMemo(
    () =>
      runtime.project.pages.find(
        (p) => p.name.toLowerCase().includes('account') || p.slug.toLowerCase().includes('account'),
      ),
    [runtime.project.pages],
  );

  // Probe full-stack support API & load live editable server/policies.json when available
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    async function probePolicies() {
      try {
        const res = await fetch('/api/policies', { signal: controller.signal });
        if (!res.ok) return;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) return;
        const data = (await res.json()) as Partial<StorePoliciesConfig> & { ok?: boolean };
        if (!active) return;
        if (data?.ok && Array.isArray(data.policies) && data.policies.length > 0 && data.merchant) {
          setPoliciesConfig({
            locale: 'vi-VN',
            isSampleTemplate: data.isSampleTemplate !== false,
            disclaimer: data.disclaimer || STORE_POLICIES.disclaimer,
            lastUpdated: data.lastUpdated || STORE_POLICIES.lastUpdated,
            merchant: data.merchant,
            policies: data.policies,
          });
          setSupportAvailable(true);
        }
      } catch {
        // Static export or offline fallback: keep bundled STORE_POLICIES visible
      }
    }
    void probePolicies();

    const intent = readInitialHashIntent();
    if (intent) {
      setPanelOpen(intent.open);
      setActiveTab(intent.tab);
      if (intent.slug) setSelectedSlug(intent.slug);
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Close expanded drawer on Escape
  useEffect(() => {
    if (!panelOpen || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen]);

  const loadCustomerTickets = useCallback(async () => {
    if (!supportAvailable || !runtime.currentUser) {
      setMyTickets([]);
      setMyDetail(null);
      return;
    }
    const token = readToken(tokenStorageKey);
    if (!token) return;
    setMyLoading(true);
    try {
      const res = await fetch('/api/support/tickets', {
        headers: { Authorization: 'Bearer ' + token },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; tickets?: SupportTicketSummary[] };
      if (data.ok && Array.isArray(data.tickets)) {
        setMyTickets(data.tickets);
      }
    } catch {
      // ignore transient network failure
    } finally {
      setMyLoading(false);
    }
  }, [runtime.currentUser, supportAvailable, tokenStorageKey]);

  const openCustomerTicketDetail = useCallback(
    async (ticketId: string) => {
      const token = readToken(tokenStorageKey);
      if (!token) return;
      setCustomerReplyError(null);
      try {
        const res = await fetch('/api/support/tickets/' + encodeURIComponent(ticketId), {
          headers: { Authorization: 'Bearer ' + token },
        });
        const data = (await res.json()) as { ok?: boolean; error?: string } & Partial<SupportTicketDetail>;
        if (!res.ok || !data.ok || !data.ticket) {
          setCustomerReplyError(data.error || 'Không thể tải chi tiết phiếu hỗ trợ.');
          return;
        }
        setMyDetail({ ticket: data.ticket, messages: data.messages || [] });
      } catch {
        setCustomerReplyError('Không thể kết nối máy chủ hỗ trợ.');
      }
    },
    [tokenStorageKey],
  );

  const loadAdminTickets = useCallback(async () => {
    if (!supportAvailable || !isAdmin) {
      setAdminTickets([]);
      setAdminDetail(null);
      return;
    }
    const token = readToken(tokenStorageKey);
    if (!token) return;
    setAdminLoading(true);
    setAdminError(null);
    try {
      const params = new URLSearchParams();
      if (adminStatusFilter && adminStatusFilter !== 'all') params.set('status', adminStatusFilter);
      if (adminSearch.trim()) params.set('search', adminSearch.trim());
      const res = await fetch('/api/admin/support/tickets?' + params.toString(), {
        headers: { Authorization: 'Bearer ' + token },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tickets?: SupportTicketSummary[];
        counts?: Record<string, number>;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAdminError(data.error || 'Không thể tải hộp thư hỗ trợ.');
        return;
      }
      setAdminTickets(data.tickets || []);
      setAdminCounts(data.counts || {});
    } catch {
      setAdminError('Không thể kết nối máy chủ quản trị hỗ trợ.');
    } finally {
      setAdminLoading(false);
    }
  }, [adminSearch, adminStatusFilter, isAdmin, supportAvailable, tokenStorageKey]);

  const openAdminTicketDetail = useCallback(
    async (ticketId: string) => {
      const token = readToken(tokenStorageKey);
      if (!token) return;
      setAdminError(null);
      try {
        const res = await fetch('/api/admin/support/tickets/' + encodeURIComponent(ticketId), {
          headers: { Authorization: 'Bearer ' + token },
        });
        const data = (await res.json()) as { ok?: boolean; error?: string } & Partial<SupportTicketDetail>;
        if (!res.ok || !data.ok || !data.ticket) {
          setAdminError(data.error || 'Không thể tải chi tiết phiếu hỗ trợ.');
          return;
        }
        setAdminDetail({ ticket: data.ticket, messages: data.messages || [] });
      } catch {
        setAdminError('Không thể kết nối máy chủ quản trị.');
      }
    },
    [tokenStorageKey],
  );

  useEffect(() => {
    void loadCustomerTickets();
  }, [loadCustomerTickets]);

  useEffect(() => {
    if (isAdmin && panelOpen && activeTab === 'admin') {
      void loadAdminTickets();
    } else if (!isAdmin && activeTab === 'admin') {
      setActiveTab('policies');
      setAdminTickets([]);
      setAdminDetail(null);
    }
  }, [activeTab, isAdmin, loadAdminTickets, panelOpen]);

  const handleOpenPolicy = (slug: PolicySlug) => {
    setSelectedSlug(slug);
    setActiveTab('policies');
    setPanelOpen(true);
  };

  const handleCreateTicket = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (formBusy) return;
    setFormError(null);
    setFormSuccess(null);
    if (!supportAvailable) {
      setFormError('Chức năng gửi phiếu trực tuyến chỉ khả dụng khi chạy bản Full-Stack có máy chủ.');
      return;
    }
    const token = readToken(tokenStorageKey);
    setFormBusy(true);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({
          customerName: runtime.currentUser ? runtime.currentUser.name : guestName,
          customerEmail: runtime.currentUser ? runtime.currentUser.email : guestEmail,
          category,
          orderRef,
          subject,
          message,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        ticket?: SupportTicketSummary;
      };
      if (!res.ok || !data.ok || !data.ticket) {
        setFormError(data.error || 'Không thể gửi yêu cầu hỗ trợ.');
        return;
      }
      setSubject('');
      setMessage('');
      setOrderRef('');
      if (!runtime.currentUser) {
        setGuestName('');
        setGuestEmail('');
      }
      setFormSuccess('Đã tiếp nhận yêu cầu ' + data.ticket.ticketCode + '. Cửa hàng sẽ phản hồi sớm nhất.');
      runtime.showNotification('Đã gửi yêu cầu hỗ trợ ' + data.ticket.ticketCode, 'success');
      if (runtime.currentUser) {
        await loadCustomerTickets();
        await openCustomerTicketDetail(data.ticket.id);
      }
    } catch {
      setFormError('Không thể kết nối tới máy chủ hỗ trợ.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleCustomerReply = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!myDetail || customerReplyBusy) return;
    const token = readToken(tokenStorageKey);
    if (!token) return;
    setCustomerReplyError(null);
    setCustomerReplyBusy(true);
    try {
      const res = await fetch(
        '/api/support/tickets/' + encodeURIComponent(myDetail.ticket.id) + '/messages',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token,
          },
          body: JSON.stringify({ body: customerReply }),
        },
      );
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setCustomerReplyError(data.error || 'Không thể gửi phản hồi.');
        return;
      }
      setCustomerReply('');
      await loadCustomerTickets();
      await openCustomerTicketDetail(myDetail.ticket.id);
    } catch {
      setCustomerReplyError('Không thể kết nối máy chủ hỗ trợ.');
    } finally {
      setCustomerReplyBusy(false);
    }
  };

  const handleAdminReply = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!adminDetail || adminActionBusy) return;
    const token = readToken(tokenStorageKey);
    if (!token) return;
    setAdminError(null);
    setAdminActionBusy(true);
    try {
      const res = await fetch(
        '/api/admin/support/tickets/' + encodeURIComponent(adminDetail.ticket.id) + '/messages',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token,
          },
          body: JSON.stringify({ body: adminReply, isInternal: adminInternal }),
        },
      );
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setAdminError(data.error || 'Không thể gửi phản hồi quản trị.');
        return;
      }
      setAdminReply('');
      setAdminInternal(false);
      await loadAdminTickets();
      await openAdminTicketDetail(adminDetail.ticket.id);
    } catch {
      setAdminError('Không thể kết nối máy chủ quản trị.');
    } finally {
      setAdminActionBusy(false);
    }
  };

  const handleAdminStatusChange = async (ticketId: string, status: TicketStatus) => {
    const token = readToken(tokenStorageKey);
    if (!token || adminActionBusy) return;
    setAdminError(null);
    setAdminActionBusy(true);
    try {
      const res = await fetch('/api/admin/support/tickets/' + encodeURIComponent(ticketId) + '/status', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setAdminError(data.error || 'Không thể cập nhật trạng thái.');
        return;
      }
      await loadAdminTickets();
      await openAdminTicketDetail(ticketId);
    } catch {
      setAdminError('Không thể cập nhật trạng thái phiếu hỗ trợ.');
    } finally {
      setAdminActionBusy(false);
    }
  };

  const activePolicy =
    policiesConfig.policies.find((p) => p.slug === selectedSlug) ?? policiesConfig.policies[0];

  const surfaceStyle: React.CSSProperties = isDark
    ? { backgroundColor: 'rgba(17, 27, 41, 0.92)', color: '#f4efe8', borderColor: 'rgba(210, 227, 255, 0.22)' }
    : {
        backgroundColor: runtime.project.theme.surfaceColor,
        color: runtime.project.theme.textColor,
        borderRadius: runtime.project.theme.borderRadius + 'px',
      };

  const cardClass = isDark
    ? 'border border-slate-400/25 bg-slate-900/50 rounded-xl p-3 text-left transition hover:border-slate-300/50'
    : 'border border-slate-200/80 bg-slate-500/5 rounded-xl p-3 text-left transition hover:border-slate-400';

  const inputClass = isDark
    ? 'w-full px-3 py-2 rounded-lg border border-slate-500/40 bg-slate-950/60 text-sm text-white placeholder:text-slate-400'
    : 'w-full px-3 py-2 rounded-lg border border-slate-300/80 bg-transparent text-sm';

  return (
    <footer
      id="help-policies"
      aria-label="Hỗ trợ và Chính sách cửa hàng"
      style={surfaceStyle}
      className="tf-support-footer mt-4 w-full border border-slate-200/70 rounded-xl p-4 sm:p-5 shadow-sm flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Hỗ trợ &amp; Chính sách — {policiesConfig.merchant.storeName}</h2>
          <p className="text-xs opacity-75">
            Tra cứu quy định mua sắm mẫu và gửi yêu cầu chăm sóc khách hàng.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="support-center-toggle"
            aria-expanded={panelOpen}
            aria-controls={panelId}
            onClick={() => setPanelOpen((prev) => !prev)}
            style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold"
          >
            {panelOpen ? 'Thu gọn Hỗ trợ & Chính sách' : 'Hỗ trợ & Chính sách'}
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('support');
              setPanelOpen(true);
            }}
            className="px-3 py-2 rounded-lg border text-xs font-medium"
          >
            Gửi yêu cầu hỗ trợ
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('admin');
                setPanelOpen(true);
              }}
              className="px-3 py-2 rounded-lg border text-xs font-semibold"
            >
              Hộp thư Admin
            </button>
          )}
        </div>
      </div>

      {/* Visible initial overview of all 6 Vietnamese sample policies */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5" aria-label="Danh mục chính sách cửa hàng">
        {policiesConfig.policies.map((policy) => (
          <button
            key={policy.slug}
            type="button"
            onClick={() => handleOpenPolicy(policy.slug)}
            aria-label={'Xem chi tiết ' + policy.title}
            className={cardClass + ' flex flex-col justify-between gap-1.5'}
          >
            <div>
              <h3 className="text-xs font-bold">{policy.title}</h3>
              <p className="text-xs opacity-75 mt-1 leading-relaxed">{policy.summary}</p>
            </div>
            <span className="text-[11px] font-semibold underline opacity-85">Xem chi tiết</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-80 border-t border-slate-400/25 pt-3">
        <div>
          Hotline: <strong>{policiesConfig.merchant.hotline}</strong> · Email:{' '}
          <strong>{policiesConfig.merchant.supportEmail}</strong> · {policiesConfig.merchant.supportHours}
        </div>
        <div>Cập nhật mẫu: {policiesConfig.lastUpdated}</div>
      </div>
      <p className="text-[11px] opacity-70 leading-relaxed">{policiesConfig.disclaimer}</p>

      {panelOpen && (
        <section
          id={panelId}
          role="region"
          aria-label="Trung tâm Hỗ trợ và Chính sách"
          className="border-t border-slate-400/30 pt-4 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Chức năng hỗ trợ" className="flex flex-wrap gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'policies'}
                onClick={() => setActiveTab('policies')}
                style={
                  activeTab === 'policies'
                    ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }
                    : undefined
                }
                className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
              >
                Chính sách cửa hàng
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'support'}
                onClick={() => setActiveTab('support')}
                style={
                  activeTab === 'support'
                    ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }
                    : undefined
                }
                className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
              >
                Hỗ trợ khách hàng
              </button>
              {isAdmin && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'admin'}
                  onClick={() => setActiveTab('admin')}
                  style={
                    activeTab === 'admin'
                      ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }
                      : undefined
                  }
                  className="px-3 py-1.5 rounded-lg border text-xs font-semibold"
                >
                  Hộp thư Admin
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              className="px-2.5 py-1 rounded border text-xs"
            >
              Đóng
            </button>
          </div>

          {activeTab === 'policies' && activePolicy && (
            <div role="tabpanel" className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5" aria-label="Chọn mục chính sách">
                {policiesConfig.policies.map((p) => (
                  <button
                    key={p.slug}
                    type="button"
                    aria-pressed={p.slug === activePolicy.slug}
                    onClick={() => setSelectedSlug(p.slug)}
                    style={
                      p.slug === activePolicy.slug
                        ? { backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }
                        : undefined
                    }
                    className="px-3 py-1 rounded-full border text-xs font-medium"
                  >
                    {p.shortTitle}
                  </button>
                ))}
              </div>

              <article className="border border-slate-400/25 rounded-xl p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold">{activePolicy.title}</h3>
                  {policiesConfig.isSampleTemplate && (
                    <span className="px-2 py-0.5 rounded-full border text-[11px] font-medium">
                      Mẫu tham khảo — có thể chỉnh sửa
                    </span>
                  )}
                </div>
                <p className="text-xs opacity-85">{activePolicy.summary}</p>
                {activePolicy.sections.map((sec) => (
                  <div key={sec.heading} className="flex flex-col gap-1.5">
                    <h4 className="text-sm font-semibold">{sec.heading}</h4>
                    <ul className="list-disc pl-5 text-xs space-y-1 opacity-90">
                      {sec.points.map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="border-t border-slate-400/20 pt-3 text-xs space-y-1 opacity-85">
                  <div>
                    <strong>Đơn vị vận hành:</strong> {policiesConfig.merchant.legalEntityName}
                  </div>
                  <div>
                    <strong>Địa chỉ:</strong> {policiesConfig.merchant.businessAddress}
                  </div>
                  <div>
                    <strong>Mục tiêu phản hồi:</strong> {policiesConfig.merchant.responseTarget}
                  </div>
                </div>
              </article>
            </div>
          )}

          {activeTab === 'support' && (
            <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {!supportAvailable ? (
                <div className="lg:col-span-2 border border-dashed border-slate-400/40 rounded-xl p-5 flex flex-col gap-2 text-xs">
                  <div className="text-sm font-bold">Hỗ trợ trực tuyến chưa khả dụng ở chế độ tĩnh</div>
                  <p className="opacity-85 leading-relaxed">
                    Phiên bản xuất tĩnh (hoặc khi ngoại tuyến) không có máy chủ SQLite để lưu phiếu hỗ trợ. Vui lòng
                    chạy bản Full-Stack (<code>npm run start:fullstack</code>) hoặc liên hệ trực tiếp cửa hàng qua thông
                    tin bên dưới:
                  </p>
                  <div className="pt-1 space-y-1">
                    <div>
                      Hotline: <strong>{policiesConfig.merchant.hotline}</strong>
                    </div>
                    <div>
                      Email: <strong>{policiesConfig.merchant.supportEmail}</strong>
                    </div>
                    <div>
                      Giờ làm việc: <strong>{policiesConfig.merchant.supportHours}</strong>
                    </div>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => handleOpenPolicy('contact')}
                      className="mt-2 px-3 py-1.5 rounded-lg border text-xs font-semibold"
                    >
                      Xem chính sách Liên hệ &amp; Cam kết
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <form
                    onSubmit={handleCreateTicket}
                    className="border border-slate-400/25 rounded-xl p-4 flex flex-col gap-3"
                  >
                    <h3 className="text-sm font-bold">Gửi yêu cầu hỗ trợ mới</h3>
                    {runtime.currentUser ? (
                      <div className="text-xs px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                        Đang gửi với tài khoản: <strong>{runtime.currentUser.name}</strong> (
                        {runtime.currentUser.email})
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label htmlFor={baseId + '-name'} className="flex flex-col gap-1 text-xs">
                          <span>Họ và tên *</span>
                          <input
                            id={baseId + '-name'}
                            type="text"
                            required
                            minLength={2}
                            maxLength={MAX_NAME}
                            value={guestName}
                            onChange={(e) => setGuestName(e.target.value)}
                            placeholder="Nguyễn Văn A"
                            className={inputClass}
                          />
                        </label>
                        <label htmlFor={baseId + '-email'} className="flex flex-col gap-1 text-xs">
                          <span>Email liên hệ *</span>
                          <input
                            id={baseId + '-email'}
                            type="email"
                            required
                            maxLength={MAX_EMAIL}
                            value={guestEmail}
                            onChange={(e) => setGuestEmail(e.target.value)}
                            placeholder="khachhang@example.com"
                            className={inputClass}
                          />
                        </label>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label htmlFor={baseId + '-cat'} className="flex flex-col gap-1 text-xs">
                        <span>Chủ đề hỗ trợ *</span>
                        <select
                          id={baseId + '-cat'}
                          value={category}
                          onChange={(e) => setCategory(e.target.value as TicketCategory)}
                          className={inputClass}
                        >
                          {(Object.keys(CATEGORY_LABELS) as TicketCategory[]).map((catKey) => (
                            <option key={catKey} value={catKey}>
                              {CATEGORY_LABELS[catKey]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label htmlFor={baseId + '-order'} className="flex flex-col gap-1 text-xs">
                        <span>Mã đơn hàng (nếu có)</span>
                        <input
                          id={baseId + '-order'}
                          type="text"
                          maxLength={MAX_ORDER_REF}
                          value={orderRef}
                          onChange={(e) => setOrderRef(e.target.value)}
                          placeholder="VD: ORD-1001"
                          className={inputClass}
                        />
                      </label>
                    </div>

                    <label htmlFor={baseId + '-subj'} className="flex flex-col gap-1 text-xs">
                      <span>Tiêu đề yêu cầu *</span>
                      <input
                        id={baseId + '-subj'}
                        type="text"
                        required
                        minLength={3}
                        maxLength={MAX_SUBJECT}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="Tóm tắt ngắn gọn vấn đề cần hỗ trợ"
                        className={inputClass}
                      />
                    </label>

                    <label htmlFor={baseId + '-msg'} className="flex flex-col gap-1 text-xs">
                      <span className="flex justify-between">
                        <span>Nội dung chi tiết *</span>
                        <span className="opacity-70">
                          {message.length}/{MAX_MESSAGE}
                        </span>
                      </span>
                      <textarea
                        id={baseId + '-msg'}
                        required
                        rows={4}
                        minLength={2}
                        maxLength={MAX_MESSAGE}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Mô tả chi tiết tình trạng đơn hàng hoặc câu hỏi của bạn..."
                        className={inputClass}
                      />
                    </label>

                    {formError && (
                      <p role="alert" className="text-xs text-red-500 font-medium">
                        {formError}
                      </p>
                    )}
                    {formSuccess && (
                      <p role="status" className="text-xs text-emerald-500 font-medium">
                        {formSuccess}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={formBusy}
                      style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                      className="px-4 py-2 rounded-lg text-xs font-semibold w-fit disabled:opacity-50"
                    >
                      {formBusy ? 'Đang gửi...' : 'Gửi yêu cầu hỗ trợ'}
                    </button>
                  </form>

                  <div className="border border-slate-400/25 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">Lịch sử hỗ trợ của bạn</h3>
                      {runtime.currentUser && (
                        <button
                          type="button"
                          onClick={() => void loadCustomerTickets()}
                          className="px-2.5 py-1 rounded border text-xs"
                        >
                          Làm mới
                        </button>
                      )}
                    </div>

                    {!runtime.currentUser ? (
                      <div className="border border-dashed border-slate-400/40 rounded-lg p-4 text-xs flex flex-col gap-2">
                        <p className="opacity-85">
                          Đăng nhập bằng tài khoản khách hàng để xem lại danh sách phiếu hỗ trợ đã gửi và trao đổi
                          trực tiếp với cửa hàng.
                        </p>
                        {accountPage && (
                          <button
                            type="button"
                            onClick={() => runtime.navigate(accountPage.id)}
                            style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold w-fit"
                          >
                            Đi tới trang Tài khoản
                          </button>
                        )}
                      </div>
                    ) : myLoading ? (
                      <p className="text-xs opacity-75">Đang tải danh sách phiếu hỗ trợ...</p>
                    ) : myTickets.length === 0 ? (
                      <div className="border border-dashed border-slate-400/40 rounded-lg p-4 text-xs opacity-80">
                        Bạn chưa có yêu cầu hỗ trợ nào. Hãy sử dụng biểu mẫu bên cạnh khi cần giúp đỡ.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {myTickets.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => void openCustomerTicketDetail(t.id)}
                            className={
                              cardClass +
                              (myDetail?.ticket.id === t.id ? ' ring-1 ring-blue-500' : '')
                            }
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold">{t.ticketCode}</span>
                              <span
                                className={
                                  'px-2 py-0.5 rounded-full border text-[11px] font-medium ' +
                                  statusBadgeClass(t.status)
                                }
                              >
                                {STATUS_LABELS[t.status] || t.status}
                              </span>
                            </div>
                            <div className="text-xs font-semibold mt-1">{t.subject}</div>
                            <div className="text-[11px] opacity-70 mt-0.5">
                              {CATEGORY_LABELS[t.category] || t.category} · {t.messageCount} tin nhắn
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {myDetail && (
                      <div className="border-t border-slate-400/25 pt-3 flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-bold">
                            {myDetail.ticket.ticketCode} — {myDetail.ticket.subject}
                          </div>
                          <span className="text-[11px] opacity-75">
                            {STATUS_LABELS[myDetail.ticket.status]}
                          </span>
                        </div>
                        <div className="flex flex-col gap-2 max-h-60 overflow-y-auto pr-1">
                          {myDetail.messages.map((m) => (
                            <div
                              key={m.id}
                              className="rounded-lg border border-slate-400/25 p-2.5 text-xs flex flex-col gap-1"
                            >
                              <div className="flex justify-between text-[11px] opacity-75">
                                <strong>{m.senderName}</strong>
                                <span>{m.createdAt.slice(0, 16).replace('T', ' ')}</span>
                              </div>
                              <p className="whitespace-pre-wrap">{m.body}</p>
                            </div>
                          ))}
                        </div>
                        {myDetail.ticket.status === 'closed' ? (
                          <p className="text-xs opacity-75">
                            Phiếu hỗ trợ này đã được đóng. Nếu cần hỗ trợ thêm, vui lòng tạo yêu cầu mới.
                          </p>
                        ) : (
                          <form onSubmit={handleCustomerReply} className="flex flex-col gap-2">
                            <label htmlFor={baseId + '-creply'} className="text-xs font-medium">
                              Gửi thêm phản hồi
                            </label>
                            <textarea
                              id={baseId + '-creply'}
                              required
                              rows={2}
                              minLength={2}
                              maxLength={MAX_MESSAGE}
                              value={customerReply}
                              onChange={(e) => setCustomerReply(e.target.value)}
                              placeholder="Nhập phản hồi cho cửa hàng..."
                              className={inputClass}
                            />
                            {customerReplyError && (
                              <p role="alert" className="text-xs text-red-500">
                                {customerReplyError}
                              </p>
                            )}
                            <button
                              type="submit"
                              disabled={customerReplyBusy}
                              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold w-fit disabled:opacity-50"
                            >
                              {customerReplyBusy ? 'Đang gửi...' : 'Gửi phản hồi'}
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'admin' && isAdmin && (
            <div role="tabpanel" className="flex flex-col gap-3">
              {!supportAvailable ? (
                <div className="border border-dashed border-slate-400/40 rounded-xl p-4 text-xs opacity-80">
                  Hộp thư quản trị hỗ trợ chỉ hoạt động khi kết nối máy chủ Full-Stack SQLite.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2 items-center">
                      <label htmlFor={baseId + '-afilt'} className="sr-only">
                        Lọc trạng thái phiếu hỗ trợ
                      </label>
                      <select
                        id={baseId + '-afilt'}
                        value={adminStatusFilter}
                        onChange={(e) => setAdminStatusFilter(e.target.value)}
                        className="px-3 py-1.5 rounded-lg border text-xs bg-transparent"
                      >
                        <option value="all">Tất cả ({adminCounts.total ?? 0})</option>
                        {(Object.keys(STATUS_LABELS) as TicketStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {STATUS_LABELS[st]} ({adminCounts[st] ?? 0})
                          </option>
                        ))}
                      </select>
                      <label htmlFor={baseId + '-asearch'} className="sr-only">
                        Tìm kiếm phiếu hỗ trợ
                      </label>
                      <input
                        id={baseId + '-asearch'}
                        type="search"
                        value={adminSearch}
                        onChange={(e) => setAdminSearch(e.target.value)}
                        placeholder="Tìm mã phiếu, email, tiêu đề..."
                        className="px-3 py-1.5 rounded-lg border text-xs bg-transparent min-w-[210px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadAdminTickets()}
                      className="px-3 py-1.5 rounded-lg border text-xs font-medium"
                    >
                      Tải lại hộp thư
                    </button>
                  </div>

                  {adminError && (
                    <p role="alert" className="text-xs text-red-500 font-medium">
                      {adminError}
                    </p>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="flex flex-col gap-2">
                      {adminLoading ? (
                        <p className="text-xs opacity-75">Đang tải danh sách phiếu...</p>
                      ) : adminTickets.length === 0 ? (
                        <div className="border border-dashed border-slate-400/40 rounded-xl p-4 text-xs opacity-80">
                          Không có phiếu hỗ trợ nào phù hợp bộ lọc hiện tại.
                        </div>
                      ) : (
                        adminTickets.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => void openAdminTicketDetail(t.id)}
                            className={
                              cardClass +
                              (adminDetail?.ticket.id === t.id ? ' ring-1 ring-blue-500' : '')
                            }
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold">{t.ticketCode}</span>
                              <span
                                className={
                                  'px-2 py-0.5 rounded-full border text-[11px] font-medium ' +
                                  statusBadgeClass(t.status)
                                }
                              >
                                {STATUS_LABELS[t.status] || t.status}
                              </span>
                            </div>
                            <div className="text-xs font-semibold mt-1">{t.subject}</div>
                            <div className="text-[11px] opacity-75 mt-0.5">
                              {t.customerName} ({t.customerEmail}) · {t.messageCount} tin nhắn
                            </div>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="border border-slate-400/25 rounded-xl p-4 flex flex-col gap-3">
                      {!adminDetail ? (
                        <div className="text-xs opacity-75">
                          Chọn một phiếu hỗ trợ ở danh sách bên trái để xem hội thoại, cập nhật trạng thái hoặc ghi chú
                          nội bộ.
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-400/20 pb-2">
                            <div>
                              <div className="text-xs font-bold">
                                {adminDetail.ticket.ticketCode} — {adminDetail.ticket.subject}
                              </div>
                              <div className="text-[11px] opacity-75">
                                Khách: {adminDetail.ticket.customerName} ({adminDetail.ticket.customerEmail})
                                {adminDetail.ticket.orderRef ? ' · Đơn: ' + adminDetail.ticket.orderRef : ''}
                              </div>
                            </div>
                            <label htmlFor={baseId + '-astatus'} className="flex items-center gap-1.5 text-xs">
                              <span>Trạng thái</span>
                              <select
                                id={baseId + '-astatus'}
                                value={adminDetail.ticket.status}
                                disabled={adminActionBusy}
                                onChange={(e) =>
                                  void handleAdminStatusChange(
                                    adminDetail.ticket.id,
                                    e.target.value as TicketStatus,
                                  )
                                }
                                className="px-2 py-1 rounded border text-xs bg-transparent"
                              >
                                {(Object.keys(STATUS_LABELS) as TicketStatus[]).map((st) => (
                                  <option key={st} value={st}>
                                    {STATUS_LABELS[st]}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
                            {adminDetail.messages.map((m) => (
                              <div
                                key={m.id}
                                className={
                                  'rounded-lg border p-2.5 text-xs flex flex-col gap-1 ' +
                                  (m.isInternal
                                    ? 'border-amber-500/40 bg-amber-500/10'
                                    : 'border-slate-400/25')
                                }
                              >
                                <div className="flex justify-between text-[11px] opacity-80">
                                  <span>
                                    <strong>{m.senderName}</strong>
                                    {m.isInternal && (
                                      <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-600 font-semibold">
                                        Ghi chú nội bộ
                                      </span>
                                    )}
                                  </span>
                                  <span>{m.createdAt.slice(0, 16).replace('T', ' ')}</span>
                                </div>
                                <p className="whitespace-pre-wrap">{m.body}</p>
                              </div>
                            ))}
                          </div>

                          <form onSubmit={handleAdminReply} className="flex flex-col gap-2">
                            <label htmlFor={baseId + '-areply'} className="text-xs font-medium">
                              Phản hồi khách hàng hoặc thêm ghi chú nội bộ
                            </label>
                            <textarea
                              id={baseId + '-areply'}
                              required
                              rows={3}
                              minLength={2}
                              maxLength={MAX_MESSAGE}
                              value={adminReply}
                              onChange={(e) => setAdminReply(e.target.value)}
                              placeholder="Nhập nội dung phản hồi..."
                              className={inputClass}
                            />
                            <label className="inline-flex items-center gap-2 text-xs">
                              <input
                                type="checkbox"
                                checked={adminInternal}
                                onChange={(e) => setAdminInternal(e.target.checked)}
                              />
                              <span>Ghi chú nội bộ (ẩn với khách hàng)</span>
                            </label>
                            <button
                              type="submit"
                              disabled={adminActionBusy}
                              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold w-fit disabled:opacity-50"
                            >
                              {adminActionBusy
                                ? 'Đang lưu...'
                                : adminInternal
                                  ? 'Lưu ghi chú nội bộ'
                                  : 'Gửi phản hồi khách hàng'}
                            </button>
                          </form>
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </footer>
  );
};
`;
