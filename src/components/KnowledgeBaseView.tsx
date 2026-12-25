import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Copy,
  Download,
  FileText,
  FolderKanban,
  Grid2x2,
  List,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, uploadAttachments } from '../lib/api';
import type { KbViewMode, KnowledgeDoc, Organization, TicketCategory, User } from '../shared/types';
import { formatPersianDate, getCategoryLabel, safeHref, TICKET_CATEGORIES } from '../shared/utils';
import { MetaDot } from './StatusMeta';

interface Props {
  user: User;
  docs: KnowledgeDoc[];
  organizations: Organization[];
  onRefresh: () => void;
  onBack: () => void;
}

export const KnowledgeBaseView: React.FC<Props> = ({
  user,
  docs,
  organizations,
  onRefresh,
  onBack,
}) => {
  const isStaff = user.role === 'admin' || user.role === 'technician';
  const [viewMode, setViewMode] = useState<KbViewMode>('mosaic');
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [selectedDoc, setSelectedDoc] = useState<KnowledgeDoc | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [category, setCategory] = useState<TicketCategory | 'general'>('cisco_routing_switching');
  const [problemSummary, setProblemSummary] = useState('');
  const [resolutionSteps, setResolutionSteps] = useState('');
  const [relatedDevices, setRelatedDevices] = useState('');
  const [cliCommands, setCliCommands] = useState('');
  const [tags, setTags] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      if (orgFilter !== 'all' && d.organizationId !== orgFilter) return false;
      if (catFilter !== 'all' && d.category !== catFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.problemSummary.toLowerCase().includes(q) ||
        d.resolutionSteps.toLowerCase().includes(q) ||
        d.cliCommands.toLowerCase().includes(q) ||
        d.relatedDevices.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [docs, search, orgFilter, catFilter]);

  const groupedByOrg = useMemo(() => {
    const map = new Map<string, KnowledgeDoc[]>();
    for (const d of filtered) {
      const key = d.organizationName || 'عمومی / همه سازمان‌ها';
      map.set(key, [...(map.get(key) || []), d]);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest<{ doc: KnowledgeDoc }>('/api/kb', {
        method: 'POST',
        body: JSON.stringify({
          title,
          organizationId: organizationId || null,
          category,
          problemSummary,
          resolutionSteps,
          relatedDevices,
          cliCommands,
          tags,
        }),
      });
      if (files.length > 0) {
        await uploadAttachments('kb', res.doc.id, files);
      }
      setShowCreate(false);
      setTitle('');
      setProblemSummary('');
      setResolutionSteps('');
      setRelatedDevices('');
      setCliCommands('');
      setTags('');
      setFiles([]);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت مستند');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/kb/${id}`, { method: 'DELETE' });
      if (selectedDoc?.id === id) setSelectedDoc(null);
      onRefresh();
    } catch {
      // ignore
    }
  };

  if (selectedDoc) {
    return (
      <div className="space-y-5">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedDoc(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="h-4 w-4" />
            بازگشت به پایگاه دانش
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" />
              چاپ مستند
            </button>
            {isStaff && (
              <button
                type="button"
                onClick={() => void handleDelete(selectedDoc.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                حذف
              </button>
            )}
          </div>
        </div>

        <article className="rounded-xl border border-slate-200/80 glass-surface p-6 sm:p-8 print-full">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{selectedDoc.organizationName}</span>
            <MetaDot />
            <span>{getCategoryLabel(selectedDoc.category)}</span>
            <MetaDot />
            <span>{formatPersianDate(selectedDoc.updatedAt, false)}</span>
            {selectedDoc.sourceTicketCode && (
              <>
                <MetaDot />
                <span className="font-mono text-[#0F4C81] ltr-inline">منبع: {selectedDoc.sourceTicketCode}</span>
              </>
            )}
          </div>
          <h2 className="mt-2 text-xl font-bold text-slate-900">{selectedDoc.title}</h2>
          {selectedDoc.relatedDevices && (
            <p className="mt-2 text-xs text-slate-600">
              <strong>تجهیزات مرتبط:</strong>{' '}
              <span className="font-mono ltr-inline">{selectedDoc.relatedDevices}</span>
            </p>
          )}
          <div className="mt-6 space-y-5 border-t border-slate-100 pt-5">
            <section>
              <h3 className="text-sm font-bold text-slate-900">شرح مشکل</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-7 text-slate-700">{selectedDoc.problemSummary}</p>
            </section>
            <section>
              <h3 className="text-sm font-bold text-slate-900">مراحل رفع مشکل</h3>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-7 text-slate-700">{selectedDoc.resolutionSteps}</p>
            </section>
            {selectedDoc.cliCommands && (
              <section>
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">دستورات CLI</h3>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(selectedDoc.cliCommands)}
                    className="no-print inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    کپی دستورات
                  </button>
                </div>
                <pre dir="ltr" className="mt-2 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100">
                  {selectedDoc.cliCommands}
                </pre>
              </section>
            )}
            {selectedDoc.tags.length > 0 && (
              <div className="text-xs text-slate-500">
                برچسب‌ها: {selectedDoc.tags.join(' · ')}
              </div>
            )}
            {selectedDoc.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selectedDoc.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={safeHref(att.url)}
                    download={att.originalName}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5 text-[#0F4C81]" />
                    {att.originalName}
                  </a>
                ))}
              </div>
            )}
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowRight className="h-4 w-4" />
            بازگشت
          </button>
          <span className="text-xs text-slate-500">{filtered.length} مستند فنی</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            چاپ
          </button>
          {isStaff && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]"
            >
              <Plus className="h-4 w-4" />
              مستند فنی جدید
            </button>
          )}
        </div>
      </div>

      {/* Filters & 4 View Modes */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 glass-surface p-4">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-60">
          <div className="relative flex-1 max-w-xs min-w-44">
            <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو در مستندات و CLI..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-3 text-xs outline-none focus:border-[#0F4C81]"
            />
          </div>
          <select
            aria-label="فیلتر سازمان"
            value={orgFilter}
            onChange={(e) => setOrgFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-[#0F4C81]"
          >
            <option value="all">همه سازمان‌ها</option>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
          <select
            aria-label="فیلتر دسته‌بندی"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-[#0F4C81]"
          >
            <option value="all">همه دسته‌ها</option>
            {TICKET_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </div>

        {/* 4 View Modes */}
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: 'mosaic', label: 'موزاییکی', icon: <Grid2x2 className="h-3.5 w-3.5" /> },
            { id: 'list', label: 'لیستی', icon: <List className="h-3.5 w-3.5" /> },
            { id: 'detailed', label: 'جزئیات کامل', icon: <FileText className="h-3.5 w-3.5" /> },
            { id: 'grouped', label: 'گروه‌بندی سازمان', icon: <FolderKanban className="h-3.5 w-3.5" /> },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setViewMode(m.id as KbViewMode)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition whitespace-nowrap ${
                viewMode === m.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.icon}
              <span className="hidden sm:inline">{m.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Render Modes */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 glass-surface p-12 text-center text-sm text-slate-500">
          مستند فنی مطابق با جستجو یافت نشد.
        </div>
      ) : viewMode === 'mosaic' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDoc(d)}
              className="flex flex-col rounded-xl border border-slate-200/80 glass-surface p-5 text-right transition hover:border-[#0F4C81]"
            >
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span>{d.organizationName}</span>
                <MetaDot />
                <span>{getCategoryLabel(d.category)}</span>
              </div>
              <h3 className="mt-2 text-sm font-bold text-slate-900 line-clamp-2">{d.title}</h3>
              <p className="mt-2 flex-1 text-xs leading-6 text-slate-600 line-clamp-3">{d.problemSummary}</p>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                <span>{d.authorName || 'تیم NOC'}</span>
                <span className="font-mono tabular-nums">{formatPersianDate(d.updatedAt, false)}</span>
              </div>
            </button>
          ))}
        </div>
      ) : viewMode === 'list' ? (
        <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 glass-surface">
          {filtered.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelectedDoc(d)}
              className="flex w-full flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-right hover:bg-sky-50/40"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900">{d.title}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {d.organizationName} · {getCategoryLabel(d.category)}
                  {d.relatedDevices ? ` · ${d.relatedDevices}` : ''}
                </div>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {formatPersianDate(d.updatedAt, false)}
              </span>
            </button>
          ))}
        </div>
      ) : viewMode === 'detailed' ? (
        <div className="space-y-4">
          {filtered.map((d) => (
            <article key={d.id} className="rounded-xl border border-slate-200/80 glass-surface p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs text-slate-500">
                    {d.organizationName} · {getCategoryLabel(d.category)} · {formatPersianDate(d.updatedAt, false)}
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">{d.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDoc(d)}
                  className="text-xs font-semibold text-[#0F4C81] hover:underline"
                >
                  باز کردن کامل
                </button>
              </div>
              <p className="mt-3 text-xs leading-6 text-slate-700"><strong>شرح مشکل:</strong> {d.problemSummary}</p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-slate-700"><strong>مراحل حل:</strong> {d.resolutionSteps}</p>
              {d.cliCommands && (
                <pre dir="ltr" className="mt-3 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                  {d.cliCommands}
                </pre>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByOrg.map(([orgName, items]) => (
            <section key={orgName} className="rounded-xl border border-slate-200/80 glass-surface overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-5 py-3">
                <h3 className="text-sm font-bold text-slate-900">{orgName}</h3>
                <span className="font-mono text-xs tabular-nums text-slate-500">{items.length} مستند</span>
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDoc(d)}
                    className="flex w-full items-center justify-between gap-2 px-5 py-3 text-right hover:bg-sky-50/40"
                  >
                    <span className="text-sm font-medium text-slate-800">{d.title}</span>
                    <span className="text-xs text-slate-500">{getCategoryLabel(d.category)}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Create KB Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/45 p-4 backdrop-blur-xs" onClick={() => setShowCreate(false)}>
          <div className="my-auto w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="ثبت مستند فنی جدید">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">ثبت مستند فنی جدید</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="بستن">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="mt-4 space-y-3.5">
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="عنوان مستند فنی" className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-[#0F4C81]" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="">عمومی / همه سازمان‌ها</option>
                  {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <select value={category} onChange={(e) => setCategory(e.target.value as TicketCategory | 'general')} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="general">عمومی</option>
                  {TICKET_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <textarea required rows={2} value={problemSummary} onChange={(e) => setProblemSummary(e.target.value)} placeholder="شرح مشکل..." className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm" />
              <textarea required rows={4} value={resolutionSteps} onChange={(e) => setResolutionSteps(e.target.value)} placeholder="مراحل گام‌به‌گام حل مشکل..." className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm" />
              <input value={relatedDevices} onChange={(e) => setRelatedDevices(e.target.value)} placeholder="تجهیزات مرتبط (مثال: Cisco ISR 4331, FortiGate 100F)" className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-mono ltr-inline" />
              <textarea dir="ltr" rows={3} value={cliCommands} onChange={(e) => setCliCommands(e.target.value)} placeholder="CLI commands..." className="w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100" />
              <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="تگ‌ها (با کاما جدا کنید)" className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-xs" />
              <input type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} className="w-full text-xs text-slate-600" />
              {error && <div className="text-xs text-rose-700">{error}</div>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium">انصراف</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white">{saving ? 'در حال ذخیره...' : 'ذخیره مستند'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
