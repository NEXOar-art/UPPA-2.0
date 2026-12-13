import { useEffect, useState } from 'react';
import {
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
} from '../types';
import { ColectoraTrafficStatus } from '../utils/colectoraTraffic';
import { DetectedHiddenPattern } from '../utils/mobilityClusterEngine';
import {
  buildMobilityFingerprint,
  extractAnonymizedSharedAndWorkContext,
  fetchGeminiMobilityInsight,
  GeminiMobilityInsightData,
} from '../services/aiMobilityService';

interface UseGeminiMobilityInsightParams {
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
  enabled: boolean;
}

export function useGeminiMobilityInsight({
  corridorTitle,
  recentMessages,
  activeEvents,
  availableTaxis,
  viajesProgramados,
  activeRequests,
  weather = null,
  rotondaStatus = null,
  clusterPatterns = [],
  realUserNotes = [],
  enabled,
}: UseGeminiMobilityInsightParams) {
  const [geminiInsight, setGeminiInsight] = useState<GeminiMobilityInsightData | null>(null);
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [geminiError, setGeminiError] = useState<string | null>(null);

  const nowTs = Date.now();
  const availableProvidersCount = availableTaxis.filter(
    (t) =>
      t.status === 'active' &&
      (!t.endsAt || t.endsAt > nowTs) &&
      t.disponibilidad !== 'ocupado' &&
      t.disponibilidad !== 'en_pausa' &&
      t.isOnline !== false
  ).length;

  const sharedContext = extractAnonymizedSharedAndWorkContext(
    viajesProgramados,
    activeRequests,
    nowTs
  );
  const combinedNotesCount = new Set([...realUserNotes, ...sharedContext.userNotes]).size;

  const fingerprint = buildMobilityFingerprint({
    corridorTitle,
    recentMessages,
    activeEvents,
    availableProvidersCount,
    activeViajantesCount: sharedContext.activeViajantesCount,
    rainProbability: weather?.rainProbability ?? null,
    isRaining: Boolean(weather?.isRaining),
    weatherConditionKey: weather?.conditionKey,
    rotondaStage: rotondaStatus?.stage || 'fluido',
    rotondaPositiveOverride: Boolean(rotondaStatus?.hasNewerPositiveOverride),
    sharedDestinationsCount: sharedContext.sharedDestinations.length,
    workTripsCount: sharedContext.workTrips.length,
    userNotesCount: combinedNotesCount,
    clusterPatternsCount: clusterPatterns.length,
  });

  const hasWeatherAlert = Boolean(
    weather &&
      (weather.conditionKey === 'storm' ||
        weather.isRaining ||
        weather.isHighRainRisk ||
        weather.rainProbability >= 45)
  );
  const hasRotondaAlert = Boolean(
    rotondaStatus &&
      (rotondaStatus.stage === 'denso' ||
        rotondaStatus.stage === 'severa' ||
        rotondaStatus.hasNewerPositiveOverride)
  );
  const hasSharedOrWorkSignal =
    sharedContext.sharedDestinations.length > 0 ||
    sharedContext.workTrips.length > 0 ||
    combinedNotesCount > 0;

  const hasContentToAnalyze =
    recentMessages.length > 0 ||
    activeEvents.length > 0 ||
    hasWeatherAlert ||
    hasRotondaAlert ||
    hasSharedOrWorkSignal ||
    clusterPatterns.length > 0;

  useEffect(() => {
    if (!enabled || !hasContentToAnalyze) {
      setGeminiInsight(null);
      setGeminiError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setGeminiLoading(true);
      const res = await fetchGeminiMobilityInsight({
        corridorTitle,
        recentMessages,
        activeEvents,
        availableTaxis,
        viajesProgramados,
        activeRequests,
        weather,
        rotondaStatus,
        clusterPatterns,
        realUserNotes,
        nowTs: Date.now(),
      });
      if (cancelled) return;
      setGeminiLoading(false);
      if (res.ok && res.data) {
        setGeminiInsight(res.data);
        setGeminiError(null);
      } else {
        setGeminiError(res.errorMessage || null);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, hasContentToAnalyze, fingerprint]);

  return {
    geminiInsight,
    geminiLoading,
    geminiError,
  };
}
