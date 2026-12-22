import { CorridorId, MapEvent } from '../types';
import { isZarateLujanEvent } from '../data/zarateLujanRoute';
import { isZarateEscobarEvent } from '../data/zarateEscobarRoute';
import { isLinea194Event } from '../data/linea194Route';
import { isLinea204Event } from '../data/linea204Route';
import { isLimaZarateEvent } from '../data/limaZarateRoute';
import { isColectoraMapEvent } from './colectoraTraffic';

function normText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const GLOBAL_ALL_LINES_PATTERN =
  /\b(paro nacional|paro general|paro total|paro de colectivos|paro de transporte|paro de choferes|paro de trenes|huelga nacional|huelga general|sin colectivos|no circulan colectivos|paralizacion del transporte|paro de la uta|uta paro|estado de sitio|toque de queda|saqueo|saqueos|estallido social|emergencia nacional|alerta roja nacional|corte total panamericana|panamericana cortada|corte total de ruta 9|ruta 9 cortada totalmente)\b/;

/**
 * Detecta si un evento de mapa o reporte afecta a TODAS las líneas de colectivos
 * e inclusive al Tren Mitre (ej. paro nacional, estado de sitio, huelga general).
 */
export function isGlobalAllLinesMapEvent(
  ev: Pick<MapEvent, 'title' | 'description' | 'streetAddress' | 'routeId' | 'ruta'>
): boolean {
  if (ev.routeId === 'all' || ev.ruta === 'all') return true;
  const text = normText(`${ev.title || ''} ${ev.description || ''} ${ev.streetAddress || ''}`);
  return GLOBAL_ALL_LINES_PATTERN.test(text);
}

/**
 * Detecta si una noticia externa vial afecta a todas las líneas y al Tren Mitre.
 */
export function isGlobalTrafficNewsItem(item: {
  affectedCorridors?: Array<CorridorId | 'all'>;
  category?: string;
  headline?: string;
  summary?: string;
}): boolean {
  if (Array.isArray(item.affectedCorridors) && item.affectedCorridors.includes('all')) {
    return true;
  }
  if (item.category === 'alto_impacto' || item.category === 'paro_transporte') {
    return true;
  }
  const text = normText(`${item.headline || ''} ${item.summary || ''}`);
  return GLOBAL_ALL_LINES_PATTERN.test(text);
}

/**
 * Resuelve el corredor real de un evento evitando fugas cruzadas entre líneas.
 * Primero respeta metadata explícita (routeId/ruta/direction/sentido), y si no viene
 * especificada analiza localidad en título/calle/descripción y coordenadas aproximadas
 * para que, por ejemplo, un evento en Escobar NO aparezca en Línea 228 Zárate ↔ Campana.
 */
export function resolveStrictEventCorridor(ev: {
  corridor?: CorridorId;
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
  title?: string;
  description?: string;
  streetAddress?: string;
  lat?: number;
  lng?: number;
}): CorridorId {
  if (isZarateLujanEvent(ev)) return 'zarate-lujan';
  if (isZarateEscobarEvent(ev)) return 'zarate-escobar';
  if (isLinea194Event(ev)) return 'linea-194';
  if (isLinea204Event(ev)) return 'linea-204';
  if (isLimaZarateEvent(ev)) return 'lima-zarate';

  // Si no tiene metadata de ruta/sentido explícita de otra línea, discriminar por texto y GPS
  const text = normText(`${ev.title || ''} ${ev.description || ''} ${ev.streetAddress || ''}`);

  if (/\b(linea 204|ramal 204)\b/.test(text)) return 'linea-204';
  if (/\b(linea 194|ramal 194|once|plaza miserere|palermo|puente saavedra)\b/.test(text)) {
    return 'linea-194';
  }
  if (/\b(lima|atuche|atucha)\b/.test(text) && !/\b(campana|malvinas)\b/.test(text)) {
    return 'lima-zarate';
  }
  if (/\b(lujan|open door|los cardales|capilla del senor|jauregui)\b/.test(text)) {
    return 'zarate-lujan';
  }
  if (
    /\b(escobar|belen de escobar|maschwitz|ingeniero maschwitz|garin|matheu|loma verde)\b/.test(
      text
    ) &&
    !/\b(campana|malvinas|ariel del plata|rotonda mcdonald)\b/.test(text)
  ) {
    return 'zarate-escobar';
  }

  // Discriminación geográfica GPS aproximada (si el evento cae claramente en Escobar, Luján o Lima)
  if (typeof ev.lat === 'number' && typeof ev.lng === 'number' && Number.isFinite(ev.lat) && Number.isFinite(ev.lng)) {
    // Zona Escobar / Maschwitz (más al sur-este que Río Luján/Otamendi)
    if (ev.lat <= -34.28 && ev.lng >= -58.88) {
      return 'zarate-escobar';
    }
    // Zona Luján (más al sur-oeste)
    if (ev.lat <= -34.35 && ev.lng <= -59.05) {
      return 'zarate-lujan';
    }
    // Zona Lima (norte de Zárate)
    if (ev.lat >= -34.06 && ev.lng <= -59.10) {
      return 'lima-zarate';
    }
  }

  return 'zarate-campana';
}

/**
 * Regla única de visibilidad en banners y reportes del asistente:
 * - Eventos globales (paro nacional, estado de sitio, etc.) aplican a TODOS los corredores y Tren Mitre.
 * - Eventos locales se muestran SOLO en su corredor correspondiente (sin fugas por la palabra genérica "colectora").
 */
export function eventAppliesToCorridor(ev: MapEvent, corridorId: CorridorId): boolean {
  if (isGlobalAllLinesMapEvent(ev)) return true;
  const resolved = resolveStrictEventCorridor(ev);
  if (resolved === corridorId) return true;
  if (
    corridorId === 'zarate-campana' &&
    resolved === 'zarate-campana' &&
    isColectoraMapEvent(ev)
  ) {
    return true;
  }
  return false;
}
