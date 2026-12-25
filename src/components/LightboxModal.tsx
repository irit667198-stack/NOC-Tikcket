import React, { useEffect } from 'react';
import { Download, X } from 'lucide-react';
import type { Attachment } from '../shared/types';
import { safeHref } from '../shared/utils';

interface Props {
  attachment: Attachment | null;
  onClose: () => void;
}

export const LightboxModal: React.FC<Props> = ({ attachment, onClose }) => {
  useEffect(() => {
    if (!attachment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [attachment, onClose]);

  if (!attachment) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`نمایش تصویر ${attachment.originalName}`}
    >
      <div className="relative max-h-[92vh] max-w-5xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-4 text-white">
          <span className="truncate text-sm font-medium">{attachment.originalName}</span>
          <div className="flex items-center gap-2">
            <a
              href={safeHref(attachment.url)}
              download={attachment.originalName}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/25"
            >
              <Download className="h-3.5 w-3.5" />
              دانلود
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25"
              aria-label="بستن نمایشگر"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <img
          src={safeHref(attachment.url)}
          alt={attachment.originalName}
          referrerPolicy="no-referrer"
          className="max-h-[82vh] w-auto rounded-lg border border-white/15 bg-slate-900 object-contain shadow-2xl"
        />
      </div>
    </div>
  );
};
