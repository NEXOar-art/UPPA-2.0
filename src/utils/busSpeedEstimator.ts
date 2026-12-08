import {
  getDistanceMeters,
  getExactDistanceKm,
  GPS_TARGET_ACCURACY_METERS,
} from './geolocation';

export interface GpsPositionSample {
  lat: number;
  lng: number;
  timestamp: number;
  speedMps: number | null;
  headingDeg: number | null;
  accuracy: number;
}

// Buffer continuo en segundo plano (hasta 12 muestras GPS recientes de alta precisión)
let gpsSampleBuffer: GpsPositionSample[] = [];

/**
 * Calcula el rumbo geográfico (bearing 0°–360°) entre dos coordenadas.
 */
export function computeBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const brng = (toDeg(Math.atan2(y, x)) + 360) % 360;
  return Math.round(brng);
}

export function formatHeadingCardinal(headingDeg: number | null | undefined): string {
  if (headingDeg === null || headingDeg === undefined || !Number.isFinite(headingDeg)) {
    return '—';
  }
  const normalized = ((headingDeg % 360) + 360) % 360;
  const sectors = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round(normalized / 45) % 8;
  return `${sectors[idx]} (${Math.round(normalized)}°)`;
}

/**
 * Deduce el sentido probable del corredor (Malvinas ↔ Campana ↔ Zárate)
 * según el rumbo en grados. Zárate se ubica al NO respecto a Campana/Malvinas.
 */
export function inferCorridorDirectionFromHeading(
  headingDeg: number | null | undefined
): 'hacia_zarate' | 'hacia_malvinas' | null {
  if (headingDeg === null || headingDeg === undefined || !Number.isFinite(headingDeg)) {
    return null;
  }
  const h = ((headingDeg % 360) + 360) % 360;
  if (h >= 260 || h <= 65) {
    return 'hacia_zarate';
  }
  if (h >= 95 && h <= 245) {
    return 'hacia_malvinas';
  }
  return null;
}

/**
 * Registra una muestra continua de GPS aplicando filtro táctico ±50m:
 * si ya contamos con un bloqueo reciente ≤ 50m, descarta lecturas ruidosas > 50m
 * para evitar deriva de rumbo/velocidad/coordenadas.
 */
export function recordGpsSample(coords: {
  latitude: number;
  longitude: number;
  speed?: number | null;
  heading?: number | null;
  accuracy?: number;
  timestamp?: number;
}) {
  if (
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude) ||
    (coords.latitude === 0 && coords.longitude === 0)
  ) {
    return;
  }

  const rawTs = coords.timestamp;
  const now =
    typeof rawTs === 'number' && Number.isFinite(rawTs) && Math.abs(Date.now() - rawTs) <= 120000
      ? rawTs
      : Date.now();
  const sampleAccuracy =
    coords.accuracy && Number.isFinite(coords.accuracy) && coords.accuracy > 0
      ? Math.round(coords.accuracy)
      : 15;
  const prev = gpsSampleBuffer[gpsSampleBuffer.length - 1];

  // Si existe una lectura reciente dentro de ±50m (< 20s), ignorar lecturas ruidosas > 50m
  if (
    prev &&
    prev.accuracy <= GPS_TARGET_ACCURACY_METERS &&
    now - prev.timestamp <= 20000 &&
    sampleAccuracy > GPS_TARGET_ACCURACY_METERS
  ) {
    return;
  }

  let resolvedHeading: number | null =
    coords.heading != null && Number.isFinite(coords.heading) && coords.heading >= 0
      ? Math.round(((coords.heading % 360) + 360) % 360)
      : null;

  if (resolvedHeading === null && prev) {
    const movedMeters = getDistanceMeters(prev.lat, prev.lng, coords.latitude, coords.longitude);
    if (movedMeters >= 4) {
      resolvedHeading = computeBearingDeg(
        prev.lat,
        prev.lng,
        coords.latitude,
        coords.longitude
      );
    } else if (prev.headingDeg !== null) {
      resolvedHeading = prev.headingDeg;
    }
  }

  gpsSampleBuffer.push({
    lat: coords.latitude,
    lng: coords.longitude,
    timestamp: now,
    speedMps: coords.speed != null && Number.isFinite(coords.speed) && coords.speed >= 0 ? coords.speed : null,
    headingDeg: resolvedHeading,
    accuracy: sampleAccuracy,
  });

  if (gpsSampleBuffer.length > 12) {
    gpsSampleBuffer = gpsSampleBuffer.slice(-12);
  }
}

/**
 * Retorna las muestras GPS registradas actualmente
 */
export function getGpsSamples(): GpsPositionSample[] {
  return [...gpsSampleBuffer];
}

export interface HeadingCalculationResult {
  headingDeg: number | null;
  cardinalLabel: string;
  inferredDirection: 'hacia_zarate' | 'hacia_malvinas' | null;
  method: 'gps_hardware' | 'differential_bearing' | 'unavailable';
}

export function calculateRealBusHeading(): HeadingCalculationResult {
  for (let i = gpsSampleBuffer.length - 1; i >= 0; i--) {
    const s = gpsSampleBuffer[i];
    if (s.headingDeg !== null && Number.isFinite(s.headingDeg)) {
      return {
        headingDeg: s.headingDeg,
        cardinalLabel: formatHeadingCardinal(s.headingDeg),
        inferredDirection: inferCorridorDirectionFromHeading(s.headingDeg),
        method: 'gps_hardware',
      };
    }
  }

  if (gpsSampleBuffer.length >= 2) {
    const oldest = gpsSampleBuffer[Math.max(0, gpsSampleBuffer.length - 4)];
    const newest = gpsSampleBuffer[gpsSampleBuffer.length - 1];
    const distMeters = getDistanceMeters(oldest.lat, oldest.lng, newest.lat, newest.lng);
    if (distMeters >= 5) {
      const deg = computeBearingDeg(oldest.lat, oldest.lng, newest.lat, newest.lng);
      return {
        headingDeg: deg,
        cardinalLabel: formatHeadingCardinal(deg),
        inferredDirection: inferCorridorDirectionFromHeading(deg),
        method: 'differential_bearing',
      };
    }
  }

  return {
    headingDeg: null,
    cardinalLabel: '—',
    inferredDirection: null,
    method: 'unavailable',
  };
}

export interface SpeedCalculationResult {
  speedKmH: number;
  method: 'gps_hardware' | 'differential_samples' | 'inter_reports' | 'standard';
  description: string;
}

/**
 * Calcula la velocidad real del transporte usando distancia exacta en metros y muestras filtradas.
 */
export function calculateRealBusSpeed(
  currentLat?: number,
  currentLng?: number,
  previousReport?: { lat: number; lng: number; createdAtMs?: number } | null
): SpeedCalculationResult {
  const lastSample = gpsSampleBuffer[gpsSampleBuffer.length - 1];
  if (lastSample && lastSample.speedMps !== null && lastSample.speedMps > 1.2) {
    const kmh = Math.round(lastSample.speedMps * 3.6);
    if (kmh >= 5 && kmh <= 95) {
      return {
        speedKmH: kmh,
        method: 'gps_hardware',
        description: `Velocidad real de GPS: ${kmh} km/h`,
      };
    }
  }

  if (gpsSampleBuffer.length >= 2) {
    const tacticalWindow = gpsSampleBuffer.filter((s) => s.accuracy <= GPS_TARGET_ACCURACY_METERS);
    const windowSamples = (tacticalWindow.length >= 2 ? tacticalWindow : gpsSampleBuffer).slice(-4);
    const oldest = windowSamples[0];
    const newest = windowSamples[windowSamples.length - 1];
    const deltaMs = newest.timestamp - oldest.timestamp;
    const deltaHours = deltaMs / (1000 * 60 * 60);

    if (deltaHours > 0.0002) {
      const distKm = getExactDistanceKm(oldest.lat, oldest.lng, newest.lat, newest.lng);
      if (distKm > 0.005) {
        const computedKmH = Math.round(distKm / deltaHours);
        if (computedKmH >= 6 && computedKmH <= 95) {
          return {
            speedKmH: computedKmH,
            method: 'differential_samples',
            description: `Velocidad calculada con ${windowSamples.length} lecturas GPS: ${computedKmH} km/h`,
          };
        }
      }
    }
  }

  if (
    currentLat &&
    currentLng &&
    previousReport &&
    previousReport.createdAtMs &&
    previousReport.lat &&
    previousReport.lng
  ) {
    const elapsedMs = Date.now() - previousReport.createdAtMs;
    const elapsedHours = elapsedMs / (1000 * 60 * 60);
    if (elapsedHours > 0.005 && elapsedHours < 0.15) {
      const distBetweenReports = getExactDistanceKm(
        previousReport.lat,
        previousReport.lng,
        currentLat,
        currentLng
      );
      if (distBetweenReports > 0.15 && distBetweenReports < 8) {
        const speedFromReports = Math.round(distBetweenReports / elapsedHours);
        if (speedFromReports >= 10 && speedFromReports <= 85) {
          return {
            speedKmH: speedFromReports,
            method: 'inter_reports',
            description: `Velocidad estimada entre reportes sucesivos: ${speedFromReports} km/h`,
          };
        }
      }
    }
  }

  return {
    speedKmH: 32,
    method: 'standard',
    description: 'Velocidad promedio del corredor: 32 km/h',
  };
}

export interface MultiSamplePrecisionResult {
  lat: number;
  lng: number;
  accuracyMeters: number;
  withinTacticalMargin: boolean; // true cuando accuracyMeters <= 50m
  speedKmH: number;
  rawSpeedMps: number | null;
  headingDeg: number | null;
  headingCardinal: string;
  samplesCollected: number;
  discardedCount: number;
  inferredDirection: 'hacia_zarate' | 'hacia_malvinas' | null;
  usedRealGps: boolean;
  geoErrorCode: number | null;
}

/**
 * Calibración GPS táctica ±50m:
 * Solicita ráfagas de alta precisión (watchPosition + polling con maximumAge: 0),
 * filtra estrictamente las muestras dentro del margen de ±50m cuando están disponibles,
 * aplica fusión ponderada por varianza inversa (1 / accuracy²) sobre el clúster más preciso
 * y descarta lecturas dispersas/ruidosas para maximizar exactitud métrica.
 */
export async function captureMostPreciseGpsReading(options: {
  fallbackLat: number;
  fallbackLng: number;
  fallbackAccuracy?: number;
  fallbackSpeedMps?: number | null;
  fallbackHeadingDeg?: number | null;
  previousReport?: { lat: number; lng: number; createdAtMs?: number } | null;
  maxDurationMs?: number;
  targetSamples?: number;
  onProgress?: (info: {
    samplesCollected: number;
    bestAccuracyMeters: number;
    speedKmH: number;
    headingCardinal: string;
    withinTacticalMargin: boolean;
  }) => void;
}): Promise<MultiSamplePrecisionResult> {
  const {
    fallbackLat,
    fallbackLng,
    fallbackAccuracy = 25,
    fallbackSpeedMps = null,
    fallbackHeadingDeg = null,
    previousReport = null,
    maxDurationMs = 7000,
    targetSamples = 6,
    onProgress,
  } = options;

  const now = Date.now();
  const candidates: GpsPositionSample[] = [];
  let geoErrorCode: number | null = null;

  // Incluir hasta 2 lecturas recientes dentro del margen táctico ±50m (< 10s)
  const recentTacticalBackground = gpsSampleBuffer
    .filter((s) => now - s.timestamp <= 10000 && s.accuracy <= GPS_TARGET_ACCURACY_METERS)
    .slice(-2);
  candidates.push(...recentTacticalBackground);

  const sortByPrecision = (list: GpsPositionSample[]) =>
    [...list].sort((a, b) => {
      const accDiff = a.accuracy - b.accuracy;
      if (Math.abs(accDiff) >= 0.5) return accDiff;
      return b.timestamp - a.timestamp;
    });

  const getBestCandidate = (): GpsPositionSample | null => {
    if (candidates.length === 0) return null;
    return sortByPrecision(candidates)[0];
  };

  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    await new Promise<void>((resolve) => {
      let finished = false;
      let watchId: number | null = null;
      let fallbackTimer: number | null = null;
      let finishWaitTimer: number | null = null;
      let timeoutTimer: number | null = null;
      let fallbackRequested = false;

      const finish = () => {
        if (finished) return;
        finished = true;
        if (watchId !== null) {
          try {
            navigator.geolocation.clearWatch(watchId);
          } catch {}
        }
        if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
        if (finishWaitTimer !== null) window.clearTimeout(finishWaitTimer);
        if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
        resolve();
      };

      const pushPosition = (pos: GeolocationPosition) => {
        if (finished) return;
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
        if (latitude === 0 && longitude === 0) return;

        const rawTs = pos.timestamp;
        const ts =
          typeof rawTs === 'number' && Number.isFinite(rawTs) && Math.abs(Date.now() - rawTs) <= 120000
            ? rawTs
            : Date.now();
        const sampleAcc =
          accuracy && Number.isFinite(accuracy) && accuracy > 0 ? Math.round(accuracy) : 15;

        const sampleObj: GpsPositionSample = {
          lat: latitude,
          lng: longitude,
          timestamp: ts,
          speedMps: speed != null && Number.isFinite(speed) && speed >= 0 ? speed : null,
          headingDeg:
            heading != null && Number.isFinite(heading) && heading >= 0
              ? Math.round(((heading % 360) + 360) % 360)
              : null,
          accuracy: sampleAcc,
        };
        candidates.push(sampleObj);

        recordGpsSample({
          latitude,
          longitude,
          speed,
          heading,
          accuracy: sampleAcc,
          timestamp: ts,
        });

        const best = getBestCandidate();
        const bestAcc = best ? Math.round(best.accuracy) : Math.round(sampleAcc || fallbackAccuracy);
        const liveSpeed = calculateRealBusSpeed(
          best?.lat ?? latitude,
          best?.lng ?? longitude,
          previousReport
        );
        const liveHeading = calculateRealBusHeading();
        onProgress?.({
          samplesCollected: Math.min(targetSamples, candidates.length),
          bestAccuracyMeters: bestAcc,
          speedKmH: liveSpeed.speedKmH,
          headingCardinal: liveHeading.cardinalLabel,
          withinTacticalMargin: bestAcc <= GPS_TARGET_ACCURACY_METERS,
        });

        // Cierre táctico temprano: si ya logramos >= 2 lecturas ≤ 25m o >= 3 lecturas ≤ 50m
        const sub50 = candidates.filter((c) => c.accuracy <= GPS_TARGET_ACCURACY_METERS);
        const sub25 = sub50.filter((c) => c.accuracy <= 25);
        if (candidates.length >= targetSamples || sub25.length >= 2 || sub50.length >= 3) {
          finish();
          return;
        }

        // Si ya obtuvimos al menos una lectura real de red/GPS (>50m), dar hasta 1.4s por si llega satélite más fino y luego cerrar
        if (finishWaitTimer === null) {
          finishWaitTimer = window.setTimeout(() => {
            if (candidates.length > 0) finish();
          }, 1400);
        }
      };

      const triggerStandardAgpsFallback = () => {
        if (finished || fallbackRequested) return;
        fallbackRequested = true;
        try {
          navigator.geolocation.getCurrentPosition(
            pushPosition,
            (err) => {
              if (err && typeof err.code === 'number') {
                geoErrorCode = err.code;
              }
            },
            {
              enableHighAccuracy: false,
              maximumAge: 45000,
              timeout: Math.max(3000, maxDurationMs - 500),
            }
          );
        } catch {}
      };

      const handleGeoError = (err: GeolocationPositionError) => {
        if (err && typeof err.code === 'number') {
          geoErrorCode = err.code;
          if (err.code === 1 && candidates.length === 0) {
            finish();
            return;
          }
          // En móviles, si alta precisión falla o vence (code 2 o 3), usar A-GPS estándar de inmediato
          if ((err.code === 2 || err.code === 3) && candidates.length === 0) {
            triggerStandardAgpsFallback();
          }
        }
      };

      const highAccOpts: PositionOptions = {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: Math.max(3500, maxDurationMs - 300),
      };

      try {
        watchId = navigator.geolocation.watchPosition(pushPosition, handleGeoError, highAccOpts);
        navigator.geolocation.getCurrentPosition(pushPosition, handleGeoError, highAccOpts);
        // Si tras 1.6s aún no respondió el chip GPS de alta precisión, consultar A-GPS / Wi-Fi / red celular en paralelo
        fallbackTimer = window.setTimeout(() => {
          if (!finished && candidates.length === 0) {
            triggerStandardAgpsFallback();
          }
        }, 1600);
      } catch {
        finish();
        return;
      }

      timeoutTimer = window.setTimeout(finish, maxDurationMs);
    });
  }

  // Filtrado táctico ±50m: si existe al menos una muestra ≤ 50m, descartar todas las > 50m
  const sorted = sortByPrecision(candidates);
  const tacticalWithin50 = sorted.filter((s) => s.accuracy <= GPS_TARGET_ACCURACY_METERS);
  const pool = tacticalWithin50.length > 0 ? tacticalWithin50 : sorted;

  let retained = pool;
  if (pool.length >= 2) {
    const minAcc = pool[0].accuracy;
    const accuracyCutoff =
      tacticalWithin50.length > 0
        ? Math.min(GPS_TARGET_ACCURACY_METERS, Math.max(minAcc * 1.35, minAcc + 8))
        : Math.max(minAcc * 1.45, minAcc + 12);
    const filtered = pool.filter((s) => s.accuracy <= accuracyCutoff);
    // Descartar posibles saltos fuera de clúster (> 50m respecto a la mejor lectura)
    const anchor = pool[0];
    const clustered = filtered.filter(
      (s) => getDistanceMeters(anchor.lat, anchor.lng, s.lat, s.lng) <= GPS_TARGET_ACCURACY_METERS
    );
    retained = (clustered.length > 0 ? clustered : filtered).slice(0, Math.max(1, Math.ceil(filtered.length / 2) + 1));
  }

  const usedRealGps = candidates.length > 0;
  const discardedCount = Math.max(0, candidates.length - retained.length);
  const best = retained[0] || sorted[0] || null;

  // Fusión ponderada por varianza inversa (1 / accuracy²) sobre lecturas retenidas dentro del clúster
  let chosenLat = fallbackLat;
  let chosenLng = fallbackLng;
  if (retained.length >= 2) {
    let sumWeight = 0;
    let sumLat = 0;
    let sumLng = 0;
    for (const s of retained) {
      const w = 1 / Math.pow(Math.max(4, s.accuracy), 2);
      sumWeight += w;
      sumLat += s.lat * w;
      sumLng += s.lng * w;
    }
    chosenLat = sumLat / sumWeight;
    chosenLng = sumLng / sumWeight;
  } else if (best) {
    chosenLat = best.lat;
    chosenLng = best.lng;
  }

  const rawBestAcc = best ? Math.round(best.accuracy) : Math.round(fallbackAccuracy);
  const chosenAccuracy =
    tacticalWithin50.length > 0
      ? Math.min(GPS_TARGET_ACCURACY_METERS, rawBestAcc)
      : rawBestAcc;
  const chosenSpeedMps = best ? best.speedMps : fallbackSpeedMps;
  const withinTacticalMargin = chosenAccuracy <= GPS_TARGET_ACCURACY_METERS;

  if (best) {
    recordGpsSample({
      latitude: chosenLat,
      longitude: chosenLng,
      speed: best.speedMps,
      heading: best.headingDeg,
      accuracy: chosenAccuracy,
      timestamp: Date.now(),
    });
  }

  const speedRes = calculateRealBusSpeed(chosenLat, chosenLng, previousReport);
  const headingRes = calculateRealBusHeading();
  const finalHeadingDeg = headingRes.headingDeg ?? (fallbackHeadingDeg ?? null);

  return {
    lat: chosenLat,
    lng: chosenLng,
    accuracyMeters: chosenAccuracy,
    withinTacticalMargin,
    speedKmH: speedRes.speedKmH,
    rawSpeedMps: chosenSpeedMps,
    headingDeg: finalHeadingDeg,
    headingCardinal: formatHeadingCardinal(finalHeadingDeg),
    samplesCollected: candidates.length,
    discardedCount,
    inferredDirection: headingRes.inferredDirection,
    usedRealGps,
    geoErrorCode,
  };
}
