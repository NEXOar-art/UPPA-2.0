import { useCallback, useEffect, useState } from 'react';

export type SurfaceThemeMode = 'dark' | 'light';
export type SurfaceThemeScope = 'chat' | 'forms';

const STORAGE_KEYS: Record<SurfaceThemeScope, string> = {
  chat: 'uppa_surface_theme_chat',
  forms: 'uppa_surface_theme_forms',
};

const SYNC_EVENT_NAME = 'uppa-surface-theme-change';

function readStoredTheme(scope: SurfaceThemeScope): SurfaceThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const val = window.localStorage.getItem(STORAGE_KEYS[scope]);
    return val === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function useSurfaceTheme(scope: SurfaceThemeScope) {
  const [theme, setThemeState] = useState<SurfaceThemeMode>(() => readStoredTheme(scope));

  useEffect(() => {
    setThemeState(readStoredTheme(scope));

    const handleSync = (event: Event) => {
      const custom = event as CustomEvent<{ scope: SurfaceThemeScope; theme: SurfaceThemeMode }>;
      if (custom.detail?.scope === scope) {
        setThemeState(custom.detail.theme === 'light' ? 'light' : 'dark');
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS[scope]) {
        setThemeState(event.newValue === 'light' ? 'light' : 'dark');
      }
    };

    window.addEventListener(SYNC_EVENT_NAME, handleSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT_NAME, handleSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, [scope]);

  const setTheme = useCallback(
    (next: SurfaceThemeMode) => {
      setThemeState(next);
      try {
        window.localStorage.setItem(STORAGE_KEYS[scope], next);
      } catch {
        // Ignorar errores de almacenamiento privado
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(SYNC_EVENT_NAME, {
            detail: { scope, theme: next },
          })
        );
      }
    },
    [scope]
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [setTheme, theme]);

  return {
    theme,
    isLight: theme === 'light',
    setTheme,
    toggleTheme,
  };
}
