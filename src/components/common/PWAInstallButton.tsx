import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'menu' | 'toast';
  onAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'menu',
  onAction,
}) => {
  const { isInstallable, isInstalled, isIOS, isToastDismissed, install, dismissToast } =
    usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onAction?.();
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (variant === 'toast') {
    if (!isInstallable || isToastDismissed) {
      return null;
    }
    return (
      <div className="fixed top-[calc(3.4rem+env(safe-area-inset-top,0px))] sm:top-[calc(3.9rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[48] max-w-[calc(100vw-1.5rem)] w-[320px] uppa-blur-pop">
        <div className="flex items-center gap-2.5 rounded-2xl uppa-glass-ios border border-sky-400/45 px-2.5 py-2 shadow-2xl">
          <img
            src="/pwa-192x192.png"
            alt="UPPA"
            className="w-9 h-9 rounded-xl shrink-0 border border-white/15 object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-black text-white leading-tight truncate">
              Instalar UPPA en tu celular
            </p>
            <p className="text-[10px] text-[#9299A5] leading-tight truncate">
              Acceso directo en pantalla de inicio
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallClick()}
            className="px-2.5 py-1.5 rounded-xl bg-[#FFF19A] text-[#101114] text-[10px] font-black shrink-0 cursor-pointer hover:brightness-95 active:scale-95 transition-all"
          >
            Instalar
          </button>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Cerrar aviso de instalación"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[#9299A5] hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  const iosModal = showIOSGuide && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl uppa-glass-ios border border-white/20 p-5 space-y-4 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <img
                src="/apple-touch-icon.png"
                alt="UPPA"
                className="w-12 h-12 rounded-2xl border border-white/15 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-black leading-tight">
                  Instalar UPPA en iPhone / iPad
                </h3>
                <p className="text-[11px] text-[#9299A5]">
                  Agregala como app en tu pantalla de inicio
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Cerrar"
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs text-white/90">
              <div className="flex items-center gap-2.5 rounded-2xl bg-white/5 border border-white/10 p-3">
                <Share className="w-4 h-4 text-sky-300 shrink-0" />
                <span>
                  1. Tocá el botón <strong>Compartir</strong> en la barra de Safari.
                </span>
              </div>
              <div className="flex items-center gap-2.5 rounded-2xl bg-white/5 border border-white/10 p-3">
                <PlusSquare className="w-4 h-4 text-[#FFF19A] shrink-0" />
                <span>
                  2. Deslizá y elegí <strong>Agregar a pantalla de inicio</strong>.
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowIOSGuide(false);
                onAction?.();
              }}
              className="w-full min-h-[44px] rounded-2xl bg-[#FFF19A] text-[#101114] font-black text-xs cursor-pointer hover:brightness-95 transition-all"
            >
              Entendido
            </button>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        className="w-full min-h-[44px] text-left px-3 py-2 rounded-xl text-xs font-black text-white bg-[#0C121E] hover:border-sky-400/80 border border-sky-400/45 flex items-center justify-between gap-2.5 transition-all cursor-pointer"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="UPPA"
            className="w-6 h-6 rounded-lg shrink-0 border border-white/15 object-cover"
          />
          <span className="truncate">
            {isIOS && !isInstallable ? 'Instalar en iPhone' : 'Instalar App UPPA'}
          </span>
        </span>
        <Download className="w-4 h-4 text-sky-300 shrink-0" />
      </button>

      {iosModal}
    </>
  );
};
