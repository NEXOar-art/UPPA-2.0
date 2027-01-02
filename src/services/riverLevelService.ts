export type RiverAlertStatus = 'normal' | 'alerta' | 'evacuacion';
export type RiverAlertTier = 'normal' | 'alto' | 'alerta' | 'evacuacion';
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

export interface RiverAlertPresentation {
  tier: RiverAlertTier;
  severityRank: 0 | 1 | 2 | 3;
  isHighAlert: boolean;
  statusLabel: string;
  shortBadge: string;
  mapTag: string;
  headline: string;
  excessLabel: string;
  accentHex: string;
  glowHex: string;
  badgeBg: string;
  badgeBorder: string;
  rippleDurationSec: number;
  percentOfAlert: number;
}

function formatMetersEs(meters: number): string {
  return `${meters.toFixed(2).replace('.', ',')} m`;
}

export function getRiverAlertPresentation(data: ZarateRiverLevelData): RiverAlertPresentation {
  const alertMeters =
    Number.isFinite(data.alertLevelMeters) && data.alertLevelMeters > 0
      ? data.alertLevelMeters
      : 2.2;
  const evacMeters =
    Number.isFinite(data.evacuationLevelMeters) && data.evacuationLevelMeters > alertMeters
      ? data.evacuationLevelMeters
      : 2.4;
  const h =
    typeof data.heightMeters === 'number' && Number.isFinite(data.heightMeters)
      ? data.heightMeters
      : null;

  const computedPct =
    data.percentOfAlert !== null && Number.isFinite(data.percentOfAlert)
      ? Math.max(0, Math.round(data.percentOfAlert))
      : h !== null
      ? Math.max(0, Math.round((h / alertMeters) * 100))
      : 0;

  if (data.status === 'evacuacion' || (h !== null && h >= evacMeters)) {
    const excessCm = h !== null ? Math.round((h - evacMeters) * 100) : null;
    return {
      tier: 'evacuacion',
      severityRank: 3,
      isHighAlert: true,
      statusLabel: 'Evacuación',
      shortBadge: 'EVACUACIÓN RÍO',
      mapTag: 'EVACUACIÓN',
      headline: `Superó nivel de evacuación (${formatMetersEs(evacMeters)})`,
      excessLabel:
        excessCm !== null && excessCm > 0
          ? `+${excessCm} cm sobre evacuación`
          : `En nivel de evacuación (${formatMetersEs(evacMeters)})`,
      accentHex: '#ef4444',
      glowHex: '#dc2626',
      badgeBg: 'rgba(239,68,68,0.26)',
      badgeBorder: 'rgba(239,68,68,0.88)',
      rippleDurationSec: 1.15,
      percentOfAlert: computedPct,
    };
  }

  if (data.status === 'alerta' || (h !== null && h >= alertMeters)) {
    const excessCm = h !== null ? Math.round((h - alertMeters) * 100) : null;
    const toEvacCm = h !== null ? Math.max(0, Math.round((evacMeters - h) * 100)) : null;
    return {
      tier: 'alerta',
      severityRank: 2,
      isHighAlert: true,
      statusLabel: 'Alerta',
      shortBadge: 'ALERTA RÍO',
      mapTag: 'ALERTA',
      headline: `Superó nivel de alerta (${formatMetersEs(alertMeters)})`,
      excessLabel:
        excessCm !== null && excessCm > 0
          ? `+${excessCm} cm sobre alerta${toEvacCm !== null ? ` · faltan ${toEvacCm} cm p/ evacuación` : ''}`
          : toEvacCm !== null
          ? `Faltan ${toEvacCm} cm para evacuación`
          : '',
      accentHex: '#f59e0b',
      glowHex: '#d97706',
      badgeBg: 'rgba(245,158,11,0.25)',
      badgeBorder: 'rgba(245,158,11,0.88)',
      rippleDurationSec: 1.55,
      percentOfAlert: computedPct,
    };
  }

  if (computedPct >= 90) {
    const toAlertCm = h !== null ? Math.max(0, Math.round((alertMeters - h) * 100)) : null;
    return {
      tier: 'alto',
      severityRank: 1,
      isHighAlert: true,
      statusLabel: 'Nivel alto',
      shortBadge: 'RÍO ALTO',
      mapTag: 'ALTO',
      headline:
        toAlertCm !== null
          ? `Nivel alto · faltan ${toAlertCm} cm para alerta`
          : `Nivel alto · ${computedPct}% de la alerta`,
      excessLabel: `${computedPct}% del nivel de alerta (${formatMetersEs(alertMeters)})`,
      accentHex: '#facc15',
      glowHex: '#ca8a04',
      badgeBg: 'rgba(250,204,21,0.20)',
      badgeBorder: 'rgba(250,204,21,0.82)',
      rippleDurationSec: 2.0,
      percentOfAlert: computedPct,
    };
  }

  return {
    tier: 'normal',
    severityRank: 0,
    isHighAlert: false,
    statusLabel: 'Normal',
    shortBadge: 'Normal',
    mapTag: '',
    headline: 'Nivel normal',
    excessLabel: '',
    accentHex: '#38bdf8',
    glowHex: '#0284c7',
    badgeBg: 'rgba(14,165,233,0.20)',
    badgeBorder: 'rgba(56,189,248,0.70)',
    rippleDurationSec: 2.6,
    percentOfAlert: computedPct,
  };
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
