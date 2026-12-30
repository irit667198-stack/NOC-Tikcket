import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bell,
  Building2,
  Check,
  Copy,
  DatabaseBackup,
  Download,
  Globe,
  KeyRound,
  Palette,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import type {
  BrandingSettings,
  DomainSettings,
  MigrationPreview,
  MigrationResult,
  NotificationLog,
  NotificationSettings,
  Organization,
  ShiftStatus,
  SlaTier,
  User,
  UserRole,
} from '../shared/types';
import {
  formatPersianDate,
  getSlaLabel,
  ROLE_LABELS,
  SHIFT_STATUS_LABELS,
  SLA_TIERS,
} from '../shared/utils';

type AdminTab = 'orgs' | 'users' | 'branding' | 'notifications' | 'deploy' | 'migration';

interface Props {
  organizations: Organization[];
  users: User[];
  branding: BrandingSettings;
  onRefreshOrgs: () => void;
  onRefreshUsers: () => void;
  onBrandingUpdated: (b: BrandingSettings) => void;
  onDataImported: () => void;
  onFactoryResetComplete: (mode: 'operational' | 'full') => void;
}

export const AdminSettingsView: React.FC<Props> = ({
  organizations,
  users,
  branding,
  onRefreshOrgs,
  onRefreshUsers,
  onBrandingUpdated,
  onDataImported,
  onFactoryResetComplete,
}) => {
  const [tab, setTab] = useState<AdminTab>('orgs');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Organizations form
  const [orgEditingId, setOrgEditingId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [orgSlaTier, setOrgSlaTier] = useState<SlaTier>('silver');
  const [orgRespMin, setOrgRespMin] = useState(60);
  const [orgResHrs, setOrgResHrs] = useState(12);
  const [orgPhone, setOrgPhone] = useState('');
  const [orgContact, setOrgContact] = useState('');

  // Users form (create + edit)
  const [userEditingId, setUserEditingId] = useState<string | null>(null);
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userMobile, setUserMobile] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [userRole, setUserRole] = useState<UserRole>('technician');
  const [userOrgId, setUserOrgId] = useState('');
  const [userSpecialty, setUserSpecialty] = useState('');
  const [userShift, setUserShift] = useState<ShiftStatus>('on_duty');
  const [userBale, setUserBale] = useState('');
  const [userTelegram, setUserTelegram] = useState('');
  const [userSmsAlerts, setUserSmsAlerts] = useState(true);
  const [userActive, setUserActive] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // Instant admin password reset modal state (works without SMS or email)
  const [pwdResetUser, setPwdResetUser] = useState<User | null>(null);
  const [pwdResetValue, setPwdResetValue] = useState('');
  const [pwdResetSendSms, setPwdResetSendSms] = useState(false);
  const [pwdResetCopied, setPwdResetCopied] = useState(false);
  const [pwdResetSubmitting, setPwdResetSubmitting] = useState(false);
  const [pwdResetError, setPwdResetError] = useState('');

  // Branding state
  const [brandDraft, setBrandDraft] = useState<BrandingSettings>(branding);

  // Notifications state
  const [notif, setNotif] = useState<NotificationSettings | null>(null);
  const [notifLogs, setNotifLogs] = useState<NotificationLog[]>([]);
  const [secretInputs, setSecretInputs] = useState({
    melipayamakPassword: '',
    baleBotToken: '',
    telegramBotToken: '',
    smtpPass: '',
  });
  const [detectedChats, setDetectedChats] = useState<Array<{ id: string; title: string; type: string }>>([]);
  const [testChannel, setTestChannel] = useState<'sms' | 'bale' | 'telegram' | 'email'>('sms');
  const [testSmsPattern, setTestSmsPattern] = useState<'ticket' | 'reply' | 'alert' | 'task' | 'plain'>('ticket');
  const [testRecipient, setTestRecipient] = useState('');

  // Migration state
  const [migPayload, setMigPayload] = useState<Record<string, unknown> | null>(null);
  const [migPreview, setMigPreview] = useState<MigrationPreview | null>(null);
  const [migResult, setMigResult] = useState<MigrationResult | null>(null);

  // Factory reset state
  const [resetMode, setResetMode] = useState<'operational' | 'full'>('operational');
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetPhrase, setResetPhrase] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetModalError, setResetModalError] = useState('');

  // Domain & SSL state
  const [domainDraft, setDomainDraft] = useState<DomainSettings>({
    domain: '',
    sslEmail: '',
    sslEnabled: true,
    httpPort: 80,
    httpsPort: 443,
  });
  const [domainCommand, setDomainCommand] = useState('');
  const [domainEmailWarning, setDomainEmailWarning] = useState<string | null>(null);
  const [domainDnsResult, setDomainDnsResult] = useState<{ ok: boolean; addresses: string[]; error?: string; isIp?: boolean } | null>(null);
  const [domainChecking, setDomainChecking] = useState(false);
  const [domainSaving, setDomainSaving] = useState(false);
  const [domainCopied, setDomainCopied] = useState(false);

  useEffect(() => {
    setBrandDraft(branding);
  }, [branding]);

  useEffect(() => {
    if (tab === 'notifications') {
      void loadNotifData();
    } else if (tab === 'deploy') {
      void loadDomainSettings();
    }
  }, [tab]);

  const loadDomainSettings = async () => {
    try {
      const res = await apiRequest<{
        settings: DomainSettings;
        command: string;
        emailWarning: string | null;
      }>('/api/settings/domain');
      setDomainDraft(res.settings);
      setDomainCommand(res.command);
      setDomainEmailWarning(res.emailWarning);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت تنظیمات دامنه');
    }
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setDomainSaving(true);
    try {
      const res = await apiRequest<{
        settings: DomainSettings;
        command: string;
        emailWarning: string | null;
      }>('/api/settings/domain', {
        method: 'PUT',
        body: JSON.stringify(domainDraft),
      });
      setDomainDraft(res.settings);
      setDomainCommand(res.command);
      setDomainEmailWarning(res.emailWarning);
      setNotice('تنظیمات دامنه و SSL ذخیره شد. اکنون دستور زیر را روی سرور اوبونتو اجرا کنید تا گواهی SSL صادر و Nginx تنظیم شود.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات دامنه');
    } finally {
      setDomainSaving(false);
    }
  };

  const handleCheckDomainDns = async () => {
    resetMessages();
    setDomainDnsResult(null);
    setDomainChecking(true);
    try {
      const res = await apiRequest<{ ok: boolean; addresses: string[]; error?: string; isIp?: boolean }>(
        '/api/settings/domain/check',
        { method: 'POST', body: JSON.stringify({ domain: domainDraft.domain }) }
      );
      setDomainDnsResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بررسی DNS');
    } finally {
      setDomainChecking(false);
    }
  };

  const handleCopyDomainCommand = async () => {
    if (!domainCommand) return;
    try {
      await navigator.clipboard.writeText(domainCommand);
      setDomainCopied(true);
      setTimeout(() => setDomainCopied(false), 2000);
    } catch {
      setError('کپی خودکار انجام نشد؛ لطفاً متن دستور را انتخاب و کپی کنید.');
    }
  };

  const loadNotifData = async () => {
    try {
      const [s, l] = await Promise.all([
        apiRequest<{ settings: NotificationSettings }>('/api/settings/notifications'),
        apiRequest<{ logs: NotificationLog[] }>('/api/notifications/logs'),
      ]);
      setNotif(s.settings);
      setNotifLogs(l.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت تنظیمات اعلان');
    }
  };

  const resetMessages = () => {
    setNotice('');
    setError('');
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    try {
      const body = {
        name: orgName,
        code: orgCode,
        slaTier: orgSlaTier,
        slaResponseMinutes: orgRespMin,
        slaResolveHours: orgResHrs,
        phone: orgPhone,
        contactPerson: orgContact,
      };
      if (orgEditingId) {
        await apiRequest(`/api/organizations/${orgEditingId}`, { method: 'PUT', body: JSON.stringify(body) });
        setNotice('سازمان با موفقیت ویرایش و نام آن در تمام تیکت‌ها همگام‌سازی شد.');
      } else {
        await apiRequest('/api/organizations', { method: 'POST', body: JSON.stringify(body) });
        setNotice('سازمان جدید ثبت شد.');
      }
      setOrgEditingId(null);
      setOrgName(''); setOrgCode(''); setOrgPhone(''); setOrgContact('');
      onRefreshOrgs();
      onDataImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره سازمان');
    }
  };

  const handleEditOrg = (o: Organization) => {
    setOrgEditingId(o.id);
    setOrgName(o.name);
    setOrgCode(o.code);
    setOrgSlaTier(o.slaTier);
    setOrgRespMin(o.slaResponseMinutes);
    setOrgResHrs(o.slaResolveHours);
    setOrgPhone(o.phone);
    setOrgContact(o.contactPerson);
  };

  const resetUserForm = () => {
    setUserEditingId(null);
    setUserName('');
    setUserEmail('');
    setUserMobile('');
    setUserPassword('');
    setUserRole('technician');
    setUserOrgId('');
    setUserSpecialty('');
    setUserShift('on_duty');
    setUserBale('');
    setUserTelegram('');
    setUserSmsAlerts(true);
    setUserActive(true);
  };

  const handleEditUser = (u: User) => {
    resetMessages();
    setUserEditingId(u.id);
    setUserName(u.fullName);
    setUserEmail(u.email || '');
    setUserMobile(u.mobile || '');
    setUserPassword('');
    setUserRole(u.role);
    setUserOrgId(u.organizationId || '');
    setUserSpecialty(u.specialty || '');
    setUserShift(u.shiftStatus || 'on_duty');
    setUserBale(u.baleChatId || '');
    setUserTelegram(u.telegramChatId || '');
    setUserSmsAlerts(u.smsAlertsEnabled !== false);
    setUserActive(u.active !== false);
  };

  const handleDeleteUser = async (id: string) => {
    resetMessages();
    try {
      await apiRequest(`/api/users/${id}`, { method: 'DELETE' });
      setConfirmDeleteUserId(null);
      if (userEditingId === id) resetUserForm();
      setNotice('حساب کاربری با موفقیت حذف شد.');
      onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف کاربر');
    }
  };

  const generateTempPassword = (): string => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(10);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => chars[b % chars.length]).join('');
  };

  const openPwdResetModal = (u: User) => {
    resetMessages();
    setPwdResetUser(u);
    setPwdResetValue(generateTempPassword());
    setPwdResetSendSms(false);
    setPwdResetCopied(false);
    setPwdResetError('');
  };

  const handleCopyTempPassword = async () => {
    if (!pwdResetValue) return;
    try {
      await navigator.clipboard.writeText(pwdResetValue);
      setPwdResetCopied(true);
      window.setTimeout(() => setPwdResetCopied(false), 2000);
    } catch {
      setPwdResetError('کپی خودکار انجام نشد؛ لطفاً رمز را به‌صورت دستی انتخاب و کپی کنید.');
    }
  };

  const handleSubmitPwdReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdResetUser) return;
    setPwdResetError('');
    if (pwdResetValue.length < 4) {
      setPwdResetError('رمز عبور جدید باید حداقل ۴ کاراکتر باشد.');
      return;
    }
    setPwdResetSubmitting(true);
    try {
      const shouldSms = pwdResetSendSms && Boolean(pwdResetUser.mobile);
      const res = await apiRequest<{ ok: boolean; smsSent: boolean; smsDetail: string }>(
        `/api/users/${pwdResetUser.id}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({
            newPassword: pwdResetValue,
            sendSms: shouldSms,
          }),
        }
      );
      const smsMsg = shouldSms
        ? res.smsSent
          ? ' و با پیامک ارسال شد.'
          : ` اما ارسال پیامک انجام نشد (${res.smsDetail || 'خطای درگاه'})؛ رمز را دستی ارسال کنید.`
        : '. می‌توانید رمز را کپی کرده و مستقیماً در اختیار کاربر بگذارید.';
      setNotice(`رمز عبور موقت برای «${pwdResetUser.fullName}» ثبت شد${smsMsg}`);
      setPwdResetUser(null);
      setPwdResetValue('');
      onRefreshUsers();
    } catch (err) {
      setPwdResetError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور کاربر');
    } finally {
      setPwdResetSubmitting(false);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    try {
      const payload: Record<string, unknown> = {
        fullName: userName,
        email: userEmail,
        mobile: userMobile,
        role: userRole,
        organizationId: userRole === 'customer' ? (userOrgId || null) : (userOrgId || null),
        specialty: userSpecialty,
        shiftStatus: userShift,
        baleChatId: userBale,
        telegramChatId: userTelegram,
        smsAlertsEnabled: userSmsAlerts,
        active: userActive,
      };
      if (userPassword.trim().length > 0) {
        if (userPassword.trim().length < 4) {
          setError('رمز عبور باید حداقل ۴ کاراکتر باشد.');
          return;
        }
        payload.password = userPassword.trim();
      }
      if (userEditingId) {
        await apiRequest(`/api/users/${userEditingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice('اطلاعات کاربر با موفقیت به‌روزرسانی شد.');
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice('کاربر جدید با موفقیت ثبت شد.');
      }
      resetUserForm();
      onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات کاربر');
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    try {
      const res = await apiRequest<{ branding: BrandingSettings }>('/api/settings/branding', {
        method: 'PUT',
        body: JSON.stringify(brandDraft),
      });
      onBrandingUpdated(res.branding);
      setNotice('تنظیمات ظاهر و برندینگ سامانه ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات ظاهر');
    }
  };

  const handleSaveNotif = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notif) return;
    resetMessages();
    try {
      const res = await apiRequest<{ settings: NotificationSettings }>('/api/settings/notifications', {
        method: 'PUT',
        body: JSON.stringify({
          ...notif,
          ...(secretInputs.melipayamakPassword ? { melipayamakPassword: secretInputs.melipayamakPassword } : {}),
          ...(secretInputs.baleBotToken ? { baleBotToken: secretInputs.baleBotToken } : {}),
          ...(secretInputs.telegramBotToken ? { telegramBotToken: secretInputs.telegramBotToken } : {}),
          ...(secretInputs.smtpPass ? { smtpPass: secretInputs.smtpPass } : {}),
        }),
      });
      setNotif(res.settings);
      setSecretInputs({ melipayamakPassword: '', baleBotToken: '', telegramBotToken: '', smtpPass: '' });
      setNotice('تنظیمات درگاه‌های اعلان، چت آنلاین و زمان‌بند SLA ذخیره شد.');
      void loadNotifData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات اعلان');
    }
  };

  const handleDetectChatId = async (platform: 'bale' | 'telegram') => {
    resetMessages();
    const res = await apiRequest<{ ok: boolean; chats: Array<{ id: string; title: string; type: string }>; error?: string }>(
      '/api/notifications/detect-chat-id',
      { method: 'POST', body: JSON.stringify({ platform }) }
    );
    if (res.ok) {
      setDetectedChats(res.chats);
      setNotice(`${res.chats.length} شناسه چت از ${platform === 'bale' ? 'بله' : 'تلگرام'} شناسایی شد.`);
    } else {
      setError(res.error || 'خطا در دریافت getUpdates');
    }
  };

  const handleTestSend = async () => {
    resetMessages();
    const res = await apiRequest<{ ok: boolean; detail: string }>('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify({
        channel: testChannel,
        recipient: testRecipient,
        ...(testChannel === 'sms' ? { patternType: testSmsPattern } : {}),
      }),
    });
    if (res.ok) setNotice(`نتیجه ارسال تست (${testChannel}): ${res.detail}`);
    else setError(`خطای ارسال تست: ${res.detail}`);
    void loadNotifData();
  };

  const handleRunScheduler = async () => {
    resetMessages();
    const res = await apiRequest<{ ok: boolean; stats: { overdueAlertsSent: number; autoClosedCount: number; taskRemindersSent: number } }>(
      '/api/notifications/run-scheduler',
      { method: 'POST' }
    );
    setNotice(
      `بررسی زمان‌بند اجرا شد — هشدار تاخیر: ${res.stats.overdueAlertsSent} · بسته‌شدن خودکار ۷۲ ساعته: ${res.stats.autoClosedCount} · یادآور وظایف: ${res.stats.taskRemindersSent}`
    );
    void loadNotifData();
    onDataImported();
  };

  const handleMigrationFile = async (file: File | undefined) => {
    if (!file) return;
    resetMessages();
    setMigResult(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      setMigPayload(parsed);
      const res = await apiRequest<{ preview: MigrationPreview }>('/api/admin/migration/preview', {
        method: 'POST',
        body: JSON.stringify({ payload: parsed }),
      });
      setMigPreview(res.preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فایل JSON معتبر نیست.');
    }
  };

  const handleRunMigrationImport = async () => {
    if (!migPayload) return;
    resetMessages();
    try {
      const res = await apiRequest<{ result: MigrationResult }>('/api/admin/migration/import', {
        method: 'POST',
        body: JSON.stringify({ payload: migPayload }),
      });
      setMigResult(res.result);
      setNotice('فرآیند انتقال تراکنشی و بدون تکرار با موفقیت انجام شد.');
      onDataImported();
      onRefreshOrgs();
      onRefreshUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ایمپورت داده‌ها');
    }
  };

  const handleConfirmFactoryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetModalError('');
    const phrase = resetPhrase.trim().replace(/\s+/g, ' ');
    if (phrase !== 'خام کردن' && phrase.toUpperCase() !== 'RESET') {
      setResetModalError('لطفاً عبارت «خام کردن» یا RESET را دقیقاً تایپ کنید.');
      return;
    }
    if (!resetPassword) {
      setResetModalError('وارد کردن رمز عبور مدیر کل الزامی است.');
      return;
    }
    setResetSubmitting(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        mode: 'operational' | 'full';
        backupFileName: string;
        deletedUploadFiles: number;
      }>('/api/admin/factory-reset', {
        method: 'POST',
        body: JSON.stringify({
          mode: resetMode,
          adminPassword: resetPassword,
          confirmationText: phrase,
        }),
      });
      setResetModalOpen(false);
      setResetPassword('');
      setResetPhrase('');
      if (res.mode === 'operational') {
        setNotice(
          `سامانه با موفقیت خام شد (بکاپ خودکار قبل از بازنشانی: ${res.backupFileName} · ${res.deletedUploadFiles} فایل پیوست پاک شد).`
        );
      }
      onFactoryResetComplete(res.mode);
    } catch (err) {
      setResetModalError(err instanceof Error ? err.message : 'خطا در اجرای خام‌سازی سامانه.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'orgs', label: 'سازمان‌ها و SLA', icon: <Building2 className="h-4 w-4" /> },
    { id: 'users', label: 'مشتریان و کارشناسان', icon: <Users className="h-4 w-4" /> },
    { id: 'branding', label: 'ظاهر و برندینگ', icon: <Palette className="h-4 w-4" /> },
    { id: 'notifications', label: 'اعلان‌ها و چت آنلاین', icon: <Bell className="h-4 w-4" /> },
    { id: 'deploy', label: 'دامنه، SSL، استقرار و بکاپ', icon: <Globe className="h-4 w-4" /> },
    { id: 'migration', label: 'مهاجرت از وردپرس', icon: <Archive className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-5">
      {/* Admin Console Sub-Nav */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 glass-surface p-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setTab(t.id); resetMessages(); }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap ${
              tab === t.id ? 'bg-[#0F4C81] text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* TAB: ORGANIZATIONS */}
      {tab === 'orgs' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form onSubmit={(e) => void handleSaveOrg(e)} className="rounded-xl border border-slate-200/80 glass-surface p-5 space-y-3 lg:col-span-4">
            <h3 className="text-sm font-bold text-slate-900">{orgEditingId ? 'ویرایش سازمان' : 'افزودن سازمان طرف قرارداد'}</h3>
            <input required value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="نام سازمان یا شرکت" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <input value={orgCode} onChange={(e) => setOrgCode(e.target.value)} placeholder="کد اختصاری (ARIA)" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs ltr-inline" />
              <select
                value={orgSlaTier}
                onChange={(e) => {
                  const tier = e.target.value as SlaTier;
                  setOrgSlaTier(tier);
                  const meta = SLA_TIERS.find((s) => s.value === tier);
                  if (meta) { setOrgRespMin(meta.defaultResponseMinutes); setOrgResHrs(meta.defaultResolveHours); }
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                {SLA_TIERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">مهلت پاسخ (دقیقه)</label>
                <input type="number" min={5} value={orgRespMin} onChange={(e) => setOrgRespMin(Number(e.target.value) || 60)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">مهلت حل (ساعت)</label>
                <input type="number" min={1} value={orgResHrs} onChange={(e) => setOrgResHrs(Number(e.target.value) || 12)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
              </div>
            </div>
            <input value={orgPhone} onChange={(e) => setOrgPhone(e.target.value)} placeholder="شماره تماس" dir="ltr" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
            <input value={orgContact} onChange={(e) => setOrgContact(e.target.value)} placeholder="نام رابط فنی" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
            <div className="flex gap-2">
              <button type="submit" className="flex-1 rounded-lg bg-[#0F4C81] py-2 text-xs font-semibold text-white">{orgEditingId ? 'ذخیره تغییرات' : 'افزودن سازمان'}</button>
              {orgEditingId && (
                <button type="button" onClick={() => { setOrgEditingId(null); setOrgName(''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs">لغو</button>
              )}
            </div>
          </form>

          <div className="overflow-hidden rounded-xl border border-slate-200/80 glass-surface lg:col-span-8">
            <div className="divide-y divide-slate-200/70">
              {organizations.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {o.name} {o.code && <span className="font-mono text-xs font-normal text-slate-400 ltr-inline">({o.code})</span>}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      SLA: {getSlaLabel(o.slaTier)} · پاسخ: <span className="font-mono">{o.slaResponseMinutes}</span> دقیقه · تیکت‌ها: <span className="font-mono">{o.ticketCount || 0}</span> · تماس: <span className="font-mono ltr-inline">{o.phone || '—'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => handleEditOrg(o)} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">ویرایش</button>
                    <button
                      type="button"
                      onClick={() => void apiRequest(`/api/organizations/${o.id}`, { method: 'DELETE' }).then(() => onRefreshOrgs())}
                      className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-400 hover:text-rose-700"
                      aria-label={`حذف ${o.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: USERS & SHIFT TECHNICIANS */}
      {tab === 'users' && (() => {
        const q = userSearch.trim().toLowerCase();
        const filteredUsers = users.filter((u) => {
          if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
          if (!q) return true;
          return (
            u.fullName.toLowerCase().includes(q) ||
            (u.email || '').toLowerCase().includes(q) ||
            (u.mobile || '').toLowerCase().includes(q) ||
            (u.organizationName || '').toLowerCase().includes(q) ||
            (u.specialty || '').toLowerCase().includes(q)
          );
        });
        return (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form onSubmit={(e) => void handleSaveUser(e)} className={`rounded-xl border glass-surface p-5 space-y-3 lg:col-span-4 ${userEditingId ? 'border-[#0F4C81] ring-1 ring-[#0F4C81]/20' : 'border-slate-200/80'}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  {userEditingId ? <Pencil className="h-4 w-4 text-[#0F4C81]" /> : <Plus className="h-4 w-4 text-[#0F4C81]" />}
                  {userEditingId ? 'ویرایش اطلاعات کاربر' : 'افزودن کاربر یا کارشناس شیفت'}
                </h3>
                {userEditingId && (
                  <button type="button" onClick={resetUserForm} className="text-[11px] font-medium text-slate-500 hover:text-slate-800">انصراف</button>
                )}
              </div>
              <input required value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="نام و نام خانوادگی" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <select value={userRole} onChange={(e) => setUserRole(e.target.value as UserRole)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                  <option value="technician">کارشناس فنی</option>
                  <option value="customer">مشتری</option>
                  <option value="admin">مدیر شبکه</option>
                </select>
                <select value={userShift} onChange={(e) => setUserShift(e.target.value as ShiftStatus)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                  <option value="on_duty">در شیفت فعال</option>
                  <option value="standby">آماده‌باش</option>
                  <option value="off_duty">خارج از شیفت</option>
                </select>
              </div>
              <input dir="ltr" value={userMobile} onChange={(e) => setUserMobile(e.target.value)} placeholder="09123456789" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
              <input dir="ltr" type="email" value={userEmail} onChange={(e) => setUserEmail(e.target.value)} placeholder="email@domain.ir" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
              <input
                type="password"
                value={userPassword}
                onChange={(e) => setUserPassword(e.target.value)}
                placeholder={userEditingId ? 'رمز عبور جدید (خالی بگذارید تا تغییر نکند)' : 'رمز عبور ورود (حداقل ۴ کاراکتر)'}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              {userEditingId && userPassword.trim().length > 0 && (
                <p className="text-[11px] leading-5 text-sky-800">
                  با ذخیره رمز جدید، کاربر در اولین ورود ملزم به انتخاب رمز عبور شخصی خواهد شد.
                </p>
              )}
              {userRole === 'customer' ? (
                <select value={userOrgId} onChange={(e) => setUserOrgId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                  <option value="">بدون سازمان / انتخاب سازمان...</option>
                  {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              ) : (
                <input value={userSpecialty} onChange={(e) => setUserSpecialty(e.target.value)} placeholder="تخصص (سیسکو، میکروتیک، فایروال...)" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              )}
              <div className="grid grid-cols-2 gap-2">
                <input dir="ltr" value={userBale} onChange={(e) => setUserBale(e.target.value)} placeholder="Bale Chat ID" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                <input dir="ltr" value={userTelegram} onChange={(e) => setUserTelegram(e.target.value)} placeholder="Telegram ID" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={userActive} onChange={(e) => setUserActive(e.target.checked)} />
                  حساب فعال
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={userSmsAlerts} onChange={(e) => setUserSmsAlerts(e.target.checked)} />
                  اعلان پیامکی
                </label>
              </div>
              <div className="flex gap-2">
                <button type="submit" className="flex-1 rounded-lg bg-[#0F4C81] py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]">
                  {userEditingId ? 'ذخیره تغییرات کاربر' : 'ثبت کاربر'}
                </button>
                {userEditingId && (
                  <button type="button" onClick={resetUserForm} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    لغو
                  </button>
                )}
              </div>
            </form>

            <div className="rounded-xl border border-slate-200/80 glass-surface lg:col-span-8 flex flex-col">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
                <div className="relative flex-1 min-w-44">
                  <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="جستجوی نام، موبایل، ایمیل یا سازمان..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-3 text-xs"
                  />
                </div>
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as 'all' | UserRole)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="all">همه نقش‌ها ({users.length})</option>
                  <option value="admin">مدیر شبکه</option>
                  <option value="technician">کارشناس فنی</option>
                  <option value="customer">مشتری</option>
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-3">نام / ایمیل</th>
                      <th className="px-3 py-3">نقش</th>
                      <th className="px-3 py-3">موبایل</th>
                      <th className="px-3 py-3">سازمان / تخصص</th>
                      <th className="px-3 py-3">وضعیت</th>
                      <th className="px-3 py-3 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className={`hover:bg-sky-50/30 ${userEditingId === u.id ? 'bg-sky-50/70' : ''} ${u.active === false ? 'opacity-60' : ''}`}>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">{u.fullName}</span>
                            {u.hasPassword === false && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                بدون رمز
                              </span>
                            )}
                            {u.mustChangePassword && (
                              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                                الزام تغییر رمز
                              </span>
                            )}
                          </div>
                          {u.email && <div className="font-mono text-[11px] text-slate-500 ltr-inline">{u.email}</div>}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{ROLE_LABELS[u.role]}</td>
                        <td className="px-3 py-2.5 font-mono tabular-nums ltr-inline text-slate-700">{u.mobile || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-600">{u.organizationName || u.specialty || '—'}</td>
                        <td className="px-3 py-2.5 text-[11px]">
                          {u.active === false ? (
                            <span className="font-semibold text-rose-700">غیرفعال</span>
                          ) : u.role === 'customer' ? (
                            <span className="text-emerald-700">فعال</span>
                          ) : (
                            <span className="text-slate-600">{SHIFT_STATUS_LABELS[u.shiftStatus]}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPwdResetModal(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                              title="تنظیم یا ریست رمز عبور بدون نیاز به ایمیل"
                            >
                              <KeyRound className="h-3 w-3" />
                              رمز
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditUser(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F4C81] hover:bg-sky-50"
                            >
                              <Pencil className="h-3 w-3" />
                              ویرایش
                            </button>
                            {confirmDeleteUserId === u.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteUser(u.id)}
                                  className="rounded-md bg-rose-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
                                >
                                  تایید حذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(null)}
                                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                                >
                                  لغو
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(u.id)}
                                className="rounded-md border border-slate-200 bg-white p-1 text-slate-400 hover:text-rose-700"
                                aria-label={`حذف ${u.fullName}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                          کاربری با این فیلتر یافت نشد.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB: BRANDING */}
      {tab === 'branding' && (
        <form onSubmit={(e) => void handleSaveBranding(e)} className="max-w-2xl rounded-xl border border-slate-200/80 glass-surface p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900">تنظیمات ظاهر، برندینگ و فوتر</h3>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">نام سامانه</label>
            <input required value={brandDraft.siteName} onChange={(e) => setBrandDraft({ ...brandDraft, siteName: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">زیرعنوان تخصصی</label>
            <input value={brandDraft.subtitle} onChange={(e) => setBrandDraft({ ...brandDraft, subtitle: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">آدرس لوگو</label>
            <input dir="ltr" value={brandDraft.logoUrl} onChange={(e) => setBrandDraft({ ...brandDraft, logoUrl: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">شماره تماس اضطراری ۲۴/۷</label>
              <input dir="ltr" value={brandDraft.emergencyPhone} onChange={(e) => setBrandDraft({ ...brandDraft, emergencyPhone: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">ساعات پاسخگویی</label>
              <input value={brandDraft.supportHours} onChange={(e) => setBrandDraft({ ...brandDraft, supportHours: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">متن فوتر</label>
            <input value={brandDraft.footerNote} onChange={(e) => setBrandDraft({ ...brandDraft, footerNote: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm" />
          </div>
          <button type="submit" className="rounded-lg bg-[#0F4C81] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3d68]">ذخیره تنظیمات ظاهر</button>
        </form>
      )}

      {/* TAB: NOTIFICATIONS & LIVE CHAT */}
      {tab === 'notifications' && notif && (
        <div className="space-y-6">
          <form onSubmit={(e) => void handleSaveNotif(e)} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Melipayamak */}
            <section className="rounded-xl border border-slate-200/80 glass-surface p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">درگاه پیامک ملی‌پیامک (پترن و متنی)</h3>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={notif.melipayamakEnabled} onChange={(e) => setNotif({ ...notif, melipayamakEnabled: e.target.checked })} />
                  فعال
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input dir="ltr" value={notif.melipayamakUsername} onChange={(e) => setNotif({ ...notif, melipayamakUsername: e.target.value })} placeholder="Username" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                <input dir="ltr" type="password" value={secretInputs.melipayamakPassword} onChange={(e) => setSecretInputs({ ...secretInputs, melipayamakPassword: e.target.value })} placeholder={notif.melipayamakPasswordSet ? 'کلید API / رمز ذخیره شده است' : 'API Key یا رمز وب‌سرویس (نه رمز ورود)'} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
              </div>
              <p className="text-[11px] leading-5 text-amber-800">
                نکته مهم: در ملی‌پیامک، فیلد رمز را با <strong>API Key (کلید وب‌سرویس)</strong> از پنل ملی‌پیامک پر کنید تا خطای <code className="font-mono ltr-inline">-110</code> نگیرید.
              </p>
              <input dir="ltr" value={notif.melipayamakFrom} onChange={(e) => setNotif({ ...notif, melipayamakFrom: e.target.value })} placeholder="شماره خط ارسال‌کننده (مثال: 5000...)" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={notif.melipayamakUsePattern} onChange={(e) => setNotif({ ...notif, melipayamakUsePattern: e.target.checked })} />
                استفاده از پترن خدماتی BaseServiceNumber (عبور از بلک‌لیست)
              </label>
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                <div className="text-[11px] font-bold text-slate-800">کد الگوهای تاییدشده ملی‌پیامک (BodyId)</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      ثبت تیکت جدید <span className="text-slate-400">({'{0}'} نام، {'{1}'} کد)</span>
                    </label>
                    <input dir="ltr" value={notif.melipayamakBodyIdTicket} onChange={(e) => setNotif({ ...notif, melipayamakBodyIdTicket: e.target.value })} placeholder="مثال: 544800" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      پاسخ کارشناس <span className="text-slate-400">({'{0}'} نام، {'{1}'} کد)</span>
                    </label>
                    <input dir="ltr" value={notif.melipayamakBodyIdReply} onChange={(e) => setNotif({ ...notif, melipayamakBodyIdReply: e.target.value })} placeholder="مثال: 544802" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      هشدار تاخیر ۱ ساعته <span className="text-slate-400">({'{0}'} مشتری، {'{1}'} کد)</span>
                    </label>
                    <input dir="ltr" value={notif.melipayamakBodyIdAlert} onChange={(e) => setNotif({ ...notif, melipayamakBodyIdAlert: e.target.value })} placeholder="مثال: 565633" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      یادآوری پلنر / وظیفه <span className="text-slate-400">({'{0}'} همکار، {'{1}'} عنوان، {'{2}'} متن)</span>
                    </label>
                    <input dir="ltr" value={notif.melipayamakBodyIdTask || ''} onChange={(e) => setNotif({ ...notif, melipayamakBodyIdTask: e.target.value })} placeholder="مثال: 567529" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-700">
                      کد تایید / ریست رمز عبور (اختیاری) <span className="text-slate-400">({'{0}'} نام، {'{1}'} کد تایید)</span>
                    </label>
                    <input dir="ltr" value={notif.melipayamakBodyIdOtp || ''} onChange={(e) => setNotif({ ...notif, melipayamakBodyIdOtp: e.target.value })} placeholder="کد الگوی OTP ملی‌پیامک (اگر خالی باشد به‌صورت پیامک ساده ارسال می‌شود)" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                  </div>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-600">متن پیش‌فرض پیامک ساده (در صورت غیرفعال بودن پترن)</label>
                <textarea rows={2} value={notif.melipayamakSmsTemplateBehalf} onChange={(e) => setNotif({ ...notif, melipayamakSmsTemplateBehalf: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              </div>
            </section>

            {/* Bale & Telegram */}
            <section className="rounded-xl border border-slate-200/80 glass-surface p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">ربات بله و تلگرام (تشخیص خودکار Chat ID)</h3>
              <div className="space-y-2 border-b border-slate-100 pb-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={notif.baleEnabled} onChange={(e) => setNotif({ ...notif, baleEnabled: e.target.checked })} />
                  فعال‌سازی ربات بله
                </label>
                <input dir="ltr" type="password" value={secretInputs.baleBotToken} onChange={(e) => setSecretInputs({ ...secretInputs, baleBotToken: e.target.value })} placeholder={notif.baleBotTokenSet ? 'توکن بله ذخیره شده' : 'Bale Bot Token'} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                <div className="flex gap-2">
                  <input dir="ltr" value={notif.baleAdminChatId} onChange={(e) => setNotif({ ...notif, baleAdminChatId: e.target.value })} placeholder="Bale Admin Chat ID" className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
                  <button type="button" onClick={() => void handleDetectChatId('bale')} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0F4C81] hover:bg-sky-50">تشخیص خودکار</button>
                </div>
              </div>
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={notif.telegramEnabled} onChange={(e) => setNotif({ ...notif, telegramEnabled: e.target.checked })} />
                  فعال‌سازی ربات تلگرام
                </label>
                <input dir="ltr" type="password" value={secretInputs.telegramBotToken} onChange={(e) => setSecretInputs({ ...secretInputs, telegramBotToken: e.target.value })} placeholder={notif.telegramBotTokenSet ? 'توکن تلگرام ذخیره شده' : 'Telegram Bot Token'} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                <div className="flex gap-2">
                  <input dir="ltr" value={notif.telegramAdminChatId} onChange={(e) => setNotif({ ...notif, telegramAdminChatId: e.target.value })} placeholder="Telegram Admin Chat ID" className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
                  <button type="button" onClick={() => void handleDetectChatId('telegram')} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0F4C81] hover:bg-sky-50">تشخیص خودکار</button>
                </div>
              </div>
              {detectedChats.length > 0 && (
                <div className="rounded-lg bg-slate-50 p-2 text-[11px] font-mono ltr-inline">
                  {detectedChats.map((c) => <div key={c.id}>{c.id} — {c.title} ({c.type})</div>)}
                </div>
              )}
            </section>

            {/* SMTP + Scheduler + Live Chat Config */}
            <section className="rounded-xl border border-slate-200/80 glass-surface p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">ایمیل SMTP و زمان‌بند هوشمند SLA</h3>
              <label className="inline-flex items-center gap-2 text-xs">
                <input type="checkbox" checked={notif.emailEnabled} onChange={(e) => setNotif({ ...notif, emailEnabled: e.target.checked })} />
                ارسال ایمیل SMTP فعال
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input dir="ltr" value={notif.smtpHost} onChange={(e) => setNotif({ ...notif, smtpHost: e.target.value })} placeholder="smtp.domain.ir" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
                <input dir="ltr" type="number" value={notif.smtpPort} onChange={(e) => setNotif({ ...notif, smtpPort: Number(e.target.value) || 587 })} placeholder="587" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input dir="ltr" value={notif.smtpUser} onChange={(e) => setNotif({ ...notif, smtpUser: e.target.value })} placeholder="SMTP User" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
                <input dir="ltr" type="password" value={secretInputs.smtpPass} onChange={(e) => setSecretInputs({ ...secretInputs, smtpPass: e.target.value })} placeholder={notif.smtpPassSet ? 'ذخیره شده' : 'SMTP Pass'} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
              </div>
              <input dir="ltr" value={notif.smtpFrom} onChange={(e) => setNotif({ ...notif, smtpFrom: e.target.value })} placeholder="noc@domain.ir" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />

              <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">هشدار اول (دقیقه)</label>
                  <input type="number" value={notif.overdueFirstAlertMinutes} onChange={(e) => setNotif({ ...notif, overdueFirstAlertMinutes: Number(e.target.value) || 60 })} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">تکرار هشدار (ساعت)</label>
                  <input type="number" value={notif.overdueRepeatHours} onChange={(e) => setNotif({ ...notif, overdueRepeatHours: Number(e.target.value) || 12 })} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">بستن خودکار (ساعت)</label>
                  <input type="number" value={notif.autoCloseAnsweredHours} onChange={(e) => setNotif({ ...notif, autoCloseAnsweredHours: Number(e.target.value) || 72 })} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200/80 glass-surface p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">تنظیمات ویجت چت آنلاین زنده</h3>
              <input value={notif.liveChatTitle} onChange={(e) => setNotif({ ...notif, liveChatTitle: e.target.value })} placeholder="عنوان چت" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              <textarea rows={2} value={notif.liveChatWelcome} onChange={(e) => setNotif({ ...notif, liveChatWelcome: e.target.value })} placeholder="پیام خوش‌آمدگویی" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              <textarea rows={2} value={notif.liveChatAutoReply} onChange={(e) => setNotif({ ...notif, liveChatAutoReply: e.target.value })} placeholder="پاسخ خودکار اولیه" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              <label className="inline-flex items-center gap-2 text-xs font-medium text-amber-800">
                <input type="checkbox" checked={notif.liveChatOfflineMode} onChange={(e) => setNotif({ ...notif, liveChatOfflineMode: e.target.checked })} />
                فعال‌سازی حالت آفلاین چت آنلاین
              </label>
              <textarea rows={2} value={notif.liveChatOfflineMessage} onChange={(e) => setNotif({ ...notif, liveChatOfflineMessage: e.target.value })} placeholder="پیام حالت آفلاین" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
            </section>

            <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
              <button type="submit" className="rounded-lg bg-[#0F4C81] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68]">ذخیره تمام تنظیمات اعلان</button>
              <button type="button" onClick={() => void handleRunScheduler()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                <Play className="h-3.5 w-3.5 text-[#0F4C81]" />
                اجرای دستی بررسی تاخیر ۱ ساعته / بستن خودکار ۷۲ ساعته
              </button>
            </div>
          </form>

          {/* Test send */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/80 glass-surface p-4">
            <span className="text-xs font-bold text-slate-800">ارسال تست سریع:</span>
            <select value={testChannel} onChange={(e) => setTestChannel(e.target.value as typeof testChannel)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
              <option value="sms">پیامک ملی‌پیامک</option>
              <option value="bale">ربات بله</option>
              <option value="telegram">ربات تلگرام</option>
              <option value="email">ایمیل SMTP</option>
            </select>
            {testChannel === 'sms' && (
              <select value={testSmsPattern} onChange={(e) => setTestSmsPattern(e.target.value as typeof testSmsPattern)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
                <option value="ticket">الگوی ثبت تیکت</option>
                <option value="reply">الگوی پاسخ کارشناس</option>
                <option value="alert">الگوی تاخیر ۱ ساعته</option>
                <option value="task">الگوی یادآوری پلنر</option>
                <option value="plain">پیامک ساده (با خط ارسال‌کننده)</option>
              </select>
            )}
            <input dir="ltr" value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} placeholder="موبایل / Chat ID / ایمیل" className="flex-1 min-w-48 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs" />
            <button type="button" onClick={() => void handleTestSend()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white">
              <Send className="h-3.5 w-3.5" />
              ارسال تست
            </button>
          </div>

          {/* Logs */}
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 glass-surface">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h4 className="text-xs font-bold text-slate-900">تاریخچه لاگ اعلان‌ها</h4>
              <button type="button" onClick={() => void loadNotifData()} className="inline-flex items-center gap-1 text-xs text-[#0F4C81]"><RefreshCw className="h-3.5 w-3.5" />بروزرسانی</button>
            </div>
            <table className="w-full min-w-[680px] text-right text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2">کانال</th>
                  <th className="px-4 py-2">رویداد</th>
                  <th className="px-4 py-2">گیرنده</th>
                  <th className="px-4 py-2">خلاصه پیام</th>
                  <th className="px-4 py-2">وضعیت</th>
                  <th className="px-4 py-2">زمان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {notifLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2 font-mono">{l.channel}</td>
                    <td className="px-4 py-2">{l.eventType}</td>
                    <td className="px-4 py-2 font-mono ltr-inline">{l.recipient}</td>
                    <td className="px-4 py-2 max-w-xs truncate">{l.payloadSummary}</td>
                    <td className={`px-4 py-2 font-semibold ${l.status === 'failed' ? 'text-rose-700' : l.status === 'sent' ? 'text-emerald-700' : 'text-amber-700'}`}>{l.status}</td>
                    <td className="px-4 py-2 font-mono tabular-nums text-slate-500">{formatPersianDate(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: DOMAIN, SSL, UBUNTU DEPLOY, BACKUP & FACTORY RESET */}
      {tab === 'deploy' && (
        <div className="space-y-5">
          {/* Domain & SSL Switcher Card */}
          <form onSubmit={(e) => void handleSaveDomain(e)} className="rounded-xl border border-sky-200 glass-surface p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-[#0F4C81]/10 p-2 text-[#0F4C81]">
                  <Globe className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">تغییر دامنه و دریافت گواهی SSL رایگان</h3>
                  <p className="mt-1 text-xs leading-6 text-slate-600">
                    نام دامنه جدید و ایمیل گواهی SSL را اینجا ثبت و DNS آن را بررسی کنید، سپس دستور آماده را روی سرور اوبونتو اجرا کنید تا Nginx و Let&apos;s Encrypt خودکار تنظیم و فعال شوند.
                  </p>
                </div>
              </div>
              {domainDraft.lastUpdatedAt && (
                <span className="text-[11px] text-slate-500">
                  آخرین تغییر: {formatPersianDate(domainDraft.lastUpdatedAt)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">نام دامنه یا IP جدید</label>
                <div className="flex gap-2">
                  <input
                    dir="ltr"
                    required
                    value={domainDraft.domain}
                    onChange={(e) => setDomainDraft({ ...domainDraft, domain: e.target.value })}
                    placeholder="noc.example.ir"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={domainChecking || !domainDraft.domain.trim()}
                    onClick={() => void handleCheckDomainDns()}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    {domainChecking ? 'در حال بررسی...' : 'بررسی DNS'}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">ایمیل جهت دریافت و تمدید SSL</label>
                <input
                  dir="ltr"
                  type="email"
                  disabled={!domainDraft.sslEnabled}
                  value={domainDraft.sslEmail}
                  onChange={(e) => setDomainDraft({ ...domainDraft, sslEmail: e.target.value })}
                  placeholder="admin@example.ir"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={domainDraft.sslEnabled}
                  onChange={(e) => setDomainDraft({ ...domainDraft, sslEnabled: e.target.checked })}
                />
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                فعال‌سازی گواهی HTTPS رایگان (Let&apos;s Encrypt)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-slate-500">پورت HTTP:</span>
                <input
                  dir="ltr"
                  type="number"
                  min={1}
                  max={65535}
                  value={domainDraft.httpPort}
                  onChange={(e) => setDomainDraft({ ...domainDraft, httpPort: Number(e.target.value) || 80 })}
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                />
                <span className="text-slate-500">HTTPS:</span>
                <input
                  dir="ltr"
                  type="number"
                  min={1}
                  max={65535}
                  value={domainDraft.httpsPort}
                  onChange={(e) => setDomainDraft({ ...domainDraft, httpsPort: Number(e.target.value) || 443 })}
                  className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                />
              </div>
            </div>

            {domainEmailWarning && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                {domainEmailWarning}
              </div>
            )}

            {domainDnsResult && (
              <div className={`rounded-lg border px-3.5 py-2 text-xs ${domainDnsResult.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
                {domainDnsResult.ok ? (
                  <span>
                    DNS فعال است — آدرس IP شناسایی‌شده:{' '}
                    <code className="font-mono ltr-inline font-semibold">{domainDnsResult.addresses.join(', ')}</code>
                    {!domainDnsResult.isIp && ' (مطمئن شوید همین IP مربوط به سرور اوبونتوی شماست).'}
                  </span>
                ) : (
                  <span>رکورد DNS یافت نشد: {domainDnsResult.error}</span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={domainSaving}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                {domainSaving ? 'در حال ذخیره...' : 'ذخیره دامنه و ساخت دستور SSL'}
              </button>
              {domainDraft.domain && (
                <button
                  type="button"
                  onClick={() => void downloadAuthenticatedFile('/api/admin/domain-script', 'change-domain-ssl.sh')}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#0F4C81] bg-white px-4 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50"
                >
                  <Download className="h-4 w-4" />
                  دانلود اسکریپت تغییر دامنه (.sh)
                </button>
              )}
            </div>

            {domainCommand && (
              <div className="rounded-lg border border-slate-200 bg-slate-900 p-3.5 text-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                  <span>دستور آماده اجرا روی سرور اوبونتو (SSH):</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyDomainCommand()}
                    className="inline-flex items-center gap-1 rounded bg-slate-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-600"
                  >
                    {domainCopied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {domainCopied ? 'کپی شد' : 'کپی دستور'}
                  </button>
                </div>
                <pre dir="ltr" className="overflow-x-auto font-mono text-xs text-emerald-300">{domainCommand}</pre>
                <p className="text-[11px] leading-5 text-slate-400">
                  به دلیل اصول امنیتی، کانتینر وب دسترسی ریشه (root) به Docker سرور ندارد؛ بنابراین برای صدور یا تغییر واقعی گواهی SSL کافی است همین یک خط را روی سرور بزنید.
                </p>
              </div>
            )}
          </form>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 glass-surface p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">بسته آماده استقرار روی سرور اوبونتو (ZIP)</h3>
              <p className="text-xs leading-6 text-slate-600">
                شامل Dockerfile چندمرحله‌ای، docker-compose.yml (اپلیکیشن + Nginx + Certbot SSL)، تنظیمات Nginx با <code className="font-mono ltr-inline">proxy_buffering off</code> برای SSE، فایل <code className="font-mono ltr-inline">.env.example</code> و اسکریپت‌های <code className="font-mono ltr-inline">deploy.sh</code> و <code className="font-mono ltr-inline">backup.sh</code> مناسب Cron.
              </p>
              <button
                type="button"
                onClick={() => void downloadAuthenticatedFile('/api/admin/deploy-kit', 'dehkadeh-noc-ubuntu-deploy.zip')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3d68]"
              >
                <Download className="h-4 w-4" />
                دانلود بسته استقرار اوبونتو (.zip)
              </button>
            </div>

            <div className="rounded-xl border border-slate-200/80 glass-surface p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">بکاپ آنلاین دستی از SQLite و پیوست‌ها</h3>
              <p className="text-xs leading-6 text-slate-600">
                یک نسخه پایدار و ایمن (از طریق دستور <code className="font-mono ltr-inline">VACUUM INTO</code> در حالت WAL) از کل پایگاه داده به‌همراه پوشه پیوست‌های دیسک سرور در قالب فایل ZIP تولید و دانلود می‌شود.
              </p>
              <button
                type="button"
                onClick={() => void downloadAuthenticatedFile('/api/admin/backup', `noc-backup-${new Date().toISOString().slice(0, 10)}.zip`)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#0F4C81] bg-white px-4 py-2.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50"
              >
                <DatabaseBackup className="h-4 w-4" />
                دانلود بکاپ کامل دیتابیس و پیوست‌ها (.zip)
              </button>
            </div>
          </div>

          {/* Danger Zone: Factory Reset */}
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-rose-100 p-2 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-rose-950">خام کردن سامانه (بازنشانی کامل با تایید مدیر کل)</h3>
                <p className="text-xs leading-6 text-rose-900/90">
                  این عملیات داده‌های ثبت‌شده را پاک می‌کند و از آن پس داده‌های نمونه نیز دوباره ساخته نمی‌شوند. قبل از هرگونه حذف، یک فایل پشتیبان خودکار در مسیر بکاپ‌های سرور (<code className="font-mono ltr-inline">backups/pre-reset-*.sqlite</code>) ذخیره می‌شود.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className={`cursor-pointer rounded-xl border p-4 text-xs transition ${resetMode === 'operational' ? 'border-rose-500 bg-white shadow-sm' : 'border-rose-200 bg-white/60 hover:bg-white'}`}>
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <input
                    type="radio"
                    name="resetMode"
                    checked={resetMode === 'operational'}
                    onChange={() => setResetMode('operational')}
                  />
                  پاک‌سازی داده‌های عملیاتی (حفظ مدیر کل)
                </div>
                <p className="mt-1.5 leading-5 text-slate-600">
                  تمام تیکت‌ها، پاسخ‌ها، پیوست‌ها، سازمان‌ها، کاربران غیرمدیر، دانشنامه، وظایف، چت‌ها و لاگ اعلان‌ها پاک می‌شوند؛ اما حساب مدیر کل فعلی و نشست شما فعال می‌ماند.
                </p>
              </label>

              <label className={`cursor-pointer rounded-xl border p-4 text-xs transition ${resetMode === 'full' ? 'border-rose-600 bg-white shadow-sm' : 'border-rose-200 bg-white/60 hover:bg-white'}`}>
                <div className="flex items-center gap-2 font-bold text-rose-900">
                  <input
                    type="radio"
                    name="resetMode"
                    checked={resetMode === 'full'}
                    onChange={() => setResetMode('full')}
                  />
                  بازنشانی کارخانه‌ای کامل (بازگشت به راه‌اندازی اولیه)
                </div>
                <p className="mt-1.5 leading-5 text-slate-600">
                  تمام اطلاعات، کاربران، نشست‌ها و تنظیمات پاک می‌شوند و سامانه به صفحه راه‌اندازی اولیه مدیر (First-Run Setup) بازمی‌گردد.
                </p>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-rose-800">
                توصیه: پیش از خام کردن، یک نسخه بکاپ ZIP از بخش بالا دانلود کنید.
              </span>
              <button
                type="button"
                onClick={() => {
                  setResetModalError('');
                  setResetPassword('');
                  setResetPhrase('');
                  setResetModalOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-800"
              >
                <Trash2 className="h-4 w-4" />
                {resetMode === 'full' ? 'شروع بازنشانی کارخانه‌ای کامل' : 'خام کردن داده‌های عملیاتی'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB: WORDPRESS MIGRATION WIZARD */}
      {tab === 'migration' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 glass-surface p-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۱: دریافت اسکریپت PHP استخراج از وردپرس</h3>
              <p className="text-xs leading-6 text-slate-600">
                فایل <code className="font-mono ltr-inline">noc-wp-export.php</code> را در روت وردپرس قرار دهید، با حساب مدیر کل دانلود JSON را انجام دهید (پشتیبانی از <code className="font-mono ltr-inline">network_ticket</code> / <code className="font-mono ltr-inline">netsupport_ticket</code>، کاربران، سازمان‌ها، مستندات و وظایف) و سپس فایل PHP را حذف کنید.
              </p>
              <button
                type="button"
                onClick={() => void downloadAuthenticatedFile('/api/admin/migration/wp-exporter-php', 'noc-wp-export.php')}
                className="inline-flex items-center gap-2 rounded-lg border border-[#0F4C81] bg-white px-4 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50"
              >
                <Download className="h-4 w-4" />
                دانلود اسکریپت noc-wp-export.php
              </button>
            </div>

            <div className="rounded-xl border border-slate-200/80 glass-surface p-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">مرحله ۲: بارگذاری فایل JSON و پیش‌نمایش</h3>
              <p className="text-xs leading-6 text-slate-600">
                سیستم به‌صورت خودکار رکوردهای جدید و تکراری را شناسایی کرده و انتقال را به‌شکل تراکنشی و Idempotent (بدون ایجاد داده تکراری) درون SQLite انجام می‌دهد.
              </p>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]">
                <Upload className="h-4 w-4" />
                <span>انتخاب فایل JSON مهاجرت</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleMigrationFile(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          {migPreview && (
            <div className="rounded-xl border border-slate-200/80 glass-surface p-6 space-y-4">
              <h4 className="text-sm font-bold text-slate-900">پیش‌نمایش رکوردهای شناسایی‌شده</h4>
              {!migPreview.exporterVersion && (migPreview.kbDocs.total === 0 || migPreview.tasks.total === 0) && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-950">
                  <strong>توجه: این فایل با نسخه قدیمی اسکریپت وردپرس ساخته شده است</strong> و بخش مستندات فنی و وظایف در آن خالی ذخیره شده است. برای دریافت مستندات و وظایف، لطفاً فایل جدید <code className="font-mono ltr-inline">noc-wp-export.php</code> (نسخه ۲.۱ با کشف خودکار) را همین الان از «مرحله ۱» دانلود کرده، در روت وردپرس آپلود کنید و خروجی JSON جدید بگیرید.
                </div>
              )}
              {Boolean(migPreview.autoDetectedOrganizations && migPreview.autoDetectedOrganizations > 0) && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs leading-6 text-sky-900">
                  <strong>{migPreview.autoDetectedOrganizations}</strong> سازمان به‌صورت خودکار از نام کاربران و تیکت‌ها (داخل پرانتز) استخراج شد.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'سازمان‌ها', d: migPreview.organizations },
                  { label: 'کاربران', d: migPreview.users },
                  { label: 'تیکت‌ها', d: migPreview.tickets },
                  { label: 'پاسخ‌ها', d: migPreview.replies },
                  { label: 'مستندات فنی', d: migPreview.kbDocs },
                  { label: 'وظایف', d: migPreview.tasks },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="text-slate-500">{item.label}</div>
                    <div className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">{item.d.total}</div>
                    <div className="mt-0.5 text-[11px] text-emerald-700">جدید: {item.d.newCount} · تکراری: {item.d.duplicateCount}</div>
                  </div>
                ))}
              </div>
              {migPreview.schemaInfo && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-[11px] leading-6 text-slate-700 space-y-2">
                  <div className="font-bold text-slate-900">
                    گزارش ساختار کشف‌شده در وردپرس (<code className="font-mono ltr-inline">{migPreview.exporterVersion}</code>)
                  </div>
                  <div>
                    <span className="font-semibold">پست‌تایپ‌های سفارشی (CPTs): </span>
                    {Object.keys(migPreview.schemaInfo.customCpts).length > 0
                      ? Object.entries(migPreview.schemaInfo.customCpts).map(([k, v]) => (
                          <span key={k} className="ml-2 inline-block font-mono ltr-inline rounded bg-white px-1.5 py-0.5 border border-slate-200">{k}: {v}</span>
                        ))
                      : 'موردی یافت نشد'}
                  </div>
                  <div>
                    <span className="font-semibold">جداول سفارشی دیتابیس: </span>
                    {Object.keys(migPreview.schemaInfo.customTables).length > 0
                      ? Object.entries(migPreview.schemaInfo.customTables).map(([k, v]) => (
                          <span key={k} className="ml-2 inline-block font-mono ltr-inline rounded bg-white px-1.5 py-0.5 border border-slate-200">{k}: {v}</span>
                        ))
                      : 'موردی یافت نشد'}
                  </div>
                  <div>
                    <span className="font-semibold">تاکسونومی‌ها: </span>
                    {Object.keys(migPreview.schemaInfo.customTaxonomies).length > 0
                      ? Object.entries(migPreview.schemaInfo.customTaxonomies).map(([k, v]) => (
                          <span key={k} className="ml-2 inline-block font-mono ltr-inline rounded bg-white px-1.5 py-0.5 border border-slate-200">{k}: {v}</span>
                        ))
                      : 'موردی یافت نشد'}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => void handleRunMigrationImport()}
                className="rounded-lg bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                شروع ایمپورت تراکنشی و بدون تکرار
              </button>
            </div>
          )}

          {migResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-xs leading-7 text-emerald-900">
              <div className="font-bold text-sm mb-1">گزارش نهایی انتقال داده:</div>
              <div>سازمان‌ها: {migResult.importedOrganizations} جدید (ردشده: {migResult.skippedOrganizations}) · کاربران: {migResult.importedUsers} جدید (ردشده: {migResult.skippedUsers})</div>
              <div>تیکت‌ها: {migResult.importedTickets} جدید (ردشده: {migResult.skippedTickets}) · پاسخ‌ها: {migResult.importedReplies} جدید (ردشده: {migResult.skippedReplies})</div>
              <div>مستندات فنی: {migResult.importedKbDocs} جدید · وظایف: {migResult.importedTasks} جدید · تنظیمات: {migResult.settingsUpdated ? 'به‌روزرسانی شد' : 'بدون تغییر'}</div>
              {migResult.errors.length > 0 && <div className="text-rose-700 mt-1">خطاها: {migResult.errors.join(' | ')}</div>}
            </div>
          )}
        </div>
      )}

      {/* Factory Reset Confirmation Modal (in-app, no window.confirm) */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void handleConfirmFactoryReset(e)}
            className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-rose-100 p-2 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-rose-950">تایید نهایی خام کردن سامانه</h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {resetMode === 'full'
                    ? 'تمام داده‌ها، کاربران و تنظیمات پاک می‌شوند و به صفحه راه‌اندازی اولیه مدیر منتقل خواهید شد.'
                    : 'تمام داده‌های عملیاتی پاک می‌شوند ولی حساب مدیر کل فعلی حفظ می‌گردد.'}
                </p>
              </div>
            </div>

            {resetModalError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {resetModalError}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                برای تایید، عبارت <strong className="text-rose-700">خام کردن</strong> (یا <code className="font-mono ltr-inline">RESET</code>) را بنویسید:
              </label>
              <input
                type="text"
                required
                value={resetPhrase}
                onChange={(e) => setResetPhrase(e.target.value)}
                placeholder="خام کردن"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                رمز عبور مدیر کل فعلی (جهت احراز هویت):
              </label>
              <input
                type="password"
                required
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="رمز عبور مدیر کل"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={resetSubmitting}
                onClick={() => setResetModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={resetSubmitting}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
              >
                {resetSubmitting ? 'در حال اجرا...' : 'تایید و خام کردن سامانه'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Instant Admin Password Reset Modal (works without SMS or email) */}
      {pwdResetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void handleSubmitPwdReset(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-amber-100 p-2 text-amber-800">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">تنظیم / ریست رمز عبور کاربر</h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  برای <strong className="text-slate-900">{pwdResetUser.fullName}</strong>
                  {pwdResetUser.mobile ? (
                    <> (<span className="font-mono ltr-inline">{pwdResetUser.mobile}</span>)</>
                  ) : (
                    ' (بدون شماره موبایل ثبت‌شده)'
                  )}
                </p>
              </div>
            </div>

            {pwdResetUser.hasPassword === false && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
                این کاربر هنوز رمز عبور ندارد (احتمالاً از وردپرس منتقل شده است). با ثبت رمز موقت زیر، کاربر بلافاصله می‌تواند وارد سامانه شود.
              </div>
            )}

            {pwdResetError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {pwdResetError}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                رمز عبور موقت جدید (حداقل ۴ کاراکتر)
              </label>
              <div className="flex items-center gap-2">
                <input
                  dir="ltr"
                  type="text"
                  required
                  minLength={4}
                  value={pwdResetValue}
                  onChange={(e) => { setPwdResetValue(e.target.value); setPwdResetCopied(false); }}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => { setPwdResetValue(generateTempPassword()); setPwdResetCopied(false); }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  تولید تصادفی
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyTempPassword()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0F4C81] bg-sky-50 px-2.5 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100 whitespace-nowrap"
                >
                  {pwdResetCopied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {pwdResetCopied ? 'کپی شد' : 'کپی'}
                </button>
              </div>
            </div>

            <label className={`flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs ${pwdResetUser.mobile ? 'cursor-pointer text-slate-800' : 'opacity-60 text-slate-500'}`}>
              <input
                type="checkbox"
                disabled={!pwdResetUser.mobile}
                checked={pwdResetSendSms && Boolean(pwdResetUser.mobile)}
                onChange={(e) => setPwdResetSendSms(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                ارسال رمز موقت با پیامک (با کد الگوی OTP ملی‌پیامک)
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  {pwdResetUser.mobile
                    ? 'اگر کد الگوی OTP ثبت شده باشد با همان الگو، وگرنه به‌صورت پیامک ساده ارسال می‌شود.'
                    : 'برای این کاربر شماره موبایل ثبت نشده است.'}
                </span>
              </span>
            </label>

            <p className="text-[11px] leading-5 text-slate-500">
              این روش بدون نیاز به ایمیل و پیامک کار می‌کند. پس از ذخیره، نشست‌های قبلی کاربر بسته می‌شود و به محض ورود با رمز موقت، صفحه تغییر رمز عبور برای او نمایش داده خواهد شد.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={pwdResetSubmitting}
                onClick={() => setPwdResetUser(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={pwdResetSubmitting}
                className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
              >
                {pwdResetSubmitting ? 'در حال ثبت...' : 'ذخیره رمز جدید'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
