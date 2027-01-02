import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Bus,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  ArrowLeft,
  X,
  Users,
  Car,
  Bike,
  Package,
  Truck,
  Lock,
  CalendarDays,
  Clock,
  Radio,
  AlertTriangle,
  ShieldCheck,
  Zap,
  MapPin,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { LINEA_228_STOPS } from '../../data/linea228Stops';
import { ZARATE_LUJAN_STOPS, isZarateLujanEvent } from '../../data/zarateLujanRoute';
import { ZARATE_ESCOBAR_STOPS, isZarateEscobarEvent } from '../../data/zarateEscobarRoute';
import { LINEA_194_STOPS, isLinea194Event } from '../../data/linea194Route';
import { LINEA_204_STOPS, isLinea204Event } from '../../data/linea204Route';
import { LIMA_ZARATE_STOPS, isLimaZarateEvent } from '../../data/limaZarateRoute';
import { playMicroSound } from '../../utils/soundEffects';
import { isMapEventExpired } from '../../utils/eventExpiration';
import {
  BusDirection,
  CorridorId,
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  MitreOfficialLiveState,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
  formatProvidersBreakdown,
} from '../../types';
import { calculateRealBusSpeed } from '../../utils/busSpeedEstimator';
import { getExactDistanceKm } from '../../utils/geolocation';
import { analyzeLiveCommunityChat } from '../../utils/sentiment';
import { useGeminiMobilityInsight } from '../../hooks/useGeminiMobilityInsight';
import { extractAnonymizedSharedAndWorkContext } from '../../services/aiMobilityService';
import {
  analyzeMobilityClusters,
  BANNER_EVENT_EXPOSURE_MS,
  BANNER_VERIFIED_EVENT_RETENTION_MS,
  detectMobilityZone,
  getTrafficLightRank,
  TrafficLightColor,
} from '../../utils/mobilityClusterEngine';
import { AiMobilitySafetyDetails, ContextualNewsSnapshot } from './AiMobilitySafetyDetails';
import { WeatherDynamicBadge } from './WeatherDynamicBadge';
import { formatLiveDateTimeParts } from '../../utils/liveDateTime';
import { computeColectoraTrafficStatus, isColectoraMapEvent } from '../../utils/colectoraTraffic';
import {
  extractAnalyzableChatText,
  isStrictTransitDisruptionOrEventText,
} from '../../utils/chatTextAnalysisGuard';
import { reconcileNewsAlertWithWeather } from '../../utils/weatherConsistency';
import {
  ensureFreshTrafficNewsAlerts,
  fetchTrafficNewsAlerts,
  getCachedTrafficNewsPayload,
  selectScheduledBannerTrafficAlerts,
  subscribeTrafficNews,
  TRAFFIC_NEWS_POLL_INTERVAL_MS,
  TrafficNewsAlertItem,
} from '../../services/trafficNewsService';
import {
  eventAppliesToCorridor,
  resolveStrictEventCorridor,
} from '../../utils/eventSegmentation';

interface BusReportEventSummary {
  direction?: string;
  sentido?: string;
  routeId?: string;
  ruta?: string;
  createdAtMs?: number;
  lat?: number;
  lng?: number;
  velocidadKmH?: number;
  streetAddress?: string;
}

interface BannerNewsSegment {
  id: string;
  semaforo: TrafficLightColor;
  tag: string;
  text: string;
  timestampMs: number;
  exposureBadge?: string;
  priorityBucket?: number;
}

interface Linea228LiveContainerProps {
  onOpenChat: () => void;
  busEvents?: BusReportEventSummary[];
  allEvents?: MapEvent[];
  recentChatMessages?: MensajeChatFirestore[];
  availableTaxis?: TaxiListing[];
  viajesProgramados?: ViajeProgramadoFirestore[];
  activeRequests?: SolicitudTransporteFirestore[];
  onRequestSharedAlternative?: () => void;
  onOpenSharedRideForm?: () => void;
  onRequestPedirTransporte?: () => void;
  onOpenTaxis?: () => void;
  onOpenStops?: () => void;
  isStopsOpen?: boolean;
  pendingRequestsCount?: number;
  userLocation?: { lat: number; lng: number; isSimulated?: boolean } | null;
  hasActivePassengerTracking?: boolean;
  hasActivePassengerRide?: boolean;
  isExternalMenuOpen?: boolean;
  activeCorridor?: CorridorId;
  isViajanteProfile?: boolean;
  isPasajeroProfile?: boolean;
  isDriverProfile?: boolean;
  weather?: GpsWeatherData | null;
  mitreOfficialState?: MitreOfficialLiveState | null;
  onExpandedChange?: (expanded: boolean) => void;
}

function getSegmentStyles(semaforo: TrafficLightColor): {
  tagClass: string;
  textClass: string;
  dotClass: string;
} {
  switch (semaforo) {
    case 'rojo':
      return {
        tagClass:
          'bg-red-600 text-white border border-red-300/95 shadow-[0_0_12px_rgba(239,68,68,0.7)]',
        textClass: 'text-[#FF8C94] font-extrabold',
        dotClass: 'bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.9)]',
      };
    case 'amarillo':
      return {
        tagClass:
          'bg-amber-400 text-[#101114] border border-amber-200/95 shadow-[0_0_8px_rgba(251,191,36,0.4)]',
        textClass: 'text-[#FFE27A] font-bold',
        dotClass: 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.85)]',
      };
    default:
      return {
        tagClass:
          'bg-emerald-400 text-[#101114] border border-emerald-200/95 shadow-[0_0_8px_rgba(52,211,153,0.4)]',
        textClass: 'text-[#9EFF8C] font-bold',
        dotClass: 'bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.85)]',
      };
  }
}

function isWeatherRiskRed(weather: GpsWeatherData | null): boolean {
  if (!weather) return false;
  return Boolean(
    weather.conditionKey === 'storm' ||
      weather.isRaining ||
      weather.rainProbability >= 75 ||
      (typeof weather.windSpeedKmh === 'number' && weather.windSpeedKmh >= 50) ||
      (typeof weather.visibilityKm === 'number' && weather.visibilityKm <= 2)
  );
}

export const Linea228LiveContainer: React.FC<Linea228LiveContainerProps> = ({
  onOpenChat,
  busEvents = [],
  allEvents = [],
  recentChatMessages = [],
  availableTaxis = [],
  viajesProgramados = [],
  activeRequests = [],
  onRequestSharedAlternative,
  onOpenSharedRideForm,
  onRequestPedirTransporte,
  onOpenTaxis,
  onOpenStops,
  isStopsOpen = false,
  pendingRequestsCount = 0,
  userLocation = null,
  hasActivePassengerTracking = false,
  hasActivePassengerRide = false,
  isExternalMenuOpen = false,
  activeCorridor = 'zarate-campana',
  isViajanteProfile = false,
  isPasajeroProfile = false,
  isDriverProfile = false,
  weather = null,
  mitreOfficialState = null,
  onExpandedChange,
}) => {
  const isZarateLujan = activeCorridor === 'zarate-lujan';
  const isZarateEscobar = activeCorridor === 'zarate-escobar';
  const isLinea194 = activeCorridor === 'linea-194';
  const isLinea204 = activeCorridor === 'linea-204';
  const isLimaZarate = activeCorridor === 'lima-zarate';

  const [isVisible, setIsVisible] = useState(true);
  const [isAiDetailsOpen, setIsAiDetailsOpen] = useState(false);
  const [isInfoBadgeInline, setIsInfoBadgeInline] = useState(true);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [externalTrafficAlerts, setExternalTrafficAlerts] = useState<TrafficNewsAlertItem[]>(() => {
    const cached = getCachedTrafficNewsPayload();
    return Array.isArray(cached?.items) ? cached.items : [];
  });
  const [lastBannerSyncAtMs, setLastBannerSyncAtMs] = useState<number>(
    () => getCachedTrafficNewsPayload()?.fetchedAt || 0
  );
  const isDismissedByCloseRef = useRef(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeTrafficNews((payload) => {
      if (!active || !payload?.items) return;
      setExternalTrafficAlerts(payload.items);
      setLastBannerSyncAtMs(payload.fetchedAt || Date.now());
      setNowTs(Date.now());
    });
    const loadAlerts = async (ensureFresh = false, forceServer = false) => {
      const payload = ensureFresh
        ? await ensureFreshTrafficNewsAlerts(TRAFFIC_NEWS_POLL_INTERVAL_MS, forceServer)
        : await fetchTrafficNewsAlerts();
      if (active && payload?.items) {
        setExternalTrafficAlerts(payload.items);
        setLastBannerSyncAtMs(payload.fetchedAt || Date.now());
        setNowTs(Date.now());
      }
    };
    void loadAlerts(true, false);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void loadAlerts(true, false);
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    // Actualización automática 24/7 cada 10 minutos (todos los días de la semana)
    const interval = window.setInterval(() => {
      setNowTs(Date.now());
      void loadAlerts(true, true);
    }, TRAFFIC_NEWS_POLL_INTERVAL_MS);
    return () => {
      active = false;
      unsubscribe();
      window.clearInterval(interval);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);

  useEffect(() => {
    setIsAiDetailsOpen(false);
    if (!isVisible) return;

    setIsInfoBadgeInline(true);
    const slideTimer = window.setTimeout(() => {
      setIsInfoBadgeInline(false);
    }, 2400);

    return () => {
      window.clearTimeout(slideTimer);
    };
  }, [activeCorridor, isVisible]);

  useEffect(() => {
    if (isExternalMenuOpen || hasActivePassengerTracking) {
      setIsAiDetailsOpen(false);
      setIsVisible(false);
    }
  }, [isExternalMenuOpen, hasActivePassengerTracking]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('uppa-linea228-visibility', { detail: { visible: isVisible } })
    );
  }, [isVisible]);

  useEffect(() => {
    const expanded = isVisible && isAiDetailsOpen;
    onExpandedChange?.(expanded);
    window.dispatchEvent(
      new CustomEvent('uppa-live-card-expanded', {
        detail: { expanded },
      })
    );
  }, [isVisible, isAiDetailsOpen, onExpandedChange]);

  useEffect(() => {
    return () => {
      onExpandedChange?.(false);
      window.dispatchEvent(
        new CustomEvent('uppa-linea228-visibility', { detail: { visible: false } })
      );
      window.dispatchEvent(
        new CustomEvent('uppa-live-card-expanded', { detail: { expanded: false } })
      );
    };
  }, [onExpandedChange]);

  useEffect(() => {
    const handleVisibility = (e: Event) => {
      const custom = e as CustomEvent<{ visible: boolean }>;
      const visible = Boolean(custom.detail?.visible);
      if (visible && !isDismissedByCloseRef.current) {
        setIsVisible(true);
      }
    };

    const handleOpenFromMapButton = () => {
      isDismissedByCloseRef.current = false;
      setIsVisible(true);
    };

    window.addEventListener('uppa-map-cards-visibility', handleVisibility);
    window.addEventListener('uppa-linea228-open-from-map-btn', handleOpenFromMapButton);
    return () => {
      window.removeEventListener('uppa-map-cards-visibility', handleVisibility);
      window.removeEventListener('uppa-linea228-open-from-map-btn', handleOpenFromMapButton);
    };
  }, []);

  useEffect(() => {
    setNowTs(Date.now());
    const intervalMs = busEvents && busEvents.length > 0 ? 2000 : 15000;
    const timer = setInterval(() => {
      setNowTs(Date.now());
    }, intervalMs);
    return () => clearInterval(timer);
  }, [busEvents]);

  const getCorridorForEvent = (ev: {
    routeId?: string;
    ruta?: string;
    direction?: string;
    sentido?: string;
    title?: string;
    description?: string;
    streetAddress?: string;
    lat?: number;
    lng?: number;
  }): CorridorId => resolveStrictEventCorridor(ev);

  const corridorBusEvents = useMemo(
    () => busEvents.filter((e) => getCorridorForEvent(e) === activeCorridor),
    [busEvents, activeCorridor]
  );

  const corridorAllEvents = useMemo(
    () => allEvents.filter((e) => eventAppliesToCorridor(e, activeCorridor)),
    [allEvents, activeCorridor]
  );

  const activeZarateCount = useMemo(
    () =>
      corridorBusEvents.filter(
        (e) => e.direction === 'hacia_zarate' && nowTs - (e.createdAtMs || 0) < 60000
      ).length,
    [corridorBusEvents, nowTs]
  );

  const activeReturnCount = useMemo(
    () =>
      corridorBusEvents.filter(
        (e) =>
          (isZarateLujan
            ? e.direction === 'hacia_lujan'
            : isZarateEscobar
            ? e.direction === 'hacia_escobar'
            : isLinea194
            ? e.direction === 'hacia_once'
            : isLinea204
            ? e.direction === 'hacia_escobar_204'
            : isLimaZarate
            ? e.direction === 'hacia_lima'
            : e.direction === 'hacia_malvinas') &&
          nowTs - (e.createdAtMs || 0) < 60000
      ).length,
    [corridorBusEvents, nowTs, isZarateLujan, isZarateEscobar, isLinea194, isLinea204, isLimaZarate]
  );

  const corridorMeta = useMemo(() => {
    if (isZarateLujan) {
      return {
        lineTitle: 'Línea 228',
        corridorTitle: 'Zárate ↔ Luján',
        stopsCount: ZARATE_LUJAN_STOPS.length,
        toZarateShort: 'Luján-Zárate 📍',
        toReturnShort: 'Zárate-Luján 📍',
        toZarateFull: 'Colectivo de Luján hacia Zárate',
        toReturnFull: 'Colectivo de Zárate hacia Luján',
        returnDirection: 'hacia_lujan' as BusDirection,
        returnDestLabel: 'Luján',
        accentBorder: 'border-fuchsia-400/55',
        iconBox: 'bg-fuchsia-500 text-white border-fuchsia-300/60',
        zarateBtnClass:
          'bg-gradient-to-r from-fuchsia-500 to-fuchsia-600 hover:brightness-110 text-white border-fuchsia-300/70',
        returnBtnClass:
          'bg-gradient-to-r from-purple-500 to-purple-600 hover:brightness-110 text-white border-purple-300/70',
      };
    }
    if (isZarateEscobar) {
      return {
        lineTitle: 'Línea 228',
        corridorTitle: 'Zárate ↔ Escobar',
        stopsCount: ZARATE_ESCOBAR_STOPS.length,
        toZarateShort: 'Escobar-Zárate 📍',
        toReturnShort: 'Zárate-Escobar 📍',
        toZarateFull: 'Colectivo de Escobar hacia Zárate',
        toReturnFull: 'Colectivo de Zárate hacia Escobar',
        returnDirection: 'hacia_escobar' as BusDirection,
        returnDestLabel: 'Escobar',
        accentBorder: 'border-emerald-400/55',
        iconBox: 'bg-emerald-500 text-[#101114] border-emerald-300/70',
        zarateBtnClass:
          'bg-gradient-to-r from-emerald-400 to-emerald-500 hover:brightness-105 text-[#101114] border-emerald-200/80',
        returnBtnClass:
          'bg-gradient-to-r from-teal-400 to-teal-500 hover:brightness-105 text-[#101114] border-teal-200/80',
      };
    }
    if (isLinea194) {
      return {
        lineTitle: 'Línea 194',
        corridorTitle: 'Zárate ↔ Once',
        stopsCount: LINEA_194_STOPS.length,
        toZarateShort: 'Once-Zárate 📍',
        toReturnShort: 'Zárate-Once 📍',
        toZarateFull: 'Colectivo Línea 194 de Once hacia Zárate',
        toReturnFull: 'Colectivo Línea 194 de Zárate hacia Once',
        returnDirection: 'hacia_once' as BusDirection,
        returnDestLabel: 'Once',
        accentBorder: 'border-orange-400/60',
        iconBox: 'bg-orange-500 text-[#101114] border-orange-300/75',
        zarateBtnClass:
          'bg-gradient-to-r from-orange-400 to-orange-500 hover:brightness-105 text-[#101114] border-orange-200/85',
        returnBtnClass:
          'bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-105 text-[#101114] border-amber-200/85',
      };
    }
    if (isLinea204) {
      return {
        lineTitle: 'Línea 204',
        corridorTitle: 'Zárate ↔ Escobar',
        stopsCount: LINEA_204_STOPS.length,
        toZarateShort: 'Escobar-Zárate 📍',
        toReturnShort: 'Zárate-Escobar 📍',
        toZarateFull: 'Colectivo Línea 204 de Escobar hacia Zárate',
        toReturnFull: 'Colectivo Línea 204 de Zárate hacia Escobar',
        returnDirection: 'hacia_escobar_204' as BusDirection,
        returnDestLabel: 'Escobar (204)',
        accentBorder: 'border-indigo-400/60',
        iconBox: 'bg-indigo-500 text-white border-indigo-300/75',
        zarateBtnClass:
          'bg-gradient-to-r from-indigo-500 to-indigo-600 hover:brightness-110 text-white border-indigo-300/80',
        returnBtnClass:
          'bg-gradient-to-r from-violet-500 to-violet-600 hover:brightness-110 text-white border-violet-300/80',
      };
    }
    if (isLimaZarate) {
      return {
        lineTitle: 'Colectivos',
        corridorTitle: 'Lima ↔ Zárate',
        stopsCount: LIMA_ZARATE_STOPS.length,
        toZarateShort: 'Lima-Zárate 📍',
        toReturnShort: 'Zárate-Lima 📍',
        toZarateFull: 'Colectivo de Lima hacia Zárate',
        toReturnFull: 'Colectivo de Zárate hacia Lima',
        returnDirection: 'hacia_lima' as BusDirection,
        returnDestLabel: 'Lima',
        accentBorder: 'border-rose-400/60',
        iconBox: 'bg-rose-500 text-white border-rose-300/75',
        zarateBtnClass:
          'bg-gradient-to-r from-rose-500 to-rose-600 hover:brightness-110 text-white border-rose-300/80',
        returnBtnClass:
          'bg-gradient-to-r from-pink-500 to-pink-600 hover:brightness-110 text-white border-pink-300/80',
      };
    }
    return {
      lineTitle: 'Línea 228',
      corridorTitle: 'Zárate ↔ Campana',
      stopsCount: LINEA_228_STOPS.length,
      toZarateShort: 'Campana-Zárate 📍',
      toReturnShort: 'Zárate-Campana 📍',
      toZarateFull: 'Colectivo de Campana hacia Zárate',
      toReturnFull: 'Colectivo de Zárate hacia Campana (B° Malvinas)',
      returnDirection: 'hacia_malvinas' as BusDirection,
      returnDestLabel: 'Malvinas',
      accentBorder: 'border-[#FFF19A]/45',
      iconBox: 'bg-[#FFF19A] text-[#101114] border-[#FFF19A]',
      zarateBtnClass:
        'bg-[#FFF19A] hover:brightness-95 text-[#101114] border-[#101114]',
      returnBtnClass:
        'bg-[#B7F36B] hover:brightness-95 text-[#101114] border-[#101114]',
    };
  }, [isZarateLujan, isZarateEscobar, isLinea194, isLinea204, isLimaZarate]);

  const sharedWorkContext = useMemo(
    () => extractAnonymizedSharedAndWorkContext(viajesProgramados, activeRequests, nowTs),
    [viajesProgramados, activeRequests, nowTs]
  );

  // Análisis contextual multi-fuente + algoritmo de clustering real (SOLO colectivos y fuentes fidedignas)
  const corridorAiMetrics = useMemo(() => {
    const recentEvents = corridorAllEvents.filter((ev) => !isMapEventExpired(ev, nowTs));

    const corridorChatMessages = recentChatMessages.filter((m) => {
      const txt = extractAnalyzableChatText(m);
      if (!txt) return false;
      const sala = m.salaId || 'todos';
      if (txt.includes('[Rotonda Macdonald]')) return true;
      if (activeCorridor === 'zarate-lujan') {
        if (sala === 'zarate-lujan') return true;
        if (
          sala === 'campana-zarate' ||
          sala === 'zarate-campana' ||
          sala === 'zarate-escobar' ||
          sala === 'linea-194' ||
          sala === 'linea-204' ||
          sala === 'lima-zarate'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194') ||
          txt.includes('[Línea 204') ||
          txt.includes('[Lima ↔ Zárate]')
        ) {
          return false;
        }
        return sala === 'general' || sala === 'todos' || txt.includes('[Zárate ↔ Luján]');
      }
      if (activeCorridor === 'zarate-escobar') {
        if (sala === 'zarate-escobar') return true;
        if (
          sala === 'campana-zarate' ||
          sala === 'zarate-campana' ||
          sala === 'zarate-lujan' ||
          sala === 'linea-194' ||
          sala === 'linea-204' ||
          sala === 'lima-zarate'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194') ||
          txt.includes('[Línea 204') ||
          txt.includes('[Lima ↔ Zárate]')
        ) {
          return false;
        }
        return sala === 'general' || sala === 'todos' || txt.includes('[Zárate ↔ Escobar]');
      }
      if (activeCorridor === 'linea-194') {
        if (sala === 'linea-194') return true;
        if (
          sala === 'campana-zarate' ||
          sala === 'zarate-campana' ||
          sala === 'zarate-lujan' ||
          sala === 'zarate-escobar' ||
          sala === 'linea-204' ||
          sala === 'lima-zarate'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 204') ||
          txt.includes('[Lima ↔ Zárate]')
        ) {
          return false;
        }
        return sala === 'general' || sala === 'todos' || txt.includes('[Línea 194');
      }
      if (activeCorridor === 'linea-204') {
        if (sala === 'linea-204') return true;
        if (
          sala === 'campana-zarate' ||
          sala === 'zarate-campana' ||
          sala === 'zarate-lujan' ||
          sala === 'zarate-escobar' ||
          sala === 'linea-194' ||
          sala === 'lima-zarate'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194') ||
          txt.includes('[Lima ↔ Zárate]')
        ) {
          return false;
        }
        return sala === 'general' || sala === 'todos' || txt.includes('[Línea 204');
      }
      if (activeCorridor === 'lima-zarate') {
        if (sala === 'lima-zarate') return true;
        if (
          sala === 'campana-zarate' ||
          sala === 'zarate-campana' ||
          sala === 'zarate-lujan' ||
          sala === 'zarate-escobar' ||
          sala === 'linea-194' ||
          sala === 'linea-204'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194') ||
          txt.includes('[Línea 204')
        ) {
          return false;
        }
        return sala === 'general' || sala === 'todos' || txt.includes('[Lima ↔ Zárate]');
      }
      if (
        sala === 'zarate-lujan' ||
        sala === 'zarate-escobar' ||
        sala === 'linea-194' ||
        sala === 'linea-204' ||
        sala === 'lima-zarate'
      ) {
        return false;
      }
      if (
        txt.includes('[Zárate ↔ Luján]') ||
        txt.includes('[Zárate ↔ Escobar]') ||
        txt.includes('[Línea 194') ||
        txt.includes('[Línea 204') ||
        txt.includes('[Lima ↔ Zárate]')
      ) {
        return false;
      }
      return true;
    });

    const liveChat = analyzeLiveCommunityChat(
      corridorChatMessages,
      corridorAllEvents,
      nowTs,
      activeCorridor,
      {
        availableTaxis,
        viajesProgramados,
        activeRequests,
        corridorTitle: corridorMeta.corridorTitle,
      }
    );

    const rotondaLive = computeColectoraTrafficStatus(allEvents, recentChatMessages, nowTs);
    const hasRotondaSignal = rotondaLive.reportsCount > 0 || rotondaLive.chatSignalsCount > 0;

    // Ejecutar algoritmo semiótico, ventana 10m/2h, desplazamiento positivo y clustering real
    const clusterAnalysis = analyzeMobilityClusters({
      corridorId: activeCorridor,
      corridorTitle: corridorMeta.corridorTitle,
      chatMessages: corridorChatMessages,
      activeEvents: corridorAllEvents,
      viajesProgramados,
      activeRequests,
      availableTaxis,
      rotondaStatus: rotondaLive,
      weather,
      nowTs,
    });

    const activeAutoCount = clusterAnalysis.activeAutoCount;
    const activeMotoCount = clusterAnalysis.activeMotoCount;
    const activeDeliveryCount = clusterAnalysis.activeDeliveryCount;
    const activeFleteCount = clusterAnalysis.activeFleteCount;
    const totalProvidersAvailable = clusterAnalysis.activeProvidersCount;

    // Eventos vigentes dentro de la ventana de exposición (10m base; hasta 60m si son verificados o incidentes viales activos) y no desplazados por noticia positiva
    const bannerWindowEvents = recentEvents.filter((ev) => {
      if (ev.type === 'bus_location') return false;
      const evTs = ev.createdAtMs || (typeof ev.reportedAt === 'number' ? ev.reportedAt : nowTs);
      const isExtended = Boolean(
        ev.isVerified ||
          (ev.confirmations || 0) >= 1 ||
          ev.type === 'control' ||
          ev.type === 'late' ||
          ev.type === 'corte' ||
          ev.type === 'accident' ||
          ev.type === 'inundacion' ||
          ev.type === 'breakdown' ||
          ev.type === 'danger'
      );
      const maxWindow = isExtended
        ? BANNER_VERIFIED_EVENT_RETENTION_MS
        : BANNER_EVENT_EXPOSURE_MS;
      if (nowTs - evTs > maxWindow) return false;
      const evZone = detectMobilityZone(
        [ev.title, ev.streetAddress, ev.description].filter(Boolean).join(' '),
        ev.streetAddress || corridorMeta.corridorTitle
      ).zoneKey;
      return !clusterAnalysis.displacedZones.includes(evZone);
    });

    let delayMinutes = 0;
    bannerWindowEvents.forEach((ev) => {
      const weight = 1 + Math.min(ev.confirmations || 0, 5) * 0.18;
      if (
        ev.type === 'breakdown' ||
        ev.type === 'accident' ||
        ev.type === 'danger' ||
        ev.type === 'inundacion' ||
        ev.type === 'corte'
      ) {
        delayMinutes += Math.round(14 * weight);
      } else if (ev.type === 'late' || ev.type === 'missed') {
        delayMinutes += Math.round(9 * weight);
      } else if (ev.type === 'traffic' || ev.type === 'control') {
        delayMinutes += Math.round(6 * weight);
      }
    });

    if (liveChat.estimatedDelayMinutes && liveChat.estimatedDelayMinutes > 0) {
      delayMinutes = Math.max(delayMinutes, liveChat.estimatedDelayMinutes);
    }
    delayMinutes = Math.min(60, delayMinutes);

    const recentBusEvents = corridorBusEvents
      .filter((b) => !b.createdAtMs || nowTs - b.createdAtMs <= 25 * 60 * 1000)
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

    const speedWithExplicitValues = recentBusEvents
      .map((b) => b.velocidadKmH)
      .filter((v): v is number => typeof v === 'number' && v >= 5 && v <= 95);

    let avgSpeedKmH: number | null = null;
    if (speedWithExplicitValues.length > 0) {
      avgSpeedKmH = Math.round(
        speedWithExplicitValues.reduce((acc, v) => acc + v, 0) / speedWithExplicitValues.length
      );
    } else if (recentBusEvents.length > 0) {
      const newestBus = recentBusEvents[0];
      const prevBus = recentBusEvents[1];
      const realCalc = calculateRealBusSpeed(
        newestBus?.lat,
        newestBus?.lng,
        prevBus && prevBus.lat && prevBus.lng
          ? { lat: prevBus.lat, lng: prevBus.lng, createdAtMs: prevBus.createdAtMs }
          : null
      );
      if (realCalc.method !== 'standard') {
        avgSpeedKmH = realCalc.speedKmH;
      }
    }

    // ETA calculado ÚNICAMENTE con GPS real del usuario (nunca coordenadas simuladas o predeterminadas)
    let etaMinutes: number | null = null;
    const latestBusWithCoords = recentBusEvents.find(
      (b) => typeof b.lat === 'number' && typeof b.lng === 'number'
    );

    if (
      userLocation &&
      !userLocation.isSimulated &&
      typeof userLocation.lat === 'number' &&
      typeof userLocation.lng === 'number' &&
      latestBusWithCoords &&
      typeof latestBusWithCoords.lat === 'number' &&
      typeof latestBusWithCoords.lng === 'number'
    ) {
      const distKm = getExactDistanceKm(
        userLocation.lat,
        userLocation.lng,
        latestBusWithCoords.lat,
        latestBusWithCoords.lng
      );
      const elapsedMins = latestBusWithCoords.createdAtMs
        ? Math.max(0, (nowTs - latestBusWithCoords.createdAtMs) / 60000)
        : 1;
      const effectiveSpeed = avgSpeedKmH ?? 28;
      const travelMins = (distKm / Math.max(12, effectiveSpeed)) * 60;
      const remaining = Math.max(1, Math.round(travelMins - elapsedMins * 0.55));
      etaMinutes = Math.min(45, remaining);
    }

    const isWeatherCritical = Boolean(
      weather &&
        (weather.conditionKey === 'storm' || weather.isRaining || weather.rainProbability >= 75)
    );
    const isRainRisk = Boolean(
      weather &&
        (isWeatherCritical || weather.willRainSoon || weather.isHighRainRisk || weather.rainProbability >= 45)
    );

    const criticalMapEvent = bannerWindowEvents.find(
      (ev) =>
        ev.type === 'corte' ||
        ev.type === 'inundacion' ||
        ev.type === 'accident' ||
        ev.type === 'breakdown' ||
        ev.type === 'danger'
    );

    let criticalRouteWarning: string | null = null;
    if (rotondaLive.stage === 'severa') {
      criticalRouteWarning =
        "Rotonda McDonald's con congestión severa: va a retrasar el recorrido del colectivo — evaluá tomar otra ruta o Transporte Alternativo.";
    } else if (rotondaLive.stage === 'denso') {
      criticalRouteWarning =
        "Rotonda McDonald's muy congestionada: esto puede retrasar el paso del colectivo — contemplá ruta alternativa.";
    } else if (criticalMapEvent) {
      const place = criticalMapEvent.streetAddress ? ` en ${criticalMapEvent.streetAddress}` : '';
      criticalRouteWarning = `${criticalMapEvent.title || 'Evento activo en corredor'}${place}: puede entorpecer o retrasar el colectivo — evaluá otra vía.`;
    }

    let rainProviderReassurance: string | null = null;
    if (weather && isRainRisk) {
      const weatherHeadline =
        weather.conditionKey === 'storm'
          ? `Tormenta eléctrica (${weather.temperatureC}°C)`
          : weather.isRaining
          ? `Llueve ahora (${weather.temperatureC}°C)`
          : `Probabilidad alta de lluvia ${weather.rainProbability}% (${weather.temperatureC}°C)`;
      if (activeAutoCount + activeMotoCount > 0) {
        const passengerSummary = formatProvidersBreakdown({
          auto: activeAutoCount,
          moto: activeMotoCount,
          delivery: 0,
          flete: 0,
        });
        rainProviderReassurance = `${weatherHeadline}: resguardate y evitá esperas — hay ${passengerSummary} reales activos para trasladarte seguro.`;
      } else if (activeDeliveryCount + activeFleteCount > 0) {
        const directSummary = formatProvidersBreakdown({
          auto: 0,
          moto: 0,
          delivery: activeDeliveryCount,
          flete: activeFleteCount,
        });
        rainProviderReassurance = `${weatherHeadline}: buscá resguardo bajo techo; sin Auto/Moto Taxi libres para traslado (activos por WhatsApp: ${directSummary}).`;
      } else {
        rainProviderReassurance = `${weatherHeadline}: buscá resguardo bajo techo; sin prestadores libres visibles ahora, podés emitir solicitud en Taxis & Motos.`;
      }
    }

    const segments: BannerNewsSegment[] = [];
    const seenSegmentKeys = new Set<string>();
    const pushSegment = (seg: BannerNewsSegment) => {
      const dedupeKey = seg.text.toLowerCase().slice(0, 56);
      if (seenSegmentKeys.has(dedupeKey)) return;
      seenSegmentKeys.add(dedupeKey);
      segments.push(seg);
    };

    // 1. SEÑALES PRIORIZADAS DEL MOTOR (Eventos publicados verificados/activos, Chat <= 10m no desplazados, Clima Rojo/Amarillo, Positivas Verde)
    for (const sig of clusterAnalysis.activeBannerSignals) {
      pushSegment({
        id: sig.id,
        semaforo: sig.semaforo,
        tag: sig.tag,
        text: sig.text,
        timestampMs: sig.timestampMs,
        exposureBadge:
          sig.badgeText ||
          (sig.isUserEvent && typeof sig.remainingBannerMinutes === 'number'
            ? `${sig.remainingBannerMinutes}m`
            : undefined),
      });
    }

    // 2. ROTONDA MCDONALD'S / COLECTORA (si está en positiva desplazada -> Verde, o si está en moderado/denso/severo -> Amarillo/Rojo)
    if (rotondaLive.hasNewerPositiveOverride) {
      pushSegment({
        id: 'rotonda-positive-override',
        semaforo: 'verde',
        tag: 'ROTONDA · BUENA CIRCULACIÓN',
        text: "Rotonda McDonald's con tránsito fluido y constante — circulación normalizada",
        timestampMs: rotondaLive.latestPositiveTs || nowTs,
      });
    } else if (criticalRouteWarning && !bannerWindowEvents.some((e) => e.id === criticalMapEvent?.id)) {
      pushSegment({
        id: 'route-critical-rotonda',
        semaforo: rotondaLive.stage === 'severa' ? 'rojo' : 'amarillo',
        tag: rotondaLive.stage === 'severa' ? 'CRÍTICO · ROTONDA' : 'PRECAUCIÓN · ROTONDA',
        text: criticalRouteWarning,
        timestampMs: rotondaLive.updatedAtMs,
      });
    } else if (hasRotondaSignal && !rotondaLive.hasNewerPositiveOverride) {
      pushSegment({
        id: 'rotonda-status',
        semaforo:
          rotondaLive.stage === 'severa'
            ? 'rojo'
            : rotondaLive.stage === 'denso' || rotondaLive.stage === 'moderado'
            ? 'amarillo'
            : 'verde',
        tag: 'ROTONDA',
        text: `${rotondaLive.shortLabel} (${rotondaLive.summary})`,
        timestampMs: rotondaLive.updatedAtMs,
      });
    }

    // 3. DESTINOS REALES VIGENTES DE VIAJE COMPARTIDO (SOLO SI EXISTEN EN PLATAFORMA -> AMARILLO ATENCIÓN)
    if (clusterAnalysis.sharedDestinationClusters.length > 0) {
      const destList = clusterAnalysis.sharedDestinationClusters
        .slice(0, 3)
        .map((c) => (c.count > 1 ? `${c.destination} (${c.count})` : c.destination));
      pushSegment({
        id: 'shared-dests',
        semaforo: 'amarillo',
        tag: 'ATENCIÓN · VIAJE COMPARTIDO',
        text: `Destino real publicado: ${destList.join(' · ')} — Explorá Viaje Compartido para ahorrar`,
        timestampMs: nowTs - 1000,
      });
    }

    // 4. DESTINOS LABORALES REALES VIGENTES (SOLO SI EXISTEN EN PLATAFORMA -> AMARILLO ATENCIÓN)
    if (clusterAnalysis.workDestinationClusters.length > 0) {
      const workLabels = clusterAnalysis.workDestinationClusters.slice(0, 2).map((w) =>
        w.empresaDestino && w.destino && w.empresaDestino !== w.destino
          ? `${w.empresaDestino} (${w.destino})`
          : w.empresaDestino || w.destino
      );
      pushSegment({
        id: 'work-dests',
        semaforo: 'amarillo',
        tag: 'ATENCIÓN · VIAJE LABORAL',
        text: `Destino laboral real publicado: ${workLabels.join(' · ')} — Sumate en Viaje Compartido`,
        timestampMs: nowTs - 2000,
      });
    }

    // 5. NOTAS REALES DE USUARIOS (SOLO SI EXISTEN)
    if (clusterAnalysis.realUserNotes.length > 0) {
      pushSegment({
        id: 'user-notes-real',
        semaforo: 'amarillo',
        tag: 'NOTAS USUARIOS',
        text: clusterAnalysis.realUserNotes
          .slice(0, 2)
          .map((n) => `"${n}"`)
          .join(' · '),
        timestampMs: nowTs - 3000,
      });
    }

    // 6. PRESTADORES REALES ACTIVOS (tranquilidad / normalidad -> VERDE, diferenciando exactamente cada servicio)
    if (!rainProviderReassurance && totalProvidersAvailable > 0) {
      const providersBreakdown = formatProvidersBreakdown({
        auto: activeAutoCount,
        moto: activeMotoCount,
        delivery: activeDeliveryCount,
        flete: activeFleteCount,
      });
      pushSegment({
        id: 'providers-ready',
        semaforo: 'verde',
        tag: 'NORMAL · PRESTADORES',
        text: `Para tu tranquilidad: ${providersBreakdown} ${
          totalProvidersAvailable === 1 ? 'real activo' : 'reales activos'
        } dando servicio ahora`,
        timestampMs: nowTs - 4000,
      });
    }

    // 7. REPORTES DE CHAT DENTRO DE VENTANA DE EXPOSICIÓN DE 10 MIN (SIN ZONAS DESPLAZADAS)
    const canShowInsightInBanner = (insight: { timestampMs: number; excerpt: string } | null): boolean => {
      if (!insight) return false;
      if (nowTs - insight.timestampMs > BANNER_EVENT_EXPOSURE_MS) return false;
      const zKey = detectMobilityZone(insight.excerpt, corridorMeta.corridorTitle).zoneKey;
      return !clusterAnalysis.displacedZones.includes(zKey);
    };

    if (liveChat.hasRealData) {
      if (canShowInsightInBanner(liveChat.delaysByDirection.haciaZarate)) {
        const d = liveChat.delaysByDirection.haciaZarate!;
        pushSegment({
          id: 'delay-zarate',
          semaforo: d.severity === 'critical' ? 'rojo' : 'amarillo',
          tag: 'DEMORA → ZÁRATE',
          text: `"${d.excerpt}" (${d.ageLabel})`,
          timestampMs: d.timestampMs,
        });
      }
      if (canShowInsightInBanner(liveChat.delaysByDirection.haciaMalvinas)) {
        const d = liveChat.delaysByDirection.haciaMalvinas!;
        pushSegment({
          id: 'delay-return',
          semaforo: d.severity === 'critical' ? 'rojo' : 'amarillo',
          tag: `DEMORA → ${corridorMeta.returnDestLabel.toUpperCase()}`,
          text: `"${d.excerpt}" (${d.ageLabel})`,
          timestampMs: d.timestampMs,
        });
      }
      if (
        !liveChat.delaysByDirection.haciaZarate &&
        !liveChat.delaysByDirection.haciaMalvinas &&
        canShowInsightInBanner(liveChat.delaysByDirection.general)
      ) {
        const d = liveChat.delaysByDirection.general!;
        pushSegment({
          id: 'delay-general',
          semaforo: d.severity === 'critical' ? 'rojo' : 'amarillo',
          tag: 'DEMORA',
          text: `"${d.excerpt}" (${d.ageLabel})`,
          timestampMs: d.timestampMs,
        });
      }
      if (
        liveChat.latestPassingLocation &&
        nowTs - liveChat.latestPassingLocation.timestampMs <= BANNER_EVENT_EXPOSURE_MS
      ) {
        pushSegment({
          id: 'passing-loc',
          semaforo: 'verde',
          tag: 'PASANDO AHORA',
          text: `"${liveChat.latestPassingLocation.excerpt}" (${liveChat.latestPassingLocation.ageLabel})`,
          timestampMs: liveChat.latestPassingLocation.timestampMs,
        });
      }
      if (
        liveChat.subeStatus.state !== 'none' &&
        liveChat.subeStatus.insight &&
        nowTs - liveChat.subeStatus.insight.timestampMs <= BANNER_EVENT_EXPOSURE_MS
      ) {
        pushSegment({
          id: 'sube-info',
          semaforo: liveChat.subeStatus.state === 'failing' ? 'rojo' : 'verde',
          tag: `SUBE · ${liveChat.subeStatus.label.toUpperCase()}`,
          text: `"${liveChat.subeStatus.insight.excerpt}"`,
          timestampMs: liveChat.subeStatus.insight.timestampMs,
        });
      }
      if (
        liveChat.latestFareInfo &&
        nowTs - liveChat.latestFareInfo.insight.timestampMs <= BANNER_EVENT_EXPOSURE_MS
      ) {
        pushSegment({
          id: 'fare-info',
          semaforo: 'amarillo',
          tag: `PASAJE${liveChat.latestFareInfo.detectedAmount ? ` ${liveChat.latestFareInfo.detectedAmount}` : ''}`,
          text: `"${liveChat.latestFareInfo.insight.excerpt}"`,
          timestampMs: liveChat.latestFareInfo.insight.timestampMs,
        });
      }
    }

    if (avgSpeedKmH !== null || etaMinutes !== null) {
      const gpsBits: string[] = [];
      if (avgSpeedKmH !== null) gpsBits.push(`Velocidad real ${avgSpeedKmH} km/h`);
      if (etaMinutes !== null) gpsBits.push(`Arribo est. ~${etaMinutes} min`);
      pushSegment({
        id: 'bus-gps',
        semaforo: 'verde',
        tag: 'GPS COLECTIVO',
        text: gpsBits.join(' · '),
        timestampMs: nowTs - 5000,
      });
    }

    if (pendingRequestsCount > 0) {
      pushSegment({
        id: 'pending-reqs',
        semaforo: 'amarillo',
        tag: 'RED ACTIVA',
        text: `${pendingRequestsCount} solicitud(es) reales en curso`,
        timestampMs: nowTs - 6000,
      });
    }

    if (segments.length === 0) {
      pushSegment({
        id: 'quiet-corridor',
        semaforo: 'verde',
        tag: 'NORMAL · SIN INCIDENTES',
        text: `Circulación normal y sin alertas activas en ${corridorMeta.corridorTitle} en este instante.`,
        timestampMs: nowTs,
      });
    }

    // Orden estricto de prioridades por Semáforo (Rojo -> Amarillo -> Verde) y luego más reciente
    segments.sort((a, b) => {
      const rDiff = getTrafficLightRank(b.semaforo) - getTrafficLightRank(a.semaforo);
      if (rDiff !== 0) return rDiff;
      return b.timestampMs - a.timestampMs;
    });

    const marqueeLine = segments.map((s) => `[${s.tag}] ${s.text}`).join(' · ');

    const hasRojoSignal =
      segments.some((s) => s.semaforo === 'rojo') || clusterAnalysis.topSemaforo === 'rojo';
    const hasAmarilloSignal =
      !hasRojoSignal &&
      (segments.some((s) => s.semaforo === 'amarillo') ||
        clusterAnalysis.topSemaforo === 'amarillo');

    return {
      liveChat,
      rotondaLive,
      clusterAnalysis,
      bannerWindowEvents,
      activeAutoCount,
      activeMotoCount,
      activeDeliveryCount,
      activeFleteCount,
      corridorChatMessages,
      recentEventsCount: bannerWindowEvents.length,
      delayMinutes,
      avgSpeedKmH,
      etaMinutes,
      segments,
      marqueeLine,
      criticalRouteWarning,
      rainProviderReassurance,
      hasCriticalSignal: hasRojoSignal,
      hasAlertSignal: hasAmarilloSignal,
    };
  }, [
    activeCorridor,
    allEvents,
    corridorAllEvents,
    corridorBusEvents,
    corridorMeta.corridorTitle,
    corridorMeta.returnDestLabel,
    recentChatMessages,
    availableTaxis,
    viajesProgramados,
    activeRequests,
    weather,
    pendingRequestsCount,
    userLocation,
    nowTs,
  ]);

  // Para Gemini: enviar únicamente eventos y texto escrito relevante (sin fotos, placeholders ni charla fuera de tema) dentro de la ventana de banner (10m) y no desplazados
  const bannerScopedMessages = useMemo(
    () =>
      corridorAiMetrics.corridorChatMessages
        .map((m) => ({ msg: m, analyzableText: extractAnalyzableChatText(m) }))
        .filter(({ msg, analyzableText }) => {
          if (!analyzableText) return false;
          if (!isStrictTransitDisruptionOrEventText(analyzableText)) return false;
          const ts =
            typeof msg.enviadoEn === 'number'
              ? msg.enviadoEn
              : typeof msg.enviadoEn?.toMillis === 'function'
              ? msg.enviadoEn.toMillis()
              : nowTs;
          if (nowTs - ts > BANNER_EVENT_EXPOSURE_MS) return false;
          const zKey = detectMobilityZone(analyzableText, corridorMeta.corridorTitle).zoneKey;
          return !corridorAiMetrics.clusterAnalysis.displacedZones.includes(zKey);
        })
        .map(({ msg, analyzableText }) => ({ ...msg, texto: analyzableText })),
    [
      corridorAiMetrics.corridorChatMessages,
      corridorAiMetrics.clusterAnalysis.displacedZones,
      corridorMeta.corridorTitle,
      nowTs,
    ]
  );

  const { geminiInsight, geminiLoading, geminiError } = useGeminiMobilityInsight({
    corridorTitle: corridorMeta.corridorTitle,
    recentMessages: bannerScopedMessages,
    activeEvents: corridorAiMetrics.bannerWindowEvents,
    availableTaxis,
    viajesProgramados,
    activeRequests,
    weather,
    rotondaStatus: corridorAiMetrics.rotondaLive,
    clusterPatterns: corridorAiMetrics.clusterAnalysis.hiddenPatterns,
    realUserNotes: corridorAiMetrics.clusterAnalysis.realUserNotes,
    enabled: isVisible,
  });

  const scheduledTrafficAlerts = useMemo(
    () => selectScheduledBannerTrafficAlerts(externalTrafficAlerts, activeCorridor, nowTs),
    [externalTrafficAlerts, activeCorridor, nowTs]
  );

  const allBannerSegments = useMemo<BannerNewsSegment[]>(() => {
    // Prioridad estricta en banner:
    // 7: Evento/reporte crítico (rojo) generado por usuarios de la plataforma
    // 6: Noticia externa NUEVA crítica (rojo, primeros 10m)
    // 5: Evento/reporte de atención (amarillo) generado por usuarios de la plataforma
    // 4: Noticia externa NUEVA de atención (amarillo, primeros 10m)
    // 3: Repetición cada 60m de noticia crítica vigente (hasta 8h)
    // 2: Repetición cada 60m de noticia de atención vigente (hasta 8h)
    // 1: Información verde/normal de la plataforma (GPS, normal, SUBE ok)
    const reconciledNewsEntries: Array<{
      news: (typeof scheduledTrafficAlerts)[number]['item'];
      displayPhase: 'new' | 'repeat';
      exposureBadge: string;
      severity: 'rojo' | 'amarillo';
    }> = [];
    for (const scheduled of scheduledTrafficAlerts) {
      const check = reconcileNewsAlertWithWeather(scheduled.item, weather, nowTs);
      if (!check.keep) continue;
      reconciledNewsEntries.push({
        news: scheduled.item,
        displayPhase: scheduled.displayPhase,
        exposureBadge: check.badgeOverride || scheduled.exposureBadge,
        severity: check.adjustedSeverity,
      });
    }

    const userSegments: BannerNewsSegment[] = (
      reconciledNewsEntries.length > 0
        ? corridorAiMetrics.segments.filter((seg) => seg.id !== 'quiet-corridor')
        : [...corridorAiMetrics.segments]
    ).map((seg) => ({
      ...seg,
      priorityBucket:
        seg.semaforo === 'rojo' ? 7 : seg.semaforo === 'amarillo' ? 5 : 1,
    }));

    const list: BannerNewsSegment[] = [...userSegments];

    for (const entry of reconciledNewsEntries) {
      const { news, displayPhase, exposureBadge, severity } = entry;
      const bucket =
        displayPhase === 'new'
          ? severity === 'rojo'
            ? 6
            : 4
          : severity === 'rojo'
          ? 3
          : 2;
      list.push({
        id: news.id,
        semaforo: severity,
        tag: news.tag,
        text: news.summary,
        timestampMs: news.firstSeenAtMs || news.publishedAtMs || nowTs,
        exposureBadge,
        priorityBucket: bucket,
      });
    }

    // Avisos oficiales vigentes del Tren Mitre (argentina.gob.ar, actualizados 24/7 cada 10 min)
    if (mitreOfficialState?.notice?.hasNotice && mitreOfficialState.notice.combinedBannerText) {
      const isMitrePaused = Boolean(mitreOfficialState.isServiceInterruptedNow);
      list.push({
        id: 'mitre-official-cross-alert',
        semaforo: isMitrePaused ? 'rojo' : 'amarillo',
        tag: isMitrePaused ? 'TREN MITRE · INTERRUMPIDO' : 'TREN MITRE · OFICIAL',
        text: mitreOfficialState.notice.combinedBannerText,
        timestampMs:
          mitreOfficialState.notice.lastUpdatedAt ||
          mitreOfficialState.notice.fetchedAt ||
          nowTs,
        exposureBadge: 'OFICIAL',
        priorityBucket: isMitrePaused ? 6 : 4,
      });
    }

    if (geminiInsight?.bannerSummary) {
      let gemSemaforo: TrafficLightColor =
        geminiInsight.severity === 'critical'
          ? 'rojo'
          : geminiInsight.severity === 'alert'
          ? 'amarillo'
          : geminiInsight.severity === 'positive'
          ? 'verde'
          : corridorAiMetrics.clusterAnalysis.topSemaforo;

      // Respetar el semáforo calculado por desplazamiento positivo (ej. si la zona pasó a verde y no hay otra crisis roja)
      if (
        gemSemaforo === 'rojo' &&
        corridorAiMetrics.clusterAnalysis.topSemaforo !== 'rojo'
      ) {
        gemSemaforo = corridorAiMetrics.clusterAnalysis.topSemaforo;
      }

      const geminiSeg: BannerNewsSegment = {
        id: 'gemini-headline',
        semaforo: gemSemaforo,
        tag:
          gemSemaforo === 'rojo'
            ? 'GUÍA URGENTE'
            : gemSemaforo === 'amarillo'
            ? 'GUÍA · ATENCIÓN'
            : 'GUÍA · NORMAL',
        text: geminiInsight.bannerSummary,
        timestampMs: nowTs,
        priorityBucket: gemSemaforo === 'rojo' ? 7 : gemSemaforo === 'amarillo' ? 5 : 1,
      };
      list.push(geminiSeg);
    }

    return list.sort((a, b) => {
      const bDiff =
        (b.priorityBucket ?? getTrafficLightRank(b.semaforo)) -
        (a.priorityBucket ?? getTrafficLightRank(a.semaforo));
      if (bDiff !== 0) return bDiff;
      return b.timestampMs - a.timestampMs;
    });
  }, [
    corridorAiMetrics.segments,
    corridorAiMetrics.clusterAnalysis.topSemaforo,
    scheduledTrafficAlerts,
    mitreOfficialState,
    geminiInsight,
    weather,
    nowTs,
  ]);

  const displayMarqueeLine = useMemo(
    () => allBannerSegments.map((s) => `${s.tag}: ${s.text}`).join(' · '),
    [allBannerSegments]
  );

  // Semáforo Maestro en tiempo real (Rojo / Amarillo / Verde)
  const activeSemaforo: TrafficLightColor = useMemo(() => {
    if (allBannerSegments.some((s) => s.semaforo === 'rojo')) return 'rojo';
    if (allBannerSegments.some((s) => s.semaforo === 'amarillo')) return 'amarillo';
    return 'verde';
  }, [allBannerSegments]);

  const overallCritical = activeSemaforo === 'rojo';
  const overallAlert = activeSemaforo === 'amarillo';
  const hasSharedOrWorkOpportunity =
    sharedWorkContext.sharedDestinations.length > 0 || sharedWorkContext.workTrips.length > 0;

  const tickerContainerClass = overallCritical
    ? 'border-red-500/90 bg-gradient-to-r from-[#380B10]/95 via-[#1B1013]/95 to-[#101114]/95 shadow-[0_0_24px_rgba(239,68,68,0.34)]'
    : overallAlert
    ? 'border-amber-400/85 bg-gradient-to-r from-[#2B1F09]/95 via-[#16140F]/95 to-[#101114]/95 shadow-[0_0_18px_rgba(251,191,36,0.22)]'
    : 'border-emerald-400/75 bg-gradient-to-r from-[#0A291C]/95 via-[#101715]/95 to-[#101114]/95 shadow-[0_0_16px_rgba(52,211,153,0.18)]';

  // Etiqueta "INFO 24/7" con Semáforo Visual (Rojo: Crítico/Peligro | Amarillo: Precaución/Atención | Verde: Normalidad/Buenas noticias)
  const newsLeadBadge = overallCritical
    ? {
        mainLabel: 'INFO 24/7',
        subLabel: 'CRÍTICO',
        cls: 'bg-red-600 text-white border-red-300 shadow-[0_0_12px_rgba(239,68,68,0.7)]',
        pulse: true,
      }
    : overallAlert
    ? {
        mainLabel: 'INFO 24/7',
        subLabel: 'ATENCIÓN',
        cls: 'bg-amber-400 text-[#101114] border-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.45)]',
        pulse: false,
      }
    : {
        mainLabel: 'INFO 24/7',
        subLabel: 'NORMAL',
        cls: 'bg-emerald-400 text-[#101114] border-emerald-200 shadow-[0_0_10px_rgba(52,211,153,0.45)]',
        pulse: false,
      };

  const hasSentimentDisruption =
    overallCritical ||
    overallAlert ||
    corridorAiMetrics.clusterAnalysis.archivedUrgencies2h.length > 0 ||
    corridorAiMetrics.rotondaLive.hasNewerPositiveOverride ||
    hasSharedOrWorkOpportunity ||
    corridorAiMetrics.clusterAnalysis.hiddenPatterns.length > 0;

  const contextualStrip = useMemo(() => {
    if (corridorAiMetrics.criticalRouteWarning) {
      return {
        semaforo: 'rojo' as TrafficLightColor,
        label: corridorAiMetrics.criticalRouteWarning,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver impacto',
      };
    }
    if (corridorAiMetrics.rainProviderReassurance) {
      return {
        semaforo: (isWeatherRiskRed(weather) ? 'rojo' : 'amarillo') as TrafficLightColor,
        label: corridorAiMetrics.rainProviderReassurance,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver resguardo',
      };
    }
    if (corridorAiMetrics.rotondaLive.hasNewerPositiveOverride) {
      return {
        semaforo: 'verde' as TrafficLightColor,
        label: "Rotonda McDonald's con tránsito fluido y constante · Urgencias previas en Guía 2 hs",
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver guía 2h',
      };
    }
    if (corridorAiMetrics.clusterAnalysis.sharedDestinationClusters.length > 0) {
      const topDest = corridorAiMetrics.clusterAnalysis.sharedDestinationClusters
        .slice(0, 2)
        .map((c) => c.destination)
        .join(' · ');
      return {
        semaforo: 'amarillo' as TrafficLightColor,
        label: `Destino real compartido: ${topDest} · Explorá Viaje Compartido`,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver destinos',
      };
    }
    if (corridorAiMetrics.clusterAnalysis.workDestinationClusters.length > 0) {
      const workFirst = corridorAiMetrics.clusterAnalysis.workDestinationClusters[0];
      const label =
        workFirst.empresaDestino && workFirst.destino && workFirst.empresaDestino !== workFirst.destino
          ? `${workFirst.empresaDestino} (${workFirst.destino})`
          : workFirst.empresaDestino || workFirst.destino;
      return {
        semaforo: 'amarillo' as TrafficLightColor,
        label: `Destino laboral real: ${label} · Ver en Viaje Compartido`,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver laboral',
      };
    }
    if (corridorAiMetrics.clusterAnalysis.hiddenPatterns.length > 0) {
      const pat = corridorAiMetrics.clusterAnalysis.hiddenPatterns[0];
      return {
        semaforo: pat.semaforo,
        label: pat.headline,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver guía',
      };
    }
    if (corridorAiMetrics.clusterAnalysis.archivedUrgencies2h.length > 0) {
      return {
        semaforo: 'verde' as TrafficLightColor,
        label: `Circulación normal · ${corridorAiMetrics.clusterAnalysis.archivedUrgencies2h.length} evento(s) en historial 2 hs`,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver historial 2h',
      };
    }
    return null;
  }, [
    corridorAiMetrics.criticalRouteWarning,
    corridorAiMetrics.rainProviderReassurance,
    corridorAiMetrics.rotondaLive.hasNewerPositiveOverride,
    corridorAiMetrics.clusterAnalysis.sharedDestinationClusters,
    corridorAiMetrics.clusterAnalysis.workDestinationClusters,
    corridorAiMetrics.clusterAnalysis.hiddenPatterns,
    corridorAiMetrics.clusterAnalysis.archivedUrgencies2h.length,
    weather,
    isAiDetailsOpen,
  ]);

  const contextualSnapshot: ContextualNewsSnapshot = useMemo(
    () => ({
      rotondaLive: corridorAiMetrics.rotondaLive,
      weather,
      sharedDestinations: sharedWorkContext.sharedDestinations,
      workTrips: sharedWorkContext.workTrips,
      activeAutoCount: corridorAiMetrics.activeAutoCount,
      activeMotoCount: corridorAiMetrics.activeMotoCount,
      activeDeliveryCount: corridorAiMetrics.activeDeliveryCount,
      activeFleteCount: corridorAiMetrics.activeFleteCount,
      criticalRouteWarning: corridorAiMetrics.criticalRouteWarning,
      rainProviderReassurance: corridorAiMetrics.rainProviderReassurance,
      clusterAnalysis: corridorAiMetrics.clusterAnalysis,
    }),
    [
      corridorAiMetrics.rotondaLive,
      corridorAiMetrics.criticalRouteWarning,
      corridorAiMetrics.rainProviderReassurance,
      corridorAiMetrics.clusterAnalysis,
      corridorAiMetrics.activeAutoCount,
      corridorAiMetrics.activeMotoCount,
      corridorAiMetrics.activeDeliveryCount,
      corridorAiMetrics.activeFleteCount,
      weather,
      sharedWorkContext.sharedDestinations,
      sharedWorkContext.workTrips,
    ]
  );

  const liveDateTime = useMemo(() => formatLiveDateTimeParts(nowTs), [nowTs]);
  const lastSyncLabel = useMemo(() => {
    const mitreTs = mitreOfficialState?.notice?.fetchedAt || 0;
    const weatherTs = weather?.fetchedAt || 0;
    const latestSync = Math.max(lastBannerSyncAtMs, mitreTs, weatherTs);
    if (!latestSync) return '24/7 c/10m';
    const d = new Date(latestSync);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `Act. ${hh}:${mm} · c/10m`;
  }, [lastBannerSyncAtMs, mitreOfficialState?.notice?.fetchedAt, weather?.fetchedAt]);

  const setContainerHovering = (hovering: boolean) => {
    window.dispatchEvent(
      new CustomEvent('uppa-map-hover-controls', { detail: { hovering } })
    );
  };

  const triggerBusLocationEvent = (direction: BusDirection) => {
    playMicroSound('ui_tap');
    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
    window.dispatchEvent(
      new CustomEvent('uppa-report-bus-direction', {
        detail: { direction, corridor: activeCorridor },
      })
    );
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.section
          key="linea-228-live-container"
          aria-label={`${corridorMeta.lineTitle} · ${corridorMeta.corridorTitle}`}
          initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          onMouseEnter={() => setContainerHovering(true)}
          onMouseLeave={() => {
            if (!isAiDetailsOpen) setContainerHovering(false);
          }}
          onPointerDown={() => setContainerHovering(true)}
          className="w-full max-w-xl mx-auto px-2 sm:px-4 pointer-events-auto min-h-0 max-h-full flex flex-col"
        >
          <div
            className={`uppa-glass-ios rounded-2xl border-2 ${corridorMeta.accentBorder} shadow-[0_10px_28px_rgba(0,0,0,0.78)] p-2 sm:p-2.5 space-y-1.5 min-h-0 max-h-full flex flex-col`}
          >
            {/* Cabecera compacta del corredor de colectivos */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 shadow-sm ${corridorMeta.iconBox}`}
                >
                  <Bus className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap leading-none">
                    <h3 className="text-xs sm:text-sm font-black text-white tracking-tight">
                      {corridorMeta.lineTitle}
                    </h3>
                    <span className="text-[11px] font-bold text-[#FFF19A] truncate">
                      {corridorMeta.corridorTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[#9299A5] font-medium mt-0.5 tabular-nums flex-wrap leading-none">
                    <span>{corridorMeta.stopsCount} paradas</span>
                    {corridorAiMetrics.recentEventsCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-white font-semibold">
                          {corridorAiMetrics.recentEventsCount} rep
                        </span>
                      </>
                    )}
                    {corridorAiMetrics.avgSpeedKmH !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#B7F36B] font-bold">
                          {corridorAiMetrics.avgSpeedKmH} km/h
                        </span>
                      </>
                    )}
                    {corridorAiMetrics.etaMinutes !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#FFF19A] font-bold">
                          ~{corridorAiMetrics.etaMinutes}m
                        </span>
                      </>
                    )}
                    {corridorAiMetrics.delayMinutes > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-rose-300 font-bold">
                          +{corridorAiMetrics.delayMinutes}m demora
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playMicroSound('ui_tap');
                    isDismissedByCloseRef.current = true;
                    setIsVisible(false);
                    setIsAiDetailsOpen(false);
                    setContainerHovering(false);
                    window.dispatchEvent(new CustomEvent('uppa-map-hide-controls'));
                  }}
                  className="w-7 h-7 rounded-lg bg-[#101114] hover:border-[#FFF19A] border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                  title="Cerrar Línea 228 hasta volver a tocar Líneas"
                  aria-label="Cerrar Línea 228"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Panel meteorológico */}
            {weather && (
              <div className="shrink-0">
                <WeatherDynamicBadge
                  weather={weather}
                  tooltipPlacement="top"
                  tooltipAlign="center"
                  variant="banner"
                  showExtendedMetrics
                />
              </div>
            )}

            {/* Día, Fecha y Hora en vivo */}
            <div
              className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-[#101114]/75 border border-white/10 text-[10px] sm:text-[10.5px] tabular-nums shrink-0"
              title={liveDateTime.fullLabel}
            >
              <span className="flex items-center gap-1.5 text-white/95 font-bold min-w-0 truncate">
                <CalendarDays className="w-3 h-3 text-[#FFF19A] shrink-0" />
                <span className="text-[#FFF19A] font-black">{liveDateTime.dayName}</span>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span className="font-mono text-white/90">{liveDateTime.dateStr}</span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className="text-[9px] sm:text-[9.5px] font-bold text-sky-300/90 hidden min-[370px]:inline">
                  {lastSyncLabel}
                </span>
                <span className="flex items-center gap-1 font-mono font-black text-[#B7F36B]">
                  <Clock className="w-3 h-3 text-[#B7F36B] shrink-0" />
                  <span>{liveDateTime.timeStr}</span>
                </span>
              </span>
            </div>

            {/* Banner INFO 24/7 en vivo: entra con tarjeta INFO 24/7 al elegir línea y luego se corre para dar 100% lectura en mobile y desktop */}
            <div className={`rounded-xl border transition-colors flex flex-col min-h-0 flex-1 overflow-hidden ${tickerContainerClass}`}>
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  const next = !isAiDetailsOpen;
                  setIsAiDetailsOpen(next);
                  setContainerHovering(next);
                }}
                className="w-full min-h-[48px] px-2.5 py-2 flex flex-col justify-center gap-1 overflow-hidden cursor-pointer group text-left shrink-0"
                title={`INFO 24/7 ${corridorMeta.corridorTitle}: ${displayMarqueeLine}`}
              >
                {/* Cabecera mínima fija al correrse la tarjeta INFO 24/7 para liberar todo el ancho de lectura */}
                <AnimatePresence initial={false}>
                  {!isInfoBadgeInline && (
                    <motion.div
                      key="info247-slim-header"
                      initial={{ opacity: 0, height: 0, y: -4 }}
                      animate={{ opacity: 1, height: 'auto', y: 0 }}
                      exit={{ opacity: 0, height: 0, y: -4 }}
                      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      className="w-full flex items-center justify-between gap-2 overflow-hidden"
                    >
                      <span className="font-news-banner inline-flex items-center gap-1.5 min-w-0 truncate text-[10px] font-black uppercase tracking-wider">
                        <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              activeSemaforo === 'rojo'
                                ? 'bg-red-400 shadow-[0_0_6px_rgba(248,113,113,1)] animate-pulse'
                                : 'bg-red-950/60'
                            }`}
                          />
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              activeSemaforo === 'amarillo'
                                ? 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,1)]'
                                : 'bg-amber-950/60'
                            }`}
                          />
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              activeSemaforo === 'verde'
                                ? 'bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,1)]'
                                : 'bg-emerald-950/60'
                            }`}
                          />
                        </span>
                        <span
                          className={
                            activeSemaforo === 'rojo'
                              ? 'text-red-300'
                              : activeSemaforo === 'amarillo'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }
                        >
                          {newsLeadBadge.mainLabel} · {newsLeadBadge.subLabel}
                        </span>
                      </span>

                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#9299A5] group-hover:text-white shrink-0 transition-colors">
                        <span>{isAiDetailsOpen ? 'Ocultar' : 'Ver guía'}</span>
                        {isAiDetailsOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="w-full flex items-center min-w-0">
                  {/* Tarjeta INFO 24/7 visible al elegir línea de colectivo; luego se corre a la izquierda */}
                  <AnimatePresence initial={false}>
                    {isInfoBadgeInline && (
                      <motion.span
                        key="info247-inline-card"
                        initial={{ opacity: 0, x: -16, width: 0, marginRight: 0 }}
                        animate={{ opacity: 1, x: 0, width: 'auto', marginRight: 8 }}
                        exit={{ opacity: 0, x: -36, width: 0, marginRight: 0 }}
                        transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden shrink-0 inline-flex"
                      >
                        <span
                          className={`font-news-banner inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] sm:text-[10.5px] font-black uppercase tracking-wider shrink-0 whitespace-nowrap ${newsLeadBadge.cls}`}
                        >
                          <span
                            className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-black/35 border border-white/15 shrink-0"
                            aria-hidden="true"
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                activeSemaforo === 'rojo'
                                  ? 'bg-red-400 shadow-[0_0_6px_rgba(248,113,113,1)] animate-pulse'
                                  : 'bg-red-950/60'
                              }`}
                            />
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                activeSemaforo === 'amarillo'
                                  ? 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,1)]'
                                  : 'bg-amber-950/60'
                              }`}
                            />
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                activeSemaforo === 'verde'
                                  ? 'bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,1)]'
                                  : 'bg-emerald-950/60'
                              }`}
                            />
                          </span>
                          {newsLeadBadge.pulse ? (
                            <Radio className="w-3 h-3 shrink-0 animate-pulse" />
                          ) : (
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                          )}
                          <span>{newsLeadBadge.mainLabel}</span>
                          <span>· {newsLeadBadge.subLabel}</span>
                        </span>
                      </motion.span>
                    )}
                  </AnimatePresence>

                  {/* Cinta deslizante de noticias reales en Montserrat ampliada a ancho completo en mobile */}
                  <div className="flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_1.5%,black_98.5%,transparent)]">
                    <div className="animate-ai-micro-banner font-news-banner text-[13.5px] sm:text-[14.5px] font-bold tracking-tight whitespace-nowrap leading-snug">
                      {[0, 1].map((dupIdx) => (
                        <span
                          key={dupIdx}
                          aria-hidden={dupIdx === 1 ? true : undefined}
                          className="inline-flex items-center shrink-0 pr-10"
                        >
                          {allBannerSegments.map((seg, segIdx) => {
                            const styles = getSegmentStyles(seg.semaforo);
                            return (
                              <span
                                key={`${dupIdx}_${seg.id}_${segIdx}`}
                                className="inline-flex items-center shrink-0"
                              >
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] sm:text-[10px] font-black uppercase tracking-wider mr-1.5 ${styles.tagClass}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${styles.dotClass}`}
                                    aria-hidden="true"
                                  />
                                  <span>{seg.tag}</span>
                                  {seg.exposureBadge && (
                                    <span className="opacity-85 font-mono text-[8.5px]">
                                      · {seg.exposureBadge}
                                    </span>
                                  )}
                                </span>
                                <span className={styles.textClass}>{seg.text}</span>
                                <span className="mx-3 text-white/35 font-black" aria-hidden="true">
                                  ///
                                </span>
                              </span>
                            );
                          })}
                        </span>
                      ))}
                    </div>
                  </div>

                  {isInfoBadgeInline && (
                    <span className="shrink-0 ml-1.5 text-[#9299A5] group-hover:text-white transition-colors">
                      {isAiDetailsOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  )}
                </div>
              </button>

              {hasSentimentDisruption && contextualStrip && (
                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    const next = !isAiDetailsOpen;
                    setIsAiDetailsOpen(next);
                    setContainerHovering(next);
                  }}
                  title="Tocá para abrir la guía contextual INFO 24/7 completa"
                  className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 border-t border-white/10 text-left transition-colors cursor-pointer shrink-0 ${
                    contextualStrip.semaforo === 'rojo'
                      ? 'bg-red-950/75 hover:bg-red-900/80'
                      : contextualStrip.semaforo === 'amarillo'
                      ? 'bg-amber-950/65 hover:bg-amber-900/70'
                      : 'bg-emerald-950/60 hover:bg-emerald-900/70'
                  }`}
                >
                  <span
                    className={`font-news-banner text-[11px] sm:text-[11.5px] font-bold truncate flex items-center gap-1.5 ${
                      contextualStrip.semaforo === 'rojo'
                        ? 'text-red-200'
                        : contextualStrip.semaforo === 'amarillo'
                        ? 'text-amber-200'
                        : 'text-emerald-200'
                    }`}
                  >
                    {contextualStrip.semaforo === 'rojo' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    ) : contextualStrip.semaforo === 'amarillo' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    )}
                    <span className="truncate">{contextualStrip.label}</span>
                  </span>
                  <span
                    className={`font-news-banner text-[10px] font-black uppercase tracking-wider shrink-0 px-1.5 py-0.5 rounded ${
                      contextualStrip.semaforo === 'rojo'
                        ? 'text-white bg-red-600'
                        : contextualStrip.semaforo === 'amarillo'
                        ? 'text-[#101114] bg-amber-400'
                        : 'text-[#101114] bg-emerald-400'
                    }`}
                  >
                    {contextualStrip.cta}
                  </span>
                </button>
              )}

              <AnimatePresence>
                {isAiDetailsOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden border-t border-white/10 flex flex-col min-h-0 flex-1"
                  >
                    <div className="overflow-y-auto overscroll-contain min-h-0 flex-1 max-h-[38dvh] sm:max-h-[45dvh]">
                      <AiMobilitySafetyDetails
                        corridorTitle={corridorMeta.corridorTitle}
                        report={corridorAiMetrics.liveChat}
                        geminiInsight={geminiInsight}
                        geminiLoading={geminiLoading}
                        geminiError={geminiError}
                        contextualSnapshot={contextualSnapshot}
                        onRequestSharedAlternative={
                          onRequestSharedAlternative
                            ? () => {
                                playMicroSound('ui_tap');
                                onRequestSharedAlternative();
                              }
                            : undefined
                        }
                        onOpenTaxis={
                          onOpenTaxis
                            ? () => {
                                playMicroSound('ui_tap');
                                onOpenTaxis();
                              }
                            : undefined
                        }
                        onOpenChat={() => {
                          playMicroSound('ui_tap');
                          onOpenChat();
                        }}
                        onClose={() => {
                          setIsAiDetailsOpen(false);
                          setContainerHovering(false);
                        }}
                        showChatButton
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Grilla fija de 5 botones en el mismo formato 2x2:
                Fila 1: Viaje Compartido | Prestadores
                Fila 2: Pedir Transporte Alternativo | [Bus Ida -> | <- Vuelta Bus] */}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5 shrink-0">
              {/* 1. Viaje Compartido */}
              {(onOpenSharedRideForm || onRequestSharedAlternative) && (() => {
                const isSharedLocked =
                  isDriverProfile ||
                  hasActivePassengerRide ||
                  (isPasajeroProfile && corridorAiMetrics.activeAutoCount === 0);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      (onOpenSharedRideForm || onRequestSharedAlternative)?.();
                    }}
                    title={
                      isDriverProfile
                        ? 'Bloqueado en rol Prestador: cambiá tu rol a Pasajero o Viajante desde tu Perfil'
                        : hasActivePassengerRide
                        ? 'Tenés un viaje en curso: esperá a que finalice para pedir otro'
                        : isViajanteProfile
                        ? 'Ir al formulario de Viaje Compartido'
                        : corridorAiMetrics.activeAutoCount > 0
                        ? 'Ir al formulario de Auto Taxi con Viaje Compartido'
                        : 'Viaje Compartido requiere prestadores con Auto Taxi activos'
                    }
                    className={`min-h-[40px] px-2 sm:px-2.5 py-1 rounded-xl border-2 font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm ${
                      isDriverProfile || hasActivePassengerRide
                        ? 'bg-[#181B20]/90 border-white/15 text-white/60 hover:border-amber-400/60'
                        : isViajanteProfile || corridorAiMetrics.activeAutoCount > 0
                        ? 'bg-gradient-to-r from-[#B7F36B] to-emerald-400 hover:brightness-105 text-[#101114] border-white/80'
                        : 'bg-[#181B20] hover:border-amber-400/70 text-white/85 border-white/20'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Viaje Compartido</span>
                    </span>
                    {isSharedLocked && (
                      <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                    )}
                  </button>
                );
              })()}

              {/* 2. Prestadores */}
              {onOpenTaxis && (
                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    onOpenTaxis();
                  }}
                  title={`Prestadores habilitados: ${corridorAiMetrics.activeAutoCount} Auto Taxi · ${corridorAiMetrics.activeMotoCount} Moto Taxi · ${corridorAiMetrics.activeDeliveryCount} Delivery · ${corridorAiMetrics.activeFleteCount} Flete`}
                  aria-label={`Prestadores: ${corridorAiMetrics.activeAutoCount} Auto Taxi, ${corridorAiMetrics.activeMotoCount} Moto Taxi, ${corridorAiMetrics.activeDeliveryCount} Delivery y ${corridorAiMetrics.activeFleteCount} Flete`}
                  className="min-h-[40px] px-2 sm:px-2.5 py-1 rounded-xl border border-white/20 bg-[#181B20]/90 hover:border-[#FFF19A] text-white font-black text-[10px] sm:text-[11px] flex flex-col sm:flex-row sm:items-center justify-center sm:justify-between gap-0.5 sm:gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm min-w-0"
                >
                  <span className="truncate text-[#FFF19A] text-left leading-tight">
                    Prestadores
                  </span>
                  <span className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 shrink-0 font-mono tabular-nums text-[10px] sm:text-[10.5px]">
                    <span className="inline-flex items-center gap-0.5 text-[#FFF19A]" title="Auto Taxi">
                      <Car className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>{corridorAiMetrics.activeAutoCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[#B7F36B]" title="Moto Taxi">
                      <Bike className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>{corridorAiMetrics.activeMotoCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-emerald-300" title="Delivery">
                      <Package className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>{corridorAiMetrics.activeDeliveryCount}</span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-sky-300" title="Flete">
                      <Truck className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>{corridorAiMetrics.activeFleteCount}</span>
                    </span>
                  </span>
                </button>
              )}

              {/* 3. Pedir Transporte Alternativo (ocupa el lugar izquierdo inferior; bloqueado fuera de rol Pasajero o con viaje activo) */}
              {(() => {
                const isPedirLocked = !isPasajeroProfile || hasActivePassengerRide;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      if (onRequestPedirTransporte) {
                        onRequestPedirTransporte();
                      } else {
                        onOpenTaxis?.();
                      }
                    }}
                    title={
                      hasActivePassengerRide
                        ? 'Tenés un viaje en curso. Esperá a que finalice el proceso del viaje antes de pedir otro transporte.'
                        : !isPasajeroProfile
                        ? 'Bloqueado: cambiá tu rol a "Pasajero" desde tu Perfil para pedir Transporte Alternativo'
                        : 'Abrir formulario de Solicitud de Transporte Alternativo'
                    }
                    aria-label="Pedir Transporte Alternativo"
                    className={`min-h-[40px] px-2 sm:px-2.5 py-1 rounded-xl border-2 font-black text-[9.5px] sm:text-[10.5px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm min-w-0 ${
                      isPedirLocked
                        ? 'bg-[#181B20]/90 border-white/15 text-white/60 hover:border-amber-400/60'
                        : 'bg-gradient-to-r from-[#FFF19A] to-[#fde047] hover:brightness-105 text-[#101114] border-white/85'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 text-left">
                      <Zap
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isPedirLocked ? 'text-amber-300/80' : 'text-[#101114] fill-[#101114]'
                        }`}
                      />
                      <span className="leading-[1.08] line-clamp-2">
                        Pedir Transporte Alternativo
                      </span>
                    </span>
                    {isPedirLocked && (
                      <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                    )}
                  </button>
                );
              })()}

              {/* 4. Paradas (reubicación directa desde el panel inferior hacia la tarjeta de línea de colectivo) */}
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  onOpenStops?.();
                }}
                title={`Ver las ${corridorMeta.stopsCount} paradas y guía GPS de ${corridorMeta.corridorTitle}`}
                aria-label={`Paradas (${corridorMeta.stopsCount})`}
                aria-pressed={isStopsOpen}
                className={`min-h-[40px] px-2 sm:px-2.5 py-1 rounded-xl border-2 font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm min-w-0 ${
                  isStopsOpen
                    ? 'bg-gradient-to-r from-[#FFF5AE] to-[#F9DA4A] border-white text-[#101114]'
                    : 'bg-[#101114]/90 hover:bg-[#1C2027] text-white border-white/25 hover:border-[#FFF19A]'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <MapPin
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isStopsOpen ? 'text-[#101114]' : 'text-[#FFF19A]'
                    }`}
                  />
                  <span className="truncate">Paradas</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md font-mono text-[9.5px] font-black tabular-nums shrink-0 ${
                    isStopsOpen
                      ? 'bg-[#101114] text-[#FFF19A]'
                      : 'bg-white/10 text-[#FFF19A] border border-white/15'
                  }`}
                >
                  {corridorMeta.stopsCount}
                </span>
              </button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
};
