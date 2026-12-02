import { Project, stripSecrets } from '@templateforge/core';
import { collectUsedTemplateIds } from '../generate.js';
import { isEcommerceStorefrontProject } from './supportContracts.js';

export interface OpenApiModuleFlags {
  hasEcommerceSupport: boolean;
  hasSupportChat: boolean;
  hasVnpay: boolean;
}

export interface JsonSchemaObject {
  $ref?: string;
  type?: string | string[];
  format?: string;
  description?: string;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  required?: string[];
  properties?: Record<string, JsonSchemaObject>;
  items?: JsonSchemaObject;
  additionalProperties?: boolean | JsonSchemaObject;
  oneOf?: JsonSchemaObject[];
  anyOf?: JsonSchemaObject[];
}

export interface OpenApiParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema: JsonSchemaObject;
}

export interface OpenApiMediaType {
  schema: JsonSchemaObject;
}

export interface OpenApiRequestBody {
  required?: boolean;
  description?: string;
  content: Record<string, OpenApiMediaType>;
}

export interface OpenApiResponse {
  description: string;
  content?: Record<string, OpenApiMediaType>;
}

export interface OpenApiOperation {
  operationId: string;
  summary: string;
  description?: string;
  tags: string[];
  security?: Array<Record<string, string[]>>;
  'x-required-role'?: 'customer' | 'admin';
  parameters?: OpenApiParameter[];
  requestBody?: OpenApiRequestBody;
  responses: Record<string, OpenApiResponse>;
}

export interface OpenApiPathItem {
  get?: OpenApiOperation;
  post?: OpenApiOperation;
  put?: OpenApiOperation;
  patch?: OpenApiOperation;
  delete?: OpenApiOperation;
}

export interface OpenApiDocument {
  openapi: '3.1.0';
  jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/base';
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  tags: Array<{ name: string; description: string }>;
  paths: Record<string, OpenApiPathItem>;
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http';
        scheme: 'bearer';
        bearerFormat: string;
        description: string;
      };
    };
    schemas: Record<string, JsonSchemaObject>;
  };
}

const BEARER_SECURITY: Array<Record<string, string[]>> = [{ bearerAuth: [] }];

function ref(name: string): JsonSchemaObject {
  return { $ref: `#/components/schemas/${name}` };
}

function jsonContent(schema: JsonSchemaObject): Record<string, OpenApiMediaType> {
  return { 'application/json': { schema } };
}

function errorResponse(description: string): OpenApiResponse {
  return {
    description,
    content: jsonContent(ref('ErrorResponse')),
  };
}

function pathParam(name: string, description: string): OpenApiParameter {
  return {
    name,
    in: 'path',
    required: true,
    description,
    schema: { type: 'string', minLength: 1 },
  };
}

/**
 * Strips any accidental secrets, private key blocks, credentials, or internal filesystem paths
 * from human-readable metadata before embedding into backend/openapi.json.
 */
function sanitizeSpecText(raw: unknown, fallback: string, maxLen = 240): string {
  if (typeof raw !== 'string') return fallback;
  let cleaned = raw
    // Remove PEM private/public key blocks
    .replace(/-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/gi, '')
    // Remove common API keys / bearer tokens
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, '')
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/gi, '')
    .replace(/\b(?:DEEPSEEK_API_KEY|VNPAY_HASH_SECRET|VNP_HASH_SECRET|AUTH_SECRET|STORE_ADMIN_PASSWORD)\s*[:=]\s*\S+/gi, '')
    .replace(/\b(?:api[_-]?key|secret|password|passwd|pwd|token|private[_-]?key)\s*[:=]\s*\S+/gi, '')
    // Remove file:// URLs
    .replace(/\bfile:\/\/[^\s"'`<>]+/gi, '')
    // Remove Windows absolute paths (e.g. C:\Users\... or C:/Users/...)
    .replace(/\b[A-Za-z]:(?:\\|\/)[^\s"'`<>]*/g, '')
    // Remove POSIX absolute filesystem paths (/home/..., /Users/..., /var/..., /etc/..., /tmp/..., /opt/..., /usr/..., /root/..., /srv/...)
    .replace(/(?:^|[\s(,])\/(?:home|users|var|etc|tmp|opt|usr|root|srv|private|Volumes|mnt)\/[^\s"'`<>,)]*/gi, ' ')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen).trimEnd();
  }
  return cleaned;
}

function sanitizeVersion(raw: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(trimmed)) {
      return trimmed;
    }
  }
  return '1.0.0';
}

export function resolveOpenApiModuleFlags(
  project: Project,
  overrides?: Partial<OpenApiModuleFlags>,
): OpenApiModuleFlags {
  const usedTemplates = collectUsedTemplateIds(project);
  const hasEcommerceSupport = isEcommerceStorefrontProject(usedTemplates);
  const currency = String(project.theme?.currency || 'USD').trim().toUpperCase();
  const hasVnpay = currency === 'VND';
  return {
    hasEcommerceSupport: overrides?.hasEcommerceSupport ?? hasEcommerceSupport,
    hasSupportChat: overrides?.hasSupportChat ?? hasEcommerceSupport,
    hasVnpay: overrides?.hasVnpay ?? hasVnpay,
  };
}

function buildCoreSchemas(flags: OpenApiModuleFlags): Record<string, JsonSchemaObject> {
  const schemas: Record<string, JsonSchemaObject> = {
    ErrorResponse: {
      type: 'object',
      description: 'Standard error payload returned by API routes on 4xx/5xx responses.',
      required: ['ok', 'error'],
      properties: {
        ok: { type: 'boolean', const: false },
        error: { type: 'string' },
        code: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        allowed: { type: 'array', items: { type: 'string' } },
        retryAfterSeconds: { type: 'integer', minimum: 1 },
      },
      additionalProperties: true,
    },
    HealthStatus: {
      type: 'object',
      description: 'Liveness probe payload.',
      required: ['ok', 'service'],
      properties: {
        ok: { type: 'boolean', const: true },
        service: { type: 'string' },
      },
      additionalProperties: false,
    },
    HealthReady: {
      type: 'object',
      description: 'Readiness probe payload reflecting SQLite connectivity and applied migrations.',
      required: ['ok', 'db', 'migrationsApplied'],
      properties: {
        ok: { type: 'boolean' },
        db: { type: 'string', enum: ['ok', 'unavailable'] },
        migrationsApplied: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    User: {
      type: 'object',
      description: 'Authenticated storefront user or merchant admin profile (secrets omitted).',
      required: ['id', 'name', 'email', 'role'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        email: { type: 'string', format: 'email' },
        role: { type: 'string', enum: ['user', 'admin'] },
        createdAt: { type: 'string' },
      },
      additionalProperties: false,
    },
    AuthResponse: {
      type: 'object',
      required: ['ok', 'user', 'token'],
      properties: {
        ok: { type: 'boolean', const: true },
        user: ref('User'),
        token: { type: 'string', description: 'Bearer session token.' },
      },
      additionalProperties: false,
    },
    Product: {
      type: 'object',
      description: 'Catalog product item stored in SQLite.',
      required: ['id', 'price'],
      properties: {
        id: { type: 'string' },
        sku: { type: 'string' },
        name: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        category: { type: 'string' },
        price: { type: 'number', minimum: 0 },
        stock: { type: 'integer', minimum: 0 },
        quantity: { type: 'integer', minimum: 0 },
        imageUrl: { type: 'string' },
        image: { type: 'string' },
      },
      additionalProperties: true,
    },
    ProductInput: {
      type: 'object',
      description: 'Payload for creating or updating a product.',
      properties: {
        id: { type: 'string' },
        sku: { type: 'string' },
        name: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        category: { type: 'string' },
        price: { type: 'number', minimum: 0 },
        stock: { type: 'integer', minimum: 0 },
        quantity: { type: 'integer', minimum: 0 },
        imageUrl: { type: 'string' },
      },
      additionalProperties: true,
    },
    Category: {
      type: 'object',
      required: ['id', 'name'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
    CartItem: {
      type: 'object',
      required: ['id', 'productId', 'title', 'price', 'originalPrice', 'flashSaleId', 'quantity'],
      properties: {
        id: { type: 'string' },
        productId: { type: 'string' },
        title: { type: 'string' },
        price: { type: 'number', minimum: 0 },
        originalPrice: { type: 'number', minimum: 0 },
        flashSaleId: { type: ['string', 'null'] },
        quantity: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    },
    Cart: {
      type: 'object',
      required: ['items', 'itemCount', 'subtotal'],
      properties: {
        items: { type: 'array', items: ref('CartItem') },
        itemCount: { type: 'integer', minimum: 0 },
        subtotal: { type: 'number', minimum: 0 },
      },
      additionalProperties: false,
    },
    Coupon: {
      type: 'object',
      required: ['id', 'code', 'value', 'active'],
      properties: {
        id: { type: 'string' },
        code: { type: 'string' },
        type: { type: 'string', enum: ['percent', 'fixed'] },
        value: { type: 'number', minimum: 0 },
        minOrder: { type: 'number', minimum: 0 },
        active: { type: 'boolean' },
      },
      additionalProperties: true,
    },
    Review: {
      type: 'object',
      required: ['id', 'productId', 'rating', 'comment', 'author', 'createdAt'],
      properties: {
        id: { type: 'string' },
        productId: { type: 'string' },
        rating: { type: 'number', minimum: 1, maximum: 5 },
        comment: { type: 'string' },
        author: { type: 'string' },
        createdAt: { type: 'string' },
      },
      additionalProperties: true,
    },
    FlashSaleAllocation: {
      type: 'object',
      required: ['allocationId', 'saleId', 'productId', 'quantity', 'status'],
      properties: {
        allocationId: { type: 'string' },
        saleId: { type: 'string' },
        productId: { type: 'string' },
        quantity: { type: 'integer', minimum: 1 },
        status: { type: 'string', enum: ['pending', 'committed', 'restored'] },
      },
      additionalProperties: false,
    },
    Order: {
      type: 'object',
      description: 'Authoritative order record with server-computed totals and lifecycle status.',
      required: ['id', 'orderNumber', 'customerName', 'customerEmail', 'total', 'status'],
      properties: {
        id: { type: 'string' },
        orderNumber: { type: 'string' },
        userId: { type: ['string', 'null'] },
        customerName: { type: 'string' },
        customerEmail: { type: 'string', format: 'email' },
        shippingAddress: { type: 'string' },
        paymentMethod: { type: 'string' },
        itemsSummary: { type: 'string' },
        itemsJson: { type: 'string' },
        couponCode: { type: 'string' },
        flashSaleDiscount: { type: 'number', minimum: 0 },
        flashSaleAllocations: { type: 'array', items: ref('FlashSaleAllocation') },
        subtotal: { type: 'number', minimum: 0 },
        discount: { type: 'number', minimum: 0 },
        shipping: { type: 'number', minimum: 0 },
        tax: { type: 'number', minimum: 0 },
        total: { type: 'number', minimum: 0 },
        status: {
          type: 'string',
          enum: ['Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Expired', 'Refunded'],
        },
        expiresAt: { type: ['string', 'null'] },
        restockedAt: { type: ['string', 'null'] },
        paymentStatus: { type: 'string' },
        paymentTxnRef: { type: 'string' },
        createdAt: { type: 'string' },
        updatedAt: { type: 'string' },
      },
      additionalProperties: true,
    },
    CheckoutRequest: {
      type: 'object',
      required: ['customerName', 'customerEmail', 'shippingAddress'],
      properties: {
        customerName: { type: 'string', minLength: 1 },
        customerEmail: { type: 'string', format: 'email' },
        shippingAddress: { type: 'string', minLength: 1 },
        paymentMethod: { type: 'string' },
        couponCode: { type: 'string' },
        idempotencyKey: { type: 'string', maxLength: 128 },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['productId', 'quantity'],
            properties: {
              productId: { type: 'string' },
              quantity: { type: 'integer', minimum: 1 },
              flashSaleId: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
    CheckoutResponse: {
      type: 'object',
      required: ['ok', 'order'],
      properties: {
        ok: { type: 'boolean', const: true },
        order: ref('Order'),
        duplicate: { type: 'boolean' },
        ...(flags.hasVnpay
          ? {
              payment: ref('VnpayPaymentSummary'),
              paymentUrl: { type: 'string', format: 'uri' },
            }
          : {}),
      },
      additionalProperties: true,
    },
    OrderStatusUpdateRequest: {
      type: 'object',
      required: ['status'],
      properties: {
        status: {
          type: 'string',
          enum: ['Pending', 'Paid', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Expired', 'Refunded'],
        },
      },
    },
    OrderTransitionResponse: {
      type: 'object',
      required: ['ok', 'order', 'restocked'],
      properties: {
        ok: { type: 'boolean', const: true },
        order: { oneOf: [ref('Order'), { type: 'null' }] },
        restocked: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    OrderExpireSweepResponse: {
      type: 'object',
      required: ['ok', 'sweptAt', 'expiredCount', 'expiredIds', 'restockedIds', 'conflicts'],
      properties: {
        ok: { type: 'boolean', const: true },
        sweptAt: { type: 'string', format: 'date-time' },
        expiredCount: { type: 'integer', minimum: 0 },
        expiredIds: { type: 'array', items: { type: 'string' } },
        restockedIds: { type: 'array', items: { type: 'string' } },
        conflicts: {
          type: 'array',
          items: {
            type: 'object',
            required: ['orderId', 'status', 'code', 'error'],
            properties: {
              orderId: { type: 'string' },
              status: { type: 'integer' },
              code: { type: 'string' },
              error: { type: 'string' },
            },
          },
        },
      },
      additionalProperties: false,
    },
    FlashSale: {
      type: 'object',
      required: [
        'id',
        'title',
        'productId',
        'productName',
        'discountType',
        'discountValue',
        'originalUnitPrice',
        'effectiveUnitPrice',
        'startsAt',
        'endsAt',
        'quotaTotal',
        'quotaUsed',
        'quotaRemaining',
        'maxPerOrder',
        'active',
        'status',
        'createdAt',
        'updatedAt',
      ],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        productId: { type: 'string' },
        productName: { type: 'string' },
        discountType: { type: 'string', enum: ['percent', 'fixed', 'fixed_price'] },
        discountValue: { type: 'number', minimum: 0 },
        originalUnitPrice: { type: ['number', 'null'] },
        effectiveUnitPrice: { type: ['number', 'null'] },
        startsAt: { type: 'string', format: 'date-time' },
        endsAt: { type: 'string', format: 'date-time' },
        quotaTotal: { type: 'integer', minimum: 1 },
        quotaUsed: { type: 'integer', minimum: 0 },
        quotaRemaining: { type: 'integer', minimum: 0 },
        maxPerOrder: { type: ['integer', 'null'] },
        active: { type: 'boolean' },
        status: { type: 'string', enum: ['inactive', 'upcoming', 'active', 'sold_out', 'ended'] },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
      additionalProperties: false,
    },
    FlashSaleInput: {
      type: 'object',
      required: ['title', 'productId', 'discountType', 'discountValue', 'startsAt', 'endsAt', 'quotaTotal'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string', minLength: 1, maxLength: 160 },
        productId: { type: 'string' },
        discountType: { type: 'string', enum: ['percent', 'fixed', 'fixed_price'] },
        discountValue: { type: 'number', minimum: 0 },
        startsAt: { type: 'string', format: 'date-time' },
        endsAt: { type: 'string', format: 'date-time' },
        quotaTotal: { type: 'integer', minimum: 1 },
        maxPerOrder: { type: ['integer', 'null'], minimum: 1 },
        active: { type: 'boolean' },
      },
    },
    FlashSalesPublicResponse: {
      type: 'object',
      required: ['ok', 'serverTime', 'active', 'upcoming'],
      properties: {
        ok: { type: 'boolean', const: true },
        serverTime: { type: 'string', format: 'date-time' },
        active: { type: 'array', items: ref('FlashSale') },
        upcoming: { type: 'array', items: ref('FlashSale') },
      },
      additionalProperties: false,
    },
    PaymentMethodCapability: {
      type: 'object',
      required: ['id', 'label', 'enabled'],
      properties: {
        id: { type: 'string', enum: ['cash_on_delivery', 'bank_transfer', 'credit_card', 'vnpay'] },
        label: { type: 'string' },
        enabled: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    PaymentConfig: {
      type: 'object',
      required: ['currency', 'vnpayEnabled', 'methods'],
      properties: {
        ok: { type: 'boolean' },
        currency: { type: 'string' },
        vnpayEnabled: { type: 'boolean' },
        methods: { type: 'array', items: ref('PaymentMethodCapability') },
      },
      additionalProperties: false,
    },
    AnalyticsSummary: {
      type: 'object',
      required: [
        'totalRevenue',
        'pendingRevenue',
        'estimatedProfit',
        'totalOrders',
        'paidOrders',
        'pendingOrders',
        'cancelledOrders',
        'totalProducts',
        'lowStockProducts',
      ],
      properties: {
        totalRevenue: { type: 'number' },
        pendingRevenue: { type: 'number' },
        estimatedProfit: { type: 'number' },
        totalOrders: { type: 'integer', minimum: 0 },
        paidOrders: { type: 'integer', minimum: 0 },
        pendingOrders: { type: 'integer', minimum: 0 },
        cancelledOrders: { type: 'integer', minimum: 0 },
        totalProducts: { type: 'integer', minimum: 0 },
        lowStockProducts: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    AuditLogEntry: {
      type: 'object',
      required: ['id', 'actor_email', 'action', 'target_id', 'created_at'],
      properties: {
        id: { type: 'string' },
        actor_email: { type: 'string' },
        action: { type: 'string' },
        target_id: { type: 'string' },
        created_at: { type: 'string' },
      },
      additionalProperties: false,
    },
    SupportTicket: {
      type: 'object',
      description: 'Customer support ticket resource.',
      required: ['id', 'ticketCode', 'category', 'subject', 'status', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string' },
        ticketCode: { type: 'string' },
        userId: { type: ['string', 'null'] },
        category: { type: 'string', enum: ['order', 'shipping', 'returns', 'payment', 'product', 'other'] },
        orderRef: { type: 'string' },
        subject: { type: 'string' },
        status: { type: 'string', enum: ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] },
        customerName: { type: 'string' },
        customerEmail: { type: 'string', format: 'email' },
        messageCount: { type: 'integer', minimum: 0 },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
      additionalProperties: false,
    },
  };

  if (flags.hasEcommerceSupport) {
    schemas.SupportMessage = {
      type: 'object',
      required: ['id', 'ticketId', 'senderRole', 'senderName', 'body', 'isInternal', 'createdAt'],
      properties: {
        id: { type: 'string' },
        ticketId: { type: 'string' },
        senderRole: { type: 'string', enum: ['customer', 'staff', 'admin'] },
        senderName: { type: 'string' },
        body: { type: 'string' },
        isInternal: { type: 'boolean' },
        createdAt: { type: 'string', format: 'date-time' },
      },
      additionalProperties: false,
    };
    schemas.SupportTicketCounts = {
      type: 'object',
      required: ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed', 'total'],
      properties: {
        open: { type: 'integer', minimum: 0 },
        in_progress: { type: 'integer', minimum: 0 },
        waiting_customer: { type: 'integer', minimum: 0 },
        resolved: { type: 'integer', minimum: 0 },
        closed: { type: 'integer', minimum: 0 },
        total: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    };
    schemas.StorePolicyItem = {
      type: 'object',
      required: ['slug', 'title', 'shortTitle', 'summary', 'sections'],
      properties: {
        slug: { type: 'string' },
        title: { type: 'string' },
        shortTitle: { type: 'string' },
        summary: { type: 'string' },
        sections: {
          type: 'array',
          items: {
            type: 'object',
            required: ['heading', 'points'],
            properties: {
              heading: { type: 'string' },
              points: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
      additionalProperties: true,
    };
    schemas.StorePoliciesResponse = {
      type: 'object',
      required: ['ok', 'locale', 'isSampleTemplate', 'disclaimer', 'lastUpdated', 'merchant', 'policies'],
      properties: {
        ok: { type: 'boolean', const: true },
        locale: { type: 'string' },
        isSampleTemplate: { type: 'boolean' },
        disclaimer: { type: 'string' },
        lastUpdated: { type: 'string' },
        merchant: { type: 'object', additionalProperties: true },
        policies: { type: 'array', items: ref('StorePolicyItem') },
      },
      additionalProperties: true,
    };
    schemas.StorePolicyDetailResponse = {
      type: 'object',
      required: ['ok', 'locale', 'isSampleTemplate', 'disclaimer', 'lastUpdated', 'merchant', 'policy'],
      properties: {
        ok: { type: 'boolean', const: true },
        locale: { type: 'string' },
        isSampleTemplate: { type: 'boolean' },
        disclaimer: { type: 'string' },
        lastUpdated: { type: 'string' },
        merchant: { type: 'object', additionalProperties: true },
        policy: ref('StorePolicyItem'),
      },
      additionalProperties: true,
    };
  }

  if (flags.hasSupportChat) {
    schemas.SupportChatCitation = {
      type: 'object',
      required: ['id', 'title', 'section', 'category', 'source', 'excerpt'],
      properties: {
        id: { type: 'string' },
        chunkId: { type: 'string' },
        title: { type: 'string' },
        section: { type: 'string' },
        category: { type: 'string', enum: ['operations', 'policies', 'help'] },
        source: { type: 'string' },
        excerpt: { type: 'string' },
      },
      additionalProperties: true,
    };
    schemas.SupportChatResponse = {
      type: 'object',
      required: ['ok', 'status', 'answer', 'citations', 'fallbackHumanSupport'],
      properties: {
        ok: { type: 'boolean' },
        status: {
          type: 'string',
          enum: ['answered', 'fallback', 'unavailable', 'invalid_request', 'rate_limited'],
        },
        answer: { type: 'string' },
        citations: { type: 'array', items: ref('SupportChatCitation') },
        fallbackHumanSupport: { type: 'boolean' },
        humanSupport: {
          type: 'object',
          properties: {
            channel: { type: 'string' },
            hours: { type: 'string' },
            message: { type: 'string' },
            ticketEndpoint: { type: 'string' },
          },
          additionalProperties: true,
        },
      },
      additionalProperties: false,
    };
  }

  if (flags.hasVnpay) {
    schemas.VnpayPaymentSummary = {
      type: 'object',
      required: [
        'id',
        'orderId',
        'orderNumber',
        'txnRef',
        'provider',
        'currency',
        'amountVnd',
        'amountVnp',
        'status',
        'reconciliationState',
        'providerTxnNo',
        'responseCode',
        'transactionStatus',
        'updatedAt',
        'paidAt',
      ],
      properties: {
        id: { type: 'string' },
        orderId: { type: 'string' },
        orderNumber: { type: 'string' },
        txnRef: { type: 'string' },
        provider: { type: 'string', const: 'vnpay' },
        currency: { type: 'string', const: 'VND' },
        amountVnd: { type: 'integer', minimum: 1 },
        amountVnp: { type: 'integer', minimum: 100 },
        status: { type: 'string', enum: ['Pending', 'Paid', 'Failed', 'Cancelled'] },
        reconciliationState: { type: 'string', enum: ['None', 'NeedsReconciliation', 'Reconciled'] },
        providerTxnNo: { type: ['string', 'null'] },
        responseCode: { type: ['string', 'null'] },
        transactionStatus: { type: ['string', 'null'] },
        updatedAt: { type: 'string' },
        paidAt: { type: ['string', 'null'] },
      },
      additionalProperties: false,
    };
    schemas.VnpayReturnResponse = {
      type: 'object',
      required: [
        'ok',
        'verified',
        'mutated',
        'status',
        'txnRef',
        'orderNumber',
        'amountVnd',
        'transactionNo',
        'responseCode',
        'message',
      ],
      properties: {
        ok: { type: 'boolean' },
        verified: { type: 'boolean' },
        mutated: { type: 'boolean', const: false },
        code: { type: 'string' },
        error: { type: 'string' },
        status: { type: 'string' },
        txnRef: { type: 'string' },
        orderNumber: { type: ['string', 'null'] },
        amountVnd: { type: ['integer', 'null'] },
        transactionNo: { type: ['string', 'null'] },
        responseCode: { type: ['string', 'null'] },
        message: { type: 'string' },
      },
      additionalProperties: false,
    };
    schemas.VnpayIpnResponse = {
      type: 'object',
      required: ['RspCode', 'Message'],
      properties: {
        RspCode: { type: 'string', enum: ['00', '01', '02', '04', '97', '99'] },
        Message: { type: 'string' },
        code: { type: 'string' },
      },
      additionalProperties: false,
    };
  }

  return schemas;
}

function buildPaths(flags: OpenApiModuleFlags): Record<string, OpenApiPathItem> {
  const paths: Record<string, OpenApiPathItem> = {
    '/api/health': {
      get: {
        operationId: 'getHealth',
        summary: 'Liveness probe',
        tags: ['Health'],
        responses: {
          '200': { description: 'Service is running', content: jsonContent(ref('HealthStatus')) },
        },
      },
    },
    '/api/health/ready': {
      get: {
        operationId: 'getHealthReady',
        summary: 'Readiness probe checking SQLite connectivity and migrations',
        tags: ['Health'],
        responses: {
          '200': { description: 'Database is ready', content: jsonContent(ref('HealthReady')) },
          '503': { description: 'Database unavailable', content: jsonContent(ref('HealthReady')) },
        },
      },
    },
    '/api/bootstrap': {
      get: {
        operationId: 'getBootstrap',
        summary: 'Hydrate storefront collections, flash sales, payment config, and optional user session',
        tags: ['Storefront'],
        responses: {
          '200': {
            description: 'Initial storefront payload',
            content: jsonContent({
              type: 'object',
              required: ['user', 'serverTime', 'flashSales', 'paymentConfig', 'collections'],
              properties: {
                user: { oneOf: [ref('User'), { type: 'null' }] },
                serverTime: { type: 'string', format: 'date-time' },
                flashSales: ref('FlashSalesPublicResponse'),
                paymentConfig: ref('PaymentConfig'),
                collections: {
                  type: 'object',
                  required: ['products', 'coupons', 'reviews', 'orders'],
                  properties: {
                    products: { type: 'array', items: ref('Product') },
                    coupons: { type: 'array', items: ref('Coupon') },
                    reviews: { type: 'array', items: ref('Review') },
                    orders: { type: 'array', items: ref('Order') },
                  },
                },
              },
            }),
          },
        },
      },
    },
    '/api/auth/register': {
      post: {
        operationId: 'registerUser',
        summary: 'Register a new customer account',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['name', 'email', 'password'],
            properties: {
              name: { type: 'string', minLength: 1, maxLength: 100 },
              email: { type: 'string', format: 'email' },
              password: { type: 'string', minLength: 6, maxLength: 128 },
            },
          }),
        },
        responses: {
          '200': { description: 'Account created and authenticated', content: jsonContent(ref('AuthResponse')) },
          '400': errorResponse('Validation failed'),
          '409': errorResponse('Email already registered'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
    '/api/auth/login': {
      post: {
        operationId: 'loginUser',
        summary: 'Authenticate with email and password to receive a bearer token',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['email', 'password'],
            properties: {
              email: { type: 'string', format: 'email' },
              password: { type: 'string', minLength: 1 },
            },
          }),
        },
        responses: {
          '200': { description: 'Authentication succeeded', content: jsonContent(ref('AuthResponse')) },
          '400': errorResponse('Validation failed'),
          '401': errorResponse('Invalid credentials'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
    '/api/auth/logout': {
      post: {
        operationId: 'logoutUser',
        summary: 'Revoke the current bearer session token if supplied',
        tags: ['Auth'],
        responses: {
          '200': {
            description: 'Session revoked',
            content: jsonContent({
              type: 'object',
              required: ['ok'],
              properties: { ok: { type: 'boolean', const: true } },
            }),
          },
        },
      },
    },
    '/api/auth/me': {
      get: {
        operationId: 'getCurrentUser',
        summary: 'Return the authenticated user profile',
        tags: ['Auth'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        responses: {
          '200': {
            description: 'Authenticated user',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'user'],
              properties: {
                ok: { type: 'boolean', const: true },
                user: ref('User'),
              },
            }),
          },
          '401': errorResponse('Not signed in'),
        },
      },
    },
    '/api/products': {
      get: {
        operationId: 'listProducts',
        summary: 'List catalog products with optional search and category filters',
        tags: ['Catalog'],
        parameters: [
          { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'category', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Product list',
            content: jsonContent({
              type: 'object',
              required: ['products'],
              properties: { products: { type: 'array', items: ref('Product') } },
            }),
          },
        },
      },
      post: {
        operationId: 'createProduct',
        summary: 'Create a catalog product (admin)',
        tags: ['Catalog', 'Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        requestBody: { required: true, content: jsonContent(ref('ProductInput')) },
        responses: {
          '200': {
            description: 'Product created',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'id', 'product'],
              properties: {
                ok: { type: 'boolean', const: true },
                id: { type: 'string' },
                product: ref('Product'),
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/products/{id}': {
      get: {
        operationId: 'getProductById',
        summary: 'Fetch a single product by ID',
        tags: ['Catalog'],
        parameters: [pathParam('id', 'Product identifier')],
        responses: {
          '200': {
            description: 'Product found',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'product'],
              properties: {
                ok: { type: 'boolean', const: true },
                product: ref('Product'),
              },
            }),
          },
          '404': errorResponse('Product not found'),
        },
      },
    },
    '/api/categories': {
      get: {
        operationId: 'listCategories',
        summary: 'List derived product categories',
        tags: ['Catalog'],
        responses: {
          '200': {
            description: 'Categories list',
            content: jsonContent({
              type: 'object',
              required: ['categories'],
              properties: { categories: { type: 'array', items: ref('Category') } },
            }),
          },
        },
      },
    },
    '/api/admin/products': {
      post: {
        operationId: 'adminCreateProduct',
        summary: 'Create a product via admin endpoint',
        tags: ['Admin', 'Catalog'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        requestBody: { required: true, content: jsonContent(ref('ProductInput')) },
        responses: {
          '200': {
            description: 'Product created',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'id', 'product'],
              properties: {
                ok: { type: 'boolean', const: true },
                id: { type: 'string' },
                product: ref('Product'),
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/admin/products/{id}': {
      patch: {
        operationId: 'adminUpdateProduct',
        summary: 'Update an existing product (admin)',
        tags: ['Admin', 'Catalog'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Product identifier')],
        requestBody: { required: true, content: jsonContent(ref('ProductInput')) },
        responses: {
          '200': {
            description: 'Product updated',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'product'],
              properties: {
                ok: { type: 'boolean', const: true },
                product: ref('Product'),
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Product not found'),
        },
      },
      delete: {
        operationId: 'adminDeleteProduct',
        summary: 'Delete a product (admin)',
        tags: ['Admin', 'Catalog'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Product identifier')],
        responses: {
          '200': {
            description: 'Product deleted',
            content: jsonContent({
              type: 'object',
              required: ['ok'],
              properties: { ok: { type: 'boolean', const: true } },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/cart': {
      get: {
        operationId: 'getCart',
        summary: 'Get the active shopping cart for the caller session or user',
        tags: ['Cart'],
        parameters: [
          {
            name: 'X-Cart-Session',
            in: 'header',
            required: false,
            description: 'Guest cart session identifier',
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': { description: 'Current cart state', content: jsonContent(ref('Cart')) },
        },
      },
    },
    '/api/cart/items': {
      post: {
        operationId: 'addCartItem',
        summary: 'Add a product quantity to the shopping cart',
        tags: ['Cart'],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['productId'],
            properties: {
              productId: { type: 'string' },
              quantity: { type: 'integer', minimum: 1, default: 1 },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Updated cart',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'cart'],
              properties: { ok: { type: 'boolean', const: true }, cart: ref('Cart') },
            }),
          },
          '404': errorResponse('Product not found'),
          '409': errorResponse('Insufficient stock'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
    '/api/cart/items/{id}': {
      patch: {
        operationId: 'updateCartItem',
        summary: 'Update cart item quantity (0 removes item)',
        tags: ['Cart'],
        parameters: [pathParam('id', 'Cart item ID or product ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['quantity'],
            properties: { quantity: { type: 'integer', minimum: 0 } },
          }),
        },
        responses: {
          '200': {
            description: 'Updated cart',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'cart'],
              properties: { ok: { type: 'boolean', const: true }, cart: ref('Cart') },
            }),
          },
          '404': errorResponse('Cart item not found'),
          '409': errorResponse('Insufficient stock'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
      delete: {
        operationId: 'removeCartItem',
        summary: 'Remove an item from the shopping cart',
        tags: ['Cart'],
        parameters: [pathParam('id', 'Cart item ID or product ID')],
        responses: {
          '200': {
            description: 'Updated cart',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'cart'],
              properties: { ok: { type: 'boolean', const: true }, cart: ref('Cart') },
            }),
          },
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
    '/api/coupons': {
      get: {
        operationId: 'listCoupons',
        summary: 'List store coupons',
        tags: ['Coupons'],
        responses: {
          '200': {
            description: 'Coupon list',
            content: jsonContent({
              type: 'object',
              required: ['coupons'],
              properties: { coupons: { type: 'array', items: ref('Coupon') } },
            }),
          },
        },
      },
      post: {
        operationId: 'createCoupon',
        summary: 'Create a store coupon (admin)',
        tags: ['Coupons', 'Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['code', 'value'],
            properties: {
              id: { type: 'string' },
              code: { type: 'string' },
              type: { type: 'string', enum: ['percent', 'fixed'] },
              value: { type: 'number', minimum: 0 },
              minOrder: { type: 'number', minimum: 0 },
              active: { type: 'boolean' },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Coupon created',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'id'],
              properties: { ok: { type: 'boolean', const: true }, id: { type: 'string' } },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/reviews': {
      get: {
        operationId: 'listReviews',
        summary: 'List product reviews',
        tags: ['Reviews'],
        responses: {
          '200': {
            description: 'Review list',
            content: jsonContent({
              type: 'object',
              required: ['reviews'],
              properties: { reviews: { type: 'array', items: ref('Review') } },
            }),
          },
        },
      },
      post: {
        operationId: 'createReview',
        summary: 'Submit a product review (authenticated user)',
        tags: ['Reviews'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['productId', 'rating', 'comment'],
            properties: {
              productId: { type: 'string' },
              rating: { type: 'integer', minimum: 1, maximum: 5 },
              comment: { type: 'string', minLength: 1, maxLength: 1000 },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Review created',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'review'],
              properties: { ok: { type: 'boolean', const: true }, review: ref('Review') },
            }),
          },
          '400': errorResponse('Invalid review input'),
          '401': errorResponse('Authentication required'),
          '404': errorResponse('Product not found'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
    '/api/checkout': {
      post: {
        operationId: 'checkoutOrder',
        summary: 'Create an order with server-authoritative pricing, stock deduction, and idempotency support',
        tags: ['Orders'],
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: false,
            description: 'Optional idempotency key to prevent duplicate orders',
            schema: { type: 'string', maxLength: 128 },
          },
        ],
        requestBody: { required: true, content: jsonContent(ref('CheckoutRequest')) },
        responses: {
          '200': { description: 'Order created (or idempotent replay)', content: jsonContent(ref('CheckoutResponse')) },
          '400': errorResponse('Invalid checkout payload or payment method'),
          '404': errorResponse('Product not found'),
          '409': errorResponse('Insufficient stock or flash sale quota exhausted'),
          '429': errorResponse('Rate limit exceeded'),
          '500': errorResponse('Order creation failed'),
        },
      },
    },
    '/api/orders': {
      get: {
        operationId: 'listOwnOrders',
        summary: 'List orders owned by the signed-in user (or all orders for admin)',
        tags: ['Orders'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        responses: {
          '200': {
            description: 'Orders list',
            content: jsonContent({
              type: 'object',
              required: ['orders'],
              properties: { orders: { type: 'array', items: ref('Order') } },
            }),
          },
          '401': errorResponse('Authentication required'),
        },
      },
      post: {
        operationId: 'createOrder',
        summary: 'Create an order (alias of POST /api/checkout)',
        tags: ['Orders'],
        requestBody: { required: true, content: jsonContent(ref('CheckoutRequest')) },
        responses: {
          '200': { description: 'Order created', content: jsonContent(ref('CheckoutResponse')) },
          '400': errorResponse('Invalid checkout payload or payment method'),
          '404': errorResponse('Product not found'),
          '409': errorResponse('Insufficient stock or flash sale quota exhausted'),
          '429': errorResponse('Rate limit exceeded'),
          '500': errorResponse('Order creation failed'),
        },
      },
    },
    '/api/orders/{id}': {
      get: {
        operationId: 'getOrderById',
        summary: 'Fetch an order by ID (owner or admin only)',
        tags: ['Orders'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        parameters: [pathParam('id', 'Order identifier')],
        responses: {
          '200': {
            description: 'Order detail',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'order'],
              properties: { ok: { type: 'boolean', const: true }, order: ref('Order') },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Access denied'),
          '404': errorResponse('Order not found'),
        },
      },
    },
    '/api/orders/{id}/status': {
      patch: {
        operationId: 'updateOrderStatus',
        summary: 'Transition order lifecycle status (admin)',
        tags: ['Orders', 'Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Order identifier')],
        requestBody: { required: true, content: jsonContent(ref('OrderStatusUpdateRequest')) },
        responses: {
          '200': { description: 'Order status transitioned', content: jsonContent(ref('OrderTransitionResponse')) },
          '400': errorResponse('Invalid order status'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Order not found'),
          '409': errorResponse('Invalid order status transition'),
        },
      },
    },
    '/api/admin/orders': {
      get: {
        operationId: 'adminListOrders',
        summary: 'List all store orders (admin)',
        tags: ['Admin', 'Orders'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        responses: {
          '200': {
            description: 'All orders',
            content: jsonContent({
              type: 'object',
              required: ['orders'],
              properties: { orders: { type: 'array', items: ref('Order') } },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/admin/orders/{id}/status': {
      patch: {
        operationId: 'adminUpdateOrderStatus',
        summary: 'Transition order lifecycle status via admin endpoint',
        tags: ['Admin', 'Orders'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Order identifier')],
        requestBody: { required: true, content: jsonContent(ref('OrderStatusUpdateRequest')) },
        responses: {
          '200': { description: 'Order status transitioned', content: jsonContent(ref('OrderTransitionResponse')) },
          '400': errorResponse('Invalid order status'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Order not found'),
          '409': errorResponse('Invalid order status transition'),
        },
      },
    },
    '/api/admin/orders/expire': {
      post: {
        operationId: 'adminExpireOrders',
        summary: 'Expire a single pending order or sweep all expired pending orders with atomic restock (admin)',
        tags: ['Admin', 'Orders'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        requestBody: {
          required: false,
          content: jsonContent({
            type: 'object',
            properties: {
              orderId: { type: 'string', description: 'Optional specific pending order ID to expire.' },
              now: { type: 'string', format: 'date-time', description: 'Optional reference ISO timestamp.' },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Single-order expiration or batch sweep result',
            content: jsonContent({
              oneOf: [ref('OrderTransitionResponse'), ref('OrderExpireSweepResponse')],
            }),
          },
          '400': errorResponse('Invalid expiry timestamp'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Order not found'),
          '409': errorResponse('Invalid order status transition'),
        },
      },
    },
    '/api/admin/analytics': {
      get: {
        operationId: 'adminGetAnalytics',
        summary: 'Retrieve store revenue, order, and low-stock analytics (admin)',
        tags: ['Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        responses: {
          '200': {
            description: 'Store analytics summary',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'analytics'],
              properties: {
                ok: { type: 'boolean', const: true },
                analytics: ref('AnalyticsSummary'),
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/admin/audit-logs': {
      get: {
        operationId: 'adminListAuditLogs',
        summary: 'List recent admin and payment audit logs (admin)',
        tags: ['Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        responses: {
          '200': {
            description: 'Audit logs',
            content: jsonContent({
              type: 'object',
              required: ['logs'],
              properties: { logs: { type: 'array', items: ref('AuditLogEntry') } },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    },
    '/api/server-time': {
      get: {
        operationId: 'getServerTime',
        summary: 'Return authoritative server ISO timestamp for flash sale countdowns',
        tags: ['Flash Sales'],
        responses: {
          '200': {
            description: 'Current server time',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'serverTime'],
              properties: {
                ok: { type: 'boolean', const: true },
                serverTime: { type: 'string', format: 'date-time' },
              },
            }),
          },
        },
      },
    },
    '/api/flash-sales': {
      get: {
        operationId: 'listPublicFlashSales',
        summary: 'List active and upcoming public flash sale campaigns',
        tags: ['Flash Sales'],
        responses: {
          '200': { description: 'Public flash sale offers', content: jsonContent(ref('FlashSalesPublicResponse')) },
        },
      },
    },
    '/api/admin/flash-sales': {
      get: {
        operationId: 'adminListFlashSales',
        summary: 'List all flash sale campaigns (admin)',
        tags: ['Admin', 'Flash Sales'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        responses: {
          '200': {
            description: 'All flash sale campaigns',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'serverTime', 'sales'],
              properties: {
                ok: { type: 'boolean', const: true },
                serverTime: { type: 'string', format: 'date-time' },
                sales: { type: 'array', items: ref('FlashSale') },
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
      post: {
        operationId: 'adminCreateFlashSale',
        summary: 'Create a flash sale campaign (admin)',
        tags: ['Admin', 'Flash Sales'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        requestBody: { required: true, content: jsonContent(ref('FlashSaleInput')) },
        responses: {
          '201': {
            description: 'Flash sale created',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'sale'],
              properties: { ok: { type: 'boolean', const: true }, sale: ref('FlashSale') },
            }),
          },
          '400': errorResponse('Invalid flash sale payload'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Referenced product not found'),
          '409': errorResponse('Flash sale ID conflict'),
        },
      },
    },
    '/api/admin/flash-sales/{id}': {
      get: {
        operationId: 'adminGetFlashSale',
        summary: 'Fetch a single flash sale campaign by ID (admin)',
        tags: ['Admin', 'Flash Sales'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Flash sale ID')],
        responses: {
          '200': {
            description: 'Flash sale found',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'sale'],
              properties: { ok: { type: 'boolean', const: true }, sale: ref('FlashSale') },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Flash sale not found'),
        },
      },
      patch: {
        operationId: 'adminUpdateFlashSale',
        summary: 'Update a flash sale campaign (admin)',
        tags: ['Admin', 'Flash Sales'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Flash sale ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            properties: {
              title: { type: 'string' },
              productId: { type: 'string' },
              discountType: { type: 'string', enum: ['percent', 'fixed', 'fixed_price'] },
              discountValue: { type: 'number', minimum: 0 },
              startsAt: { type: 'string', format: 'date-time' },
              endsAt: { type: 'string', format: 'date-time' },
              quotaTotal: { type: 'integer', minimum: 1 },
              maxPerOrder: { type: ['integer', 'null'] },
              active: { type: 'boolean' },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Flash sale updated',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'sale'],
              properties: { ok: { type: 'boolean', const: true }, sale: ref('FlashSale') },
            }),
          },
          '400': errorResponse('Invalid flash sale update'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Flash sale not found'),
        },
      },
      delete: {
        operationId: 'adminDeleteFlashSale',
        summary: 'Delete a flash sale campaign (admin)',
        tags: ['Admin', 'Flash Sales'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Flash sale ID')],
        responses: {
          '200': {
            description: 'Flash sale deleted',
            content: jsonContent({
              type: 'object',
              required: ['ok'],
              properties: { ok: { type: 'boolean', const: true } },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Flash sale not found'),
        },
      },
    },
    '/api/payments/config': {
      get: {
        operationId: 'getPaymentConfig',
        summary: 'Retrieve non-secret payment capabilities and active currency',
        tags: ['Payments'],
        responses: {
          '200': { description: 'Public payment config', content: jsonContent(ref('PaymentConfig')) },
        },
      },
    },
    '/api/collections/{collectionId}/records': {
      get: {
        operationId: 'listCollectionRecords',
        summary: 'List records in a collection (public for catalog/reviews/categories, admin for private collections)',
        tags: ['Collections'],
        parameters: [pathParam('collectionId', 'Collection identifier')],
        responses: {
          '200': {
            description: 'Collection records',
            content: jsonContent({
              type: 'object',
              required: ['records'],
              properties: { records: { type: 'array', items: { type: 'object', additionalProperties: true } } },
            }),
          },
          '400': errorResponse('Invalid collection ID'),
          '401': errorResponse('Authentication required for private collection'),
          '403': errorResponse('Admin role required for private collection'),
        },
      },
      post: {
        operationId: 'createCollectionRecord',
        summary: 'Insert or update a generic collection record (admin)',
        tags: ['Collections', 'Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('collectionId', 'Collection identifier')],
        requestBody: {
          required: true,
          content: jsonContent({ type: 'object', additionalProperties: true }),
        },
        responses: {
          '200': {
            description: 'Record upserted',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'record'],
              properties: {
                ok: { type: 'boolean', const: true },
                record: { type: 'object', additionalProperties: true },
              },
            }),
          },
          '400': errorResponse('Invalid collection ID or payload'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '405': errorResponse('Dedicated store collection must use its dedicated endpoint'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
    '/api/collections/{collectionId}/records/{id}': {
      delete: {
        operationId: 'deleteCollectionRecord',
        summary: 'Delete a collection record by ID (admin)',
        tags: ['Collections', 'Admin'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [
          pathParam('collectionId', 'Collection identifier'),
          pathParam('id', 'Record identifier'),
        ],
        responses: {
          '200': {
            description: 'Record deleted',
            content: jsonContent({
              type: 'object',
              required: ['ok'],
              properties: { ok: { type: 'boolean', const: true } },
            }),
          },
          '400': errorResponse('Invalid collection or record ID'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '429': errorResponse('Rate limit exceeded'),
        },
      },
    },
  };

  if (flags.hasVnpay) {
    paths['/api/payments/vnpay/status/{txnRef}'] = {
      get: {
        operationId: 'getVnpayPaymentStatus',
        summary: 'Check VNPay payment transaction status by merchant reference',
        tags: ['Payments'],
        parameters: [pathParam('txnRef', 'VNPay transaction reference')],
        responses: {
          '200': {
            description: 'VNPay payment status summary',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'payment'],
              properties: {
                ok: { type: 'boolean', const: true },
                payment: ref('VnpayPaymentSummary'),
              },
            }),
          },
          '400': errorResponse('Missing transaction reference'),
          '404': errorResponse('Payment not found'),
        },
      },
    };
    paths['/api/payments/vnpay/return'] = {
      get: {
        operationId: 'handleVnpayReturn',
        summary: 'Read-only VNPay browser return handler (verifies HMAC-SHA512 signature without mutating DB)',
        tags: ['Payments'],
        parameters: [
          { name: 'vnp_TxnRef', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_Amount', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_ResponseCode', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_TransactionStatus', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_TmnCode', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_SecureHash', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'format', in: 'query', required: false, schema: { type: 'string', enum: ['json'] } },
        ],
        responses: {
          '200': {
            description: 'Verified or unverified return status payload',
            content: {
              'application/json': { schema: ref('VnpayReturnResponse') },
              'text/html': { schema: { type: 'string' } },
            },
          },
          '302': { description: 'Redirect to storefront return summary view' },
          '409': {
            description: 'Conflicting order lifecycle transition detected',
            content: jsonContent(ref('VnpayReturnResponse')),
          },
        },
      },
    };
    paths['/api/payments/vnpay/ipn'] = {
      get: {
        operationId: 'handleVnpayIpn',
        summary: 'Authoritative server-to-server VNPay IPN callback',
        tags: ['Payments'],
        parameters: [
          { name: 'vnp_TxnRef', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_Amount', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_ResponseCode', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_TransactionStatus', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_TmnCode', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'vnp_SecureHash', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'VNPay IPN acknowledgement', content: jsonContent(ref('VnpayIpnResponse')) },
          '503': { description: 'VNPay is not enabled', content: jsonContent(ref('VnpayIpnResponse')) },
        },
      },
    };
  }

  if (flags.hasSupportChat) {
    paths['/api/support-chat'] = {
      post: {
        operationId: 'askSupportChat',
        summary: 'Answer customer support questions using RAG retrieval over public store docs',
        tags: ['Support Chat'],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['question'],
            properties: {
              question: { type: 'string', minLength: 1, maxLength: 500 },
            },
          }),
        },
        responses: {
          '200': { description: 'Grounded answer or safe fallback', content: jsonContent(ref('SupportChatResponse')) },
          '400': { description: 'Invalid question input', content: jsonContent(ref('SupportChatResponse')) },
          '429': { description: 'Support chat rate limit exceeded', content: jsonContent(ref('SupportChatResponse')) },
          '503': { description: 'Support chat provider unavailable', content: jsonContent(ref('SupportChatResponse')) },
        },
      },
    };
  }

  if (flags.hasEcommerceSupport) {
    paths['/api/policies'] = {
      get: {
        operationId: 'listStorePolicies',
        summary: 'List public storefront policies and merchant contact information',
        tags: ['Policies'],
        responses: {
          '200': { description: 'Store policies bundle', content: jsonContent(ref('StorePoliciesResponse')) },
        },
      },
    };
    paths['/api/policies/{slug}'] = {
      get: {
        operationId: 'getStorePolicyBySlug',
        summary: 'Get a specific storefront policy by slug',
        tags: ['Policies'],
        parameters: [pathParam('slug', 'Policy slug (e.g. shipping, returns, payment, privacy, terms, contact)')],
        responses: {
          '200': { description: 'Policy detail', content: jsonContent(ref('StorePolicyDetailResponse')) },
          '404': errorResponse('Policy not found'),
        },
      },
    };
    paths['/api/support/tickets'] = {
      post: {
        operationId: 'createSupportTicket',
        summary: 'Create a customer support ticket (guest or signed-in customer)',
        tags: ['Support'],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['category', 'subject', 'message'],
            properties: {
              category: { type: 'string', enum: ['order', 'shipping', 'returns', 'payment', 'product', 'other'] },
              orderRef: { type: 'string', maxLength: 64 },
              subject: { type: 'string', minLength: 3, maxLength: 140 },
              message: { type: 'string', minLength: 2, maxLength: 2000 },
              customerName: { type: 'string', minLength: 2, maxLength: 100 },
              customerEmail: { type: 'string', format: 'email' },
            },
          }),
        },
        responses: {
          '201': {
            description: 'Support ticket created',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'ticket'],
              properties: {
                ok: { type: 'boolean', const: true },
                ticket: ref('SupportTicket'),
                message: ref('SupportMessage'),
              },
            }),
          },
          '400': errorResponse('Validation failed'),
          '429': errorResponse('Rate limit exceeded'),
          '500': errorResponse('Failed to create ticket'),
        },
      },
      get: {
        operationId: 'listOwnSupportTickets',
        summary: 'List support tickets owned by the authenticated customer',
        tags: ['Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        parameters: [
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50 } },
          { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0 } },
        ],
        responses: {
          '200': {
            description: 'Customer support tickets',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'tickets'],
              properties: {
                ok: { type: 'boolean', const: true },
                tickets: { type: 'array', items: ref('SupportTicket') },
              },
            }),
          },
          '401': errorResponse('Authentication required'),
        },
      },
    };
    paths['/api/support/tickets/{id}'] = {
      get: {
        operationId: 'getOwnSupportTicket',
        summary: 'Fetch details and public messages for an owned support ticket',
        tags: ['Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        parameters: [pathParam('id', 'Support ticket ID')],
        responses: {
          '200': {
            description: 'Ticket detail and public messages',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'ticket', 'messages'],
              properties: {
                ok: { type: 'boolean', const: true },
                ticket: ref('SupportTicket'),
                messages: { type: 'array', items: ref('SupportMessage') },
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '404': errorResponse('Support ticket not found'),
        },
      },
    };
    paths['/api/support/tickets/{id}/messages'] = {
      post: {
        operationId: 'replyOwnSupportTicket',
        summary: 'Post a customer reply to an owned support ticket',
        tags: ['Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'customer',
        parameters: [pathParam('id', 'Support ticket ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            properties: {
              body: { type: 'string', minLength: 2, maxLength: 2000 },
              message: { type: 'string', minLength: 2, maxLength: 2000 },
            },
          }),
        },
        responses: {
          '201': {
            description: 'Reply appended to ticket',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'ticket', 'message'],
              properties: {
                ok: { type: 'boolean', const: true },
                ticket: ref('SupportTicket'),
                message: ref('SupportMessage'),
              },
            }),
          },
          '400': errorResponse('Invalid message body'),
          '401': errorResponse('Authentication required'),
          '404': errorResponse('Support ticket not found'),
          '409': errorResponse('Ticket closed or message cap reached'),
          '429': errorResponse('Rate limit exceeded'),
          '500': errorResponse('Failed to save reply'),
        },
      },
    };
    paths['/api/admin/support/tickets'] = {
      get: {
        operationId: 'adminListSupportTickets',
        summary: 'List all support tickets with status counts and optional search/filter (admin)',
        tags: ['Admin', 'Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [
          {
            name: 'status',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: ['all', 'open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] },
          },
          { name: 'search', in: 'query', required: false, schema: { type: 'string', maxLength: 100 } },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 50 } },
          { name: 'offset', in: 'query', required: false, schema: { type: 'integer', minimum: 0 } },
        ],
        responses: {
          '200': {
            description: 'Support inbox listing',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'tickets', 'counts'],
              properties: {
                ok: { type: 'boolean', const: true },
                tickets: { type: 'array', items: ref('SupportTicket') },
                counts: ref('SupportTicketCounts'),
              },
            }),
          },
          '400': errorResponse('Invalid status filter'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
        },
      },
    };
    paths['/api/admin/support/tickets/{id}'] = {
      get: {
        operationId: 'adminGetSupportTicket',
        summary: 'Fetch full support ticket detail including internal staff notes (admin)',
        tags: ['Admin', 'Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Support ticket ID')],
        responses: {
          '200': {
            description: 'Full ticket detail and messages',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'ticket', 'messages'],
              properties: {
                ok: { type: 'boolean', const: true },
                ticket: ref('SupportTicket'),
                messages: { type: 'array', items: ref('SupportMessage') },
              },
            }),
          },
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Support ticket not found'),
        },
      },
    };
    paths['/api/admin/support/tickets/{id}/messages'] = {
      post: {
        operationId: 'adminReplySupportTicket',
        summary: 'Send an admin response or internal staff note on a support ticket (admin)',
        tags: ['Admin', 'Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Support ticket ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            properties: {
              body: { type: 'string', minLength: 2, maxLength: 2000 },
              message: { type: 'string', minLength: 2, maxLength: 2000 },
              isInternal: { type: 'boolean', default: false },
              status: { type: 'string', enum: ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] },
            },
          }),
        },
        responses: {
          '201': {
            description: 'Admin reply or internal note saved',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'ticket', 'message'],
              properties: {
                ok: { type: 'boolean', const: true },
                ticket: ref('SupportTicket'),
                message: ref('SupportMessage'),
              },
            }),
          },
          '400': errorResponse('Invalid message body or status'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Support ticket not found'),
          '409': errorResponse('Message cap reached'),
          '429': errorResponse('Rate limit exceeded'),
          '500': errorResponse('Failed to save reply'),
        },
      },
    };
    paths['/api/admin/support/tickets/{id}/status'] = {
      patch: {
        operationId: 'adminUpdateSupportTicketStatus',
        summary: 'Update a support ticket workflow status (admin)',
        tags: ['Admin', 'Support'],
        security: BEARER_SECURITY,
        'x-required-role': 'admin',
        parameters: [pathParam('id', 'Support ticket ID')],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['status'],
            properties: {
              status: { type: 'string', enum: ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Support ticket status updated',
            content: jsonContent({
              type: 'object',
              required: ['ok', 'ticket'],
              properties: { ok: { type: 'boolean', const: true }, ticket: ref('SupportTicket') },
            }),
          },
          '400': errorResponse('Invalid status'),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Admin role required'),
          '404': errorResponse('Support ticket not found'),
        },
      },
    };
  }

  return paths;
}

function buildTags(flags: OpenApiModuleFlags): Array<{ name: string; description: string }> {
  const tags: Array<{ name: string; description: string }> = [
    { name: 'Health', description: 'Liveness and SQLite readiness endpoints.' },
    { name: 'Storefront', description: 'Initial storefront hydration endpoints.' },
    { name: 'Auth', description: 'Registration, login, logout, and session profile endpoints.' },
    { name: 'Catalog', description: 'Product catalog and category endpoints.' },
    { name: 'Cart', description: 'Session- and user-scoped shopping cart endpoints.' },
    { name: 'Coupons', description: 'Promotional coupon endpoints.' },
    { name: 'Reviews', description: 'Product review endpoints.' },
    { name: 'Orders', description: 'Server-authoritative checkout and order lifecycle endpoints.' },
    { name: 'Flash Sales', description: 'Time-bounded flash sale offers and admin campaign management.' },
    { name: 'Payments', description: 'Payment capabilities and hosted gateway callbacks.' },
    { name: 'Collections', description: 'Generic collection record endpoints.' },
    { name: 'Admin', description: 'Merchant administration endpoints requiring admin bearer authentication.' },
  ];
  if (flags.hasEcommerceSupport) {
    tags.push(
      { name: 'Policies', description: 'Public storefront policy documents and merchant contact metadata.' },
      { name: 'Support', description: 'Customer support ticket submission, history, and admin inbox endpoints.' },
    );
  }
  if (flags.hasSupportChat) {
    tags.push({ name: 'Support Chat', description: 'Grounded RAG support chatbot endpoint.' });
  }
  return tags;
}

export function generateOpenApiSpec(
  rawProject: Project,
  overrides?: Partial<OpenApiModuleFlags>,
): OpenApiDocument {
  const project = stripSecrets(rawProject);
  const flags = resolveOpenApiModuleFlags(project, overrides);
  const storeName = sanitizeSpecText(project.name, 'Storefront', 120);
  const description = sanitizeSpecText(
    project.description,
    `REST API contract for ${storeName} full-stack SQLite store.`,
    300,
  );

  return {
    openapi: '3.1.0',
    jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/base',
    info: {
      title: `${storeName} API`,
      version: sanitizeVersion(project.schemaVersion),
      description,
    },
    servers: [
      {
        url: 'http://127.0.0.1:4000',
        description: 'Local full-stack server',
      },
    ],
    tags: buildTags(flags),
    paths: buildPaths(flags),
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'SessionToken',
          description: 'Bearer token returned by POST /api/auth/login or POST /api/auth/register.',
        },
      },
      schemas: buildCoreSchemas(flags),
    },
  };
}

export function emitOpenApiSpecJson(
  rawProject: Project,
  overrides?: Partial<OpenApiModuleFlags>,
): string {
  return JSON.stringify(generateOpenApiSpec(rawProject, overrides), null, 2) + '\n';
}
