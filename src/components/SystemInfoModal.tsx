import React, { useState } from 'react';
import { Check, Copy, Download, Terminal, X } from 'lucide-react';
import { GET_SYSTEM_INFO_BAT_CONTENT } from '../shared/utils';
import { triggerTextDownload } from '../lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const SystemInfoModal: React.FC<Props> = ({ open, onClose }) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(GET_SYSTEM_INFO_BAT_CONTENT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleDownload = () => {
    triggerTextDownload('Get-System-Info.bat', GET_SYSTEM_INFO_BAT_CONTENT, 'application/bat;charset=utf-8');
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="راهنمای دریافت نام کامپیوتر و آدرس IP"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-[#0F4C81]" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">راهنمای درج نام سیستم و آدرس IP</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                اسکریپت خودکار ویندوز برای استخراج دقیق Hostname، آدرس IPv4، گیت‌وی و DNS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ol className="mt-4 list-decimal space-y-1.5 pr-5 text-sm leading-6 text-slate-700">
          <li>فایل <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs ltr-inline">Get-System-Info.bat</code> را دانلود و روی سیستم دارای مشکل اجرا کنید.</li>
          <li>مشخصات سیستم (Hostname، نام کاربر و آدرس IP) به‌صورت خودکار در کلیپ‌بورد کپی می‌شود.</li>
          <li>اطلاعات را با کلیدهای <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs ltr-inline">Ctrl+V</code> در کادر تجهیز فرم تیکت جای‌گذاری کنید.</li>
        </ol>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500">متن اسکریپت Get-System-Info.bat</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'کپی شد' : 'کپی اسکریپت'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0c3d68]"
            >
              <Download className="h-3.5 w-3.5" />
              دانلود فایل bat
            </button>
          </div>
        </div>

        <pre
          dir="ltr"
          className="mt-2 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-5 text-slate-100"
        >
          {GET_SYSTEM_INFO_BAT_CONTENT}
        </pre>
      </div>
    </div>
  );
};
