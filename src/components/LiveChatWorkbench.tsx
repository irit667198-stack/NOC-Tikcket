import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Send, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ChatMessage, ChatSession, Ticket } from '../shared/types';
import { formatRelativeTimeFa } from '../shared/utils';

interface Props {
  open: boolean;
  sessions: ChatSession[];
  onClose: () => void;
  onSessionsChange: (sessions: ChatSession[]) => void;
  onConvertedTicket: (ticket: Ticket) => void;
}

export const LiveChatWorkbench: React.FC<Props> = ({
  open,
  sessions,
  onClose,
  onSessionsChange,
  onConvertedTicket,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (!selectedId && sessions.length > 0) {
      setSelectedId(sessions[0].id);
    }
  }, [open, sessions, selectedId]);

  useEffect(() => {
    if (!open || !selectedId) return;
    setLoading(true);
    apiRequest<{ session: ChatSession; messages: ChatMessage[] }>(
      `/api/chat/sessions/${selectedId}/messages`
    )
      .then((d) => {
        setMessages(d.messages);
        onSessionsChange(
          sessions.map((s) => (s.id === selectedId ? { ...s, unreadForStaff: 0 } : s))
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در دریافت پیام‌ها'))
      .finally(() => setLoading(false));
  }, [open, selectedId]);

  if (!open) return null;

  const activeSession = sessions.find((s) => s.id === selectedId) || null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !draft.trim()) return;
    setError('');
    try {
      const res = await apiRequest<{ message: ChatMessage; session: ChatSession }>(
        `/api/chat/sessions/${activeSession.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body: draft.trim(), asStaff: true }),
        }
      );
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      onSessionsChange(sessions.map((s) => (s.id === res.session.id ? res.session : s)));
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارسال پاسخ');
    }
  };

  const handleConvert = async () => {
    if (!activeSession) return;
    setConverting(true);
    setError('');
    try {
      const res = await apiRequest<{ ticket: Ticket; session: ChatSession }>(
        `/api/chat/sessions/${activeSession.id}/convert-to-ticket`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onSessionsChange(sessions.map((s) => (s.id === res.session.id ? res.session : s)));
      onConvertedTicket(res.ticket);
      const refreshed = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/chat/sessions/${activeSession.id}/messages`
      );
      setMessages(refreshed.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تبدیل چت به تیکت');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[600px] max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="میزکار چت آنلاین زنده"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">میزکار چت آنلاین زنده</h2>
            <p className="text-xs text-slate-500">پاسخگویی آنی و تبدیل یک‌کلیکی گفتگو به تیکت رسمی</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            aria-label="بستن میزکار چت"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid flex-1 overflow-hidden md:grid-cols-12">
          {/* Sessions List */}
          <div className="overflow-y-auto border-l border-slate-200 bg-slate-50/50 md:col-span-4">
            {sessions.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">هنوز گفتگوی فعالی ثبت نشده است.</div>
            ) : (
              <div className="divide-y divide-slate-200/70">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full p-3.5 text-right transition hover:bg-sky-50 ${
                      selectedId === s.id ? 'bg-sky-50' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">{s.visitorName}</span>
                      {s.unreadForStaff > 0 && (
                        <span className="font-mono text-[11px] font-bold text-rose-700">{s.unreadForStaff}</span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">{s.organizationName || 'بازدیدکننده'}</div>
                    <div className="mt-1 truncate text-xs text-slate-600">{s.lastMessageText || '—'}</div>
                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                      <span>{formatRelativeTimeFa(s.lastMessageAt)}</span>
                      {s.convertedTicketCode && (
                        <span className="font-mono text-[#0F4C81] ltr-inline">{s.convertedTicketCode}</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Active Chat Conversation */}
          <div className="flex flex-col overflow-hidden md:col-span-8">
            {activeSession ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{activeSession.visitorName}</div>
                    <div className="text-[11px] text-slate-500">
                      {activeSession.organizationName || '—'} ·{' '}
                      <span className="font-mono ltr-inline">{activeSession.visitorMobile || 'بدون موبایل'}</span>
                    </div>
                  </div>
                  {activeSession.convertedTicketCode ? (
                    <span className="font-mono text-xs font-semibold text-emerald-700 ltr-inline">
                      تیکت: {activeSession.convertedTicketCode}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={converting}
                      onClick={() => void handleConvert()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50 disabled:opacity-60"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      {converting ? 'در حال تبدیل...' : 'تبدیل به تیکت رسمی'}
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto bg-slate-50/40 p-4 space-y-2.5">
                  {loading ? (
                    <div className="py-8 text-center text-xs text-slate-500">در حال بارگذاری...</div>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`max-w-[82%] rounded-lg p-3 text-xs leading-6 ${
                          m.senderType === 'staff'
                            ? 'mr-auto bg-[#0F4C81] text-white'
                            : m.senderType === 'system'
                              ? 'mx-auto border border-emerald-200 bg-emerald-50 text-emerald-900'
                              : 'ml-auto border border-slate-200 bg-white text-slate-800'
                        }`}
                      >
                        <div className="mb-0.5 text-[10px] opacity-75">{m.senderName}</div>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    ))
                  )}
                </div>

                {error && <div className="bg-rose-50 px-4 py-1.5 text-xs text-rose-700">{error}</div>}

                <form onSubmit={(e) => void handleSend(e)} className="flex items-center gap-2 border-t border-slate-200 p-3">
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="پاسخ کارشناس..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    ارسال
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-500">
                یک گفتگو را از ستون سمت راست انتخاب کنید.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
