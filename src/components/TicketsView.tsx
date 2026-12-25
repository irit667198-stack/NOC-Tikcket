import React, { useMemo } from 'react';
import { Phone, Plus, Search, Terminal } from 'lucide-react';
import type { Ticket, TicketStatus, User } from '../shared/types';
import {
  formatRelativeTimeFa,
  getCategoryLabel,
  isTicketOverdue,
  TICKET_STATUSES,
} from '../shared/utils';
import { MetaDot, OverdueNotice, TicketPriorityText, TicketStatusText } from './StatusMeta';

interface Props {
  user: User;
  tickets: Ticket[];
  loading: boolean;
  scope: 'all' | 'mine' | 'unassigned';
  statusFilter: string;
  search: string;
  onChangeScope: (s: 'all' | 'mine' | 'unassigned') => void;
  onChangeStatus: (s: string) => void;
  onChangeSearch: (q: string) => void;
  onOpenTicket: (id: string) => void;
  onQuickStatus: (id: string, status: TicketStatus) => void;
  onOpenCreate: () => void;
  onOpenSystemInfo: () => void;
}

export const TicketsView: React.FC<Props> = ({
  user,
  tickets,
  loading,
  scope,
  statusFilter,
  search,
  onChangeScope,
  onChangeStatus,
  onChangeSearch,
  onOpenTicket,
  onQuickStatus,
  onOpenCreate,
  onOpenSystemInfo,
}) => {
  const isStaff = user.role === 'admin' || user.role === 'technician';

  const kpis = useMemo(() => {
    const open = tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length;
    const p1 = tickets.filter((t) => t.priority === 'P1' && t.status !== 'closed').length;
    const overdue = tickets.filter((t) => isTicketOverdue(t)).length;
    const resolved = tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length;
    return { total: tickets.length, open, p1, overdue, resolved };
  }, [tickets]);

  return (
    <div className="space-y-6">
      {/* Compact KPI Row (symmetric hairline grid on desktop 4x1 and mobile 2x2) */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200/80 bg-slate-200/80 sm:grid-cols-4">
        <div className="bg-white/95 p-4 sm:p-5">
          <div className="text-xs text-slate-500">تیکت‌های فعال</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">{kpis.open}</div>
        </div>
        <div className="bg-white/95 p-4 sm:p-5">
          <div className="text-xs text-slate-500">اولویت بحرانی (P1)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-rose-700">{kpis.p1}</div>
        </div>
        <div className="bg-white/95 p-4 sm:p-5">
          <div className="text-xs text-slate-500">دارای تاخیر SLA</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">{kpis.overdue}</div>
        </div>
        <div className="bg-white/95 p-4 sm:p-5">
          <div className="text-xs text-slate-500">برطرف / بسته‌شده</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">{kpis.resolved}</div>
        </div>
      </div>

      {/* Filters & Search Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 glass-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {isStaff ? (
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {[
                { id: 'all', label: 'همه تیکت‌ها' },
                { id: 'mine', label: 'تیکت‌های من' },
                { id: 'unassigned', label: 'صف آزاد NOC' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeScope(tab.id as 'all' | 'mine' | 'unassigned')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                    scope === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenSystemInfo}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] hover:underline"
            >
              <Terminal className="h-4 w-4" />
              دریافت نام کامپیوتر و IP (Get-System-Info.bat)
            </button>
          )}

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2 min-w-60">
            <div className="relative flex-1 max-w-sm min-w-48">
              <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => onChangeSearch(e.target.value)}
                placeholder="جستجو: کد تیکت، موبایل، IP، مشتری..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-3 text-xs outline-none focus:border-[#0F4C81]"
              />
            </div>
            <select
              aria-label="فیلتر وضعیت"
              value={statusFilter}
              onChange={(e) => onChangeStatus(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-[#0F4C81]"
            >
              <option value="all">همه وضعیت‌ها</option>
              {TICKET_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Tickets List */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 glass-surface">
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="p-5 animate-pulse">
                <div className="h-4 w-1/3 rounded bg-slate-200" />
                <div className="mt-2 h-3 w-2/3 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-700">تیکتی با فیلتر انتخاب‌شده یافت نشد.</p>
            <p className="mt-1 text-xs text-slate-500">می‌توانید فیلترها را تغییر دهید یا تیکت جدید ثبت کنید.</p>
            <button
              type="button"
              onClick={onOpenCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]"
            >
              <Plus className="h-4 w-4" />
              ثبت تیکت جدید
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/70">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="flex flex-col gap-3 p-4 transition hover:bg-sky-50/40 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold tabular-nums text-[#0F4C81] ltr-inline">{t.code}</span>
                    <MetaDot />
                    <TicketPriorityText priority={t.priority} />
                    <MetaDot />
                    <TicketStatusText status={t.status} />
                    <OverdueNotice ticket={t} />
                    {t.createdOnBehalf && (
                      <>
                        <MetaDot />
                        <span className="text-sky-800">ثبت توسط {t.createdByName}</span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenTicket(t.id)}
                    className="mt-1 block text-right text-sm font-semibold text-slate-900 hover:text-[#0F4C81]"
                  >
                    {t.title}
                  </button>

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{t.organizationName || 'سازمان عمومی'}</span>
                    <MetaDot />
                    <span>{t.customerName}</span>
                    <MetaDot />
                    <span>{getCategoryLabel(t.category)}</span>
                    {t.deviceIp && (
                      <>
                        <MetaDot />
                        <span className="font-mono tabular-nums ltr-inline text-slate-700">{t.deviceIp}</span>
                      </>
                    )}
                    {t.assignedTechName && (
                      <>
                        <MetaDot />
                        <span>کارشناس: {t.assignedTechName}</span>
                      </>
                    )}
                    <MetaDot />
                    <span>{formatRelativeTimeFa(t.updatedAt)}</span>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isStaff && t.customerMobile && (
                    <a
                      href={`tel:${t.customerMobile}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                      title={`تماس با ${t.customerMobile}`}
                      aria-label={`تماس مستقیم با ${t.customerName}`}
                    >
                      <Phone className="h-3.5 w-3.5" />
                      تماس
                    </a>
                  )}
                  {isStaff && t.status !== 'resolved' && t.status !== 'closed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onQuickStatus(t.id, 'in_progress')}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-amber-50 hover:text-amber-800 whitespace-nowrap"
                      >
                        در حال بررسی
                      </button>
                      <button
                        type="button"
                        onClick={() => onQuickStatus(t.id, 'resolved')}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 whitespace-nowrap"
                      >
                        برطرف شد
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenTicket(t.id)}
                    className="rounded-md bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-[#0F4C81] hover:text-white transition whitespace-nowrap"
                  >
                    مشاهده
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
