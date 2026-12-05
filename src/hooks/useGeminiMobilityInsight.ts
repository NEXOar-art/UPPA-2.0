import { useEffect, useState } from 'react';
import {
  MapEvent,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
} from '../types';
import {
  buildMobilityFingerprint,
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
  enabled: boolean;
}

export function useGeminiMobilityInsight({
  corridorTitle,
  recentMessages,
  activeEvents,
  availableTaxis,
  viajesProgramados,
  activeRequests,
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
  const activeViajantesCount = viajesProgramados.filter((v) => v.estado === 'activo').length;

  const fingerprint = buildMobilityFingerprint({
    corridorTitle,
    recentMessages,
    activeEvents,
    availableProvidersCount,
    activeViajantesCount,
  });

  const hasContentToAnalyze = recentMessages.length > 0 || activeEvents.length > 0;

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
