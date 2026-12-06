import { EventType, MapEvent, ReporteFirestore } from '../types';

export const BUS_LOCATION_TTL_MS = 60 * 1000; // 1 minuto
export const ACCIDENT_EVENT_TTL_MS = 3 * 60 * 60 * 1000; // 3 horas
export const DELAY_EVENT_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas
export const CONGESTION_EVENT_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas
export const CORTE_EVENT_TTL_MS = 3 * 60 * 60 * 1000; // 3 horas
export const BREAKDOWN_EVENT_TTL_MS = 5 * 60 * 60 * 1000; // 5 horas
export const MISSED_BUS_EVENT_TTL_MS = 5 * 60 * 1000; // 5 minutos
export const CONTROL_EVENT_TTL_MS = 3.5 * 60 * 60 * 1000; // 3.5 horas
export const INUNDACION_EVENT_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
export const NORMAL_SERVICE_EVENT_TTL_MS = 5 * 60 * 1000; // 5 minutos
export const GENERAL_ALERT_EVENT_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas

export function getEventTtlMs(
  type?: EventType | ReporteFirestore['tipo'] | string
): number | null {
  const normalized = String(type || '').toLowerCase().trim();
  switch (normalized) {
    case 'bus_location':
    case 'ubicacion_colectivo':
      return BUS_LOCATION_TTL_MS;
    case 'accident':
    case 'accidente':
      return ACCIDENT_EVENT_TTL_MS;
    case 'late':
    case 'demora':
      return DELAY_EVENT_TTL_MS;
    case 'traffic':
    case 'congestion':
      return CONGESTION_EVENT_TTL_MS;
    case 'corte':
    case 'desvio':
      return CORTE_EVENT_TTL_MS;
    case 'breakdown':
    case 'desperfecto':
    case 'averiado':
    case 'averia':
      return BREAKDOWN_EVENT_TTL_MS;
    case 'missed':
    case 'no_paro':
    case 'salteo':
      return MISSED_BUS_EVENT_TTL_MS;
    case 'control':
    case 'control_policial':
      return CONTROL_EVENT_TTL_MS;
    case 'inundacion':
      return INUNDACION_EVENT_TTL_MS;
    case 'moving':
    case 'servicio_normal':
    case 'con_asiento':
    case 'normal':
      return NORMAL_SERVICE_EVENT_TTL_MS;
    case 'danger':
    case 'alerta':
    case 'peligro':
    case 'incidente':
    case 'other':
      return GENERAL_ALERT_EVENT_TTL_MS;
    default:
      return GENERAL_ALERT_EVENT_TTL_MS;
  }
}

export function getEventExposureLabel(
  type?: EventType | ReporteFirestore['tipo'] | string
): string | null {
  const ttl = getEventTtlMs(type);
  if (ttl === null) return null;
  const mins = Math.round(ttl / 60000);
  if (mins < 60) {
    return `${mins} min`;
  }
  const hours = ttl / (60 * 60 * 1000);
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hs`;
}

export function computeEventExpiresAtMs(
  type: EventType | ReporteFirestore['tipo'] | string | undefined,
  createdAtMs: number,
  explicitExpiresAtMs?: number
): number | undefined {
  const ttl = getEventTtlMs(type);
  if (typeof explicitExpiresAtMs === 'number' && Number.isFinite(explicitExpiresAtMs)) {
    if (ttl !== null) {
      return Math.min(explicitExpiresAtMs, createdAtMs + ttl);
    }
    return explicitExpiresAtMs;
  }
  if (ttl !== null) {
    return createdAtMs + ttl;
  }
  return undefined;
}

function resolveAnyTimestampMs(val: any): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val?.toMillis === 'function') {
    const ms = val.toMillis();
    if (typeof ms === 'number' && Number.isFinite(ms)) return ms;
  }
  if (typeof val?.seconds === 'number' && Number.isFinite(val.seconds)) {
    return val.seconds * 1000;
  }
  if (typeof val?._seconds === 'number' && Number.isFinite(val._seconds)) {
    return val._seconds * 1000;
  }
  return undefined;
}

export function isMapEventExpired(
  ev: Partial<MapEvent>,
  nowMs: number = Date.now()
): boolean {
  if (ev.estado === 'resuelto' || ev.estado === 'oculto') return true;
  const created =
    resolveAnyTimestampMs(ev.createdAtMs) ?? resolveAnyTimestampMs(ev.reportedAt);
  const computed =
    created !== undefined ? computeEventExpiresAtMs(ev.type, created) : undefined;
  const expiresAt =
    typeof ev.expiresAtMs === 'number' && typeof computed === 'number'
      ? Math.min(ev.expiresAtMs, computed)
      : typeof ev.expiresAtMs === 'number'
      ? ev.expiresAtMs
      : computed;

  return typeof expiresAt === 'number' && nowMs >= expiresAt;
}

export function isReporteExpired(
  rep: Partial<ReporteFirestore>,
  nowMs: number = Date.now()
): boolean {
  if (rep.estado === 'resuelto' || rep.estado === 'oculto') return true;
  const created =
    resolveAnyTimestampMs(rep.creadoEnMs) ?? resolveAnyTimestampMs(rep.creadoEn);
  const computed =
    created !== undefined ? computeEventExpiresAtMs(rep.tipo, created) : undefined;
  const expiresAt =
    typeof rep.expiresAtMs === 'number' && typeof computed === 'number'
      ? Math.min(rep.expiresAtMs, computed)
      : typeof rep.expiresAtMs === 'number'
      ? rep.expiresAtMs
      : computed;

  return typeof expiresAt === 'number' && nowMs >= expiresAt;
}
