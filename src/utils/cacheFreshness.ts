import { UPPA_CACHE_SCHEMA_VERSION, UPPA_PLATFORM_VERSION } from '../config/appVersion';

const CACHE_SCHEMA_KEY = 'uppa_cache_schema_version';
const RELOAD_GUARD_KEY = 'uppa_reloaded_for_build';

export function getClientBuildId(): string {
  try {
    if (typeof __UPPA_BUILD_ID__ !== 'undefined' && __UPPA_BUILD_ID__) {
      return __UPPA_BUILD_ID__;
    }
  } catch {}
  return UPPA_PLATFORM_VERSION;
}

export async function purgeBrowserServiceWorkersAndCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map((reg) =>
          reg.unregister().catch(() => false)
        )
      );
    }
  } catch {}

  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(
        keys.map((key) =>
          window.caches.delete(key).catch(() => false)
        )
      );
    }
  } catch {}
}

export function clearEphemeralDataCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key === 'uppa_mitre_official_notice_v1' ||
        key === 'uppa_weather_gps_cache' ||
        key === 'UPPA_REALTIME_reportes' ||
        key === 'UPPA_REALTIME_driver_disponibilidad' ||
        key.startsWith('UPPA_REALTIME_chat_')
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
  } catch {}
}

export function ensureCleanClientCaches(): void {
  if (typeof window === 'undefined') return;

  // 1. Limpiar caches transitorios si cambió el esquema o versión del cliente
  try {
    const prevSchema = localStorage.getItem(CACHE_SCHEMA_KEY);
    if (prevSchema !== UPPA_CACHE_SCHEMA_VERSION) {
      clearEphemeralDataCaches();
      localStorage.setItem(CACHE_SCHEMA_KEY, UPPA_CACHE_SCHEMA_VERSION);
    }
  } catch {}
}

export async function triggerServiceWorkerUpdateCheck(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistration === 'function') {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.update === 'function') {
        await reg.update().catch(() => undefined);
      }
    }
  } catch {}
}

export async function checkPlatformFreshness(options?: {
  onBeforeReload?: (newVersionLabel: string) => void;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const currentBuildId = getClientBuildId();

  // Pedir verificación silenciosa de actualización al Service Worker de la PWA
  void triggerServiceWorkerUpdateCheck();

  const tryFetchJson = async (url: string): Promise<{ version?: string; buildId?: string } | null> => {
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      if (!res.ok) return null;
      return (await res.json()) as { version?: string; buildId?: string };
    } catch {
      return null;
    }
  };

  const remote = (await tryFetchJson('/api/version')) || (await tryFetchJson('/version.json'));
  if (!remote) return false;

  const remoteBuildId = String(remote.buildId || remote.version || '').trim();
  const remoteVersion = String(remote.version || '').trim();
  if (!remoteBuildId) return false;

  // En dev tanto Vite como Express usan "<version>-dev"; solo recargar si cambió la versión o en prod cambió el buildId
  const versionChanged = Boolean(remoteVersion && remoteVersion !== UPPA_PLATFORM_VERSION);
  const buildChanged =
    remoteBuildId !== currentBuildId &&
    !(currentBuildId.endsWith('-dev') && remoteBuildId.endsWith('-dev') && !versionChanged);

  if (!versionChanged && !buildChanged) {
    return false;
  }

  try {
    const alreadyReloadedFor = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (alreadyReloadedFor === remoteBuildId) {
      return false;
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, remoteBuildId);
  } catch {}

  await purgeBrowserServiceWorkersAndCaches();
  clearEphemeralDataCaches();

  options?.onBeforeReload?.(remoteVersion || remoteBuildId);

  window.setTimeout(() => {
    try {
      window.location.reload();
    } catch {
      window.location.href = window.location.pathname;
    }
  }, 550);

  return true;
}
