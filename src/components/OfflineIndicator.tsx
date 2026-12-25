import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-lg"
      role="status"
      aria-live="polite"
    >
      <WifiOff className="h-4 w-4 text-amber-700" />
      <span>حالت آفلاین — ارتباط با سرور برقرار نیست؛ داده‌های کش‌شده نمایش داده می‌شوند.</span>
    </div>
  );
};
