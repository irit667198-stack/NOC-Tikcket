import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import {
  db,
  factoryResetSystem,
  getBrandingSettings,
  getDomainSettings,
  getPublicNotificationSettings,
  getRawNotificationConfig,
  importWpMigration,
  initSchema,
  mapChatMessage,
  mapChatSession,
  mapKbDoc,
  mapNotifLog,
  mapOrg,
  mapTask,
  mapTicket,
  mapUser,
  newId,
  nextTicketSequence,
  previewWpMigration,
  seedInitialOperationalData,
  setSetting,
  syncOrganizationNameOnRelatedRecords,
  UPLOADS_DIR,
} from './server/db.ts';
import {
  type AuthedRequest,
  clearSessionCookie,
  createSession,
  deleteSession,
  extractBearerToken,
  getUserByToken,
  hashPassword,
  setSessionCookie,
  needsFirstRunSetup,
  requireAuth,
  requireRole,
  verifyEnvPasscode,
  verifyPassword,
} from './server/auth.ts';
import {
  broadcastToChatSession,
  broadcastToStaff,
  broadcastToTicketAudience,
  registerSseClient,
} from './server/sse.ts';
import {
  detectBotChatIds,
  notifyStaffNewTicket,
  runOverdueAndAutoCloseCheck,
  sendEmailNotification,
  sendMelipayamakSms,
  sendMessengerMessage,
  sendTaskReminder,
  startBackgroundScheduler,
} from './server/notifications.ts';
import { runNetworkDiagnostic } from './server/networkTools.ts';
import {
  streamDeployKitZip,
  streamManualBackupZip,
  WP_EXPORTER_PHP_CONTENT,
} from './server/deployKit.ts';
import {
  computeSlaDueAt,
  generateTicketCode,
  getCategoryLabel,
  getPriorityMeta,
  getStatusMeta,
  isTicketOverdue,
  normalizeDigits,
  normalizeIranMobile,
  renderSmsTemplate,
} from './src/shared/utils.ts';
import type {
  TicketCategory,
  TicketPriority,
  TicketStatus,
  UserRole,
} from './src/shared/types.ts';

initSchema();
seedInitialOperationalData();
startBackgroundScheduler();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '15mb' }));

// Allowed attachment extensions & safe Multer disk storage
const ALLOWED_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.txt', '.log', '.pcap',
  '.pcapng', '.cap', '.csv', '.json', '.zip', '.cfg', '.conf', '.rsc', '.doc', '.docx',
]);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 25 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new Error('فرمت فایل مجاز نیست. فرمت‌های مجاز: تصویر، PDF، لاگ، pcap، txt، zip و تنظیمات شبکه.'));
      return;
    }
    cb(null, true);
  },
});

function resolveSafeUploadPath(storedName: string): string | null {
  const base = path.basename(storedName);
  const resolved = path.resolve(UPLOADS_DIR, base);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: 'sqlite-wal', time: new Date().toISOString() });
});

// Public bootstrap info (no secrets)
app.get('/api/bootstrap', (_req, res) => {
  const rawCfg = getRawNotificationConfig();
  const orgCount = db.prepare('SELECT COUNT(*) AS cnt FROM organizations').get() as { cnt: number };
  const tktCount = db.prepare('SELECT COUNT(*) AS cnt FROM tickets').get() as { cnt: number };
  res.json({
    needsSetup: needsFirstRunSetup(),
    hasEnvPasscode: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    branding: getBrandingSettings(),
    liveChatPublic: {
      title: rawCfg.liveChatTitle,
      welcome: rawCfg.liveChatWelcome,
      offlineMode: rawCfg.liveChatOfflineMode,
      offlineMessage: rawCfg.liveChatOfflineMessage,
    },
    stats: {
      organizations: Number(orgCount.cnt),
      tickets: Number(tktCount.cnt),
    },
  });
});

// Public organization list for customer registration / selection
app.get('/api/public/organizations', (_req, res) => {
  const rows = db.prepare('SELECT id, name, code, sla_tier FROM organizations WHERE active = 1 ORDER BY name ASC').all();
  res.json({ organizations: rows.map((r) => ({ id: String(r.id), name: String(r.name), code: String(r.code || ''), slaTier: String(r.sla_tier || 'silver') })) });
});

// Real-Time SSE stream
app.get('/api/events', (req, res) => {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  const chatSessionId = typeof req.query.chatSessionId === 'string' ? req.query.chatSessionId.trim() : undefined;
  if (!user && !chatSessionId) {
    res.status(401).json({ error: 'Authentication required for event stream' });
    return;
  }
  registerSseClient(newId('sse'), res, user, chatSessionId);
});

// === AUTH & FIRST-RUN SETUP ===
app.post('/api/auth/setup', (req, res) => {
  if (!needsFirstRunSetup()) {
    res.status(403).json({ error: 'راه‌اندازی اولیه قبلاً انجام و قفل شده است.' });
    return;
  }
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  const password = String(req.body?.password || '');

  if (!fullName || fullName.length < 2) {
    res.status(400).json({ error: 'نام و نام خانوادگی مدیر را وارد کنید.' });
    return;
  }
  if (!email && !mobile) {
    res.status(400).json({ error: 'وارد کردن ایمیل یا شماره موبایل مدیر الزامی است.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'رمز عبور مدیر باید حداقل ۸ کاراکتر باشد.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const id = newId('usr_adm');
  const hash = hashPassword(password);

  db.exec('BEGIN IMMEDIATE;');
  try {
    const check = db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND active = 1 AND length(password_hash) > 10`)
      .get() as { cnt: number };
    if (Number(check.cnt) > 0) {
      db.exec('ROLLBACK;');
      res.status(403).json({ error: 'راه‌اندازی اولیه قبلاً قفل شده است.' });
      return;
    }
    db.prepare(
      `INSERT INTO users (id, full_name, email, mobile, password_hash, role, specialty, shift_status, sms_alerts_enabled, avatar_url, active, created_at)
       VALUES (?, ?, ?, ?, ?, 'admin', 'مدیریت عملیات شبکه (NOC)', 'on_duty', 1, '/src/assets/images/avatar_admin_1798237398240.jpg', 1, ?)`
    ).run(id, fullName, email, mobile, hash, nowIso);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    res.status(500).json({ error: 'خطا در ثبت مدیر اولیه: ' + (err instanceof Error ? err.message : '') });
    return;
  }

  const token = createSession(id);
  setSessionCookie(req, res, token);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id)!;
  res.status(201).json({ token, user: mapUser(userRow) });
});

app.post('/api/auth/login', (req, res) => {
  const rawIdentifier = String(req.body?.identifier || req.body?.email || req.body?.mobile || '').trim();
  const password = String(req.body?.password || '');

  if (!rawIdentifier || !password) {
    res.status(400).json({ error: 'ایمیل یا شماره موبایل و رمز عبور الزامی است.' });
    return;
  }

  const normalizedEmail = rawIdentifier.toLowerCase();
  const normalizedMobile = normalizeIranMobile(rawIdentifier);

  const row = db
    .prepare(
      `SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       WHERE u.active = 1 AND ((lower(u.email) = ? AND u.email != '') OR (u.mobile = ? AND u.mobile != ''))
       LIMIT 1`
    )
    .get(normalizedEmail, normalizedMobile);

  if (!row) {
    res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    return;
  }

  const isAdminEnvOverride = row.role === 'admin' && verifyEnvPasscode(password);
  const passwordValid = verifyPassword(password, String(row.password_hash || '')) || isAdminEnvOverride;
  if (!passwordValid) {
    res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    return;
  }

  const token = createSession(String(row.id));
  setSessionCookie(req, res, token);
  res.json({ token, user: mapUser(row) });
});

// === PASSWORD RESET (SMS OTP - NO EMAIL) ===
app.post('/api/auth/password-reset/request', async (req, res) => {
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  if (!mobile || !/^09\d{9}$/.test(mobile)) {
    res.status(400).json({ error: 'لطفاً یک شماره موبایل معتبر ایرانی (مثال: 09123456789) وارد کنید.' });
    return;
  }

  const cfg = getRawNotificationConfig();
  if (!cfg.melipayamakEnabled || !cfg.melipayamakUsername || !cfg.melipayamakPassword) {
    res.status(503).json({
      error: 'ارسال پیامک در حال حاضر فعال نیست. لطفاً با مدیر شبکه تماس بگیرید تا رمز عبور موقت برای شما تنظیم کند.',
    });
    return;
  }

  // Rate limit: max 1 OTP per 60 seconds per mobile
  const recent = db
    .prepare('SELECT created_at FROM password_reset_otps WHERE mobile = ? ORDER BY created_at DESC LIMIT 1')
    .get(mobile) as { created_at: string } | undefined;
  if (recent) {
    const elapsedSec = (Date.now() - new Date(recent.created_at).getTime()) / 1000;
    if (elapsedSec < 60) {
      res.status(429).json({
        error: `لطفاً ${Math.ceil(60 - elapsedSec)} ثانیه دیگر برای درخواست مجدد کد صبر کنید.`,
      });
      return;
    }
  }

  const userRow = db
    .prepare('SELECT id, full_name, mobile FROM users WHERE active = 1 AND mobile = ? LIMIT 1')
    .get(mobile) as { id: string; full_name: string; mobile: string } | undefined;

  if (!userRow) {
    // Generic response to prevent mobile enumeration
    res.json({
      ok: true,
      message: 'اگر این شماره موبایل در سامانه ثبت شده باشد، کد تایید ۶ رقمی پیامک می‌شود.',
    });
    return;
  }

  const otpCode = String(crypto.randomInt(100000, 999999));
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 10 * 60_000).toISOString();
  const otpId = newId('otp');

  db.prepare('UPDATE password_reset_otps SET used = 1 WHERE user_id = ? AND used = 0').run(userRow.id);
  db.prepare(
    `INSERT INTO password_reset_otps (id, user_id, mobile, code_hash, expires_at, attempts, used, created_at)
     VALUES (?, ?, ?, ?, ?, 0, 0, ?)`
  ).run(otpId, userRow.id, mobile, hashPassword(otpCode), expiresIso, nowIso);

  const smsRes = await sendMelipayamakSms({
    to: mobile,
    text: `${userRow.full_name} گرامی، کد تایید بازنشانی رمز عبور شما در سامانه پشتیبانی دهکده مجازی وب: ${otpCode} (اعتبار ۱۰ دقیقه)`,
    bodyId: cfg.melipayamakBodyIdOtp || undefined,
    patternArgs: cfg.melipayamakBodyIdOtp ? [userRow.full_name, otpCode] : undefined,
    eventType: 'password_reset_otp',
  });

  if (!smsRes.ok) {
    db.prepare('UPDATE password_reset_otps SET used = 1 WHERE id = ?').run(otpId);
    res.status(502).json({
      error: 'ارسال پیامک کد تایید ناموفق بود. لطفاً با مدیر شبکه تماس بگیرید تا رمز عبور موقت برای شما تنظیم کند.',
    });
    return;
  }

  res.json({
    ok: true,
    message: 'کد تایید ۶ رقمی به شماره موبایل شما پیامک شد (اعتبار ۱۰ دقیقه).',
  });
});

app.post('/api/auth/password-reset/confirm', (req, res) => {
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  const code = normalizeDigits(String(req.body?.code || '')).replace(/\D/g, '');
  const newPassword = String(req.body?.newPassword || '');

  if (!mobile || !/^09\d{9}$/.test(mobile)) {
    res.status(400).json({ error: 'شماره موبایل معتبر نیست.' });
    return;
  }
  if (code.length !== 6) {
    res.status(400).json({ error: 'کد تایید باید ۶ رقم باشد.' });
    return;
  }
  if (newPassword.length < 4) {
    res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.' });
    return;
  }

  const otpRow = db
    .prepare(
      `SELECT id, user_id, code_hash, expires_at, attempts
       FROM password_reset_otps
       WHERE mobile = ? AND used = 0
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(mobile) as { id: string; user_id: string; code_hash: string; expires_at: string; attempts: number } | undefined;

  if (!otpRow) {
    res.status(400).json({ error: 'کد تایید معتبر یافت نشد. لطفاً مجدداً درخواست کد دهید.' });
    return;
  }
  if (new Date(otpRow.expires_at).getTime() < Date.now()) {
    db.prepare('UPDATE password_reset_otps SET used = 1 WHERE id = ?').run(otpRow.id);
    res.status(400).json({ error: 'کد تایید منقضی شده است. لطفاً کد جدید دریافت کنید.' });
    return;
  }
  if (Number(otpRow.attempts) >= 5) {
    db.prepare('UPDATE password_reset_otps SET used = 1 WHERE id = ?').run(otpRow.id);
    res.status(429).json({ error: 'تعداد تلاش‌های اشتباه بیش از حد مجاز است. لطفاً کد جدید دریافت کنید.' });
    return;
  }

  if (!verifyPassword(code, otpRow.code_hash)) {
    db.prepare('UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = ?').run(otpRow.id);
    res.status(400).json({ error: 'کد تایید واردشده اشتباه است.' });
    return;
  }

  db.prepare('UPDATE password_reset_otps SET used = 1 WHERE user_id = ? AND used = 0').run(otpRow.user_id);
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hashPassword(newPassword), otpRow.user_id);
  // Invalidate old sessions after password reset
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(otpRow.user_id);

  const userRow = db
    .prepare(`SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE u.id = ? AND u.active = 1`)
    .get(otpRow.user_id);
  if (!userRow) {
    res.status(404).json({ error: 'حساب کاربری فعال نیست.' });
    return;
  }

  const token = createSession(String(userRow.id));
  setSessionCookie(req, res, token);
  res.json({ ok: true, token, user: mapUser(userRow) });
});

app.post('/api/auth/register', (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  const password = String(req.body?.password || '');
  const organizationId = req.body?.organizationId ? String(req.body.organizationId).trim() : null;

  if (!fullName || (!email && !mobile) || password.length < 6) {
    res.status(400).json({ error: 'لطفاً نام، ایمیل یا موبایل و رمز عبور حداقل ۶ کاراکتری را وارد کنید.' });
    return;
  }

  const dup = db
    .prepare(`SELECT id FROM users WHERE (lower(email) = ? AND ? != '') OR (mobile = ? AND ? != '') LIMIT 1`)
    .get(email, email, mobile, mobile);
  if (dup) {
    res.status(409).json({ error: 'کاربری با این ایمیل یا شماره موبایل قبلاً ثبت شده است.' });
    return;
  }

  const id = newId('usr_c');
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, full_name, email, mobile, password_hash, role, organization_id, specialty, shift_status, sms_alerts_enabled, avatar_url, active, created_at)
     VALUES (?, ?, ?, ?, ?, 'customer', ?, '', 'off_duty', 1, '', 1, ?)`
  ).run(id, fullName, email, mobile, hashPassword(password), organizationId, nowIso);

  const token = createSession(id);
  setSessionCookie(req, res, token);
  const userRow = db
    .prepare(
      `SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier
       FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE u.id = ?`
    )
    .get(id)!;
  res.status(201).json({ token, user: mapUser(userRow) });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const confirmPassword = req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : null;

  if (newPassword.length < 4) {
    res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.' });
    return;
  }
  if (confirmPassword !== null && newPassword !== confirmPassword) {
    res.status(400).json({ error: 'رمز عبور جدید و تکرار آن یکسان نیستند.' });
    return;
  }

  const row = db
    .prepare('SELECT password_hash, must_change_password FROM users WHERE id = ? AND active = 1')
    .get(userId) as { password_hash: string; must_change_password: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'حساب کاربری یافت نشد.' });
    return;
  }

  const forced = Number(row.must_change_password) === 1;
  if (!forced && row.password_hash && String(row.password_hash).length > 10) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'رمز عبور فعلی اشتباه است.' });
      return;
    }
  }

  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
    hashPassword(newPassword),
    userId
  );

  const updated = db
    .prepare(`SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE u.id = ?`)
    .get(userId)!;
  res.json({ ok: true, user: mapUser(updated) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  deleteSession(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// === ORGANIZATIONS ===
app.get('/api/organizations', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT o.*, (SELECT COUNT(*) FROM tickets t WHERE t.organization_id = o.id) AS ticket_count
       FROM organizations o ORDER BY o.name ASC`
    )
    .all();
  res.json({ organizations: rows.map(mapOrg) });
});

app.post('/api/organizations', requireRole('admin'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'نام سازمان الزامی است.' });
    return;
  }
  const id = newId('org');
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO organizations (id, name, code, sla_tier, sla_response_minutes, sla_resolve_hours, phone, contact_person, address, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    String(req.body?.code || '').trim().toUpperCase().slice(0, 12),
    String(req.body?.slaTier || 'silver'),
    Number(req.body?.slaResponseMinutes || 60),
    Number(req.body?.slaResolveHours || 12),
    normalizeDigits(String(req.body?.phone || '')),
    String(req.body?.contactPerson || ''),
    String(req.body?.address || ''),
    req.body?.active === false ? 0 : 1,
    nowIso
  );
  const row = db.prepare('SELECT *, 0 AS ticket_count FROM organizations WHERE id = ?').get(id)!;
  res.status(201).json({ organization: mapOrg(row) });
});

app.put('/api/organizations/:id', requireRole('admin'), (req, res) => {
  const orgId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
  if (!existing) {
    res.status(404).json({ error: 'سازمان یافت نشد.' });
    return;
  }
  const name = String(req.body?.name ?? existing.name).trim();
  db.prepare(
    `UPDATE organizations SET name = ?, code = ?, sla_tier = ?, sla_response_minutes = ?, sla_resolve_hours = ?, phone = ?, contact_person = ?, address = ?, active = ?
     WHERE id = ?`
  ).run(
    name,
    String(req.body?.code ?? existing.code).trim().toUpperCase().slice(0, 12),
    String(req.body?.slaTier ?? existing.sla_tier),
    Number(req.body?.slaResponseMinutes ?? existing.sla_response_minutes),
    Number(req.body?.slaResolveHours ?? existing.sla_resolve_hours),
    normalizeDigits(String(req.body?.phone ?? existing.phone)),
    String(req.body?.contactPerson ?? existing.contact_person),
    String(req.body?.address ?? existing.address),
    req.body?.active === undefined ? Number(existing.active) : req.body.active ? 1 : 0,
    orgId
  );
  // Auto-sync org name across tickets, KB docs, and tasks
  syncOrganizationNameOnRelatedRecords(orgId, name);
  const row = db
    .prepare(`SELECT o.*, (SELECT COUNT(*) FROM tickets t WHERE t.organization_id = o.id) AS ticket_count FROM organizations o WHERE o.id = ?`)
    .get(orgId)!;
  res.json({ organization: mapOrg(row) });
});

app.delete('/api/organizations/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM organizations WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// === USERS (Customers & Technicians) ===
app.get('/api/users', requireRole('admin', 'technician'), (req, res) => {
  const roleFilter = typeof req.query.role === 'string' ? req.query.role : '';
  let sql = `SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier
             FROM users u LEFT JOIN organizations o ON o.id = u.organization_id`;
  const params: unknown[] = [];
  if (roleFilter === 'customer' || roleFilter === 'technician' || roleFilter === 'admin') {
    sql += ' WHERE u.role = ?';
    params.push(roleFilter);
  }
  sql += ' ORDER BY u.role ASC, u.full_name ASC';
  const rows = db.prepare(sql).all(...params);
  res.json({ users: rows.map(mapUser) });
});

app.post('/api/users', requireRole('admin', 'technician'), (req: AuthedRequest, res) => {
  const requestedRole = String(req.body?.role || 'customer') as UserRole;
  // Technicians may only create customer records
  const role: UserRole = req.user?.role === 'admin' && ['admin', 'technician', 'customer'].includes(requestedRole)
    ? requestedRole
    : 'customer';
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const mobile = normalizeIranMobile(String(req.body?.mobile || ''));
  const password = String(req.body?.password || '');

  if (!fullName) {
    res.status(400).json({ error: 'نام و نام خانوادگی الزامی است.' });
    return;
  }

  const id = newId('usr');
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, full_name, email, mobile, password_hash, role, organization_id, specialty, shift_status, bale_chat_id, telegram_chat_id, sms_alerts_enabled, avatar_url, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
  ).run(
    id,
    fullName,
    email,
    mobile,
    password.length >= 4 ? hashPassword(password) : '',
    role,
    req.body?.organizationId || null,
    String(req.body?.specialty || ''),
    String(req.body?.shiftStatus || 'on_duty'),
    String(req.body?.baleChatId || ''),
    String(req.body?.telegramChatId || ''),
    req.body?.smsAlertsEnabled === false ? 0 : 1,
    req.body?.active === false ? 0 : 1,
    nowIso
  );
  const row = db
    .prepare(`SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE u.id = ?`)
    .get(id)!;
  res.status(201).json({ user: mapUser(row) });
});

app.put('/api/users/:id', requireRole('admin'), (req, res) => {
  const userId = String(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!existing) {
    res.status(404).json({ error: 'کاربر یافت نشد.' });
    return;
  }
  const newPassword = String(req.body?.password || '');
  if (newPassword.length > 0 && newPassword.length < 4) {
    res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.' });
    return;
  }
  const passHash = newPassword.length >= 4 ? hashPassword(newPassword) : String(existing.password_hash || '');
  const nextMustChange =
    newPassword.length >= 4
      ? (req.body?.requirePasswordChange === false ? 0 : 1)
      : Number(existing.must_change_password || 0);
  const role = ['admin', 'technician', 'customer'].includes(String(req.body?.role))
    ? String(req.body.role)
    : String(existing.role);
  const nextActive = req.body?.active === undefined ? Number(existing.active) : (req.body.active ? 1 : 0);

  if (existing.role === 'admin' && Number(existing.active) === 1 && (role !== 'admin' || nextActive === 0)) {
    const activeAdmins = Number(
      (db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1").get() as { c: number }).c
    );
    if (activeAdmins <= 1) {
      res.status(400).json({ error: 'امکان غیرفعال‌سازی یا تغییر نقش آخرین مدیر کل فعال سامانه وجود ندارد.' });
      return;
    }
  }

  db.prepare(
    `UPDATE users SET full_name = ?, email = ?, mobile = ?, password_hash = ?, must_change_password = ?, role = ?, organization_id = ?, specialty = ?, shift_status = ?, bale_chat_id = ?, telegram_chat_id = ?, sms_alerts_enabled = ?, active = ?
     WHERE id = ?`
  ).run(
    String(req.body?.fullName ?? existing.full_name).trim(),
    String(req.body?.email ?? existing.email).trim().toLowerCase(),
    normalizeIranMobile(String(req.body?.mobile ?? existing.mobile)),
    passHash,
    nextMustChange,
    role,
    req.body?.organizationId === undefined ? existing.organization_id : (req.body.organizationId || null),
    String(req.body?.specialty ?? existing.specialty),
    String(req.body?.shiftStatus ?? existing.shift_status),
    String(req.body?.baleChatId ?? existing.bale_chat_id),
    String(req.body?.telegramChatId ?? existing.telegram_chat_id),
    req.body?.smsAlertsEnabled === undefined ? Number(existing.sms_alerts_enabled) : (req.body.smsAlertsEnabled ? 1 : 0),
    nextActive,
    userId
  );
  if (newPassword.length >= 4) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  const row = db
    .prepare(`SELECT u.*, o.name AS organization_name, o.sla_tier AS sla_tier FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE u.id = ?`)
    .get(userId)!;
  res.json({ user: mapUser(row) });
});

app.post('/api/users/:id/reset-password', requireRole('admin'), async (req: AuthedRequest, res) => {
  const userId = String(req.params.id);
  const newPassword = String(req.body?.newPassword || '');
  const sendSms = Boolean(req.body?.sendSms);
  const forceChange = req.body?.requirePasswordChange === false ? 0 : 1;

  if (newPassword.length < 4) {
    res.status(400).json({ error: 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.' });
    return;
  }

  const userRow = db.prepare('SELECT id, full_name, mobile FROM users WHERE id = ?').get(userId) as
    | { id: string; full_name: string; mobile: string }
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'کاربر یافت نشد.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?').run(
    hashPassword(newPassword),
    forceChange,
    userId
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);

  let smsSent = false;
  let smsDetail = '';
  if (sendSms && userRow.mobile) {
    const cfg = getRawNotificationConfig();
    const smsRes = await sendMelipayamakSms({
      to: userRow.mobile,
      text: `${userRow.full_name} گرامی، رمز عبور موقت شما در سامانه پشتیبانی دهکده مجازی وب: ${newPassword}`,
      bodyId: cfg.melipayamakBodyIdOtp || undefined,
      patternArgs: cfg.melipayamakBodyIdOtp ? [userRow.full_name, newPassword] : undefined,
      eventType: 'admin_password_reset',
    });
    smsSent = smsRes.ok && smsRes.status === 'sent';
    smsDetail = smsRes.detail;
  }

  res.json({ ok: true, smsSent, smsDetail, mustChangePassword: forceChange === 1 });
});

app.delete('/api/users/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const userId = String(req.params.id);
  if (req.user?.id === userId) {
    res.status(400).json({ error: 'امکان حذف حساب کاربری فعال خودتان وجود ندارد.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ ok: true });
});

// === TICKETS ===
app.get('/api/tickets', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const search = typeof req.query.search === 'string' ? normalizeDigits(req.query.search.trim()).toLowerCase() : '';
  const orgId = typeof req.query.orgId === 'string' ? req.query.orgId : '';

  let sql = `SELECT t.*, (SELECT COUNT(*) FROM ticket_messages m WHERE m.ticket_id = t.id ${user.role === 'customer' ? 'AND m.is_internal = 0' : ''}) AS message_count
             FROM tickets t WHERE 1=1`;
  const params: unknown[] = [];

  if (user.role === 'customer') {
    sql += ' AND (t.customer_id = ? OR (t.organization_id IS NOT NULL AND t.organization_id = ?))';
    params.push(user.id, user.organizationId || '');
  } else {
    if (scope === 'mine') {
      sql += ' AND t.assigned_tech_id = ?';
      params.push(user.id);
    } else if (scope === 'unassigned') {
      sql += " AND (t.assigned_tech_id IS NULL OR t.assigned_tech_id = '') AND t.status != 'closed'";
    }
  }

  if (status && status !== 'all') {
    sql += ' AND t.status = ?';
    params.push(status);
  }
  if (orgId && orgId !== 'all') {
    sql += ' AND t.organization_id = ?';
    params.push(orgId);
  }
  if (search) {
    sql += ` AND (lower(t.code) LIKE ? OR lower(t.title) LIKE ? OR lower(t.customer_name) LIKE ? OR t.customer_mobile LIKE ? OR lower(t.device_ip) LIKE ? OR lower(t.device_name) LIKE ? OR lower(t.organization_name) LIKE ?)`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like, like);
  }

  sql += ' ORDER BY t.updated_at DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ tickets: rows.map((r) => mapTicket(r, false, user.role)) });
});

app.get('/api/tickets/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const row = db.prepare('SELECT * FROM tickets WHERE id = ?').get(String(req.params.id));
  if (!row) {
    res.status(404).json({ error: 'تیکت یافت نشد.' });
    return;
  }
  if (user.role === 'customer' && row.customer_id !== user.id && (!user.organizationId || row.organization_id !== user.organizationId)) {
    res.status(403).json({ error: 'شما مجوز مشاهده این تیکت را ندارید.' });
    return;
  }
  res.json({ ticket: mapTicket(row, true, user.role) });
});

app.post('/api/tickets', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.user!;
  const isStaff = user.role === 'admin' || user.role === 'technician';

  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const category = (String(req.body?.category || 'cisco_routing_switching') as TicketCategory);
  const priority = (['P1', 'P2', 'P3', 'P4'].includes(String(req.body?.priority)) ? String(req.body.priority) : 'P3') as TicketPriority;
  const deviceName = String(req.body?.deviceName || '').trim();
  const deviceIp = normalizeDigits(String(req.body?.deviceIp || '').trim());
  const deviceLocation = String(req.body?.deviceLocation || '').trim();

  if (!title || !description) {
    res.status(400).json({ error: 'عنوان و شرح مشکل الزامی است.' });
    return;
  }

  const createdOnBehalf = isStaff && Boolean(req.body?.createdOnBehalf);
  let customerId: string | null = user.role === 'customer' ? user.id : null;
  let customerName = user.role === 'customer' ? user.fullName : String(req.body?.customerName || '').trim();
  let customerMobile = user.role === 'customer' ? user.mobile : normalizeIranMobile(String(req.body?.customerMobile || ''));
  let customerEmail = user.role === 'customer' ? user.email : String(req.body?.customerEmail || '').trim();
  let organizationId: string | null = req.body?.organizationId ? String(req.body.organizationId) : user.organizationId;

  if (createdOnBehalf && req.body?.customerId) {
    const cust = db.prepare('SELECT * FROM users WHERE id = ?').get(String(req.body.customerId));
    if (cust) {
      customerId = String(cust.id);
      customerName = String(cust.full_name);
      customerMobile = customerMobile || String(cust.mobile || '');
      customerEmail = customerEmail || String(cust.email || '');
      organizationId = organizationId || (cust.organization_id ? String(cust.organization_id) : null);
    }
  }

  let organizationName = String(req.body?.organizationName || '').trim();
  let baseSlaMinutes = 60;
  if (organizationId) {
    const org = db.prepare('SELECT name, sla_response_minutes FROM organizations WHERE id = ?').get(organizationId);
    if (org) {
      organizationName = String(org.name);
      baseSlaMinutes = Number(org.sla_response_minutes || 60);
    }
  }

  const assignToSelf = isStaff && Boolean(req.body?.assignToSelf);
  let assignedTechId: string | null = assignToSelf ? user.id : (isStaff && req.body?.assignedTechId ? String(req.body.assignedTechId) : null);
  let assignedTechName = assignToSelf ? user.fullName : '';
  if (assignedTechId && !assignToSelf) {
    const tech = db.prepare('SELECT full_name FROM users WHERE id = ?').get(assignedTechId);
    if (tech) assignedTechName = String(tech.full_name);
  }

  const id = newId('tkt');
  const seq = nextTicketSequence();
  const code = generateTicketCode(seq);
  const nowIso = new Date().toISOString();
  const slaDueAt = computeSlaDueAt(nowIso, priority, baseSlaMinutes);
  const status: TicketStatus = assignedTechId ? 'in_progress' : 'new';

  db.prepare(
    `INSERT INTO tickets (
      id, seq_num, code, title, description, category, priority, status,
      organization_id, organization_name, customer_id, customer_name, customer_mobile, customer_email,
      assigned_tech_id, assigned_tech_name, created_by_id, created_by_name, created_on_behalf,
      device_name, device_ip, device_location, root_cause_summary, cli_solution,
      sla_due_at, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?)`
  ).run(
    id, seq, code, title, description, category, priority, status,
    organizationId, organizationName, customerId, customerName || 'مشتری', customerMobile, customerEmail,
    assignedTechId, assignedTechName, user.id, user.fullName, createdOnBehalf ? 1 : 0,
    deviceName, deviceIp, deviceLocation, slaDueAt,
    createdOnBehalf ? 'tech_behalf' : 'portal',
    nowIso, nowIso
  );

  // Send SMS confirmation to customer if requested or portal submission
  let smsStatus = '';
  const shouldSendSms = createdOnBehalf ? Boolean(req.body?.sendSms) : Boolean(customerMobile);
  if (shouldSendSms && customerMobile) {
    const cfg = getRawNotificationConfig();
    const customText = String(req.body?.smsText || '').trim();
    const smsText =
      customText ||
      renderSmsTemplate(cfg.melipayamakSmsTemplateBehalf, {
        customerName: customerName || 'مشتری',
        ticketCode: code,
        techName: assignedTechName || user.fullName,
        title,
      });
    const smsRes = await sendMelipayamakSms({
      to: customerMobile,
      text: smsText,
      bodyId: cfg.melipayamakBodyIdTicket || undefined,
      patternArgs: [customerName || 'مشتری', code],
      eventType: createdOnBehalf ? 'ticket_behalf_sms' : 'ticket_created_customer',
    });
    smsStatus = smsRes.status;
  }

  // Background notify staff via Bale/Telegram/SMS
  notifyStaffNewTicket({
    code,
    title,
    organizationName,
    priority,
    customerName: customerName || 'مشتری',
    assignedTechId,
  }).catch(() => {});

  const createdRow = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id)!;
  const ticket = mapTicket(createdRow, true, user.role);
  broadcastToStaff('ticket:created', { id: ticket.id, code: ticket.code, title: ticket.title, priority: ticket.priority, organizationName: ticket.organizationName, createdOnBehalf: ticket.createdOnBehalf });
  if (customerId) {
    broadcastToTicketAudience('ticket:updated', { id: ticket.id, code: ticket.code }, customerId);
  }
  res.status(201).json({ ticket, smsStatus });
});

app.patch('/api/tickets/:id', requireRole('admin', 'technician'), async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'تیکت یافت نشد.' });
    return;
  }
  const nowIso = new Date().toISOString();
  const status = (req.body?.status ? String(req.body.status) : String(existing.status)) as TicketStatus;
  const priority = (req.body?.priority ? String(req.body.priority) : String(existing.priority)) as TicketPriority;

  let assignedTechId = req.body?.assignedTechId === undefined
    ? (existing.assigned_tech_id ? String(existing.assigned_tech_id) : null)
    : (req.body.assignedTechId ? String(req.body.assignedTechId) : null);
  let assignedTechName = String(existing.assigned_tech_name || '');
  if (req.body?.assignedTechId !== undefined) {
    if (assignedTechId) {
      const t = db.prepare('SELECT full_name FROM users WHERE id = ?').get(assignedTechId);
      assignedTechName = t ? String(t.full_name) : '';
    } else {
      assignedTechName = '';
    }
  }

  const resolvedAt = status === 'resolved' ? String(existing.resolved_at || nowIso) : existing.resolved_at;
  const closedAt = status === 'closed' ? String(existing.closed_at || nowIso) : null;
  const firstResponseAt = existing.first_response_at || (status === 'in_progress' || status === 'answered' || status === 'resolved' ? nowIso : null);

  db.prepare(
    `UPDATE tickets
     SET status = ?, priority = ?, assigned_tech_id = ?, assigned_tech_name = ?,
         root_cause_summary = ?, cli_solution = ?,
         first_response_at = ?, resolved_at = ?, closed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    status,
    priority,
    assignedTechId,
    assignedTechName,
    req.body?.rootCauseSummary !== undefined ? String(req.body.rootCauseSummary) : String(existing.root_cause_summary || ''),
    req.body?.cliSolution !== undefined ? String(req.body.cliSolution) : String(existing.cli_solution || ''),
    firstResponseAt,
    resolvedAt,
    closedAt,
    nowIso,
    id
  );

  const updatedRow = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id)!;
  const ticket = mapTicket(updatedRow, true, req.user!.role);
  broadcastToTicketAudience('ticket:updated', { id: ticket.id, code: ticket.code, status: ticket.status }, ticket.customerId);
  res.json({ ticket });
});

app.delete('/api/tickets/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM tickets WHERE id = ?').run(String(req.params.id));
  broadcastToStaff('ticket:deleted', { id: String(req.params.id) });
  res.json({ ok: true });
});

// Add reply / internal note / technical Root Cause note
app.post('/api/tickets/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.user!;
  const ticketId = String(req.params.id);
  const ticketRow = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId);
  if (!ticketRow) {
    res.status(404).json({ error: 'تیکت یافت نشد.' });
    return;
  }
  if (user.role === 'customer' && ticketRow.customer_id !== user.id && (!user.organizationId || ticketRow.organization_id !== user.organizationId)) {
    res.status(403).json({ error: 'شما مجوز ارسال پاسخ روی این تیکت را ندارید.' });
    return;
  }

  const body = String(req.body?.body || '').trim();
  if (!body) {
    res.status(400).json({ error: 'متن پیام نمی‌تواند خالی باشد.' });
    return;
  }

  const isStaff = user.role === 'admin' || user.role === 'technician';
  const isInternal = isStaff && Boolean(req.body?.isInternal);
  const isTechnicalNote = isStaff && Boolean(req.body?.isTechnicalNote);
  const rootCause = isStaff ? String(req.body?.rootCause || '').trim() : '';
  const cliCommands = isStaff ? String(req.body?.cliCommands || '').trim() : '';

  const msgId = newId('msg');
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO ticket_messages (id, ticket_id, sender_id, sender_name, sender_role, body, is_internal, is_technical_note, root_cause, cli_commands, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(msgId, ticketId, user.id, user.fullName, user.role, body, isInternal ? 1 : 0, isTechnicalNote ? 1 : 0, rootCause, cliCommands, nowIso);

  if (isStaff && !isInternal) {
    const newStatus = ticketRow.status === 'resolved' || ticketRow.status === 'closed' ? String(ticketRow.status) : 'answered';
    db.prepare(
      `UPDATE tickets SET status = ?, first_response_at = COALESCE(first_response_at, ?), last_staff_reply_at = ?, updated_at = ?,
       root_cause_summary = CASE WHEN ? != '' THEN ? ELSE root_cause_summary END,
       cli_solution = CASE WHEN ? != '' THEN ? ELSE cli_solution END
       WHERE id = ?`
    ).run(newStatus, nowIso, nowIso, nowIso, rootCause, rootCause, cliCommands, cliCommands, ticketId);

    // Notify customer via SMS on staff reply
    if (ticketRow.customer_mobile && req.body?.notifyCustomerSms !== false) {
      const cfg = getRawNotificationConfig();
      sendMelipayamakSms({
        to: String(ticketRow.customer_mobile),
        text: `پاسخ جدید کارشناس به تیکت ${ticketRow.code} در سامانه پشتیبانی دهکده مجازی وب ثبت شد.`,
        bodyId: cfg.melipayamakBodyIdReply || undefined,
        patternArgs: [String(ticketRow.customer_name || 'مشتری'), String(ticketRow.code)],
        eventType: 'ticket_reply_customer',
      }).catch(() => {});
    }
  } else if (isTechnicalNote && (rootCause || cliCommands)) {
    db.prepare(
      `UPDATE tickets SET root_cause_summary = CASE WHEN ? != '' THEN ? ELSE root_cause_summary END,
       cli_solution = CASE WHEN ? != '' THEN ? ELSE cli_solution END, updated_at = ? WHERE id = ?`
    ).run(rootCause, rootCause, cliCommands, cliCommands, nowIso, ticketId);
  } else if (!isStaff) {
    const nextStatus = ticketRow.status === 'closed' ? 'in_progress' : 'in_progress';
    db.prepare(`UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?`).run(nextStatus, nowIso, ticketId);
  }

  const updatedTicket = mapTicket(db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId)!, true, user.role);
  if (isInternal) {
    broadcastToStaff('ticket:updated', { id: ticketId, code: updatedTicket.code });
  } else {
    broadcastToTicketAudience('ticket:updated', { id: ticketId, code: updatedTicket.code, status: updatedTicket.status }, updatedTicket.customerId);
  }
  res.status(201).json({ messageId: msgId, ticket: updatedTicket });
});

// Convert Ticket Root Cause / Technical Note -> Knowledge Base Doc
app.post('/api/tickets/:id/convert-to-kb', requireRole('admin', 'technician'), (req: AuthedRequest, res) => {
  const ticketId = String(req.params.id);
  const t = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId);
  if (!t) {
    res.status(404).json({ error: 'تیکت یافت نشد.' });
    return;
  }
  const kbId = newId('kb');
  const nowIso = new Date().toISOString();
  const title = String(req.body?.title || `راهکار فنی: ${t.title}`).trim();
  const problemSummary = String(req.body?.problemSummary || t.root_cause_summary || t.description).trim();
  const resolutionSteps = String(req.body?.resolutionSteps || `ثبت‌شده از تیکت ${t.code}.\nعلت ریشه‌ای: ${t.root_cause_summary || 'بررسی‌شده توسط کارشناس NOC'}`).trim();
  const cliCommands = String(req.body?.cliCommands || t.cli_solution || '').trim();
  const tags = Array.isArray(req.body?.tags) ? req.body.tags : [getCategoryLabel(String(t.category)), String(t.code)];

  db.prepare(
    `INSERT INTO kb_docs (id, title, organization_id, organization_name, category, problem_summary, resolution_steps, related_devices, cli_commands, tags_json, source_ticket_id, source_ticket_code, author_id, author_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    kbId, title, t.organization_id, String(t.organization_name || 'عمومی'), String(t.category || 'general'),
    problemSummary, resolutionSteps, String(t.device_name || ''), cliCommands, JSON.stringify(tags),
    ticketId, String(t.code), req.user!.id, req.user!.fullName, nowIso, nowIso
  );

  const row = db.prepare('SELECT * FROM kb_docs WHERE id = ?').get(kbId)!;
  res.status(201).json({ doc: mapKbDoc(row) });
});

// === ATTACHMENTS (Disk Storage in /data/uploads) ===
app.post('/api/attachments', requireAuth, (req: AuthedRequest, res) => {
  upload.array('files', 10)(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'خطا در آپلود فایل' });
      return;
    }
    const entityType = String(req.body?.entityType || 'ticket') as 'ticket' | 'message' | 'kb' | 'chat';
    const entityId = String(req.body?.entityId || '').trim();
    if (!['ticket', 'message', 'kb', 'chat'].includes(entityType) || !entityId) {
      res.status(400).json({ error: 'اطلاعات مرجع پیوست نامعتبر است.' });
      return;
    }
    const files = (req.files as Express.Multer.File[]) || [];
    const created = [];
    const nowIso = new Date().toISOString();
    for (const f of files) {
      const id = newId('att');
      db.prepare(
        `INSERT INTO attachments (id, entity_type, entity_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, entityType, entityId, Buffer.from(f.originalname, 'latin1').toString('utf8') || f.originalname, f.filename, f.mimetype || 'application/octet-stream', f.size, req.user!.id, nowIso);
      const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(id)!;
      created.push({
        id,
        entityType,
        entityId,
        originalName: String(row.original_name),
        storedName: String(row.stored_name),
        mimeType: String(row.mime_type),
        sizeBytes: Number(row.size_bytes),
        url: `/api/attachments/${id}/download`,
        uploadedBy: req.user!.id,
        createdAt: nowIso,
      });
    }
    res.status(201).json({ attachments: created });
  });
});

app.get('/api/attachments/:id/download', (req, res) => {
  const row = db.prepare('SELECT * FROM attachments WHERE id = ?').get(String(req.params.id));
  if (!row) {
    res.status(404).json({ error: 'فایل پیوست یافت نشد.' });
    return;
  }
  const safePath = resolveSafeUploadPath(String(row.stored_name));
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).json({ error: 'فایل روی دیسک سرور یافت نشد.' });
    return;
  }
  const mime = String(row.mime_type || 'application/octet-stream');
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const isImage = mime.startsWith('image/');
  res.setHeader(
    'Content-Disposition',
    `${isImage ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(String(row.original_name || 'file'))}`
  );
  res.sendFile(safePath);
});

// === NETWORK DIAGNOSTICS ===
app.post('/api/diagnostics', requireRole('admin', 'technician'), async (req, res) => {
  const tool = String(req.body?.tool || 'ping') as 'ping' | 'traceroute' | 'port_scan';
  const target = String(req.body?.target || '').trim();
  const ports = Array.isArray(req.body?.ports) ? req.body.ports.map(Number) : undefined;
  const result = await runNetworkDiagnostic(tool, target, ports);
  res.json({ result });
});

// === KNOWLEDGE BASE ===
app.get('/api/kb', requireAuth, (req, res) => {
  const orgId = typeof req.query.orgId === 'string' ? req.query.orgId : '';
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  let sql = 'SELECT * FROM kb_docs WHERE 1=1';
  const params: unknown[] = [];
  if (orgId && orgId !== 'all') {
    sql += ' AND organization_id = ?';
    params.push(orgId);
  }
  if (category && category !== 'all') {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (search) {
    sql += ' AND (lower(title) LIKE ? OR lower(problem_summary) LIKE ? OR lower(resolution_steps) LIKE ? OR lower(cli_commands) LIKE ? OR lower(tags_json) LIKE ? OR lower(related_devices) LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like);
  }
  sql += ' ORDER BY updated_at DESC';
  const rows = db.prepare(sql).all(...params);
  res.json({ docs: rows.map(mapKbDoc) });
});

app.post('/api/kb', requireRole('admin', 'technician'), (req: AuthedRequest, res) => {
  const title = String(req.body?.title || '').trim();
  const problemSummary = String(req.body?.problemSummary || '').trim();
  const resolutionSteps = String(req.body?.resolutionSteps || '').trim();
  if (!title || !problemSummary || !resolutionSteps) {
    res.status(400).json({ error: 'عنوان، شرح مشکل و مراحل حل الزامی است.' });
    return;
  }
  const orgId = req.body?.organizationId ? String(req.body.organizationId) : null;
  let orgName = 'عمومی / همه سازمان‌ها';
  if (orgId) {
    const o = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId);
    if (o) orgName = String(o.name);
  }
  const tags = Array.isArray(req.body?.tags)
    ? req.body.tags.map((s: unknown) => String(s).trim()).filter(Boolean)
    : String(req.body?.tags || '').split(/[,،]/).map((s) => s.trim()).filter(Boolean);
  const id = newId('kb');
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO kb_docs (id, title, organization_id, organization_name, category, problem_summary, resolution_steps, related_devices, cli_commands, tags_json, author_id, author_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id, title, orgId, orgName, String(req.body?.category || 'general'),
    problemSummary, resolutionSteps, String(req.body?.relatedDevices || ''),
    String(req.body?.cliCommands || ''), JSON.stringify(tags),
    req.user!.id, req.user!.fullName, nowIso, nowIso
  );
  const row = db.prepare('SELECT * FROM kb_docs WHERE id = ?').get(id)!;
  res.status(201).json({ doc: mapKbDoc(row) });
});

app.put('/api/kb/:id', requireRole('admin', 'technician'), (req, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM kb_docs WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'مستند فنی یافت نشد.' });
    return;
  }
  const orgId = req.body?.organizationId === undefined ? existing.organization_id : (req.body.organizationId || null);
  let orgName = String(existing.organization_name || 'عمومی / همه سازمان‌ها');
  if (orgId) {
    const o = db.prepare('SELECT name FROM organizations WHERE id = ?').get(String(orgId));
    if (o) orgName = String(o.name);
  } else {
    orgName = 'عمومی / همه سازمان‌ها';
  }
  const tags = req.body?.tags !== undefined
    ? (Array.isArray(req.body.tags) ? req.body.tags : String(req.body.tags).split(/[,،]/).map((s: string) => s.trim()).filter(Boolean))
    : JSON.parse(String(existing.tags_json || '[]'));

  db.prepare(
    `UPDATE kb_docs SET title = ?, organization_id = ?, organization_name = ?, category = ?, problem_summary = ?, resolution_steps = ?, related_devices = ?, cli_commands = ?, tags_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    String(req.body?.title ?? existing.title).trim(),
    orgId, orgName,
    String(req.body?.category ?? existing.category),
    String(req.body?.problemSummary ?? existing.problem_summary),
    String(req.body?.resolutionSteps ?? existing.resolution_steps),
    String(req.body?.relatedDevices ?? existing.related_devices),
    String(req.body?.cliCommands ?? existing.cli_commands),
    JSON.stringify(tags),
    new Date().toISOString(),
    id
  );
  const row = db.prepare('SELECT * FROM kb_docs WHERE id = ?').get(id)!;
  res.json({ doc: mapKbDoc(row) });
});

app.delete('/api/kb/:id', requireRole('admin', 'technician'), (req, res) => {
  db.prepare('DELETE FROM kb_docs WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// === TASKS & RECURRING REMINDERS ===
app.get('/api/tasks', requireRole('admin', 'technician'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM tech_tasks ORDER BY CASE status WHEN \'done\' THEN 2 ELSE 1 END, updated_at DESC').all();
  res.json({ tasks: rows.map(mapTask) });
});

app.post('/api/tasks', requireRole('admin', 'technician'), (req: AuthedRequest, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) {
    res.status(400).json({ error: 'عنوان وظیفه الزامی است.' });
    return;
  }
  const assignedTechId = req.body?.assignedTechId ? String(req.body.assignedTechId) : req.user!.id;
  const techRow = db.prepare('SELECT full_name FROM users WHERE id = ?').get(assignedTechId);
  const orgId = req.body?.organizationId ? String(req.body.organizationId) : null;
  const orgRow = orgId ? db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) : null;
  const ticketId = req.body?.ticketId ? String(req.body.ticketId) : null;
  const tktRow = ticketId ? db.prepare('SELECT code FROM tickets WHERE id = ?').get(ticketId) : null;

  const id = newId('tsk');
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO tech_tasks (id, title, description, priority, status, assigned_tech_id, assigned_tech_name, organization_id, organization_name, ticket_id, ticket_code, due_at, reminder_enabled, reminder_interval_hours, reminder_channel, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id, title, String(req.body?.description || ''), String(req.body?.priority || 'P3'),
    assignedTechId, techRow ? String(techRow.full_name) : req.user!.fullName,
    orgId, orgRow ? String(orgRow.name) : '',
    ticketId, tktRow ? String(tktRow.code) : '',
    req.body?.dueAt ? String(req.body.dueAt) : null,
    req.body?.reminderEnabled ? 1 : 0,
    Math.max(1, Number(req.body?.reminderIntervalHours || 3)),
    ['sms', 'bale', 'both'].includes(String(req.body?.reminderChannel)) ? String(req.body.reminderChannel) : 'bale',
    nowIso, nowIso
  );
  const row = db.prepare('SELECT * FROM tech_tasks WHERE id = ?').get(id)!;
  res.status(201).json({ task: mapTask(row) });
});

app.patch('/api/tasks/:id', requireRole('admin', 'technician'), (req, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM tech_tasks WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'وظیفه یافت نشد.' });
    return;
  }
  db.prepare(
    `UPDATE tech_tasks SET status = ?, priority = ?, reminder_enabled = ?, reminder_interval_hours = ?, reminder_channel = ?, updated_at = ? WHERE id = ?`
  ).run(
    String(req.body?.status ?? existing.status),
    String(req.body?.priority ?? existing.priority),
    req.body?.reminderEnabled === undefined ? Number(existing.reminder_enabled) : (req.body.reminderEnabled ? 1 : 0),
    req.body?.reminderIntervalHours !== undefined ? Math.max(1, Number(req.body.reminderIntervalHours)) : Number(existing.reminder_interval_hours),
    String(req.body?.reminderChannel ?? existing.reminder_channel),
    new Date().toISOString(),
    id
  );
  const row = db.prepare('SELECT * FROM tech_tasks WHERE id = ?').get(id)!;
  res.json({ task: mapTask(row) });
});

app.post('/api/tasks/:id/test-reminder', requireRole('admin', 'technician'), async (req, res) => {
  const result = await sendTaskReminder(String(req.params.id));
  res.json(result);
});

app.delete('/api/tasks/:id', requireRole('admin', 'technician'), (req, res) => {
  db.prepare('DELETE FROM tech_tasks WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// === LIVE CHAT ===
app.get('/api/chat/sessions', requireRole('admin', 'technician'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM chat_sessions ORDER BY last_message_at DESC').all();
  res.json({ sessions: rows.map(mapChatSession) });
});

app.post('/api/chat/sessions', (req, res) => {
  const visitorName = String(req.body?.visitorName || 'بازدیدکننده').trim();
  const visitorMobile = normalizeIranMobile(String(req.body?.visitorMobile || ''));
  const organizationName = String(req.body?.organizationName || '').trim();
  const initialMessage = String(req.body?.initialMessage || '').trim();
  const customerId = req.body?.customerId ? String(req.body.customerId) : null;

  const id = newId('chat');
  const nowIso = new Date().toISOString();
  const rawCfg = getRawNotificationConfig();

  db.prepare(
    `INSERT INTO chat_sessions (id, visitor_name, visitor_mobile, organization_name, customer_id, status, unread_for_staff, last_message_text, last_message_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`
  ).run(id, visitorName, visitorMobile, organizationName, customerId, initialMessage ? 1 : 0, initialMessage, nowIso, nowIso);

  const messages = [];
  if (initialMessage) {
    const mid = newId('cmsg');
    db.prepare(`INSERT INTO chat_messages (id, session_id, sender_type, sender_name, body, created_at) VALUES (?, ?, 'customer', ?, ?, ?)`).run(
      mid, id, visitorName, initialMessage, nowIso
    );
    messages.push(mapChatMessage(db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(mid)!));

    const autoText = rawCfg.liveChatOfflineMode ? rawCfg.liveChatOfflineMessage : rawCfg.liveChatAutoReply;
    if (autoText) {
      const aid = newId('cmsg');
      db.prepare(`INSERT INTO chat_messages (id, session_id, sender_type, sender_name, body, created_at) VALUES (?, ?, 'auto', 'پاسخ خودکار NOC', ?, ?)`).run(
        aid, id, autoText, new Date(Date.now() + 200).toISOString()
      );
      messages.push(mapChatMessage(db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(aid)!));
    }
  }

  const session = mapChatSession(db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id)!);
  broadcastToStaff('chat:session', session);
  res.status(201).json({ session, messages });
});

app.get('/api/chat/sessions/:id/messages', (req, res) => {
  const sessionId = String(req.params.id);
  const sessionRow = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
  if (!sessionRow) {
    res.status(404).json({ error: 'جلسه چت یافت نشد.' });
    return;
  }
  const rows = db.prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC').all(sessionId);
  // If staff reads, clear unread badge
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (user && (user.role === 'admin' || user.role === 'technician')) {
    db.prepare('UPDATE chat_sessions SET unread_for_staff = 0 WHERE id = ?').run(sessionId);
  }
  res.json({ session: mapChatSession(sessionRow), messages: rows.map(mapChatMessage) });
});

app.post('/api/chat/sessions/:id/messages', (req, res) => {
  const sessionId = String(req.params.id);
  const sessionRow = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
  if (!sessionRow) {
    res.status(404).json({ error: 'جلسه چت یافت نشد.' });
    return;
  }
  const body = String(req.body?.body || '').trim();
  if (!body) {
    res.status(400).json({ error: 'متن پیام نمی‌تواند خالی باشد.' });
    return;
  }

  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  const isStaff = Boolean(user && (user.role === 'admin' || user.role === 'technician') && req.body?.asStaff !== false);
  const senderType = isStaff ? 'staff' : 'customer';
  const senderName = isStaff ? user!.fullName : String(req.body?.senderName || sessionRow.visitor_name);
  const nowIso = new Date().toISOString();
  const mid = newId('cmsg');

  db.prepare(`INSERT INTO chat_messages (id, session_id, sender_type, sender_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
    mid, sessionId, senderType, senderName, body, nowIso
  );

  db.prepare(
    `UPDATE chat_sessions SET last_message_text = ?, last_message_at = ?, status = CASE WHEN status = 'open' THEN 'active' ELSE status END,
     unread_for_staff = CASE WHEN ? = 'customer' THEN unread_for_staff + 1 ELSE 0 END,
     assigned_tech_id = CASE WHEN ? = 'staff' AND assigned_tech_id IS NULL THEN ? ELSE assigned_tech_id END,
     assigned_tech_name = CASE WHEN ? = 'staff' AND assigned_tech_name = '' THEN ? ELSE assigned_tech_name END
     WHERE id = ?`
  ).run(body, nowIso, senderType, senderType, user?.id || null, senderType, user?.fullName || '', sessionId);

  const msg = mapChatMessage(db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(mid)!);
  const updatedSession = mapChatSession(db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId)!);

  broadcastToChatSession(sessionId, 'chat:message', { sessionId, message: msg, session: updatedSession });
  broadcastToStaff('chat:session', updatedSession);
  res.status(201).json({ message: msg, session: updatedSession });
});

app.post('/api/chat/sessions/:id/convert-to-ticket', requireRole('admin', 'technician'), async (req: AuthedRequest, res) => {
  const sessionId = String(req.params.id);
  const s = db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId);
  if (!s) {
    res.status(404).json({ error: 'جلسه چت یافت نشد.' });
    return;
  }
  const msgs = db.prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC').all(sessionId);
  const transcript = msgs.map((m) => `[${m.sender_name}]: ${m.body}`).join('\n');

  const id = newId('tkt');
  const seq = nextTicketSequence();
  const code = generateTicketCode(seq);
  const nowIso = new Date().toISOString();
  const title = String(req.body?.title || `درخواست از چت آنلاین: ${s.visitor_name}`);

  db.prepare(
    `INSERT INTO tickets (
      id, seq_num, code, title, description, category, priority, status,
      organization_name, customer_id, customer_name, customer_mobile,
      assigned_tech_id, assigned_tech_name, created_by_id, created_by_name,
      sla_due_at, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'P2', 'in_progress', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live_chat', ?, ?)`
  ).run(
    id, seq, code, title, transcript || 'تبدیل‌شده از گفتگوی آنلاین',
    String(req.body?.category || 'cisco_routing_switching'),
    String(s.organization_name || ''), s.customer_id, String(s.visitor_name), String(s.visitor_mobile || ''),
    req.user!.id, req.user!.fullName, req.user!.id, req.user!.fullName,
    computeSlaDueAt(nowIso, 'P2', 60), nowIso, nowIso
  );

  db.prepare(`UPDATE chat_sessions SET status = 'converted', converted_ticket_id = ?, converted_ticket_code = ? WHERE id = ?`).run(id, code, sessionId);
  db.prepare(`INSERT INTO chat_messages (id, session_id, sender_type, sender_name, body, created_at) VALUES (?, ?, 'system', 'سیستم', ?, ?)`).run(
    newId('cmsg'), sessionId, `این گفتگو به تیکت رسمی با کد ${code} تبدیل شد.`, nowIso
  );

  const ticket = mapTicket(db.prepare('SELECT * FROM tickets WHERE id = ?').get(id)!, true, req.user!.role);
  const session = mapChatSession(db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId)!);
  broadcastToStaff('ticket:created', { id: ticket.id, code: ticket.code, title: ticket.title, priority: ticket.priority, organizationName: ticket.organizationName });
  broadcastToChatSession(sessionId, 'chat:session', session);
  res.status(201).json({ ticket, session });
});

// === REPORTS & SLA ANALYTICS ===
app.get('/api/reports/sla', requireRole('admin', 'technician'), (req, res) => {
  const preset = typeof req.query.preset === 'string' ? req.query.preset : 'all';
  const fromDate = typeof req.query.from === 'string' ? req.query.from : '';
  const toDate = typeof req.query.to === 'string' ? req.query.to : '';
  const orgId = typeof req.query.orgId === 'string' ? req.query.orgId : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'date_desc';

  let sql = 'SELECT * FROM tickets WHERE 1=1';
  const params: unknown[] = [];

  const now = new Date();
  if (preset === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    sql += ' AND created_at >= ?';
    params.push(start);
  } else if (preset === '7d' || preset === '30d' || preset === '90d') {
    const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
    sql += ' AND created_at >= ?';
    params.push(new Date(Date.now() - days * 86400_000).toISOString());
  } else if (preset === 'custom') {
    if (fromDate) {
      sql += ' AND created_at >= ?';
      params.push(new Date(fromDate).toISOString());
    }
    if (toDate) {
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);
      sql += ' AND created_at <= ?';
      params.push(end.toISOString());
    }
  }

  if (orgId && orgId !== 'all') {
    sql += ' AND organization_id = ?';
    params.push(orgId);
  }
  if (status && status !== 'all') {
    sql += ' AND status = ?';
    params.push(status);
  }

  const orderMap: Record<string, string> = {
    date_desc: 'created_at DESC',
    date_asc: 'created_at ASC',
    priority: "CASE priority WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 WHEN 'P3' THEN 3 ELSE 4 END ASC, created_at DESC",
    status: 'status ASC, created_at DESC',
    code: 'code DESC',
  };
  sql += ` ORDER BY ${orderMap[sort] || 'created_at DESC'}`;

  const tickets = db.prepare(sql).all(...params).map((r) => mapTicket(r, false, 'admin'));

  let openTickets = 0, resolvedTickets = 0, closedTickets = 0;
  let slaMetCount = 0, slaBreachedCount = 0, overdueOpenCount = 0;
  let firstRespSum = 0, firstRespCnt = 0;
  let resolveSum = 0, resolveCnt = 0;

  const statusMap = new Map<string, number>();
  const priorityMap = new Map<string, number>();
  const catMap = new Map<string, number>();
  const orgMap = new Map<string, { total: number; resolved: number; breached: number }>();
  const dayMap = new Map<string, { created: number; resolved: number }>();

  for (const t of tickets) {
    if (t.status === 'resolved') resolvedTickets++;
    else if (t.status === 'closed') closedTickets++;
    else openTickets++;

    if (isTicketOverdue(t)) overdueOpenCount++;

    const breached =
      (t.slaDueAt && t.firstResponseAt && new Date(t.firstResponseAt).getTime() > new Date(t.slaDueAt).getTime()) ||
      isTicketOverdue(t);
    if (breached) slaBreachedCount++;
    else slaMetCount++;

    if (t.firstResponseAt) {
      firstRespSum += Math.max(1, (new Date(t.firstResponseAt).getTime() - new Date(t.createdAt).getTime()) / 60_000);
      firstRespCnt++;
    }
    if (t.resolvedAt) {
      resolveSum += Math.max(0.1, (new Date(t.resolvedAt).getTime() - new Date(t.createdAt).getTime()) / 3600_000);
      resolveCnt++;
    }

    statusMap.set(t.status, (statusMap.get(t.status) || 0) + 1);
    priorityMap.set(t.priority, (priorityMap.get(t.priority) || 0) + 1);
    catMap.set(t.category, (catMap.get(t.category) || 0) + 1);

    const oName = t.organizationName || 'عمومی';
    const oStat = orgMap.get(oName) || { total: 0, resolved: 0, breached: 0 };
    oStat.total++;
    if (t.status === 'resolved' || t.status === 'closed') oStat.resolved++;
    if (breached) oStat.breached++;
    orgMap.set(oName, oStat);

    const dayKey = t.createdAt.slice(0, 10);
    const dStat = dayMap.get(dayKey) || { created: 0, resolved: 0 };
    dStat.created++;
    if (t.status === 'resolved' || t.status === 'closed') dStat.resolved++;
    dayMap.set(dayKey, dStat);
  }

  const total = tickets.length;
  res.json({
    summary: {
      totalTickets: total,
      openTickets,
      resolvedTickets,
      closedTickets,
      slaMetCount,
      slaBreachedCount,
      slaCompliancePercent: total ? Math.round((slaMetCount / total) * 100) : 100,
      avgFirstResponseMinutes: firstRespCnt ? Math.round(firstRespSum / firstRespCnt) : 0,
      avgResolveHours: resolveCnt ? Number((resolveSum / resolveCnt).toFixed(1)) : 0,
      overdueOpenCount,
    },
    byStatus: Array.from(statusMap.entries()).map(([s, count]) => ({ status: s as TicketStatus, label: getStatusMeta(s).label, count })),
    byPriority: Array.from(priorityMap.entries()).map(([p, count]) => ({ priority: p as TicketPriority, label: getPriorityMeta(p).shortLabel, count })),
    byCategory: Array.from(catMap.entries()).map(([c, count]) => ({ category: c as TicketCategory, label: getCategoryLabel(c), count })),
    byOrganization: Array.from(orgMap.entries()).map(([organizationName, v]) => ({ organizationName, ...v })),
    dailyTrend: Array.from(dayMap.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date: date.slice(5), ...v })),
    tickets,
  });
});

// === BRANDING & SETTINGS ===
app.get('/api/settings/branding', requireAuth, (_req, res) => {
  res.json({ branding: getBrandingSettings() });
});

app.put('/api/settings/branding', requireRole('admin'), (req, res) => {
  if (req.body?.siteName !== undefined) setSetting('brand_site_name', String(req.body.siteName).trim());
  if (req.body?.subtitle !== undefined) setSetting('brand_subtitle', String(req.body.subtitle).trim());
  if (req.body?.logoUrl !== undefined) setSetting('brand_logo_url', String(req.body.logoUrl).trim());
  if (req.body?.emergencyPhone !== undefined) setSetting('brand_emergency_phone', String(req.body.emergencyPhone).trim());
  if (req.body?.supportHours !== undefined) setSetting('brand_support_hours', String(req.body.supportHours).trim());
  if (req.body?.footerNote !== undefined) setSetting('brand_footer_note', String(req.body.footerNote).trim());
  const branding = getBrandingSettings();
  broadcastToStaff('branding:updated', branding);
  res.json({ branding });
});

app.get('/api/settings/notifications', requireRole('admin'), (_req, res) => {
  res.json({ settings: getPublicNotificationSettings() });
});

app.put('/api/settings/notifications', requireRole('admin'), (req, res) => {
  const b = req.body || {};
  const bool = (k: string, val: unknown) => { if (val !== undefined) setSetting(k, val ? '1' : '0'); };
  const str = (k: string, val: unknown) => { if (val !== undefined) setSetting(k, String(val).trim()); };
  const secret = (k: string, val: unknown) => { if (typeof val === 'string' && val.trim().length > 0) setSetting(k, val.trim()); };

  bool('melipayamak_enabled', b.melipayamakEnabled);
  str('melipayamak_username', b.melipayamakUsername);
  secret('melipayamak_password', b.melipayamakPassword);
  str('melipayamak_from', b.melipayamakFrom);
  bool('melipayamak_use_pattern', b.melipayamakUsePattern);
  str('melipayamak_body_id_ticket', b.melipayamakBodyIdTicket);
  str('melipayamak_body_id_reply', b.melipayamakBodyIdReply);
  str('melipayamak_body_id_alert', b.melipayamakBodyIdAlert);
  str('melipayamak_body_id_task', b.melipayamakBodyIdTask);
  str('melipayamak_body_id_otp', b.melipayamakBodyIdOtp);
  str('melipayamak_template_behalf', b.melipayamakSmsTemplateBehalf);

  bool('bale_enabled', b.baleEnabled);
  secret('bale_bot_token', b.baleBotToken);
  str('bale_admin_chat_id', b.baleAdminChatId);

  bool('telegram_enabled', b.telegramEnabled);
  secret('telegram_bot_token', b.telegramBotToken);
  str('telegram_admin_chat_id', b.telegramAdminChatId);

  bool('email_enabled', b.emailEnabled);
  str('smtp_host', b.smtpHost);
  if (b.smtpPort !== undefined) setSetting('smtp_port', String(Number(b.smtpPort) || 587));
  if (b.smtpSecure !== undefined) setSetting('smtp_secure', b.smtpSecure ? 'true' : 'false');
  str('smtp_user', b.smtpUser);
  secret('smtp_pass', b.smtpPass);
  str('smtp_from', b.smtpFrom);

  if (b.overdueFirstAlertMinutes !== undefined) setSetting('overdue_first_alert_minutes', String(Math.max(1, Number(b.overdueFirstAlertMinutes) || 60)));
  if (b.overdueRepeatHours !== undefined) setSetting('overdue_repeat_hours', String(Math.max(1, Number(b.overdueRepeatHours) || 12)));
  if (b.autoCloseAnsweredHours !== undefined) setSetting('auto_close_answered_hours', String(Math.max(1, Number(b.autoCloseAnsweredHours) || 72)));

  str('live_chat_title', b.liveChatTitle);
  str('live_chat_welcome', b.liveChatWelcome);
  str('live_chat_auto_reply', b.liveChatAutoReply);
  bool('live_chat_offline_mode', b.liveChatOfflineMode);
  str('live_chat_offline_message', b.liveChatOfflineMessage);

  res.json({ settings: getPublicNotificationSettings() });
});

app.get('/api/notifications/logs', requireRole('admin'), (_req, res) => {
  const rows = db.prepare('SELECT * FROM notification_logs ORDER BY created_at DESC LIMIT 120').all();
  res.json({ logs: rows.map(mapNotifLog) });
});

app.post('/api/notifications/detect-chat-id', requireRole('admin'), async (req, res) => {
  const platform = req.body?.platform === 'telegram' ? 'telegram' : 'bale';
  const result = await detectBotChatIds(platform);
  res.json(result);
});

app.post('/api/notifications/test', requireRole('admin'), async (req, res) => {
  const channel = String(req.body?.channel || 'sms');
  const recipient = String(req.body?.recipient || '').trim();
  const message = String(req.body?.message || 'پیام تست سامانه پشتیبانی شبکه دهکده مجازی وب (NOC).');

  if (channel === 'sms') {
    const cfg = getRawNotificationConfig();
    const patternType = String(req.body?.patternType || (cfg.melipayamakUsePattern ? 'ticket' : 'plain'));
    let bodyId: string | undefined;
    let patternArgs: string[] | undefined;

    if (cfg.melipayamakUsePattern && patternType !== 'plain') {
      if (patternType === 'ticket' && cfg.melipayamakBodyIdTicket) {
        bodyId = cfg.melipayamakBodyIdTicket;
        patternArgs = ['کاربر تست', 'NOC-1001'];
      } else if (patternType === 'reply' && cfg.melipayamakBodyIdReply) {
        bodyId = cfg.melipayamakBodyIdReply;
        patternArgs = ['کاربر تست', 'NOC-1001'];
      } else if (patternType === 'alert' && cfg.melipayamakBodyIdAlert) {
        bodyId = cfg.melipayamakBodyIdAlert;
        patternArgs = ['مشتری تست', 'NOC-1001'];
      } else if (patternType === 'task' && cfg.melipayamakBodyIdTask) {
        bodyId = cfg.melipayamakBodyIdTask;
        patternArgs = ['کارشناس تست', 'یادآوری تستی', 'بررسی وضعیت لینک شبکه'];
      }
    }

    const r = await sendMelipayamakSms({
      to: recipient,
      text: message,
      bodyId,
      patternArgs,
      eventType: bodyId ? `manual_test_pattern_${patternType}` : 'manual_test',
      forceAttempt: true,
    });
    res.json(r);
    return;
  }
  if (channel === 'bale' || channel === 'telegram') {
    const r = await sendMessengerMessage(channel, recipient, message, 'manual_test', true);
    res.json(r);
    return;
  }
  if (channel === 'email') {
    const r = await sendEmailNotification({ to: recipient, subject: 'تست سامانه پشتیبانی NOC دهکده مجازی وب', text: message, eventType: 'manual_test', forceAttempt: true });
    res.json(r);
    return;
  }
  res.status(400).json({ ok: false, detail: 'کانال نامعتبر است.' });
});

app.post('/api/notifications/run-scheduler', requireRole('admin'), async (_req, res) => {
  const stats = await runOverdueAndAutoCloseCheck();
  res.json({ ok: true, stats });
});

// === DOMAIN & SSL MANAGEMENT ===
function normalizeDomainHost(raw: string): string {
  let d = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  d = d.replace(/^https?:\/\//, '');
  d = d.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  return d;
}

function isIpv4Address(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidDomainOrIp(host: string): boolean {
  if (!host) return false;
  if (isIpv4Address(host)) return true;
  if (host.length > 253) return false;
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host);
}

function isValidSslEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function detectEmailTypo(email: string): string | null {
  const lower = email.toLowerCase();
  if (lower.endsWith('@gamil.com') || lower.endsWith('@gmial.com') || lower.endsWith('@gmail.ir')) {
    return 'احتمال خطای تایپی در ایمیل (آیا منظورتان gmail.com است؟).';
  }
  if (lower.endsWith('@yaho.com') || lower.endsWith('@yhoo.com')) {
    return 'احتمال خطای تایپی در ایمیل (آیا منظورتان yahoo.com است؟).';
  }
  if (lower.endsWith('@hotmal.com')) {
    return 'احتمال خطای تایپی در ایمیل (آیا منظورتان hotmail.com است؟).';
  }
  return null;
}

function buildChangeDomainCommand(settings: { domain: string; sslEmail: string; sslEnabled: boolean }): string {
  if (!settings.domain) return 'cd /opt/dehkadeh-noc && sudo bash deploy.sh --change-domain';
  if (!settings.sslEnabled || isIpv4Address(settings.domain)) {
    return `cd /opt/dehkadeh-noc && sudo bash deploy.sh --change-domain ${settings.domain} --http-only`;
  }
  const emailArg = settings.sslEmail ? ` ${settings.sslEmail}` : '';
  return `cd /opt/dehkadeh-noc && sudo bash deploy.sh --change-domain ${settings.domain}${emailArg}`;
}

app.get('/api/settings/domain', requireRole('admin'), (_req, res) => {
  const settings = getDomainSettings();
  res.json({
    settings,
    command: buildChangeDomainCommand(settings),
    emailWarning: settings.sslEmail ? detectEmailTypo(settings.sslEmail) : null,
  });
});

app.put('/api/settings/domain', requireRole('admin'), (req, res) => {
  const rawDomain = normalizeDomainHost(String(req.body?.domain || ''));
  const sslEnabled = Boolean(req.body?.sslEnabled);
  const sslEmail = String(req.body?.sslEmail || '').trim().toLowerCase();
  const httpPort = Math.min(65535, Math.max(1, Number(req.body?.httpPort || 80) || 80));
  const httpsPort = Math.min(65535, Math.max(1, Number(req.body?.httpsPort || 443) || 443));

  if (!isValidDomainOrIp(rawDomain)) {
    res.status(400).json({ error: 'نام دامنه یا IP معتبر نیست (مثال: noc.example.ir).' });
    return;
  }
  if (sslEnabled && isIpv4Address(rawDomain)) {
    res.status(400).json({ error: 'برای دریافت گواهی SSL رایگان Let\'s Encrypt باید نام دامنه وارد کنید (نه IP).' });
    return;
  }
  if (sslEnabled && !isValidSslEmail(sslEmail)) {
    res.status(400).json({ error: 'برای دریافت گواهی SSL وارد کردن یک ایمیل معتبر الزامی است.' });
    return;
  }
  if (sslEmail && !isValidSslEmail(sslEmail)) {
    res.status(400).json({ error: 'فرمت ایمیل واردشده معتبر نیست.' });
    return;
  }

  setSetting('server_domain', rawDomain);
  setSetting('ssl_email', sslEmail);
  setSetting('ssl_enabled', sslEnabled ? '1' : '0');
  setSetting('http_port', String(httpPort));
  setSetting('https_port', String(httpsPort));
  setSetting('server_domain_updated_at', new Date().toISOString());

  const settings = getDomainSettings();
  res.json({
    settings,
    command: buildChangeDomainCommand(settings),
    emailWarning: sslEmail ? detectEmailTypo(sslEmail) : null,
  });
});

app.post('/api/settings/domain/check', requireRole('admin'), async (req, res) => {
  const host = normalizeDomainHost(String(req.body?.domain || ''));
  if (!isValidDomainOrIp(host)) {
    res.status(400).json({ ok: false, error: 'نام دامنه یا IP نامعتبر است.' });
    return;
  }
  if (isIpv4Address(host)) {
    res.json({ ok: true, domain: host, isIp: true, addresses: [host] });
    return;
  }
  try {
    const records = await dns.lookup(host, { all: true });
    res.json({
      ok: records.length > 0,
      domain: host,
      isIp: false,
      addresses: records.map((r) => r.address),
    });
  } catch (err) {
    res.json({
      ok: false,
      domain: host,
      isIp: false,
      addresses: [],
      error: err instanceof Error ? err.message : 'رکورد DNS برای این دامنه یافت نشد.',
    });
  }
});

app.get('/api/admin/domain-script', requireRole('admin'), (_req, res) => {
  const s = getDomainSettings();
  if (!isValidDomainOrIp(s.domain)) {
    res.status(400).json({ error: 'ابتدا یک دامنه معتبر در بخش دامنه و SSL ذخیره کنید.' });
    return;
  }
  const args = s.sslEnabled && !isIpv4Address(s.domain) && isValidSslEmail(s.sslEmail)
    ? `--change-domain '${s.domain}' '${s.sslEmail}'`
    : `--change-domain '${s.domain}' --http-only`;
  const script = `#!/usr/bin/env bash
set -euo pipefail
# Dehkadeh Web NOC - Domain & SSL Switcher
# این اسکریپت را در پوشه پروژه روی سرور اوبونتو (مثال: /opt/dehkadeh-noc) اجرا کنید.
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
if [ ! -f ./deploy.sh ]; then
  echo "فایل deploy.sh یافت نشد. لطفاً در مسیر نصب سامانه (مثال: /opt/dehkadeh-noc) اجرا کنید." >&2
  exit 1
fi
bash ./deploy.sh ${args}
`;
  res.setHeader('Content-Type', 'application/x-sh; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="change-domain-ssl.sh"');
  res.send(script);
});

// === UBUNTU DEPLOYMENT KIT & ONLINE BACKUP ===
app.get('/api/admin/deploy-kit', requireRole('admin'), (_req, res) => {
  streamDeployKitZip(res);
});

app.get('/api/admin/backup', requireRole('admin'), (_req, res) => {
  streamManualBackupZip(res);
});

app.post('/api/admin/factory-reset', requireRole('admin'), (req: AuthedRequest, res: Response) => {
  const mode = req.body?.mode === 'full' ? 'full' : req.body?.mode === 'operational' ? 'operational' : null;
  const adminPassword = String(req.body?.adminPassword || '');
  const confirmationText = String(req.body?.confirmationText || '').trim();

  if (!mode) {
    res.status(400).json({ error: 'نوع خام‌سازی سامانه نامعتبر است.' });
    return;
  }

  const normalizedConfirm = confirmationText.replace(/\s+/g, ' ');
  if (normalizedConfirm !== 'خام کردن' && normalizedConfirm.toUpperCase() !== 'RESET') {
    res.status(400).json({ error: 'برای تایید نهایی باید عبارت «خام کردن» یا RESET را دقیقاً وارد کنید.' });
    return;
  }

  if (!adminPassword) {
    res.status(400).json({ error: 'وارد کردن رمز عبور مدیر کل الزامی است.' });
    return;
  }

  const adminRow = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ? AND role = ?')
    .get(req.user!.id, 'admin') as { id: string; password_hash: string } | undefined;

  if (!adminRow) {
    res.status(403).json({ error: 'حساب مدیر کل معتبر نیست.' });
    return;
  }

  const passwordValid = verifyPassword(adminPassword, adminRow.password_hash) || verifyEnvPasscode(adminPassword);
  if (!passwordValid) {
    res.status(403).json({ error: 'رمز عبور مدیر کل اشتباه است.' });
    return;
  }

  try {
    const result = factoryResetSystem(mode, req.user!.id);
    broadcastToStaff('system:reset', { mode, backupFileName: result.backupFileName });
    res.json({
      ok: true,
      mode,
      backupFileName: result.backupFileName,
      deletedUploadFiles: result.deletedUploadFiles,
      redirectToSetup: mode === 'full',
    });
  } catch (err) {
    console.error('Factory reset error:', err);
    res.status(500).json({ error: 'خطا در اجرای خام‌سازی سامانه.' });
  }
});

// === WORDPRESS MIGRATION WIZARD ===
app.get('/api/admin/migration/wp-exporter-php', requireRole('admin'), (_req, res) => {
  res.setHeader('Content-Type', 'application/x-php; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="noc-wp-export.php"');
  res.send(WP_EXPORTER_PHP_CONTENT);
});

app.post('/api/admin/migration/preview', requireRole('admin'), (req, res) => {
  const payload = req.body?.payload || req.body;
  if (!payload || typeof payload !== 'object') {
    res.status(400).json({ error: 'فایل JSON مهاجرت نامعتبر است.' });
    return;
  }
  const preview = previewWpMigration(payload);
  res.json({ preview });
});

app.post('/api/admin/migration/import', requireRole('admin'), (req, res) => {
  const payload = req.body?.payload || req.body;
  if (!payload || typeof payload !== 'object') {
    res.status(400).json({ error: 'فایل JSON مهاجرت نامعتبر است.' });
    return;
  }
  const result = importWpMigration(payload);
  broadcastToStaff('ticket:updated', { migrated: true });
  res.json({ result });
});

// API 404 guard
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'مسیر API یافت نشد.' });
});

// Frontend Hosting (Vite dev middleware in dev, dist static in production)
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const httpServer = http.createServer(app);
  const disableHmr = process.env.DISABLE_HMR === 'true';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });

    if (disableHmr) {
      // Vite 8 still injects /@vite/client with a WebSocket transport targeting port 24678
      // even when hmr: false. Swap only the transport with a no-op so neither WebSocket
      // errors nor SendBeforeConnectError (e.g. from vite-plugin-pwa dev SW registration)
      // occur, while preserving all helper exports (createHotContext, injectQuery, etc.).
      app.get('/@vite/client', async (_req: Request, res: Response, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) {
            next();
            return;
          }
          const patched = transformed.code
            .replace(
              /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
              'const transport = { async connect() {}, async disconnect() {}, async send() {}, async invoke() { return undefined; } };'
            )
            .replace(
              'setupForwardConsoleHandler(transport, forwardConsole);',
              '/* HMR disabled: console forwarding skipped */'
            );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Dehkadeh Web NOC server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
