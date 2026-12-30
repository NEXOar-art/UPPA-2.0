// Motor liviano de animación de colectivos sobre el trazado exacto (polyline) de cada línea.
// Calcula distancias acumuladas sobre los vértices reales del recorrido para mover cada unidad
// en ida y vuelta sin desviarse nunca de la traza y con bajo costo de CPU.

export interface RouteStopPoint {
  name: string;
  lat: number;
  lng: number;
}

export interface RoutePolylineMetrics {
  coords: [number, number][];
  cumDistM: number[];
  totalDistM: number;
  stopDistancesM: { name: string; distM: number; lat: number; lng: number }[];
}

export interface AnimatedBusSpec {
  id: string;
  routeId: string;
  routeLabel: string;
  routeCode: string;
  internalNumber: string;
  color: string;
  glowColor: string;
  /** Color de texto dentro de la cápsula de línea */
  textColor?: string;
  /** Posición inicial normalizada 0..1 sobre la traza */
  startFraction: number;
  /** Dirección inicial sobre el array de coordenadas */
  startDirection: 1 | -1;
  /** Velocidad mostrada en tooltip/etiqueta (km/h) */
  speedKmH: number;
  /** Multiplicador de velocidad visual relativo al ciclo base de la línea */
  speedFactor?: number;
  /** Duración opcional (en segundos) de un sentido completo (ida o vuelta) */
  oneWaySeconds?: number;
  coords: [number, number][];
  stops: RouteStopPoint[];
  /** Si true, el recorrido se cierra en loop volviendo del último punto al primero */
  isLoop?: boolean;
}

export interface AnimatedBusSample {
  lat: number;
  lng: number;
  headingDeg: number;
  direction: 'ida' | 'vuelta';
  fraction: number;
  nextStopName: string;
  etaMinutes: number;
  speedKmH: number;
}

const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function fastDistanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const avgLat = toRad((lat1 + lat2) * 0.5);
  const x = dLng * Math.cos(avgLat);
  const y = dLat;
  return Math.sqrt(x * x + y * y) * EARTH_RADIUS_M;
}

function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lng2 - lng1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function findClosestDistOnPolyline(
  lat: number,
  lng: number,
  coords: [number, number][],
  cumDistM: number[]
): number {
  let bestDistSq = Infinity;
  let bestArcM = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const [aLat, aLng] = coords[i];
    const [bLat, bLng] = coords[i + 1];
    const dx = bLng - aLng;
    const dy = bLat - aLat;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = ((lng - aLng) * dx + (lat - aLat) * dy) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const pLat = aLat + t * dy;
    const pLng = aLng + t * dx;
    const dLat = lat - pLat;
    const dLng = lng - pLng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const segLen = cumDistM[i + 1] - cumDistM[i];
      bestArcM = cumDistM[i] + t * segLen;
    }
  }
  return bestArcM;
}

export function buildRoutePolylineMetrics(
  rawCoords: [number, number][],
  stops: RouteStopPoint[] = [],
  isLoop = false
): RoutePolylineMetrics {
  const coords =
    isLoop && rawCoords.length >= 2
      ? [...rawCoords, rawCoords[0]]
      : rawCoords.length >= 2
      ? rawCoords
      : rawCoords;

  const cumDistM: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += fastDistanceM(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
    cumDistM.push(total);
  }

  const stopDistancesM =
    total > 0 && coords.length >= 2
      ? stops
          .map((s) => ({
            name: s.name,
            lat: s.lat,
            lng: s.lng,
            distM: findClosestDistOnPolyline(s.lat, s.lng, coords, cumDistM),
          }))
          .sort((a, b) => a.distM - b.distM)
      : [];

  return { coords, cumDistM, totalDistM: total, stopDistancesM };
}

export function samplePointAtDistance(
  metrics: RoutePolylineMetrics,
  rawDistanceM: number,
  travelDir: 1 | -1
): { lat: number; lng: number; headingDeg: number } {
  const { coords, cumDistM, totalDistM } = metrics;
  if (coords.length === 0) return { lat: -34.1683, lng: -58.9592, headingDeg: 0 };
  if (coords.length === 1 || totalDistM <= 0) {
    return { lat: coords[0][0], lng: coords[0][1], headingDeg: 0 };
  }

  const d = Math.max(0, Math.min(totalDistM, rawDistanceM));

  // Búsqueda binaria sobre distancias acumuladas
  let lo = 0;
  let hi = cumDistM.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumDistM[mid] <= d) lo = mid;
    else hi = mid - 1;
  }

  const i = lo;
  const segStart = cumDistM[i];
  const segEnd = cumDistM[i + 1];
  const segLen = segEnd - segStart;
  const t = segLen > 0 ? (d - segStart) / segLen : 0;

  const [aLat, aLng] = coords[i];
  const [bLat, bLng] = coords[i + 1];
  const lat = aLat + (bLat - aLat) * t;
  const lng = aLng + (bLng - aLng) * t;

  const headingDeg =
    travelDir === 1
      ? computeBearingDeg(aLat, aLng, bLat, bLng)
      : computeBearingDeg(bLat, bLng, aLat, aLng);

  return { lat, lng, headingDeg };
}

/**
 * Calcula la duración visual de un sentido completo para que el avance sobre el trazado
 * sea claramente perceptible, fluido y proporcional a la extensión real del recorrido.
 */
export function getDefaultOneWaySeconds(totalDistM: number): number {
  const km = totalDistM / 1000;
  return Math.max(65, Math.min(210, 55 + km * 3.1));
}

export function sampleAnimatedBusState(
  spec: AnimatedBusSpec,
  metrics: RoutePolylineMetrics,
  elapsedSec: number
): AnimatedBusSample {
  const totalDistM = metrics.totalDistM;
  if (totalDistM <= 0 || metrics.coords.length < 2) {
    const fallback = metrics.coords[0] || [-34.1683, -58.9592];
    return {
      lat: fallback[0],
      lng: fallback[1],
      headingDeg: 0,
      direction: 'ida',
      fraction: 0,
      nextStopName: spec.stops[0]?.name || spec.routeLabel,
      etaMinutes: 2,
      speedKmH: spec.speedKmH,
    };
  }

  const baseOneWay = spec.oneWaySeconds ?? getDefaultOneWaySeconds(totalDistM);
  const speedFactor = spec.speedFactor ?? 1;
  const oneWaySec = Math.max(25, baseOneWay / Math.max(0.25, speedFactor));

  let fraction = 0;
  let travelDir: 1 | -1 = spec.startDirection;

  if (spec.isLoop) {
    // Recorrido cerrado: avanza siempre en el mismo sentido dando vueltas
    const raw = (spec.startFraction + (elapsedSec / oneWaySec) * spec.startDirection) % 1;
    fraction = raw < 0 ? raw + 1 : raw;
    travelDir = spec.startDirection;
  } else {
    // Ping-pong continuo (ida y vuelta) a lo largo de la traza exacta
    const startPhase = spec.startDirection === 1 ? spec.startFraction : 2 - spec.startFraction;
    const cyclePhase = (startPhase + elapsedSec / oneWaySec) % 2;
    const normalized = cyclePhase < 0 ? cyclePhase + 2 : cyclePhase;
    if (normalized <= 1) {
      fraction = normalized;
      travelDir = 1;
    } else {
      fraction = 2 - normalized;
      travelDir = -1;
    }
  }

  const distM = fraction * totalDistM;
  const { lat, lng, headingDeg } = samplePointAtDistance(metrics, distM, travelDir);

  // Próxima parada y ETA realistas en la dirección actual de circulación
  let nextStopName = spec.routeLabel;
  let distToNextStopM = Math.max(250, totalDistM * 0.08);
  const sds = metrics.stopDistancesM;
  if (sds.length > 0) {
    if (travelDir === 1) {
      const ahead = sds.find((s) => s.distM > distM + 40);
      if (ahead) {
        nextStopName = ahead.name;
        distToNextStopM = ahead.distM - distM;
      } else {
        const target = spec.isLoop ? sds[0] : sds[sds.length - 1];
        nextStopName = target.name;
        distToNextStopM = spec.isLoop ? totalDistM - distM + target.distM : Math.max(80, totalDistM - distM);
      }
    } else {
      let behind: (typeof sds)[number] | undefined;
      for (let i = sds.length - 1; i >= 0; i--) {
        if (sds[i].distM < distM - 40) {
          behind = sds[i];
          break;
        }
      }
      if (behind) {
        nextStopName = behind.name;
        distToNextStopM = distM - behind.distM;
      } else {
        const target = spec.isLoop ? sds[sds.length - 1] : sds[0];
        nextStopName = target.name;
        distToNextStopM = spec.isLoop ? distM + (totalDistM - target.distM) : Math.max(80, distM);
      }
    }
  }

  const metersPerMinute = (Math.max(18, spec.speedKmH) * 1000) / 60;
  const etaMinutes = Math.max(1, Math.min(45, Math.round(distToNextStopM / metersPerMinute)));

  return {
    lat,
    lng,
    headingDeg,
    direction: travelDir === 1 ? 'ida' : 'vuelta',
    fraction,
    nextStopName,
    etaMinutes,
    speedKmH: spec.speedKmH,
  };
}
