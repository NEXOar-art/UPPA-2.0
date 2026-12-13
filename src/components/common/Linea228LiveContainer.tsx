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
  Lock,
  CalendarDays,
  Clock,
  Radio,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { LINEA_228_STOPS } from '../../data/linea228Stops';
import { ZARATE_LUJAN_STOPS, isZarateLujanEvent } from '../../data/zarateLujanRoute';
import { ZARATE_ESCOBAR_STOPS, isZarateEscobarEvent } from '../../data/zarateEscobarRoute';
import { LINEA_194_STOPS, isLinea194Event } from '../../data/linea194Route';
import { LINEA_204_STOPS, isLinea204Event } from '../../data/linea204Route';
import { playMicroSound } from '../../utils/soundEffects';
import { isMapEventExpired } from '../../utils/eventExpiration';
import {
  BusDirection,
  CorridorId,
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
} from '../../types';
import { calculateRealBusSpeed } from '../../utils/busSpeedEstimator';
import { getExactDistanceKm } from '../../utils/geolocation';
import { analyzeLiveCommunityChat } from '../../utils/sentiment';
import { useGeminiMobilityInsight } from '../../hooks/useGeminiMobilityInsight';
import { extractAnonymizedSharedAndWorkContext } from '../../services/aiMobilityService';
import { analyzeMobilityClusters } from '../../utils/mobilityClusterEngine';
import { AiMobilitySafetyDetails, ContextualNewsSnapshot } from './AiMobilitySafetyDetails';
import { WeatherDynamicBadge } from './WeatherDynamicBadge';
import { formatLiveDateTimeParts } from '../../utils/liveDateTime';
import { computeColectoraTrafficStatus, isColectoraMapEvent } from '../../utils/colectoraTraffic';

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

type NewsSegmentKind =
  | 'critical'
  | 'weather'
  | 'shared'
  | 'work'
  | 'alert'
  | 'positive'
  | 'info';

interface BannerNewsSegment {
  id: string;
  kind: NewsSegmentKind;
  tag: string;
  text: string;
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
  onOpenTaxis?: () => void;
  pendingRequestsCount?: number;
  userLocation?: { lat: number; lng: number; isSimulated?: boolean } | null;
  hasActivePassengerTracking?: boolean;
  isExternalMenuOpen?: boolean;
  activeCorridor?: CorridorId;
  isViajanteProfile?: boolean;
  isPasajeroProfile?: boolean;
  weather?: GpsWeatherData | null;
  onExpandedChange?: (expanded: boolean) => void;
}

function getSegmentStyles(kind: NewsSegmentKind): {
  tagClass: string;
  textClass: string;
} {
  switch (kind) {
    case 'critical':
      return {
        tagClass:
          'bg-rose-600 text-white border border-rose-300/90 shadow-[0_0_12px_rgba(244,63,94,0.65)]',
        textClass: 'text-[#FF9AAD] font-extrabold',
      };
    case 'weather':
      return {
        tagClass: 'bg-sky-400 text-[#101114] border border-sky-200/90',
        textClass: 'text-sky-200 font-bold',
      };
    case 'shared':
      return {
        tagClass: 'bg-cyan-400 text-[#101114] border border-cyan-200/90',
        textClass: 'text-cyan-200 font-bold',
      };
    case 'work':
      return {
        tagClass: 'bg-[#FFF19A] text-[#101114] border border-white/80',
        textClass: 'text-[#FFF19A] font-bold',
      };
    case 'alert':
      return {
        tagClass: 'bg-amber-400 text-[#101114] border border-amber-200/90',
        textClass: 'text-amber-200 font-bold',
      };
    case 'positive':
      return {
        tagClass: 'bg-[#B7F36B] text-[#101114] border border-white/75',
        textClass: 'text-[#D6FC9E] font-bold',
      };
    default:
      return {
        tagClass: 'bg-white/20 text-white border border-white/25',
        textClass: 'text-white/95 font-semibold',
      };
  }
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
  onOpenTaxis,
  pendingRequestsCount = 0,
  userLocation = null,
  hasActivePassengerTracking = false,
  isExternalMenuOpen = false,
  activeCorridor = 'zarate-campana',
  isViajanteProfile = false,
  isPasajeroProfile = false,
  weather = null,
  onExpandedChange,
}) => {
  const isZarateLujan = activeCorridor === 'zarate-lujan';
  const isZarateEscobar = activeCorridor === 'zarate-escobar';
  const isLinea194 = activeCorridor === 'linea-194';
  const isLinea204 = activeCorridor === 'linea-204';

  const [isVisible, setIsVisible] = useState(true);
  const [isAiDetailsOpen, setIsAiDetailsOpen] = useState(false);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const isDismissedByCloseRef = useRef(false);

  useEffect(() => {
    setIsAiDetailsOpen(false);
  }, [activeCorridor]);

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
  }): CorridorId =>
    isZarateLujanEvent(ev)
      ? 'zarate-lujan'
      : isZarateEscobarEvent(ev)
      ? 'zarate-escobar'
      : isLinea194Event(ev)
      ? 'linea-194'
      : isLinea204Event(ev)
      ? 'linea-204'
      : 'zarate-campana';

  const corridorBusEvents = useMemo(
    () => busEvents.filter((e) => getCorridorForEvent(e) === activeCorridor),
    [busEvents, activeCorridor]
  );

  const corridorAllEvents = useMemo(
    () =>
      allEvents.filter(
        (e) => getCorridorForEvent(e) === activeCorridor || isColectoraMapEvent(e)
      ),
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
            : e.direction === 'hacia_malvinas') &&
          nowTs - (e.createdAtMs || 0) < 60000
      ).length,
    [corridorBusEvents, nowTs, isZarateLujan, isZarateEscobar, isLinea194, isLinea204]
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
  }, [isZarateLujan, isZarateEscobar, isLinea194, isLinea204]);

  const sharedWorkContext = useMemo(
    () => extractAnonymizedSharedAndWorkContext(viajesProgramados, activeRequests, nowTs),
    [viajesProgramados, activeRequests, nowTs]
  );

  // Análisis contextual multi-fuente + algoritmo de clustering real (SOLO colectivos y fuentes fidedignas)
  const corridorAiMetrics = useMemo(() => {
    const recentEvents = corridorAllEvents.filter((ev) => !isMapEventExpired(ev, nowTs));

    const corridorChatMessages = recentChatMessages.filter((m) => {
      const sala = m.salaId || 'todos';
      const txt = m.texto || '';
      if (txt.includes('[Rotonda Macdonald]')) return true;
      if (activeCorridor === 'zarate-lujan') {
        if (sala === 'zarate-lujan') return true;
        if (
          sala === 'campana-zarate' ||
          sala === 'zarate-campana' ||
          sala === 'zarate-escobar' ||
          sala === 'linea-194' ||
          sala === 'linea-204'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194') ||
          txt.includes('[Línea 204')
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
          sala === 'linea-204'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194') ||
          txt.includes('[Línea 204')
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
          sala === 'linea-204'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 204')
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
          sala === 'linea-194'
        ) {
          return false;
        }
        if (
          txt.includes('[Zárate ↔ Luján]') ||
          txt.includes('[Zárate ↔ Escobar]') ||
          txt.includes('[Zárate ↔ Campana]') ||
          txt.includes('[Línea 194')
        ) {
          return false;
        }
        return sala === 'general' || sala === 'todos' || txt.includes('[Línea 204');
      }
      if (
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
        txt.includes('[Línea 194') ||
        txt.includes('[Línea 204')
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

    // Ejecutar algoritmo de clustering real sobre todas las fuentes verificadas
    const clusterAnalysis = analyzeMobilityClusters({
      corridorId: activeCorridor,
      corridorTitle: corridorMeta.corridorTitle,
      chatMessages: corridorChatMessages,
      activeEvents: recentEvents,
      viajesProgramados,
      activeRequests,
      availableTaxis,
      rotondaStatus: rotondaLive,
      weather,
      nowTs,
    });

    const activeAutoCount = clusterAnalysis.activeAutoCount;
    const activeMotoCount = clusterAnalysis.activeMotoCount;
    const totalProvidersAvailable = clusterAnalysis.activeProvidersCount;

    let delayMinutes = 0;
    recentEvents.forEach((ev) => {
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

    const isRainRisk = Boolean(
      weather && (weather.isRaining || weather.isHighRainRisk || weather.rainProbability >= 50)
    );

    const criticalMapEvent = recentEvents.find(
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
      const weatherHeadline = weather.isRaining
        ? `Llueve ahora (${weather.temperatureC}°C)`
        : `Probabilidad alta de lluvia ${weather.rainProbability}% (${weather.temperatureC}°C)`;
      if (totalProvidersAvailable > 0) {
        rainProviderReassurance = `${weatherHeadline}: resguardate y evitá esperas — hay ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi reales activos para trasladarte seguro.`;
      } else {
        rainProviderReassurance = `${weatherHeadline}: buscá resguardo bajo techo; sin prestadores libres visibles ahora, podés emitir solicitud en Taxis & Motos.`;
      }
    }

    const segments: BannerNewsSegment[] = [];

    // 1. CRÍTICO: Rotonda McDonald's / cortes / accidentes / patrón de obstrucción real
    const obstructionPattern = clusterAnalysis.hiddenPatterns.find(
      (p) => p.kind === 'obstruction_cluster_pattern'
    );
    if (criticalRouteWarning) {
      segments.push({
        id: 'route-critical',
        kind: 'critical',
        tag:
          rotondaLive.stage === 'severa' || criticalMapEvent
            ? 'URGENTE · RUTA'
            : 'TRÁNSITO DENSO',
        text: criticalRouteWarning,
      });
    } else if (obstructionPattern) {
      segments.push({
        id: 'cluster-obstruction',
        kind: obstructionPattern.severity === 'critical' ? 'critical' : 'alert',
        tag: obstructionPattern.tag,
        text: `${obstructionPattern.headline} — ${obstructionPattern.guidanceText}`,
      });
    } else if (
      liveChat.latestTransportNews?.severity === 'critical' ||
      liveChat.aiMobilityAdvisory.disruptionType === 'vehicle_damaged' ||
      liveChat.aiMobilityAdvisory.disruptionType === 'cannot_complete_route'
    ) {
      segments.push({
        id: 'chat-critical',
        kind: 'critical',
        tag: 'URGENTE · SERVICIO',
        text: `${liveChat.aiMobilityAdvisory.disruptionTitle}${
          liveChat.latestTransportNews?.excerpt
            ? `: "${liveChat.latestTransportNews.excerpt}"`
            : ''
        }`,
      });
    }

    // 2. CLIMA + RESGUARDO + AUTO TAXI / MOTO TAXI REALES
    if (rainProviderReassurance) {
      segments.push({
        id: 'weather-providers',
        kind: weather?.isRaining || totalProvidersAvailable === 0 ? 'critical' : 'weather',
        tag: weather?.isRaining
          ? 'LLUVIA · RESGUARDO'
          : `LLUVIA ${weather?.rainProbability ?? 0}% · RESGUARDO`,
        text: rainProviderReassurance,
      });
    }

    // 3. DESTINOS REALES VIGENTES DE VIAJE COMPARTIDO (SOLO SI EXISTEN EN PLATAFORMA, CERO INVENCIÓN)
    if (clusterAnalysis.sharedDestinationClusters.length > 0) {
      const destList = clusterAnalysis.sharedDestinationClusters
        .slice(0, 3)
        .map((c) => (c.count > 1 ? `${c.destination} (${c.count})` : c.destination));
      segments.push({
        id: 'shared-dests',
        kind: 'shared',
        tag: 'VIAJE COMPARTIDO',
        text: `Destino real publicado: ${destList.join(' · ')} — Explorá Viaje Compartido para ahorrar`,
      });
    }

    // 4. DESTINOS LABORALES REALES VIGENTES (SOLO SI EXISTEN EN PLATAFORMA, CERO INVENCIÓN)
    if (clusterAnalysis.workDestinationClusters.length > 0) {
      const workLabels = clusterAnalysis.workDestinationClusters.slice(0, 2).map((w) =>
        w.empresaDestino && w.destino && w.empresaDestino !== w.destino
          ? `${w.empresaDestino} (${w.destino})`
          : w.empresaDestino || w.destino
      );
      segments.push({
        id: 'work-dests',
        kind: 'work',
        tag: 'VIAJE LABORAL',
        text: `Destino laboral real publicado: ${workLabels.join(' · ')} — Sumate en Viaje Compartido`,
      });
    }

    // 5. NOTAS REALES DE USUARIOS (SOLO SI EXISTEN)
    if (clusterAnalysis.realUserNotes.length > 0) {
      segments.push({
        id: 'user-notes-real',
        kind: 'info',
        tag: 'NOTAS USUARIOS',
        text: clusterAnalysis.realUserNotes
          .slice(0, 2)
          .map((n) => `"${n}"`)
          .join(' · '),
      });
    }

    // 6. ROTONDA MODERADO / FLUIDO (si hay señales reales)
    if (!criticalRouteWarning && hasRotondaSignal) {
      segments.push({
        id: 'rotonda-status',
        kind: rotondaLive.stage === 'moderado' ? 'alert' : 'positive',
        tag: 'ROTONDA',
        text: `${rotondaLive.shortLabel} (${rotondaLive.summary})`,
      });
    }

    // 7. PRESTADORES REALES ACTIVOS (tranquilidad sin lluvia)
    if (!rainProviderReassurance && totalProvidersAvailable > 0) {
      segments.push({
        id: 'providers-ready',
        kind: 'positive',
        tag: 'PRESTADORES ACTIVOS',
        text: `Para tu tranquilidad: ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi reales dando servicio ahora`,
      });
    }

    // 8. REPORTES REALES DEL CHAT COMUNITARIO, DEMORAS POR SENTIDO, SUBE, TARIFA Y GPS REAL
    if (liveChat.hasRealData) {
      if (liveChat.delaysByDirection.haciaZarate) {
        segments.push({
          id: 'delay-zarate',
          kind: liveChat.delaysByDirection.haciaZarate.severity === 'critical' ? 'critical' : 'alert',
          tag: 'DEMORA → ZÁRATE',
          text: `"${liveChat.delaysByDirection.haciaZarate.excerpt}" (${liveChat.delaysByDirection.haciaZarate.ageLabel})`,
        });
      }
      if (liveChat.delaysByDirection.haciaMalvinas) {
        segments.push({
          id: 'delay-return',
          kind: liveChat.delaysByDirection.haciaMalvinas.severity === 'critical' ? 'critical' : 'alert',
          tag: `DEMORA → ${corridorMeta.returnDestLabel.toUpperCase()}`,
          text: `"${liveChat.delaysByDirection.haciaMalvinas.excerpt}" (${liveChat.delaysByDirection.haciaMalvinas.ageLabel})`,
        });
      }
      if (
        !liveChat.delaysByDirection.haciaZarate &&
        !liveChat.delaysByDirection.haciaMalvinas &&
        liveChat.delaysByDirection.general
      ) {
        segments.push({
          id: 'delay-general',
          kind: liveChat.delaysByDirection.general.severity === 'critical' ? 'critical' : 'alert',
          tag: 'DEMORA',
          text: `"${liveChat.delaysByDirection.general.excerpt}" (${liveChat.delaysByDirection.general.ageLabel})`,
        });
      }
      if (liveChat.latestPassingLocation) {
        segments.push({
          id: 'passing-loc',
          kind: 'positive',
          tag: 'PASANDO AHORA',
          text: `"${liveChat.latestPassingLocation.excerpt}" (${liveChat.latestPassingLocation.ageLabel})`,
        });
      }
      if (liveChat.subeStatus.state !== 'none' && liveChat.subeStatus.insight) {
        segments.push({
          id: 'sube-info',
          kind: liveChat.subeStatus.state === 'failing' ? 'critical' : 'info',
          tag: `SUBE · ${liveChat.subeStatus.label.toUpperCase()}`,
          text: `"${liveChat.subeStatus.insight.excerpt}"`,
        });
      }
      if (liveChat.latestFareInfo) {
        segments.push({
          id: 'fare-info',
          kind: 'info',
          tag: `PASAJE${liveChat.latestFareInfo.detectedAmount ? ` ${liveChat.latestFareInfo.detectedAmount}` : ''}`,
          text: `"${liveChat.latestFareInfo.insight.excerpt}"`,
        });
      }
      if (liveChat.latestTransportIssue) {
        segments.push({
          id: 'transport-issue',
          kind: liveChat.latestTransportIssue.severity === 'critical' ? 'critical' : 'alert',
          tag: 'REPORTE CORREDOR',
          text: liveChat.latestTransportIssue.excerpt,
        });
      }
    } else if (segments.length === 0) {
      segments.push({
        id: 'quiet-corridor',
        kind: 'info',
        tag: 'MONITOREO ACTIVO',
        text: `Sin incidentes ni demoras reportadas en ${corridorMeta.corridorTitle} en este instante.`,
      });
    }

    if (avgSpeedKmH !== null || etaMinutes !== null) {
      const gpsBits: string[] = [];
      if (avgSpeedKmH !== null) gpsBits.push(`Velocidad real ${avgSpeedKmH} km/h`);
      if (etaMinutes !== null) gpsBits.push(`Arribo est. ~${etaMinutes} min`);
      segments.push({
        id: 'bus-gps',
        kind: 'info',
        tag: 'GPS COLECTIVO',
        text: gpsBits.join(' · '),
      });
    }

    if (pendingRequestsCount > 0) {
      segments.push({
        id: 'pending-reqs',
        kind: 'info',
        tag: 'RED ACTIVA',
        text: `${pendingRequestsCount} solicitud(es) reales en curso`,
      });
    }

    const marqueeLine = segments.map((s) => `[${s.tag}] ${s.text}`).join(' · ');

    const hasCriticalSignal =
      liveChat.tone === 'critico' ||
      Boolean(criticalRouteWarning) ||
      segments.some((s) => s.kind === 'critical');

    const hasAlertSignal =
      liveChat.tone === 'alerta' ||
      isRainRisk ||
      segments.some((s) => s.kind === 'alert');

    return {
      liveChat,
      rotondaLive,
      clusterAnalysis,
      activeAutoCount,
      activeMotoCount,
      corridorChatMessages,
      recentEventsCount: recentEvents.length,
      delayMinutes,
      avgSpeedKmH,
      etaMinutes,
      segments,
      marqueeLine,
      criticalRouteWarning,
      rainProviderReassurance,
      hasCriticalSignal,
      hasAlertSignal,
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

  const activeUnexpiredCorridorEvents = useMemo(
    () => corridorAllEvents.filter((ev) => !isMapEventExpired(ev, nowTs)),
    [corridorAllEvents, nowTs]
  );

  const { geminiInsight, geminiLoading, geminiError } = useGeminiMobilityInsight({
    corridorTitle: corridorMeta.corridorTitle,
    recentMessages: corridorAiMetrics.corridorChatMessages,
    activeEvents: activeUnexpiredCorridorEvents,
    availableTaxis,
    viajesProgramados,
    activeRequests,
    weather,
    rotondaStatus: corridorAiMetrics.rotondaLive,
    clusterPatterns: corridorAiMetrics.clusterAnalysis.hiddenPatterns,
    realUserNotes: corridorAiMetrics.clusterAnalysis.realUserNotes,
    enabled: isVisible,
  });

  const allBannerSegments = useMemo<BannerNewsSegment[]>(() => {
    const list = [...corridorAiMetrics.segments];
    if (geminiInsight?.bannerSummary) {
      const gemKind: NewsSegmentKind =
        geminiInsight.severity === 'critical'
          ? 'critical'
          : geminiInsight.severity === 'alert'
          ? 'alert'
          : geminiInsight.severity === 'positive'
          ? 'positive'
          : 'info';
      const geminiSeg: BannerNewsSegment = {
        id: 'gemini-headline',
        kind: gemKind,
        tag: gemKind === 'critical' ? 'GUÍA URGENTE' : 'GUÍA 24/7',
        text: geminiInsight.bannerSummary,
      };
      const firstNonCriticalIdx = list.findIndex((s) => s.kind !== 'critical');
      if (firstNonCriticalIdx === -1) {
        list.push(geminiSeg);
      } else {
        list.splice(firstNonCriticalIdx, 0, geminiSeg);
      }
    }
    return list;
  }, [corridorAiMetrics.segments, geminiInsight]);

  const displayMarqueeLine = useMemo(
    () => allBannerSegments.map((s) => `${s.tag}: ${s.text}`).join(' · '),
    [allBannerSegments]
  );

  const overallCritical =
    corridorAiMetrics.hasCriticalSignal || geminiInsight?.severity === 'critical';
  const overallAlert =
    !overallCritical &&
    (corridorAiMetrics.hasAlertSignal || geminiInsight?.severity === 'alert');
  const hasSharedOrWorkOpportunity =
    sharedWorkContext.sharedDestinations.length > 0 || sharedWorkContext.workTrips.length > 0;

  const tickerContainerClass = overallCritical
    ? 'border-rose-500/85 bg-gradient-to-r from-[#2D0D16]/95 via-[#171115]/95 to-[#101114]/95 shadow-[0_0_22px_rgba(244,63,94,0.30)]'
    : overallAlert
    ? 'border-amber-400/75 bg-gradient-to-r from-[#261D0D]/90 via-[#151412]/95 to-[#101114]/95 shadow-[0_0_16px_rgba(251,191,36,0.16)]'
    : hasSharedOrWorkOpportunity
    ? 'border-cyan-400/60 bg-gradient-to-r from-[#0E1E26]/90 via-[#12161D]/95 to-[#101114]/95'
    : corridorAiMetrics.liveChat.tone === 'positivo'
    ? 'border-[#B7F36B]/55 bg-[#101114]/95'
    : 'border-white/15 bg-[#101114]/95';

  // Etiqueta solicitada: "INFO 24/7" (reemplaza "IA AHORRO") con semiótica cromática de noticias
  const newsLeadBadge = overallCritical
    ? {
        mainLabel: 'INFO 24/7',
        subLabel: 'URGENTE',
        cls: 'bg-rose-600 text-white border-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.65)]',
        pulse: true,
      }
    : overallAlert
    ? {
        mainLabel: 'INFO 24/7',
        subLabel: 'ALERTA',
        cls: 'bg-amber-400 text-[#101114] border-amber-200',
        pulse: false,
      }
    : hasSharedOrWorkOpportunity
    ? {
        mainLabel: 'INFO 24/7',
        subLabel: '',
        cls: 'bg-cyan-400 text-[#101114] border-cyan-200',
        pulse: false,
      }
    : corridorAiMetrics.liveChat.tone === 'positivo'
    ? {
        mainLabel: 'INFO 24/7',
        subLabel: 'FLUIDO',
        cls: 'bg-[#B7F36B] text-[#101114] border-white/75',
        pulse: false,
      }
    : {
        mainLabel: 'INFO 24/7',
        subLabel: '',
        cls: 'bg-[#202329] text-white border-white/25',
        pulse: false,
      };

  const hasSentimentDisruption =
    overallCritical ||
    overallAlert ||
    corridorAiMetrics.liveChat.aiMobilityAdvisory.hasDisruption ||
    Boolean(geminiInsight?.suggestAlternativeTransport) ||
    hasSharedOrWorkOpportunity ||
    corridorAiMetrics.clusterAnalysis.hiddenPatterns.length > 0;

  const contextualStrip = useMemo(() => {
    if (corridorAiMetrics.criticalRouteWarning) {
      return {
        tone: 'critical' as const,
        label: corridorAiMetrics.criticalRouteWarning,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver impacto',
      };
    }
    if (corridorAiMetrics.rainProviderReassurance) {
      return {
        tone: 'weather' as const,
        label: corridorAiMetrics.rainProviderReassurance,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver resguardo',
      };
    }
    if (corridorAiMetrics.clusterAnalysis.sharedDestinationClusters.length > 0) {
      const topDest = corridorAiMetrics.clusterAnalysis.sharedDestinationClusters
        .slice(0, 2)
        .map((c) => c.destination)
        .join(' · ');
      return {
        tone: 'shared' as const,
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
        tone: 'work' as const,
        label: `Destino laboral real: ${label} · Ver en Viaje Compartido`,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver laboral',
      };
    }
    if (corridorAiMetrics.liveChat.aiMobilityAdvisory.hasDisruption) {
      return {
        tone: 'alert' as const,
        label: `${corridorAiMetrics.liveChat.aiMobilityAdvisory.disruptionTitle} · Tocá para analizar`,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Analizar',
      };
    }
    if (corridorAiMetrics.clusterAnalysis.hiddenPatterns.length > 0) {
      const pat = corridorAiMetrics.clusterAnalysis.hiddenPatterns[0];
      return {
        tone: 'work' as const,
        label: pat.headline,
        cta: isAiDetailsOpen ? 'Ocultar' : 'Ver guía',
      };
    }
    return null;
  }, [
    corridorAiMetrics.criticalRouteWarning,
    corridorAiMetrics.rainProviderReassurance,
    corridorAiMetrics.clusterAnalysis.sharedDestinationClusters,
    corridorAiMetrics.clusterAnalysis.workDestinationClusters,
    corridorAiMetrics.clusterAnalysis.hiddenPatterns,
    corridorAiMetrics.liveChat.aiMobilityAdvisory.hasDisruption,
    corridorAiMetrics.liveChat.aiMobilityAdvisory.disruptionTitle,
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
      weather,
      sharedWorkContext.sharedDestinations,
      sharedWorkContext.workTrips,
    ]
  );

  const liveDateTime = useMemo(() => formatLiveDateTimeParts(nowTs), [nowTs]);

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
          className="w-full max-w-xl mx-auto px-2 sm:px-4 pointer-events-auto max-h-full flex flex-col"
        >
          <div
            className={`uppa-glass-ios rounded-2xl border-2 ${corridorMeta.accentBorder} shadow-[0_10px_28px_rgba(0,0,0,0.78)] p-2 sm:p-2.5 space-y-1.5 max-h-full flex flex-col`}
          >
            {/* Cabecera compacta del corredor de colectivos */}
            <div className="flex items-center justify-between gap-2">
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
                  title="Cerrar Línea 228 hasta volver a tocar Mapa"
                  aria-label="Cerrar Línea 228"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Panel meteorológico */}
            {weather && (
              <WeatherDynamicBadge
                weather={weather}
                tooltipPlacement="top"
                tooltipAlign="center"
                variant="banner"
                showExtendedMetrics
              />
            )}

            {/* Día, Fecha y Hora en vivo */}
            <div
              className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-[#101114]/75 border border-white/10 text-[10px] sm:text-[10.5px] tabular-nums"
              title={liveDateTime.fullLabel}
            >
              <span className="flex items-center gap-1.5 text-white/95 font-bold min-w-0 truncate">
                <CalendarDays className="w-3 h-3 text-[#FFF19A] shrink-0" />
                <span className="text-[#FFF19A] font-black">{liveDateTime.dayName}</span>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span className="font-mono text-white/90">{liveDateTime.dateStr}</span>
              </span>
              <span className="flex items-center gap-1 font-mono font-black text-[#B7F36B] shrink-0">
                <Clock className="w-3 h-3 text-[#B7F36B] shrink-0" />
                <span>{liveDateTime.timeStr}</span>
              </span>
            </div>

            {/* Banner INFO 24/7 en vivo (Montserrat ampliado + semiótica de noticias + clustering real) */}
            <div className={`rounded-xl border transition-colors flex flex-col min-h-0 ${tickerContainerClass}`}>
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  setIsAiDetailsOpen((prev) => {
                    const next = !prev;
                    setContainerHovering(next);
                    return next;
                  });
                }}
                className="w-full px-2 py-2 flex items-center gap-2 overflow-hidden cursor-pointer group text-left"
                title={`INFO 24/7 ${corridorMeta.corridorTitle}: ${displayMarqueeLine}`}
              >
                {/* Zócalo fijo INFO 24/7 */}
                <span
                  className={`font-news-banner inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] sm:text-[10.5px] font-black uppercase tracking-wider shrink-0 ${newsLeadBadge.cls}`}
                >
                  {newsLeadBadge.pulse ? (
                    <Radio className="w-3 h-3 shrink-0 animate-pulse" />
                  ) : (
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                  )}
                  <span>{newsLeadBadge.mainLabel}</span>
                  {newsLeadBadge.subLabel && <span>· {newsLeadBadge.subLabel}</span>}
                </span>

                {/* Cinta deslizante de noticias reales en Montserrat ampliada */}
                <div className="flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_3%,black_97%,transparent)]">
                  <div className="animate-ai-micro-banner font-news-banner text-[12.5px] sm:text-[13.5px] font-bold tracking-tight whitespace-nowrap leading-none">
                    {[0, 1].map((dupIdx) => (
                      <span
                        key={dupIdx}
                        aria-hidden={dupIdx === 1 ? true : undefined}
                        className="inline-flex items-center shrink-0 pr-10"
                      >
                        {allBannerSegments.map((seg, segIdx) => {
                          const styles = getSegmentStyles(seg.kind);
                          return (
                            <span
                              key={`${dupIdx}_${seg.id}_${segIdx}`}
                              className="inline-flex items-center shrink-0"
                            >
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] sm:text-[10px] font-black uppercase tracking-wider mr-1.5 ${styles.tagClass}`}
                              >
                                {seg.tag}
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

                <span className="shrink-0 text-[#9299A5] group-hover:text-white transition-colors">
                  {isAiDetailsOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {hasSentimentDisruption && contextualStrip && (
                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    setIsAiDetailsOpen((prev) => {
                      const next = !prev;
                      setContainerHovering(next);
                      return next;
                    });
                  }}
                  title="Tocá para abrir la guía contextual INFO 24/7 completa"
                  className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 border-t border-white/10 text-left transition-colors cursor-pointer ${
                    contextualStrip.tone === 'critical'
                      ? 'bg-rose-950/75 hover:bg-rose-900/80'
                      : contextualStrip.tone === 'weather'
                      ? 'bg-sky-950/65 hover:bg-sky-900/70'
                      : contextualStrip.tone === 'shared'
                      ? 'bg-cyan-950/60 hover:bg-cyan-900/70'
                      : 'bg-[#101114]/75 hover:bg-[#101114]/90'
                  }`}
                >
                  <span
                    className={`font-news-banner text-[11px] sm:text-[11.5px] font-bold truncate flex items-center gap-1.5 ${
                      contextualStrip.tone === 'critical'
                        ? 'text-rose-200'
                        : contextualStrip.tone === 'weather'
                        ? 'text-sky-200'
                        : contextualStrip.tone === 'shared'
                        ? 'text-cyan-200'
                        : 'text-[#FFF19A]'
                    }`}
                  >
                    {contextualStrip.tone === 'critical' && (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    )}
                    <span className="truncate">{contextualStrip.label}</span>
                  </span>
                  <span
                    className={`font-news-banner text-[10px] font-black uppercase tracking-wider shrink-0 ${
                      contextualStrip.tone === 'critical'
                        ? 'text-white px-1.5 py-0.5 rounded bg-rose-600'
                        : 'text-[#B7F36B]'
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
                    className="overflow-hidden border-t border-white/10 flex flex-col min-h-0"
                  >
                    <div className="overflow-y-auto overscroll-contain max-h-[38dvh] sm:max-h-[45dvh]">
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

            {/* Accesos constantes de Transporte Alternativo: Viaje Compartido + Prestadores (Auto/Moto) */}
            {(onOpenSharedRideForm || onRequestSharedAlternative || onOpenTaxis) && (
              <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                {(onOpenSharedRideForm || onRequestSharedAlternative) && (
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      (onOpenSharedRideForm || onRequestSharedAlternative)?.();
                    }}
                    title={
                      isViajanteProfile
                        ? 'Ir al formulario de Viaje Compartido'
                        : !isPasajeroProfile
                        ? 'Ver viajes compartidos y pedidos en Taxis & Motos'
                        : corridorAiMetrics.activeAutoCount > 0
                        ? 'Ir al formulario de Auto Taxi con Viaje Compartido'
                        : 'Viaje Compartido requiere prestadores con Auto Taxi activos'
                    }
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl border-2 font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm ${
                      isViajanteProfile || corridorAiMetrics.activeAutoCount > 0
                        ? 'bg-gradient-to-r from-[#B7F36B] to-emerald-400 hover:brightness-105 text-[#101114] border-white/80'
                        : 'bg-[#181B20] hover:border-amber-400/70 text-white/85 border-white/20'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Viaje Compartido</span>
                    </span>
                    {isPasajeroProfile && corridorAiMetrics.activeAutoCount === 0 && (
                      <Lock className="w-3 h-3 text-amber-300 shrink-0" />
                    )}
                  </button>
                )}

                {onOpenTaxis && (
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      onOpenTaxis();
                    }}
                    title={`Prestadores activos: ${corridorAiMetrics.activeAutoCount} Auto Taxi · ${corridorAiMetrics.activeMotoCount} Moto Taxi`}
                    aria-label={`Prestadores: ${corridorAiMetrics.activeAutoCount} Auto Taxi y ${corridorAiMetrics.activeMotoCount} Moto Taxi`}
                    className="min-h-[34px] px-2.5 py-1 rounded-xl border border-white/20 bg-[#181B20]/90 hover:border-[#FFF19A] text-white font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm"
                  >
                    <span className="truncate text-[#FFF19A]">Prestadores</span>
                    <span className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10.5px]">
                      <span className="inline-flex items-center gap-0.5 text-[#B7F36B]">
                        <Car className="w-3.5 h-3.5 shrink-0" />
                        <span>{corridorAiMetrics.activeAutoCount}</span>
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[#FFF19A]">
                        <Bike className="w-3.5 h-3.5 shrink-0" />
                        <span>{corridorAiMetrics.activeMotoCount}</span>
                      </span>
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Botones fijos de eventos de Ubicación de Colectivo según el recorrido activo */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => triggerBusLocationEvent('hacia_zarate')}
                title={corridorMeta.toZarateFull}
                aria-label={corridorMeta.toZarateFull}
                className={`min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-xl border-2 font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1 active:scale-95 transition-all cursor-pointer shadow-sm ${corridorMeta.zarateBtnClass}`}
              >
                <span className="flex items-center gap-1 min-w-0">
                  <Bus className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{corridorMeta.toZarateShort}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {activeZarateCount > 0 && (
                    <span className="px-1 py-0.2 rounded bg-black/25 font-mono text-[9.5px] tabular-nums">
                      {activeZarateCount}
                    </span>
                  )}
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => triggerBusLocationEvent(corridorMeta.returnDirection)}
                title={corridorMeta.toReturnFull}
                aria-label={corridorMeta.toReturnFull}
                className={`min-h-[38px] px-2 sm:px-2.5 py-1.5 rounded-xl border-2 font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1 active:scale-95 transition-all cursor-pointer shadow-sm ${corridorMeta.returnBtnClass}`}
              >
                <span className="flex items-center gap-1 min-w-0">
                  <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{corridorMeta.toReturnShort}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  {activeReturnCount > 0 && (
                    <span className="px-1 py-0.2 rounded bg-black/25 font-mono text-[9.5px] tabular-nums">
                      {activeReturnCount}
                    </span>
                  )}
                  <Bus className="w-3.5 h-3.5 shrink-0" />
                </span>
              </button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
};
