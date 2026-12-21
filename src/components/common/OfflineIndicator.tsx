import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[112px] sm:bottom-[146px] lg:bottom-[86px] left-1/2 -translate-x-1/2 z-[52] pointer-events-none max-w-[calc(100vw-1.5rem)]"
    >
      <div className="flex items-center gap-2 rounded-xl bg-amber-500/95 text-[#101114] border border-amber-200/70 px-3 py-1.5 text-[11px] font-black shadow-xl backdrop-blur-md">
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span className="whitespace-nowrap">Sin conexión · Usando datos guardados</span>
      </div>
    </div>
  );
};
