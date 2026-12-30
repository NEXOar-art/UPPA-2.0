import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISSED_KEY = 'uppa_pwa_install_toast_dismissed';

interface SharedPwaState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  initialized: boolean;
}

const state: SharedPwaState = {
  deferredPrompt: null,
  isInstalled: false,
  isIOS: false,
  isAndroid: false,
  isMobile: false,
  initialized: false,
};

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches
    ) {
      return true;
    }
  } catch {}
  if ((window.navigator as unknown as { standalone?: boolean }).standalone === true) {
    return true;
  }
  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return true;
  }
  return false;
}

function initSharedPwaListeners() {
  if (typeof window === 'undefined' || state.initialized) return;
  state.initialized = true;

  const ua = (window.navigator.userAgent || '').toLowerCase();
  state.isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  state.isAndroid = /android/.test(ua);
  state.isMobile =
    state.isIOS ||
    state.isAndroid ||
    /mobile|opera mini|iemobile|blackberry|silk/.test(ua) ||
    window.innerWidth <= 768;

  state.isInstalled = detectStandalone();

  // Comprobar si la PWA ya figura instalada (API estándar en Chromium/Android)
  const navWithApps = window.navigator as unknown as {
    getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string }>>;
  };
  if (!state.isInstalled && typeof navWithApps.getInstalledRelatedApps === 'function') {
    navWithApps
      .getInstalledRelatedApps()
      .then((apps) => {
        if (Array.isArray(apps) && apps.length > 0 && !state.isInstalled) {
          state.isInstalled = true;
          state.deferredPrompt = null;
          notifyListeners();
        }
      })
      .catch(() => {});
  }

  const handleBeforeInstallPrompt = (e: Event) => {
    e.preventDefault();
    state.deferredPrompt = e as BeforeInstallPromptEvent;
    // Si el navegador vuelve a ofrecer instalación (ej. fue desinstalada), reactivar opción
    state.isInstalled = detectStandalone();
    notifyListeners();
  };

  const handleAppInstalled = () => {
    state.isInstalled = true;
    state.deferredPrompt = null;
    notifyListeners();
  };

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);

  const displayQueries = [
    '(display-mode: standalone)',
    '(display-mode: fullscreen)',
    '(display-mode: minimal-ui)',
  ];
  displayQueries.forEach((queryStr) => {
    try {
      const mq = window.matchMedia(queryStr);
      const onChange = (e: MediaQueryListEvent) => {
        if (e.matches) {
          state.isInstalled = true;
          state.deferredPrompt = null;
          notifyListeners();
        }
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange);
      }
    } catch {}
  });
}

// Iniciar listeners lo antes posible para no perder beforeinstallprompt
if (typeof window !== 'undefined') {
  initSharedPwaListeners();
}

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [isToastDismissed, setIsToastDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    initSharedPwaListeners();
    const bump = () => setTick((t) => t + 1);
    listeners.add(bump);

    const onResize = () => {
      const nextMobile =
        state.isIOS ||
        state.isAndroid ||
        window.innerWidth <= 768;
      if (nextMobile !== state.isMobile) {
        state.isMobile = nextMobile;
        notifyListeners();
      }
    };
    window.addEventListener('resize', onResize, { passive: true });

    // Re-sincronizar al montar (por si display-mode o prompt cambiaron antes del mount)
    const nowStandalone = detectStandalone();
    if (nowStandalone !== state.isInstalled && nowStandalone) {
      state.isInstalled = true;
      state.deferredPrompt = null;
    }
    bump();

    return () => {
      listeners.delete(bump);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    if (!state.deferredPrompt) return false;
    try {
      const promptEvent = state.deferredPrompt;
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        state.isInstalled = true;
        state.deferredPrompt = null;
        notifyListeners();
        return true;
      }
    } catch {}
    return false;
  }, []);

  const dismissToast = useCallback(() => {
    setIsToastDismissed(true);
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {}
  }, []);

  return {
    isInstallable: Boolean(state.deferredPrompt),
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    isAndroid: state.isAndroid,
    isMobile: state.isMobile,
    isToastDismissed,
    install,
    dismissToast,
  };
}
