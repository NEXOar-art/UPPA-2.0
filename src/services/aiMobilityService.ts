import { MensajeChatFirestore, MapEvent, TaxiListing, ViajeProgramadoFirestore, SolicitudTransporteFirestore } from '../types';
import { formatRelativeAgeLabel, getMessageTimestampSafe } from './aiMobilityHelpers';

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
  suggestAlternativeTransport: boolean;
  suggestSharedRide: boolean;
}

export interface GeminiMobilityInsightResult {
  ok: boolean;
  data?: GeminiMobilityInsightData;
  errorMessage?: string;
  errorCode?: string;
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
}): string {
  const topMsgIds = params.recentMessages
    .slice(0, 5)
    .map((m) => `${m.id}:${(m.texto || '').slice(0, 32)}`)
    .join('|');
  const topEvIds = params.activeEvents
    .slice(0, 4)
    .map((e) => `${e.id}:${e.type}`)
    .join('|');
  return `${params.corridorTitle}::${topMsgIds}::${topEvIds}::p${params.availableProvidersCount}::v${params.activeViajantesCount}`;
}

export async function fetchGeminiMobilityInsight(params: {
  corridorTitle: string;
  recentMessages: MensajeChatFirestore[];
  activeEvents: MapEvent[];
  availableTaxis: TaxiListing[];
  viajesProgramados: ViajeProgramadoFirestore[];
  activeRequests: SolicitudTransporteFirestore[];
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
  const autoCount = availableNow.filter((t) => t.vehicleType === 'auto').length;
  const motoCount = availableNow.filter((t) => t.vehicleType === 'moto').length;

  const activeViajantesCount = params.viajesProgramados.filter(
    (v) => v.estado === 'activo'
  ).length;
  const openSharedRequestsCount = params.activeRequests.filter(
    (s) => s.estado === 'pendiente' && Boolean(s.viajeCompartido) && !s.viajanteId
  ).length;

  const fingerprint = buildMobilityFingerprint({
    corridorTitle: params.corridorTitle,
    recentMessages: params.recentMessages,
    activeEvents: params.activeEvents,
    availableProvidersCount: availableNow.length,
    activeViajantesCount,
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
          recentMessages: params.recentMessages.slice(0, 10).map((m) => ({
            author: m.nombreUsuario || 'Vecino',
            text: m.texto || '',
            role: m.rol || 'pasajero',
            ageLabel: formatRelativeAgeLabel(getMessageTimestampSafe(m.enviadoEn), nowTs),
          })),
          activeEvents: params.activeEvents.slice(0, 6).map((e) => ({
            type: e.type,
            title: e.title,
            streetAddress: e.streetAddress,
          })),
          providersSummary: {
            totalActive: params.availableTaxis.filter((t) => t.status === 'active').length,
            availableCount: availableNow.length,
            autoCount,
            motoCount,
            sampleProviders: availableNow.slice(0, 4).map((t) => ({
              name: t.driverName,
              vehicleType: t.vehicleType,
              vehicleModel: t.vehicleModel,
              seats: t.asientos || (t.vehicleType === 'moto' ? 1 : 4),
              safetyIndex: typeof t.indiceSeguridad === 'number' ? t.indiceSeguridad : 94,
              zone: t.zone,
            })),
          },
          sharedRideSummary: {
            activeViajantesCount,
            openSharedRequestsCount,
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
