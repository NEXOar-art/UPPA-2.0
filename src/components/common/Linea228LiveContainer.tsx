import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Bus,
  ChevronDown,
  ChevronUp,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  X,
  Users,
  Car,
  Bike,
  Lock,
  CalendarDays,
  Clock,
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
import { AiMobilitySafetyDetails } from './AiMobilitySafetyDetails';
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
  userLocation?: { lat: number; lng: number } | null;
  hasActivePassengerTracking?: boolean;
  isExternalMenuOpen?: boolean;
  activeCorridor?: CorridorId;
  isViajanteProfile?: boolean;
  isPasajeroProfile?: boolean;
  weather?: GpsWeatherData | null;
  onExpandedChange?: (expanded: boolean) => void;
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

  // Visible por defecto al iniciar el mapa para mostrar información constante de colectivos y transporte alternativo.
  // Si el usuario toca "X", queda cerrado hasta que presione el botón Mapa o seleccione otra línea.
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

  // Análisis de Sentimiento IA EN VIVO estrictamente filtrado al recorrido activo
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

    let etaMinutes: number | null = null;
    const latestBusWithCoords = recentBusEvents.find(
      (b) => typeof b.lat === 'number' && typeof b.lng === 'number'
    );

    if (
      latestBusWithCoords &&
      typeof latestBusWithCoords.lat === 'number' &&
      typeof latestBusWithCoords.lng === 'number'
    ) {
      const refLat = userLocation?.lat ?? -34.185;
      const refLng = userLocation?.lng ?? -58.952;
      const distKm = getExactDistanceKm(refLat, refLng, latestBusWithCoords.lat, latestBusWithCoords.lng);
      const elapsedMins = latestBusWithCoords.createdAtMs
        ? Math.max(0, (nowTs - latestBusWithCoords.createdAtMs) / 60000)
        : 1;
      const effectiveSpeed = avgSpeedKmH ?? 28;
      const travelMins = (distKm / Math.max(12, effectiveSpeed)) * 60;
      const remaining = Math.max(1, Math.round(travelMins - elapsedMins * 0.55));
      etaMinutes = Math.min(45, remaining);
    }

    const rotondaLive = computeColectoraTrafficStatus(allEvents, recentChatMessages, nowTs);
    const hasRotondaSignal = rotondaLive.reportsCount > 0 || rotondaLive.chatSignalsCount > 0;

    const marqueeParts: string[] = [];
    if (hasRotondaSignal) {
      const rotondaDot =
        rotondaLive.stage === 'severa'
          ? '🔴'
          : rotondaLive.stage === 'denso'
          ? '🟠'
          : rotondaLive.stage === 'moderado'
          ? '🟡'
          : '🟢';
      marqueeParts.push(`${rotondaDot} Rotonda: ${rotondaLive.shortLabel}`);
    }
    if (liveChat.hasRealData) {
      if (liveChat.userChatCount > 0) {
        marqueeParts.push(
          `Chat ${corridorMeta.corridorTitle}: ${liveChat.statusBadge} (${liveChat.userChatCount})`
        );
      } else {
        marqueeParts.push(`${corridorMeta.corridorTitle}: ${liveChat.statusBadge}`);
      }

      if (liveChat.latestTransportNews) {
        marqueeParts.push(
          `${liveChat.latestTransportNews.badge}: "${liveChat.latestTransportNews.excerpt}" (${liveChat.latestTransportNews.ageLabel})`
        );
      }
      if (liveChat.delaysByDirection.haciaZarate) {
        marqueeParts.push(
          `Retraso → Zárate: "${liveChat.delaysByDirection.haciaZarate.excerpt}" (${liveChat.delaysByDirection.haciaZarate.ageLabel})`
        );
      }
      if (liveChat.delaysByDirection.haciaMalvinas) {
        marqueeParts.push(
          `Retraso → ${corridorMeta.returnDestLabel}: "${liveChat.delaysByDirection.haciaMalvinas.excerpt}" (${liveChat.delaysByDirection.haciaMalvinas.ageLabel})`
        );
      }
      if (
        !liveChat.delaysByDirection.haciaZarate &&
        !liveChat.delaysByDirection.haciaMalvinas &&
        liveChat.delaysByDirection.general
      ) {
        marqueeParts.push(
          `Demora: "${liveChat.delaysByDirection.general.excerpt}" (${liveChat.delaysByDirection.general.ageLabel})`
        );
      }
      if (liveChat.latestPassingLocation) {
        marqueeParts.push(
          `Pasando: "${liveChat.latestPassingLocation.excerpt}" (${liveChat.latestPassingLocation.ageLabel})`
        );
      }
      if (liveChat.subeStatus.state !== 'none' && liveChat.subeStatus.insight) {
        marqueeParts.push(
          `SUBE (${liveChat.subeStatus.label}): "${liveChat.subeStatus.insight.excerpt}"`
        );
      }
      if (liveChat.latestFareInfo) {
        marqueeParts.push(
          `Pasaje${
            liveChat.latestFareInfo.detectedAmount
              ? ` ${liveChat.latestFareInfo.detectedAmount}`
              : ''
          }: "${liveChat.latestFareInfo.insight.excerpt}"`
        );
      }
      if (liveChat.latestTransportIssue) {
        marqueeParts.push(`${liveChat.latestTransportIssue.excerpt}`);
      }
      if (marqueeParts.length <= 1) {
        marqueeParts.push(liveChat.bannerHeadline);
      }
    } else {
      marqueeParts.push(
        `Sin reportes recientes en ${corridorMeta.corridorTitle}. Reportá dónde pasa el colectivo abajo.`
      );
    }

    if (avgSpeedKmH !== null) {
      marqueeParts.push(`GPS ${avgSpeedKmH} km/h`);
    }
    if (etaMinutes !== null) {
      marqueeParts.push(`~${etaMinutes} min`);
    }
    if (pendingRequestsCount > 0) {
      marqueeParts.push(`${pendingRequestsCount} solicitud(es)`);
    }

    const marqueeLine = marqueeParts.join(' · ');

    const borderToneClass =
      liveChat.tone === 'critico'
        ? 'border-rose-400/55 bg-rose-500/[0.06]'
        : liveChat.tone === 'alerta'
        ? 'border-amber-400/50 bg-amber-500/[0.05]'
        : liveChat.tone === 'positivo'
        ? 'border-[#B7F36B]/45 bg-[#101114]/90'
        : liveChat.tone === 'neutro'
        ? 'border-sky-400/35 bg-[#101114]/90'
        : 'border-white/10 bg-[#101114]/90';

    const badgeToneClass =
      liveChat.tone === 'critico'
        ? 'border-rose-400/55 text-rose-300 bg-rose-500/15'
        : liveChat.tone === 'alerta'
        ? 'border-amber-400/55 text-amber-300 bg-amber-500/15'
        : liveChat.tone === 'positivo'
        ? 'border-[#B7F36B]/50 text-[#B7F36B] bg-[#B7F36B]/15'
        : liveChat.tone === 'neutro'
        ? 'border-sky-400/45 text-sky-300 bg-sky-500/15'
        : 'border-white/15 text-[#9299A5] bg-[#202329]';

    return {
      liveChat,
      rotondaLive,
      corridorChatMessages,
      recentEventsCount: recentEvents.length,
      delayMinutes,
      avgSpeedKmH,
      etaMinutes,
      marqueeLine,
      borderToneClass,
      badgeToneClass,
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
    enabled: isVisible,
  });

  const displayMarqueeLine = useMemo(() => {
    if (geminiInsight?.bannerSummary) {
      return `${geminiInsight.bannerSummary} · ${corridorAiMetrics.marqueeLine}`;
    }
    return corridorAiMetrics.marqueeLine;
  }, [geminiInsight?.bannerSummary, corridorAiMetrics.marqueeLine]);

  const hasSentimentDisruption =
    corridorAiMetrics.liveChat.aiMobilityAdvisory.hasDisruption ||
    Boolean(geminiInsight?.suggestAlternativeTransport);

  const { activeAutoCount, activeMotoCount } = useMemo(() => {
    const active = availableTaxis.filter(
      (t) => t.status === 'active' && (!t.endsAt || t.endsAt > nowTs)
    );
    let autos = 0;
    let motos = 0;
    for (const t of active) {
      if (String(t.vehicleType || '').toLowerCase().includes('moto')) {
        motos += 1;
      } else {
        autos += 1;
      }
    }
    return { activeAutoCount: autos, activeMotoCount: motos };
  }, [availableTaxis, nowTs]);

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
            {/* Cabecera compacta con icono del colectivo + resumen en vivo del recorrido */}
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
                        <span className="text-amber-300 font-bold">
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

            {/* Panel de iconos meteorológicos: Temperatura, Lluvia, Viento, Humedad %, Visibilidad y Presión atmosférica */}
            {weather && (
              <WeatherDynamicBadge
                weather={weather}
                tooltipPlacement="top"
                tooltipAlign="center"
                variant="banner"
                showExtendedMetrics
              />
            )}

            {/* Día, Fecha y Hora en vivo de una sola mirada */}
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

            {/* Bloque IA compacto: Análisis de sentimiento del chat + Transporte Alternativo + Viaje Compartido */}
            <div className={`rounded-xl border transition-colors flex flex-col min-h-0 ${corridorAiMetrics.borderToneClass}`}>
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
                className="w-full px-2 py-1.5 flex items-center gap-1.5 overflow-hidden cursor-pointer group text-left"
                title={`IA ${corridorMeta.corridorTitle}: ${displayMarqueeLine}`}
              >
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-black shrink-0 ${corridorAiMetrics.badgeToneClass}`}
                >
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  <span>IA</span>
                  <span className="font-bold">· {corridorAiMetrics.liveChat.statusBadge}</span>
                </span>

                <div className="flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
                  <div className="animate-ai-micro-banner text-[10px] font-semibold text-white/95 whitespace-nowrap">
                    <span className="inline-flex items-center shrink-0 pr-10">
                      <span>{displayMarqueeLine}</span>
                      <span className="mx-2 text-[#FFF19A]/60">•</span>
                    </span>
                    <span className="inline-flex items-center shrink-0 pr-10" aria-hidden="true">
                      <span>{displayMarqueeLine}</span>
                      <span className="mx-2 text-[#FFF19A]/60">•</span>
                    </span>
                  </div>
                </div>

                <span className="shrink-0 text-[#9299A5] group-hover:text-white transition-colors">
                  {isAiDetailsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>

              {hasSentimentDisruption && (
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
                  title="Tocá para analizar las recomendaciones de transporte alternativo y viaje compartido"
                  className="w-full px-2 py-1 flex items-center justify-between gap-2 border-t border-white/10 bg-[#101114]/65 text-left hover:bg-[#101114]/85 transition-colors cursor-pointer"
                >
                  <span className="text-[9.5px] font-bold text-[#FFF19A] truncate">
                    ⚠️ {corridorAiMetrics.liveChat.aiMobilityAdvisory.disruptionTitle} · Tocá para analizar
                  </span>
                  <span className="text-[9px] font-black text-[#B7F36B] shrink-0">
                    {isAiDetailsOpen ? 'Ocultar' : 'Analizar'}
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
                    <div className="overflow-y-auto overscroll-contain max-h-[34dvh] sm:max-h-[42dvh]">
                      <AiMobilitySafetyDetails
                        corridorTitle={corridorMeta.corridorTitle}
                        report={corridorAiMetrics.liveChat}
                        geminiInsight={geminiInsight}
                        geminiLoading={geminiLoading}
                        geminiError={geminiError}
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
                        : activeAutoCount > 0
                        ? 'Ir al formulario de Auto Taxi con Viaje Compartido'
                        : 'Viaje Compartido requiere prestadores con Auto Taxi activos'
                    }
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl border-2 font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm ${
                      isViajanteProfile || activeAutoCount > 0
                        ? 'bg-gradient-to-r from-[#B7F36B] to-emerald-400 hover:brightness-105 text-[#101114] border-white/80'
                        : 'bg-[#181B20] hover:border-amber-400/70 text-white/85 border-white/20'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Viaje Compartido</span>
                    </span>
                    {isPasajeroProfile && activeAutoCount === 0 && (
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
                    title={`Prestadores activos: ${activeAutoCount} Auto Taxi · ${activeMotoCount} Moto Taxi`}
                    aria-label={`Prestadores: ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi`}
                    className="min-h-[34px] px-2.5 py-1 rounded-xl border border-white/20 bg-[#181B20]/90 hover:border-[#FFF19A] text-white font-black text-[10px] sm:text-[11px] flex items-center justify-between gap-1.5 active:scale-95 transition-all cursor-pointer shadow-sm"
                  >
                    <span className="truncate text-[#FFF19A]">Prestadores</span>
                    <span className="flex items-center gap-2 shrink-0 font-mono tabular-nums text-[10.5px]">
                      <span className="inline-flex items-center gap-0.5 text-[#B7F36B]">
                        <Car className="w-3.5 h-3.5 shrink-0" />
                        <span>{activeAutoCount}</span>
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[#FFF19A]">
                        <Bike className="w-3.5 h-3.5 shrink-0" />
                        <span>{activeMotoCount}</span>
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
