import React, { useEffect, useState } from 'react';
import {
  Activity,
  BookPlus,
  Download,
  Lock,
  Paperclip,
  Phone,
  Send,
  Terminal,
  X,
} from 'lucide-react';
import { apiRequest, uploadAttachments } from '../lib/api';
import type { Attachment, Ticket, TicketStatus, User } from '../shared/types';
import {
  formatFileSize,
  formatPersianDate,
  getCategoryLabel,
  safeHref,
  TICKET_STATUSES,
} from '../shared/utils';
import { MetaDot, OverdueNotice, TicketPriorityText, TicketStatusText } from './StatusMeta';

interface Props {
  ticketId: string | null;
  user: User;
  technicians: User[];
  onClose: () => void;
  onUpdated: (ticket: Ticket) => void;
  onOpenLightbox: (attachment: Attachment) => void;
  onKbCreated: () => void;
}

interface DiagResult {
  tool: string;
  target: string;
  ok: boolean;
  summary: string;
  details: string[];
  timestamp: string;
}

export const TicketDetailModal: React.FC<Props> = ({
  ticketId,
  user,
  technicians,
  onClose,
  onUpdated,
  onOpenLightbox,
  onKbCreated,
}) => {
  const isStaff = user.role === 'admin' || user.role === 'technician';
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'conversation' | 'technical' | 'diagnostics'>('conversation');

  const [replyBody, setReplyBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);

  const [rootCause, setRootCause] = useState('');
  const [cliCommands, setCliCommands] = useState('');
  const [techNoteBody, setTechNoteBody] = useState('');
  const [kbFeedback, setKbFeedback] = useState('');

  const [diagTarget, setDiagTarget] = useState('');
  const [diagTool, setDiagTool] = useState<'ping' | 'traceroute' | 'port_scan'>('ping');
  const [diagResult, setDiagResult] = useState<DiagResult | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  useEffect(() => {
    if (!ticketId) return;
    setLoading(true);
    setError('');
    setTab('conversation');
    setDiagResult(null);
    setKbFeedback('');
    apiRequest<{ ticket: Ticket }>(`/api/tickets/${ticketId}`)
      .then((d) => {
        setTicket(d.ticket);
        setRootCause(d.ticket.rootCauseSummary || '');
        setCliCommands(d.ticket.cliSolution || '');
        setDiagTarget(d.ticket.deviceIp || '');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در بارگذاری تیکت'))
      .finally(() => setLoading(false));
  }, [ticketId]);

  if (!ticketId) return null;

  const updateStatus = async (status: TicketStatus) => {
    if (!ticket) return;
    try {
      const res = await apiRequest<{ ticket: Ticket }>(`/api/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setTicket(res.ticket);
      onUpdated(res.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر وضعیت');
    }
  };

  const assignTech = async (assignedTechId: string) => {
    if (!ticket) return;
    try {
      const res = await apiRequest<{ ticket: Ticket }>(`/api/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedTechId: assignedTechId || null }),
      });
      setTicket(res.ticket);
      onUpdated(res.ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در انتساب کارشناس');
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket || !replyBody.trim()) return;
    setSending(true);
    setError('');
    try {
      const res = await apiRequest<{ messageId: string; ticket: Ticket }>(`/api/tickets/${ticket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: replyBody.trim(), isInternal: isStaff && isInternal }),
      });
      let updated = res.ticket;
      if (replyFiles.length > 0) {
        await uploadAttachments('message', res.messageId, replyFiles);
        const ref = await apiRequest<{ ticket: Ticket }>(`/api/tickets/${ticket.id}`);
        updated = ref.ticket;
      }
      setTicket(updated);
      onUpdated(updated);
      setReplyBody('');
      setReplyFiles([]);
      setIsInternal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارسال پیام');
    } finally {
      setSending(false);
    }
  };

  const handleSaveTechnicalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    setSending(true);
    setError('');
    try {
      const body = techNoteBody.trim() || `یادداشت فنی حل مشکل:\n${rootCause}`;
      const res = await apiRequest<{ ticket: Ticket }>(`/api/tickets/${ticket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body,
          isInternal: true,
          isTechnicalNote: true,
          rootCause: rootCause.trim(),
          cliCommands: cliCommands.trim(),
        }),
      });
      setTicket(res.ticket);
      onUpdated(res.ticket);
      setTechNoteBody('');
      setKbFeedback('یادداشت فنی و دستورات CLI روی تیکت ذخیره شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره یادداشت فنی');
    } finally {
      setSending(false);
    }
  };

  const handleConvertToKb = async () => {
    if (!ticket) return;
    try {
      await apiRequest(`/api/tickets/${ticket.id}/convert-to-kb`, {
        method: 'POST',
        body: JSON.stringify({
          title: `راهکار فنی: ${ticket.title}`,
          problemSummary: rootCause.trim() || ticket.description,
          resolutionSteps: techNoteBody.trim() || `مراحل رفع مشکل بر اساس تیکت ${ticket.code}\nعلت ریشه‌ای: ${rootCause.trim() || 'ثبت‌شده توسط کارشناس NOC'}`,
          cliCommands: cliCommands.trim(),
        }),
      });
      setKbFeedback('مستند فنی با موفقیت در پایگاه دانش ثبت شد.');
      onKbCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تبدیل به مستند فنی');
    }
  };

  const handleRunDiagnostic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagTarget.trim()) return;
    setDiagLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ result: DiagResult }>('/api/diagnostics', {
        method: 'POST',
        body: JSON.stringify({ tool: diagTool, target: diagTarget.trim() }),
      });
      setDiagResult(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اجرای تست شبکه');
    } finally {
      setDiagLoading(false);
    }
  };

  const renderAttachments = (items: Attachment[]) => {
    if (!items || !items.length) return null;
    return (
      <div className="mt-2.5 flex flex-wrap gap-2">
        {items.map((att) => {
          const isImg = att.mimeType.startsWith('image/');
          return isImg ? (
            <button
              key={att.id}
              type="button"
              onClick={() => onOpenLightbox(att)}
              className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-right hover:border-[#0F4C81]"
            >
              <img
                src={safeHref(att.url)}
                alt={att.originalName}
                referrerPolicy="no-referrer"
                className="h-20 w-28 object-cover"
              />
              <div className="truncate px-2 py-1 text-[10px] text-slate-600 max-w-28">{att.originalName}</div>
            </button>
          ) : (
            <a
              key={att.id}
              href={safeHref(att.url)}
              download={att.originalName}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5 text-[#0F4C81]" />
              <span className="max-w-44 truncate">{att.originalName}</span>
              <span className="font-mono text-[10px] text-slate-400">({formatFileSize(att.sizeBytes)})</span>
            </a>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/45 p-3 sm:p-5 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="my-auto flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="جزئیات تیکت"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 bg-slate-50/70">
          <div className="min-w-0 flex-1">
            {ticket ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-bold tabular-nums text-[#0F4C81] ltr-inline">{ticket.code}</span>
                  <MetaDot />
                  <TicketPriorityText priority={ticket.priority} />
                  <MetaDot />
                  <TicketStatusText status={ticket.status} />
                  <OverdueNotice ticket={ticket} />
                  {ticket.createdOnBehalf && (
                    <>
                      <MetaDot />
                      <span className="text-sky-800 font-medium">ثبت‌شده توسط: {ticket.createdByName}</span>
                    </>
                  )}
                </div>
                <h2 className="mt-1 text-lg font-bold text-slate-900">{ticket.title}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>{ticket.organizationName || 'سازمان عمومی'}</span>
                  <MetaDot />
                  <span>{ticket.customerName}</span>
                  <MetaDot />
                  <span>{getCategoryLabel(ticket.category)}</span>
                  {ticket.deviceIp && (
                    <>
                      <MetaDot />
                      <span className="font-mono tabular-nums ltr-inline text-slate-800">IP: {ticket.deviceIp}</span>
                    </>
                  )}
                  {ticket.deviceName && (
                    <>
                      <MetaDot />
                      <span className="font-mono ltr-inline">{ticket.deviceName}</span>
                    </>
                  )}
                </div>
              </>
            ) : (
              <h2 className="text-base font-semibold text-slate-700">در حال بارگذاری...</h2>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isStaff && ticket?.customerMobile && (
              <a
                href={`tel:${ticket.customerMobile}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
              >
                <Phone className="h-3.5 w-3.5" />
                تماس مستقیم
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              aria-label="بستن پنجره تیکت"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">در حال دریافت اطلاعات تیکت...</div>
        ) : ticket ? (
          <>
            {/* Quick Staff Controls + Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-2.5 bg-white">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setTab('conversation')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                    tab === 'conversation' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  مکالمات ({(ticket.messages?.length || 0) + 1})
                </button>
                {isStaff && (
                  <>
                    <button
                      type="button"
                      onClick={() => setTab('technical')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                        tab === 'technical' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      یادداشت فنی و CLI
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('diagnostics')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                        tab === 'diagnostics' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      عیب‌یابی شبکه
                    </button>
                  </>
                )}
              </div>

              {isStaff && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="تخصیص کارشناس"
                    value={ticket.assignedTechId || ''}
                    onChange={(e) => void assignTech(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-[#0F4C81]"
                  >
                    <option value="">بدون کارشناس (صف آزاد)</option>
                    {technicians.map((tech) => (
                      <option key={tech.id} value={tech.id}>{tech.fullName}</option>
                    ))}
                  </select>
                  <div className="flex items-center gap-1">
                    {(['in_progress', 'answered', 'resolved', 'closed'] as TicketStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void updateStatus(st)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition whitespace-nowrap ${
                          ticket.status === st
                            ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {TICKET_STATUSES.find((s) => s.value === st)?.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  {error}
                </div>
              )}

              {tab === 'conversation' && (
                <>
                  {/* Original Request */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">{ticket.customerName} (شرح اولیه)</span>
                      <span className="font-mono tabular-nums">{formatPersianDate(ticket.createdAt)}</span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-800">{ticket.description}</p>
                    {renderAttachments(ticket.attachments)}
                  </div>

                  {/* Messages Thread */}
                  {(ticket.messages || []).map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-lg border p-4 ${
                        msg.isInternal
                          ? 'border-amber-200 bg-amber-50/60'
                          : msg.senderRole === 'system'
                            ? 'border-slate-200 bg-slate-50 text-slate-600'
                            : msg.senderRole === 'customer'
                              ? 'border-slate-200 bg-white'
                              : 'border-sky-200 bg-sky-50/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{msg.senderName}</span>
                          {msg.isInternal && (
                            <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                              <Lock className="h-3 w-3" />
                              یادداشت داخلی محرمانه
                            </span>
                          )}
                          {msg.isTechnicalNote && (
                            <span className="text-[#0F4C81] font-medium">· یادداشت فنی</span>
                          )}
                        </div>
                        <span className="font-mono tabular-nums">{formatPersianDate(msg.createdAt)}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-800">{msg.body}</p>
                      {msg.rootCause && (
                        <div className="mt-2 text-xs text-slate-700">
                          <strong>علت ریشه‌ای:</strong> {msg.rootCause}
                        </div>
                      )}
                      {msg.cliCommands && (
                        <pre dir="ltr" className="mt-2 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                          {msg.cliCommands}
                        </pre>
                      )}
                      {renderAttachments(msg.attachments)}
                    </div>
                  ))}

                  {/* Reply Box */}
                  <form onSubmit={(e) => void handleSendReply(e)} className="border-t border-slate-200 pt-4 space-y-3">
                    <textarea
                      rows={3}
                      required
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder={isInternal ? 'یادداشت محرمانه ویژه کارشناسان (برای مشتری نمایش داده نمی‌شود)...' : 'پاسخ خود را بنویسید...'}
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#0F4C81]"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4">
                        {isStaff && (
                          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                            <input
                              type="checkbox"
                              checked={isInternal}
                              onChange={(e) => setIsInternal(e.target.checked)}
                              className="h-4 w-4 rounded border-amber-400"
                            />
                            یادداشت داخلی (محرمانه)
                          </label>
                        )}
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0F4C81]">
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>{replyFiles.length > 0 ? `${replyFiles.length} فایل پیوست` : 'افزودن فایل'}</span>
                          <input
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(e) => setReplyFiles(Array.from(e.target.files || []))}
                          />
                        </label>
                      </div>
                      <button
                        type="submit"
                        disabled={sending}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sending ? 'در حال ارسال...' : isInternal ? 'ثبت یادداشت داخلی' : 'ارسال پاسخ'}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {tab === 'technical' && isStaff && (
                <form onSubmit={(e) => void handleSaveTechnicalNote(e)} className="space-y-4">
                  <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3.5 text-xs leading-6 text-slate-700">
                    علت ریشه‌ای (Root Cause) و دستورات CLI حل مشکل را اینجا ثبت کنید تا در یک کلیک به پایگاه دانش فنی سازمان تبدیل شود.
                  </div>
                  <div>
                    <label htmlFor="rc-input" className="mb-1 block text-xs font-medium text-slate-700">
                      علت ریشه‌ای (Root Cause)
                    </label>
                    <input
                      id="rc-input"
                      value={rootCause}
                      onChange={(e) => setRootCause(e.target.value)}
                      placeholder="مثال: افت توان نوری روی ماژول SFP+ یا باقی‌ماندن اسنپ‌شات قدیمی"
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label htmlFor="cli-input" className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                      <Terminal className="h-3.5 w-3.5" />
                      دستورات CLI و خروجی مهم
                    </label>
                    <textarea
                      id="cli-input"
                      dir="ltr"
                      rows={5}
                      value={cliCommands}
                      onChange={(e) => setCliCommands(e.target.value)}
                      placeholder="show interfaces transceiver detail&#10;show ip bgp summary"
                      className="w-full rounded-lg border border-slate-300 bg-slate-950 p-3.5 font-mono text-xs text-slate-100 outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label htmlFor="tnote-input" className="mb-1 block text-xs font-medium text-slate-700">
                      توضیحات تکمیلی حل مشکل
                    </label>
                    <textarea
                      id="tnote-input"
                      rows={3}
                      value={techNoteBody}
                      onChange={(e) => setTechNoteBody(e.target.value)}
                      placeholder="مراحل انجام‌شده برای بازیابی سرویس..."
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-[#0F4C81]"
                    />
                  </div>

                  {kbFeedback && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                      {kbFeedback}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => void handleConvertToKb()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81] px-4 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50"
                    >
                      <BookPlus className="h-4 w-4" />
                      تبدیل مستقیم به مستند فنی (KB)
                    </button>
                    <button
                      type="submit"
                      disabled={sending}
                      className="rounded-lg bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
                    >
                      ذخیره یادداشت فنی
                    </button>
                  </div>
                </form>
              )}

              {tab === 'diagnostics' && isStaff && (
                <div className="space-y-4">
                  <form onSubmit={(e) => void handleRunDiagnostic(e)} className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-52">
                      <label htmlFor="diag-host" className="mb-1 block text-xs font-medium text-slate-700">
                        آدرس IP یا دامنه مقصد
                      </label>
                      <input
                        id="diag-host"
                        dir="ltr"
                        required
                        value={diagTarget}
                        onChange={(e) => setDiagTarget(e.target.value)}
                        placeholder="8.8.8.8 یا router.example.ir"
                        className="w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm outline-none focus:border-[#0F4C81]"
                      />
                    </div>
                    <div>
                      <label htmlFor="diag-tool" className="mb-1 block text-xs font-medium text-slate-700">
                        ابزار عیب‌یابی
                      </label>
                      <select
                        id="diag-tool"
                        value={diagTool}
                        onChange={(e) => setDiagTool(e.target.value as 'ping' | 'traceroute' | 'port_scan')}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                      >
                        <option value="ping">Ping (تست دسترس‌پذیری TCP)</option>
                        <option value="traceroute">Traceroute / DNS Trace</option>
                        <option value="port_scan">Port Scan (پورت‌های رایج)</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={diagLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
                    >
                      <Activity className="h-4 w-4" />
                      {diagLoading ? 'در حال بررسی...' : 'اجرای تست'}
                    </button>
                  </form>

                  {diagResult ? (
                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      <div className={`px-4 py-2.5 text-xs font-semibold ${diagResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
                        {diagResult.summary}
                      </div>
                      <pre dir="ltr" className="overflow-auto bg-slate-950 p-4 font-mono text-xs leading-6 text-slate-100">
                        {diagResult.details.join('\n')}
                      </pre>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                      آدرس IP تجهیز یا دامنه را وارد کرده و تست مورد نظر را اجرا کنید.
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-sm text-rose-700">{error || 'تیکت یافت نشد.'}</div>
        )}
      </div>
    </div>
  );
};
