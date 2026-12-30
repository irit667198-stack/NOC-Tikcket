import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { BrandingSettings, User } from '../shared/types';

interface Props {
  user: User;
  branding: BrandingSettings;
  onChanged: (updatedUser: User) => void;
  onLogout: () => void;
}

export const ForcePasswordChangeView: React.FC<Props> = ({ user, branding, onChanged, onLogout }) => {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword.length < 4) {
      setError('رمز عبور جدید باید حداقل ۴ کاراکتر باشد.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('رمز عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; user: User }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword, confirmPassword }),
      });
      onChanged(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F4F7FA] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 sm:p-8 shadow-lg space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={branding.logoUrl || '/src/assets/images/brand_mark_noc_1798237397720.jpg'}
              alt={branding.siteName}
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-lg border border-slate-200 object-cover shrink-0 bg-white"
            />
            <span className="truncate text-sm font-bold text-slate-900">{branding.siteName}</span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <LogOut className="h-3.5 w-3.5" />
            خروج
          </button>
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-semibold text-amber-900">
            <ShieldCheck className="h-3.5 w-3.5" />
            ورود با رمز عبور موقت
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {user.fullName} گرامی، رمز عبور جدید خود را انتخاب کنید
          </h1>
          <p className="text-xs leading-6 text-slate-600">
            چون با رمز موقت وارد شده‌اید، پیش از ورود به میزکار یک رمز عبور شخصی (حداقل ۴ کاراکتر) تعیین کنید تا از این پس با آن وارد شوید.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="force-new-pass" className="mb-1.5 block text-xs font-medium text-slate-700">
              رمز عبور جدید (حداقل ۴ کاراکتر)
            </label>
            <div className="relative">
              <input
                id="force-new-pass"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={4}
                autoFocus
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="رمز عبور دلخواه شما"
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute left-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="force-confirm-pass" className="mb-1.5 block text-xs font-medium text-slate-700">
              تکرار رمز عبور جدید
            </label>
            <input
              id="force-confirm-pass"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={4}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="رمز عبور جدید را دوباره وارد کنید"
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
            {loading ? 'در حال ذخیره رمز جدید...' : 'ثبت رمز جدید و ورود به سامانه'}
          </button>
        </form>
      </div>
    </div>
  );
};
