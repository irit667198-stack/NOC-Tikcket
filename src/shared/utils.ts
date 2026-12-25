import type {
  ShiftStatus,
  SlaTier,
  TicketCategory,
  TicketPriority,
  TicketStatus,
  UserRole,
} from './types';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeDigits(input: string | number | null | undefined): string {
  if (input === null || input === undefined) return '';
  let out = String(input);
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i));
    out = out.replaceAll(ARABIC_DIGITS[i], String(i));
  }
  return out;
}

export function normalizeIranMobile(input: string | null | undefined): string {
  const digits = normalizeDigits(input).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00989') && digits.length === 14) {
    return '0' + digits.slice(4);
  }
  if (digits.startsWith('989') && digits.length === 12) {
    return '0' + digits.slice(2);
  }
  if (digits.startsWith('9') && digits.length === 10) {
    return '0' + digits;
  }
  return digits;
}

export function isValidIranMobile(input: string): boolean {
  const m = normalizeIranMobile(input);
  return /^09\d{9}$/.test(m);
}

export function formatPersianNumber(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === '') return '۰';
  return String(n);
}

export function formatPersianDate(iso: string | null | undefined, includeTime = true): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
    }).format(date);
  } catch {
    return iso;
  }
}

export function formatRelativeTimeFa(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60 && diffSec >= 0) return 'همین الان';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin > 0 && diffMin < 60) return `${diffMin} دقیقه پیش`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr > 0 && diffHr < 24) return `${diffHr} ساعت پیش`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay > 0 && diffDay < 30) return `${diffDay} روز پیش`;
  return formatPersianDate(iso, false);
}

export const TICKET_CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: 'cisco_routing_switching', label: 'روتر و سوئیچ سیسکو' },
  { value: 'mikrotik', label: 'میکروتیک' },
  { value: 'fiber_dedicated_internet', label: 'اینترنت اختصاصی و فیبر نوری' },
  { value: 'vpn_tunnel', label: 'VPN و تونل امن' },
  { value: 'firewall_security', label: 'فایروال و امنیت' },
  { value: 'server_virtualization', label: 'سرور و مجازی‌سازی ESXi/Proxmox' },
  { value: 'passive_cabling', label: 'پسیو شبکه و کابل‌کشی' },
  { value: 'voip', label: 'تلفن تحت شبکه (VoIP)' },
];

export const TICKET_STATUSES: { value: TicketStatus; label: string; textClass: string; dotColor: string }[] = [
  { value: 'new', label: 'جدید', textClass: 'text-sky-700', dotColor: '#0284C7' },
  { value: 'in_progress', label: 'در حال بررسی', textClass: 'text-amber-700', dotColor: '#D97706' },
  { value: 'answered', label: 'پاسخ داده شده', textClass: 'text-indigo-700', dotColor: '#4F46E5' },
  { value: 'waiting_customer', label: 'منتظر مشتری', textClass: 'text-slate-600', dotColor: '#64748B' },
  { value: 'resolved', label: 'برطرف شده', textClass: 'text-emerald-700', dotColor: '#059669' },
  { value: 'closed', label: 'بسته شده', textClass: 'text-slate-500', dotColor: '#94A3B8' },
];

export const TICKET_PRIORITIES: { value: TicketPriority; label: string; shortLabel: string; textClass: string; slaMultiplier: number }[] = [
  { value: 'P1', label: 'بحرانی (P1)', shortLabel: 'P1 بحرانی', textClass: 'text-rose-700', slaMultiplier: 0.25 },
  { value: 'P2', label: 'فوری (P2)', shortLabel: 'P2 فوری', textClass: 'text-amber-700', slaMultiplier: 0.5 },
  { value: 'P3', label: 'متوسط (P3)', shortLabel: 'P3 متوسط', textClass: 'text-sky-700', slaMultiplier: 1 },
  { value: 'P4', label: 'عادی (P4)', shortLabel: 'P4 عادی', textClass: 'text-slate-600', slaMultiplier: 2 },
];

export const SLA_TIERS: { value: SlaTier; label: string; defaultResponseMinutes: number; defaultResolveHours: number }[] = [
  { value: 'gold', label: 'طلایی (۲۴/۷)', defaultResponseMinutes: 30, defaultResolveHours: 4 },
  { value: 'silver', label: 'نقره‌ای (استاندارد)', defaultResponseMinutes: 60, defaultResolveHours: 12 },
  { value: 'bronze', label: 'برنزی (اداری)', defaultResponseMinutes: 180, defaultResolveHours: 24 },
  { value: 'custom', label: 'اختصاصی', defaultResponseMinutes: 60, defaultResolveHours: 8 },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'مدیر شبکه (NOC)',
  technician: 'کارشناس فنی',
  customer: 'مشتری',
};

export const SHIFT_STATUS_LABELS: Record<ShiftStatus, string> = {
  on_duty: 'در شیفت فعال',
  standby: 'آماده‌باش (آنکال)',
  off_duty: 'خارج از شیفت',
};

export function getCategoryLabel(cat: TicketCategory | 'general' | string): string {
  if (cat === 'general') return 'عمومی و مستندات پایه';
  return TICKET_CATEGORIES.find((c) => c.value === cat)?.label || cat;
}

export function getStatusMeta(status: TicketStatus | string) {
  return (
    TICKET_STATUSES.find((s) => s.value === status) || {
      value: 'new' as TicketStatus,
      label: status,
      textClass: 'text-slate-700',
      dotColor: '#64748B',
    }
  );
}

export function getPriorityMeta(priority: TicketPriority | string) {
  return (
    TICKET_PRIORITIES.find((p) => p.value === priority) || {
      value: 'P3' as TicketPriority,
      label: priority,
      shortLabel: priority,
      textClass: 'text-slate-700',
      slaMultiplier: 1,
    }
  );
}

export function getSlaLabel(tier: SlaTier | string | undefined): string {
  return SLA_TIERS.find((t) => t.value === tier)?.label || 'نقره‌ای (استاندارد)';
}

export function generateTicketCode(seq: number, date = new Date()): string {
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `NOC-${yy}${mm}-${String(seq).padStart(4, '0')}`;
}

export function computeSlaDueAt(
  createdAtIso: string,
  priority: TicketPriority,
  baseResponseMinutes = 60
): string {
  const created = new Date(createdAtIso).getTime();
  const mult = getPriorityMeta(priority).slaMultiplier;
  const dueMinutes = Math.max(15, Math.round(baseResponseMinutes * mult));
  return new Date(created + dueMinutes * 60_000).toISOString();
}

export function isTicketOverdue(ticket: {
  status: TicketStatus;
  slaDueAt: string | null;
  firstResponseAt: string | null;
}): boolean {
  if (ticket.status === 'resolved' || ticket.status === 'closed' || ticket.status === 'answered') {
    return false;
  }
  if (!ticket.slaDueAt) return false;
  if (ticket.firstResponseAt) return false;
  return Date.now() > new Date(ticket.slaDueAt).getTime();
}

export function renderSmsTemplate(
  template: string,
  vars: Record<string, string | number | null | undefined>
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = vars[key];
    return v === null || v === undefined ? '' : String(v);
  });
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(raw);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰ B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isValidTargetHost(host: string): boolean {
  const cleaned = host.trim();
  if (!cleaned || cleaned.length > 253) return false;
  // Strictly allow IPv4 or clean DNS hostname characters only
  return /^[a-zA-Z0-9.-]+$/.test(cleaned) && !cleaned.startsWith('-') && !cleaned.includes('..');
}

export const GET_SYSTEM_INFO_BAT_CONTENT = `@echo off
chcp 65001 >nul
title Dehkadeh Web NOC - System Info Collector
echo ======================================================
echo   سامانه پشتیبانی دهکده مجازی وب - دریافت مشخصات سیستم
echo ======================================================
echo.
echo [1] نام کامپیوتر (Hostname):
hostname
echo.
echo [2] کاربر فعلی (Username):
whoami
echo.
echo [3] آدرس‌های IP فعال:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do echo    IPv4:%%a
echo.
echo [4] دروازه پیش‌فرض (Default Gateway):
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"Default Gateway" ^| findstr /r "[0-9]"') do echo    Gateway:%%a
echo.
echo [5] سرورهای DNS:
powershell -NoProfile -Command "Get-DnsClientServerAddress -AddressFamily IPv4 | Where-Object {$_.ServerAddresses} | ForEach-Object { '   ' + $_.InterfaceAlias + ': ' + ($_.ServerAddresses -join ', ') }" 2>nul
echo.
echo ------------------------------------------------------
echo کپی خودکار خلاصه مشخصات در کلیپ‌بورد...
powershell -NoProfile -Command "$ips=(Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*'} | Select-Object -ExpandProperty IPAddress) -join ', '; $txt=\"Hostname: $env:COMPUTERNAME | User: $env:USERNAME | IP: $ips\"; Set-Clipboard -Value $txt; Write-Host $txt" 2>nul
echo.
echo مشخصات بالا در کلیپ‌بورد کپی شد (Ctrl+V در فرم تیکت).
pause
`;

export function safeHref(url: string | undefined | null): string {
  if (!url) return '#';
  const trimmed = url.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('tel:') || trimmed.startsWith('mailto:')) {
    return trimmed;
  }
  return '#';
}
