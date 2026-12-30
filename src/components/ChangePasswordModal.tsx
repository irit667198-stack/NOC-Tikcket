import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { User } from '../shared/types';

interface Props {
  open: boolean;
  user: User;
  onClose: () => void;
  onChanged: (updatedUser: User) => void;
}

export const ChangePasswordModal: React.FC<Props> = ({ open, user, onClose, onChanged }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const needsCurrent = user.hasPassword !== false && !user.mustChangePassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (needsCurrent && !currentPassword) {
      setError('لطفاً رمز عبور فعلی خود را وارد کنید.');
      return;
    }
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
        body: JSON.stringify({
          ...(needsCurrent ? { currentPassword } : {}),
          newPassword,
          confirmPassword,
        }),
      });
      onChanged(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-sky-50 p-2 text-[#0F4C81]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">تغییر رمز عبور</h3>
              <p className="mt-0.5 text-xs text-slate-500">{user.fullName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800" role="alert">
            {error}
          </div>
        )}

        {needsCurrent && (
          <div>
            <label htmlFor="modal-curr-pass" className="mb-1 block text-xs font-medium text-slate-700">
              رمز عبور فعلی
            </label>
            <input
              id="modal-curr-pass"
              type={showPassword ? 'text' : 'password'}
              required
              autoFocus
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="رمز عبور فعلی خود را وارد کنید"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
            />
          </div>
        )}

        <div>
          <label htmlFor="modal-new-pass" className="mb-1 block text-xs font-medium text-slate-700">
            رمز عبور جدید (حداقل ۴ کاراکتر)
          </label>
          <div className="relative">
            <input
              id="modal-new-pass"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={4}
              autoFocus={!needsCurrent}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="رمز عبور دلخواه شما"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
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
          <label htmlFor="modal-confirm-pass" className="mb-1 block text-xs font-medium text-slate-700">
            تکرار رمز عبور جدید
          </label>
          <input
            id="modal-confirm-pass"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={4}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="رمز عبور جدید را دوباره وارد کنید"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-sky-100"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            انصراف
          </button>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60"
          >
            {loading ? 'در حال ذخیره...' : 'ذخیره رمز جدید'}
          </button>
        </div>
      </form>
    </div>
  );
};
