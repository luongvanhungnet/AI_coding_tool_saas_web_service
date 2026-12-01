import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PairingState {
  token: string;
  createdAt: string;
}

export function loadOrCreatePairingToken(dataDir: string): PairingState {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, 'pairing.json');
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as PairingState;
      if (parsed && typeof parsed.token === 'string' && parsed.token.length >= 32) {
        return parsed;
      }
    } catch {
      // recreate if corrupt
    }
  }
  const state: PairingState = {
    token: crypto.randomBytes(24).toString('hex'),
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  return state;
}

export function verifyBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const candidate = authHeader.slice('Bearer '.length).trim();
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const ALLOWED_ORIGIN_PATTERNS = [
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
  /^http:\/\/localhost(:\d+)?$/,
];

export function isAllowedAgentOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Direct non-browser / CLI / test injection requests
  return ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin));
}
