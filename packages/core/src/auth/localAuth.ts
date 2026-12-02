import { MemoryStorageAdapter, type StorageAdapter } from '../data/store.js';
import type { AuthUser } from '../registry/types.js';
import { deepClone, sanitizeText } from '../security/validators.js';
import { sanitizeAuthUserProfile } from './companion.js';

interface StoredAuthRecord extends AuthUser {
  saltHex: string;
  hashHex: string;
}

interface StoredSessionRecord {
  jti: string;
  token: string;
  userId: string;
  issuedAt: number;
  expiresAt: number;
}

interface RevokedSessionRecord {
  jti: string;
  revokedAt: number;
  expiresAt: number;
}

export interface LocalAuthSession {
  token: string;
  user: AuthUser;
  issuedAt: number;
  expiresAt: number;
}

export interface LocalAuthVerifyResult {
  ok: boolean;
  status: 200 | 401;
  user?: AuthUser;
  expiresAt?: number;
  error?: string;
}

export const DEFAULT_LOCAL_AUTH_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_REVOKED_ENTRIES = 200;
const PBKDF2_DERIVED_BYTES = 32;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_RE = /^[0-9a-fA-F]+$/;

interface NodeCryptoTimingSafeLike {
  timingSafeEqual: (a: ArrayBufferView, b: ArrayBufferView) => boolean;
}

let nodeCryptoPromise: Promise<NodeCryptoTimingSafeLike | null> | null = null;

function loadNodeCrypto(): Promise<NodeCryptoTimingSafeLike | null> {
  if (nodeCryptoPromise) return nodeCryptoPromise;
  if (typeof process === 'undefined' || !process.versions?.node) {
    nodeCryptoPromise = Promise.resolve(null);
    return nodeCryptoPromise;
  }
  const nodeCryptoSpecifier = 'node:' + 'crypto';
  nodeCryptoPromise = import(/* @vite-ignore */ nodeCryptoSpecifier)
    .then((mod: Record<string, unknown>) => {
      const candidate = (mod.default ?? mod) as Partial<NodeCryptoTimingSafeLike>;
      if (typeof candidate?.timingSafeEqual === 'function') {
        return candidate as NodeCryptoTimingSafeLike;
      }
      return null;
    })
    .catch(() => null);
  return nodeCryptoPromise;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function decodeHexStrict(hex: string): Uint8Array | null {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !HEX_RE.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualBytesSync(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength === 0 || a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): Promise<boolean> {
  if (a.byteLength === 0 || a.byteLength !== b.byteLength) return false;
  const nodeCrypto = await loadNodeCrypto();
  if (nodeCrypto) {
    const bufA =
      typeof Buffer !== 'undefined' ? Buffer.from(a.buffer, a.byteOffset, a.byteLength) : a;
    const bufB =
      typeof Buffer !== 'undefined' ? Buffer.from(b.buffer, b.byteOffset, b.byteLength) : b;
    return nodeCrypto.timingSafeEqual(bufA, bufB);
  }
  return constantTimeEqualBytesSync(a, b);
}

export async function constantTimeEqualHex(aHex: string, bHex: string): Promise<boolean> {
  const aBytes = decodeHexStrict(aHex);
  const bBytes = decodeHexStrict(bHex);
  if (!aBytes || !bBytes || aBytes.byteLength !== bBytes.byteLength) {
    return false;
  }
  return constantTimeEqualBytes(aBytes, bBytes);
}

async function derivePbkdf2Bytes(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this environment.');
  }
  const enc = new TextEncoder().encode(password);
  const keyMaterial = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 10000,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_DERIVED_BYTES * 8,
  );
  return new Uint8Array(derived);
}

export async function hashPasswordPbkdf2(
  password: string,
  salt?: Uint8Array,
): Promise<{ saltHex: string; hashHex: string }> {
  const actualSalt = salt ?? globalThis.crypto.getRandomValues(new Uint8Array(16));
  const derivedBytes = await derivePbkdf2Bytes(password, actualSalt);
  return {
    saltHex: toHex(actualSalt),
    hashHex: toHex(derivedBytes),
  };
}

export async function verifyPasswordPbkdf2(
  password: string,
  saltHex: string,
  expectedHashHex: string,
): Promise<boolean> {
  if (typeof password !== 'string') return false;
  const saltBytes = decodeHexStrict(saltHex);
  const expectedBytes = decodeHexStrict(expectedHashHex);
  if (!saltBytes || !expectedBytes || expectedBytes.byteLength !== PBKDF2_DERIVED_BYTES) {
    return false;
  }
  const candidateBytes = await derivePbkdf2Bytes(password, saltBytes);
  return constantTimeEqualBytes(candidateBytes, expectedBytes);
}

function stripHash(rec: StoredAuthRecord): AuthUser {
  return sanitizeAuthUserProfile(rec as unknown as Record<string, unknown>);
}

function generateSessionToken(): { jti: string; token: string } {
  const jti = toHex(globalThis.crypto.getRandomValues(new Uint8Array(12)));
  const secret = toHex(globalThis.crypto.getRandomValues(new Uint8Array(24)));
  return { jti, token: `${jti}.${secret}` };
}

function parseSessionToken(rawToken: string): { token: string; jti: string } | null {
  if (typeof rawToken !== 'string') return null;
  const stripped = rawToken.startsWith('Bearer ') ? rawToken.slice(7).trim() : rawToken.trim();
  const parts = stripped.split('.');
  if (parts.length !== 2) return null;
  const [jti, secret] = parts;
  if (!jti || !secret || !HEX_RE.test(jti) || !HEX_RE.test(secret)) return null;
  return { token: stripped, jti };
}

export class LocalAuthEngine {
  private storage: StorageAdapter;
  private usersKey: string;
  private sessionKey: string;
  private revokedKey: string;
  private sessionTtlMs: number;
  private now: () => number;
  private users: StoredAuthRecord[] = [];
  private currentUser: AuthUser | null = null;
  private currentSession: StoredSessionRecord | null = null;
  private revokedSessions: RevokedSessionRecord[] = [];

  constructor(options: {
    namespace: string;
    storage?: StorageAdapter;
    sessionTtlMs?: number;
    now?: () => number;
  }) {
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.usersKey = `tf_auth_${options.namespace}_users`;
    this.sessionKey = `tf_auth_${options.namespace}_session`;
    this.revokedKey = `tf_auth_${options.namespace}_revoked`;
    this.sessionTtlMs =
      typeof options.sessionTtlMs === 'number' && Number.isFinite(options.sessionTtlMs) && options.sessionTtlMs > 0
        ? options.sessionTtlMs
        : DEFAULT_LOCAL_AUTH_SESSION_TTL_MS;
    this.now = options.now ?? (() => Date.now());
    this.load();
  }

  private load(): void {
    const nowMs = this.now();

    try {
      const rawUsers = this.storage.getItem(this.usersKey);
      this.users = rawUsers ? (JSON.parse(rawUsers) as StoredAuthRecord[]) : [];
      if (!Array.isArray(this.users)) this.users = [];
    } catch {
      this.users = [];
    }

    try {
      const rawRevoked = this.storage.getItem(this.revokedKey);
      const parsed = rawRevoked ? (JSON.parse(rawRevoked) as RevokedSessionRecord[]) : [];
      this.revokedSessions = Array.isArray(parsed)
        ? parsed.filter(
            (r) =>
              r &&
              typeof r.jti === 'string' &&
              typeof r.expiresAt === 'number' &&
              Number.isFinite(r.expiresAt),
          )
        : [];
    } catch {
      this.revokedSessions = [];
    }

    try {
      const rawSession = this.storage.getItem(this.sessionKey);
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as Partial<StoredSessionRecord>;
        const expiresAt = typeof parsed?.expiresAt === 'number' && Number.isFinite(parsed.expiresAt)
          ? parsed.expiresAt
          : null;
        const issuedAt = typeof parsed?.issuedAt === 'number' && Number.isFinite(parsed.issuedAt)
          ? parsed.issuedAt
          : nowMs;
        const jti = typeof parsed?.jti === 'string' ? parsed.jti : '';
        const token = typeof parsed?.token === 'string' ? parsed.token : '';
        const matched = parsed?.userId ? this.users.find((u) => u.id === parsed.userId) : undefined;

        if (
          matched &&
          expiresAt !== null &&
          expiresAt > nowMs &&
          jti &&
          token &&
          !this.isJtiRevoked(jti)
        ) {
          this.currentUser = stripHash(matched);
          this.currentSession = {
            jti,
            token,
            userId: matched.id,
            issuedAt,
            expiresAt,
          };
        } else {
          this.clearActiveSession();
        }
      } else {
        this.currentUser = null;
        this.currentSession = null;
      }
    } catch {
      this.clearActiveSession();
    }
  }

  private persistUsers(): void {
    this.storage.setItem(this.usersKey, JSON.stringify(this.users));
  }

  private persistRevoked(): void {
    if (this.revokedSessions.length > MAX_REVOKED_ENTRIES) {
      const nowMs = this.now();
      const activeRevoked = this.revokedSessions.filter((r) => r.expiresAt > nowMs);
      this.revokedSessions = (activeRevoked.length > 0 ? activeRevoked : this.revokedSessions).slice(
        -MAX_REVOKED_ENTRIES,
      );
    }
    this.storage.setItem(this.revokedKey, JSON.stringify(this.revokedSessions));
  }

  private isJtiRevoked(jti: string): boolean {
    return this.revokedSessions.some((entry) => entry.jti === jti);
  }

  private clearActiveSession(): void {
    this.currentUser = null;
    this.currentSession = null;
    this.storage.removeItem(this.sessionKey);
  }

  private issueSession(user: AuthUser): StoredSessionRecord {
    const issuedAt = this.now();
    const expiresAt = issuedAt + this.sessionTtlMs;
    const { jti, token } = generateSessionToken();
    const session: StoredSessionRecord = {
      jti,
      token,
      userId: user.id,
      issuedAt,
      expiresAt,
    };
    this.currentUser = deepClone(user);
    this.currentSession = session;
    this.storage.setItem(this.sessionKey, JSON.stringify(session));
    return session;
  }

  private ensureValidActiveSession(): boolean {
    if (!this.currentSession || !this.currentUser) return false;
    if (this.isJtiRevoked(this.currentSession.jti) || this.currentSession.expiresAt <= this.now()) {
      this.clearActiveSession();
      return false;
    }
    return true;
  }

  getCurrentUser(): AuthUser | null {
    if (!this.ensureValidActiveSession() || !this.currentUser) return null;
    return deepClone(this.currentUser);
  }

  getCurrentSession(): LocalAuthSession | null {
    if (!this.ensureValidActiveSession() || !this.currentSession || !this.currentUser) return null;
    return {
      token: this.currentSession.token,
      user: deepClone(this.currentUser),
      issuedAt: this.currentSession.issuedAt,
      expiresAt: this.currentSession.expiresAt,
    };
  }

  listUsers(): AuthUser[] {
    return this.users.map(stripHash);
  }

  async ensureDemoUser(demo: {
    name: string;
    email: string;
    password: string;
    role?: string;
  }): Promise<void> {
    const email = demo.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email) || demo.password.length < 6) return;
    if (this.users.some((u) => u.email === email)) return;

    const { saltHex, hashHex } = await hashPasswordPbkdf2(demo.password);
    this.users.push({
      id: `usr_demo_${Date.now().toString(36)}`,
      name: sanitizeText(demo.name.trim() || 'Demo User'),
      email,
      role: sanitizeText(demo.role || 'user'),
      createdAt: new Date(this.now()).toISOString().slice(0, 10),
      saltHex,
      hashHex,
    });
    this.persistUsers();
  }

  async register(input: {
    name: string;
    email: string;
    password: string;
    role?: string;
  }): Promise<{ ok: boolean; user?: AuthUser; token?: string; expiresAt?: number; error?: string }> {
    const name = sanitizeText(input.name.trim());
    const email = input.email.trim().toLowerCase();
    const password = input.password;

    if (!name) return { ok: false, error: 'Full name is required.' };
    if (!EMAIL_RE.test(email)) return { ok: false, error: 'Please enter a valid email address.' };
    if (password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    if (this.users.some((u) => u.email === email)) {
      return { ok: false, error: 'An account with this email already exists.' };
    }

    const { saltHex, hashHex } = await hashPasswordPbkdf2(password);
    const rec: StoredAuthRecord = {
      id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      email,
      role: sanitizeText(input.role || 'user'),
      createdAt: new Date(this.now()).toISOString().slice(0, 10),
      saltHex,
      hashHex,
    };
    this.users.push(rec);
    this.persistUsers();
    const publicUser = stripHash(rec);
    const session = this.issueSession(publicUser);
    return { ok: true, user: publicUser, token: session.token, expiresAt: session.expiresAt };
  }

  async login(
    emailRaw: string,
    password: string,
  ): Promise<{ ok: boolean; user?: AuthUser; token?: string; expiresAt?: number; error?: string }> {
    const email = emailRaw.trim().toLowerCase();
    if (!EMAIL_RE.test(email) || !password) {
      return { ok: false, error: 'Email and password are required.' };
    }
    const found = this.users.find((u) => u.email === email);
    if (!found) {
      return { ok: false, error: 'Invalid email or password.' };
    }

    const validPassword = await verifyPasswordPbkdf2(password, found.saltHex, found.hashHex);
    if (!validPassword) {
      return { ok: false, error: 'Invalid email or password.' };
    }

    const publicUser = stripHash(found);
    const session = this.issueSession(publicUser);
    return { ok: true, user: publicUser, token: session.token, expiresAt: session.expiresAt };
  }

  async verifySessionToken(rawToken: string): Promise<LocalAuthVerifyResult> {
    const parsed = parseSessionToken(rawToken);
    if (!parsed) {
      return { ok: false, status: 401, error: 'Not signed in.' };
    }
    if (this.isJtiRevoked(parsed.jti)) {
      return { ok: false, status: 401, error: 'Session revoked.' };
    }
    if (!this.currentSession || this.currentSession.jti !== parsed.jti) {
      return { ok: false, status: 401, error: 'Not signed in.' };
    }
    if (this.currentSession.expiresAt <= this.now()) {
      this.clearActiveSession();
      return { ok: false, status: 401, error: 'Session expired.' };
    }
    const encoder = new TextEncoder();
    const matches = await constantTimeEqualBytes(
      encoder.encode(parsed.token),
      encoder.encode(this.currentSession.token),
    );
    if (!matches) {
      return { ok: false, status: 401, error: 'Invalid session token.' };
    }
    const matchedUser = this.users.find((u) => u.id === this.currentSession?.userId);
    if (!matchedUser) {
      this.clearActiveSession();
      return { ok: false, status: 401, error: 'Not signed in.' };
    }
    return {
      ok: true,
      status: 200,
      user: stripHash(matchedUser),
      expiresAt: this.currentSession.expiresAt,
    };
  }

  revokeSession(rawToken?: string): boolean {
    if (!this.currentSession) return false;
    if (rawToken !== undefined) {
      const parsed = parseSessionToken(rawToken);
      if (!parsed || parsed.jti !== this.currentSession.jti) return false;
      const encoder = new TextEncoder();
      if (!constantTimeEqualBytesSync(encoder.encode(parsed.token), encoder.encode(this.currentSession.token))) {
        return false;
      }
    }
    const { jti, expiresAt } = this.currentSession;
    if (!this.isJtiRevoked(jti)) {
      this.revokedSessions.push({ jti, revokedAt: this.now(), expiresAt });
      this.persistRevoked();
    }
    this.clearActiveSession();
    return true;
  }

  logout(): void {
    this.revokeSession();
  }

  reset(): void {
    this.storage.removeItem(this.usersKey);
    this.storage.removeItem(this.sessionKey);
    this.storage.removeItem(this.revokedKey);
    this.users = [];
    this.currentUser = null;
    this.currentSession = null;
    this.revokedSessions = [];
  }
}
