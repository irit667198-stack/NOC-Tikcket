import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Attachment,
  BrandingSettings,
  ChatMessage,
  ChatSession,
  DomainSettings,
  KnowledgeDoc,
  MigrationPreview,
  MigrationResult,
  NotificationLog,
  NotificationSettings,
  Organization,
  ShiftStatus,
  SlaTier,
  TechTask,
  Ticket,
  TicketCategory,
  TicketMessage,
  TicketPriority,
  TicketStatus,
  User,
  UserRole,
} from '../src/shared/types.ts';
import {
  computeSlaDueAt,
  generateTicketCode,
  normalizeDigits,
  normalizeIranMobile,
} from '../src/shared/utils.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
export const DB_PATH = path.join(DATA_DIR, 'noc.sqlite');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

// Enable WAL mode, foreign keys, and reasonable busy timeout for concurrent reads/writes
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function newId(prefix = ''): string {
  const rand = crypto.randomUUID();
  return prefix ? `${prefix}_${rand}` : rand;
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      sla_tier TEXT NOT NULL DEFAULT 'silver',
      sla_response_minutes INTEGER NOT NULL DEFAULT 60,
      sla_resolve_hours INTEGER NOT NULL DEFAULT 12,
      phone TEXT NOT NULL DEFAULT '',
      contact_person TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      external_wp_id TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      mobile TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK(role IN ('admin','technician','customer')),
      organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      specialty TEXT NOT NULL DEFAULT '',
      shift_status TEXT NOT NULL DEFAULT 'on_duty',
      bale_chat_id TEXT NOT NULL DEFAULT '',
      telegram_chat_id TEXT NOT NULL DEFAULT '',
      sms_alerts_enabled INTEGER NOT NULL DEFAULT 1,
      avatar_url TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      external_wp_id TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_mobile ON users(mobile);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_otps (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mobile TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pwd_otp_mobile ON password_reset_otps(mobile, created_at);

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      seq_num INTEGER,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      organization_name TEXT NOT NULL DEFAULT '',
      customer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL DEFAULT '',
      customer_mobile TEXT NOT NULL DEFAULT '',
      customer_email TEXT NOT NULL DEFAULT '',
      assigned_tech_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      assigned_tech_name TEXT NOT NULL DEFAULT '',
      created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_on_behalf INTEGER NOT NULL DEFAULT 0,
      device_name TEXT NOT NULL DEFAULT '',
      device_ip TEXT NOT NULL DEFAULT '',
      device_location TEXT NOT NULL DEFAULT '',
      root_cause_summary TEXT NOT NULL DEFAULT '',
      cli_solution TEXT NOT NULL DEFAULT '',
      sla_due_at TEXT,
      first_response_at TEXT,
      last_staff_reply_at TEXT,
      resolved_at TEXT,
      closed_at TEXT,
      overdue_alert_count INTEGER NOT NULL DEFAULT 0,
      last_overdue_alert_at TEXT,
      source TEXT NOT NULL DEFAULT 'portal',
      external_wp_id TEXT UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
    CREATE INDEX IF NOT EXISTS idx_tickets_org ON tickets(organization_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_assigned ON tickets(assigned_tech_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_customer ON tickets(customer_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_created ON tickets(created_at DESC);

    CREATE TABLE IF NOT EXISTS ticket_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      body TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 0,
      is_technical_note INTEGER NOT NULL DEFAULT 0,
      root_cause TEXT NOT NULL DEFAULT '',
      cli_commands TEXT NOT NULL DEFAULT '',
      external_wp_id TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_ticket ON ticket_messages(ticket_id, created_at);

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('ticket','message','kb','chat')),
      entity_id TEXT NOT NULL,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments(entity_type, entity_id);

    CREATE TABLE IF NOT EXISTS kb_docs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      organization_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general',
      problem_summary TEXT NOT NULL,
      resolution_steps TEXT NOT NULL,
      related_devices TEXT NOT NULL DEFAULT '',
      cli_commands TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      source_ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
      source_ticket_code TEXT NOT NULL DEFAULT '',
      author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      author_name TEXT NOT NULL DEFAULT '',
      external_wp_id TEXT UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tech_tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'P3',
      status TEXT NOT NULL DEFAULT 'pending',
      assigned_tech_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      assigned_tech_name TEXT NOT NULL DEFAULT '',
      organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
      organization_name TEXT NOT NULL DEFAULT '',
      ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
      ticket_code TEXT NOT NULL DEFAULT '',
      due_at TEXT,
      reminder_enabled INTEGER NOT NULL DEFAULT 0,
      reminder_interval_hours INTEGER NOT NULL DEFAULT 3,
      reminder_channel TEXT NOT NULL DEFAULT 'bale',
      last_reminded_at TEXT,
      external_wp_id TEXT UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      visitor_name TEXT NOT NULL,
      visitor_mobile TEXT NOT NULL DEFAULT '',
      organization_name TEXT NOT NULL DEFAULT '',
      customer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      assigned_tech_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      assigned_tech_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      converted_ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
      converted_ticket_code TEXT NOT NULL DEFAULT '',
      unread_for_staff INTEGER NOT NULL DEFAULT 0,
      last_message_text TEXT NOT NULL DEFAULT '',
      last_message_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      sender_type TEXT NOT NULL CHECK(sender_type IN ('customer','staff','system','auto')),
      sender_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id, created_at);

    CREATE TABLE IF NOT EXISTS notification_logs (
      id TEXT PRIMARY KEY,
      channel TEXT NOT NULL,
      event_type TEXT NOT NULL,
      recipient TEXT NOT NULL,
      payload_summary TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_response TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_notif_logs_created ON notification_logs(created_at DESC);
  `);

  const userCols = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name);
  if (!userCols.includes('must_change_password')) {
    db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
  }
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

export function getBrandingSettings(): BrandingSettings {
  return {
    siteName: getSetting('brand_site_name', 'خدمات پشتیبانی دهکده مجازی وب'),
    subtitle: getSetting('brand_subtitle', 'مرکز عملیات شبکه (NOC) و پشتیبانی تخصصی ۲۴/۷'),
    logoUrl: getSetting('brand_logo_url', '/src/assets/images/brand_mark_noc_1798237397720.jpg'),
    emergencyPhone: getSetting('brand_emergency_phone', '۰۲۱-۸۸۵۴۰۰۱۲'),
    supportHours: getSetting('brand_support_hours', 'پاسخگویی ۲۴ ساعته در ۷ روز هفته'),
    footerNote: getSetting('brand_footer_note', 'تمامی حقوق برای سامانه پشتیبانی دهکده مجازی وب محفوظ است.'),
  };
}

export function getDomainSettings(): DomainSettings {
  let envDomain = (process.env.DOMAIN || '').trim();
  if (!envDomain && process.env.APP_URL) {
    try {
      envDomain = new URL(process.env.APP_URL).hostname;
    } catch {
      envDomain = '';
    }
  }
  const envSsl = (process.env.ENABLE_SSL || '').toLowerCase();
  const sslDefault = envSsl === 'y' || envSsl === 'true' || envSsl === '1' || (process.env.APP_URL || '').startsWith('https://');
  return {
    domain: getSetting('server_domain', envDomain),
    sslEmail: getSetting('ssl_email', process.env.SSL_EMAIL || ''),
    sslEnabled: getSetting('ssl_enabled', sslDefault ? '1' : '0') === '1',
    httpPort: Number(getSetting('http_port', process.env.HTTP_PORT || '80')) || 80,
    httpsPort: Number(getSetting('https_port', process.env.HTTPS_PORT || '443')) || 443,
    lastUpdatedAt: getSetting('server_domain_updated_at', '') || undefined,
  };
}

export function getRawNotificationConfig() {
  return {
    melipayamakEnabled: getSetting('melipayamak_enabled', '0') === '1',
    melipayamakUsername: getSetting('melipayamak_username', process.env.MELIPAYAMAK_USERNAME || ''),
    melipayamakPassword: getSetting('melipayamak_password', process.env.MELIPAYAMAK_PASSWORD || ''),
    melipayamakFrom: getSetting('melipayamak_from', process.env.MELIPAYAMAK_FROM || ''),
    melipayamakUsePattern: getSetting('melipayamak_use_pattern', '1') === '1',
    melipayamakBodyIdTicket: getSetting('melipayamak_body_id_ticket', process.env.MELIPAYAMAK_BODY_ID_TICKET || ''),
    melipayamakBodyIdReply: getSetting('melipayamak_body_id_reply', process.env.MELIPAYAMAK_BODY_ID_REPLY || ''),
    melipayamakBodyIdAlert: getSetting('melipayamak_body_id_alert', process.env.MELIPAYAMAK_BODY_ID_ALERT || ''),
    melipayamakBodyIdTask: getSetting('melipayamak_body_id_task', process.env.MELIPAYAMAK_BODY_ID_TASK || ''),
    melipayamakBodyIdOtp: getSetting('melipayamak_body_id_otp', process.env.MELIPAYAMAK_BODY_ID_OTP || ''),
    melipayamakSmsTemplateBehalf: getSetting(
      'melipayamak_template_behalf',
      '{customerName} گرامی، تیکت شما با کد {ticketCode} در سامانه پشتیبانی دهکده مجازی وب ثبت و به کارشناس {techName} ارجاع شد.'
    ),
    baleEnabled: getSetting('bale_enabled', '0') === '1',
    baleBotToken: getSetting('bale_bot_token', process.env.BALE_BOT_TOKEN || ''),
    baleAdminChatId: getSetting('bale_admin_chat_id', process.env.BALE_ADMIN_CHAT_ID || ''),
    telegramEnabled: getSetting('telegram_enabled', '0') === '1',
    telegramBotToken: getSetting('telegram_bot_token', process.env.TELEGRAM_BOT_TOKEN || ''),
    telegramAdminChatId: getSetting('telegram_admin_chat_id', process.env.TELEGRAM_ADMIN_CHAT_ID || ''),
    emailEnabled: getSetting('email_enabled', '0') === '1',
    smtpHost: getSetting('smtp_host', process.env.SMTP_HOST || ''),
    smtpPort: Number(getSetting('smtp_port', process.env.SMTP_PORT || '587')) || 587,
    smtpSecure: getSetting('smtp_secure', process.env.SMTP_SECURE || 'false') === 'true',
    smtpUser: getSetting('smtp_user', process.env.SMTP_USER || ''),
    smtpPass: getSetting('smtp_pass', process.env.SMTP_PASS || ''),
    smtpFrom: getSetting('smtp_from', process.env.SMTP_FROM || ''),
    overdueFirstAlertMinutes: Number(getSetting('overdue_first_alert_minutes', '60')) || 60,
    overdueRepeatHours: Number(getSetting('overdue_repeat_hours', '12')) || 12,
    autoCloseAnsweredHours: Number(getSetting('auto_close_answered_hours', '72')) || 72,
    liveChatTitle: getSetting('live_chat_title', 'پشتیبانی آنلاین NOC دهکده وب'),
    liveChatWelcome: getSetting('live_chat_welcome', 'سلام! کارشناسان شبکه دهکده مجازی وب آماده پاسخگویی به شما هستند.'),
    liveChatAutoReply: getSetting('live_chat_auto_reply', 'پیام شما دریافت شد. همکاران فنی شیفت تا لحظاتی دیگر پاسخ خواهند داد.'),
    liveChatOfflineMode: getSetting('live_chat_offline_mode', '0') === '1',
    liveChatOfflineMessage: getSetting('live_chat_offline_message', 'در حال حاضر خارج از ساعات پاسخگویی آنلاین هستیم. لطفاً پیام خود را بگذارید یا تیکت ثبت کنید.'),
  };
}

export function getPublicNotificationSettings(): NotificationSettings {
  const raw = getRawNotificationConfig();
  return {
    melipayamakEnabled: raw.melipayamakEnabled,
    melipayamakUsername: raw.melipayamakUsername,
    melipayamakPasswordSet: Boolean(raw.melipayamakPassword),
    melipayamakFrom: raw.melipayamakFrom,
    melipayamakUsePattern: raw.melipayamakUsePattern,
    melipayamakBodyIdTicket: raw.melipayamakBodyIdTicket,
    melipayamakBodyIdReply: raw.melipayamakBodyIdReply,
    melipayamakBodyIdAlert: raw.melipayamakBodyIdAlert,
    melipayamakBodyIdTask: raw.melipayamakBodyIdTask,
    melipayamakBodyIdOtp: raw.melipayamakBodyIdOtp,
    melipayamakSmsTemplateBehalf: raw.melipayamakSmsTemplateBehalf,
    baleEnabled: raw.baleEnabled,
    baleBotTokenSet: Boolean(raw.baleBotToken),
    baleAdminChatId: raw.baleAdminChatId,
    telegramEnabled: raw.telegramEnabled,
    telegramBotTokenSet: Boolean(raw.telegramBotToken),
    telegramAdminChatId: raw.telegramAdminChatId,
    emailEnabled: raw.emailEnabled,
    smtpHost: raw.smtpHost,
    smtpPort: raw.smtpPort,
    smtpSecure: raw.smtpSecure,
    smtpUser: raw.smtpUser,
    smtpPassSet: Boolean(raw.smtpPass),
    smtpFrom: raw.smtpFrom,
    overdueFirstAlertMinutes: raw.overdueFirstAlertMinutes,
    overdueRepeatHours: raw.overdueRepeatHours,
    autoCloseAnsweredHours: raw.autoCloseAnsweredHours,
    liveChatTitle: raw.liveChatTitle,
    liveChatWelcome: raw.liveChatWelcome,
    liveChatAutoReply: raw.liveChatAutoReply,
    liveChatOfflineMode: raw.liveChatOfflineMode,
    liveChatOfflineMessage: raw.liveChatOfflineMessage,
  };
}

// Row Mappers
export function mapOrg(row: Record<string, unknown>): Organization {
  return {
    id: String(row.id),
    name: String(row.name),
    code: String(row.code || ''),
    slaTier: (row.sla_tier as SlaTier) || 'silver',
    slaResponseMinutes: Number(row.sla_response_minutes || 60),
    slaResolveHours: Number(row.sla_resolve_hours || 12),
    phone: String(row.phone || ''),
    contactPerson: String(row.contact_person || ''),
    address: String(row.address || ''),
    active: Number(row.active) === 1,
    externalWpId: row.external_wp_id ? String(row.external_wp_id) : null,
    createdAt: String(row.created_at),
    ticketCount: row.ticket_count !== undefined ? Number(row.ticket_count) : undefined,
  };
}

export function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: String(row.email || ''),
    mobile: String(row.mobile || ''),
    role: row.role as UserRole,
    organizationId: row.organization_id ? String(row.organization_id) : null,
    organizationName: row.organization_name ? String(row.organization_name) : undefined,
    slaTier: row.sla_tier ? (row.sla_tier as SlaTier) : undefined,
    specialty: String(row.specialty || ''),
    shiftStatus: (row.shift_status as ShiftStatus) || 'on_duty',
    baleChatId: String(row.bale_chat_id || ''),
    telegramChatId: String(row.telegram_chat_id || ''),
    smsAlertsEnabled: Number(row.sms_alerts_enabled) === 1,
    avatarUrl: String(row.avatar_url || ''),
    active: Number(row.active) === 1,
    hasPassword: Boolean(row.password_hash && String(row.password_hash).length > 10),
    mustChangePassword: Number(row.must_change_password) === 1,
    externalWpId: row.external_wp_id ? String(row.external_wp_id) : null,
    createdAt: String(row.created_at),
  };
}

export function mapAttachment(row: Record<string, unknown>): Attachment {
  return {
    id: String(row.id),
    entityType: row.entity_type as Attachment['entityType'],
    entityId: String(row.entity_id),
    originalName: String(row.original_name),
    storedName: String(row.stored_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    url: `/api/attachments/${row.id}/download`,
    uploadedBy: row.uploaded_by ? String(row.uploaded_by) : null,
    createdAt: String(row.created_at),
  };
}

export function getAttachmentsFor(entityType: Attachment['entityType'], entityId: string): Attachment[] {
  const rows = db
    .prepare('SELECT * FROM attachments WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC')
    .all(entityType, entityId);
  return rows.map(mapAttachment);
}

export function mapTicket(row: Record<string, unknown>, withMessages = false, viewerRole: UserRole = 'admin'): Ticket {
  const id = String(row.id);
  const ticket: Ticket = {
    id,
    code: String(row.code),
    title: String(row.title),
    description: String(row.description),
    category: row.category as TicketCategory,
    priority: row.priority as TicketPriority,
    status: row.status as TicketStatus,
    organizationId: row.organization_id ? String(row.organization_id) : null,
    organizationName: String(row.organization_name || ''),
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerName: String(row.customer_name || ''),
    customerMobile: String(row.customer_mobile || ''),
    customerEmail: String(row.customer_email || ''),
    assignedTechId: row.assigned_tech_id ? String(row.assigned_tech_id) : null,
    assignedTechName: String(row.assigned_tech_name || ''),
    createdById: row.created_by_id ? String(row.created_by_id) : null,
    createdByName: String(row.created_by_name || ''),
    createdOnBehalf: Number(row.created_on_behalf) === 1,
    deviceName: String(row.device_name || ''),
    deviceIp: String(row.device_ip || ''),
    deviceLocation: String(row.device_location || ''),
    rootCauseSummary: viewerRole === 'customer' ? '' : String(row.root_cause_summary || ''),
    cliSolution: viewerRole === 'customer' ? '' : String(row.cli_solution || ''),
    slaDueAt: row.sla_due_at ? String(row.sla_due_at) : null,
    firstResponseAt: row.first_response_at ? String(row.first_response_at) : null,
    lastStaffReplyAt: row.last_staff_reply_at ? String(row.last_staff_reply_at) : null,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    closedAt: row.closed_at ? String(row.closed_at) : null,
    overdueAlertCount: Number(row.overdue_alert_count || 0),
    lastOverdueAlertAt: row.last_overdue_alert_at ? String(row.last_overdue_alert_at) : null,
    source: (row.source as Ticket['source']) || 'portal',
    externalWpId: row.external_wp_id ? String(row.external_wp_id) : null,
    attachments: getAttachmentsFor('ticket', id),
    messageCount: row.message_count !== undefined ? Number(row.message_count) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };

  if (withMessages) {
    const msgRows = db
      .prepare('SELECT * FROM ticket_messages WHERE ticket_id = ? ORDER BY created_at ASC')
      .all(id);
    const messages: TicketMessage[] = msgRows
      .filter((m) => viewerRole !== 'customer' || Number(m.is_internal) === 0)
      .map((m) => ({
        id: String(m.id),
        ticketId: String(m.ticket_id),
        senderId: m.sender_id ? String(m.sender_id) : null,
        senderName: String(m.sender_name),
        senderRole: m.sender_role as TicketMessage['senderRole'],
        body: String(m.body),
        isInternal: Number(m.is_internal) === 1,
        isTechnicalNote: Number(m.is_technical_note) === 1,
        rootCause: viewerRole === 'customer' ? '' : String(m.root_cause || ''),
        cliCommands: viewerRole === 'customer' ? '' : String(m.cli_commands || ''),
        attachments: getAttachmentsFor('message', String(m.id)),
        createdAt: String(m.created_at),
      }));
    ticket.messages = messages;
  }

  return ticket;
}

export function mapKbDoc(row: Record<string, unknown>): KnowledgeDoc {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(String(row.tags_json || '[]'));
    if (Array.isArray(parsed)) tags = parsed.map(String);
  } catch {
    tags = [];
  }
  const id = String(row.id);
  return {
    id,
    title: String(row.title),
    organizationId: row.organization_id ? String(row.organization_id) : null,
    organizationName: String(row.organization_name || 'عمومی / همه سازمان‌ها'),
    category: (row.category as KnowledgeDoc['category']) || 'general',
    problemSummary: String(row.problem_summary || ''),
    resolutionSteps: String(row.resolution_steps || ''),
    relatedDevices: String(row.related_devices || ''),
    cliCommands: String(row.cli_commands || ''),
    tags,
    sourceTicketId: row.source_ticket_id ? String(row.source_ticket_id) : null,
    sourceTicketCode: String(row.source_ticket_code || ''),
    authorId: row.author_id ? String(row.author_id) : null,
    authorName: String(row.author_name || ''),
    attachments: getAttachmentsFor('kb', id),
    externalWpId: row.external_wp_id ? String(row.external_wp_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapTask(row: Record<string, unknown>): TechTask {
  return {
    id: String(row.id),
    title: String(row.title),
    description: String(row.description || ''),
    priority: (row.priority as TicketPriority) || 'P3',
    status: (row.status as TechTask['status']) || 'pending',
    assignedTechId: row.assigned_tech_id ? String(row.assigned_tech_id) : null,
    assignedTechName: String(row.assigned_tech_name || ''),
    organizationId: row.organization_id ? String(row.organization_id) : null,
    organizationName: String(row.organization_name || ''),
    ticketId: row.ticket_id ? String(row.ticket_id) : null,
    ticketCode: String(row.ticket_code || ''),
    dueAt: row.due_at ? String(row.due_at) : null,
    reminderEnabled: Number(row.reminder_enabled) === 1,
    reminderIntervalHours: Number(row.reminder_interval_hours || 3),
    reminderChannel: (row.reminder_channel as TechTask['reminderChannel']) || 'bale',
    lastRemindedAt: row.last_reminded_at ? String(row.last_reminded_at) : null,
    externalWpId: row.external_wp_id ? String(row.external_wp_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapChatSession(row: Record<string, unknown>): ChatSession {
  return {
    id: String(row.id),
    visitorName: String(row.visitor_name),
    visitorMobile: String(row.visitor_mobile || ''),
    organizationName: String(row.organization_name || ''),
    customerId: row.customer_id ? String(row.customer_id) : null,
    assignedTechId: row.assigned_tech_id ? String(row.assigned_tech_id) : null,
    assignedTechName: String(row.assigned_tech_name || ''),
    status: (row.status as ChatSession['status']) || 'open',
    convertedTicketId: row.converted_ticket_id ? String(row.converted_ticket_id) : null,
    convertedTicketCode: String(row.converted_ticket_code || ''),
    unreadForStaff: Number(row.unread_for_staff || 0),
    lastMessageText: String(row.last_message_text || ''),
    lastMessageAt: String(row.last_message_at),
    createdAt: String(row.created_at),
  };
}

export function mapChatMessage(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id),
    sessionId: String(row.session_id),
    senderType: row.sender_type as ChatMessage['senderType'],
    senderName: String(row.sender_name),
    body: String(row.body),
    createdAt: String(row.created_at),
  };
}

export function mapNotifLog(row: Record<string, unknown>): NotificationLog {
  return {
    id: String(row.id),
    channel: row.channel as NotificationLog['channel'],
    eventType: String(row.event_type),
    recipient: String(row.recipient),
    payloadSummary: String(row.payload_summary),
    status: row.status as NotificationLog['status'],
    providerResponse: String(row.provider_response || ''),
    createdAt: String(row.created_at),
  };
}

export function nextTicketSequence(): number {
  const row = db.prepare('SELECT COALESCE(MAX(seq_num), 1000) AS max_seq FROM tickets').get() as { max_seq: number };
  return Number(row.max_seq) + 1;
}

export function syncOrganizationNameOnRelatedRecords(orgId: string, orgName: string): void {
  db.prepare('UPDATE tickets SET organization_name = ? WHERE organization_id = ?').run(orgName, orgId);
  db.prepare('UPDATE kb_docs SET organization_name = ? WHERE organization_id = ?').run(orgName, orgId);
  db.prepare('UPDATE tech_tasks SET organization_name = ? WHERE organization_id = ?').run(orgName, orgId);
}

export function createOnlineBackupFile(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(BACKUPS_DIR, `noc-backup-${stamp}.sqlite`);
  const escaped = filePath.replaceAll("'", "''");
  db.exec(`VACUUM INTO '${escaped}';`);
  return filePath;
}

export function factoryResetSystem(
  mode: 'operational' | 'full',
  currentAdminId: string
): { backupFileName: string; deletedUploadFiles: number } {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFileName = `pre-reset-${stamp}.sqlite`;
  const backupPath = path.join(BACKUPS_DIR, backupFileName);
  const escapedBackup = backupPath.replaceAll("'", "''");
  db.exec(`VACUUM INTO '${escapedBackup}';`);

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('DELETE FROM attachments;');
    db.exec('DELETE FROM ticket_messages;');
    db.exec('DELETE FROM tickets;');
    db.exec('DELETE FROM chat_messages;');
    db.exec('DELETE FROM chat_sessions;');
    db.exec('DELETE FROM kb_docs;');
    db.exec('DELETE FROM tech_tasks;');
    db.exec('DELETE FROM notification_logs;');
    db.exec('DELETE FROM password_reset_otps;');
    db.exec('DELETE FROM organizations;');

    if (mode === 'full') {
      db.exec('DELETE FROM sessions;');
      db.exec('DELETE FROM users;');
      db.exec('DELETE FROM settings;');
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id != ?').run(currentAdminId);
      db.prepare('DELETE FROM users WHERE id != ?').run(currentAdminId);
    }

    const now = new Date().toISOString();
    db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').run('ticket_seq', '1000', now);
    db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').run('system_initialized_blank', 'true', now);
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    db.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }

  let deletedUploadFiles = 0;
  if (fs.existsSync(UPLOADS_DIR)) {
    for (const entry of fs.readdirSync(UPLOADS_DIR)) {
      const target = path.resolve(UPLOADS_DIR, path.basename(entry));
      if (!target.startsWith(UPLOADS_DIR + path.sep)) continue;
      try {
        const st = fs.statSync(target);
        if (st.isFile()) {
          fs.unlinkSync(target);
          deletedUploadFiles++;
        }
      } catch {
        // ignore individual file errors
      }
    }
  }

  return { backupFileName, deletedUploadFiles };
}

export function seedInitialOperationalData(): void {
  if (getSetting('system_initialized_blank') === 'true') return;
  const orgCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM organizations').get() as { cnt: number };
  if (Number(orgCountRow.cnt) > 0) return;

  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();
  const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();

  const orgs = [
    {
      id: 'org_aria',
      name: 'هلدینگ فناوری آریا گستر',
      code: 'ARIA',
      slaTier: 'gold',
      resp: 30,
      res: 4,
      phone: '02188991100',
      contact: 'مهندس فرهاد رضایی',
      address: 'تهران، خیابان بهشتی، برج آریا، طبقه ۹',
    },
    {
      id: 'org_parsian',
      name: 'صنایع دقیق پارسیان',
      code: 'PRSN',
      slaTier: 'silver',
      resp: 60,
      res: 12,
      phone: '02144228810',
      contact: 'سارا کاظمی',
      address: 'تهران، شهرک صنعتی چهاردانگه، فاز ۲',
    },
    {
      id: 'org_novin',
      name: 'مرکز تصویربرداری نوین سلامت',
      code: 'NVN',
      slaTier: 'gold',
      resp: 30,
      res: 4,
      phone: '02122773344',
      contact: 'دکتر حمید شریفی',
      address: 'تهران، سعادت‌آباد، بلوار سرو شرقی',
    },
    {
      id: 'org_kaspian',
      name: 'گروه بازرگانی کاسپین',
      code: 'CSPN',
      slaTier: 'bronze',
      resp: 180,
      res: 24,
      phone: '02166129900',
      contact: 'مهدی توکلی',
      address: 'تهران، خیابان مطهری، پلاک ۱۲۴',
    },
  ];

  const insertOrg = db.prepare(
    `INSERT INTO organizations (id, name, code, sla_tier, sla_response_minutes, sla_resolve_hours, phone, contact_person, address, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  for (const o of orgs) {
    insertOrg.run(o.id, o.name, o.code, o.slaTier, o.resp, o.res, o.phone, o.contact, o.address, hoursAgo(24 * 60));
  }

  // Seed directory profiles for technicians & customers (password_hash intentionally empty until set by admin or user registers)
  const insertUser = db.prepare(
    `INSERT INTO users (id, full_name, email, mobile, password_hash, role, organization_id, specialty, shift_status, bale_chat_id, telegram_chat_id, sms_alerts_enabled, avatar_url, active, created_at)
     VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, '', '', 1, ?, 1, ?)`
  );

  insertUser.run('usr_tech_1', 'سارا مرادی', 's.moradi@dehkadehweb.ir', '09123451122', 'technician', null, 'سیسکو، BGP و فایروال FortiGate', 'on_duty', '/src/assets/images/avatar_tech_1798237397490.jpg', hoursAgo(24 * 90));
  insertUser.run('usr_tech_2', 'امیرحسین جلالی', 'a.jalali@dehkadehweb.ir', '09123453344', 'technician', null, 'میکروتیک، VPN، ESXi/Proxmox', 'standby', '/src/assets/images/avatar_admin_1798237398240.jpg', hoursAgo(24 * 70));
  insertUser.run('usr_cust_1', 'فرهاد رضایی', 'f.rezaei@ariagostar.ir', '09121112233', 'customer', 'org_aria', '', 'off_duty', '', hoursAgo(24 * 50));
  insertUser.run('usr_cust_2', 'سارا کاظمی', 's.kazemi@parsian-ind.ir', '09122223344', 'customer', 'org_parsian', '', 'off_duty', '', hoursAgo(24 * 45));
  insertUser.run('usr_cust_3', 'حمید شریفی', 'h.sharifi@novinsalamat.ir', '09123334455', 'customer', 'org_novin', '', 'off_duty', '', hoursAgo(24 * 40));
  insertUser.run('usr_cust_4', 'مهدی توکلی', 'm.tavakoli@caspian-trade.ir', '09124445566', 'customer', 'org_kaspian', '', 'off_duty', '', hoursAgo(24 * 30));

  // Seed realistic NOC tickets
  const insertTicket = db.prepare(
    `INSERT INTO tickets (
      id, seq_num, code, title, description, category, priority, status,
      organization_id, organization_name, customer_id, customer_name, customer_mobile, customer_email,
      assigned_tech_id, assigned_tech_name, created_by_id, created_by_name, created_on_behalf,
      device_name, device_ip, device_location, root_cause_summary, cli_solution,
      sla_due_at, first_response_at, last_staff_reply_at, resolved_at, closed_at,
      overdue_alert_count, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  );

  const t1Created = hoursAgo(2);
  insertTicket.run(
    'tkt_1001', 1001, generateTicketCode(1001),
    'قطعی متناوب لینک فیبر نوری اختصاصی شعبه مرکزی',
    'از ساعت ۱۰ صبح پکت‌لاس روی گیت‌وی اینترنت اختصاصی به ۱۵ درصد رسیده و تماس‌های VoIP قطع و وصل می‌شوند.',
    'fiber_dedicated_internet', 'P1', 'in_progress',
    'org_aria', 'هلدینگ فناوری آریا گستر', 'usr_cust_1', 'فرهاد رضایی', '09121112233', 'f.rezaei@ariagostar.ir',
    'usr_tech_1', 'سارا مرادی', 'usr_cust_1', 'فرهاد رضایی', 0,
    'CORE-RTR-ARIA-01', '185.110.24.1', 'رک اصلی طبقه ۹ - یونیت ۴',
    'افت توان نوری روی پچ‌کورد LC-LC ماژول SFP+',
    'show interfaces transceiver detail\nshow ip bgp summary',
    computeSlaDueAt(t1Created, 'P1', 30), hoursAgo(1.8), hoursAgo(1.2), null, null,
    'portal', t1Created, hoursAgo(1.2)
  );

  const t2Created = minutesAgo(95);
  insertTicket.run(
    'tkt_1002', 1002, generateTicketCode(1002),
    'عدم برقراری تونل IPsec بین کارخانه و دفتر مرکزی',
    'پس از تغییر آی‌پی استاتیک مخابرات در سایت چهاردانگه، تانل سایت‌به‌سایت میکروتیک بالا نمی‌آید.',
    'vpn_tunnel', 'P2', 'new',
    'org_parsian', 'صنایع دقیق پارسیان', 'usr_cust_2', 'سارا کاظمی', '09122223344', 's.kazemi@parsian-ind.ir',
    null, '', 'usr_cust_2', 'سارا کاظمی', 0,
    'MK-CCR1036-PRSN', '192.168.40.1', 'اتاق سرور کارخانه چهاردانگه',
    '', '',
    computeSlaDueAt(t2Created, 'P2', 60), null, null, null, null,
    'portal', t2Created, t2Created
  );

  const t3Created = hoursAgo(26);
  insertTicket.run(
    'tkt_1003', 1003, generateTicketCode(1003),
    'تنظیم VLAN جدید برای دستگاه MRI و ایزولاسیون ترافیک',
    'لطفاً VLAN 140 روی سوئیچ دسترسی طبقه اول ایجاد و پالیسی دسترسی فقط به سرور PACS اعمال شود.',
    'cisco_routing_switching', 'P2', 'answered',
    'org_novin', 'مرکز تصویربرداری نوین سلامت', 'usr_cust_3', 'حمید شریفی', '09123334455', 'h.sharifi@novinsalamat.ir',
    'usr_tech_1', 'سارا مرادی', 'usr_tech_1', 'سارا مرادی', 1,
    'SW-C9200-FL1', '10.20.1.15', 'رک طبقه اول - بخش تصویربرداری',
    'نیاز به ایزولاسیون ترافیک DICOM از شبکه اداری',
    'vlan 140\n name MRI_PACS_NET\ninterface GigabitEthernet1/0/18\n switchport access vlan 140',
    computeSlaDueAt(t3Created, 'P2', 30), hoursAgo(25.7), hoursAgo(18), null, null,
    'tech_behalf', t3Created, hoursAgo(18)
  );

  const t4Created = hoursAgo(48);
  insertTicket.run(
    'tkt_1004', 1004, generateTicketCode(1004),
    'هشدار پر شدن Datastore روی میزبان ESXi-02',
    'ظرفیت دیتاستور SSD به ۹۴ درصد رسیده و یکی از VMهای حسابداری کند شده است.',
    'server_virtualization', 'P3', 'resolved',
    'org_aria', 'هلدینگ فناوری آریا گستر', 'usr_cust_1', 'فرهاد رضایی', '09121112233', 'f.rezaei@ariagostar.ir',
    'usr_tech_2', 'امیرحسین جلالی', 'usr_cust_1', 'فرهاد رضایی', 0,
    'ESXI-HOST-02', '10.10.5.12', 'دیتاسنتر داخلی - رک B',
    'اسنپ‌شات قدیمی ۳۰ روزه روی سرور حسابداری حذف نشده بود.',
    'esxcli storage filesystem list\nvim-cmd vmsvc/snapshot.removeall 14',
    computeSlaDueAt(t4Created, 'P3', 30), hoursAgo(47.6), hoursAgo(42), hoursAgo(40), null,
    'portal', t4Created, hoursAgo(40)
  );

  const t5Created = hoursAgo(96);
  insertTicket.run(
    'tkt_1005', 1005, generateTicketCode(1005),
    'قطعی داخلی‌های تلفن VoIP طبقه سوم بازرگانی',
    'پورت‌های PoE سوئیچ طبقه سوم پس از نوسان برق ریست شده و تلفن‌های Yealink ثبت نمی‌شوند.',
    'voip', 'P3', 'closed',
    'org_kaspian', 'گروه بازرگانی کاسپین', 'usr_cust_4', 'مهدی توکلی', '09124445566', 'm.tavakoli@caspian-trade.ir',
    'usr_tech_2', 'امیرحسین جلالی', 'usr_tech_2', 'امیرحسین جلالی', 1,
    'SW-POE-FL3', '192.168.100.3', 'کمد رک طبقه ۳',
    'سرویس DHCP Option 66 روی روتر مجدداً با پروفایل پیش‌فرض بارگذاری شده بود.',
    'show power inline\nip dhcp pool VOIP-POOL',
    computeSlaDueAt(t5Created, 'P3', 180), hoursAgo(95), hoursAgo(91), hoursAgo(88), hoursAgo(70),
    'tech_behalf', t5Created, hoursAgo(70)
  );

  const t6Created = hoursAgo(8);
  insertTicket.run(
    'tkt_1006', 1006, generateTicketCode(1006),
    'بازبینی رول‌های فایروال FortiGate برای دسترسی امن ریموت',
    'برای تیم حسابرسی خارجی نیاز به تعریف دسترسی موقت SSL-VPN با محدودیت IP مبدأ داریم.',
    'firewall_security', 'P3', 'waiting_customer',
    'org_novin', 'مرکز تصویربرداری نوین سلامت', 'usr_cust_3', 'حمید شریفی', '09123334455', 'h.sharifi@novinsalamat.ir',
    'usr_tech_1', 'سارا مرادی', 'usr_cust_3', 'حمید شریفی', 0,
    'FW-FGT100F-NVN', '10.20.0.1', 'اتاق سرور اصلی',
    '', '',
    computeSlaDueAt(t6Created, 'P3', 30), hoursAgo(7.7), hoursAgo(6), null, null,
    'portal', t6Created, hoursAgo(6)
  );

  // Messages
  const insertMsg = db.prepare(
    `INSERT INTO ticket_messages (id, ticket_id, sender_id, sender_name, sender_role, body, is_internal, is_technical_note, root_cause, cli_commands, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertMsg.run('msg_1', 'tkt_1001', 'usr_tech_1', 'سارا مرادی', 'technician', 'بررسی اولیه روی روتر مرزی انجام شد. سطح توان دریافتی ماژول SFP روی مقدار مرزی است؛ هماهنگی با تیم فیبر در حال انجام است.', 0, 0, '', '', hoursAgo(1.8));
  insertMsg.run('msg_2', 'tkt_1001', 'usr_tech_1', 'سارا مرادی', 'technician', 'یادداشت داخلی: مقدار Rx Power برابر -24.8dBm است. احتمال کثیفی پچ‌کورد فیبر در پچ‌پنل طبقه ۹.', 1, 1, 'افت توان نوری روی ماژول SFP+ لینک WAN1', 'show interfaces transceiver detail\nping 8.8.8.8 repeat 100 size 1400', hoursAgo(1.5));
  insertMsg.run('msg_3', 'tkt_1003', 'usr_tech_1', 'سارا مرادی', 'technician', 'VLAN 140 با موفقیت ایجاد و روی پورت ۱۸ سوئیچ اعمال شد. لطفاً دستگاه MRI را ریستارت کرده و اتصال به PACS را تایید بفرمایید.', 0, 0, '', '', hoursAgo(18));
  insertMsg.run('msg_4', 'tkt_1004', 'usr_tech_2', 'امیرحسین جلالی', 'technician', 'اسنپ‌شات‌های معوق حذف شدند و ۴۲۰ گیگابایت فضا آزاد شد. وضعیت کارایی ماشین مجازی حسابداری به حالت عادی برگشت.', 0, 1, 'باقی ماندن اسنپ‌شات‌های حجیم پس از بکاپ‌گیری', 'vim-cmd vmsvc/snapshot.removeall 14\ndf -h', hoursAgo(40));

  // Seed Knowledge Base docs
  const insertKb = db.prepare(
    `INSERT INTO kb_docs (id, title, organization_id, organization_name, category, problem_summary, resolution_steps, related_devices, cli_commands, tags_json, source_ticket_id, source_ticket_code, author_id, author_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertKb.run(
    'kb_1',
    'عیب‌یابی افت توان نوری (Rx Power) روی لینک فیبر سیسکو',
    'org_aria', 'هلدینگ فناوری آریا گستر', 'fiber_dedicated_internet',
    'افزایش پکت‌لاس و افت کیفیت تماس VoIP به دلیل تضعیف سیگنال نوری در لینک اختصاصی.',
    '۱. بررسی سطح Rx/Tx ماژول SFP+ با دستور transceiver.\n۲. تمیزکاری کانکتورهای LC در پچ‌پنل و ماژول.\n۳. تست پینگ با اندازه بسته بزرگ (1400 بایت) و ثبت گراف خطاها.',
    'Cisco ISR 4331, SFP-10G-LR',
    'show interfaces GigabitEthernet0/0/0\nshow interfaces transceiver detail\nshow ip bgp summary',
    JSON.stringify(['فیبر نوری', 'سیسکو', 'پکت‌لاس', 'SFP']),
    'tkt_1001', generateTicketCode(1001), 'usr_tech_1', 'سارا مرادی', hoursAgo(10), hoursAgo(10)
  );
  insertKb.run(
    'kb_2',
    'بازگردانی سریع تانل IPsec میکروتیک پس از تغییر IP استاتیک',
    'org_parsian', 'صنایع دقیق پارسیان', 'vpn_tunnel',
    'قطع ارتباط سایت‌به‌سایت هنگام تغییر آدرس عمومی ISP در یکی از شعب.',
    '۱. به‌روزرسانی Peer Address در تب IPsec.\n۲. تطبیق Policy و NAT Bypass در فایروال.\n۳. ریست کردن SAهای معلق و بررسی برقراری Phase 1 & 2.',
    'MikroTik CCR1036-8G-2S+',
    '/ip ipsec active-peers print\n/ip ipsec installed-sa print\n/ip ipsec installed-sa flush',
    JSON.stringify(['میکروتیک', 'IPsec', 'VPN']),
    'tkt_1002', generateTicketCode(1002), 'usr_tech_2', 'امیرحسین جلالی', hoursAgo(30), hoursAgo(30)
  );
  insertKb.run(
    'kb_3',
    'آزادسازی فضای Datastore در ESXi بدون توقف سرویس',
    'org_aria', 'هلدینگ فناوری آریا گستر', 'server_virtualization',
    'پر شدن دیتاستور NVMe/SSD بر اثر باقی ماندن فایل‌های delta اسنپ‌شات.',
    '۱. فهرست کردن اسنپ‌شات‌های فعال از طریق Snapshot Manager یا CLI.\n۲. حذف تدریجی در زمان کم‌ترافیک و بررسی Consolidation.\n۳. اجرای UNMAP در صورت استفاده از Thin Provisioning.',
    'VMware ESXi 8.0, Dell PowerEdge R740',
    'esxcli storage filesystem list\nfind /vmfs/volumes -name "*delta*"\nvim-cmd vmsvc/snapshot.removeall <VMID>',
    JSON.stringify(['ESXi', 'مجازی‌سازی', 'Storage', 'Snapshot']),
    'tkt_1004', generateTicketCode(1004), 'usr_tech_2', 'امیرحسین جلالی', hoursAgo(39), hoursAgo(39)
  );

  // Seed Technician Tasks
  const insertTask = db.prepare(
    `INSERT INTO tech_tasks (id, title, description, priority, status, assigned_tech_id, assigned_tech_name, organization_id, organization_name, ticket_id, ticket_code, due_at, reminder_enabled, reminder_interval_hours, reminder_channel, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertTask.run(
    'tsk_1',
    'تعویض پچ‌کورد فیبر لینک WAN1 آریا گستر',
    'مراجعه یا هماهنگی با واحد تاسیسات برای تعویض پچ‌کورد LC-LC و بررسی مجدد توان نوری.',
    'P1', 'in_progress', 'usr_tech_1', 'سارا مرادی', 'org_aria', 'هلدینگ فناوری آریا گستر',
    'tkt_1001', generateTicketCode(1001), new Date(now + 4 * 3600_000).toISOString(), 1, 2, 'both', hoursAgo(1), hoursAgo(1)
  );
  insertTask.run(
    'tsk_2',
    'بررسی بکاپ هفتگی تنظیمات فایروال FortiGate و روترها',
    'گرفتن خروجی config از تجهیزات کلیدی ۴ سازمان و ذخیره در مخزن امن.',
    'P3', 'pending', 'usr_tech_2', 'امیرحسین جلالی', null, 'همه سازمان‌ها',
    null, '', new Date(now + 24 * 3600_000).toISOString(), 1, 6, 'bale', hoursAgo(5), hoursAgo(5)
  );

  // Seed one active Live Chat session
  const chatTime = minutesAgo(12);
  db.prepare(
    `INSERT INTO chat_sessions (id, visitor_name, visitor_mobile, organization_name, status, unread_for_staff, last_message_text, last_message_at, created_at)
     VALUES (?, ?, ?, ?, 'open', 1, ?, ?, ?)`
  ).run(
    'chat_demo_1',
    'سارا کاظمی',
    '09122223344',
    'صنایع دقیق پارسیان',
    'سلام، در حال حاضر ارتباط VPN شعبه چهاردانگه مجدداً قطع شده. امکان بررسی فوری هست؟',
    chatTime,
    chatTime
  );
  db.prepare(
    `INSERT INTO chat_messages (id, session_id, sender_type, sender_name, body, created_at)
     VALUES (?, ?, 'customer', ?, ?, ?)`
  ).run(
    'cmsg_1', 'chat_demo_1', 'سارا کاظمی',
    'سلام، در حال حاضر ارتباط VPN شعبه چهاردانگه مجدداً قطع شده. امکان بررسی فوری هست؟',
    chatTime
  );
  db.prepare(
    `INSERT INTO chat_messages (id, session_id, sender_type, sender_name, body, created_at)
     VALUES (?, ?, 'auto', 'سامانه پشتیبانی', ?, ?)`
  ).run(
    'cmsg_2', 'chat_demo_1',
    'پیام شما دریافت شد. همکاران فنی شیفت تا لحظاتی دیگر پاسخ خواهند داد.',
    minutesAgo(11.9)
  );

  // Initial system notification log
  db.prepare(
    `INSERT INTO notification_logs (id, channel, event_type, recipient, payload_summary, status, provider_response, created_at)
     VALUES (?, 'system', 'init', 'NOC', 'پایگاه داده SQLite با حالت WAL با موفقیت راه‌اندازی شد.', 'sent', 'WAL mode active', ?)`
  ).run(newId('nlog'), new Date().toISOString());
}

// WordPress Migration Preview & Transactional Idempotent Import
export interface WpMigrationPayload {
  organizations?: Array<Record<string, unknown>>;
  orgs?: Array<Record<string, unknown>>;
  companies?: Array<Record<string, unknown>>;
  users?: Array<Record<string, unknown>>;
  tickets?: Array<Record<string, unknown>>;
  replies?: Array<Record<string, unknown>>;
  kb_docs?: Array<Record<string, unknown>>;
  kbDocs?: Array<Record<string, unknown>>;
  knowledge_base?: Array<Record<string, unknown>>;
  docs?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  reminders?: Array<Record<string, unknown>>;
  tech_tasks?: Array<Record<string, unknown>>;
  settings?: Record<string, unknown>;
  exporter_version?: string;
  schema_info?: Record<string, unknown>;
}

function getWpId(item: Record<string, unknown>): string {
  return String(item.wp_id ?? item.external_wp_id ?? item.id ?? '').trim();
}

function isJunkOrgName(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s || s.length < 2) return true;
  if (s.startsWith('--') || s.endsWith('--')) return true;
  return [
    'other',
    'none',
    'null',
    'n/a',
    'unknown',
    'سایر',
    'عمومی',
    'نامشخص',
    'بدون سازمان',
    'انتخاب نام سازمان',
  ].some((j) => s === j || s.includes('انتخاب نام سازمان'));
}

function extractOrgFromDisplayName(rawName: string): { cleanName: string; orgName: string } {
  const trimmed = rawName.trim();
  const match = trimmed.match(/^(.*?)\s*\(([^()]{2,80})\)\s*$/);
  if (!match) return { cleanName: trimmed, orgName: '' };
  const candidateOrg = match[2].trim();
  if (isJunkOrgName(candidateOrg)) {
    return { cleanName: match[1].trim() || trimmed, orgName: '' };
  }
  let cleanName = match[1].trim();
  // Collapse duplicate trailing org in parens like "iman ahmadi (DMWEB) (DMWEB)"
  const dupMatch = cleanName.match(/^(.*?)\s*\(([^()]{2,80})\)\s*$/);
  if (dupMatch && dupMatch[2].trim().toLowerCase() === candidateOrg.toLowerCase()) {
    cleanName = dupMatch[1].trim();
  }
  return { cleanName: cleanName || trimmed, orgName: candidateOrg };
}

function normalizeWpPriority(raw: unknown): TicketPriority {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'p1' || v === 'critical' || v === 'urgent' || v === 'emergency' || v === 'بحرانی') return 'P1';
  if (v === 'p2' || v === 'high' || v === 'فوری' || v === 'بالا') return 'P2';
  if (v === 'p3' || v === 'medium' || v === 'normal' || v === 'متوسط') return 'P3';
  if (v === 'p4' || v === 'low' || v === 'عادی' || v === 'پایین') return 'P4';
  return 'P3';
}

function normalizeWpStatus(raw: unknown): TicketStatus {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'new' || v === 'open' || v === 'جدید') return 'new';
  if (v === 'in_progress' || v === 'in-progress' || v === 'processing' || v === 'در حال بررسی') return 'in_progress';
  if (v === 'answered' || v === 'replied' || v === 'پاسخ داده شده') return 'answered';
  if (v === 'waiting_customer' || v === 'waiting' || v === 'pending' || v === 'on-hold') return 'waiting_customer';
  if (v === 'resolved' || v === 'done' || v === 'completed' || v === 'solved' || v === 'برطرف شده') return 'resolved';
  if (v === 'closed' || v === 'archive' || v === 'بسته شده') return 'closed';
  return 'new';
}

function getArrayField(payload: WpMigrationPayload, ...keys: Array<keyof WpMigrationPayload>): Array<Record<string, unknown>> {
  for (const k of keys) {
    const val = payload[k];
    if (Array.isArray(val) && val.length > 0) return val;
  }
  return [];
}

function collectOrganizationsForMigration(payload: WpMigrationPayload): {
  explicit: Array<Record<string, unknown>>;
  effective: Array<Record<string, unknown>>;
  autoDetectedCount: number;
} {
  const explicit = getArrayField(payload, 'organizations', 'orgs', 'companies');
  const seenNames = new Set<string>();
  const effective: Array<Record<string, unknown>> = [];

  for (const o of explicit) {
    const name = String(o.name ?? o.title ?? '').trim();
    if (!name || isJunkOrgName(name)) continue;
    seenNames.add(name.toLowerCase());
    effective.push({ ...o, name });
  }

  let autoDetectedCount = 0;
  const registerAutoOrg = (candidate: string) => {
    const name = candidate.trim();
    if (!name || isJunkOrgName(name)) return;
    const key = name.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);
    autoDetectedCount++;
    effective.push({
      wp_id: `auto_org_${name.slice(0, 40)}`,
      name,
      sla_tier: 'silver',
    });
  };

  for (const u of getArrayField(payload, 'users')) {
    const direct = String(u.organization_name ?? u.company ?? '').trim();
    if (direct && !isJunkOrgName(direct)) {
      registerAutoOrg(direct);
    } else {
      const { orgName } = extractOrgFromDisplayName(String(u.full_name ?? u.display_name ?? ''));
      if (orgName) registerAutoOrg(orgName);
    }
  }

  for (const t of getArrayField(payload, 'tickets')) {
    const direct = String(t.organization_name ?? '').trim();
    if (direct && !isJunkOrgName(direct)) {
      registerAutoOrg(direct);
    } else {
      const { orgName } = extractOrgFromDisplayName(String(t.customer_name ?? ''));
      if (orgName) registerAutoOrg(orgName);
    }
  }

  return { explicit, effective, autoDetectedCount };
}

export function previewWpMigration(payload: WpMigrationPayload): MigrationPreview {
  const { effective: orgs, autoDetectedCount } = collectOrganizationsForMigration(payload);
  const users = getArrayField(payload, 'users');
  const tickets = getArrayField(payload, 'tickets');
  const replies = getArrayField(payload, 'replies');
  const kbDocs = getArrayField(payload, 'kb_docs', 'kbDocs', 'knowledge_base', 'docs');
  const tasks = getArrayField(payload, 'tasks', 'reminders', 'tech_tasks');

  const existsByWpId = (table: string, wpId: string): boolean => {
    if (!wpId) return false;
    const row = db.prepare(`SELECT 1 AS ok FROM ${table} WHERE external_wp_id = ? LIMIT 1`).get(wpId);
    return Boolean(row);
  };

  let orgDup = 0;
  for (const o of orgs) {
    const wpId = getWpId(o);
    const name = String(o.name ?? '').trim();
    if (existsByWpId('organizations', wpId) || (name && db.prepare('SELECT 1 FROM organizations WHERE name = ? LIMIT 1').get(name))) {
      orgDup++;
    }
  }

  let userDup = 0;
  for (const u of users) {
    const wpId = getWpId(u);
    const email = String(u.email ?? '').trim().toLowerCase();
    const mobile = normalizeIranMobile(String(u.mobile ?? ''));
    if (
      existsByWpId('users', wpId) ||
      (email && db.prepare('SELECT 1 FROM users WHERE lower(email) = ? LIMIT 1').get(email)) ||
      (mobile && db.prepare('SELECT 1 FROM users WHERE mobile = ? LIMIT 1').get(mobile))
    ) {
      userDup++;
    }
  }

  let ticketDup = 0;
  for (const t of tickets) {
    const wpId = getWpId(t);
    const code = String(t.code ?? '').trim();
    if (existsByWpId('tickets', wpId) || (code && db.prepare('SELECT 1 FROM tickets WHERE code = ? LIMIT 1').get(code))) {
      ticketDup++;
    }
  }

  let replyDup = 0;
  for (const r of replies) {
    if (existsByWpId('ticket_messages', getWpId(r))) replyDup++;
  }

  let kbDup = 0;
  for (const k of kbDocs) {
    const wpId = getWpId(k);
    const title = String(k.title ?? '').trim();
    if (existsByWpId('kb_docs', wpId) || (!wpId && title && db.prepare('SELECT 1 FROM kb_docs WHERE title = ? LIMIT 1').get(title))) {
      kbDup++;
    }
  }

  let taskDup = 0;
  for (const t of tasks) {
    const wpId = getWpId(t);
    const title = String(t.title ?? '').trim();
    if (existsByWpId('tech_tasks', wpId) || (!wpId && title && db.prepare('SELECT 1 FROM tech_tasks WHERE title = ? LIMIT 1').get(title))) {
      taskDup++;
    }
  }

  const exporterVersion = typeof payload.exporter_version === 'string' ? payload.exporter_version : undefined;
  const rawSchema = payload.schema_info && typeof payload.schema_info === 'object'
    ? (payload.schema_info as Record<string, unknown>)
    : null;
  const schemaInfo = rawSchema
    ? {
        customCpts: (rawSchema.custom_cpts && typeof rawSchema.custom_cpts === 'object'
          ? rawSchema.custom_cpts
          : {}) as Record<string, number>,
        customTaxonomies: (rawSchema.custom_taxonomies && typeof rawSchema.custom_taxonomies === 'object'
          ? rawSchema.custom_taxonomies
          : {}) as Record<string, number>,
        customTables: (rawSchema.custom_tables && typeof rawSchema.custom_tables === 'object'
          ? rawSchema.custom_tables
          : {}) as Record<string, number>,
        matched: (rawSchema.matched && typeof rawSchema.matched === 'object'
          ? rawSchema.matched
          : undefined) as Record<string, string[]> | undefined,
      }
    : undefined;

  return {
    exporterVersion,
    schemaInfo,
    organizations: { total: orgs.length, newCount: orgs.length - orgDup, duplicateCount: orgDup },
    autoDetectedOrganizations: autoDetectedCount,
    users: { total: users.length, newCount: users.length - userDup, duplicateCount: userDup },
    tickets: { total: tickets.length, newCount: tickets.length - ticketDup, duplicateCount: ticketDup },
    replies: { total: replies.length, newCount: replies.length - replyDup, duplicateCount: replyDup },
    kbDocs: { total: kbDocs.length, newCount: kbDocs.length - kbDup, duplicateCount: kbDup },
    tasks: { total: tasks.length, newCount: tasks.length - taskDup, duplicateCount: taskDup },
    settingsPresent: Boolean(payload.settings && typeof payload.settings === 'object' && Object.keys(payload.settings).length > 0),
  };
}

export function importWpMigration(payload: WpMigrationPayload): MigrationResult {
  const result: MigrationResult = {
    importedOrganizations: 0,
    skippedOrganizations: 0,
    importedUsers: 0,
    skippedUsers: 0,
    importedTickets: 0,
    skippedTickets: 0,
    importedReplies: 0,
    skippedReplies: 0,
    importedKbDocs: 0,
    skippedKbDocs: 0,
    importedTasks: 0,
    skippedTasks: 0,
    settingsUpdated: false,
    errors: [],
  };

  const orgMap = new Map<string, string>();
  const orgNameMap = new Map<string, string>();
  const userMap = new Map<string, string>();
  const ticketMap = new Map<string, string>();
  const staffNames = new Set<string>(['admin', 'administrator', 'ایمان احمدی']);

  const existingStaff = db
    .prepare("SELECT full_name FROM users WHERE role IN ('admin', 'technician')")
    .all() as Array<{ full_name: string }>;
  for (const s of existingStaff) {
    if (s.full_name) staffNames.add(s.full_name.trim().toLowerCase());
  }

  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE;');
  try {
    // 1. Organizations (explicit + auto-detected from user/ticket names)
    const { effective: orgs } = collectOrganizationsForMigration(payload);
    for (const o of orgs) {
      const wpId = getWpId(o) || null;
      const name = String(o.name ?? '').trim();
      if (!name || isJunkOrgName(name)) continue;
      const existing = (wpId
        ? db.prepare('SELECT id, name FROM organizations WHERE external_wp_id = ?').get(wpId)
        : null) || db.prepare('SELECT id, name FROM organizations WHERE name = ?').get(name);
      if (existing) {
        const exId = String(existing.id);
        if (wpId) orgMap.set(wpId, exId);
        orgMap.set(name, exId);
        orgMap.set(name.toLowerCase(), exId);
        orgNameMap.set(exId, String(existing.name));
        result.skippedOrganizations++;
        continue;
      }
      const id = newId('org');
      const slaTier = String(o.sla_tier ?? o.slaTier ?? 'silver');
      const resp = Number(o.sla_response_minutes ?? (slaTier === 'gold' ? 30 : slaTier === 'bronze' ? 180 : 60));
      const res = Number(o.sla_resolve_hours ?? (slaTier === 'gold' ? 4 : slaTier === 'bronze' ? 24 : 12));
      db.prepare(
        `INSERT INTO organizations (id, name, code, sla_tier, sla_response_minutes, sla_resolve_hours, phone, contact_person, address, active, external_wp_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        id, name, String(o.code ?? '').slice(0, 12), slaTier, resp, res,
        normalizeDigits(String(o.phone ?? '')), String(o.contact_person ?? ''), String(o.address ?? ''),
        wpId, String(o.created_at ?? nowIso)
      );
      if (wpId) orgMap.set(wpId, id);
      orgMap.set(name, id);
      orgMap.set(name.toLowerCase(), id);
      orgNameMap.set(id, name);
      result.importedOrganizations++;
    }

    const resolveOrg = (rawRef: string, fallbackName = ''): { id: string | null; name: string } => {
      const ref = rawRef.trim();
      const fromRef = orgMap.get(ref) || orgMap.get(ref.toLowerCase());
      if (fromRef) return { id: fromRef, name: orgNameMap.get(fromRef) || ref };
      const { orgName } = extractOrgFromDisplayName(fallbackName);
      if (orgName) {
        const fromFb = orgMap.get(orgName) || orgMap.get(orgName.toLowerCase());
        if (fromFb) return { id: fromFb, name: orgNameMap.get(fromFb) || orgName };
      }
      return { id: null, name: isJunkOrgName(ref) ? '' : ref };
    };

    // 2. Users (never elevate imported user silently to admin; link auto-detected orgs cleanly)
    const users = getArrayField(payload, 'users');
    for (const u of users) {
      const wpId = getWpId(u) || null;
      const email = String(u.email ?? '').trim().toLowerCase();
      const mobile = normalizeIranMobile(String(u.mobile ?? ''));
      const rawFullName = String(u.full_name ?? u.display_name ?? email ?? mobile ?? 'کاربر وردپرس');
      const { cleanName } = extractOrgFromDisplayName(rawFullName);
      const rawOrgRef = String(u.organization_wp_id ?? u.organization_name ?? u.company ?? '').trim();
      const resolvedOrg = resolveOrg(rawOrgRef, rawFullName);

      const existing =
        (wpId ? db.prepare('SELECT id, organization_id FROM users WHERE external_wp_id = ?').get(wpId) : null) ||
        (email ? db.prepare('SELECT id, organization_id FROM users WHERE lower(email) = ?').get(email) : null) ||
        (mobile ? db.prepare('SELECT id, organization_id FROM users WHERE mobile = ?').get(mobile) : null);
      if (existing) {
        const exId = String(existing.id);
        if (wpId) userMap.set(wpId, exId);
        // Backfill organization link if previously missing
        if (!existing.organization_id && resolvedOrg.id) {
          db.prepare('UPDATE users SET organization_id = ? WHERE id = ?').run(resolvedOrg.id, exId);
        }
        result.skippedUsers++;
        continue;
      }
      const rawRole = String(u.role ?? 'customer');
      const role: UserRole = rawRole === 'technician' ? 'technician' : 'customer';
      if (role === 'technician' && cleanName) staffNames.add(cleanName.toLowerCase());
      const id = newId('usr');
      db.prepare(
        `INSERT INTO users (id, full_name, email, mobile, password_hash, role, organization_id, specialty, shift_status, bale_chat_id, telegram_chat_id, sms_alerts_enabled, avatar_url, active, external_wp_id, created_at)
         VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, '', 1, ?, ?)`
      ).run(
        id,
        cleanName || rawFullName,
        email, mobile, role, resolvedOrg.id,
        String(u.specialty ?? ''),
        String(u.shift_status ?? 'on_duty'),
        String(u.bale_chat_id ?? ''),
        String(u.telegram_chat_id ?? ''),
        u.sms_alerts_enabled === false ? 0 : 1,
        wpId,
        String(u.created_at ?? nowIso)
      );
      if (wpId) userMap.set(wpId, id);
      result.importedUsers++;
    }

    // 3. Tickets
    const tickets = getArrayField(payload, 'tickets');
    for (const t of tickets) {
      const wpId = getWpId(t) || null;
      const rawCode = String(t.code ?? '').trim();
      const rawCustName = String(t.customer_name ?? '').trim();
      const { cleanName: cleanCustName } = extractOrgFromDisplayName(rawCustName);
      const rawOrgRef = String(t.organization_wp_id ?? t.organization_name ?? '').trim();
      const resolvedOrg = resolveOrg(rawOrgRef, rawCustName);

      const existing =
        (wpId ? db.prepare('SELECT id, organization_id, organization_name FROM tickets WHERE external_wp_id = ?').get(wpId) : null) ||
        (rawCode ? db.prepare('SELECT id, organization_id, organization_name FROM tickets WHERE code = ?').get(rawCode) : null);
      if (existing) {
        const exId = String(existing.id);
        if (wpId) ticketMap.set(wpId, exId);
        // Backfill missing organization link on previously imported ticket
        if (!existing.organization_id && resolvedOrg.id) {
          db.prepare('UPDATE tickets SET organization_id = ?, organization_name = ? WHERE id = ?').run(resolvedOrg.id, resolvedOrg.name, exId);
        }
        result.skippedTickets++;
        continue;
      }
      const id = newId('tkt');
      const seq = nextTicketSequence();
      const code = rawCode || generateTicketCode(seq);
      const custRef = String(t.customer_wp_id ?? '').trim();
      const custId = userMap.get(custRef) || null;
      const techRef = String(t.assigned_tech_wp_id ?? '').trim();
      const techId = userMap.get(techRef) || null;
      const createdAt = String(t.created_at ?? nowIso);
      const priority = normalizeWpPriority(t.priority);
      const status = normalizeWpStatus(t.status);

      db.prepare(
        `INSERT INTO tickets (
          id, seq_num, code, title, description, category, priority, status,
          organization_id, organization_name, customer_id, customer_name, customer_mobile, customer_email,
          assigned_tech_id, assigned_tech_name, created_by_name, created_on_behalf,
          device_name, device_ip, device_location, root_cause_summary, cli_solution,
          sla_due_at, source, external_wp_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'wp_import', ?, ?, ?)`
      ).run(
        id, seq, code,
        String(t.title ?? 'تیکت منتقل‌شده'),
        String(t.description ?? ''),
        String(t.category ?? 'cisco_routing_switching'),
        priority, status,
        resolvedOrg.id, resolvedOrg.name,
        custId, cleanCustName || rawCustName, normalizeIranMobile(String(t.customer_mobile ?? '')), String(t.customer_email ?? ''),
        techId, String(t.assigned_tech_name ?? ''),
        String(t.created_by_name ?? 'مهاجرت وردپرس'), t.created_on_behalf ? 1 : 0,
        String(t.device_name ?? ''), String(t.device_ip ?? ''), String(t.device_location ?? ''),
        String(t.root_cause_summary ?? ''), String(t.cli_solution ?? ''),
        computeSlaDueAt(createdAt, priority, 60),
        wpId, createdAt, String(t.updated_at ?? createdAt)
      );
      if (wpId) ticketMap.set(wpId, id);
      result.importedTickets++;
    }

    // 4. Replies
    const replies = getArrayField(payload, 'replies');
    for (const r of replies) {
      const wpId = getWpId(r) || null;
      if (wpId && db.prepare('SELECT 1 FROM ticket_messages WHERE external_wp_id = ?').get(wpId)) {
        result.skippedReplies++;
        continue;
      }
      const ticketWp = String(r.ticket_wp_id ?? '').trim();
      let ticketId = ticketMap.get(ticketWp) || null;
      if (!ticketId && ticketWp) {
        const found = db.prepare('SELECT id FROM tickets WHERE external_wp_id = ? OR code = ?').get(ticketWp, ticketWp);
        if (found) ticketId = String(found.id);
      }
      if (!ticketId) {
        result.skippedReplies++;
        continue;
      }
      const rawSender = String(r.sender_name ?? 'کاربر').trim();
      const { cleanName: cleanSender } = extractOrgFromDisplayName(rawSender);
      const senderLower = (cleanSender || rawSender).toLowerCase();
      let senderRole = ['admin', 'technician', 'customer', 'system'].includes(String(r.sender_role))
        ? String(r.sender_role)
        : 'customer';
      if (senderLower.includes('سیستم هوشمند')) {
        senderRole = 'system';
      } else if (senderRole === 'customer' && staffNames.has(senderLower)) {
        senderRole = senderLower === 'admin' || senderLower === 'administrator' ? 'admin' : 'technician';
      }

      db.prepare(
        `INSERT INTO ticket_messages (id, ticket_id, sender_name, sender_role, body, is_internal, is_technical_note, root_cause, cli_commands, external_wp_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId('msg'), ticketId, cleanSender || rawSender,
        senderRole,
        String(r.body ?? ''), r.is_internal ? 1 : 0, r.is_technical_note ? 1 : 0,
        String(r.root_cause ?? ''), String(r.cli_commands ?? ''), wpId, String(r.created_at ?? nowIso)
      );
      result.importedReplies++;
    }

    // 5. Knowledge Base Docs
    const kbDocs = getArrayField(payload, 'kb_docs', 'kbDocs', 'knowledge_base', 'docs');
    for (const k of kbDocs) {
      const wpId = getWpId(k) || null;
      const title = String(k.title ?? 'مستند فنی').trim();
      if (
        (wpId && db.prepare('SELECT 1 FROM kb_docs WHERE external_wp_id = ?').get(wpId)) ||
        (!wpId && title && db.prepare('SELECT 1 FROM kb_docs WHERE title = ?').get(title))
      ) {
        result.skippedKbDocs++;
        continue;
      }
      const resolvedOrg = resolveOrg(String(k.organization_wp_id ?? k.organization_name ?? ''));
      db.prepare(
        `INSERT INTO kb_docs (id, title, organization_id, organization_name, category, problem_summary, resolution_steps, related_devices, cli_commands, tags_json, author_name, external_wp_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId('kb'), title, resolvedOrg.id, resolvedOrg.name || 'عمومی',
        String(k.category ?? 'general'), String(k.problem_summary ?? ''), String(k.resolution_steps ?? ''),
        String(k.related_devices ?? ''), String(k.cli_commands ?? ''),
        JSON.stringify(Array.isArray(k.tags) ? k.tags : []),
        String(k.author_name ?? 'مهاجرت وردپرس'), wpId, String(k.created_at ?? nowIso), nowIso
      );
      result.importedKbDocs++;
    }

    // 6. Tasks / Reminders
    const tasks = getArrayField(payload, 'tasks', 'reminders', 'tech_tasks');
    for (const tk of tasks) {
      const wpId = getWpId(tk) || null;
      const title = String(tk.title ?? 'وظیفه کارشناس').trim();
      if (
        (wpId && db.prepare('SELECT 1 FROM tech_tasks WHERE external_wp_id = ?').get(wpId)) ||
        (!wpId && title && db.prepare('SELECT 1 FROM tech_tasks WHERE title = ?').get(title))
      ) {
        result.skippedTasks++;
        continue;
      }
      const resolvedOrg = resolveOrg(String(tk.organization_wp_id ?? tk.organization_name ?? ''));
      db.prepare(
        `INSERT INTO tech_tasks (id, title, description, priority, status, assigned_tech_name, organization_id, organization_name, due_at, reminder_enabled, reminder_interval_hours, reminder_channel, external_wp_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId('tsk'), title, String(tk.description ?? ''),
        normalizeWpPriority(tk.priority), String(tk.status ?? 'pending'),
        String(tk.assigned_tech_name ?? ''), resolvedOrg.id, resolvedOrg.name,
        tk.due_at ? String(tk.due_at) : null, tk.reminder_enabled ? 1 : 0,
        Number(tk.reminder_interval_hours ?? 3), String(tk.reminder_channel ?? 'bale'),
        wpId, String(tk.created_at ?? nowIso), nowIso
      );
      result.importedTasks++;
    }

    // 7. Non-secret settings sync
    if (payload.settings && typeof payload.settings === 'object') {
      const allowedKeys: Record<string, string> = {
        siteName: 'brand_site_name',
        subtitle: 'brand_subtitle',
        emergencyPhone: 'brand_emergency_phone',
        overdueFirstAlertMinutes: 'overdue_first_alert_minutes',
        overdueRepeatHours: 'overdue_repeat_hours',
        autoCloseAnsweredHours: 'auto_close_answered_hours',
        liveChatTitle: 'live_chat_title',
        liveChatWelcome: 'live_chat_welcome',
      };
      for (const [k, dbKey] of Object.entries(allowedKeys)) {
        const val = payload.settings[k];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          setSetting(dbKey, String(val));
          result.settingsUpdated = true;
        }
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    result.errors.push(err instanceof Error ? err.message : String(err));
  }

  return result;
}
