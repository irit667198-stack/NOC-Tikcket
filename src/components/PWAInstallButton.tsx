import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-medium text-white transition hover:bg-[#0c3d68] whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        نصب اپلیکیشن
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 whitespace-nowrap shrink-0"
      >
        <Smartphone className="h-3.5 w-3.5 text-[#0F4C81]" />
        نصب وب‌اپ
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="راهنمای نصب اپلیکیشن"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">نصب سامانه پشتیبانی روی دستگاه</h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="بستن راهنما"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
              {isIOS ? (
                <>
                  <p>برای نصب در آیفون / آیپد (Safari):</p>
                  <ol className="list-decimal space-y-1.5 pr-5">
                    <li>روی دکمه <strong>Share</strong> در نوار پایین مرورگر بزنید.</li>
                    <li>گزینه <strong>Add to Home Screen</strong> را انتخاب کنید.</li>
                    <li>در پایان دکمه <strong>Add</strong> را بزنید.</li>
                  </ol>
                </>
              ) : (
                <>
                  <p>برای نصب وب‌اپلیکیشن روی اندروید، ویندوز یا مک:</p>
                  <ol className="list-decimal space-y-1.5 pr-5">
                    <li>در مرورگر Chrome یا Edge منوی سه‌نقطه را باز کنید.</li>
                    <li>گزینه <strong>Install App</strong> یا <strong>Add to Home screen</strong> را انتخاب کنید.</li>
                  </ol>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-[#0F4C81] py-2.5 text-sm font-medium text-white hover:bg-[#0c3d68]"
            >
              متوجه شدم
            </button>
          </div>
        </div>
      )}
    </>
  );
};
