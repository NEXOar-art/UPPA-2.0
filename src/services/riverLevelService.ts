export type RiverAlertStatus = 'normal' | 'alerta' | 'evacuacion';
export type RiverTrendDirection = 'subiendo' | 'bajando' | 'estable';

export interface ZarateRiverLevelData {
  station: string;
  river: string;
  heightMeters: number | null;
  heightLabel: string;
  status: RiverAlertStatus;
  statusLabel: string;
  statusColorHex: string;
  alertLevelMeters: number;
  evacuationLevelMeters: number;
  percentOfAlert: number | null;
  trend: RiverTrendDirection;
  trendSymbol: '↑' | '↓' | '→';
  trendSummary: string;
  delta24hLabel: string;
  delta7dLabel: string;
  readingLabel: string;
  prefecturaLabel: string;
  distanceToAlertLabel: string;
  sourceUrl: string;
  sourceAttribution: string;
  fetchedAt: number;
  cached?: boolean;
}

export const RIVER_POLL_INTERVAL_MS = 10 * 60 * 1000;
const REFRESH_JITTER_MS = 15 * 1000;

type RiverListener = (data: ZarateRiverLevelData) => void;

let cachedRiverData: ZarateRiverLevelData | null = null;
let cachedRiverExpiresAt = 0;
let inFlightRiverFetch: Promise<ZarateRiverLevelData | null> | null = null;
let globalRiverTimer: number | null = null;
const riverListeners = new Set<RiverListener>();

function notifyRiverListeners(data: ZarateRiverLevelData): void {
  riverListeners.forEach((cb) => {
    try {
      cb(data);
    } catch {
      // Aislar errores de suscriptores individuales
    }
  });
}

function ensureRiverPollTimer(): void {
  if (typeof window === 'undefined' || globalRiverTimer !== null) return;
  globalRiverTimer = window.setInterval(() => {
    if (riverListeners.size === 0) return;
    void fetchZarateRiverLevel(true);
  }, RIVER_POLL_INTERVAL_MS);
}

export function getCachedZarateRiverLevel(): ZarateRiverLevelData | null {
  return cachedRiverData;
}

export function subscribeZarateRiverLevel(listener: RiverListener): () => void {
  riverListeners.add(listener);
  ensureRiverPollTimer();
  if (cachedRiverData) {
    try {
      listener(cachedRiverData);
    } catch {
      // Ignorar error inicial
    }
  }
  return () => {
    riverListeners.delete(listener);
    if (riverListeners.size === 0 && globalRiverTimer !== null) {
      window.clearInterval(globalRiverTimer);
      globalRiverTimer = null;
    }
  };
}

export async function fetchZarateRiverLevel(force = false): Promise<ZarateRiverLevelData | null> {
  const now = Date.now();
  if (!force && cachedRiverData && cachedRiverExpiresAt > now) {
    return cachedRiverData;
  }
  if (!force && inFlightRiverFetch) {
    return inFlightRiverFetch;
  }

  const run = async (): Promise<ZarateRiverLevelData | null> => {
    try {
      const qs = force ? `?force=1&_t=${Date.now()}` : `?_t=${Date.now()}`;
      const res = await fetch(`/api/river/zarate${qs}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
        },
      });
      if (!res.ok) return cachedRiverData;
      const json = (await res.json()) as { ok?: boolean; data?: ZarateRiverLevelData };
      if (!json?.ok || !json?.data || !json.data.heightLabel) {
        return cachedRiverData;
      }
      cachedRiverData = json.data;
      cachedRiverExpiresAt = Date.now() + (RIVER_POLL_INTERVAL_MS - REFRESH_JITTER_MS);
      notifyRiverListeners(json.data);
      return json.data;
    } catch {
      return cachedRiverData;
    } finally {
      inFlightRiverFetch = null;
    }
  };

  inFlightRiverFetch = run();
  return inFlightRiverFetch;
}
