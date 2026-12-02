import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MASTER_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_AUTH_TAG_BYTES = 16;
const MASTER_KEY_FILENAME = '.secret.key';
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;

export type MasterKeyInput = Buffer | string;

export type SecretDecryptionErrorCode =
  | 'MALFORMED_ENVELOPE'
  | 'INVALID_KEY'
  | 'AUTH_FAILED';

export class SecretDecryptionError extends Error {
  readonly code: SecretDecryptionErrorCode;

  constructor(code: SecretDecryptionErrorCode, message: string) {
    super(message);
    this.name = 'SecretDecryptionError';
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function generateMasterKey(): Buffer {
  return crypto.randomBytes(MASTER_KEY_BYTES);
}

export function normalizeMasterKey(key: MasterKeyInput): Buffer {
  if (Buffer.isBuffer(key)) {
    if (key.length !== MASTER_KEY_BYTES) {
      throw new SecretDecryptionError(
        'INVALID_KEY',
        'Encryption master key must be a 32-byte Buffer or 64-character hex string.',
      );
    }
    return Buffer.from(key);
  }
  if (typeof key === 'string') {
    const trimmed = key.trim();
    if (!HEX_KEY_REGEX.test(trimmed)) {
      throw new SecretDecryptionError(
        'INVALID_KEY',
        'Encryption master key must be a 32-byte Buffer or 64-character hex string.',
      );
    }
    return Buffer.from(trimmed, 'hex');
  }
  throw new SecretDecryptionError(
    'INVALID_KEY',
    'Encryption master key must be a 32-byte Buffer or 64-character hex string.',
  );
}

export function writeMasterKey(dataDir: string, key: MasterKeyInput): Buffer {
  const keyBuf = normalizeMasterKey(key);
  fs.mkdirSync(dataDir, { recursive: true });
  const keyFile = path.join(dataDir, MASTER_KEY_FILENAME);
  const tmpFile = path.join(
    dataDir,
    `${MASTER_KEY_FILENAME}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`,
  );
  try {
    fs.writeFileSync(tmpFile, keyBuf.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, keyFile);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    } catch {
      // Ignore temp cleanup errors
    }
    throw err;
  }
  return keyBuf;
}

export function loadMasterKey(dataDir: string): Buffer {
  const keyFile = path.join(dataDir, MASTER_KEY_FILENAME);
  if (!fs.existsSync(keyFile)) {
    throw new SecretDecryptionError('INVALID_KEY', 'Encryption master key is missing or invalid.');
  }
  const hex = fs.readFileSync(keyFile, 'utf8').trim();
  if (!HEX_KEY_REGEX.test(hex)) {
    throw new SecretDecryptionError('INVALID_KEY', 'Encryption master key is missing or invalid.');
  }
  return Buffer.from(hex, 'hex');
}

export function loadOrCreateMasterKey(dataDir: string): Buffer {
  fs.mkdirSync(dataDir, { recursive: true });
  const keyFile = path.join(dataDir, MASTER_KEY_FILENAME);
  if (fs.existsSync(keyFile)) {
    const hex = fs.readFileSync(keyFile, 'utf8').trim();
    if (HEX_KEY_REGEX.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
    throw new SecretDecryptionError('INVALID_KEY', 'Encryption master key is missing or invalid.');
  }
  const key = generateMasterKey();
  return writeMasterKey(dataDir, key);
}

function decodeStrictBase64(value: string): Buffer | null {
  if (value.length === 0) {
    return Buffer.alloc(0);
  }
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return null;
  }
  const buf = Buffer.from(value, 'base64');
  if (buf.toString('base64') !== value) {
    return null;
  }
  return buf;
}

function parseEncryptedEnvelope(payload: string): { iv: Buffer; tag: Buffer; ciphertext: Buffer } {
  if (typeof payload !== 'string' || payload.length === 0) {
    throw new SecretDecryptionError('MALFORMED_ENVELOPE', 'Malformed encrypted secret envelope.');
  }
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new SecretDecryptionError('MALFORMED_ENVELOPE', 'Malformed encrypted secret envelope.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = decodeStrictBase64(ivB64);
  const tag = decodeStrictBase64(tagB64);
  const ciphertext = decodeStrictBase64(dataB64);
  if (!iv || !tag || !ciphertext) {
    throw new SecretDecryptionError('MALFORMED_ENVELOPE', 'Malformed encrypted secret envelope.');
  }
  if (iv.length !== GCM_IV_BYTES) {
    throw new SecretDecryptionError(
      'MALFORMED_ENVELOPE',
      'Malformed encrypted secret envelope: invalid IV length.',
    );
  }
  if (tag.length !== GCM_AUTH_TAG_BYTES) {
    throw new SecretDecryptionError(
      'MALFORMED_ENVELOPE',
      'Malformed encrypted secret envelope: invalid authentication tag length.',
    );
  }
  return { iv, tag, ciphertext };
}

export function encryptSecretWithKey(plaintext: string, key: MasterKeyInput): string {
  const keyBuf = normalizeMasterKey(key);
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv, {
    authTagLength: GCM_AUTH_TAG_BYTES,
  });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecretWithKey(payload: string, key: MasterKeyInput): string {
  const keyBuf = normalizeMasterKey(key);
  const { iv, tag, ciphertext } = parseEncryptedEnvelope(payload);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv, {
      authTagLength: GCM_AUTH_TAG_BYTES,
    });
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new SecretDecryptionError(
      'AUTH_FAILED',
      'Failed to decrypt secret: authentication failed or key mismatch.',
    );
  }
}

export function encryptSecret(plaintext: string, dataDir: string): string {
  const key = loadOrCreateMasterKey(dataDir);
  return encryptSecretWithKey(plaintext, key);
}

export function decryptSecret(payload: string, dataDir: string): string {
  const key = loadMasterKey(dataDir);
  return decryptSecretWithKey(payload, key);
}

export function rotateEncryptionKey(
  oldKey: MasterKeyInput,
  newKey: MasterKeyInput,
  payload: string,
): string {
  const normalizedOld = normalizeMasterKey(oldKey);
  const normalizedNew = normalizeMasterKey(newKey);
  const plaintext = decryptSecretWithKey(payload, normalizedOld);
  return encryptSecretWithKey(plaintext, normalizedNew);
}

export const reencryptSecret = rotateEncryptionKey;
