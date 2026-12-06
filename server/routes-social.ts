import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { createNotification, db, IMAGES_DIR, logActivity } from './db.js';
import {
  type AuthedRequest,
  buildPublicUser,
  type DbUser,
  getEffectiveFeatureFlags,
  isBlockedBetween,
  removeUploadedFileSafe,
  requireAuth,
} from './helpers.js';
import { checkContentModeration, generateToken, isSafeExternalUrl, normalizeUsername } from './security.js';

export const socialRouter = Router();

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, IMAGES_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '.jpg').toLowerCase();
      const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
      cb(null, `${generateToken(12)}${safeExt}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error('Solo se permiten imágenes JPG, PNG o WEBP.'));
  },
});

socialRouter.get('/users/search', requireAuth, (req: AuthedRequest, res) => {
  const flags = getEffectiveFeatureFlags(req.user);
  if (!flags.search && req.user!.role !== 'creator_admin') {
    return res.status(403).json({ error: 'El buscador está temporalmente deshabilitado.' });
  }
  const q = String(req.query.q || '').trim();
  const cleanHandle = normalizeUsername(q);
  if (!q) {
    const rows = db
      .prepare(
        `SELECT * FROM users
         WHERE status = 'active' AND id != ?
           AND id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
           AND id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
         ORDER BY created_at DESC LIMIT 20`
      )
      .all(req.user!.id, req.user!.id, req.user!.id) as DbUser[];
    return res.json({ users: rows.map((u) => buildPublicUser(u, req.user)) });
  }

  const pattern = `%${q}%`;
  const handlePattern = `%${cleanHandle || q}%`;
  const rows = db
    .prepare(
      `SELECT * FROM users
       WHERE status = 'active'
         AND id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
         AND id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
         AND (
           LOWER(first_name) LIKE LOWER(?)
           OR LOWER(last_name) LIKE LOWER(?)
           OR LOWER(first_name || ' ' || last_name) LIKE LOWER(?)
           OR LOWER(artist_name) LIKE LOWER(?)
           OR LOWER(username) LIKE LOWER(?)
         )
       ORDER BY
         CASE WHEN LOWER(username) = LOWER(?) THEN 0 ELSE 1 END,
         created_at DESC
       LIMIT 30`
    )
    .all(
      req.user!.id,
      req.user!.id,
      pattern,
      pattern,
      pattern,
      pattern,
      handlePattern,
      cleanHandle
    ) as DbUser[];

  res.json({ users: rows.map((u) => buildPublicUser(u, req.user)) });
});

socialRouter.get('/users/:username', requireAuth, (req: AuthedRequest, res) => {
  const uname = normalizeUsername(String(req.params.username || ''));
  const target = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(uname) as DbUser | undefined;
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }
  if (isBlockedBetween(req.user!.id, target.id) && req.user!.role !== 'creator_admin') {
    return res.status(403).json({ error: 'No tienes acceso a este perfil.' });
  }
  if (target.status !== 'active' && req.user!.role !== 'creator_admin' && req.user!.id !== target.id) {
    return res.status(404).json({ error: 'Este perfil no está disponible.' });
  }

  const profile = buildPublicUser(target, req.user);
  const canViewContent =
    req.user!.id === target.id ||
    req.user!.role === 'creator_admin' ||
    target.is_private === 0 ||
    profile.relation.followingStatus === 'accepted';

  let songs: unknown[] = [];
  let albums: unknown[] = [];
  let playlists: unknown[] = [];

  if (canViewContent) {
    const isSelfOrAdmin = req.user!.id === target.id || req.user!.role === 'creator_admin';
    songs = db
      .prepare(
        `SELECT s.*,
          (SELECT COUNT(*) FROM song_likes sl WHERE sl.song_id = s.id) as likes_count,
          (SELECT COUNT(*) FROM comments c WHERE c.song_id = s.id AND c.status = 'active') as comments_count,
          EXISTS(SELECT 1 FROM song_likes sl WHERE sl.song_id = s.id AND sl.user_id = ?) as liked_by_me
         FROM songs s
         WHERE s.owner_id = ? ${isSelfOrAdmin ? '' : "AND s.status = 'published'"}
         ORDER BY s.created_at DESC`
      )
      .all(req.user!.id, target.id);

    albums = db
      .prepare(
        `SELECT a.*, (SELECT COUNT(*) FROM songs s WHERE s.album_id = a.id AND s.status = 'published') as tracks_count
         FROM albums a WHERE a.owner_id = ? ORDER BY a.created_at DESC`
      )
      .all(target.id);

    playlists = db
      .prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM playlist_songs ps WHERE ps.playlist_id = p.id) as tracks_count
         FROM playlists p
         WHERE p.owner_id = ? ${isSelfOrAdmin ? '' : 'AND p.is_public = 1'}
         ORDER BY p.created_at DESC`
      )
      .all(target.id);
  }

  res.json({ profile, canViewContent, songs, albums, playlists });
});

socialRouter.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
  const {
    firstName,
    lastName,
    artistName,
    username: rawUsername,
    bio,
    country,
    showCountry,
    externalLinks,
    isPrivate,
    whoCanComment,
    whoCanFollow,
    notifyPrefs,
  } = req.body || {};

  const u = req.user!;
  const nextFirst = firstName !== undefined ? String(firstName).trim() : u.first_name;
  const nextLast = lastName !== undefined ? String(lastName).trim() : u.last_name;
  const nextArtist = artistName !== undefined ? String(artistName).trim() : u.artist_name;
  const nextBio = bio !== undefined ? String(bio).trim().slice(0, 400) : u.bio;
  const nextCountry = country !== undefined ? String(country).trim() : u.country;

  if (!nextFirst || !nextLast || !nextArtist) {
    return res.status(400).json({ error: 'Nombre, apellido y nombre artístico son obligatorios.' });
  }

  const bioMod = nextBio ? checkContentModeration(nextBio) : { ok: true };
  if (!bioMod.ok) {
    return res.status(400).json({ error: bioMod.reason });
  }

  let nextUsername = u.username;
  if (rawUsername !== undefined) {
    const clean = normalizeUsername(String(rawUsername));
    if (clean.length < 3 || clean.length > 24) {
      return res.status(400).json({ error: 'El nombre de usuario debe tener entre 3 y 24 caracteres.' });
    }
    if (clean.toLowerCase() !== u.username.toLowerCase()) {
      const taken = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?').get(clean, u.id);
      if (taken) {
        return res.status(409).json({ error: `El usuario @${clean} ya está ocupado.` });
      }
      nextUsername = clean;
    }
  }

  let linksJson = u.external_links;
  if (Array.isArray(externalLinks)) {
    const sanitizedLinks: Array<{ label: string; url: string }> = [];
    for (const item of externalLinks.slice(0, 5)) {
      const label = String(item?.label || '').trim().slice(0, 40);
      const url = String(item?.url || '').trim();
      if (url && isSafeExternalUrl(url)) {
        sanitizedLinks.push({ label: label || 'Enlace', url });
      }
    }
    linksJson = JSON.stringify(sanitizedLinks);
  }

  let notifyJson = u.notify_prefs;
  if (notifyPrefs && typeof notifyPrefs === 'object') {
    notifyJson = JSON.stringify({
      follows: Boolean(notifyPrefs.follows),
      likes: Boolean(notifyPrefs.likes),
      comments: Boolean(notifyPrefs.comments),
      replies: Boolean(notifyPrefs.replies),
      shares: Boolean(notifyPrefs.shares),
      system: notifyPrefs.system !== false,
    });
  }

  const nextShowCountry = u.age < 18 ? 0 : showCountry !== undefined ? (showCountry ? 1 : 0) : u.show_country;
  const nextIsPrivate = isPrivate !== undefined ? (isPrivate ? 1 : 0) : u.is_private;
  const nextCommentRule = ['everyone', 'followers', 'none'].includes(whoCanComment)
    ? whoCanComment
    : u.who_can_comment;
  const nextFollowRule = ['everyone', 'approval'].includes(whoCanFollow) ? whoCanFollow : u.who_can_follow;

  db.prepare(
    `UPDATE users SET
      first_name = ?, last_name = ?, artist_name = ?, username = ?, bio = ?,
      country = ?, show_country = ?, external_links = ?, is_private = ?,
      who_can_comment = ?, who_can_follow = ?, notify_prefs = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    nextFirst,
    nextLast,
    nextArtist,
    nextUsername,
    nextBio,
    nextCountry,
    nextShowCountry,
    linksJson,
    nextIsPrivate,
    nextCommentRule,
    nextFollowRule,
    notifyJson,
    u.id
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as DbUser;
  logActivity(u.id, 'profile_updated', 'user', String(u.id));
  res.json({ user: buildPublicUser(updated, updated) });
});

socialRouter.post('/profile/media', requireAuth, imageUpload.single('file'), (req: AuthedRequest, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Debes seleccionar una imagen válida.' });
  }
  const kind = req.body?.kind === 'cover' ? 'cover' : 'avatar';
  const url = `/uploads/images/${req.file.filename}`;
  const oldUrl = kind === 'cover' ? req.user!.cover_url : req.user!.avatar_url;

  db.prepare(
    `UPDATE users SET ${kind === 'cover' ? 'cover_url' : 'avatar_url'} = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(url, req.user!.id);

  if (oldUrl && oldUrl.startsWith('/uploads/images/')) {
    removeUploadedFileSafe(oldUrl);
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as DbUser;
  res.json({ url, user: buildPublicUser(updated, updated) });
});

socialRouter.post('/users/:id/follow', requireAuth, (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isFinite(targetId) || targetId === req.user!.id) {
    return res.status(400).json({ error: 'No puedes seguirte a ti mismo.' });
  }
  const target = db.prepare('SELECT * FROM users WHERE id = ? AND status = ?').get(targetId, 'active') as
    | DbUser
    | undefined;
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }
  if (isBlockedBetween(req.user!.id, targetId)) {
    return res.status(403).json({ error: 'Acción no permitida debido a un bloqueo.' });
  }

  const existing = db
    .prepare('SELECT * FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user!.id, targetId) as { id: number; status: string } | undefined;

  if (existing) {
    return res.json({ status: existing.status, message: 'Ya sigues o solicitaste seguir a este usuario.' });
  }

  const needsApproval = target.is_private === 1 || target.who_can_follow === 'approval';
  const status = needsApproval && target.role !== 'creator_admin' ? 'pending' : 'accepted';

  db.prepare('INSERT INTO follows (follower_id, following_id, status) VALUES (?, ?, ?)').run(
    req.user!.id,
    targetId,
    status
  );

  createNotification({
    userId: targetId,
    actorId: req.user!.id,
    type: status === 'pending' ? 'follow_request' : 'follow',
    title: status === 'pending' ? 'Nueva solicitud de seguimiento' : 'Nuevo seguidor',
    body:
      status === 'pending'
        ? `@${req.user!.username} solicitó seguirte.`
        : `@${req.user!.username} comenzó a seguirte.`,
    linkType: 'profile',
    linkId: req.user!.username,
  });

  res.json({ status });
});

socialRouter.delete('/users/:id/follow', requireAuth, (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const target = db.prepare('SELECT id, role, username FROM users WHERE id = ?').get(targetId) as
    | { id: number; role: string; username: string }
    | undefined;
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  // Enforce Creator Principal non-unfollow rule for normal users
  if (target.role === 'creator_admin' && req.user!.role !== 'creator_admin') {
    return res.status(403).json({
      error: 'No es posible dejar de seguir al creador principal de POMELIX.',
    });
  }

  db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.user!.id, targetId);
  res.json({ ok: true });
});

socialRouter.post('/follow-requests/:followerId/respond', requireAuth, (req: AuthedRequest, res) => {
  const followerId = Number(req.params.followerId);
  const action = req.body?.action === 'accept' ? 'accept' : 'reject';

  const row = db
    .prepare(`SELECT * FROM follows WHERE follower_id = ? AND following_id = ? AND status = 'pending'`)
    .get(followerId, req.user!.id) as { id: number } | undefined;

  if (!row) {
    return res.status(404).json({ error: 'Solicitud no encontrada.' });
  }

  if (action === 'accept') {
    db.prepare(`UPDATE follows SET status = 'accepted' WHERE id = ?`).run(row.id);
    createNotification({
      userId: followerId,
      actorId: req.user!.id,
      type: 'follow_accepted',
      title: 'Solicitud aceptada',
      body: `@${req.user!.username} aceptó tu solicitud de seguimiento.`,
      linkType: 'profile',
      linkId: req.user!.username,
    });
  } else {
    db.prepare('DELETE FROM follows WHERE id = ?').run(row.id);
  }
  res.json({ ok: true, action });
});

socialRouter.get('/users/:id/followers', requireAuth, (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' });
  if (isBlockedBetween(req.user!.id, targetId) && req.user!.role !== 'creator_admin') {
    return res.status(403).json({ error: 'Acceso denegado.' });
  }

  const accepted = db
    .prepare(
      `SELECT u.* FROM follows f
       JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ? AND f.status = 'accepted' AND u.status = 'active'
       ORDER BY f.created_at DESC`
    )
    .all(targetId) as DbUser[];

  let pending: DbUser[] = [];
  if (req.user!.id === targetId || req.user!.role === 'creator_admin') {
    pending = db
      .prepare(
        `SELECT u.* FROM follows f
         JOIN users u ON u.id = f.follower_id
         WHERE f.following_id = ? AND f.status = 'pending' AND u.status = 'active'
         ORDER BY f.created_at DESC`
      )
      .all(targetId) as DbUser[];
  }

  res.json({
    followers: accepted.map((u) => buildPublicUser(u, req.user)),
    pendingRequests: pending.map((u) => buildPublicUser(u, req.user)),
  });
});

socialRouter.get('/users/:id/following', requireAuth, (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUser | undefined;
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' });
  if (isBlockedBetween(req.user!.id, targetId) && req.user!.role !== 'creator_admin') {
    return res.status(403).json({ error: 'Acceso denegado.' });
  }

  const rows = db
    .prepare(
      `SELECT u.* FROM follows f
       JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ? AND f.status = 'accepted' AND u.status = 'active'
       ORDER BY f.created_at DESC`
    )
    .all(targetId) as DbUser[];

  res.json({ following: rows.map((u) => buildPublicUser(u, req.user)) });
});

socialRouter.post('/users/:id/block', requireAuth, (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user!.id) return res.status(400).json({ error: 'No puedes bloquearte a ti mismo.' });
  const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(targetId) as
    | { id: number; role: string }
    | undefined;
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' });
  if (target.role === 'creator_admin') {
    return res.status(403).json({ error: 'No puedes bloquear al creador principal.' });
  }

  const tx = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.user!.id, targetId);
    db.prepare('DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)').run(
      req.user!.id,
      targetId,
      targetId,
      req.user!.id
    );
  });
  tx();
  res.json({ ok: true });
});

socialRouter.delete('/users/:id/block', requireAuth, (req: AuthedRequest, res) => {
  const targetId = Number(req.params.id);
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user!.id, targetId);
  res.json({ ok: true });
});

socialRouter.get('/blocks', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`
    )
    .all(req.user!.id) as DbUser[];
  res.json({ blockedUsers: rows.map((u) => buildPublicUser(u, req.user)) });
});

// Internal POMELIX Shares
socialRouter.get('/shares', requireAuth, (req: AuthedRequest, res) => {
  const received = db
    .prepare(
      `SELECT sh.*,
        su.username as sender_username, su.artist_name as sender_artist_name, su.avatar_url as sender_avatar_url
       FROM shares sh
       JOIN users su ON su.id = sh.sender_id
       WHERE sh.recipient_id = ?
       ORDER BY sh.created_at DESC LIMIT 80`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const sent = db
    .prepare(
      `SELECT sh.*,
        ru.username as recipient_username, ru.artist_name as recipient_artist_name, ru.avatar_url as recipient_avatar_url
       FROM shares sh
       JOIN users ru ON ru.id = sh.recipient_id
       WHERE sh.sender_id = ?
       ORDER BY sh.created_at DESC LIMIT 80`
    )
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const hydrateItem = (row: Record<string, unknown>) => {
    let preview: unknown = null;
    if (row.item_type === 'song') {
      preview = db
        .prepare(
          `SELECT s.*, u.username as owner_username, u.artist_name as owner_artist_name
           FROM songs s JOIN users u ON u.id = s.owner_id WHERE s.id = ?`
        )
        .get(row.item_id);
    } else if (row.item_type === 'album') {
      preview = db
        .prepare(
          `SELECT a.*, u.username as owner_username, u.artist_name as owner_artist_name
           FROM albums a JOIN users u ON u.id = a.owner_id WHERE a.id = ?`
        )
        .get(row.item_id);
    } else if (row.item_type === 'playlist') {
      preview = db
        .prepare(
          `SELECT p.*, u.username as owner_username, u.artist_name as owner_artist_name
           FROM playlists p JOIN users u ON u.id = p.owner_id WHERE p.id = ?`
        )
        .get(row.item_id);
    } else if (row.item_type === 'profile') {
      const pu = db.prepare('SELECT * FROM users WHERE id = ?').get(row.item_id) as DbUser | undefined;
      preview = pu ? buildPublicUser(pu, req.user) : null;
    }
    return { ...row, item: preview };
  };

  res.json({
    received: received.map(hydrateItem),
    sent: sent.map(hydrateItem),
  });
});

socialRouter.post('/shares', requireAuth, (req: AuthedRequest, res) => {
  const { recipientUsername, itemType, itemId, message } = req.body || {};
  const cleanRecipient = normalizeUsername(String(recipientUsername || ''));
  const type = String(itemType || '');
  const id = Number(itemId);
  const msg = String(message || '').trim().slice(0, 240);

  if (!['song', 'album', 'profile', 'playlist'].includes(type) || !Number.isFinite(id)) {
    return res.status(400).json({ error: 'Elemento compartido inválido.' });
  }
  const recipient = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND status = ?').get(cleanRecipient, 'active') as
    | DbUser
    | undefined;
  if (!recipient) {
    return res.status(404).json({ error: 'Destinatario no encontrado.' });
  }
  if (recipient.id === req.user!.id) {
    return res.status(400).json({ error: 'Elige otro usuario para compartir.' });
  }
  if (isBlockedBetween(req.user!.id, recipient.id)) {
    return res.status(403).json({ error: 'No puedes compartir con este usuario.' });
  }
  // Minor protection: strangers cannot message/share directly to a minor unless mutual friends
  if (recipient.age < 18 && req.user!.role !== 'creator_admin') {
    const mutual = db
      .prepare(
        `SELECT 1 FROM follows f1 JOIN follows f2 ON f1.follower_id = f2.following_id AND f1.following_id = f2.follower_id
         WHERE f1.follower_id = ? AND f1.following_id = ? AND f1.status = 'accepted' AND f2.status = 'accepted'`
      )
      .get(req.user!.id, recipient.id);
    if (!mutual) {
      return res.status(403).json({ error: 'Por seguridad de menores, solo amigos mutuos pueden enviarle compartidos.' });
    }
  }

  let itemTitle = '';
  if (type === 'song') {
    const song = db.prepare('SELECT id, title, status, owner_id FROM songs WHERE id = ?').get(id) as
      | { id: number; title: string; status: string; owner_id: number }
      | undefined;
    if (!song || (song.status !== 'published' && song.owner_id !== req.user!.id)) {
      return res.status(404).json({ error: 'Canción no disponible para compartir.' });
    }
    itemTitle = song.title;
    db.prepare('UPDATE songs SET shares_count = shares_count + 1 WHERE id = ?').run(song.id);
  } else if (type === 'album') {
    const alb = db.prepare('SELECT id, title FROM albums WHERE id = ?').get(id) as { id: number; title: string } | undefined;
    if (!alb) return res.status(404).json({ error: 'Álbum no encontrado.' });
    itemTitle = alb.title;
  } else if (type === 'playlist') {
    const pl = db.prepare('SELECT id, title, is_public, owner_id FROM playlists WHERE id = ?').get(id) as
      | { id: number; title: string; is_public: number; owner_id: number }
      | undefined;
    if (!pl || (pl.is_public === 0 && pl.owner_id !== req.user!.id)) {
      return res.status(404).json({ error: 'Playlist no disponible.' });
    }
    itemTitle = pl.title;
  } else if (type === 'profile') {
    const prof = db.prepare('SELECT id, artist_name FROM users WHERE id = ?').get(id) as
      | { id: number; artist_name: string }
      | undefined;
    if (!prof) return res.status(404).json({ error: 'Perfil no encontrado.' });
    itemTitle = prof.artist_name;
  }

  const result = db
    .prepare(
      `INSERT INTO shares (sender_id, recipient_id, item_type, item_id, message) VALUES (?, ?, ?, ?, ?)`
    )
    .run(req.user!.id, recipient.id, type, id, msg);

  createNotification({
    userId: recipient.id,
    actorId: req.user!.id,
    type: 'share',
    title: 'Te compartieron contenido en POMELIX',
    body: `@${req.user!.username} te compartió "${itemTitle}".`,
    linkType: 'share',
    linkId: Number(result.lastInsertRowid),
  });

  res.status(201).json({ ok: true, id: Number(result.lastInsertRowid) });
});

socialRouter.post('/shares/:id/open', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare(`UPDATE shares SET opened_at = datetime('now') WHERE id = ? AND recipient_id = ?`).run(id, req.user!.id);
  res.json({ ok: true });
});

// Notifications
socialRouter.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
  const filter = String(req.query.filter || 'all');
  let whereExtra = '';
  if (filter === 'mentions') {
    whereExtra = `AND n.type IN ('comment', 'reply', 'share')`;
  } else if (filter === 'activity') {
    whereExtra = `AND n.type IN ('follow', 'follow_request', 'follow_accepted', 'like', 'upload', 'moderation', 'system')`;
  }

  const items = db
    .prepare(
      `SELECT n.*,
        au.username as actor_username, au.artist_name as actor_artist_name, au.avatar_url as actor_avatar_url
       FROM notifications n
       LEFT JOIN users au ON au.id = n.actor_id
       WHERE n.user_id = ? ${whereExtra}
       ORDER BY n.created_at DESC
       LIMIT 80`
    )
    .all(req.user!.id);

  res.json({ notifications: items });
});

socialRouter.post('/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

socialRouter.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

// Reports
socialRouter.post('/reports', requireAuth, (req: AuthedRequest, res) => {
  const { targetType, targetId, reason, details } = req.body || {};
  if (!['user', 'song', 'comment'].includes(targetType) || !Number.isFinite(Number(targetId)) || !String(reason || '').trim()) {
    return res.status(400).json({ error: 'Datos de reporte incompletos.' });
  }
  const result = db
    .prepare(
      `INSERT INTO reports (reporter_id, target_type, target_id, reason, details) VALUES (?, ?, ?, ?, ?)`
    )
    .run(req.user!.id, targetType, Number(targetId), String(reason).trim().slice(0, 140), String(details || '').trim().slice(0, 600));

  logActivity(req.user!.id, 'report_created', targetType, String(targetId));
  res.status(201).json({ ok: true, id: Number(result.lastInsertRowid) });
});
