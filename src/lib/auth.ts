import crypto from 'crypto';
import type { EmployeeRole, PermissionKey } from './types';
import { PERMISSION_KEYS } from './types';

const globalForAuth = globalThis as unknown as {
  __gvcSessionSecret?: string;
  __gvcClaimedAdmin?: {
    email: string;
    fullName: string;
    role: EmployeeRole;
    pinHash: string;
  };
};

export function getSessionSecret(
  env: Record<string, string | undefined> = process.env
): string {
  const explicit = (env.ADMIN_SESSION_SECRET || '').trim();
  if (explicit.length >= 16) {
    return explicit;
  }
  const fallbackMaterial = [
    (env.APPS_SCRIPT_SECRET || '').trim(),
    (env.API_SECRET || '').trim(),
    (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    (env.ADMIN_BOOTSTRAP_PIN || '').trim(),
  ]
    .filter(Boolean)
    .join('|');
  if (fallbackMaterial.length >= 4) {
    return crypto.createHash('sha256').update(`gvc-session-v2:${fallbackMaterial}`).digest('hex');
  }
  if (!globalForAuth.__gvcSessionSecret) {
    globalForAuth.__gvcSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__gvcSessionSecret;
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  if (!storedHash || !pin) return false;
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, hex] = parts;
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(hex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  if (storedHash.startsWith('sha256:')) {
    const expectedHex = storedHash.slice(7);
    const actualHex = crypto.createHash('sha256').update(pin).digest('hex');
    const a = Buffer.from(actualHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  return false;
}

export interface SessionPayload {
  email: string;
  fullName: string;
  role: EmployeeRole;
  permissions: PermissionKey[];
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (!Array.isArray(parsed.permissions)) {
      parsed.permissions = [];
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerSession(request: Request): SessionPayload | null {
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return verifySessionToken(token);
}

export function hasEnvBootstrapAdmin(): boolean {
  return Boolean(process.env.ADMIN_BOOTSTRAP_PIN && process.env.ADMIN_BOOTSTRAP_PIN.trim().length >= 4);
}

export function getClaimedAdmin() {
  return globalForAuth.__gvcClaimedAdmin ?? null;
}

export function claimFirstRunAdmin(email: string, fullName: string, pin: string) {
  if (hasEnvBootstrapAdmin() || globalForAuth.__gvcClaimedAdmin) {
    throw new Error('Admin access has already been configured.');
  }
  const normalizedEmail = email.trim().toLowerCase();
  const pinHash = hashPin(pin);
  globalForAuth.__gvcClaimedAdmin = {
    email: normalizedEmail,
    fullName: fullName.trim() || 'Managing Partner',
    role: 'Super Admin',
    pinHash,
  };
  return globalForAuth.__gvcClaimedAdmin;
}

export function verifyEnvBootstrapAdmin(email: string, pin: string): SessionPayload | null {
  if (!hasEnvBootstrapAdmin()) return null;
  const envPin = process.env.ADMIN_BOOTSTRAP_PIN!.trim();
  const envEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
  if (envEmail && email.trim().toLowerCase() !== envEmail) return null;

  const a = Buffer.from(pin.trim());
  const b = Buffer.from(envPin);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  return {
    email: email.trim().toLowerCase(),
    fullName: 'Primary Administrator',
    role: 'Super Admin',
    permissions: [...PERMISSION_KEYS],
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
}
