import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

let cachedMediaSecret: string | null = null;

function getMediaSigningSecret(): string {
  if (cachedMediaSecret) return cachedMediaSecret;
  const envSecret = process.env.MEDIA_SIGNING_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (envSecret) {
    cachedMediaSecret = envSecret;
    return cachedMediaSecret;
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  const secretFile = path.join(dataDir, '.media_secret');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) {
        cachedMediaSecret = existing;
        return cachedMediaSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedMediaSecret = generated;
    return cachedMediaSecret;
  } catch {
    cachedMediaSecret = crypto.randomBytes(32).toString('hex');
    return cachedMediaSecret;
  }
}

export function createMediaToken(userId: number, ttlMs = 7 * 24 * 60 * 60 * 1000): string {
  const exp = Date.now() + ttlMs;
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', getMediaSigningSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyMediaToken(token: string): number | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [uidStr, expStr, sig] = parts;
  if (!uidStr || !expStr || !sig) return null;
  const uid = Number(uidStr);
  const exp = Number(expStr);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isFinite(exp) || exp <= Date.now()) {
    return null;
  }
  const expected = crypto.createHmac('sha256', getMediaSigningSecret()).update(`${uidStr}.${expStr}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return uid;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(`pomelix_ip_${ip}`).digest('hex').slice(0, 24);
}

export function safeResolveInside(baseDir: string, targetPath: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, targetPath);
  if (resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return resolvedTarget;
  }
  return null;
}

export function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
}

const BANNED_SPAM_PATTERNS = [
  /<script\b/i,
  /javascript:/i,
  /\b(viagra|casino\s*gratis|free\s*crypto\s*airdrop)\b/i,
];

export function checkContentModeration(text: string): { ok: boolean; reason?: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, reason: 'El contenido no puede estar vacío.' };
  }
  for (const rx of BANNED_SPAM_PATTERNS) {
    if (rx.test(trimmed)) {
      return { ok: false, reason: 'El contenido fue bloqueado por moderación automática.' };
    }
  }
  // Check excessive repetitive spam characters
  if (/(.)\1{14,}/.test(trimmed)) {
    return { ok: false, reason: 'Detectado patrón repetitivo de spam.' };
  }
  return { ok: true };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= maxRequests) {
    return false;
  }
  current.count += 1;
  return true;
}

// Periodically prune expired rate buckets
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (v.resetAt <= now) rateBuckets.delete(k);
  }
}, 60_000).unref();

export async function sendMailIfConfigured(options: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const from = process.env.SMTP_FROM?.trim() || user || 'no-reply@pomelix.app';

  if (!host || !user || !pass) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
    });
    return { sent: true };
  } catch (err) {
    console.error('SMTP send error:', err);
    return { sent: false, reason: 'SMTP_SEND_FAILED' };
  }
}

const COUNTRY_CODE_MAP: Record<string, string> = {
  PY: 'Paraguay',
  AR: 'Argentina',
  BR: 'Brasil',
  UY: 'Uruguay',
  CL: 'Chile',
  BO: 'Bolivia',
  PE: 'Perú',
  CO: 'Colombia',
  EC: 'Ecuador',
  VE: 'Venezuela',
  MX: 'México',
  ES: 'España',
  US: 'Estados Unidos',
  CA: 'Canadá',
  GB: 'Reino Unido',
  FR: 'Francia',
  DE: 'Alemania',
  IT: 'Italia',
  PT: 'Portugal',
  JP: 'Japón',
  KR: 'Corea del Sur',
};

export function detectCountryFromHeaders(headers: Record<string, string | string[] | undefined>): string {
  const geoHeader =
    (headers['cf-ipcountry'] as string) ||
    (headers['x-vercel-ip-country'] as string) ||
    (headers['x-appengine-country'] as string) ||
    '';
  if (geoHeader && COUNTRY_CODE_MAP[geoHeader.toUpperCase()]) {
    return COUNTRY_CODE_MAP[geoHeader.toUpperCase()];
  }
  const acceptLang = String(headers['accept-language'] || '');
  const regionMatch = acceptLang.match(/[a-z]{2}-([A-Z]{2})/);
  if (regionMatch && COUNTRY_CODE_MAP[regionMatch[1]]) {
    return COUNTRY_CODE_MAP[regionMatch[1]];
  }
  return 'Paraguay';
}
