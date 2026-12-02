import type { Project } from '@templateforge/core';

export const ECOMMERCE_STOREFRONT_TEMPLATES = [
  'ecom.store_navbar',
  'ecom.hero_banner',
  'ecom.product_catalog',
  'ecom.product_detail',
  'ecom.cart_panel',
  'ecom.checkout_form',
  'ecom.order_history',
  'ecom.admin_orders',
  'ecom.coupon_bar',
  'ecom.product_reviews',
] as const;

export function isEcommerceStorefrontProject(usedTemplates: string[]): boolean {
  return usedTemplates.some((id) => id.startsWith('ecom.'));
}

export const POLICY_SLUGS = [
  'shipping',
  'returns',
  'payment',
  'privacy',
  'terms',
  'contact',
] as const;

export type PolicySlug = (typeof POLICY_SLUGS)[number];

export const TICKET_STATUSES = [
  'open',
  'in_progress',
  'waiting_customer',
  'resolved',
  'closed',
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const INVALID_TICKET_TRANSITION_CODE = 'INVALID_TICKET_TRANSITION' as const;

export const ALLOWED_TICKET_TRANSITIONS: Readonly<Record<TicketStatus, readonly TicketStatus[]>> = Object.freeze({
  open: Object.freeze(['in_progress', 'waiting_customer', 'resolved', 'closed'] as const),
  in_progress: Object.freeze(['waiting_customer', 'resolved', 'closed'] as const),
  waiting_customer: Object.freeze(['open', 'in_progress', 'resolved', 'closed'] as const),
  resolved: Object.freeze(['open', 'closed'] as const),
  closed: Object.freeze([] as const),
});

export const TERMINAL_TICKET_STATUSES = Object.freeze(['closed'] as const);

export type TicketTransitionResult =
  | {
      ok: true;
      from: TicketStatus;
      to: TicketStatus;
    }
  | {
      ok: false;
      status: 400 | 409;
      code: 'INVALID_TICKET_STATUS' | typeof INVALID_TICKET_TRANSITION_CODE;
      error: string;
      from?: string;
      to?: string;
      allowed?: TicketStatus[];
    };

export function normalizeTicketStatus(raw: unknown): TicketStatus | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ALLOWED_TICKET_TRANSITIONS, key)
    ? (key as TicketStatus)
    : null;
}

export function canTransitionTicketStatus(fromStatus: unknown, toStatus: unknown): boolean {
  const from = normalizeTicketStatus(fromStatus);
  const to = normalizeTicketStatus(toStatus);
  if (!from || !to) return false;
  return ALLOWED_TICKET_TRANSITIONS[from].includes(to);
}

export function validateTicketTransition(fromStatus: unknown, toStatus: unknown): TicketTransitionResult {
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
      error: `Không thể chuyển trạng thái phiếu từ "${from}" sang "${to}".`,
      from,
      to,
      allowed: [...allowed],
    };
  }
  return { ok: true, from, to };
}

export function sanitizeSupportText(raw: unknown): string {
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

export const TICKET_CATEGORIES = [
  'order',
  'shipping',
  'returns',
  'payment',
  'product',
  'other',
] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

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
  isSampleTemplate: true;
  disclaimer: string;
  lastUpdated: string;
  merchant: MerchantContactConfig;
  policies: StorePolicyItem[];
}

export const SUPPORT_LIMITS = {
  minSubjectLength: 3,
  maxSubjectLength: 140,
  minMessageLength: 2,
  maxMessageLength: 2000,
  minNameLength: 2,
  maxNameLength: 100,
  maxEmailLength: 160,
  maxOrderRefLength: 64,
  maxTicketsList: 50,
  maxMessagesPerTicket: 100,
  rateLimitWindowMs: 60_000,
  rateLimitMaxWrites: 5,
} as const;

export function buildDefaultStorePolicies(
  project: Pick<Project, 'name' | 'updatedAt'>,
): StorePoliciesConfig {
  const storeName = project.name?.trim() || 'Cửa hàng trực tuyến';
  const lastUpdated =
    typeof project.updatedAt === 'string' && project.updatedAt.length >= 10
      ? project.updatedAt.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  return {
    locale: 'vi-VN',
    isSampleTemplate: true,
    disclaimer:
      'Đây là bộ nội dung chính sách mẫu tham khảo dành cho cửa hàng mới khởi tạo, không phải tư vấn pháp lý hay xác nhận đạt chuẩn quy định. Chủ cửa hàng cần cập nhật thông tin liên hệ và điều khoản thực tế trước khi vận hành chính thức.',
    lastUpdated,
    merchant: {
      storeName,
      legalEntityName: `${storeName} (Điền tên hộ kinh doanh / doanh nghiệp thực tế)`,
      hotline: '1900 0000 (Cập nhật số điện thoại thực tế)',
      supportEmail: 'hotro@example.com',
      businessAddress: 'Cập nhật địa chỉ cửa hàng / kho hàng thực tế',
      supportHours: 'Thứ 2 - Thứ 7, 08:30 - 17:30 (giờ hành chính)',
      responseTarget: 'Phản hồi dự kiến trong giờ làm việc (mục tiêu nội bộ tham khảo)',
    },
    policies: [
      {
        slug: 'shipping',
        title: 'Chính sách giao hàng',
        shortTitle: 'Giao hàng',
        summary: 'Thông tin mẫu tham khảo về phạm vi giao nhận, phí vận chuyển và kiểm tra kiện hàng.',
        sections: [
          {
            heading: 'Phạm vi & thời gian giao hàng dự kiến',
            points: [
              'Cửa hàng tiếp nhận đơn đặt hàng trực tuyến và phối hợp cùng đơn vị vận chuyển phù hợp theo khu vực người nhận.',
              'Thời gian giao hàng dự kiến hiển thị tại bước đặt hàng mang tính tham khảo và phụ thuộc vào địa chỉ nhận, lịch làm việc của đơn vị vận chuyển cũng như tình trạng tồn kho thực tế.',
            ],
          },
          {
            heading: 'Phí vận chuyển & kiểm tra khi nhận hàng',
            points: [
              'Phí vận chuyển (hoặc mức miễn phí vận chuyển nếu có) được tính và hiển thị rõ ràng trước khi bạn bấm xác nhận đặt hàng.',
              'Khách hàng nên kiểm tra tình trạng bên ngoài gói hàng, đối chiếu mã đơn và giữ lại thông tin đơn hàng để thuận tiện liên hệ hỗ trợ khi cần.',
            ],
          },
        ],
      },
      {
        slug: 'returns',
        title: 'Chính sách đổi trả & hoàn tiền',
        shortTitle: 'Đổi trả',
        summary: 'Hướng dẫn mẫu tham khảo về điều kiện tiếp nhận yêu cầu đổi trả và xử lý hoàn tiền.',
        sections: [
          {
            heading: 'Điều kiện tiếp nhận yêu cầu đổi trả',
            points: [
              'Áp dụng tham khảo đối với sản phẩm giao nhầm mẫu, sai số lượng hoặc phát sinh hư hỏng do quá trình vận chuyển khi còn nguyên tem/bao bì ban đầu.',
              'Chủ cửa hàng có thể chỉnh sửa thời hạn đổi trả (ví dụ 7 ngày kể từ khi nhận hàng) và danh mục sản phẩm áp dụng trong tệp cấu hình chính sách.',
            ],
          },
          {
            heading: 'Quy trình gửi yêu cầu & hoàn tiền',
            points: [
              'Khách hàng gửi phiếu hỗ trợ kèm mã đơn hàng và mô tả tình trạng sản phẩm để bộ phận chăm sóc khách hàng kiểm tra.',
              'Thời gian xử lý hoàn tiền (nếu đủ điều kiện theo quy định của cửa hàng) phụ thuộc vào phương thức thanh toán ban đầu.',
            ],
          },
        ],
      },
      {
        slug: 'payment',
        title: 'Chính sách thanh toán',
        shortTitle: 'Thanh toán',
        summary: 'Thông tin mẫu tham khảo về các phương thức thanh toán hiển thị tại bước thanh toán.',
        sections: [
          {
            heading: 'Phương thức thanh toán khả dụng',
            points: [
              'Các phương thức thanh toán được hỗ trợ (như thanh toán khi nhận hàng COD, chuyển khoản hoặc thẻ) hiển thị trực tiếp trên màn hình thanh toán.',
              'Tổng tiền hàng, mã giảm giá hợp lệ, phí vận chuyển và thuế (nếu áp dụng) được tổng hợp minh bạch trước khi xác nhận đơn.',
            ],
          },
          {
            heading: 'Lưu ý an toàn giao dịch',
            points: [
              'Cửa hàng không yêu cầu khách hàng cung cấp mật khẩu đăng nhập hoặc mã OTP ngân hàng qua tin nhắn hỗ trợ.',
              'Vui lòng kiểm tra đúng thông tin người nhận và mã đơn hàng trước khi thực hiện thanh toán.',
            ],
          },
        ],
      },
      {
        slug: 'privacy',
        title: 'Chính sách bảo mật thông tin',
        shortTitle: 'Bảo mật',
        summary: 'Mô tả mẫu tham khảo về dữ liệu thu thập khi đặt hàng và cách liên hệ cập nhật thông tin.',
        sections: [
          {
            heading: 'Phạm vi và mục đích sử dụng thông tin',
            points: [
              'Thông tin cơ bản như họ tên, email, địa chỉ giao hàng và nội dung phiếu hỗ trợ được dùng để xử lý đơn hàng, tra cứu lịch sử và phản hồi yêu cầu của khách hàng.',
              'Ghi chú xử lý nội bộ của quản trị viên chỉ phục vụ vận hành trong hệ thống quản trị và không hiển thị ra giao diện khách hàng.',
            ],
          },
          {
            heading: 'Quyền cập nhật và liên hệ về dữ liệu',
            points: [
              'Khách hàng có thể liên hệ qua kênh hỗ trợ chính thức của cửa hàng để yêu cầu kiểm tra, cập nhật hoặc hỗ trợ xử lý thông tin liên hệ đã cung cấp.',
              'Chủ cửa hàng cần rà soát quy trình lưu trữ và thông báo bảo mật phù hợp với mô hình vận hành thực tế trước khi công bố chính thức.',
            ],
          },
        ],
      },
      {
        slug: 'terms',
        title: 'Điều khoản sử dụng',
        shortTitle: 'Điều khoản',
        summary: 'Quy định mẫu tham khảo khi truy cập cửa hàng, tạo tài khoản và đặt mua sản phẩm.',
        sections: [
          {
            heading: 'Sử dụng tài khoản và đặt hàng',
            points: [
              'Người dùng chịu trách nhiệm bảo mật thông tin đăng nhập tài khoản và cung cấp thông tin liên hệ chính xác để giao nhận đơn hàng.',
              'Đơn hàng phụ thuộc vào tình trạng tồn kho thực tế và xác nhận hợp lệ từ hệ thống cửa hàng tại thời điểm tiếp nhận.',
            ],
          },
          {
            heading: 'Lưu ý chỉnh sửa trước khi vận hành',
            points: [
              'Nội dung điều khoản này là mẫu khởi tạo để cửa hàng hoàn thiện thông tin pháp lý, xuất hóa đơn và điều kiện giao dịch thực tế của doanh nghiệp.',
            ],
          },
        ],
      },
      {
        slug: 'contact',
        title: 'Liên hệ & Cam kết phục vụ',
        shortTitle: 'Liên hệ & Cam kết',
        summary: 'Thông tin liên hệ mẫu và nguyên tắc tiếp nhận, phản hồi yêu cầu hỗ trợ khách hàng.',
        sections: [
          {
            heading: 'Kênh tiếp nhận hỗ trợ',
            points: [
              'Khách hàng có thể gửi phiếu hỗ trợ trực tuyến kèm mã đơn hàng hoặc liên hệ theo số điện thoại và email hiển thị trong mục thông tin cửa hàng.',
              'Khách hàng đã đăng nhập có thể theo dõi lại toàn bộ lịch sử phiếu hỗ trợ và trao đổi phản hồi trực tiếp trong cùng một hội thoại.',
            ],
          },
          {
            heading: 'Nguyên tắc phản hồi minh bạch (mẫu tham khảo)',
            points: [
              'Tiếp nhận yêu cầu theo thứ tự thời gian, phản hồi rõ ràng tình trạng xử lý hiện tại (Mở, Đang xử lý, Chờ khách hàng, Đã giải quyết, Đã đóng).',
              'Các mốc thời gian phản hồi là mục tiêu phục vụ tham khảo do chủ cửa hàng tự cấu hình, không phải cam kết bồi thường hoặc bảo đảm pháp lý mặc định.',
            ],
          },
        ],
      },
    ],
  };
}
