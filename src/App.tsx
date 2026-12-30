import { useCallback, useEffect, useState } from 'react';
import { AuthView } from './components/AuthView';
import { ForcePasswordChangeView } from './components/ForcePasswordChangeView';
import { Layout, type AppView } from './components/Layout';
import { TicketsView } from './components/TicketsView';
import { CreateTicketModal } from './components/CreateTicketModal';
import { TicketDetailModal } from './components/TicketDetailModal';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { ReportsView } from './components/ReportsView';
import { TasksView } from './components/TasksView';
import { AdminSettingsView } from './components/AdminSettingsView';
import { LiveChatWidget } from './components/LiveChatWidget';
import { LiveChatWorkbench } from './components/LiveChatWorkbench';
import { LightboxModal } from './components/LightboxModal';
import { SystemInfoModal } from './components/SystemInfoModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { apiRequest, getAuthToken, playNocAlertChime, setAuthToken } from './lib/api';
import type {
  Attachment,
  AuthBootstrapStatus,
  ChatSession,
  KnowledgeDoc,
  Organization,
  TechTask,
  Ticket,
  TicketStatus,
  User,
} from './shared/types';

export default function App() {
  const [bootstrap, setBootstrap] = useState<AuthBootstrapStatus | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [bootError, setBootError] = useState('');

  const [activeView, setActiveView] = useState<AppView>('tickets');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [scope, setScope] = useState<'all' | 'mine' | 'unassigned'>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [kbDocs, setKbDocs] = useState<KnowledgeDoc[]>([]);
  const [tasks, setTasks] = useState<TechTask[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [chatWorkbenchOpen, setChatWorkbenchOpen] = useState(false);
  const [lightboxAttachment, setLightboxAttachment] = useState<Attachment | null>(null);
  const [systemInfoOpen, setSystemInfoOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [alertBanner, setAlertBanner] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiRequest<AuthBootstrapStatus>('/api/bootstrap');
      setBootstrap(data);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'خطا در اتصال به سرور NOC');
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const [, me] = await Promise.all([
          loadBootstrap(),
          apiRequest<{ user: User }>('/api/auth/me').catch(() => null),
        ]);
        if (active && me?.user) {
          setUser(me.user);
        }
      } finally {
        if (active) setAuthChecking(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadBootstrap]);

  const loadTickets = useCallback(async () => {
    if (!user) return;
    setTicketsLoading(true);
    try {
      const params = new URLSearchParams({ scope, status: statusFilter, search });
      const data = await apiRequest<{ tickets: Ticket[] }>(`/api/tickets?${params.toString()}`);
      setTickets(data.tickets);
    } catch {
      // ignore transient error
    } finally {
      setTicketsLoading(false);
    }
  }, [user, scope, statusFilter, search]);

  const loadOrganizations = useCallback(async () => {
    if (!user) return;
    try {
      const d = await apiRequest<{ organizations: Organization[] }>('/api/organizations');
      setOrganizations(d.organizations);
    } catch {
      // ignore
    }
  }, [user]);

  const loadUsers = useCallback(async () => {
    if (!user || user.role === 'customer') return;
    try {
      const d = await apiRequest<{ users: User[] }>('/api/users');
      setUsers(d.users);
    } catch {
      // ignore
    }
  }, [user]);

  const loadKbDocs = useCallback(async () => {
    if (!user) return;
    try {
      const d = await apiRequest<{ docs: KnowledgeDoc[] }>('/api/kb');
      setKbDocs(d.docs);
    } catch {
      // ignore
    }
  }, [user]);

  const loadTasks = useCallback(async () => {
    if (!user || user.role === 'customer') return;
    try {
      const d = await apiRequest<{ tasks: TechTask[] }>('/api/tasks');
      setTasks(d.tasks);
    } catch {
      // ignore
    }
  }, [user]);

  const loadChatSessions = useCallback(async () => {
    if (!user || user.role === 'customer') return;
    try {
      const d = await apiRequest<{ sessions: ChatSession[] }>('/api/chat/sessions');
      setChatSessions(d.sessions);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    void loadOrganizations();
    void loadKbDocs();
    if (user.role !== 'customer') {
      void loadUsers();
      void loadTasks();
      void loadChatSessions();
    }
  }, [user, loadOrganizations, loadKbDocs, loadUsers, loadTasks, loadChatSessions]);

  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    void loadTickets();
  }, [user, loadTickets]);

  // Real-time SSE Connection (works with in-memory Bearer token OR HttpOnly cookie after refresh)
  useEffect(() => {
    const token = getAuthToken();
    if (!user || user.mustChangePassword) return;
    const esUrl = token ? `/api/events?token=${encodeURIComponent(token)}` : '/api/events';
    const es = new EventSource(esUrl, { withCredentials: true });

    es.addEventListener('ticket:created', (ev) => {
      try {
        const d = JSON.parse(ev.data) as { code: string; title: string; priority: string };
        playNocAlertChime();
        setAlertBanner({ text: `تیکت جدید ثبت شد: ${d.code} (${d.priority}) — ${d.title}`, tone: 'info' });
        void loadTickets();
      } catch {
        // ignore
      }
    });

    es.addEventListener('ticket:updated', () => {
      void loadTickets();
    });

    es.addEventListener('alert:overdue', (ev) => {
      try {
        const d = JSON.parse(ev.data) as { message: string };
        playNocAlertChime();
        setAlertBanner({ text: d.message, tone: 'warn' });
      } catch {
        // ignore
      }
    });

    es.addEventListener('chat:session', (ev) => {
      try {
        const incoming = JSON.parse(ev.data) as ChatSession;
        if (incoming.unreadForStaff > 0) playNocAlertChime();
        setChatSessions((prev) => {
          const exists = prev.some((s) => s.id === incoming.id);
          const next = exists
            ? prev.map((s) => (s.id === incoming.id ? incoming : s))
            : [incoming, ...prev];
          return next.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('branding:updated', (ev) => {
      try {
        const b = JSON.parse(ev.data);
        setBootstrap((prev) => (prev ? { ...prev, branding: b } : prev));
      } catch {
        // ignore
      }
    });

    return () => es.close();
  }, [user, loadTickets]);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setActiveView('tickets');
    setSelectedTicketId(null);
    void loadBootstrap();
  };

  const handleQuickStatus = async (id: string, status: TicketStatus) => {
    try {
      await apiRequest(`/api/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      void loadTickets();
    } catch {
      // ignore
    }
  };

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 shadow-sm">
          <h1 className="text-base font-bold text-rose-800">خطا در اتصال به سرور سامانه NOC</h1>
          <p className="mt-2 text-xs text-slate-600">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!bootstrap || authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-500">در حال بارگذاری سامانه پشتیبانی دهکده مجازی وب...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthView
          bootstrap={bootstrap}
          onAuthenticated={(u, token) => {
            setAuthToken(token);
            setUser(u);
          }}
          onSetupComplete={() => {
            setBootstrap((prev) => (prev ? { ...prev, needsSetup: false } : prev));
          }}
        />
        <LiveChatWidget user={null} chatConfig={bootstrap.liveChatPublic} />
        <OfflineIndicator />
      </>
    );
  }

  if (user.mustChangePassword) {
    return (
      <>
        <ForcePasswordChangeView
          user={user}
          branding={bootstrap.branding}
          onChanged={(updated) => {
            setUser(updated);
            setAlertBanner({ text: 'رمز عبور جدید شما با موفقیت ثبت شد.', tone: 'info' });
          }}
          onLogout={() => void handleLogout()}
        />
        <OfflineIndicator />
      </>
    );
  }

  const technicians = users.filter((u) => u.role === 'admin' || u.role === 'technician');
  const unreadChatCount = chatSessions.reduce((acc, s) => acc + (s.unreadForStaff || 0), 0);

  return (
    <>
      <Layout
        user={user}
        branding={bootstrap.branding}
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenCreateTicket={() => setCreateOpen(true)}
        onOpenChatWorkbench={() => setChatWorkbenchOpen(true)}
        unreadChatCount={unreadChatCount}
        alertBanner={alertBanner}
        onDismissAlert={() => setAlertBanner(null)}
        onOpenChangePassword={() => setChangePasswordOpen(true)}
        onLogout={() => void handleLogout()}
      >
        {activeView === 'tickets' && (
          <TicketsView
            user={user}
            tickets={tickets}
            loading={ticketsLoading}
            scope={scope}
            statusFilter={statusFilter}
            search={search}
            onChangeScope={setScope}
            onChangeStatus={setStatusFilter}
            onChangeSearch={setSearch}
            onOpenTicket={(id) => setSelectedTicketId(id)}
            onQuickStatus={(id, st) => void handleQuickStatus(id, st)}
            onOpenCreate={() => setCreateOpen(true)}
            onOpenSystemInfo={() => setSystemInfoOpen(true)}
          />
        )}

        {activeView === 'kb' && (
          <KnowledgeBaseView
            user={user}
            docs={kbDocs}
            organizations={organizations}
            onRefresh={() => void loadKbDocs()}
            onBack={() => setActiveView('tickets')}
          />
        )}

        {activeView === 'tasks' && user.role !== 'customer' && (
          <TasksView
            tasks={tasks}
            technicians={technicians}
            organizations={organizations}
            onRefresh={() => void loadTasks()}
          />
        )}

        {activeView === 'reports' && user.role !== 'customer' && (
          <ReportsView
            organizations={organizations}
            onBack={() => setActiveView('tickets')}
          />
        )}

        {activeView === 'settings' && user.role === 'admin' && (
          <AdminSettingsView
            organizations={organizations}
            users={users}
            branding={bootstrap.branding}
            onRefreshOrgs={() => void loadOrganizations()}
            onRefreshUsers={() => void loadUsers()}
            onBrandingUpdated={(b) => setBootstrap((prev) => (prev ? { ...prev, branding: b } : prev))}
            onDataImported={() => {
              void loadTickets();
              void loadKbDocs();
              void loadTasks();
              void loadBootstrap();
            }}
            onFactoryResetComplete={(mode) => {
              if (mode === 'full') {
                setAuthToken(null);
                setUser(null);
                setActiveView('tickets');
                setSelectedTicketId(null);
                void loadBootstrap();
              } else {
                setSelectedTicketId(null);
                void loadOrganizations();
                void loadUsers();
                void loadTickets();
                void loadKbDocs();
                void loadTasks();
                void loadBootstrap();
              }
            }}
          />
        )}
      </Layout>

      <CreateTicketModal
        open={createOpen}
        user={user}
        organizations={organizations}
        onClose={() => setCreateOpen(false)}
        onCreated={(t) => {
          setAlertBanner({ text: `تیکت ${t.code} با موفقیت ثبت شد.`, tone: 'info' });
          void loadTickets();
        }}
        onOpenSystemInfo={() => setSystemInfoOpen(true)}
      />

      <TicketDetailModal
        ticketId={selectedTicketId}
        user={user}
        technicians={technicians}
        onClose={() => setSelectedTicketId(null)}
        onUpdated={() => void loadTickets()}
        onOpenLightbox={(att) => setLightboxAttachment(att)}
        onKbCreated={() => void loadKbDocs()}
      />

      {user.role !== 'customer' ? (
        <LiveChatWorkbench
          open={chatWorkbenchOpen}
          sessions={chatSessions}
          onClose={() => setChatWorkbenchOpen(false)}
          onSessionsChange={setChatSessions}
          onConvertedTicket={(t) => {
            setAlertBanner({ text: `گفتگو به تیکت رسمی ${t.code} تبدیل شد.`, tone: 'info' });
            void loadTickets();
          }}
        />
      ) : (
        <LiveChatWidget user={user} chatConfig={bootstrap.liveChatPublic} />
      )}

      <LightboxModal attachment={lightboxAttachment} onClose={() => setLightboxAttachment(null)} />
      <SystemInfoModal open={systemInfoOpen} onClose={() => setSystemInfoOpen(false)} />
      <ChangePasswordModal
        open={changePasswordOpen}
        user={user}
        onClose={() => setChangePasswordOpen(false)}
        onChanged={(updated) => {
          setUser(updated);
          setAlertBanner({ text: 'رمز عبور شما با موفقیت تغییر کرد.', tone: 'info' });
        }}
      />
      <OfflineIndicator />
    </>
  );
}
