import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Download, Printer } from 'lucide-react';
import { apiRequest, triggerTextDownload } from '../lib/api';
import type { Organization, SlaReportData } from '../shared/types';
import { escapeCsvCell, formatPersianDate, getStatusMeta, TICKET_STATUSES } from '../shared/utils';

interface Props {
  organizations: Organization[];
  onBack: () => void;
}

const CHART_COLORS = ['#0F4C81', '#0284C7', '#059669', '#D97706', '#DC2626', '#64748B'];

export const ReportsView: React.FC<Props> = ({ organizations, onBack }) => {
  const [preset, setPreset] = useState<'all' | 'today' | '7d' | '30d' | '90d' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [orgId, setOrgId] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('date_desc');
  const [report, setReport] = useState<SlaReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ preset, orgId, status, sort });
    if (preset === 'custom') {
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
    }
    apiRequest<SlaReportData>(`/api/reports/sla?${params.toString()}`)
      .then((d) => setReport(d))
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در تهیه گزارش'))
      .finally(() => setLoading(false));
  }, [preset, fromDate, toDate, orgId, status, sort]);

  const exportCsv = () => {
    if (!report) return;
    const headers = ['کد تیکت', 'عنوان', 'سازمان', 'مشتری', 'اولویت', 'وضعیت', 'IP تجهیز', 'تاریخ ثبت', 'کارشناس'];
    const rows = report.tickets.map((t) => [
      escapeCsvCell(t.code),
      escapeCsvCell(t.title),
      escapeCsvCell(t.organizationName),
      escapeCsvCell(t.customerName),
      escapeCsvCell(t.priority),
      escapeCsvCell(getStatusMeta(t.status).label),
      escapeCsvCell(t.deviceIp),
      escapeCsvCell(formatPersianDate(t.createdAt)),
      escapeCsvCell(t.assignedTechName || 'بدون کارشناس'),
    ]);
    const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    triggerTextDownload(`dehkadeh-noc-sla-report-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowRight className="h-4 w-4" />
          بازگشت
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={!report || report.tickets.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-emerald-700" />
            خروجی اکسل (CSV)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]"
          >
            <Printer className="h-4 w-4" />
            چاپ گزارش
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print rounded-xl border border-slate-200/80 glass-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all', label: 'همه سوابق' },
            { id: 'today', label: 'امروز' },
            { id: '7d', label: '۷ روز اخیر' },
            { id: '30d', label: '۳۰ روز اخیر' },
            { id: '90d', label: '۹۰ روز اخیر' },
            { id: 'custom', label: 'بازه سفارشی' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id as typeof preset)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                preset === p.id ? 'bg-[#0F4C81] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {preset === 'custom' && (
            <>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="از تاریخ" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="تا تاریخ" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs" />
            </>
          )}
          <select aria-label="فیلتر سازمان" value={orgId} onChange={(e) => setOrgId(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
            <option value="all">همه سازمان‌ها</option>
            {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <select aria-label="فیلتر وضعیت" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
            <option value="all">همه وضعیت‌ها</option>
            {TICKET_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select aria-label="مرتب‌سازی" value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
            <option value="date_desc">مرتب‌سازی: جدیدترین</option>
            <option value="date_asc">قدیمی‌ترین</option>
            <option value="priority">اولویت (P1 → P4)</option>
            <option value="status">وضعیت</option>
            <option value="code">کد تیکت</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 glass-surface p-10 text-center text-sm text-slate-500">در حال محاسبه آمار SLA...</div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">{error}</div>
      ) : report ? (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200/80 bg-slate-200/80 sm:grid-cols-4">
            <div className="bg-white/95 p-4">
              <div className="text-xs text-slate-500">کل تیکت‌ها</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">{report.summary.totalTickets}</div>
            </div>
            <div className="bg-white/95 p-4">
              <div className="text-xs text-slate-500">انطباق با SLA</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">{report.summary.slaCompliancePercent}%</div>
            </div>
            <div className="bg-white/95 p-4">
              <div className="text-xs text-slate-500">میانگین اولین پاسخ</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0F4C81]">{report.summary.avgFirstResponseMinutes} <span className="text-xs font-sans font-normal text-slate-500">دقیقه</span></div>
            </div>
            <div className="bg-white/95 p-4">
              <div className="text-xs text-slate-500">میانگین زمان حل</div>
              <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">{report.summary.avgResolveHours} <span className="text-xs font-sans font-normal text-slate-500">ساعت</span></div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 glass-surface p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">تیکت‌ها بر اساس سازمان</h3>
                <div className="flex items-center gap-3 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#0F4C81]" />کل</span>
                  <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#059669]" />برطرف‌شده</span>
                </div>
              </div>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.byOrganization} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      type="category"
                      dataKey="organizationName"
                      width={145}
                      tick={{ fontSize: 11, fill: '#0F172A' }}
                      tickFormatter={(v: string) => (v.length > 22 ? v.slice(0, 21) + '…' : v)}
                    />
                    <Tooltip />
                    <Bar dataKey="total" name="کل" fill="#0F4C81" radius={[0, 4, 4, 0]} isAnimationActive={false} barSize={12} />
                    <Bar dataKey="resolved" name="برطرف‌شده" fill="#059669" radius={[0, 4, 4, 0]} isAnimationActive={false} barSize={12} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 glass-surface p-5">
              <h3 className="mb-4 text-sm font-bold text-slate-900">توزیع وضعیت تیکت‌ها</h3>
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="h-56 w-full flex-1" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={report.byStatus}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={84}
                        paddingAngle={2}
                        isAnimationActive={false}
                      >
                        {report.byStatus.map((entry, idx) => (
                          <Cell key={entry.status} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="w-full space-y-2 sm:w-44">
                  {report.byStatus.map((entry, idx) => (
                    <div key={entry.status} className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 text-slate-700">
                        <span className="inline-block h-2.5 w-2.5 rounded-xs shrink-0" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                        <span>{entry.label}</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">{entry.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Data Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 glass-surface">
            <table className="w-full min-w-[760px] text-right text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">کد تیکت</th>
                  <th className="px-4 py-3 font-semibold">عنوان</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">سازمان</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">اولویت</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">وضعیت</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">کارشناس</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">تاریخ ثبت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-sky-50/30">
                    <td className="px-4 py-2.5 font-mono font-semibold tabular-nums text-[#0F4C81] ltr-inline whitespace-nowrap">{t.code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{t.title}</td>
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{t.organizationName || '—'}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{t.priority}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{getStatusMeta(t.status).label}</td>
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{t.assignedTechName || 'صف آزاد'}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">{formatPersianDate(t.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
};
