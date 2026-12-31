import {
  GpsWeatherData,
  MensajeChatFirestore,
  MapEvent,
  TaxiListing,
  ViajeProgramadoFirestore,
  SolicitudTransporteFirestore,
  resolveListingServiceType,
} from '../types';
import { ColectoraTrafficStatus } from '../utils/colectoraTraffic';
import { DetectedHiddenPattern } from '../utils/mobilityClusterEngine';
import {
  isSolicitudExpired,
  isViajeProgramadoExpired,
} from './realtimeFirebaseService';
import { formatRelativeAgeLabel, getMessageTimestampSafe } from './aiMobilityHelpers';
import {
  extractAnalyzableChatText,
  isStrictTransitDisruptionOrEventText,
} from '../utils/chatTextAnalysisGuard';

export interface GeminiMobilityInsightData {
  severity: 'critical' | 'alert' | 'positive' | 'neutral';
  detectedIssue:
    | 'vehicle_damaged'
    | 'very_late'
    | 'cannot_complete_route'
    | 'delay_or_issue'
    | 'normal';
  bannerSummary: string;
  safetyRecommendation: string;
  combinedPlanTip: string;
  weatherAdvisory?: string;
  trafficRouteAdvice?: string;
  sharedOpportunityTip?: string;
  suggestAlternativeTransport: boolean;
  suggestSharedRide: boolean;
}

export interface GeminiMobilityInsightResult {
  ok: boolean;
  data?: GeminiMobilityInsightData;
  errorMessage?: string;
  errorCode?: string;
}

export interface AnonymizedWorkTrip {
  empresaDestino: string;
  destino: string;
}

export interface AnonymizedSharedAndWorkContext {
  sharedDestinations: string[];
  workTrips: AnonymizedWorkTrip[];
  userNotes: string[];
  activeViajantesCount: number;
  openSharedRequestsCount: number;
}

function isDummyOrSimulatedValue(raw?: string | null): boolean {
  const norm = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return true;
  return (
    norm.includes('mock') ||
    norm.includes('demo') ||
    norm.includes('simulado') ||
    norm === 'test' ||
    norm.includes('prueba test')
  );
}

function cleanShortDestination(raw?: string | null): string {
  const cleaned = String(raw || '')
    .replace(/\b(?:\+?54\s*9?\s*)?\d{8,13}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return isDummyOrSimulatedValue(cleaned) ? '' : cleaned;
}

/**
 * Extrae exclusivamente destinos vigentes y notas reales de Viaje Compartido y Viajes Laborales
 * generados en la plataforma (descarta vencidos, cancelados, vinculados o simulados, y omite PII).
 */
export function extractAnonymizedSharedAndWorkContext(
  viajesProgramados: ViajeProgramadoFirestore[] = [],
  activeRequests: SolicitudTransporteFirestore[] = [],
  nowTs: number = Date.now()
): AnonymizedSharedAndWorkContext {
  const sharedSeen = new Set<string>();
  const sharedDestinations: string[] = [];

  const workSeen = new Set<string>();
  const workTrips: AnonymizedWorkTrip[] = [];

  const noteSeen = new Set<string>();
  const userNotes: string[] = [];

  const pushSharedDest = (raw?: string | null) => {
    const clean = cleanShortDestination(raw);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (sharedSeen.has(key)) return;
    sharedSeen.add(key);
    sharedDestinations.push(clean);
  };

  const pushWorkTrip = (empresaRaw?: string | null, destinoRaw?: string | null) => {
    const empresaDestino = cleanShortDestination(empresaRaw);
    const destino = cleanShortDestination(destinoRaw);
    if (!empresaDestino && !destino) return;
    const key = `${empresaDestino.toLowerCase()}::${destino.toLowerCase()}`;
    if (workSeen.has(key)) return;
    workSeen.add(key);
    workTrips.push({
      empresaDestino: empresaDestino || destino,
      destino: destino || empresaDestino,
    });
  };

  const pushNote = (raw?: string | null) => {
    const clean = cleanShortDestination(raw);
    if (!clean || clean.length < 4) return;
    const key = clean.toLowerCase();
    if (noteSeen.has(key)) return;
    noteSeen.add(key);
    userNotes.push(clean);
  };

  const activeViajes = viajesProgramados.filter(
    (v) =>
      v.estado === 'activo' &&
      !v.solicitudVinculadaId &&
      !isViajeProgramadoExpired(v, nowTs)
  );

  for (const v of activeViajes) {
    if (v.viajeCompartido !== false) {
      pushSharedDest(v.destino);
    }
    if (v.viajeLaboral || v.empresaDestino) {
      pushWorkTrip(v.empresaDestino, v.destino);
    }
    if (v.propuestaViajeLaboral || v.propuestaEmpresaDestino) {
      pushWorkTrip(v.propuestaEmpresaDestino, v.propuestaViajanteDestino || v.destino);
    }
    if (v.notas) {
      pushNote(v.notas);
    }
  }

  const openSharedRequests = activeRequests.filter(
    (s) =>
      s.estado === 'pendiente' &&
      Boolean(s.viajeCompartido) &&
      !s.viajanteId &&
      !isSolicitudExpired(s, nowTs)
  );

  for (const s of openSharedRequests) {
    pushSharedDest(s.destino);
    if (s.viajeLaboral || s.empresaDestino) {
      pushWorkTrip(s.empresaDestino, s.destino);
    }
  }

  return {
    sharedDestinations: sharedDestinations.slice(0, 5),
    workTrips: workTrips.slice(0, 4),
    userNotes: userNotes.slice(0, 4),
    activeViajantesCount: activeViajes.length,
    openSharedRequestsCount: openSharedRequests.length,
  };
}

const insightCache = new Map<string, { at: number; result: GeminiMobilityInsightResult }>();
const inFlightRequests = new Map<string, Promise<GeminiMobilityInsightResult>>();
const CACHE_TTL_MS = 45 * 1000;

export function buildMobilityFingerprint(params: {
  corridorTitle: string;
  recentMessages: MensajeChatFirestore[];
  activeEvents: MapEvent[];
  availableProvidersCount: number;
  activeViajantesCount: number;
  rainProbability?: number | null;
  isRaining?: boolean;
  weatherConditionKey?: string;
  rotondaStage?: string;
  rotondaPositiveOverride?: boolean;
  sharedDestinationsCount?: number;
  workTripsCount?: number;
  userNotesCount?: number;
  clusterPatternsCount?: number;
}): string {
  const topMsgIds = params.recentMessages
    .map((m) => ({ id: m.id, text: extractAnalyzableChatText(m) }))
    .filter(({ text }) => Boolean(text) && isStrictTransitDisruptionOrEventText(text))
    .slice(0, 5)
    .map(({ id, text }) => `${id}:${text.slice(0, 32)}`)
    .join('|');
  const topEvIds = params.activeEvents
    .slice(0, 4)
    .map((e) => `${e.id}:${e.type}`)
    .join('|');
  const rainBucket =
    typeof params.rainProbability === 'number'
      ? Math.round(params.rainProbability / 15) * 15
      : 'na';
  return `${params.corridorTitle}::${topMsgIds}::${topEvIds}::p${params.availableProvidersCount}::v${params.activeViajantesCount}::r${rainBucket}${
    params.isRaining ? 'w' : ''
  }:${params.weatherConditionKey || ''}::rot${params.rotondaStage || 'fluido'}${
    params.rotondaPositiveOverride ? 'pos' : ''
  }::sd${params.sharedDestinationsCount || 0}::wt${
    params.workTripsCount || 0
  }::un${params.userNotesCount || 0}::cp${params.clusterPatternsCount || 0}`;
}

export async function fetchGeminiMobilityInsight(params: {
  corridorTitle: string;
  recentMessages: MensajeChatFirestore[];
  activeEvents: MapEvent[];
  availableTaxis: TaxiListing[];
  viajesProgramados: ViajeProgramadoFirestore[];
  activeRequests: SolicitudTransporteFirestore[];
  weather?: GpsWeatherData | null;
  rotondaStatus?: ColectoraTrafficStatus | null;
  clusterPatterns?: DetectedHiddenPattern[];
  realUserNotes?: string[];
  nowTs?: number;
}): Promise<GeminiMobilityInsightResult> {
  const nowTs = params.nowTs || Date.now();
  const availableNow = params.availableTaxis.filter(
    (t) =>
      t.status === 'active' &&
      (!t.endsAt || t.endsAt > nowTs) &&
      t.disponibilidad !== 'ocupado' &&
      t.disponibilidad !== 'en_pausa' &&
      t.isOnline !== false
  );
  const autoCount = availableNow.filter((t) => resolveListingServiceType(t) === 'auto').length;
  const motoCount = availableNow.filter((t) => resolveListingServiceType(t) === 'moto').length;
  const deliveryCount = availableNow.filter((t) => resolveListingServiceType(t) === 'delivery').length;
  const fleteCount = availableNow.filter((t) => resolveListingServiceType(t) === 'flete').length;

  const sharedContext = extractAnonymizedSharedAndWorkContext(
    params.viajesProgramados,
    params.activeRequests,
    nowTs
  );
  const combinedNotes = Array.from(
    new Set([...(params.realUserNotes || []), ...sharedContext.userNotes])
  ).slice(0, 5);
  const clusterPatterns = params.clusterPatterns || [];

  const fingerprint = buildMobilityFingerprint({
    corridorTitle: params.corridorTitle,
    recentMessages: params.recentMessages,
    activeEvents: params.activeEvents,
    availableProvidersCount: availableNow.length,
    activeViajantesCount: sharedContext.activeViajantesCount,
    rainProbability: params.weather?.rainProbability ?? null,
    isRaining: Boolean(params.weather?.isRaining),
    weatherConditionKey: params.weather?.conditionKey,
    rotondaStage: params.rotondaStatus?.stage || 'fluido',
    rotondaPositiveOverride: Boolean(params.rotondaStatus?.hasNewerPositiveOverride),
    sharedDestinationsCount: sharedContext.sharedDestinations.length,
    workTripsCount: sharedContext.workTrips.length,
    userNotesCount: combinedNotes.length,
    clusterPatternsCount: clusterPatterns.length,
  });

  const cached = insightCache.get(fingerprint);
  if (cached && nowTs - cached.at < CACHE_TTL_MS) {
    return cached.result;
  }

  const existingPromise = inFlightRequests.get(fingerprint);
  if (existingPromise) {
    return existingPromise;
  }

  const requestPromise = (async (): Promise<GeminiMobilityInsightResult> => {
    try {
      const response = await fetch('/api/ai/mobility-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          corridorTitle: params.corridorTitle,
          recentMessages: params.recentMessages
            .map((m) => ({
              author: m.nombreUsuario || 'Vecino',
              text: extractAnalyzableChatText(m),
              role: m.rol || 'pasajero',
              ageLabel: formatRelativeAgeLabel(getMessageTimestampSafe(m.enviadoEn), nowTs),
            }))
            .filter((m) => Boolean(m.text) && isStrictTransitDisruptionOrEventText(m.text))
            .slice(0, 10),
          activeEvents: params.activeEvents.slice(0, 6).map((e) => ({
            type: e.type,
            title: e.title,
            streetAddress: e.streetAddress,
          })),
          userNotes: combinedNotes,
          clusterPatterns: clusterPatterns.slice(0, 4).map((p) => ({
            semaforo: p.semaforo,
            tag: p.tag,
            headline: p.headline,
            guidanceText: p.guidanceText,
            clusterSize: p.clusterSize,
          })),
          weatherSummary: params.weather
            ? {
                temperatureC: params.weather.temperatureC,
                rainProbability: params.weather.rainProbability,
                isRaining: params.weather.isRaining,
                willRainSoon: params.weather.willRainSoon,
                isHighRainRisk: params.weather.isHighRainRisk,
                conditionKey: params.weather.conditionKey,
                conditionLabel: params.weather.conditionLabel,
                windSpeedKmH: params.weather.windSpeedKmh,
                visibilityKm: params.weather.visibilityKm,
              }
            : null,
          rotondaTraffic: params.rotondaStatus
            ? {
                stage: params.rotondaStatus.stage,
                shortLabel: params.rotondaStatus.shortLabel,
                label: params.rotondaStatus.label,
                summary: params.rotondaStatus.summary,
                hasNewerPositiveOverride: params.rotondaStatus.hasNewerPositiveOverride,
                reportsCount: params.rotondaStatus.reportsCount,
                chatSignalsCount: params.rotondaStatus.chatSignalsCount,
              }
            : null,
          providersSummary: {
            totalActive: params.availableTaxis.filter((t) => t.status === 'active').length,
            availableCount: availableNow.length,
            autoCount,
            motoCount,
            deliveryCount,
            fleteCount,
            sampleProviders: availableNow.slice(0, 4).map((t) => ({
              name: t.driverName,
              vehicleType: t.vehicleType,
              serviceType: resolveListingServiceType(t),
              vehicleModel: t.vehicleModel,
              seats: t.asientos || (t.vehicleType === 'moto' ? 1 : 4),
              ...(typeof t.indiceSeguridad === 'number'
                ? { safetyIndex: t.indiceSeguridad }
                : {}),
              zone: t.zone,
            })),
          },
          sharedRideSummary: {
            activeViajantesCount: sharedContext.activeViajantesCount,
            openSharedRequestsCount: sharedContext.openSharedRequestsCount,
            sharedDestinations: sharedContext.sharedDestinations,
            workTrips: sharedContext.workTrips,
          },
        }),
      });

      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.ok || !json?.data) {
        const result: GeminiMobilityInsightResult = {
          ok: false,
          errorCode: json?.errorCode || `HTTP_${response.status}`,
          errorMessage: json?.message || 'No se pudo obtener respuesta de Gemini.',
        };
        insightCache.set(fingerprint, { at: Date.now(), result });
        return result;
      }

      const result: GeminiMobilityInsightResult = {
        ok: true,
        data: json.data as GeminiMobilityInsightData,
      };
      insightCache.set(fingerprint, { at: Date.now(), result });
      return result;
    } catch (err: any) {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        errorMessage: err?.message || 'Error de conexión con el servicio de IA.',
      };
    } finally {
      inFlightRequests.delete(fingerprint);
    }
  })();

  inFlightRequests.set(fingerprint, requestPromise);
  return requestPromise;
}
