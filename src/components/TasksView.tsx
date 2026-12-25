import React, { useState } from 'react';
import { BellRing, CheckCircle2, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Organization, ReminderChannel, TechTask, TicketPriority, User } from '../shared/types';
import { formatPersianDate, TICKET_PRIORITIES } from '../shared/utils';
import { MetaDot, TicketPriorityText } from './StatusMeta';

interface Props {
  tasks: TechTask[];
  technicians: User[];
  organizations: Organization[];
  onRefresh: () => void;
}

const CHANNEL_LABEL: Record<ReminderChannel, string> = {
  sms: 'پیامک ملی‌پیامک',
  bale: 'ربات بله',
  both: 'پیامک + بله',
};

export const TasksView: React.FC<Props> = ({ tasks, technicians, organizations, onRefresh }) => {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TicketPriority>('P2');
  const [assignedTechId, setAssignedTechId] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderIntervalHours, setReminderIntervalHours] = useState(3);
  const [reminderChannel, setReminderChannel] = useState<ReminderChannel>('both');
  const [feedback, setFeedback] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          priority,
          assignedTechId: assignedTechId || null,
          organizationId: organizationId || null,
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          reminderEnabled,
          reminderIntervalHours,
          reminderChannel,
        }),
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'خطا در ایجاد وظیفه');
    }
  };

  const toggleDone = async (task: TechTask) => {
    const next = task.status === 'done' ? 'pending' : 'done';
    await apiRequest(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    onRefresh();
  };

  const triggerTest = async (id: string) => {
    const res = await apiRequest<{ ok: boolean; detail: string }>(`/api/tasks/${id}/test-reminder`, {
      method: 'POST',
    });
    setFeedback(res.detail);
    onRefresh();
  };

  const removeTask = async (id: string) => {
    await apiRequest(`/api/tasks/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-600">
            مدیریت وظایف شیفت و یادآوری‌های دوره‌ای خودکار (ارسال از طریق پیامک ملی‌پیامک، ربات بله یا هر دو).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]"
        >
          <Plus className="h-4 w-4" />
          وظیفه و یادآور جدید
        </button>
      </div>

      {feedback && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-medium text-sky-900">
          {feedback}
        </div>
      )}

      <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 glass-surface">
        {tasks.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">هیچ وظیفه‌ای ثبت نشده است.</div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => void toggleDone(t)}
                  className={`mt-0.5 rounded-full p-0.5 ${t.status === 'done' ? 'text-emerald-600' : 'text-slate-300 hover:text-emerald-500'}`}
                  aria-label={t.status === 'done' ? 'برگرداندن به در حال انجام' : 'علامت انجام شده'}
                >
                  <CheckCircle2 className="h-5 w-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <TicketPriorityText priority={t.priority} />
                    <MetaDot />
                    <span>{t.assignedTechName || 'تیم NOC'}</span>
                    {t.organizationName && (
                      <>
                        <MetaDot />
                        <span>{t.organizationName}</span>
                      </>
                    )}
                    {t.ticketCode && (
                      <>
                        <MetaDot />
                        <span className="font-mono text-[#0F4C81] ltr-inline">{t.ticketCode}</span>
                      </>
                    )}
                  </div>
                  <div className={`mt-1 text-sm font-semibold ${t.status === 'done' ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                    {t.title}
                  </div>
                  {t.description && <p className="mt-1 text-xs text-slate-600">{t.description}</p>}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    {t.dueAt && <span>مهلت: {formatPersianDate(t.dueAt)}</span>}
                    {t.reminderEnabled && (
                      <>
                        <MetaDot />
                        <span className="text-sky-800">
                          یادآوری خودکار هر {t.reminderIntervalHours} ساعت ({CHANNEL_LABEL[t.reminderChannel]})
                        </span>
                      </>
                    )}
                    {t.lastRemindedAt && (
                      <>
                        <MetaDot />
                        <span>آخرین ارسال: {formatPersianDate(t.lastRemindedAt)}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void triggerTest(t.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  تست یادآوری
                </button>
                <button
                  type="button"
                  onClick={() => void removeTask(t.id)}
                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                  aria-label="حذف وظیفه"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs" onClick={() => setShowCreate(false)}>
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="ایجاد وظیفه کارشناس">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">تعریف وظیفه و یادآور دوره‌ای</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="بستن">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="mt-4 space-y-3.5">
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="عنوان وظیفه..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="شرح کوتاه..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  {TICKET_PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
                <select value={assignedTechId} onChange={(e) => setAssignedTechId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="">کارشناس مسئول...</option>
                  {technicians.map((tech) => <option key={tech.id} value={tech.id}>{tech.fullName}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                  <option value="">سازمان مرتبط (اختیاری)</option>
                  {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input type="checkbox" checked={reminderEnabled} onChange={(e) => setReminderEnabled(e.target.checked)} className="h-4 w-4 rounded" />
                  فعال‌سازی یادآور خودکار دوره‌ای
                </label>
                {reminderEnabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">تکرار هر (ساعت)</label>
                      <input type="number" min={1} max={72} value={reminderIntervalHours} onChange={(e) => setReminderIntervalHours(Number(e.target.value) || 3)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-600">کانال ارسال</label>
                      <select value={reminderChannel} onChange={(e) => setReminderChannel(e.target.value as ReminderChannel)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                        <option value="bale">ربات بله</option>
                        <option value="sms">پیامک ملی‌پیامک</option>
                        <option value="both">هر دو (پیامک + بله)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs">انصراف</button>
                <button type="submit" className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white">ثبت وظیفه</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
