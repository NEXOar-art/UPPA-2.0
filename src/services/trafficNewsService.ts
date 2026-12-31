import { CorridorId } from '../types';
import { isGlobalTrafficNewsItem } from '../utils/eventSegmentation';

export type TrafficNewsSeverity = 'rojo' | 'amarillo';

export type TrafficNewsSourceId =
  | '360noticia'
  | 'lavozdezarate'
  | 'eldiadeescobar'
  | 'infobae'
  | 'diariodelujan';

export interface TrafficNewsAlertItem {
  id: string;
  sourceId: TrafficNewsSourceId;
  sourceLabel: string;
  category:
    | 'alto_impacto'
    | 'paro_transporte'
    | 'corte_ruta'
    | 'desvio_transporte'
    | 'obras_viales'
    | 'accidente_choque'
    | 'clima_calzada'
    | 'protesta_vial';
  severity: TrafficNewsSeverity;
  tag: string;
  headline: string;
  summary: string;
  affectedCorridors: Array<CorridorId | 'all'>;
  publishedAtMs: number;
  firstSeenAtMs?: number;
  lastSeenAtMs?: number;
  isStillActive?: boolean;
  isPersisting?: boolean;
}

export interface ScheduledTrafficNewsAlert {
  item: TrafficNewsAlertItem;
  displayPhase: 'new' | 'repeat';
  repeatHourIndex: number;
  exposureBadge: string;
}

export interface TrafficNewsHeadlineItem {
  title: string;
  publishedAtMs: number;
}

export interface TrafficNewsResponsePayload {
  items: TrafficNewsAlertItem[];
  sourceHeadlines?: Partial<Record<TrafficNewsSourceId, TrafficNewsHeadlineItem[]>>;
  sourcesChecked: Array<{
    id: TrafficNewsSourceId;
    label: string;
    ok: boolean;
    fetchedVia: 'direct' | 'rss' | 'rss_index' | 'error';
    extractedCount: number;
  }>;
  fetchedAt: number;
  cached: boolean;
}

// Reglas de exposición y rotación en banner:
// - Noticia nueva: prioridad inmediata durante 20 min desde su detección.
// - Noticia antigua vigente: se repite cada 30 min (ventana de 15 min) durante un máximo de 8 hs.
// - Si deja de figurar vigente en la fuente o cumple 8 hs, sale automáticamente para dar lugar a noticias nuevas y datos de usuarios.
export const NEWS_INITIAL_EXPOSURE_MS = 20 * 60 * 1000;
export const NEWS_REPEAT_INTERVAL_MS = 30 * 60 * 1000;
export const NEWS_REPEAT_WINDOW_MS = 15 * 60 * 1000;
export const NEWS_MAX_PERSISTENCE_MS = 8 * 60 * 60 * 1000;

export const TRAFFIC_NEWS_POLL_INTERVAL_MS = 10 * 60 * 1000;
const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;

let cachedPayload: TrafficNewsResponsePayload | null = null;
let cachedExpiresAt = 0;
let inFlightFetch: Promise<TrafficNewsResponsePayload | null> | null = null;

export function getLastTrafficNewsFetchedAt(): number {
  return cachedPayload?.fetchedAt || 0;
}

export function getCachedTrafficNewsPayload(): TrafficNewsResponsePayload | null {
  return cachedPayload;
}

export async function fetchTrafficNewsAlerts(
  force = false
): Promise<TrafficNewsResponsePayload | null> {
  const now = Date.now();
  if (!force && cachedPayload && cachedExpiresAt > now) {
    return cachedPayload;
  }
  if (!force && inFlightFetch) {
    return inFlightFetch;
  }

  const run = async (): Promise<TrafficNewsResponsePayload | null> => {
    try {
      const url = force ? '/api/news/traffic-alerts?force=1' : '/api/news/traffic-alerts';
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        return cachedPayload;
      }
      const json = (await res.json()) as { ok?: boolean; data?: TrafficNewsResponsePayload };
      if (!json?.ok || !json?.data || !Array.isArray(json.data.items)) {
        return cachedPayload;
      }
      cachedPayload = json.data;
      cachedExpiresAt = Date.now() + CLIENT_CACHE_TTL_MS;
      return json.data;
    } catch {
      return cachedPayload;
    } finally {
      inFlightFetch = null;
    }
  };

  inFlightFetch = run();
  return inFlightFetch;
}

/**
 * Garantiza que la información de diarios y páginas públicas no tenga más de `maxAgeMs` (10 min por defecto).
 * Si está vencida o aún no se cargó, solicita una actualización inmediata al servidor antes de responder.
 */
export async function ensureFreshTrafficNewsAlerts(
  maxAgeMs: number = TRAFFIC_NEWS_POLL_INTERVAL_MS,
  forceServer = false
): Promise<TrafficNewsResponsePayload | null> {
  const now = Date.now();
  const hasLoadedHeadlines = Boolean(
    cachedPayload?.sourceHeadlines && Object.keys(cachedPayload.sourceHeadlines).length > 0
  );
  const isFresh =
    Boolean(cachedPayload) &&
    hasLoadedHeadlines &&
    typeof cachedPayload?.fetchedAt === 'number' &&
    now - cachedPayload.fetchedAt < maxAgeMs;

  if (isFresh) {
    return cachedPayload;
  }
  return fetchTrafficNewsAlerts(forceServer);
}

/**
 * Filtra las noticias viales y de alto impacto aplicables al corredor indicado.
 */
export function filterTrafficAlertsForCorridor(
  items: TrafficNewsAlertItem[],
  corridorId?: CorridorId
): TrafficNewsAlertItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const filtered = corridorId
    ? items.filter(
        (item) =>
          item.isStillActive !== false &&
          (isGlobalTrafficNewsItem(item) ||
            item.affectedCorridors.includes(corridorId))
      )
    : items.filter((item) => item.isStillActive !== false);

  const rank = (s: TrafficNewsSeverity) => (s === 'rojo' ? 2 : 1);
  return [...filtered].sort((a, b) => {
    const sDiff = rank(b.severity) - rank(a.severity);
    if (sDiff !== 0) return sDiff;
    return (b.firstSeenAtMs || b.publishedAtMs) - (a.firstSeenAtMs || a.publishedAtMs);
  });
}

/**
 * Programa de forma inteligente qué noticias externas aparecen en el banner en `nowMs`:
 * - Prioriza siempre noticias NUEVAS (primeros 20 min desde `firstSeenAtMs`).
 * - Las noticias antiguas que siguen vigentes en la fuente se repiten cada 30 min (ventana de 15 min) hasta 8 hs máximo.
 * - Pasadas las 8 hs o al perder vigencia (`isStillActive === false`), se retiran para dar lugar a nuevas noticias y eventos de usuarios.
 */
export function selectScheduledBannerTrafficAlerts(
  items: TrafficNewsAlertItem[],
  corridorId: CorridorId | undefined,
  nowMs: number = Date.now()
): ScheduledTrafficNewsAlert[] {
  const candidates = filterTrafficAlertsForCorridor(items, corridorId);
  const scheduled: ScheduledTrafficNewsAlert[] = [];

  for (const item of candidates) {
    const anchorMs = item.firstSeenAtMs || item.publishedAtMs || nowMs;
    const ageMs = Math.max(0, nowMs - anchorMs);

    // Expirar estrictamente a las 8 hs desde su primera publicación/detección
    if (ageMs >= NEWS_MAX_PERSISTENCE_MS) {
      continue;
    }

    // Ventana inicial de noticia nueva: protagonismo inmediato
    if (ageMs < NEWS_INITIAL_EXPOSURE_MS) {
      const remMin = Math.max(1, Math.ceil((NEWS_INITIAL_EXPOSURE_MS - ageMs) / 60000));
      scheduled.push({
        item,
        displayPhase: 'new',
        repeatHourIndex: 0,
        exposureBadge: `NUEVA · ${remMin}m`,
      });
      continue;
    }

    // Paros nacionales, estado de sitio y alertas críticas rojas (incl. clima severo) siguen visibles mientras estén vigentes
    if (
      item.severity === 'rojo' &&
      (item.category === 'paro_transporte' ||
        item.category === 'alto_impacto' ||
        item.category === 'clima_calzada' ||
        isGlobalTrafficNewsItem(item))
    ) {
      const hourIdx = Math.floor(ageMs / (60 * 60 * 1000));
      scheduled.push({
        item,
        displayPhase: 'repeat',
        repeatHourIndex: hourIdx,
        exposureBadge: hourIdx > 0 ? `VIGENTE · ${hourIdx}h/8h` : 'VIGENTE',
      });
      continue;
    }

    // Noticia vigente (accidentes, desvíos, obras viales, clima diario): rotación continua cada 30 min durante 8 hs
    const cyclePos = ageMs % NEWS_REPEAT_INTERVAL_MS;
    if (cyclePos < NEWS_REPEAT_WINDOW_MS) {
      const hourIdx = Math.floor(ageMs / (60 * 60 * 1000));
      scheduled.push({
        item,
        displayPhase: 'repeat',
        repeatHourIndex: hourIdx,
        exposureBadge: hourIdx > 0 ? `ACTIVA · ${hourIdx}h/8h` : 'ACTIVA',
      });
    }
  }

  const sevRank = (s: TrafficNewsSeverity) => (s === 'rojo' ? 2 : 1);
  scheduled.sort((a, b) => {
    // Noticias nuevas siempre antes que repeticiones
    if (a.displayPhase !== b.displayPhase) {
      return a.displayPhase === 'new' ? -1 : 1;
    }
    const sDiff = sevRank(b.item.severity) - sevRank(a.item.severity);
    if (sDiff !== 0) return sDiff;
    const aTime = a.item.firstSeenAtMs || a.item.publishedAtMs;
    const bTime = b.item.firstSeenAtMs || b.item.publishedAtMs;
    return bTime - aTime;
  });

  // Si pocas noticias quedaron dentro de ventana, completar con las vigentes más recientes del corredor
  if (scheduled.length < 4 && candidates.length > scheduled.length) {
    const pickedIds = new Set(scheduled.map((s) => s.item.id));
    for (const item of candidates) {
      if (scheduled.length >= 6) break;
      if (pickedIds.has(item.id)) continue;
      const anchorMs = item.firstSeenAtMs || item.publishedAtMs || nowMs;
      const ageMs = Math.max(0, nowMs - anchorMs);
      if (ageMs >= NEWS_MAX_PERSISTENCE_MS) continue;
      const hourIdx = Math.floor(ageMs / (60 * 60 * 1000));
      scheduled.push({
        item,
        displayPhase: 'repeat',
        repeatHourIndex: hourIdx,
        exposureBadge: hourIdx > 0 ? `VIGENTE · ${hourIdx}h/8h` : 'VIGENTE',
      });
      pickedIds.add(item.id);
    }
  }

  // Mostrar hasta 6 noticias relevantes activas en el banner (priorizando nuevas y críticas)
  const freshItems = scheduled.filter((s) => s.displayPhase === 'new').slice(0, 4);
  const repeatSlots = Math.max(0, 6 - freshItems.length);
  const repeatItems = scheduled
    .filter((s) => s.displayPhase === 'repeat')
    .slice(0, Math.min(3, repeatSlots === 0 ? 1 : repeatSlots));

  return [...freshItems, ...repeatItems];
}
