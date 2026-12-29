import nodemailer from 'nodemailer';
import { db, getRawNotificationConfig, newId } from './db.ts';
import { normalizeIranMobile } from '../src/shared/utils.ts';
import { broadcastToStaff } from './sse.ts';

function logNotification(params: {
  channel: 'sms' | 'bale' | 'telegram' | 'email' | 'system';
  eventType: string;
  recipient: string;
  payloadSummary: string;
  status: 'sent' | 'failed' | 'skipped' | 'simulated';
  providerResponse?: string;
}) {
  db.prepare(
    `INSERT INTO notification_logs (id, channel, event_type, recipient, payload_summary, status, provider_response, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId('nlog'),
    params.channel,
    params.eventType,
    params.recipient,
    params.payloadSummary.slice(0, 400),
    params.status,
    (params.providerResponse || '').slice(0, 600),
    new Date().toISOString()
  );
}

export async function sendMelipayamakSms(opts: {
  to: string;
  text: string;
  bodyId?: string;
  patternArgs?: string[];
  eventType: string;
  forceAttempt?: boolean;
}): Promise<{ ok: boolean; status: string; detail: string }> {
  const cfg = getRawNotificationConfig();
  const recipient = normalizeIranMobile(opts.to);
  if (!recipient) {
    return { ok: false, status: 'skipped', detail: 'شماره موبایل معتبر نیست.' };
  }

  if (!cfg.melipayamakEnabled && !opts.forceAttempt) {
    logNotification({
      channel: 'sms',
      eventType: opts.eventType,
      recipient,
      payloadSummary: opts.text,
      status: 'simulated',
      providerResponse: 'درگاه ملی‌پیامک غیرفعال است (ثبت در لاگ پیش‌نمایش).',
    });
    return { ok: true, status: 'simulated', detail: 'درگاه ملی‌پیامک غیرفعال است؛ پیام در لاگ شبیه‌سازی ثبت شد.' };
  }

  if (!cfg.melipayamakUsername || !cfg.melipayamakPassword) {
    logNotification({
      channel: 'sms',
      eventType: opts.eventType,
      recipient,
      payloadSummary: opts.text,
      status: 'failed',
      providerResponse: 'نام کاربری یا رمز عبور ملی‌پیامک تنظیم نشده است.',
    });
    return { ok: false, status: 'failed', detail: 'نام کاربری یا رمز عبور ملی‌پیامک تنظیم نشده است.' };
  }

  try {
    const cleanBodyId = opts.bodyId ? String(opts.bodyId).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).trim() : '';
    const usePattern = Boolean(cfg.melipayamakUsePattern && cleanBodyId && opts.patternArgs?.length);
    const endpoint = usePattern
      ? 'https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber'
      : 'https://rest.payamak-panel.com/api/SendSMS/SendSMS';
    const safeArgs = (opts.patternArgs || []).map((a) => String(a ?? '').replace(/;/g, '،').trim() || '-');
    const body = usePattern
      ? {
          username: cfg.melipayamakUsername,
          password: cfg.melipayamakPassword,
          text: safeArgs.join(';'),
          to: recipient,
          bodyId: Number(cleanBodyId),
        }
      : {
          username: cfg.melipayamakUsername,
          password: cfg.melipayamakPassword,
          to: recipient,
          from: cfg.melipayamakFrom,
          text: opts.text,
          isFlash: false,
        };

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const rawText = await resp.text();
    let parsed: { Value?: string | number; RetStatus?: number; StrRetStatus?: string } | null = null;
    try {
      parsed = JSON.parse(rawText) as { Value?: string | number; RetStatus?: number; StrRetStatus?: string };
    } catch {
      parsed = null;
    }

    const valStr = parsed?.Value !== undefined ? String(parsed.Value).trim() : '';
    const retStatus = parsed?.RetStatus;
    const ok = resp.ok && (parsed ? retStatus === 1 && !valStr.startsWith('-') : !rawText.includes('RetStatus":0'));

    let friendlyError = '';
    if (!ok) {
      if (valStr === '-110' || retStatus === 35) {
        friendlyError = usePattern
          ? 'خطای -110 ملی‌پیامک: به جای رمز ورود پنل باید API Key (کلید وب‌سرویس) را وارد کنید یا شناسه الگو (BodyId) و نام کاربری را بررسی نمایید.'
          : 'خطای -110 ملی‌پیامک (InvalidData): به جای رمز ورود پنل باید API Key (کلید وب‌سرویس) را وارد کنید و در صورت ارسال ساده، شماره خط ارسال‌کننده (from) باید معتبر و فعال باشد.';
      } else if (valStr === '0' || valStr === '-1' || retStatus === 0) {
        friendlyError = 'نام کاربری یا API Key ملی‌پیامک اشتباه است یا دسترسی وب‌سرویس فعال نیست.';
      } else if (valStr === '2') {
        friendlyError = 'اعتبار حساب ملی‌پیامک کافی نیست.';
      } else if (valStr === '5' || valStr === '6' || valStr === '7') {
        friendlyError = 'شماره خط ارسال‌کننده (from) یا متن/الگو مجاز نیست.';
      } else if (valStr === '-2' || valStr === '-3' || valStr === '-4') {
        friendlyError = 'کد الگوی (BodyId) واردشده در حساب ملی‌پیامک تایید نشده یا تعداد متغیرهای ارسالی با الگو مطابقت ندارد.';
      }
    }

    const detail = friendlyError ? `${friendlyError} (${rawText})` : rawText;
    logNotification({
      channel: 'sms',
      eventType: opts.eventType,
      recipient,
      payloadSummary: usePattern ? `[پترن ${cleanBodyId}] ${opts.text}` : opts.text,
      status: ok ? 'sent' : 'failed',
      providerResponse: detail,
    });
    return { ok, status: ok ? 'sent' : 'failed', detail };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logNotification({
      channel: 'sms',
      eventType: opts.eventType,
      recipient,
      payloadSummary: opts.text,
      status: 'failed',
      providerResponse: msg,
    });
    return { ok: false, status: 'failed', detail: msg };
  }
}

export async function sendMessengerMessage(
  platform: 'bale' | 'telegram',
  chatId: string,
  text: string,
  eventType: string,
  forceAttempt = false
): Promise<{ ok: boolean; status: string; detail: string }> {
  const cfg = getRawNotificationConfig();
  const enabled = platform === 'bale' ? cfg.baleEnabled : cfg.telegramEnabled;
  const token = platform === 'bale' ? cfg.baleBotToken : cfg.telegramBotToken;
  const targetChatId = chatId || (platform === 'bale' ? cfg.baleAdminChatId : cfg.telegramAdminChatId);

  if (!targetChatId) {
    return { ok: false, status: 'skipped', detail: `شناسه چت ${platform === 'bale' ? 'بله' : 'تلگرام'} تنظیم نشده است.` };
  }

  if (!enabled && !forceAttempt) {
    logNotification({
      channel: platform,
      eventType,
      recipient: targetChatId,
      payloadSummary: text,
      status: 'simulated',
      providerResponse: `ربات ${platform === 'bale' ? 'بله' : 'تلگرام'} غیرفعال است.`,
    });
    return { ok: true, status: 'simulated', detail: 'ربات غیرفعال است؛ پیام در لاگ ثبت شد.' };
  }

  if (!token) {
    logNotification({
      channel: platform,
      eventType,
      recipient: targetChatId,
      payloadSummary: text,
      status: 'failed',
      providerResponse: 'توکن ربات تنظیم نشده است.',
    });
    return { ok: false, status: 'failed', detail: 'توکن ربات تنظیم نشده است.' };
  }

  const baseUrl = platform === 'bale' ? 'https://tapi.bale.ai' : 'https://api.telegram.org';
  try {
    const resp = await fetch(`${baseUrl}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: targetChatId, text }),
      signal: AbortSignal.timeout(10_000),
    });
    const rawText = await resp.text();
    const ok = resp.ok && rawText.includes('"ok":true');
    logNotification({
      channel: platform,
      eventType,
      recipient: targetChatId,
      payloadSummary: text,
      status: ok ? 'sent' : 'failed',
      providerResponse: rawText,
    });
    return { ok, status: ok ? 'sent' : 'failed', detail: rawText };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logNotification({
      channel: platform,
      eventType,
      recipient: targetChatId,
      payloadSummary: text,
      status: 'failed',
      providerResponse: msg,
    });
    return { ok: false, status: 'failed', detail: msg };
  }
}

export async function detectBotChatIds(platform: 'bale' | 'telegram'): Promise<{
  ok: boolean;
  chats: Array<{ id: string; title: string; type: string }>;
  error?: string;
}> {
  const cfg = getRawNotificationConfig();
  const token = platform === 'bale' ? cfg.baleBotToken : cfg.telegramBotToken;
  if (!token) {
    return { ok: false, chats: [], error: 'ابتدا توکن ربات را ذخیره کنید.' };
  }
  const baseUrl = platform === 'bale' ? 'https://tapi.bale.ai' : 'https://api.telegram.org';
  try {
    const resp = await fetch(`${baseUrl}/bot${token}/getUpdates`, {
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      result?: Array<{
        message?: { chat?: { id: number | string; title?: string; username?: string; first_name?: string; type?: string } };
        channel_post?: { chat?: { id: number | string; title?: string; username?: string; first_name?: string; type?: string } };
      }>;
    };
    if (!data.ok || !Array.isArray(data.result)) {
      return { ok: false, chats: [], error: 'پاسخ نامعتبر از API ربات دریافت شد.' };
    }
    const found = new Map<string, { id: string; title: string; type: string }>();
    for (const upd of data.result) {
      const chat = upd.message?.chat || upd.channel_post?.chat;
      if (chat && chat.id !== undefined) {
        const idStr = String(chat.id);
        found.set(idStr, {
          id: idStr,
          title: chat.title || chat.first_name || chat.username || idStr,
          type: chat.type || 'chat',
        });
      }
    }
    return { ok: true, chats: Array.from(found.values()) };
  } catch (err) {
    return { ok: false, chats: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export async function sendEmailNotification(opts: {
  to: string;
  subject: string;
  text: string;
  eventType: string;
  forceAttempt?: boolean;
}): Promise<{ ok: boolean; status: string; detail: string }> {
  const cfg = getRawNotificationConfig();
  if (!opts.to || !opts.to.includes('@')) {
    return { ok: false, status: 'skipped', detail: 'آدرس ایمیل معتبر نیست.' };
  }

  if (!cfg.emailEnabled && !opts.forceAttempt) {
    logNotification({
      channel: 'email',
      eventType: opts.eventType,
      recipient: opts.to,
      payloadSummary: `${opts.subject} — ${opts.text}`,
      status: 'simulated',
      providerResponse: 'سرویس ایمیل SMTP غیرفعال است.',
    });
    return { ok: true, status: 'simulated', detail: 'ایمیل در حالت شبیه‌سازی ثبت شد.' };
  }

  if (!cfg.smtpHost || !cfg.smtpFrom) {
    logNotification({
      channel: 'email',
      eventType: opts.eventType,
      recipient: opts.to,
      payloadSummary: opts.subject,
      status: 'failed',
      providerResponse: 'تنظیمات SMTP کامل نیست.',
    });
    return { ok: false, status: 'failed', detail: 'تنظیمات SMTP کامل نیست.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
      connectionTimeout: 10_000,
    });
    const info = await transporter.sendMail({
      from: cfg.smtpFrom,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
    });
    logNotification({
      channel: 'email',
      eventType: opts.eventType,
      recipient: opts.to,
      payloadSummary: opts.subject,
      status: 'sent',
      providerResponse: info.messageId || 'OK',
    });
    return { ok: true, status: 'sent', detail: info.messageId || 'ارسال شد' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logNotification({
      channel: 'email',
      eventType: opts.eventType,
      recipient: opts.to,
      payloadSummary: opts.subject,
      status: 'failed',
      providerResponse: msg,
    });
    return { ok: false, status: 'failed', detail: msg };
  }
}

export async function notifyStaffNewTicket(ticket: {
  code: string;
  title: string;
  organizationName: string;
  priority: string;
  customerName: string;
  assignedTechId: string | null;
}) {
  const cfg = getRawNotificationConfig();
  const text = `تیکت جدید [${ticket.code}] (${ticket.priority})\nسازمان: ${ticket.organizationName || 'عمومی'}\nعنوان: ${ticket.title}\nمشتری: ${ticket.customerName}`;

  if (cfg.baleAdminChatId) {
    await sendMessengerMessage('bale', cfg.baleAdminChatId, text, 'new_ticket');
  }
  if (cfg.telegramAdminChatId) {
    await sendMessengerMessage('telegram', cfg.telegramAdminChatId, text, 'new_ticket');
  }

  // Notify admins & on-duty technicians who have SMS enabled or Bale chat ID
  const staffRows = db
    .prepare(
      `SELECT id, full_name, mobile, bale_chat_id, telegram_chat_id, sms_alerts_enabled
       FROM users WHERE role IN ('admin','technician') AND active = 1`
    )
    .all();

  for (const s of staffRows) {
    if (ticket.assignedTechId && s.id !== ticket.assignedTechId && s.bale_chat_id) continue;
    if (s.mobile && Number(s.sms_alerts_enabled) === 1 && (cfg.melipayamakEnabled || ticket.priority === 'P1')) {
      await sendMelipayamakSms({
        to: String(s.mobile),
        text: `NOC دهکده وب: تیکت ${ticket.priority} با کد ${ticket.code} (${ticket.organizationName}) ثبت شد.`,
        eventType: 'staff_ticket_alert',
      });
    }
    if (s.bale_chat_id) {
      await sendMessengerMessage('bale', String(s.bale_chat_id), text, 'staff_ticket_alert');
    }
  }
}

export async function runOverdueAndAutoCloseCheck(): Promise<{
  overdueAlertsSent: number;
  autoClosedCount: number;
  taskRemindersSent: number;
}> {
  const cfg = getRawNotificationConfig();
  const now = Date.now();
  let overdueAlertsSent = 0;
  let autoClosedCount = 0;
  let taskRemindersSent = 0;

  // 1. Overdue Unanswered Ticket Alerts (first alert after X mins, repeat every Y hours)
  const openTickets = db
    .prepare(
      `SELECT id, code, title, customer_name, organization_name, priority, status, first_response_at, created_at, overdue_alert_count, last_overdue_alert_at
       FROM tickets
       WHERE status IN ('new', 'in_progress') AND first_response_at IS NULL`
    )
    .all();

  const alertStaff = db
    .prepare(
      `SELECT id, mobile, sms_alerts_enabled FROM users
       WHERE role IN ('admin', 'technician') AND active = 1 AND sms_alerts_enabled = 1 AND mobile != ''`
    )
    .all() as Array<{ id: string; mobile: string }>;

  for (const t of openTickets) {
    const createdMs = new Date(String(t.created_at)).getTime();
    const ageMin = (now - createdMs) / 60_000;
    const count = Number(t.overdue_alert_count || 0);
    const lastAlertMs = t.last_overdue_alert_at ? new Date(String(t.last_overdue_alert_at)).getTime() : 0;
    const hoursSinceLast = lastAlertMs ? (now - lastAlertMs) / 3600_000 : Infinity;

    const shouldAlert =
      (count === 0 && ageMin >= cfg.overdueFirstAlertMinutes) ||
      (count > 0 && hoursSinceLast >= cfg.overdueRepeatHours);

    if (shouldAlert) {
      const custLabel = String(t.customer_name || t.organization_name || 'مشتری');
      const ticketCode = String(t.code);
      const msg = `هشدار تاخیر پاسخگویی (نوبت ${count + 1}): تیکت ${ticketCode} (${t.priority}) متعلق به ${custLabel} بیش از ${Math.round(ageMin)} دقیقه بی‌پاسخ مانده است.`;
      await sendMessengerMessage('bale', cfg.baleAdminChatId, msg, 'overdue_alert');
      await sendMessengerMessage('telegram', cfg.telegramAdminChatId, msg, 'overdue_alert');
      for (const st of alertStaff) {
        await sendMelipayamakSms({
          to: String(st.mobile),
          text: msg,
          bodyId: cfg.melipayamakBodyIdAlert || undefined,
          patternArgs: [custLabel, ticketCode],
          eventType: 'overdue_alert_sms',
        });
      }
      const nowIso = new Date().toISOString();
      db.prepare('UPDATE tickets SET overdue_alert_count = overdue_alert_count + 1, last_overdue_alert_at = ? WHERE id = ?').run(
        nowIso,
        String(t.id)
      );
      logNotification({
        channel: 'system',
        eventType: 'overdue_alert',
        recipient: ticketCode,
        payloadSummary: msg,
        status: 'sent',
      });
      broadcastToStaff('alert:overdue', { ticketId: t.id, code: ticketCode, message: msg });
      overdueAlertsSent++;
    }
  }

  // 2. Auto-close answered tickets after 72 hours (configurable) of no customer reply
  const answeredTickets = db
    .prepare(
      `SELECT id, code, title, last_staff_reply_at, updated_at
       FROM tickets
       WHERE status = 'answered'`
    )
    .all();

  for (const t of answeredTickets) {
    const refIso = String(t.last_staff_reply_at || t.updated_at);
    const idleHours = (now - new Date(refIso).getTime()) / 3600_000;
    if (idleHours >= cfg.autoCloseAnsweredHours) {
      const nowIso = new Date().toISOString();
      db.prepare(`UPDATE tickets SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?`).run(
        nowIso,
        nowIso,
        String(t.id)
      );
      db.prepare(
        `INSERT INTO ticket_messages (id, ticket_id, sender_name, sender_role, body, is_internal, is_technical_note, root_cause, cli_commands, created_at)
         VALUES (?, ?, 'سامانه هوشمند NOC', 'system', ?, 0, 0, '', '', ?)`
      ).run(
        newId('msg'),
        String(t.id),
        `این تیکت پس از ${cfg.autoCloseAnsweredHours} ساعت عدم دریافت پاسخ جدید از سمت مشتری به‌صورت خودکار بسته شد.`,
        nowIso
      );
      logNotification({
        channel: 'system',
        eventType: 'auto_close',
        recipient: String(t.code),
        payloadSummary: `بسته‌شدن خودکار تیکت ${t.code} پس از ${cfg.autoCloseAnsweredHours} ساعت`,
        status: 'sent',
      });
      broadcastToStaff('ticket:updated', { id: t.id, status: 'closed' });
      autoClosedCount++;
    }
  }

  // 3. Recurring Task Reminders
  const reminderTasks = db
    .prepare(
      `SELECT t.*, u.mobile AS tech_mobile, u.bale_chat_id AS tech_bale
       FROM tech_tasks t
       LEFT JOIN users u ON u.id = t.assigned_tech_id
       WHERE t.status != 'done' AND t.reminder_enabled = 1`
    )
    .all();

  for (const tk of reminderTasks) {
    const intervalHrs = Math.max(1, Number(tk.reminder_interval_hours || 3));
    const lastMs = tk.last_reminded_at ? new Date(String(tk.last_reminded_at)).getTime() : new Date(String(tk.created_at)).getTime();
    if ((now - lastMs) / 3600_000 >= intervalHrs) {
      await sendTaskReminder(String(tk.id));
      taskRemindersSent++;
    }
  }

  return { overdueAlertsSent, autoClosedCount, taskRemindersSent };
}

export async function sendTaskReminder(taskId: string): Promise<{ ok: boolean; detail: string }> {
  const tk = db
    .prepare(
      `SELECT t.*, u.mobile AS tech_mobile, u.bale_chat_id AS tech_bale
       FROM tech_tasks t
       LEFT JOIN users u ON u.id = t.assigned_tech_id
       WHERE t.id = ?`
    )
    .get(taskId);
  if (!tk) return { ok: false, detail: 'وظیفه یافت نشد.' };

  const cfg = getRawNotificationConfig();
  const text = `یادآور وظیفه NOC: ${tk.title}\nاولویت: ${tk.priority}\nسازمان: ${tk.organization_name || 'عمومی'}${tk.ticket_code ? ` · تیکت: ${tk.ticket_code}` : ''}`;
  const channel = String(tk.reminder_channel || 'bale');

  if ((channel === 'sms' || channel === 'both') && tk.tech_mobile) {
    const techName = String(tk.assigned_tech_name || 'همکار');
    const taskTitle = String(tk.title || 'وظیفه NOC');
    const taskDesc = String(tk.description || `${tk.organization_name || 'عمومی'} (${tk.priority})`).slice(0, 140);
    await sendMelipayamakSms({
      to: String(tk.tech_mobile),
      text,
      bodyId: cfg.melipayamakBodyIdTask || undefined,
      patternArgs: [techName, taskTitle, taskDesc],
      eventType: 'task_reminder',
    });
  }
  if (channel === 'bale' || channel === 'both') {
    await sendMessengerMessage('bale', String(tk.tech_bale || cfg.baleAdminChatId), text, 'task_reminder');
  }
  if (!tk.tech_mobile && !tk.tech_bale && !cfg.baleAdminChatId) {
    logNotification({
      channel: 'system',
      eventType: 'task_reminder',
      recipient: String(tk.assigned_tech_name || 'کارشناس'),
      payloadSummary: text,
      status: 'simulated',
      providerResponse: 'یادآور وظیفه ثبت شد (موبایل یا چت‌آیدی بله تنظیم نشده است).',
    });
  }

  db.prepare('UPDATE tech_tasks SET last_reminded_at = ?, updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    new Date().toISOString(),
    taskId
  );
  return { ok: true, detail: 'یادآور وظیفه ارسال شد.' };
}

let schedulerTimer: NodeJS.Timeout | null = null;
export function startBackgroundScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    runOverdueAndAutoCloseCheck().catch((err) => {
      console.error('Scheduler error:', err);
    });
  }, 5 * 60_000); // Every 5 minutes
}
