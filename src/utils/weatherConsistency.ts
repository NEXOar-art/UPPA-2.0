import { GpsWeatherData } from '../types';
import { TrafficNewsAlertItem, TrafficNewsSeverity } from '../services/trafficNewsService';

export const WEATHER_MAX_FRESHNESS_MS = 10 * 60 * 1000;

function normalizeWeatherText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function formatWeatherClockHHMM(tsMs: number): string {
  const d = new Date(tsMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isWeatherSnapshotFresh(
  weather: GpsWeatherData | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!weather || typeof weather.fetchedAt !== 'number' || !Number.isFinite(weather.fetchedAt)) {
    return false;
  }
  const ageMs = nowMs - weather.fetchedAt;
  return ageMs <= WEATHER_MAX_FRESHNESS_MS;
}

export interface LiveWeatherFlags {
  isWetOrStorm: boolean;
  isWindy: boolean;
  isFoggy: boolean;
  hasAnyHazard: boolean;
}

export function getLiveWeatherFlags(weather: GpsWeatherData): LiveWeatherFlags {
  const isWetOrStorm = Boolean(
    weather.isRaining ||
      weather.willRainSoon ||
      weather.isHighRainRisk ||
      weather.conditionKey === 'storm' ||
      weather.rainProbability >= 45 ||
      weather.precipitationMm > 0.1
  );
  const isWindy = typeof weather.windSpeedKmh === 'number' && weather.windSpeedKmh >= 45;
  const isFoggy = typeof weather.visibilityKm === 'number' && weather.visibilityKm <= 3;
  return {
    isWetOrStorm,
    isWindy,
    isFoggy,
    hasAnyHazard: isWetOrStorm || isWindy || isFoggy,
  };
}

export interface WeatherNewsReconciliationResult {
  keep: boolean;
  adjustedSeverity: TrafficNewsSeverity;
  badgeOverride?: string;
  verifiedByWeather: boolean;
}

const PURE_WEATHER_ALERT_REGEX =
  /\b(alerta meteorolog\w*|alertas meteorolog\w*|smn|tormenta\w*|temporal|diluvio|granizo|lluvia\s+intensa|fuertes\s+lluvias|chaparron\w*|aguacero)\b/;

const RAIN_OR_STORM_REGEX =
  /\b(lluvia\w*|llovizna\w*|tormenta\w*|granizo|diluvio|temporal|aguacero|chaparron\w*|precipitacion\w*|alerta meteorolog\w*|alertas meteorolog\w*|smn)\b/;

const WIND_ALERT_REGEX = /\b(viento\w*|rafaga\w*|ventarron)\b/;

const FOG_ALERT_REGEX = /\b(neblina|niebla|visibilidad reducida|baja visibilidad)\b/;

const LINGERING_ROAD_HAZARD_REGEX =
  /\b(calzada inundada|inundacion\w*|inundad[oa]s?|ruta cortada|cortad[oa]|arbol\w*\s+caid\w*|destrozo\w*|desborde\w*|desbordad\w*|anegad\w*|socavon|poste\w*\s+caid\w*|cables?\s+caid\w*)\b/;

/**
 * Contrasta alertas climáticas de diarios contra el último request real de /api/weather.
 * - Si la noticia describe clima activo (lluvia, tormenta, viento, neblina) y el clima actual
 *   actualizado (<= 10 min) lo contradice, la descarta para no mostrar información desactualizada.
 * - Si describe secuelas físicas en calzada (inundación, árbol caído, ruta cortada), la conserva
 *   como precaución amarilla ('VÍA · POST-LLUVIA').
 * - Si el clima actual la confirma, la conserva marcada con '✓ CLIMA ACTUAL'.
 */
export function reconcileNewsAlertWithWeather(
  item: TrafficNewsAlertItem,
  weather: GpsWeatherData | null | undefined,
  nowMs: number = Date.now()
): WeatherNewsReconciliationResult {
  const norm = normalizeWeatherText(`${item.headline} ${item.summary} ${item.tag}`);
  const isClimaCategory = item.category === 'clima_calzada';
  const isOtherPureWeather =
    !isClimaCategory &&
    (item.category === 'alto_impacto' || item.category === 'desvio_transporte') &&
    PURE_WEATHER_ALERT_REGEX.test(norm);

  if (!isClimaCategory && !isOtherPureWeather) {
    return {
      keep: true,
      adjustedSeverity: item.severity,
      verifiedByWeather: false,
    };
  }

  if (!weather || !isWeatherSnapshotFresh(weather, nowMs)) {
    return {
      keep: true,
      adjustedSeverity: item.severity,
      verifiedByWeather: false,
    };
  }

  const flags = getLiveWeatherFlags(weather);
  const mentionsRainOrStorm = RAIN_OR_STORM_REGEX.test(norm);
  const mentionsWind = WIND_ALERT_REGEX.test(norm);
  const mentionsFog = FOG_ALERT_REGEX.test(norm);
  const mentionsLingeringRoadHazard = LINGERING_ROAD_HAZARD_REGEX.test(norm);

  const weatherConfirms =
    (mentionsRainOrStorm && flags.isWetOrStorm) ||
    (mentionsWind && flags.isWindy) ||
    (mentionsFog && flags.isFoggy) ||
    (!mentionsRainOrStorm && !mentionsWind && !mentionsFog && flags.hasAnyHazard);

  if (weatherConfirms) {
    return {
      keep: true,
      adjustedSeverity: item.severity,
      badgeOverride: '✓ CLIMA ACTUAL',
      verifiedByWeather: true,
    };
  }

  if (mentionsLingeringRoadHazard) {
    return {
      keep: true,
      adjustedSeverity: 'amarillo',
      badgeOverride: 'VÍA · POST-LLUVIA',
      verifiedByWeather: true,
    };
  }

  return {
    keep: false,
    adjustedSeverity: 'amarillo',
    verifiedByWeather: true,
  };
}

export function isLingeringRoadHazardText(text: string): boolean {
  return LINGERING_ROAD_HAZARD_REGEX.test(normalizeWeatherText(text));
}
