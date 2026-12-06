import type { Request, Response, NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUDIO_DIR,
  db,
  DEFAULT_FEATURE_FLAGS,
  type FeatureFlags,
  getSetting,
  IMAGES_DIR,
} from './db.js';
import { hashToken, safeResolveInside, verifyMediaToken } from './security.js';

export interface DbUser {
  id: number;
  first_name: string;
  last_name: string;
  artist_name: string;
  username: string;
  email: string;
  password_hash: string;
  age: number;
  phone: string;
  country: string;
  show_country: number;
  bio: string;
  avatar_url: string;
  cover_url: string;
  external_links: string;
  role: 'user' | 'creator_admin';
  status: 'active' | 'suspended' | 'blocked';
  status_reason: string;
  email_verified: number;
  is_private: number;
  who_can_comment: 'everyone' | 'followers' | 'none';
  who_can_follow: 'everyone' | 'approval';
  notify_prefs: string;
  maintenance_mode: number;
  maintenance_message: string;
  feature_overrides: string;
  creator_bonus_followers: number;
  creator_bonus_likes: number;
  created_at: string;
  updated_at: string;
}

export interface AuthedRequest extends Request {
  user?: DbUser;
  sessionTokenHash?: string;
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

export function setSessionCookie(res: Response, req: Request, token: string, rememberMe: boolean) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `pomelix_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  if (rememberMe) {
    parts.push(`Max-Age=${30 * 24 * 60 * 60}`);
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, req: Request) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = ['pomelix_session=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getEffectiveFeatureFlags(user?: DbUser | null): FeatureFlags {
  const globalFlags = {
    ...DEFAULT_FEATURE_FLAGS,
    ...getSetting<Partial<FeatureFlags>>('global_feature_flags', DEFAULT_FEATURE_FLAGS),
  };
  if (!user) return globalFlags;
  if (user.role === 'creator_admin') {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
  try {
    const overrides = JSON.parse(user.feature_overrides || '{}') as Partial<FeatureFlags>;
    return { ...globalFlags, ...overrides };
  } catch {
    return globalFlags;
  }
}

export function attachAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req);
    if (cookies.pomelix_session) {
      token = cookies.pomelix_session;
    }
  }

  if (!token) return next();
  const tokenHash = hashToken(token);
  const session = db
    .prepare(
      `SELECT s.user_id, s.expires_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (DbUser & { user_id: number; expires_at: string }) | undefined;

  if (!session) return next();
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return next();
  }

  req.user = session;
  req.sessionTokenHash = tokenHash;
  next();
}

export function verifyCsrfForCookie(req: AuthedRequest, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) return next();
  if (req.headers['x-requested-with'] === 'POMELIX') return next();
  const origin = req.headers.origin || req.headers.referer;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // ignore invalid origin
    }
  }
  // Allow initial unauthenticated auth calls without session cookie
  if (!req.user) return next();
  return res.status(403).json({ error: 'Verificación de origen inválida.' });
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Debes iniciar sesión para continuar.' });
  }
  if (req.user.status === 'blocked' || req.user.status === 'suspended') {
    return res.status(403).json({
      error:
        req.user.status === 'blocked'
          ? 'Tu cuenta ha sido bloqueada.'
          : 'Tu cuenta ha sido suspendida temporalmente.',
      status: req.user.status,
      reason: req.user.status_reason,
    });
  }
  const globalMaint = getSetting<boolean>('maintenance_mode', false);
  if (req.user.role !== 'creator_admin' && (globalMaint || req.user.maintenance_mode === 1)) {
    const message =
      req.user.maintenance_mode === 1 && req.user.maintenance_message
        ? req.user.maintenance_message
        : getSetting<string>(
            'maintenance_message',
            'Esta aplicación está en mantenimiento trabajando en mejoras.'
          );
    return res.status(503).json({
      error: 'Modo mantenimiento activo.',
      maintenance: true,
      message,
      isAccountMaintenance: req.user.maintenance_mode === 1,
    });
  }
  next();
}

export function requireStreamAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user && typeof req.query.mt === 'string' && req.query.mt.trim()) {
    const userId = verifyMediaToken(req.query.mt.trim());
    if (userId) {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser | undefined;
      if (user) {
        req.user = user;
      }
    }
  }
  return requireAuth(req, res, next);
}

export function requireCreatorAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'creator_admin') {
    return res.status(403).json({ error: 'Acceso restringido al creador principal.' });
  }
  next();
}

export function isBlockedBetween(userA: number, userB: number): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

export function getFollowRelation(viewerId: number | null, targetId: number) {
  if (!viewerId || viewerId === targetId) {
    return { followingStatus: null as 'accepted' | 'pending' | null, followsViewer: false, isMutual: false };
  }
  const f1 = db
    .prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(viewerId, targetId) as { status: 'accepted' | 'pending' } | undefined;
  const f2 = db
    .prepare('SELECT status FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(targetId, viewerId) as { status: 'accepted' | 'pending' } | undefined;
  const followingStatus = f1?.status ?? null;
  const followsViewer = f2?.status === 'accepted';
  const isMutual = followingStatus === 'accepted' && followsViewer;
  return { followingStatus, followsViewer, isMutual };
}

export function buildPublicUser(target: DbUser, viewer?: DbUser | null) {
  const isSelf = viewer?.id === target.id;
  const isAdmin = viewer?.role === 'creator_admin';
  const isMinor = target.age < 18;
  const relation = getFollowRelation(viewer?.id ?? null, target.id);

  const realFollowers = (
    db
      .prepare(`SELECT COUNT(*) as c FROM follows WHERE following_id = ? AND status = 'accepted'`)
      .get(target.id) as { c: number }
  ).c;
  const realFollowing = (
    db
      .prepare(`SELECT COUNT(*) as c FROM follows WHERE follower_id = ? AND status = 'accepted'`)
      .get(target.id) as { c: number }
  ).c;
  const realLikes = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM song_likes sl JOIN songs s ON s.id = sl.song_id WHERE s.owner_id = ? AND s.status != 'blocked'`
      )
      .get(target.id) as { c: number }
  ).c;
  const totalViews = (
    db
      .prepare(`SELECT COALESCE(SUM(views_count), 0) as v FROM songs WHERE owner_id = ? AND status != 'blocked'`)
      .get(target.id) as { v: number }
  ).v;
  const songsCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM songs WHERE owner_id = ? ${isSelf || isAdmin ? '' : "AND status = 'published'"}`
      )
      .get(target.id) as { c: number }
  ).c;

  let externalLinks: Array<{ label: string; url: string }> = [];
  try {
    externalLinks = JSON.parse(target.external_links || '[]');
  } catch {
    externalLinks = [];
  }

  let notifyPrefs: Record<string, boolean> = {};
  try {
    notifyPrefs = JSON.parse(target.notify_prefs || '{}');
  } catch {
    notifyPrefs = {};
  }

  const bonusFollowers = target.role === 'creator_admin' ? target.creator_bonus_followers : 0;
  const bonusLikes = target.role === 'creator_admin' ? target.creator_bonus_likes : 0;

  const canShowCountry = isSelf || isAdmin || (target.show_country === 1 && (!isMinor || relation.isMutual));

  return {
    id: target.id,
    firstName: target.first_name,
    lastName: target.last_name,
    artistName: target.artist_name,
    username: target.username,
    bio: target.bio,
    avatarUrl: target.avatar_url,
    coverUrl: target.cover_url,
    country: canShowCountry ? target.country : null,
    showCountry: target.show_country === 1,
    externalLinks,
    role: target.role,
    status: target.status,
    isPrivate: target.is_private === 1,
    whoCanComment: target.who_can_comment,
    whoCanFollow: target.who_can_follow,
    isMinor,
    emailVerified: target.email_verified === 1,
    followersCount: realFollowers + bonusFollowers,
    followingCount: realFollowing,
    likesReceivedCount: realLikes + bonusLikes,
    totalViewsCount: totalViews,
    songsCount,
    relation,
    createdAt: target.created_at,
    // Private PII strictly restricted to self or Creator Principal
    ...(isSelf || isAdmin
      ? {
          email: target.email,
          phone: target.phone,
          age: target.age,
          notifyPrefs,
          maintenanceMode: target.maintenance_mode === 1,
          maintenanceMessage: target.maintenance_message,
          featureFlags: getEffectiveFeatureFlags(target),
        }
      : {}),
  };
}

export function removeUploadedFileSafe(relOrUrlPath: string) {
  if (!relOrUrlPath) return;
  if (relOrUrlPath.startsWith('/uploads/images/')) {
    const file = relOrUrlPath.replace('/uploads/images/', '');
    const resolved = safeResolveInside(IMAGES_DIR, file);
    if (resolved && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } else {
    const resolved = safeResolveInside(AUDIO_DIR, path.basename(relOrUrlPath));
    if (resolved && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  }
}
