import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthBootstrapStatus, User } from '../shared/types';
import { normalizeDigits } from '../shared/utils';
import { PWAInstallButton } from './PWAInstallButton';

interface Props {
  bootstrap: AuthBootstrapStatus;
  onAuthenticated: (user: User, token: string) => void;
  onSetupComplete: () => void;
}

export const AuthView: React.FC<Props> = ({ bootstrap, onAuthenticated, onSetupComplete }) => {
  const [mode, setMode] = useState<'setup' | 'login' | 'register' | 'reset'>(
    bootstrap.needsSetup ? 'setup' : 'login'
  );
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [orgs, setOrgs] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);

  useEffect(() => {
    setMode(bootstrap.needsSetup ? 'setup' : 'login');
  }, [bootstrap.needsSetup]);

  useEffect(() => {
    if (mode === 'register') {
      apiRequest<{ organizations: Array<{ id: string; name: string }> }>('/api/public/organizations')
        .then((d) => setOrgs(d.organizations))
        .catch(() => {});
    }
  }, [mode]);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResetCooldown((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resetCooldown]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          mobile: normalizeDigits(mobile.trim()),
          password,
        }),
      });
      setAuthToken(res.token);
      onSetupComplete();
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در راه‌اندازی اولیه');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: normalizeDigits(identifier.trim()),
          password,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ورود به سامانه');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          mobile: normalizeDigits(mobile.trim()),
          password,
          organizationId: organizationId || null,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت‌نام مشتری');
    } finally {
      setLoading(false);
    }
  };

  const openResetMode = () => {
    setError('');
    setResetNotice('');
    setResetCode('');
    setResetNewPassword('');
    setResetStep('request');
    const candidate = normalizeDigits(identifier.trim()).replace(/[\s-]/g, '');
    if (/^(\+98|0098|0)?9\d{9}$/.test(candidate)) {
      setMobile(candidate);
    }
    setMode('reset');
  };

  const handleResetRequest = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setResetNotice('');
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({
          mobile: normalizeDigits(mobile.trim()),
        }),
      });
      setResetNotice(res.message || 'کد تایید ۶ رقمی ارسال شد.');
      setResetStep('confirm');
      setResetCooldown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ارسال کد تایید پیامکی');
    } finally {
      setLoading(false);
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetNotice('');
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; token: string; user: User }>('/api/auth/password-reset/confirm', {
        method: 'POST',
        body: JSON.stringify({
          mobile: normalizeDigits(mobile.trim()),
          code: normalizeDigits(resetCode.trim()).replace(/\D/g, ''),
          newPassword: resetNewPassword,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    } finally {
      setLoading(false);
    }
  };

  const { branding } = bootstrap;

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F4F7FA]">
      <div className="grid min-h-screen lg:grid-cols-12 items-stretch">
        {/* Right panel: Auth Form (RTL primary side) */}
        <div className="flex flex-col justify-between p-6 sm:p-10 lg:col-span-5 xl:col-span-5 bg-white/90 backdrop-blur-md border-l border-slate-200/80 z-10">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={branding.logoUrl || '/src/assets/images/brand_mark_noc_1798237397720.jpg'}
                alt={branding.siteName}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-lg border border-slate-200 object-cover shrink-0 bg-white"
              />
              <span className="truncate text-base font-bold text-slate-900">{branding.siteName}</span>
            </div>
            <PWAInstallButton />
          </div>

          <div className="mx-auto my-10 w-full max-w-md">
            {mode === 'setup' ? (
              <div>
                <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[#0F4C81]">
                  <ShieldCheck className="h-4 w-4" />
                  <span>راه‌اندازی اولیه سامانه (یک‌بار مصرف)</span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
                  تعریف حساب مدیر ارشد شبکه
                </h1>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  پایگاه داده SQLite با حالت WAL آماده است. پس از ثبت اطلاعات مدیر اصلی، این فرم به‌صورت خودکار قفل می‌شود.
                </p>

                <form onSubmit={(e) => void handleSetup(e)} className="mt-6 space-y-4">
                  <div>
                    <label htmlFor="setup-name" className="mb-1.5 block text-xs font-medium text-slate-700">
                      نام و نام خانوادگی مدیر
                    </label>
                    <input
                      id="setup-name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="مثال: مهندس علی محمدی"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="setup-email" className="mb-1.5 block text-xs font-medium text-slate-700">
                        ایمیل سازمانی
                      </label>
                      <input
                        id="setup-email"
                        type="email"
                        dir="ltr"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="admin@dehkadehweb.ir"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="setup-mobile" className="mb-1.5 block text-xs font-medium text-slate-700">
                        شماره موبایل (ارقام فارسی مجاز)
                      </label>
                      <input
                        id="setup-mobile"
                        dir="ltr"
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="09123456789"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="setup-pass" className="mb-1.5 block text-xs font-medium text-slate-700">
                      رمز عبور مدیر (حداقل ۸ کاراکتر)
                    </label>
                    <input
                      id="setup-pass"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="رمز عبور قوی انتخاب کنید"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                    />
                  </div>

                  {error && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800" role="alert">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c3d68] disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {loading ? 'در حال ایجاد حساب و قفل فرم...' : 'ثبت مدیر ارشد و ورود به کنسول NOC'}
                  </button>
                </form>
              </div>
            ) : (
              <div>
                <div className="mb-6 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => { setMode('login'); setError(''); }}
                    className={`flex-1 rounded-md py-2 text-xs font-semibold transition ${
                      mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ورود به سامانه
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMode('register'); setError(''); }}
                    className={`flex-1 rounded-md py-2 text-xs font-semibold transition ${
                      mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ثبت‌نام مشتری
                  </button>
                </div>

                {mode === 'login' ? (
                  <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
                    <div>
                      <h1 className="text-2xl font-bold text-slate-900">ورود به پرتال پشتیبانی</h1>
                      <p className="mt-1.5 text-sm text-slate-600">
                        با ایمیل یا شماره موبایل خود وارد شوید (ارقام فارسی و عربی به‌صورت خودکار تبدیل می‌شوند).
                      </p>
                    </div>
                    <div>
                      <label htmlFor="login-id" className="mb-1.5 block text-xs font-medium text-slate-700">
                        ایمیل یا شماره موبایل
                      </label>
                      <input
                        id="login-id"
                        required
                        dir="ltr"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="09123456789 یا user@company.ir"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                      />
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label htmlFor="login-pass" className="block text-xs font-medium text-slate-700">
                          رمز عبور
                        </label>
                        <button
                          type="button"
                          onClick={openResetMode}
                          className="text-[11px] font-medium text-[#0F4C81] hover:underline"
                        >
                          فراموشی یا تنظیم رمز عبور (با پیامک)
                        </button>
                      </div>
                      <input
                        id="login-pass"
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                      />
                    </div>

                    {error && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800" role="alert">
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c3d68] disabled:opacity-60"
                    >
                      <KeyRound className="h-4 w-4" />
                      {loading ? 'در حال بررسی اعتبار...' : 'ورود به میزکار'}
                    </button>
                  </form>
                ) : mode === 'reset' ? (
                  resetStep === 'request' ? (
                    <form onSubmit={(e) => void handleResetRequest(e)} className="space-y-4">
                      <div>
                        <h1 className="text-2xl font-bold text-slate-900">بازیابی یا تنظیم رمز عبور</h1>
                        <p className="mt-1.5 text-xs leading-6 text-slate-600">
                          بدون نیاز به ایمیل؛ کد تایید ۶ رقمی به شماره موبایل ثبت‌شده پیامک می‌شود. اگر ارسال پیامک هنوز فعال نیست، از مدیر شبکه بخواهید رمز عبور موقت برای شما تنظیم کند.
                        </p>
                      </div>
                      <div>
                        <label htmlFor="reset-mobile" className="mb-1.5 block text-xs font-medium text-slate-700">
                          شماره موبایل ثبت‌شده در سامانه
                        </label>
                        <input
                          id="reset-mobile"
                          dir="ltr"
                          required
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="09123456789"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                        />
                      </div>

                      {error && (
                        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800" role="alert">
                          {error}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c3d68] disabled:opacity-60"
                      >
                        <KeyRound className="h-4 w-4" />
                        {loading ? 'در حال ارسال کد...' : 'ارسال کد تایید پیامکی'}
                      </button>

                      <button
                        type="button"
                        onClick={() => { setMode('login'); setError(''); setResetNotice(''); }}
                        className="w-full text-center text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        بازگشت به صفحه ورود
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleResetConfirm(e)} className="space-y-4">
                      <div>
                        <h1 className="text-2xl font-bold text-slate-900">تایید کد و رمز جدید</h1>
                        <p className="mt-1.5 text-xs leading-6 text-slate-600">
                          کد ۶ رقمی ارسال‌شده به شماره{' '}
                          <strong className="font-mono ltr-inline text-slate-900">{normalizeDigits(mobile.trim())}</strong>{' '}
                          را همراه با رمز عبور جدید وارد کنید.
                        </p>
                      </div>

                      {resetNotice && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                          {resetNotice}
                        </div>
                      )}

                      <div>
                        <label htmlFor="reset-code" className="mb-1.5 block text-xs font-medium text-slate-700">
                          کد تایید ۶ رقمی پیامک‌شده
                        </label>
                        <input
                          id="reset-code"
                          dir="ltr"
                          inputMode="numeric"
                          required
                          maxLength={6}
                          value={resetCode}
                          onChange={(e) => setResetCode(normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 6))}
                          placeholder="123456"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-widest tabular-nums text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                        />
                      </div>

                      <div>
                        <label htmlFor="reset-new-pass" className="mb-1.5 block text-xs font-medium text-slate-700">
                          رمز عبور جدید (حداقل ۴ کاراکتر)
                        </label>
                        <input
                          id="reset-new-pass"
                          type="password"
                          required
                          minLength={4}
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          placeholder="رمز عبور جدید را وارد کنید"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                        />
                      </div>

                      {error && (
                        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800" role="alert">
                          {error}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={loading}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c3d68] disabled:opacity-60"
                      >
                        <KeyRound className="h-4 w-4" />
                        {loading ? 'در حال ثبت رمز جدید...' : 'تایید کد، تغییر رمز و ورود'}
                      </button>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          disabled={resetCooldown > 0 || loading}
                          onClick={() => void handleResetRequest()}
                          className="font-medium text-[#0F4C81] hover:underline disabled:text-slate-400 disabled:no-underline"
                        >
                          {resetCooldown > 0 ? `ارسال مجدد کد (${resetCooldown} ثانیه)` : 'ارسال مجدد کد تایید'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setResetStep('request'); setError(''); setResetNotice(''); }}
                          className="font-medium text-slate-600 hover:text-slate-900"
                        >
                          تغییر شماره موبایل
                        </button>
                      </div>
                    </form>
                  )
                ) : (
                  <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
                    <div>
                      <h1 className="text-2xl font-bold text-slate-900">عضویت مشتری جدید</h1>
                      <p className="mt-1.5 text-sm text-slate-600">
                        جهت ثبت تیکت، پیگیری لحظه‌ای تجهیزات و گفتگوی آنلاین با کارشناسان شبکه.
                      </p>
                    </div>
                    <div>
                      <label htmlFor="reg-name" className="mb-1.5 block text-xs font-medium text-slate-700">
                        نام و نام خانوادگی
                      </label>
                      <input
                        id="reg-name"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="reg-mobile" className="mb-1.5 block text-xs font-medium text-slate-700">
                          شماره موبایل
                        </label>
                        <input
                          id="reg-mobile"
                          dir="ltr"
                          required
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="0912..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                      <div>
                        <label htmlFor="reg-email" className="mb-1.5 block text-xs font-medium text-slate-700">
                          ایمیل (اختیاری)
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          dir="ltr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="reg-org" className="mb-1.5 block text-xs font-medium text-slate-700">
                        سازمان طرف قرارداد
                      </label>
                      <select
                        id="reg-org"
                        value={organizationId}
                        onChange={(e) => setOrganizationId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81]"
                      >
                        <option value="">انتخاب سازمان...</option>
                        {orgs.map((o) => (
                          <option key={o.id} value={o.id}>{o.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="reg-pass" className="mb-1.5 block text-xs font-medium text-slate-700">
                        رمز عبور (حداقل ۶ کاراکتر)
                      </label>
                      <input
                        id="reg-pass"
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0F4C81]"
                      />
                    </div>

                    {error && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800" role="alert">
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c3d68] disabled:opacity-60"
                    >
                      <UserPlus className="h-4 w-4" />
                      {loading ? 'در حال ثبت‌نام...' : 'ایجاد حساب و ورود'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span>تماس اضطراری ۲۴/۷: <strong className="font-mono tabular-nums text-slate-800 ltr-inline">{branding.emergencyPhone}</strong></span>
            <span>{branding.supportHours}</span>
          </div>
        </div>

        {/* Left panel: Architectural NOC Photography with restrained editorial copy */}
        <div className="relative hidden lg:flex lg:col-span-7 xl:col-span-7 items-end overflow-hidden bg-slate-200">
          <img
            src="/src/assets/images/noc_hero_backdrop_1798237398334.jpg"
            alt="مرکز عملیات شبکه دهکده مجازی وب"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/35 to-slate-900/10" />
          <div className="relative z-10 max-w-2xl p-12 text-white">
            <h2 className="text-3xl font-bold leading-snug text-balance">
              {branding.subtitle}
            </h2>
            <p className="mt-3 text-sm leading-7 text-slate-200">
              مدیریت یکپارچه تیکت‌های شبکه، مانیتورینگ SLA سازمان‌ها، چت آنلاین لحظه‌ای با کارشناسان شیفت، پایگاه دانش فنی و استقرار مستقل روی سرور اوبونتو با پایگاه داده SQLite (WAL).
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-6 border-t border-white/20 pt-5 text-xs text-slate-200">
              <div>
                <div className="font-mono text-xl font-bold tabular-nums text-white">{bootstrap.stats.organizations}</div>
                <div className="mt-0.5 text-slate-300">سازمان طرف قرارداد</div>
              </div>
              <div className="h-8 w-px bg-white/20" />
              <div>
                <div className="font-mono text-xl font-bold tabular-nums text-white">{bootstrap.stats.tickets}</div>
                <div className="mt-0.5 text-slate-300">پرونده و تیکت شبکه</div>
              </div>
              <div className="h-8 w-px bg-white/20" />
              <div className="flex items-center gap-1.5 text-sky-200">
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>اتصال آنی SSE و اعلان ملی‌پیامک / بله / تلگرام</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
