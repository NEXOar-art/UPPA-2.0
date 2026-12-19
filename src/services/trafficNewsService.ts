import { CorridorId } from '../types';

export type TrafficNewsSeverity = 'rojo' | 'amarillo';

export type TrafficNewsSourceId =
  | '360noticia'
  | 'lavozdezarate'
  | 'eldiadeescobar'
  | 'infobae';

export interface TrafficNewsAlertItem {
  id: string;
  sourceId: TrafficNewsSourceId;
  sourceLabel: string;
  category:
    | 'alto_impacto'
    | 'paro_transporte'
    | 'corte_ruta'
    | 'accidente_choque'
    | 'clima_calzada'
    | 'protesta_vial';
  severity: TrafficNewsSeverity;
  tag: string;
  headline: string;
  summary: string;
  affectedCorridors: Array<CorridorId | 'all'>;
  publishedAtMs: number;
}

export interface TrafficNewsResponsePayload {
  items: TrafficNewsAlertItem[];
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

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;

let cachedPayload: TrafficNewsResponsePayload | null = null;
let cachedExpiresAt = 0;
let inFlightFetch: Promise<TrafficNewsResponsePayload | null> | null = null;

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
 * Filtra inteligentemente las noticias viales y de alto impacto para la línea de colectivo activa.
 * Los eventos críticos/nacionales (paro nacional, saqueos, estado de sitio, cortes de Ruta 9 / Panamericana)
 * tienen etiqueta 'all' y se publican en TODAS las líneas.
 */
export function filterTrafficAlertsForCorridor(
  items: TrafficNewsAlertItem[],
  corridorId?: CorridorId
): TrafficNewsAlertItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const filtered = corridorId
    ? items.filter(
        (item) =>
          item.affectedCorridors.includes('all') ||
          item.affectedCorridors.includes(corridorId)
      )
    : items;

  const rank = (s: TrafficNewsSeverity) => (s === 'rojo' ? 2 : 1);
  return [...filtered]
    .sort((a, b) => {
      const sDiff = rank(b.severity) - rank(a.severity);
      if (sDiff !== 0) return sDiff;
      return b.publishedAtMs - a.publishedAtMs;
    })
    .slice(0, 5);
}
