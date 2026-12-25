import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ChatMessage, ChatSession, User } from '../shared/types';
import { formatPersianDate } from '../shared/utils';

interface Props {
  user: User | null;
  chatConfig: {
    title: string;
    welcome: string;
    offlineMode: boolean;
    offlineMessage: string;
  };
}

export const LiveChatWidget: React.FC<Props> = ({ user, chatConfig }) => {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [visitorName, setVisitorName] = useState(user?.fullName || '');
  const [visitorMobile, setVisitorMobile] = useState(user?.mobile || '');
  const [orgName, setOrgName] = useState(user?.organizationName || '');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  useEffect(() => {
    if (!session) return;
    const es = new EventSource(`/api/events?chatSessionId=${encodeURIComponent(session.id)}`);
    es.addEventListener('chat:message', (ev) => {
      try {
        const data = JSON.parse(ev.data) as { sessionId: string; message: ChatMessage; session: ChatSession };
        if (data.sessionId === session.id) {
          setMessages((prev) =>
            prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
          );
          setSession(data.session);
        }
      } catch {
        // ignore parse errors
      }
    });
    es.addEventListener('chat:session', (ev) => {
      try {
        const s = JSON.parse(ev.data) as ChatSession;
        if (s.id === session.id) setSession(s);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [session?.id]);

  const handleStartOrSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setSending(true);
    setError('');
    try {
      if (!session) {
        const res = await apiRequest<{ session: ChatSession; messages: ChatMessage[] }>('/api/chat/sessions', {
          method: 'POST',
          body: JSON.stringify({
            visitorName: visitorName.trim() || user?.fullName || 'مشتری',
            visitorMobile: visitorMobile.trim() || user?.mobile || '',
            organizationName: orgName.trim() || user?.organizationName || '',
            customerId: user?.id || null,
            initialMessage: draft.trim(),
          }),
        });
        setSession(res.session);
        setMessages(res.messages);
        setDraft('');
      } else {
        const res = await apiRequest<{ message: ChatMessage; session: ChatSession }>(
          `/api/chat/sessions/${session.id}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({
              body: draft.trim(),
              senderName: visitorName.trim() || user?.fullName || 'مشتری',
              asStaff: false,
            }),
          }
        );
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
        setSession(res.session);
        setDraft('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارسال پیام');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="no-print fixed bottom-5 left-5 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-[#0F4C81] px-4 py-3 text-xs font-semibold text-white shadow-lg transition hover:bg-[#0c3d68]"
          aria-label="باز کردن چت آنلاین پشتیبانی"
        >
          <MessageCircle className="h-4 w-4" />
          <span>چت آنلاین NOC</span>
        </button>
      ) : (
        <div
          className="flex h-[460px] w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
          role="dialog"
          aria-label={chatConfig.title}
        >
          <div className="flex items-center justify-between bg-[#0F4C81] px-4 py-3 text-white">
            <div>
              <div className="text-sm font-bold">{chatConfig.title}</div>
              <div className="text-[11px] text-sky-100">
                {chatConfig.offlineMode ? 'حالت آفلاین فعال' : 'پاسخگویی آنلاین کارشناسان شیفت'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-white/80 hover:bg-white/15 hover:text-white"
              aria-label="بستن چت آنلاین"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto bg-slate-50 p-3 space-y-2.5">
            <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs leading-5 text-slate-700">
              {chatConfig.offlineMode ? chatConfig.offlineMessage : chatConfig.welcome}
            </div>

            {!session && !user && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <input
                  value={visitorName}
                  onChange={(e) => setVisitorName(e.target.value)}
                  placeholder="نام و نام خانوادگی"
                  className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
                />
                <input
                  dir="ltr"
                  value={visitorMobile}
                  onChange={(e) => setVisitorMobile(e.target.value)}
                  placeholder="0912..."
                  className="w-full rounded border border-slate-200 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[#0F4C81]"
                />
                <input
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="نام سازمان (اختیاری)"
                  className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#0F4C81]"
                />
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[88%] rounded-lg p-2.5 text-xs leading-5 ${
                  m.senderType === 'customer'
                    ? 'mr-auto bg-[#0F4C81] text-white'
                    : m.senderType === 'system'
                      ? 'mx-auto border border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'ml-auto border border-slate-200 bg-white text-slate-800'
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] opacity-75">
                  <span>{m.senderName}</span>
                  <span className="font-mono tabular-nums">{formatPersianDate(m.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            ))}

            {session?.convertedTicketCode && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-center text-[11px] font-medium text-sky-900">
                تبدیل‌شده به تیکت رسمی: <span className="font-mono font-bold ltr-inline">{session.convertedTicketCode}</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {error && (
            <div className="border-t border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-800">{error}</div>
          )}

          <form onSubmit={(e) => void handleStartOrSend(e)} className="flex items-center gap-2 border-t border-slate-200 bg-white p-2.5">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="پیام خود را بنویسید..."
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]"
            />
            <button
              type="submit"
              disabled={sending}
              className="rounded-lg bg-[#0F4C81] p-2 text-white hover:bg-[#0c3d68] disabled:opacity-60"
              aria-label="ارسال پیام چت"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
