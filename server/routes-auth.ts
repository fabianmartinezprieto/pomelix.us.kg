import { Router } from 'express';
import { db, getSetting, logActivity } from './db.js';
import {
  type AuthedRequest,
  buildPublicUser,
  clearSessionCookie,
  type DbUser,
  getEffectiveFeatureFlags,
  requireAuth,
  setSessionCookie,
} from './helpers.js';
import {
  checkRateLimit,
  createMediaToken,
  detectCountryFromHeaders,
  generateToken,
  hashIp,
  hashPassword,
  hashToken,
  normalizeUsername,
  sendMailIfConfigured,
  verifyPassword,
} from './security.js';

export const authRouter = Router();

authRouter.get('/bootstrap', (req: AuthedRequest, res) => {
  const creatorRow = db.prepare(`SELECT id FROM users WHERE role = 'creator_admin' LIMIT 1`).get();
  const globalMaint = getSetting<boolean>('maintenance_mode', false);
  const globalMsg = getSetting<string>(
    'maintenance_message',
    'Esta aplicación está en mantenimiento trabajando en mejoras para tu experiencia musical.'
  );
  const detectedCountry = detectCountryFromHeaders(req.headers);

  let maintenance: { active: boolean; message: string; isAccountMaintenance: boolean } = {
    active: false,
    message: '',
    isAccountMaintenance: false,
  };

  if (req.user) {
    if (req.user.role !== 'creator_admin') {
      if (req.user.maintenance_mode === 1) {
        maintenance = {
          active: true,
          message: req.user.maintenance_message || globalMsg,
          isAccountMaintenance: true,
        };
      } else if (globalMaint) {
        maintenance = {
          active: true,
          message: globalMsg,
          isAccountMaintenance: false,
        };
      }
    }
  } else if (globalMaint) {
    maintenance = {
      active: true,
      message: globalMsg,
      isAccountMaintenance: false,
    };
  }

  const unreadNotifications = req.user
    ? (
        db
          .prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0')
          .get(req.user.id) as { c: number }
      ).c
    : 0;

  res.json({
    user: req.user ? buildPublicUser(req.user, req.user) : null,
    mediaToken: req.user ? createMediaToken(req.user.id) : null,
    creatorExists: Boolean(creatorRow),
    detectedCountry,
    maintenance,
    featureFlags: getEffectiveFeatureFlags(req.user),
    unreadNotifications,
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
  });
});

authRouter.get('/auth/check-username', (req, res) => {
  const raw = String(req.query.username || '');
  const clean = normalizeUsername(raw);
  if (clean.length < 3 || clean.length > 24) {
    return res.json({ available: false, username: clean, reason: 'Debe tener entre 3 y 24 caracteres.' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(clean);
  return res.json({
    available: !exists,
    username: clean,
    reason: exists ? 'Ese nombre de usuario ya está en uso.' : null,
  });
});

function createUserSession(userId: number, rememberMe: boolean, userAgent: string) {
  const token = generateToken(32);
  const tokenHash = hashToken(token);
  const days = rememberMe ? 30 : 1;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, device_label, remember_me, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, userAgent.slice(0, 120), rememberMe ? 1 : 0, expiresAt);
  return token;
}

authRouter.post('/auth/register', async (req: AuthedRequest, res) => {
  const ip = hashIp(req.ip || 'unknown');
  if (!checkRateLimit(`reg:${ip}`, 15, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Demasiados intentos de registro. Intenta más tarde.' });
  }

  const {
    firstName,
    lastName,
    username: rawUsername,
    email: rawEmail,
    password,
    confirmPassword,
    age: rawAge,
    phone,
    country,
  } = req.body || {};

  const fName = String(firstName || '').trim();
  const lName = String(lastName || '').trim();
  const username = normalizeUsername(String(rawUsername || ''));
  const email = String(rawEmail || '').trim().toLowerCase();
  const pass = String(password || '');
  const confirm = String(confirmPassword || '');
  const age = Number(rawAge);
  const phoneClean = String(phone || '').trim();
  const countryClean = String(country || '').trim() || detectCountryFromHeaders(req.headers);

  if (!fName || !lName) {
    return res.status(400).json({ error: 'Nombre y apellido son obligatorios.' });
  }
  if (username.length < 3 || username.length > 24) {
    return res.status(400).json({ error: 'El nombre de usuario debe tener entre 3 y 24 caracteres válidos.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Correo electrónico inválido.' });
  }
  if (pass.length < 8) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
  }
  if (pass !== confirm) {
    return res.status(400).json({ error: 'Las contraseñas no coinciden.' });
  }
  if (!Number.isFinite(age) || age < 13 || age > 120) {
    return res.status(400).json({ error: 'Debes ingresar una edad válida (mínimo 13 años).' });
  }
  if (phoneClean.length < 6) {
    return res.status(400).json({ error: 'Número de teléfono obligatorio.' });
  }

  const existingUser = db
    .prepare('SELECT id, username, email FROM users WHERE username = ? OR email = ?')
    .get(username, email) as { id: number; username: string; email: string } | undefined;

  if (existingUser) {
    if (existingUser.username.toLowerCase() === username) {
      return res.status(409).json({ error: `El usuario @${username} ya está registrado.` });
    }
    return res.status(409).json({ error: 'Ese correo electrónico ya tiene una cuenta.' });
  }

  const isMinor = age < 18;
  const result = db
    .prepare(
      `INSERT INTO users (
        first_name, last_name, artist_name, username, email, password_hash,
        age, phone, country, show_country, role, status, email_verified,
        is_private, who_can_comment, who_can_follow
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', 'active', 0, ?, ?, ?)`
    )
    .run(
      fName,
      lName,
      `${fName} ${lName}`.trim(),
      username,
      email,
      hashPassword(pass),
      Math.floor(age),
      phoneClean,
      countryClean,
      isMinor ? 0 : 1,
      isMinor ? 1 : 0,
      isMinor ? 'followers' : 'everyone',
      isMinor ? 'approval' : 'everyone'
    );

  const userId = Number(result.lastInsertRowid);
  const verifyToken = generateToken(24);
  const verifyExpires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
    userId,
    hashToken(verifyToken),
    verifyExpires
  );

  const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const verifyUrl = `${appUrl}/?verifyEmail=${verifyToken}`;
  const mailRes = await sendMailIfConfigured({
    to: email,
    subject: 'Verifica tu correo en POMELIX',
    text: `Bienvenido a POMELIX, ${fName}. Verifica tu cuenta en: ${verifyUrl}`,
    html: `<p>Bienvenido a <strong>POMELIX</strong>, ${fName}.</p><p>Haz clic para verificar tu cuenta: <a href="${verifyUrl}">${verifyUrl}</a></p>`,
  });

  if (!mailRes.sent) {
    console.info(`[POMELIX] Verification link for @${username}: ${verifyUrl}`);
  }

  const sessionToken = createUserSession(userId, true, String(req.headers['user-agent'] || ''));
  setSessionCookie(res, req, sessionToken, true);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
  logActivity(userId, 'user_register', 'user', String(userId), { username, country: countryClean }, ip);

  res.status(201).json({
    token: sessionToken,
    mediaToken: createMediaToken(userId),
    user: buildPublicUser(userRow, userRow),
    emailSent: mailRes.sent,
    featureFlags: getEffectiveFeatureFlags(userRow),
  });
});

// One-time Creator Principal bootstrap (locks permanently once 1 creator_admin exists)
authRouter.post('/auth/claim-creator', (req: AuthedRequest, res) => {
  const existingCreator = db.prepare(`SELECT id FROM users WHERE role = 'creator_admin' LIMIT 1`).get();
  if (existingCreator) {
    return res.status(403).json({ error: 'El creador principal ya fue configurado.' });
  }

  const { firstName, lastName, username: rawUsername, email: rawEmail, password, confirmPassword, age: rawAge, phone, country } =
    req.body || {};
  const fName = String(firstName || '').trim();
  const lName = String(lastName || '').trim();
  const username = normalizeUsername(String(rawUsername || ''));
  const email = String(rawEmail || '').trim().toLowerCase();
  const pass = String(password || '');
  const confirm = String(confirmPassword || '');
  const age = Number(rawAge || 20);
  const phoneClean = String(phone || '').trim();
  const countryClean = String(country || '').trim() || 'Paraguay';

  if (!fName || !lName || !username || !email || pass.length < 8 || pass !== confirm || !phoneClean) {
    return res.status(400).json({ error: 'Completa todos los campos requeridos correctamente.' });
  }

  const dup = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
  if (dup) {
    return res.status(409).json({ error: 'El correo o usuario ya existe.' });
  }

  const result = db
    .prepare(
      `INSERT INTO users (
        first_name, last_name, artist_name, username, email, password_hash,
        age, phone, country, role, status, email_verified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'creator_admin', 'active', 1)`
    )
    .run(fName, lName, `${fName} ${lName}`.trim(), username, email, hashPassword(pass), Math.floor(age), phoneClean, countryClean);

  const userId = Number(result.lastInsertRowid);
  const sessionToken = createUserSession(userId, true, String(req.headers['user-agent'] || ''));
  setSessionCookie(res, req, sessionToken, true);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUser;
  logActivity(userId, 'creator_claimed', 'user', String(userId), { username });

  res.status(201).json({
    token: sessionToken,
    mediaToken: createMediaToken(userId),
    user: buildPublicUser(userRow, userRow),
    featureFlags: getEffectiveFeatureFlags(userRow),
  });
});

authRouter.post('/auth/login', (req: AuthedRequest, res) => {
  const ip = hashIp(req.ip || 'unknown');
  if (!checkRateLimit(`login:${ip}`, 25, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'Demasiados intentos de inicio de sesión. Espera unos minutos.' });
  }

  const { identifier, password, rememberMe } = req.body || {};
  const idClean = String(identifier || '').trim();
  const pass = String(password || '');

  if (!idClean || !pass) {
    return res.status(400).json({ error: 'Ingresa tu correo o nombre y tu contraseña.' });
  }

  const normalizedHandle = normalizeUsername(idClean);
  const user = db
    .prepare(
      `SELECT * FROM users
       WHERE LOWER(email) = LOWER(?)
          OR LOWER(username) = LOWER(?)
          OR LOWER(TRIM(first_name || ' ' || last_name)) = LOWER(?)
       LIMIT 1`
    )
    .get(idClean, normalizedHandle, idClean) as DbUser | undefined;

  if (!user || !verifyPassword(pass, user.password_hash)) {
    return res.status(401).json({ error: 'Credenciales incorrectas.' });
  }

  if (user.status === 'blocked' || user.status === 'suspended') {
    return res.status(403).json({
      error:
        user.status === 'blocked'
          ? 'Tu cuenta está bloqueada por administración.'
          : 'Tu cuenta está suspendida temporalmente.',
      status: user.status,
      reason: user.status_reason,
    });
  }

  const remember = rememberMe !== false;
  const token = createUserSession(user.id, remember, String(req.headers['user-agent'] || ''));
  setSessionCookie(res, req, token, remember);
  logActivity(user.id, 'user_login', 'user', String(user.id), {}, ip);

  res.json({
    token,
    mediaToken: createMediaToken(user.id),
    user: buildPublicUser(user, user),
    featureFlags: getEffectiveFeatureFlags(user),
  });
});

authRouter.post('/auth/logout', (req: AuthedRequest, res) => {
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

authRouter.post('/auth/verify-email', (req: AuthedRequest, res) => {
  const { token } = req.body || {};
  if (token) {
    const tHash = hashToken(String(token).trim());
    const record = db
      .prepare('SELECT * FROM email_verifications WHERE token_hash = ? AND used_at IS NULL')
      .get(tHash) as { id: number; user_id: number; expires_at: string } | undefined;
    if (!record || new Date(record.expires_at).getTime() <= Date.now()) {
      return res.status(400).json({ error: 'El enlace de verificación expiró o no es válido.' });
    }
    db.prepare(`UPDATE email_verifications SET used_at = datetime('now') WHERE id = ?`).run(record.id);
    db.prepare(`UPDATE users SET email_verified = 1, updated_at = datetime('now') WHERE id = ?`).run(record.user_id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(record.user_id) as DbUser;
    return res.json({ verified: true, user: buildPublicUser(updated, updated) });
  }

  // If SMTP is not configured, allow authenticated user to confirm verification of their own session account
  if (!req.user) {
    return res.status(401).json({ error: 'Sesión requerida para verificar el correo.' });
  }
  const smtpReady = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  if (smtpReady && req.user.email_verified === 0) {
    return res.status(400).json({ error: 'Revisa el enlace enviado a tu correo electrónico.' });
  }
  db.prepare(`UPDATE users SET email_verified = 1, updated_at = datetime('now') WHERE id = ?`).run(req.user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id) as DbUser;
  res.json({ verified: true, user: buildPublicUser(updated, updated) });
});

authRouter.post('/auth/forgot-password', async (req, res) => {
  const ip = hashIp(req.ip || 'unknown');
  if (!checkRateLimit(`forgot:${ip}`, 10, 30 * 60 * 1000)) {
    return res.status(429).json({ error: 'Demasiadas solicitudes. Intenta más tarde.' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) {
    return res.status(400).json({ error: 'Ingresa tu correo electrónico.' });
  }

  const user = db.prepare('SELECT id, first_name, email FROM users WHERE LOWER(email) = LOWER(?)').get(email) as
    | { id: number; first_name: string; email: string }
    | undefined;

  let emailSent = false;
  if (user) {
    const rawToken = generateToken(32);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(
      user.id,
      hashToken(rawToken),
      expiresAt
    );

    const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const resetLink = `${appUrl}/?resetToken=${rawToken}`;
    const mail = await sendMailIfConfigured({
      to: user.email,
      subject: 'Recuperar contraseña en POMELIX',
      text: `Hola ${user.first_name}, restablece tu contraseña (válido por 30 minutos y un solo uso): ${resetLink}`,
      html: `<p>Hola ${user.first_name},</p><p>Usa este enlace seguro de un solo uso (expira en 30 minutos):</p><p><a href="${resetLink}">${resetLink}</a></p>`,
    });
    emailSent = mail.sent;
    if (!mail.sent) {
      console.info(`[POMELIX] Password reset link for ${user.email}: ${resetLink}`);
    }
    logActivity(user.id, 'password_reset_requested', 'user', String(user.id), { emailSent }, ip);
  }

  res.json({
    ok: true,
    emailSent,
    smtpConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
    message: emailSent
      ? 'Si el correo existe, enviamos un enlace seguro de recuperación válido por 30 minutos.'
      : 'Solicitud registrada. Si no hay correo SMTP configurado, puedes enviar una solicitud de recuperación directa al Creador Principal.',
  });
});

authRouter.get('/auth/verify-reset-token', (req, res) => {
  const token = String(req.query.token || '').trim();
  if (!token) return res.status(400).json({ valid: false, error: 'Token faltante.' });
  const row = db
    .prepare(
      `SELECT pr.*, u.email, u.username
       FROM password_resets pr
       JOIN users u ON u.id = pr.user_id
       WHERE pr.token_hash = ?`
    )
    .get(hashToken(token)) as
    | { id: number; user_id: number; expires_at: string; used_at: string | null; email: string; username: string }
    | undefined;

  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return res.status(400).json({ valid: false, error: 'El enlace expiró o ya fue utilizado.' });
  }
  res.json({ valid: true, username: row.username });
});

authRouter.post('/auth/reset-password', (req, res) => {
  const { token, newPassword, confirmPassword } = req.body || {};
  const tClean = String(token || '').trim();
  const pass = String(newPassword || '');
  const confirm = String(confirmPassword || '');

  if (!tClean || pass.length < 8 || pass !== confirm) {
    return res.status(400).json({ error: 'Verifica el enlace y asegúrate de que las contraseñas coincidan (mín. 8 caracteres).' });
  }

  const row = db
    .prepare('SELECT * FROM password_resets WHERE token_hash = ?')
    .get(hashToken(tClean)) as { id: number; user_id: number; expires_at: string; used_at: string | null } | undefined;

  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return res.status(400).json({ error: 'El enlace de recuperación expiró o ya fue utilizado.' });
  }

  const tx = db.transaction(() => {
    db.prepare(`UPDATE password_resets SET used_at = datetime('now') WHERE id = ?`).run(row.id);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(pass),
      row.user_id
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
  });
  tx();

  logActivity(row.user_id, 'password_reset_completed', 'user', String(row.user_id));
  res.json({ ok: true, message: 'Contraseña actualizada correctamente.' });
});

// Direct Account Recovery Request (for Creator Principal review & recovery)
authRouter.post('/auth/recovery-request', (req: AuthedRequest, res) => {
  const ip = hashIp(req.ip || 'unknown');
  if (!checkRateLimit(`recreq:${ip}`, 10, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Demasiadas solicitudes. Intenta más tarde.' });
  }
  const { firstName, lastName, username, email, phone, reason } = req.body || {};
  const fName = String(firstName || '').trim();
  const lName = String(lastName || '').trim();
  const uname = normalizeUsername(String(username || ''));
  const mail = String(email || '').trim().toLowerCase();
  const ph = String(phone || '').trim();
  const rsn = String(reason || '').trim();

  if (!fName || !lName || !mail || !ph) {
    return res.status(400).json({ error: 'Nombre, apellido, correo electrónico y teléfono son obligatorios.' });
  }

  const matchedUser = db
    .prepare(
      `SELECT * FROM users
       WHERE (? != '' AND LOWER(username) = LOWER(?))
          OR LOWER(email) = LOWER(?)
          OR phone = ?
       LIMIT 1`
    )
    .get(uname, uname, mail, ph) as DbUser | undefined;

  const snapshot = matchedUser
    ? {
        id: matchedUser.id,
        firstName: matchedUser.first_name,
        lastName: matchedUser.last_name,
        username: matchedUser.username,
        email: matchedUser.email,
        phone: matchedUser.phone,
        country: matchedUser.country,
      }
    : {};

  const result = db
    .prepare(
      `INSERT INTO account_recovery_requests (
        user_id, submitted_first_name, submitted_last_name, submitted_username,
        submitted_email, submitted_phone, submitted_reason, previous_snapshot
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(matchedUser?.id ?? req.user?.id ?? null, fName, lName, uname, mail, ph, rsn, JSON.stringify(snapshot));

  logActivity(matchedUser?.id ?? null, 'recovery_request_submitted', 'recovery', String(result.lastInsertRowid), {
    mail,
    uname,
  });

  res.status(201).json({
    ok: true,
    requestId: Number(result.lastInsertRowid),
    message: 'Tu solicitud fue enviada al Creador Principal para verificar y recuperar tu cuenta.',
  });
});

// Change own password while authenticated
authRouter.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body || {};
  if (!verifyPassword(String(currentPassword || ''), req.user!.password_hash)) {
    return res.status(400).json({ error: 'La contraseña actual es incorrecta.' });
  }
  const next = String(newPassword || '');
  if (next.length < 8 || next !== String(confirmPassword || '')) {
    return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres y coincidir.' });
  }
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    hashPassword(next),
    req.user!.id
  );
  logActivity(req.user!.id, 'password_changed', 'user', String(req.user!.id));
  res.json({ ok: true });
});
