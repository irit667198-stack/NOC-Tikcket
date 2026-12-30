import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CheckSquare,
  Inbox,
  KeyRound,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import type { BrandingSettings, User } from '../shared/types';
import { ROLE_LABELS } from '../shared/utils';
import { PWAInstallButton } from './PWAInstallButton';

export type AppView = 'tickets' | 'kb' | 'tasks' | 'reports' | 'settings';

interface Props {
  user: User;
  branding: BrandingSettings;
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onOpenCreateTicket: () => void;
  onOpenChatWorkbench: () => void;
  unreadChatCount: number;
  alertBanner: { text: string; tone: 'info' | 'warn' } | null;
  onDismissAlert: () => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<Props> = ({
  user,
  branding,
  activeView,
  onChangeView,
  onOpenCreateTicket,
  onOpenChatWorkbench,
  unreadChatCount,
  alertBanner,
  onDismissAlert,
  onOpenChangePassword,
  onLogout,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isStaff = user.role === 'admin' || user.role === 'technician';

  const navItems: Array<{ id: AppView; label: string; icon: React.ReactNode; show: boolean }> = [
    {
      id: 'tickets',
      label: user.role === 'customer' ? 'تیکت‌های من' : 'میزکار تیکت‌ها',
      icon: <Inbox className="h-4 w-4 shrink-0" />,
      show: true,
    },
    {
      id: 'kb',
      label: 'پایگاه دانش فنی',
      icon: <BookOpen className="h-4 w-4 shrink-0" />,
      show: true,
    },
    {
      id: 'tasks',
      label: 'وظایف و یادآورها',
      icon: <CheckSquare className="h-4 w-4 shrink-0" />,
      show: isStaff,
    },
    {
      id: 'reports',
      label: 'گزارش و تحلیل SLA',
      icon: <BarChart3 className="h-4 w-4 shrink-0" />,
      show: isStaff,
    },
    {
      id: 'settings',
      label: 'کنسول مدیریت و استقرار',
      icon: <Settings className="h-4 w-4 shrink-0" />,
      show: user.role === 'admin',
    },
  ];

  const visibleNav = navItems.filter((i) => i.show);
  const currentTitle = visibleNav.find((i) => i.id === activeView)?.label || 'سامانه پشتیبانی';

  const handleSelect = (id: AppView) => {
    onChangeView(id);
    setDrawerOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[#F4F7FA]">
      {/* Mobile Sidebar Overlay */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-xs lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 right-0 z-50 flex w-72 flex-col border-l border-slate-200/90 glass-surface-strong transition-transform duration-200 lg:static lg:translate-x-0 ${
          drawerOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-slate-200/70 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={branding.logoUrl || '/src/assets/images/brand_mark_noc_1798237397720.jpg'}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-md border border-slate-200 object-cover bg-white shrink-0"
            />
            <span className="text-[13px] font-bold leading-tight text-slate-900">{branding.siteName}</span>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="بستن منو"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="منوی اصلی">
          {visibleNav.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-[#0F4C81] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}

          {isStaff && (
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onOpenChatWorkbench();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100/90 hover:text-slate-900 whitespace-nowrap"
            >
              <span className="flex items-center gap-3">
                <MessageSquare className="h-4 w-4 shrink-0 text-sky-700" />
                <span>چت آنلاین زنده</span>
              </span>
              {unreadChatCount > 0 && (
                <span className="font-mono text-xs font-bold tabular-nums text-rose-700">
                  {unreadChatCount} جدید
                </span>
              )}
            </button>
          )}
        </nav>

        <div className="border-t border-slate-200/70 p-4">
          <div className="flex items-center gap-3">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full border border-slate-200 object-cover shrink-0"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                {user.fullName.slice(0, 1)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-slate-900">{user.fullName}</div>
              <div className="truncate text-xs text-slate-500">{ROLE_LABELS[user.role]}</div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenChangePassword();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81] hover:underline"
              >
                <KeyRound className="h-3.5 w-3.5" />
                تغییر رمز
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-rose-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                خروج
              </button>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-slate-400 ltr-inline">
              {branding.emergencyPhone}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 glass-surface px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="باز کردن منو"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-bold text-slate-900 whitespace-nowrap">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>
            <button
              type="button"
              onClick={onOpenCreateTicket}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0c3d68] whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              {isStaff ? 'ثبت تیکت (مشتری)' : 'تیکت جدید'}
            </button>
          </div>
        </header>

        {/* Live SSE Alert Banner */}
        {alertBanner && (
          <div
            className={`no-print flex items-center justify-between gap-3 border-b px-4 py-2.5 text-xs font-medium sm:px-6 ${
              alertBanner.tone === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-sky-200 bg-sky-50 text-sky-900'
            }`}
            role="status"
            aria-live="polite"
          >
            <span>{alertBanner.text}</span>
            <button
              type="button"
              onClick={onDismissAlert}
              className="rounded p-1 hover:bg-black/5"
              aria-label="بستن اعلان"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 print-full">
          {children}
        </main>

        <footer className="no-print border-t border-slate-200/70 bg-white/60 px-4 py-3 text-xs text-slate-500 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{branding.footerNote}</span>
            <span>
              پشتیبانی اضطراری ۲۴/۷:{' '}
              <strong className="font-mono tabular-nums text-slate-800 ltr-inline">
                {branding.emergencyPhone}
              </strong>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};
