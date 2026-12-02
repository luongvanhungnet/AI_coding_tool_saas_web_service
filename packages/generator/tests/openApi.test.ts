import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import {
  generateFullStackBundle,
  generateFullStackZip,
  generateOpenApiSpec,
} from '../src/index.js';

interface JsonSchema {
  $ref?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  required?: string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  additionalProperties?: boolean | JsonSchema;
  minimum?: number;
  maximum?: number;
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  nullable?: boolean;
}

interface OpenApiDocument {
  openapi: string;
  jsonSchemaDialect?: string;
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  tags?: Array<{ name: string; description?: string }>;
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: {
    securitySchemes: Record<string, Record<string, unknown>>;
    schemas: Record<string, JsonSchema>;
  };
}

interface OpenApiOperation {
  operationId: string;
  summary: string;
  description?: string;
  tags: string[];
  security?: Array<Record<string, string[]>>;
  'x-required-role'?: string;
  parameters?: Array<{
    name: string;
    in: 'path' | 'query' | 'header' | 'cookie';
    required?: boolean;
    schema?: JsonSchema;
  }>;
  requestBody?: {
    required?: boolean;
    content: Record<string, { schema: JsonSchema }>;
  };
  responses: Record<
    string,
    {
      description: string;
      content?: Record<string, { schema: JsonSchema }>;
    }
  >;
}

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const;

function resolveRef(doc: OpenApiDocument, ref: string): JsonSchema {
  if (!ref.startsWith('#/')) {
    throw new Error(`Unsupported external $ref: ${ref}`);
  }
  const parts = ref
    .slice(2)
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur: unknown = doc;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object' || !(part in cur)) {
      throw new Error(`Unresolved $ref: ${ref}`);
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur as JsonSchema;
}

function collectRefs(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === '$ref' && typeof v === 'string') {
      out.push(v);
    } else {
      collectRefs(v, out);
    }
  }
  return out;
}

function matchesSchemaType(value: unknown, expectedType: string): boolean {
  if (expectedType === 'null') return value === null;
  if (expectedType === 'array') return Array.isArray(value);
  if (expectedType === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (expectedType === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expectedType === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expectedType === 'string') return typeof value === 'string';
  if (expectedType === 'boolean') return typeof value === 'boolean';
  return false;
}

function validateAgainstSchema(
  doc: OpenApiDocument,
  schema: JsonSchema,
  value: unknown,
  pathLabel = '$',
): string[] {
  const resolved = schema.$ref ? resolveRef(doc, schema.$ref) : schema;
  const errors: string[] = [];

  if (resolved.oneOf && resolved.oneOf.length > 0) {
    const branchErrors = resolved.oneOf.map((branch) =>
      validateAgainstSchema(doc, branch, value, pathLabel),
    );
    const matching = branchErrors.filter((e) => e.length === 0);
    if (matching.length === 0) {
      errors.push(`${pathLabel}: value did not match any oneOf branch (${branchErrors.map((e) => e.join('; ')).join(' | ')})`);
    }
    return errors;
  }

  if (resolved.anyOf && resolved.anyOf.length > 0) {
    const branchErrors = resolved.anyOf.map((branch) =>
      validateAgainstSchema(doc, branch, value, pathLabel),
    );
    if (!branchErrors.some((e) => e.length === 0)) {
      errors.push(`${pathLabel}: value did not match any anyOf branch`);
    }
    return errors;
  }

  if (resolved.type !== undefined) {
    const types = Array.isArray(resolved.type) ? resolved.type : [resolved.type];
    const ok = types.some((t) => matchesSchemaType(value, t));
    if (!ok) {
      errors.push(`${pathLabel}: expected type ${types.join('|')}, got ${value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value}`);
      return errors;
    }
  }

  if (resolved.const !== undefined && value !== resolved.const) {
    errors.push(`${pathLabel}: expected const ${JSON.stringify(resolved.const)}, got ${JSON.stringify(value)}`);
  }

  if (resolved.enum && !resolved.enum.includes(value)) {
    errors.push(`${pathLabel}: expected one of ${JSON.stringify(resolved.enum)}, got ${JSON.stringify(value)}`);
  }

  if (typeof value === 'number') {
    if (resolved.minimum !== undefined && value < resolved.minimum) {
      errors.push(`${pathLabel}: ${value} < minimum ${resolved.minimum}`);
    }
    if (resolved.maximum !== undefined && value > resolved.maximum) {
      errors.push(`${pathLabel}: ${value} > maximum ${resolved.maximum}`);
    }
  }

  if (Array.isArray(value) && resolved.items) {
    for (let i = 0; i < value.length; i += 1) {
      errors.push(...validateAgainstSchema(doc, resolved.items, value[i], `${pathLabel}[${i}]`));
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (resolved.required) {
      for (const reqKey of resolved.required) {
        if (!(reqKey in obj)) {
          errors.push(`${pathLabel}: missing required property "${reqKey}"`);
        }
      }
    }
    if (resolved.properties) {
      for (const [k, propSchema] of Object.entries(resolved.properties)) {
        if (k in obj && obj[k] !== undefined) {
          errors.push(...validateAgainstSchema(doc, propSchema, obj[k], `${pathLabel}.${k}`));
        }
      }
    }
    if (resolved.additionalProperties === false && resolved.properties) {
      for (const k of Object.keys(obj)) {
        if (!(k in resolved.properties)) {
          errors.push(`${pathLabel}: unexpected additional property "${k}"`);
        }
      }
    } else if (
      resolved.additionalProperties &&
      typeof resolved.additionalProperties === 'object'
    ) {
      for (const [k, v] of Object.entries(obj)) {
        if (!resolved.properties || !(k in resolved.properties)) {
          errors.push(
            ...validateAgainstSchema(doc, resolved.additionalProperties, v, `${pathLabel}.${k}`),
          );
        }
      }
    }
  }

  return errors;
}

function validateOpenApiStructure(doc: OpenApiDocument): void {
  expect(doc.openapi).toBe('3.1.0');
  expect(doc.info).toBeTruthy();
  expect(typeof doc.info.title).toBe('string');
  expect(doc.info.title.length).toBeGreaterThan(0);
  expect(typeof doc.info.version).toBe('string');
  expect(Array.isArray(doc.servers)).toBe(true);
  expect((doc.servers || []).length).toBeGreaterThan(0);

  expect(doc.components).toBeTruthy();
  expect(doc.components.securitySchemes.bearerAuth).toMatchObject({
    type: 'http',
    scheme: 'bearer',
  });

  // Required core resource schemas
  for (const requiredSchema of ['Product', 'Order', 'SupportTicket', 'HealthReady', 'ErrorResponse']) {
    expect(doc.components.schemas[requiredSchema], `Missing schema ${requiredSchema}`).toBeTruthy();
  }

  // Every $ref must resolve cleanly
  const refs = collectRefs(doc);
  expect(refs.length).toBeGreaterThan(0);
  for (const ref of refs) {
    expect(() => resolveRef(doc, ref)).not.toThrow();
  }

  // Validate paths, path parameters, unique operationIds, and status codes
  const operationIds = new Set<string>();
  const pathKeys = Object.keys(doc.paths);
  expect(pathKeys.length).toBeGreaterThanOrEqual(15);

  for (const [pathTemplate, pathItem] of Object.entries(doc.paths)) {
    expect(pathTemplate.startsWith('/api/')).toBe(true);
    const paramNames = Array.from(pathTemplate.matchAll(/\{([^}]+)\}/g)).map((m) => m[1]);

    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!op) continue;
      expect(typeof op.operationId).toBe('string');
      expect(op.operationId.length).toBeGreaterThan(0);
      expect(operationIds.has(op.operationId), `Duplicate operationId ${op.operationId}`).toBe(false);
      operationIds.add(op.operationId);

      expect(typeof op.summary).toBe('string');
      expect(op.summary.length).toBeGreaterThan(0);
      expect(Array.isArray(op.tags) && op.tags.length > 0).toBe(true);

      for (const paramName of paramNames) {
        const decl = (op.parameters || []).find((p) => p.in === 'path' && p.name === paramName);
        expect(decl, `Missing path param {${paramName}} on ${method.toUpperCase()} ${pathTemplate}`).toBeTruthy();
        expect(decl?.required).toBe(true);
      }

      const statuses = Object.keys(op.responses);
      expect(statuses.length).toBeGreaterThan(0);
      for (const status of statuses) {
        expect(/^\d{3}$/.test(status)).toBe(true);
      }
    }
  }
}

function writeBundleToTempDir(files: Record<string, string>, prefix: string): string {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(tempDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }
  const distDir = path.join(tempDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html><body><div id="root">Store</div></body></html>',
    'utf8',
  );
  const rootNodeModules = path.resolve(process.cwd(), 'node_modules');
  fs.symlinkSync(rootNodeModules, path.join(tempDir, 'node_modules'), 'junction');
  return tempDir;
}

function createVndEcommerceProject(name = 'Saigon OpenAPI Store') {
  const project = createProjectFromCompleteTemplate('project.clothing_store', name);
  project.theme.currency = 'VND';
  project.theme.locale = 'vi-VN';
  const productsCol = project.collections.find((c) => c.id === 'products');
  if (productsCol) {
    productsCol.seedData = productsCol.seedData.map((row) => ({
      ...row,
      price: 250000,
      stock: 20,
    }));
  }
  return project;
}

function signVnpayParams(params: Record<string, string>, secret: string): string {
  const keys = Object.keys(params)
    .filter((k) => k.startsWith('vnp_') && k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType' && params[k] !== '')
    .sort();
  const signData = keys
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`)
    .join('&');
  return crypto.createHmac('sha512', secret).update(Buffer.from(signData, 'utf8')).digest('hex');
}

async function getFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForServerReady(baseUrl: string, proc: ChildProcess): Promise<boolean> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (proc.exitCode !== null) return false;
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

async function stopServer(proc: ChildProcess | null): Promise<void> {
  if (!proc) return;
  if (proc.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2000);
      proc.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      proc.kill();
    });
  }
}

describe('T14 — OpenAPI 3.1 contract emission & live route conformance', () => {
  it('emits valid OpenAPI 3.1.0 backend/openapi.json and dynamically omits disabled optional modules', () => {
    // 1. VND e-commerce storefront: core + support tickets/policies + support chat + VNPay
    const vndStore = createVndEcommerceProject();
    const vndFiles = generateFullStackBundle(vndStore);
    expect(vndFiles['backend/openapi.json']).toBeTruthy();
    const vndSpec = JSON.parse(vndFiles['backend/openapi.json']) as OpenApiDocument;
    validateOpenApiStructure(vndSpec);

    expect(vndSpec.paths['/api/health']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/health/ready']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/products']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/support-chat']?.post).toBeTruthy();
    expect(vndSpec.paths['/api/policies']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/support/tickets']?.post).toBeTruthy();
    expect(vndSpec.paths['/api/admin/support/tickets']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/payments/config']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/payments/vnpay/status/{txnRef}']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/payments/vnpay/return']?.get).toBeTruthy();
    expect(vndSpec.paths['/api/payments/vnpay/ipn']?.get).toBeTruthy();

    // Verify bearerAuth security annotations on authenticated & admin routes
    expect(vndSpec.paths['/api/auth/me']?.get?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/orders']?.get?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/admin/orders']?.get?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/admin/products']?.post?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/admin/analytics']?.get?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/admin/support/tickets']?.get?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/support/tickets']?.get?.security).toEqual([{ bearerAuth: [] }]);
    expect(vndSpec.paths['/api/health']?.get?.security).toBeUndefined();
    expect(vndSpec.paths['/api/products']?.get?.security).toBeUndefined();

    // 2. USD e-commerce storefront: includes support & support-chat, dynamically omits VNPay routes
    const usdStore = createProjectFromCompleteTemplate('project.clothing_store', 'USD Apparel');
    const usdFiles = generateFullStackBundle(usdStore);
    const usdSpec = JSON.parse(usdFiles['backend/openapi.json']) as OpenApiDocument;
    validateOpenApiStructure(usdSpec);

    expect(usdSpec.paths['/api/support-chat']?.post).toBeTruthy();
    expect(usdSpec.paths['/api/support/tickets']?.post).toBeTruthy();
    expect(usdSpec.paths['/api/payments/config']?.get).toBeTruthy();
    expect(usdSpec.paths['/api/payments/vnpay/status/{txnRef}']).toBeUndefined();
    expect(usdSpec.paths['/api/payments/vnpay/return']).toBeUndefined();
    expect(usdSpec.paths['/api/payments/vnpay/ipn']).toBeUndefined();

    // 3. Non-ecommerce project (USD): omits support tickets, policies, support chat, AND VNPay
    const expenseProj = createProjectFromCompleteTemplate('project.expense_manager', 'Expense Tracker');
    const expenseFiles = generateFullStackBundle(expenseProj);
    const expenseSpec = JSON.parse(expenseFiles['backend/openapi.json']) as OpenApiDocument;
    validateOpenApiStructure(expenseSpec);

    expect(expenseSpec.paths['/api/health/ready']?.get).toBeTruthy();
    expect(expenseSpec.paths['/api/auth/login']?.post).toBeTruthy();
    expect(expenseSpec.paths['/api/support-chat']).toBeUndefined();
    expect(expenseSpec.paths['/api/policies']).toBeUndefined();
    expect(expenseSpec.paths['/api/policies/{slug}']).toBeUndefined();
    expect(expenseSpec.paths['/api/support/tickets']).toBeUndefined();
    expect(expenseSpec.paths['/api/admin/support/tickets']).toBeUndefined();
    expect(expenseSpec.paths['/api/payments/vnpay/status/{txnRef}']).toBeUndefined();
    expect(expenseSpec.paths['/api/payments/vnpay/return']).toBeUndefined();
    expect(expenseSpec.paths['/api/payments/vnpay/ipn']).toBeUndefined();

    // 4. Explicit feature overrides also dynamically omit disabled modules
    const customSpec = generateOpenApiSpec(vndStore, { hasVnpay: false, hasSupportChat: false });
    validateOpenApiStructure(customSpec as unknown as OpenApiDocument);
    expect(customSpec.paths['/api/payments/vnpay/ipn']).toBeUndefined();
    expect(customSpec.paths['/api/support-chat']).toBeUndefined();
    expect(customSpec.paths['/api/support/tickets']).toBeTruthy();
  });

  it('includes backend/openapi.json in full-stack ZIP exports without secrets', async () => {
    const project = createProjectFromCompleteTemplate('project.expense_manager', 'Zip OpenAPI Store') as any;
    project.apiKey = 'sk-zip-secret-999';
    const zipBytes = await generateFullStackZip(project);
    const zip = await JSZip.loadAsync(zipBytes);
    const entry = zip.file('backend/openapi.json');
    expect(entry).toBeTruthy();
    const text = await entry!.async('string');
    expect(text).not.toContain('sk-zip-secret-999');
    const parsed = JSON.parse(text) as OpenApiDocument;
    validateOpenApiStructure(parsed);
  });

  it('never leaks secrets, private keys, passwords, or internal filesystem paths into backend/openapi.json', () => {
    const project = createVndEcommerceProject('Safe Store /home/devadmin/private/repo') as any;
    project.apiKey = 'sk-deepseek-super-secret-9999';
    project.vnpHashSecret = 'vnp-secret-must-not-leak-2026';
    project.description =
      'Store powered by sk-live-secret-token-123 at /var/www/internal/app and C:\\Users\\admin\\keys\\priv.pem -----BEGIN PRIVATE KEY-----MIIEvgIBADANBg-----END PRIVATE KEY-----';

    const files = generateFullStackBundle(project);
    const rawSpec = files['backend/openapi.json'];
    expect(rawSpec).toBeTruthy();

    expect(rawSpec).not.toContain('sk-deepseek-super-secret-9999');
    expect(rawSpec).not.toContain('sk-live-secret-token-123');
    expect(rawSpec).not.toContain('vnp-secret-must-not-leak-2026');
    expect(rawSpec).not.toContain('BEGIN PRIVATE KEY');
    expect(rawSpec).not.toContain('MIIEvgIBADANBg');
    expect(rawSpec).not.toContain('Admin1234!');
    expect(rawSpec).not.toContain('/home/devadmin');
    expect(rawSpec).not.toContain('/var/www/internal');
    expect(rawSpec).not.toContain('C:\\\\Users\\\\admin');
    expect(rawSpec).not.toContain(process.cwd());
    expect(rawSpec).not.toContain('.server-secret');
  });

  it('verifies via live Fastify app.inject() that every documented GET/POST public & admin route conforms to backend/openapi.json', async () => {
    const project = createVndEcommerceProject('Conformance VND Store');
    const files = generateFullStackBundle(project);
    const spec = JSON.parse(files['backend/openapi.json']) as OpenApiDocument;
    validateOpenApiStructure(spec);

    const tempDir = writeBundleToTempDir(files, 'tf-openapi-inject-');
    const vnpaySecret = 'sandbox-vnpay-conformance-secret-2026';
    const vnpayTmn = 'CONF210';

    const envKeys = [
      'VNPAY_TMN_CODE',
      'VNPAY_HASH_SECRET',
      'VNPAY_PAYMENT_URL',
      'VNPAY_RETURN_URL',
      'LOG_LEVEL',
      'DEEPSEEK_API_KEY',
    ] as const;
    const prevEnv: Record<string, string | undefined> = {};
    for (const k of envKeys) prevEnv[k] = process.env[k];

    process.env.VNPAY_TMN_CODE = vnpayTmn;
    process.env.VNPAY_HASH_SECRET = vnpaySecret;
    process.env.VNPAY_PAYMENT_URL = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
    process.env.VNPAY_RETURN_URL = 'http://127.0.0.1:4000/api/payments/vnpay/return';
    process.env.LOG_LEVEL = 'silent';
    delete process.env.DEEPSEEK_API_KEY;

    let app: any = null;
    let db: any = null;
    try {
      const serverUrl = pathToFileURL(path.join(tempDir, 'server', 'index.mjs')).href;
      const mod = await import(serverUrl);
      app = mod.app;
      db = mod.db;
      expect(app).toBeTruthy();
      expect(typeof app.inject).toBe('function');
      await app.ready();

      const testedOperations = new Set<string>();

      async function assertInjectConforms(opts: {
        method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
        pathTemplate: string;
        url: string;
        headers?: Record<string, string>;
        payload?: unknown;
        expectedStatus?: number | number[];
      }) {
        const methodLower = opts.method.toLowerCase();
        const op = spec.paths[opts.pathTemplate]?.[methodLower];
        expect(op, `Undocumented operation ${opts.method} ${opts.pathTemplate}`).toBeTruthy();

        const res = await app.inject({
          method: opts.method,
          url: opts.url,
          headers: opts.headers,
          payload: opts.payload,
        });

        const statusStr = String(res.statusCode);
        if (opts.expectedStatus !== undefined) {
          const allowed = Array.isArray(opts.expectedStatus)
            ? opts.expectedStatus
            : [opts.expectedStatus];
          expect(
            allowed,
            `${opts.method} ${opts.url} returned ${res.statusCode}, body=${res.body}`,
          ).toContain(res.statusCode);
        }

        const responseSpec = op.responses[statusStr];
        expect(
          responseSpec,
          `${opts.method} ${opts.pathTemplate} returned undocumented status ${statusStr}: ${res.body}`,
        ).toBeTruthy();

        const jsonSchema = responseSpec.content?.['application/json']?.schema;
        let parsedBody: any = null;
        if (jsonSchema) {
          parsedBody = res.json();
          const schemaErrors = validateAgainstSchema(docForValidation(), jsonSchema, parsedBody);
          expect(
            schemaErrors,
            `Schema mismatch on ${opts.method} ${opts.url} (${statusStr}): ${schemaErrors.join('; ')} | body=${JSON.stringify(parsedBody)}`,
          ).toEqual([]);
        }

        testedOperations.add(`${opts.method} ${opts.pathTemplate}`);
        return { res, body: parsedBody };
      }

      function docForValidation() {
        return spec;
      }

      // 1. Health & Storefront public GETs
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/health', url: '/api/health', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/health/ready', url: '/api/health/ready', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/bootstrap', url: '/api/bootstrap', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/server-time', url: '/api/server-time', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/flash-sales', url: '/api/flash-sales', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/payments/config', url: '/api/payments/config', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/categories', url: '/api/categories', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/coupons', url: '/api/coupons', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/reviews', url: '/api/reviews', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/policies', url: '/api/policies', expectedStatus: 200 });
      await assertInjectConforms({ method: 'GET', pathTemplate: '/api/policies/{slug}', url: '/api/policies/shipping', expectedStatus: 200 });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/collections/{collectionId}/records',
        url: '/api/collections/products/records',
        expectedStatus: 200,
      });

      const productsRes = await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/products',
        url: '/api/products',
        expectedStatus: 200,
      });
      const firstProductId = productsRes.body.products[0].id;
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/products/{id}',
        url: `/api/products/${encodeURIComponent(firstProductId)}`,
        expectedStatus: 200,
      });

      // 2. Auth: Login as demo admin, register a customer, check /api/auth/me
      const adminLogin = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/auth/login',
        url: '/api/auth/login',
        payload: { email: 'admin@store.com', password: 'Admin1234!' },
        expectedStatus: 200,
      });
      const adminAuth = { authorization: `Bearer ${adminLogin.body.token}` };

      const customerReg = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/auth/register',
        url: '/api/auth/register',
        payload: { name: 'Linh Customer', email: 'linh@example.com', password: 'CustomerPass123!' },
        expectedStatus: 200,
      });
      const customerAuth = { authorization: `Bearer ${customerReg.body.token}` };

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/auth/me',
        url: '/api/auth/me',
        headers: customerAuth,
        expectedStatus: 200,
      });

      // 3. Cart public / session routes
      const cartHeaders = { 'x-cart-session': 'openapi-test-session' };
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/cart',
        url: '/api/cart',
        headers: cartHeaders,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/cart/items',
        url: '/api/cart/items',
        headers: cartHeaders,
        payload: { productId: firstProductId, quantity: 1 },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'PATCH',
        pathTemplate: '/api/cart/items/{id}',
        url: `/api/cart/items/${encodeURIComponent(`ci_${firstProductId}`)}`,
        headers: cartHeaders,
        payload: { quantity: 2 },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'DELETE',
        pathTemplate: '/api/cart/items/{id}',
        url: `/api/cart/items/${encodeURIComponent(`ci_${firstProductId}`)}`,
        headers: cartHeaders,
        expectedStatus: 200,
      });

      // 4. Customer review & checkout (both /api/checkout and /api/orders)
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/reviews',
        url: '/api/reviews',
        headers: customerAuth,
        payload: { productId: firstProductId, rating: 5, comment: 'Great quality garment!' },
        expectedStatus: 200,
      });

      const checkoutRes = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/checkout',
        url: '/api/checkout',
        headers: customerAuth,
        payload: {
          customerName: 'Linh Customer',
          customerEmail: 'linh@example.com',
          shippingAddress: '101 Le Loi, HCMC',
          paymentMethod: 'VNPay',
          items: [{ productId: firstProductId, quantity: 1 }],
        },
        expectedStatus: 200,
      });
      const vnpayOrderId = checkoutRes.body.order.id;
      const vnpayTxnRef = checkoutRes.body.payment.txnRef;
      const vnpayAmountVnp = String(checkoutRes.body.payment.amountVnp);

      const codOrderRes = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/orders',
        url: '/api/orders',
        headers: customerAuth,
        payload: {
          customerName: 'Linh Customer',
          customerEmail: 'linh@example.com',
          shippingAddress: '101 Le Loi, HCMC',
          paymentMethod: 'Cash on Delivery',
          items: [{ productId: firstProductId, quantity: 1 }],
        },
        expectedStatus: 200,
      });
      const codOrderId = codOrderRes.body.order.id;

      // 5. VNPay status, return, and IPN endpoints
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/payments/vnpay/status/{txnRef}',
        url: `/api/payments/vnpay/status/${encodeURIComponent(vnpayTxnRef)}`,
        expectedStatus: 200,
      });

      const vnpReturnParams: Record<string, string> = {
        vnp_Amount: vnpayAmountVnp,
        vnp_ResponseCode: '00',
        vnp_TmnCode: vnpayTmn,
        vnp_TransactionNo: '14000001',
        vnp_TransactionStatus: '00',
        vnp_TxnRef: vnpayTxnRef,
      };
      const vnpReturnSig = signVnpayParams(vnpReturnParams, vnpaySecret);
      const vnpReturnQs =
        Object.entries(vnpReturnParams)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
          .join('&') + `&vnp_SecureHash=${vnpReturnSig}&format=json`;

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/payments/vnpay/return',
        url: `/api/payments/vnpay/return?${vnpReturnQs}`,
        headers: { accept: 'application/json' },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/payments/vnpay/ipn',
        url: `/api/payments/vnpay/ipn?${vnpReturnQs}`,
        expectedStatus: 200,
      });

      // 6. Customer orders & support tickets & support chat
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/orders',
        url: '/api/orders',
        headers: customerAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/orders/{id}',
        url: `/api/orders/${encodeURIComponent(vnpayOrderId)}`,
        headers: customerAuth,
        expectedStatus: 200,
      });

      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/support-chat',
        url: '/api/support-chat',
        payload: { question: 'Where is my order #ORD-1234?' },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/support-chat',
        url: '/api/support-chat',
        payload: { question: '' },
        expectedStatus: 400,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/support-chat',
        url: '/api/support-chat',
        payload: { question: 'What is your return policy and shipping timeframe?' },
        expectedStatus: 503,
      });

      const createdTicket = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/support/tickets',
        url: '/api/support/tickets',
        headers: customerAuth,
        payload: {
          category: 'shipping',
          orderRef: vnpayOrderId,
          subject: 'Delivery window question',
          message: 'Can you deliver after 5pm?',
        },
        expectedStatus: 201,
      });
      const ticketId = createdTicket.body.ticket.id;

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/support/tickets',
        url: '/api/support/tickets',
        headers: customerAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/support/tickets/{id}',
        url: `/api/support/tickets/${encodeURIComponent(ticketId)}`,
        headers: customerAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/support/tickets/{id}/messages',
        url: `/api/support/tickets/${encodeURIComponent(ticketId)}/messages`,
        headers: customerAuth,
        payload: { body: 'Any afternoon slot works for me.' },
        expectedStatus: 201,
      });

      // 7. Admin routes: products, coupons, orders, flash sales, analytics, audit logs, collections, support
      const createdProdAlias = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/products',
        url: '/api/products',
        headers: adminAuth,
        payload: { name: 'Linen Scarf', category: 'Accessories', price: 120000, stock: 10 },
        expectedStatus: 200,
      });
      const createdProdAdmin = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/admin/products',
        url: '/api/admin/products',
        headers: adminAuth,
        payload: { name: 'Silk Tie', category: 'Accessories', price: 150000, stock: 8 },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'PATCH',
        pathTemplate: '/api/admin/products/{id}',
        url: `/api/admin/products/${encodeURIComponent(createdProdAdmin.body.id)}`,
        headers: adminAuth,
        payload: { price: 160000, stock: 12 },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'DELETE',
        pathTemplate: '/api/admin/products/{id}',
        url: `/api/admin/products/${encodeURIComponent(createdProdAlias.body.id)}`,
        headers: adminAuth,
        expectedStatus: 200,
      });

      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/coupons',
        url: '/api/coupons',
        headers: adminAuth,
        payload: { code: 'OPENAPI15', type: 'percent', value: 15, minOrder: 50000, active: true },
        expectedStatus: 200,
      });

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/orders',
        url: '/api/admin/orders',
        headers: adminAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'PATCH',
        pathTemplate: '/api/orders/{id}/status',
        url: `/api/orders/${encodeURIComponent(vnpayOrderId)}/status`,
        headers: adminAuth,
        payload: { status: 'Processing' },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'PATCH',
        pathTemplate: '/api/admin/orders/{id}/status',
        url: `/api/admin/orders/${encodeURIComponent(vnpayOrderId)}/status`,
        headers: adminAuth,
        payload: { status: 'Shipped' },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/admin/orders/expire',
        url: '/api/admin/orders/expire',
        headers: adminAuth,
        payload: { orderId: codOrderId },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/admin/orders/expire',
        url: '/api/admin/orders/expire',
        headers: adminAuth,
        payload: {},
        expectedStatus: 200,
      });

      const startsAt = new Date(Date.now() - 60_000).toISOString();
      const endsAt = new Date(Date.now() + 3_600_000).toISOString();
      const createdSale = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/admin/flash-sales',
        url: '/api/admin/flash-sales',
        headers: adminAuth,
        payload: {
          title: 'OpenAPI Flash Deal',
          productId: firstProductId,
          discountType: 'percent',
          discountValue: 15,
          startsAt,
          endsAt,
          quotaTotal: 5,
          maxPerOrder: 2,
        },
        expectedStatus: 201,
      });
      const saleId = createdSale.body.sale.id;

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/flash-sales',
        url: '/api/admin/flash-sales',
        headers: adminAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/flash-sales/{id}',
        url: `/api/admin/flash-sales/${encodeURIComponent(saleId)}`,
        headers: adminAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'PATCH',
        pathTemplate: '/api/admin/flash-sales/{id}',
        url: `/api/admin/flash-sales/${encodeURIComponent(saleId)}`,
        headers: adminAuth,
        payload: { title: 'Updated OpenAPI Flash Deal' },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'DELETE',
        pathTemplate: '/api/admin/flash-sales/{id}',
        url: `/api/admin/flash-sales/${encodeURIComponent(saleId)}`,
        headers: adminAuth,
        expectedStatus: 200,
      });

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/analytics',
        url: '/api/admin/analytics',
        headers: adminAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/audit-logs',
        url: '/api/admin/audit-logs',
        headers: adminAuth,
        expectedStatus: 200,
      });

      const customRec = await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/collections/{collectionId}/records',
        url: '/api/collections/banners/records',
        headers: adminAuth,
        payload: { title: 'Winter Sale Banner', active: true },
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'DELETE',
        pathTemplate: '/api/collections/{collectionId}/records/{id}',
        url: `/api/collections/banners/records/${encodeURIComponent(customRec.body.record.id)}`,
        headers: adminAuth,
        expectedStatus: 200,
      });

      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/support/tickets',
        url: '/api/admin/support/tickets',
        headers: adminAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'GET',
        pathTemplate: '/api/admin/support/tickets/{id}',
        url: `/api/admin/support/tickets/${encodeURIComponent(ticketId)}`,
        headers: adminAuth,
        expectedStatus: 200,
      });
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/admin/support/tickets/{id}/messages',
        url: `/api/admin/support/tickets/${encodeURIComponent(ticketId)}/messages`,
        headers: adminAuth,
        payload: { body: 'We scheduled evening delivery for you.', isInternal: false },
        expectedStatus: 201,
      });
      await assertInjectConforms({
        method: 'PATCH',
        pathTemplate: '/api/admin/support/tickets/{id}/status',
        url: `/api/admin/support/tickets/${encodeURIComponent(ticketId)}/status`,
        headers: adminAuth,
        payload: { status: 'resolved' },
        expectedStatus: 200,
      });

      // 8. Verify every bearerAuth-protected GET/POST route actually enforces 401 when unauthenticated
      //    and admin-role routes enforce 403 for a regular customer token!
      const allDocumentedGetPost: string[] = [];
      for (const [pathTemplate, pathItem] of Object.entries(spec.paths)) {
        for (const method of ['get', 'post'] as const) {
          const op = pathItem[method];
          if (!op) continue;
          const key = `${method.toUpperCase()} ${pathTemplate}`;
          allDocumentedGetPost.push(key);

          const requiresBearer = Boolean(op.security?.some((s) => 'bearerAuth' in s));
          if (requiresBearer) {
            const sampleUrl = pathTemplate
              .replace('{id}', encodeURIComponent(ticketId))
              .replace('{collectionId}', 'banners')
              .replace('{txnRef}', encodeURIComponent(vnpayTxnRef))
              .replace('{slug}', 'shipping');

            const unauthRes = await app.inject({
              method: method.toUpperCase(),
              url: sampleUrl,
              payload: method === 'post' ? {} : undefined,
            });
            expect(unauthRes.statusCode, `Expected 401 for unauthenticated ${key}`).toBe(401);
            expect(op.responses['401'], `Missing 401 response doc on ${key}`).toBeTruthy();
            const errSchema = op.responses['401']?.content?.['application/json']?.schema;
            if (errSchema) {
              expect(validateAgainstSchema(spec, errSchema, unauthRes.json())).toEqual([]);
            }

            if (op['x-required-role'] === 'admin') {
              const forbiddenRes = await app.inject({
                method: method.toUpperCase(),
                url: sampleUrl,
                headers: customerAuth,
                payload: method === 'post' ? {} : undefined,
              });
              expect(forbiddenRes.statusCode, `Expected 403 for non-admin on ${key}`).toBe(403);
              expect(op.responses['403'], `Missing 403 response doc on ${key}`).toBeTruthy();
              const forbSchema = op.responses['403']?.content?.['application/json']?.schema;
              if (forbSchema) {
                expect(validateAgainstSchema(spec, forbSchema, forbiddenRes.json())).toEqual([]);
              }
            }
          }
        }
      }

      // 9. Logout last (so customerAuth stayed valid for 403 checks above)
      await assertInjectConforms({
        method: 'POST',
        pathTemplate: '/api/auth/logout',
        url: '/api/auth/logout',
        headers: customerAuth,
        expectedStatus: 200,
      });

      // Assert 100% coverage of EVERY documented GET and POST operation in backend/openapi.json
      const untestedGetPost = allDocumentedGetPost.filter((op) => !testedOperations.has(op));
      expect(untestedGetPost).toEqual([]);

      // Verify every documented route exists on the live Fastify router
      for (const [pathTemplate, pathItem] of Object.entries(spec.paths)) {
        const fastifyUrl = pathTemplate.replace(/\{([^}]+)\}/g, ':$1');
        for (const method of HTTP_METHODS) {
          if (!pathItem[method]) continue;
          expect(
            app.hasRoute({ method: method.toUpperCase(), url: fastifyUrl }),
            `Documented route missing from Fastify router: ${method.toUpperCase()} ${fastifyUrl}`,
          ).toBe(true);
        }
      }
    } finally {
      for (const k of envKeys) {
        if (prevEnv[k] === undefined) delete process.env[k];
        else process.env[k] = prevEnv[k];
      }
      if (app) {
        try {
          await app.close();
        } catch {
          // ignore close error
        }
      }
      if (db) {
        try {
          db.close();
        } catch {
          // ignore close error
        }
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('verifies omitted optional modules return 404 on a live HTTP server for a non-ecommerce project', async () => {
    const project = createProjectFromCompleteTemplate('project.expense_manager', 'Minimal Budget API');
    const files = generateFullStackBundle(project);
    const spec = JSON.parse(files['backend/openapi.json']) as OpenApiDocument;
    validateOpenApiStructure(spec);

    const tempDir = writeBundleToTempDir(files, 'tf-openapi-http-');
    const port = await getFreePort();
    const serverProc = spawn(process.execPath, ['server/index.mjs'], {
      cwd: tempDir,
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LOG_LEVEL: 'silent' },
      stdio: 'pipe',
    });

    try {
      const baseUrl = `http://127.0.0.1:${port}`;
      const ready = await waitForServerReady(baseUrl, serverProc);
      expect(ready).toBe(true);

      // Core documented endpoints conform over live HTTP
      const readyRes = await fetch(`${baseUrl}/api/health/ready`);
      expect(readyRes.status).toBe(200);
      const readyJson = await readyRes.json();
      expect(
        validateAgainstSchema(
          spec,
          spec.paths['/api/health/ready'].get.responses['200'].content!['application/json'].schema,
          readyJson,
        ),
      ).toEqual([]);

      // Disabled optional routes are absent from openapi.json AND 404 on the live server
      expect(spec.paths['/api/support-chat']).toBeUndefined();
      expect(spec.paths['/api/policies']).toBeUndefined();
      expect(spec.paths['/api/support/tickets']).toBeUndefined();

      const supportChatRes = await fetch(`${baseUrl}/api/support-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'Hello' }),
      });
      expect(supportChatRes.status).toBe(404);

      const policiesRes = await fetch(`${baseUrl}/api/policies`);
      expect(policiesRes.status).toBe(404);

      const ticketsRes = await fetch(`${baseUrl}/api/support/tickets`);
      expect(ticketsRes.status).toBe(404);
    } finally {
      await stopServer(serverProc);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
