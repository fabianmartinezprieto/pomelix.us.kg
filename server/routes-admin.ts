import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUDIO_DIR,
  createNotification,
  db,
  DEFAULT_FEATURE_FLAGS,
  type FeatureFlags,
  getSetting,
  IMAGES_DIR,
  logActivity,
  setSetting,
} from './db.js';
import {
  type AuthedRequest,
  type DbUser,
  removeUploadedFileSafe,
  requireAuth,
  requireCreatorAdmin,
} from './helpers.js';
import { generateToken, hashPassword, hashToken, normalizeUsername } from './security.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireCreatorAdmin);

function getDirSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

adminRouter.get('/overview', (req: AuthedRequest, res) => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const activeUsersCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE status = 'active'`).get() as { c: number }).c;
  const songsCount = (db.prepare('SELECT COUNT(*) as c FROM songs').get() as { c: number }).c;
  const likesCount = (db.prepare('SELECT COUNT(*) as c FROM song_likes').get() as { c: number }).c;
  const viewsCount = (db.prepare('SELECT COALESCE(SUM(views_count), 0) as v FROM songs').get() as { v: number }).v;
  const openReports = (db.prepare(`SELECT COUNT(*) as c FROM reports WHERE status = 'open'`).get() as { c: number }).c;
  const pendingRecoveries = (
    db.prepare(`SELECT COUNT(*) as c FROM account_recovery_requests WHERE status = 'pending'`).get() as { c: number }
  ).c;

  const audioBytes = getDirSizeBytes(AUDIO_DIR);
  const imageBytes = getDirSizeBytes(IMAGES_DIR);
  const dbBytes = fs.existsSync(path.resolve(process.cwd(), 'data/pomelix.db'))
    ? fs.statSync(path.resolve(process.cwd(), 'data/pomelix.db')).size
    : 0;

  const dailyUploads = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as day, COUNT(*) as count
       FROM songs GROUP BY day ORDER BY day DESC LIMIT 14`
    )
    .all();

  const dailyViews = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as day, COUNT(*) as count
       FROM song_views GROUP BY day ORDER BY day DESC LIMIT 14`
    )
    .all();

  res.json({
    stats: {
      usersCount,
      activeUsersCount,
      songsCount,
      likesCount,
      viewsCount,
      openReports,
      pendingRecoveries,
      storageBytes: audioBytes + imageBytes + dbBytes,
      audioBytes,
      imageBytes,
    },
    settings: {
      maintenanceMode: getSetting<boolean>('maintenance_mode', false),
      maintenanceMessage: getSetting<string>(
        'maintenance_message',
        'Esta aplicación está en mantenimiento trabajando en mejoras.'
      ),
      globalFeatureFlags: {
        ...DEFAULT_FEATURE_FLAGS,
        ...getSetting<Partial<FeatureFlags>>('global_feature_flags', DEFAULT_FEATURE_FLAGS),
      },
      creatorBonusFollowers: req.user!.creator_bonus_followers,
      creatorBonusLikes: req.user!.creator_bonus_likes,
    },
    charts: {
      dailyUploads: (dailyUploads as Array<{ day: string; count: number }>).reverse(),
      dailyViews: (dailyViews as Array<{ day: string; count: number }>).reverse(),
    },
  });
});

adminRouter.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim();
  const cleanHandle = normalizeUsername(q);
  let rows: DbUser[];
  if (q) {
    const p = `%${q}%`;
    const hp = `%${cleanHandle || q}%`;
    rows = db
      .prepare(
        `SELECT * FROM users
         WHERE LOWER(first_name) LIKE LOWER(?)
            OR LOWER(last_name) LIKE LOWER(?)
            OR LOWER(first_name || ' ' || last_name) LIKE LOWER(?)
            OR LOWER(username) LIKE LOWER(?)
            OR LOWER(email) LIKE LOWER(?)
            OR phone LIKE ?
         ORDER BY created_at DESC LIMIT 150`
      )
      .all(p, p, p, hp, p, p) as DbUser[];
  } else {
    rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 150').all() as DbUser[];
  }

  const users = rows.map((u) => {
    const followers = (
      db.prepare(`SELECT COUNT(*) as c FROM follows WHERE following_id = ? AND status = 'accepted'`).get(u.id) as { c: number }
    ).c;
    const songs = (db.prepare('SELECT COUNT(*) as c FROM songs WHERE owner_id = ?').get(u.id) as { c: number }).c;
    let overrides: Record<string, boolean> = {};
    try {
      overrides = JSON.parse(u.feature_overrides || '{}');
    } catch {
      overrides = {};
    }
    return {
      id: u.id,
      firstName: u.first_name,
      lastName: u.last_name,
      artistName: u.artist_name,
      username: u.username,
      email: u.email,
      age: u.age,
      phone: u.phone,
      country: u.country,
      role: u.role,
      status: u.status,
      statusReason: u.status_reason,
      emailVerified: u.email_verified === 1,
      maintenanceMode: u.maintenance_mode === 1,
      maintenanceMessage: u.maintenance_message,
      featureOverrides: overrides,
      followersCount: followers + (u.role === 'creator_admin' ? u.creator_bonus_followers : 0),
      songsCount: songs,
      createdAt: u.created_at,
    };
  });

  res.json({ users });
});

adminRouter.patch('/users/:id', (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' });

  const body = req.body || {};
  const previousSnapshot = {
    firstName: target.first_name,
    lastName: target.last_name,
    artistName: target.artist_name,
    username: target.username,
    email: target.email,
    phone: target.phone,
    age: target.age,
    country: target.country,
    status: target.status,
  };

  if (target.role === 'creator_admin' && body.status && body.status !== 'active') {
    return res.status(400).json({ error: 'No puedes bloquear o suspender la cuenta del creador principal.' });
  }

  const nextStatus = ['active', 'suspended', 'blocked'].includes(body.status) ? body.status : target.status;
  const nextStatusReason =
    body.statusReason !== undefined ? String(body.statusReason).trim().slice(0, 300) : target.status_reason;
  const nextMaintMode =
    body.maintenanceMode !== undefined ? (body.maintenanceMode ? 1 : 0) : target.maintenance_mode;
  const nextMaintMsg =
    body.maintenanceMessage !== undefined
      ? String(body.maintenanceMessage).trim().slice(0, 400)
      : target.maintenance_message;

  let nextOverrides = target.feature_overrides;
  if (body.featureOverrides && typeof body.featureOverrides === 'object') {
    nextOverrides = JSON.stringify(body.featureOverrides);
  }

  const nextFirst = body.firstName !== undefined ? String(body.firstName).trim() : target.first_name;
  const nextLast = body.lastName !== undefined ? String(body.lastName).trim() : target.last_name;
  const nextArtist = body.artistName !== undefined ? String(body.artistName).trim() : target.artist_name;
  const nextUsername =
    body.username !== undefined ? normalizeUsername(String(body.username)) || target.username : target.username;
  const nextEmail = body.email !== undefined ? String(body.email).trim().toLowerCase() : target.email;
  const nextPhone = body.phone !== undefined ? String(body.phone).trim() : target.phone;
  const nextCountry = body.country !== undefined ? String(body.country).trim() : target.country;
  const nextAge = body.age !== undefined && Number.isFinite(Number(body.age)) ? Number(body.age) : target.age;
  const nextVerified =
    body.emailVerified !== undefined ? (body.emailVerified ? 1 : 0) : target.email_verified;

  // Check username/email conflict
  const conflict = db
    .prepare('SELECT id FROM users WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)) AND id != ?')
    .get(nextUsername, nextEmail, targetId);
  if (conflict) {
    return res.status(409).json({ error: 'El nuevo usuario o correo ya pertenece a otra cuenta.' });
  }

  let nextPasswordHash = target.password_hash;
  if (body.newPassword && String(body.newPassword).length >= 8) {
    nextPasswordHash = hashPassword(String(body.newPassword));
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  db.prepare(
    `UPDATE users SET
      first_name = ?, last_name = ?, artist_name = ?, username = ?, email = ?,
      phone = ?, age = ?, country = ?, password_hash = ?, email_verified = ?,
      status = ?, status_reason = ?, maintenance_mode = ?, maintenance_message = ?,
      feature_overrides = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    nextFirst,
    nextLast,
    nextArtist,
    nextUsername,
    nextEmail,
    nextPhone,
    nextAge,
    nextCountry,
    nextPasswordHash,
    nextVerified,
    nextStatus,
    nextStatusReason,
    nextMaintMode,
    nextMaintMsg,
    nextOverrides,
    targetId
  );

  if (nextStatus !== target.status && nextStatus !== 'active') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  logActivity(req.user!.id, 'admin_user_updated', 'user', String(targetId), {
    previousSnapshot,
    nextStatus,
    nextMaintMode,
  });

  res.json({ ok: true });
});

adminRouter.post('/users/:id/recovery-link', (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const target = db.prepare('SELECT id, username, email FROM users WHERE id = ?').get(targetId) as
    | { id: number; username: string; email: string }
    | undefined;
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' });

  const rawToken = generateToken(32);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(
    target.id,
    hashToken(rawToken),
    expiresAt
  );

  const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const link = `${appUrl}/?resetToken=${rawToken}`;
  logActivity(req.user!.id, 'admin_recovery_link_created', 'user', String(target.id));
  res.json({ link, token: rawToken, expiresAt });
});

adminRouter.get('/recovery-requests', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT r.*,
        u.first_name as current_first_name, u.last_name as current_last_name,
        u.username as current_username, u.email as current_email,
        u.phone as current_phone, u.country as current_country, u.status as current_status
       FROM account_recovery_requests r
       LEFT JOIN users u ON u.id = r.user_id
       ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
       LIMIT 100`
    )
    .all();
  res.json({ requests: rows });
});

adminRouter.patch('/recovery-requests/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const rec = db.prepare('SELECT * FROM account_recovery_requests WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!rec) return res.status(404).json({ error: 'Solicitud no encontrada.' });

  const { status, adminNotes, updatedSnapshot } = req.body || {};
  const nextStatus = ['pending', 'resolved', 'rejected'].includes(status) ? status : 'resolved';

  db.prepare(
    `UPDATE account_recovery_requests
     SET status = ?, admin_notes = ?, updated_snapshot = ?, resolved_at = datetime('now')
     WHERE id = ?`
  ).run(nextStatus, String(adminNotes || ''), JSON.stringify(updatedSnapshot || {}), id);

  logActivity(req.user!.id, 'admin_recovery_request_updated', 'recovery', String(id), { nextStatus });
  res.json({ ok: true });
});

adminRouter.post('/creator-stats', (req: AuthedRequest, res) => {
  const followers = Math.max(0, Math.floor(Number(req.body?.creatorBonusFollowers ?? 0)));
  const likes = Math.max(0, Math.floor(Number(req.body?.creatorBonusLikes ?? 0)));
  db.prepare(
    `UPDATE users SET creator_bonus_followers = ?, creator_bonus_likes = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(followers, likes, req.user!.id);
  logActivity(req.user!.id, 'creator_stats_updated', 'user', String(req.user!.id), { followers, likes });
  res.json({ ok: true, creatorBonusFollowers: followers, creatorBonusLikes: likes });
});

adminRouter.patch('/settings', (req: AuthedRequest, res) => {
  const { maintenanceMode, maintenanceMessage, globalFeatureFlags } = req.body || {};
  if (maintenanceMode !== undefined) {
    setSetting('maintenance_mode', Boolean(maintenanceMode));
  }
  if (maintenanceMessage !== undefined) {
    setSetting('maintenance_message', String(maintenanceMessage).trim().slice(0, 400));
  }
  if (globalFeatureFlags && typeof globalFeatureFlags === 'object') {
    const merged = {
      ...DEFAULT_FEATURE_FLAGS,
      ...getSetting<Partial<FeatureFlags>>('global_feature_flags', DEFAULT_FEATURE_FLAGS),
      ...globalFeatureFlags,
    };
    setSetting('global_feature_flags', merged);
  }
  logActivity(req.user!.id, 'admin_settings_updated', 'platform', 'settings');
  res.json({
    maintenanceMode: getSetting<boolean>('maintenance_mode', false),
    maintenanceMessage: getSetting<string>('maintenance_message', ''),
    globalFeatureFlags: getSetting<FeatureFlags>('global_feature_flags', DEFAULT_FEATURE_FLAGS),
  });
});

adminRouter.post('/notifications', (req: AuthedRequest, res) => {
  const { targetUserId, title, body } = req.body || {};
  const t = String(title || '').trim().slice(0, 120);
  const b = String(body || '').trim().slice(0, 500);
  if (!t || !b) return res.status(400).json({ error: 'Título y mensaje obligatorios.' });

  if (targetUserId === 'all') {
    const users = db.prepare(`SELECT id FROM users WHERE id != ?`).all(req.user!.id) as Array<{ id: number }>;
    const tx = db.transaction(() => {
      for (const u of users) {
        createNotification({
          userId: u.id,
          actorId: req.user!.id,
          type: 'system',
          title: t,
          body: b,
        });
      }
    });
    tx();
    logActivity(req.user!.id, 'admin_broadcast_notification', 'notification', 'all', { count: users.length });
    return res.json({ ok: true, sentCount: users.length });
  }

  const uid = Number(targetUserId);
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(uid);
  if (!target) return res.status(404).json({ error: 'Usuario destino no encontrado.' });

  createNotification({
    userId: uid,
    actorId: req.user!.id,
    type: 'system',
    title: t,
    body: b,
  });
  logActivity(req.user!.id, 'admin_direct_notification', 'user', String(uid));
  res.json({ ok: true, sentCount: 1 });
});

adminRouter.get('/songs', (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = q ? `WHERE LOWER(s.title) LIKE LOWER(?) OR LOWER(s.artist_display) LIKE LOWER(?) OR LOWER(u.username) LIKE LOWER(?)` : '';
  const p = `%${q}%`;
  const songs = db
    .prepare(
      `SELECT s.*, u.username as owner_username, u.artist_name as owner_artist_name,
        (SELECT COUNT(*) FROM song_likes sl WHERE sl.song_id = s.id) as likes_count,
        (SELECT COUNT(*) FROM comments c WHERE c.song_id = s.id) as comments_count
       FROM songs s JOIN users u ON u.id = s.owner_id
       ${where}
       ORDER BY s.created_at DESC LIMIT 200`
    )
    .all(...(q ? [p, p, p] : []));
  res.json({ songs });
});

adminRouter.patch('/songs/:id', (req: AuthedRequest, res) => {
  const songId = Number(req.params.id);
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(songId) as
    | { id: number; owner_id: number; title: string; status: string; allow_offline: number; moderation_reason: string }
    | undefined;
  if (!song) return res.status(404).json({ error: 'Canción no encontrada.' });

  const nextStatus = ['published', 'hidden', 'blocked'].includes(req.body?.status) ? req.body.status : song.status;
  const reason =
    req.body?.moderationReason !== undefined
      ? String(req.body.moderationReason).trim().slice(0, 300)
      : song.moderation_reason;
  const allowOffline =
    req.body?.allowOffline !== undefined ? (req.body.allowOffline ? 1 : 0) : song.allow_offline;

  db.prepare(
    `UPDATE songs SET status = ?, moderation_reason = ?, allow_offline = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(nextStatus, reason, allowOffline, songId);

  if (nextStatus !== song.status && song.owner_id !== req.user!.id) {
    createNotification({
      userId: song.owner_id,
      actorId: req.user!.id,
      type: 'moderation',
      title:
        nextStatus === 'blocked'
          ? 'Canción bloqueada'
          : nextStatus === 'hidden'
          ? 'Canción ocultada'
          : 'Canción aprobada y visible',
      body:
        nextStatus === 'blocked'
          ? `"${song.title}" fue bloqueada. Motivo: ${reason || 'Moderación de plataforma.'}`
          : nextStatus === 'hidden'
          ? `"${song.title}" fue ocultada temporalmente.`
          : `"${song.title}" ya está publicada nuevamente.`,
      linkType: 'song',
      linkId: songId,
    });
  }

  logActivity(req.user!.id, 'admin_song_moderated', 'song', String(songId), { nextStatus, reason });
  res.json({ ok: true });
});

adminRouter.delete('/songs/:id', (req: AuthedRequest, res) => {
  const songId = Number(req.params.id);
  const song = db.prepare('SELECT * FROM songs WHERE id = ?').get(songId) as
    | { id: number; owner_id: number; title: string; file_path: string; cover_url: string }
    | undefined;
  if (!song) return res.status(404).json({ error: 'Canción no encontrada.' });
  db.prepare('DELETE FROM songs WHERE id = ?').run(songId);
  removeUploadedFileSafe(song.file_path);
  if (song.cover_url?.startsWith('/uploads/images/')) {
    removeUploadedFileSafe(song.cover_url);
  }
  logActivity(req.user!.id, 'admin_song_deleted', 'song', String(songId), { title: song.title });
  res.json({ ok: true });
});

adminRouter.get('/reports', (_req, res) => {
  const reports = db
    .prepare(
      `SELECT r.*, u.username as reporter_username
       FROM reports r JOIN users u ON u.id = r.reporter_id
       ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC LIMIT 120`
    )
    .all();
  res.json({ reports });
});

adminRouter.patch('/reports/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const status = ['open', 'resolved', 'dismissed'].includes(req.body?.status) ? req.body.status : 'resolved';
  const adminNotes = String(req.body?.adminNotes || '').trim();
  db.prepare(
    `UPDATE reports SET status = ?, admin_notes = ?, resolved_at = datetime('now') WHERE id = ?`
  ).run(status, adminNotes, id);
  logActivity(req.user!.id, 'admin_report_updated', 'report', String(id), { status });
  res.json({ ok: true });
});

adminRouter.get('/comments', (_req, res) => {
  const comments = db
    .prepare(
      `SELECT c.*, u.username, s.title as song_title
       FROM comments c
       JOIN users u ON u.id = c.user_id
       JOIN songs s ON s.id = c.song_id
       ORDER BY c.created_at DESC LIMIT 120`
    )
    .all();
  res.json({ comments });
});

adminRouter.delete('/comments/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM comments WHERE id = ?').run(id);
  logActivity(req.user!.id, 'admin_comment_deleted', 'comment', String(id));
  res.json({ ok: true });
});

adminRouter.get('/activity', (_req, res) => {
  const logs = db
    .prepare(
      `SELECT l.*, u.username as actor_username
       FROM activity_logs l
       LEFT JOIN users u ON u.id = l.actor_id
       ORDER BY l.created_at DESC LIMIT 150`
    )
    .all();
  res.json({ logs });
});
