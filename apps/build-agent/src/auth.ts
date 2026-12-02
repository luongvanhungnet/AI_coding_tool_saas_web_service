import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PairingState {
  token: string;
  createdAt: string;
}

export function loadOrCreatePairingToken(dataDir: string, rotate = false): PairingState {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, 'pairing.json');
  if (!rotate && fs.existsSync(filePath)) {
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
  const temporary = path.join(dataDir, `.pairing-${crypto.randomUUID()}.json`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, filePath);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  return state;
}

export function verifyBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  const candidate = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const digest = (token: string) => crypto.createHash('sha256').update(token).digest();
  const matches = crypto.timingSafeEqual(digest(candidate), digest(expectedToken));
  return matches && candidate.length > 0;
}

const ALLOWED_ORIGIN_PATTERNS = [
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
  /^http:\/\/localhost(:\d+)?$/,
];

export function isAllowedAgentOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Direct non-browser / CLI / test injection requests
  return ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin));
}
