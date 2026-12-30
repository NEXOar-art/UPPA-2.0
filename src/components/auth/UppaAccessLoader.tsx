import React from 'react';

interface UppaAccessLoaderProps {
  label?: string;
  compact?: boolean;
}

export const UppaAccessLoader: React.FC<UppaAccessLoaderProps> = ({
  label = 'Cargando acceso UPPA...',
  compact = false,
}) => {
  return (
    <div
      className={`w-full flex flex-col items-center justify-center bg-gradient-to-b from-[#F8FAFC] via-[#F2F6F8] to-[#EEF3F6] text-[#0B1C26] uppa-auth-editorial-font ${
        compact ? 'min-h-[260px] py-10 px-6 rounded-3xl' : 'min-h-screen px-6'
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="w-full max-w-[320px] flex flex-col items-center gap-5">
        {/* Barra segmentada tricolor animada */}
        <div
          className="relative w-full h-[14px] rounded-full bg-[#E1E6EB] p-[2px] shadow-inner overflow-hidden"
          aria-hidden="true"
        >
          <div className="uppa-access-bar-runner relative h-full w-[70%] rounded-full flex items-center p-[1px] bg-white/90">
            <span className="h-full w-1/3 rounded-l-full bg-[#FCE071]" />
            <span className="h-full w-1/3 bg-[#84CBE4] -ml-[2px] rounded-full" />
            <span className="h-full w-1/3 rounded-r-full bg-[#EF4A4A] -ml-[2px]" />
          </div>
        </div>

        {/* Tarjeta blanca con spinner y etiqueta */}
        <div className="w-full bg-white rounded-2xl px-6 py-4 border border-slate-200/70 shadow-[0_10px_28px_rgba(15,23,42,0.08)] flex items-center justify-center gap-3">
          <span
            className="w-5 h-5 rounded-full border-[2.25px] border-[#DCE3EA] border-t-[#0B1C26] animate-spin shrink-0"
            aria-hidden="true"
          />
          <span className="text-[15px] font-medium tracking-[-0.01em] text-[#0B1C26] whitespace-nowrap">
            {label}
          </span>
        </div>
      </div>
    </div>
  );
};
