import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Bus,
  Bike,
  Car,
  MessageSquare,
  Zap,
  Navigation,
  ChevronDown,
  ChevronUp,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { LINEA_228_STOPS } from '../../data/linea228Stops';
import { ZARATE_LUJAN_STOPS, isZarateLujanEvent } from '../../data/zarateLujanRoute';
import { ZARATE_ESCOBAR_STOPS, isZarateEscobarEvent } from '../../data/zarateEscobarRoute';
import { LottieMicroIcon } from './LottieMicroIcon';
import { BusActivityMicroChart, BusActivitySample } from './BusActivityMicroChart';
import { playMicroSound } from '../../utils/soundEffects';
import { BusDirection, BusStop, CorridorId, MapEvent, MensajeChatFirestore } from '../../types';
import { calculateRealBusSpeed } from '../../utils/busSpeedEstimator';
import { getDistanceKm } from '../../utils/geolocation';
import { analyzeLiveCommunityChat } from '../../utils/sentiment';
import {
  searchLinea228Stops,
  getPredictiveStopSuggestions,
  POPULAR_STREET_CHIPS,
} from '../../utils/stopSearchPredictor';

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

interface MobilityBottomSheetProps {
  userName?: string;
  onOpenPedirTransporte: () => void;
  onOpenTaxis: () => void;
  onOpenPrestarServicio?: () => void;
  onOpenViajante?: () => void;
  isViajanteActive?: boolean;
  onOpenChat: () => void;
  onSelectStop?: (stop: BusStop) => void;
  unreadChatCount?: number;
  busEvents?: BusReportEventSummary[];
  busActivity24h?: BusActivitySample[];
  allEvents?: MapEvent[];
  recentChatMessages?: MensajeChatFirestore[];
  pendingRequestsCount?: number;
  userLocation?: { lat: number; lng: number } | null;
  hasActivePassengerTracking?: boolean;
  isExternalMenuOpen?: boolean;
  onRequestCloseExternalMenus?: () => void;
  activeCorridor?: CorridorId;
  onChangeCorridor?: (corridor: CorridorId) => void;
}

export const MobilityBottomSheet: React.FC<MobilityBottomSheetProps> = ({
  userName = 'Pasajero',
  onOpenPedirTransporte,
  onOpenTaxis,
  onOpenPrestarServicio,
  onOpenViajante,
  isViajanteActive = false,
  onOpenChat,
  onSelectStop,
  unreadChatCount = 0,
  busEvents = [],
  busActivity24h = [],
  allEvents = [],
  recentChatMessages = [],
  pendingRequestsCount = 0,
  userLocation = null,
  hasActivePassengerTracking = false,
  isExternalMenuOpen = false,
  onRequestCloseExternalMenus,
  activeCorridor = 'zarate-campana',
  onChangeCorridor,
}) => {
  const isZarateLujan = activeCorridor === 'zarate-lujan';
  const isZarateEscobar = activeCorridor === 'zarate-escobar';
  const isZarateCampana = !isZarateLujan && !isZarateEscobar;
  const [isMinimized, setIsMinimized] = useState(hasActivePassengerTracking);
  const [isExpanded, setIsExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selectedZone, setSelectedZone] = useState<string>('all');
  const [isMapFreeMode, setIsMapFreeMode] = useState(false);
  const [hoveredJoystickBtn, setHoveredJoystickBtn] = useState<'zarate' | 'return' | null>(null);
  const [isAiDetailsOpen, setIsAiDetailsOpen] = useState(false);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  useEffect(() => {
    setSelectedZone('all');
    setSearchQuery('');
  }, [activeCorridor]);

  useEffect(() => {
    if (hasActivePassengerTracking) {
      setIsExpanded(false);
      setIsMinimized(true);
    }
  }, [hasActivePassengerTracking]);

  useEffect(() => {
    if (isExternalMenuOpen) {
      setIsExpanded(false);
      setIsMinimized(true);
    }
  }, [isExternalMenuOpen]);

  useEffect(() => {
    const handleVisibility = (e: Event) => {
      const custom = e as CustomEvent<{ visible: boolean }>;
      const visible = Boolean(custom.detail?.visible);
      setIsMapFreeMode(!visible);
      if (!visible) {
        setHoveredJoystickBtn(null);
      }
    };
    const handleMinimizeBottomSheet = () => {
      setIsExpanded(false);
      setIsMinimized(true);
    };
    window.addEventListener('uppa-map-cards-visibility', handleVisibility);
    window.addEventListener('uppa-minimize-bottom-sheet', handleMinimizeBottomSheet);
    return () => {
      window.removeEventListener('uppa-map-cards-visibility', handleVisibility);
      window.removeEventListener('uppa-minimize-bottom-sheet', handleMinimizeBottomSheet);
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
      : 'zarate-campana';

  const corridorBusEvents = useMemo(
    () => busEvents.filter((e) => getCorridorForEvent(e) === activeCorridor),
    [busEvents, activeCorridor]
  );

  const corridorAllEvents = useMemo(
    () => allEvents.filter((e) => getCorridorForEvent(e) === activeCorridor),
    [allEvents, activeCorridor]
  );

  const combinedBusActivity24h = useMemo<BusActivitySample[]>(() => {
    const merged: BusActivitySample[] = [...busActivity24h];
    corridorBusEvents.forEach((ev, idx) => {
      merged.push({
        id: `live-${idx}-${ev.createdAtMs || 0}`,
        direction: ev.direction,
        corridor: activeCorridor,
        routeId: ev.routeId,
        ruta: ev.ruta,
        createdAtMs: ev.createdAtMs,
      });
    });
    return merged;
  }, [busActivity24h, corridorBusEvents, activeCorridor]);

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
            : e.direction === 'hacia_malvinas') &&
          nowTs - (e.createdAtMs || 0) < 60000
      ).length,
    [corridorBusEvents, nowTs, isZarateLujan, isZarateEscobar]
  );

  // Análisis de Sentimiento EN VIVO sobre mensajes REALES del chat comunitario y eventos GPS reales del corredor activo
  const corridorAiMetrics = useMemo(() => {
    const recentWindowMs = 35 * 60 * 1000;
    const recentEvents = corridorAllEvents.filter(
      (ev) => !ev.createdAtMs || nowTs - ev.createdAtMs <= recentWindowMs
    );

    const corridorChatMessages = recentChatMessages.filter((m) => {
      const sala = m.salaId || 'todos';
      const txt = m.texto || '';
      if (activeCorridor === 'zarate-lujan') {
        if (sala === 'zarate-lujan') return true;
        if (sala === 'campana-zarate' || sala === 'zarate-campana' || sala === 'zarate-escobar') return false;
        if (txt.includes('[Zárate ↔ Escobar]')) return false;
        return true;
      }
      if (activeCorridor === 'zarate-escobar') {
        if (sala === 'zarate-escobar') return true;
        if (sala === 'campana-zarate' || sala === 'zarate-campana' || sala === 'zarate-lujan') return false;
        if (txt.includes('[Zárate ↔ Luján]')) return false;
        return true;
      }
      // zarate-campana (Línea 228)
      if (sala === 'zarate-lujan' || sala === 'zarate-escobar') return false;
      if (txt.includes('[Zárate ↔ Luján]') || txt.includes('[Zárate ↔ Escobar]')) return false;
      return true;
    });

    const liveChat = analyzeLiveCommunityChat(corridorChatMessages, corridorAllEvents, nowTs);

    // 1. Demora estimada únicamente si hay reportes reales en eventos o chat
    let delayMinutes = 0;
    let incidentCount = 0;

    recentEvents.forEach((ev) => {
      const weight = 1 + Math.min(ev.confirmations || 0, 5) * 0.18;
      if (
        ev.type === 'breakdown' ||
        ev.type === 'accident' ||
        ev.type === 'danger' ||
        ev.type === 'inundacion'
      ) {
        delayMinutes += Math.round(14 * weight);
        incidentCount++;
      } else if (ev.type === 'late' || ev.type === 'missed') {
        delayMinutes += Math.round(9 * weight);
        incidentCount++;
      } else if (ev.type === 'traffic' || ev.type === 'control') {
        delayMinutes += Math.round(6 * weight);
      }
    });

    if (liveChat.estimatedDelayMinutes && liveChat.estimatedDelayMinutes > 0) {
      delayMinutes = Math.max(delayMinutes, liveChat.estimatedDelayMinutes);
    }
    delayMinutes = Math.min(60, delayMinutes);

    // 2. Velocidad real únicamente cuando existen reportes GPS reales recientes en este corredor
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

    // 3. Próximo arribo (ETA) únicamente si existe unidad real geolocalizada por GPS en el corredor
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
      const distKm = getDistanceKm(refLat, refLng, latestBusWithCoords.lat, latestBusWithCoords.lng);
      const elapsedMins = latestBusWithCoords.createdAtMs
        ? Math.max(0, (nowTs - latestBusWithCoords.createdAtMs) / 60000)
        : 1;
      const effectiveSpeed = avgSpeedKmH ?? 28;
      const travelMins = (distKm / Math.max(12, effectiveSpeed)) * 60;
      const remaining = Math.max(1, Math.round(travelMins - elapsedMins * 0.55));
      etaMinutes = Math.min(45, remaining);
    }

    const communitySignalsCount =
      liveChat.evaluatedChatCount + recentEvents.length + pendingRequestsCount;

    const marqueeParts: string[] = [];
    if (liveChat.hasRealData) {
      if (liveChat.userChatCount > 0) {
        marqueeParts.push(
          `Sentimiento chat: ${liveChat.statusBadge} (${liveChat.userChatCount} msg${
            liveChat.userChatCount === 1 ? '' : 's'
          })`
        );
      } else {
        marqueeParts.push(`Estado en vivo: ${liveChat.statusBadge}`);
      }

      if (liveChat.latestTransportNews) {
        marqueeParts.push(
          `${liveChat.latestTransportNews.badge}: "${liveChat.latestTransportNews.excerpt}" (${liveChat.latestTransportNews.ageLabel})`
        );
      }
      if (liveChat.delaysByDirection.haciaZarate) {
        marqueeParts.push(
          `⏱️ Retraso → Zárate: "${liveChat.delaysByDirection.haciaZarate.excerpt}" (${liveChat.delaysByDirection.haciaZarate.ageLabel})`
        );
      }
      if (liveChat.delaysByDirection.haciaMalvinas) {
        marqueeParts.push(
          `⏱️ Retraso → Malvinas: "${liveChat.delaysByDirection.haciaMalvinas.excerpt}" (${liveChat.delaysByDirection.haciaMalvinas.ageLabel})`
        );
      }
      if (
        !liveChat.delaysByDirection.haciaZarate &&
        !liveChat.delaysByDirection.haciaMalvinas &&
        liveChat.delaysByDirection.general
      ) {
        marqueeParts.push(
          `⏱️ Demora: "${liveChat.delaysByDirection.general.excerpt}" (${liveChat.delaysByDirection.general.ageLabel})`
        );
      }
      if (liveChat.latestPassingLocation) {
        marqueeParts.push(
          `📍 Por dónde pasa: "${liveChat.latestPassingLocation.excerpt}" (${liveChat.latestPassingLocation.ageLabel})`
        );
      }
      if (liveChat.subeStatus.state !== 'none' && liveChat.subeStatus.insight) {
        marqueeParts.push(
          `💳 SUBE (${liveChat.subeStatus.label}): "${liveChat.subeStatus.insight.excerpt}"`
        );
      }
      if (liveChat.latestFareInfo) {
        marqueeParts.push(
          `💵 Pasaje${
            liveChat.latestFareInfo.detectedAmount
              ? ` ${liveChat.latestFareInfo.detectedAmount}`
              : ''
          }: "${liveChat.latestFareInfo.insight.excerpt}"`
        );
      }
      if (liveChat.latestTransportIssue) {
        marqueeParts.push(`⚠️ ${liveChat.latestTransportIssue.excerpt}`);
      }
      if (marqueeParts.length <= 1) {
        marqueeParts.push(liveChat.bannerHeadline);
      }
    } else {
      marqueeParts.push(
        'Sin reportes recientes en el chat comunitario ni unidades GPS activas (sin datos simulados).'
      );
    }

    if (avgSpeedKmH !== null) {
      marqueeParts.push(`GPS real: ${avgSpeedKmH} km/h`);
    }
    if (etaMinutes !== null) {
      marqueeParts.push(`Arribo unidad GPS ~${etaMinutes} min`);
    }

    const marqueeLine = marqueeParts.join(' · ');

    const borderToneClass =
      liveChat.tone === 'critico'
        ? 'border-rose-400/55 bg-rose-500/[0.06]'
        : liveChat.tone === 'alerta'
        ? 'border-amber-400/50 bg-amber-500/[0.05]'
        : liveChat.tone === 'positivo'
        ? 'border-[#B7F36B]/45 bg-[#181B20]'
        : liveChat.tone === 'neutro'
        ? 'border-sky-400/35 bg-[#181B20]'
        : 'border-white/10 bg-[#181B20]';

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
      delayMinutes,
      incidentCount,
      avgSpeedKmH,
      etaMinutes,
      communitySignalsCount,
      marqueeLine,
      borderToneClass,
      badgeToneClass,
    };
  }, [activeCorridor, corridorAllEvents, corridorBusEvents, recentChatMessages, pendingRequestsCount, userLocation, nowTs]);

  const triggerJoystickBusReport = (direction: BusDirection) => {
    playMicroSound('ui_tap');
    setHoveredJoystickBtn(null);
    window.dispatchEvent(
      new CustomEvent('uppa-map-hover-controls', { detail: { hovering: false } })
    );
    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
    window.dispatchEvent(
      new CustomEvent('uppa-report-bus-direction', {
        detail: { direction, corridor: activeCorridor },
      })
    );
  };

  const setJoystickHover = (btn: 'zarate' | 'return' | null) => {
    setHoveredJoystickBtn(btn);
    window.dispatchEvent(
      new CustomEvent('uppa-map-hover-controls', { detail: { hovering: btn !== null } })
    );
  };

  // Arrastre táctil / mouse para ocultar el panel hacia abajo
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const hasDraggedRef = useRef<boolean>(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = e.clientY;
    hasDraggedRef.current = false;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const deltaY = e.clientY - dragStartYRef.current;
    if (Math.abs(deltaY) > 6) {
      hasDraggedRef.current = true;
    }
    // Solo permitimos desplazamiento visual hacia abajo (de 0 a 140px)
    if (deltaY > 0) {
      setDragOffsetY(Math.min(deltaY, 140));
    } else {
      setDragOffsetY(0);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const deltaY = e.clientY - dragStartYRef.current;
    const didDrag = hasDraggedRef.current;

    dragStartYRef.current = null;
    setDragOffsetY(0);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    // Función 2: Si tocó y arrastró hacia abajo (más de 30px) -> oculta / minimiza el panel
    if (didDrag && deltaY > 30) {
      setIsExpanded(false);
      setIsMinimized(true);
      window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
      return;
    }

    // Si arrastró hacia arriba (más de 30px) -> expande el panel
    if (didDrag && deltaY < -30) {
      setIsExpanded(true);
      return;
    }

    // Función 1: Si tocó / hizo clic sin arrastrar hacia abajo -> expande / contrae el panel
    if (!didDrag || Math.abs(deltaY) < 15) {
      setIsExpanded((prev) => !prev);
    }
  };

  const handlePointerCancel = () => {
    dragStartYRef.current = null;
    hasDraggedRef.current = false;
    setDragOffsetY(0);
  };

  // Búsqueda predictiva por calle, frase, número de parada según corredor activo
  const activeCorridorStops = isZarateLujan
    ? ZARATE_LUJAN_STOPS
    : isZarateEscobar
    ? ZARATE_ESCOBAR_STOPS
    : LINEA_228_STOPS;

  const stopSearchResults = useMemo(() => {
    if (isZarateCampana) {
      return searchLinea228Stops(searchQuery, selectedZone).map((res) => ({
        stop: res.stop as BusStop & { sequence: number; zone: string },
        betweenLabel: res.betweenLabel,
      }));
    }
    const sourceStops = isZarateLujan ? ZARATE_LUJAN_STOPS : ZARATE_ESCOBAR_STOPS;
    const q = searchQuery.trim().toLowerCase();
    return sourceStops
      .filter((s) => {
        if (selectedZone !== 'all' && s.zone !== selectedZone) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          s.zone.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          String(s.sequence) === q
        );
      })
      .map((stop) => ({
        stop: stop as BusStop & { sequence: number; zone: string },
        betweenLabel: stop.description,
      }));
  }, [isZarateCampana, isZarateLujan, searchQuery, selectedZone]);

  const predictiveSuggestions = useMemo(
    () => (isZarateCampana ? getPredictiveStopSuggestions(searchQuery) : []),
    [isZarateCampana, searchQuery]
  );

  const zones = useMemo(() => {
    const list: string[] = [];
    activeCorridorStops.forEach((s) => {
      if (s.zone && !list.includes(s.zone)) list.push(s.zone);
    });
    return list;
  }, [activeCorridorStops]);

  const leftBtnTitle = isZarateLujan
    ? 'Colectivo de Luján hacia Zárate'
    : isZarateEscobar
    ? 'Colectivo de Escobar hacia Zárate'
    : 'Colectivo de Campana hacia Zárate';
  const rightBtnTitle = isZarateLujan
    ? 'Colectivo de Zárate hacia Luján'
    : isZarateEscobar
    ? 'Colectivo de Zárate hacia Escobar'
    : 'Colectivo de Zárate hacia Malvinas';

  if (isMinimized) {
    return (
      <div
        onTouchStart={() => window.dispatchEvent(new CustomEvent('uppa-map-show-controls'))}
        className="relative w-full max-w-lg mx-auto px-2 sm:px-4 pointer-events-none flex flex-col items-center pb-1 uppa-card-enter"
      >
        {/* Hover informativo inteligente sobre los botones circulares activadores de ubicación según recorrido */}
        <AnimatePresence>
          {!isMapFreeMode && hoveredJoystickBtn && (
            <motion.div
              key={`${activeCorridor}_${hoveredJoystickBtn}`}
              role="tooltip"
              initial={{ opacity: 0, y: 8, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.95 }}
              transition={{ duration: 0.18 }}
              className={`pointer-events-none mb-2.5 w-full max-w-[295px] px-3 py-2 rounded-2xl bg-[#101114]/95 backdrop-blur-md border-2 shadow-[0_10px_28px_rgba(0,0,0,0.82)] text-left ${
                isZarateLujan
                  ? hoveredJoystickBtn === 'zarate'
                    ? 'border-fuchsia-400/90'
                    : 'border-purple-400/90'
                  : isZarateEscobar
                  ? hoveredJoystickBtn === 'zarate'
                    ? 'border-emerald-400/90'
                    : 'border-teal-400/90'
                  : hoveredJoystickBtn === 'zarate'
                  ? 'border-red-400/85'
                  : 'border-blue-400/85'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-black">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="shrink-0">
                    {isZarateLujan
                      ? hoveredJoystickBtn === 'zarate'
                        ? '🟣 ➡️'
                        : '🟣 ⬅️'
                      : isZarateEscobar
                      ? hoveredJoystickBtn === 'zarate'
                        ? '🟢 ➡️'
                        : '🟢 ⬅️'
                      : hoveredJoystickBtn === 'zarate'
                      ? '🔴 ➡️'
                      : '🔵 ⬅️'}
                  </span>
                  <span
                    className={`truncate ${
                      isZarateLujan
                        ? hoveredJoystickBtn === 'zarate'
                          ? 'text-fuchsia-300'
                          : 'text-purple-300'
                        : isZarateEscobar
                        ? hoveredJoystickBtn === 'zarate'
                          ? 'text-emerald-300'
                          : 'text-teal-300'
                        : hoveredJoystickBtn === 'zarate'
                        ? 'text-red-300'
                        : 'text-blue-300'
                    }`}
                  >
                    {hoveredJoystickBtn === 'zarate' ? leftBtnTitle : rightBtnTitle}
                  </span>
                </div>
                {(hoveredJoystickBtn === 'zarate' ? activeZarateCount : activeReturnCount) > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full font-mono text-[9px] border shrink-0 ${
                      isZarateLujan
                        ? hoveredJoystickBtn === 'zarate'
                          ? 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/45'
                          : 'bg-purple-500/20 text-purple-200 border-purple-400/45'
                        : isZarateEscobar
                        ? hoveredJoystickBtn === 'zarate'
                          ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
                          : 'bg-teal-500/20 text-teal-200 border-teal-400/45'
                        : hoveredJoystickBtn === 'zarate'
                        ? 'bg-red-500/20 text-red-200 border-red-400/40'
                        : 'bg-blue-500/20 text-blue-200 border-blue-400/40'
                    }`}
                  >
                    {hoveredJoystickBtn === 'zarate' ? activeZarateCount : activeReturnCount}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-white/90 leading-snug mt-0.5">
                {isZarateLujan
                  ? hoveredJoystickBtn === 'zarate'
                    ? 'Recorrido Zárate–Luján: marca pin GPS de Luján hacia Zárate (1 min).'
                    : 'Recorrido Zárate–Luján: marca pin GPS de Zárate hacia Luján (1 min).'
                  : isZarateEscobar
                  ? hoveredJoystickBtn === 'zarate'
                    ? 'Recorrido Zárate–Escobar: marca pin GPS de Escobar hacia Zárate (1 min).'
                    : 'Recorrido Zárate–Escobar: marca pin GPS de Zárate hacia Escobar (1 min).'
                  : hoveredJoystickBtn === 'zarate'
                  ? 'Recorrido Zárate–Campana: marca pin GPS hacia Zárate (1 min).'
                  : 'Recorrido Zárate–Campana: marca pin GPS hacia Malvinas (1 min).'}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Consola estilo Joystick: activadores de ubicación específicos por recorrido */}
        <div
          onPointerDown={() => window.dispatchEvent(new CustomEvent('uppa-map-show-controls'))}
          className="pointer-events-auto inline-flex items-center justify-center gap-2 sm:gap-2.5"
        >
          <AnimatePresence>
            {!isMapFreeMode && (
              <motion.button
                key={`joystick-zarate-${activeCorridor}`}
                type="button"
                title={leftBtnTitle}
                aria-label={leftBtnTitle}
                initial={{ opacity: 0, scale: 0.68, x: 14 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.68, x: 14 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ scale: 1.08, y: -2 }}
                whileTap={{ scale: 0.91, y: 2 }}
                onClick={() => triggerJoystickBusReport('hacia_zarate')}
                onMouseEnter={() => setJoystickHover('zarate')}
                onMouseLeave={() => setJoystickHover(null)}
                onFocus={() => setJoystickHover('zarate')}
                onBlur={() => setJoystickHover(null)}
                className={`relative w-14 h-14 sm:w-[60px] sm:h-[60px] rounded-full text-[#101114] border-[3px] border-[#101114] flex items-center justify-center cursor-pointer shrink-0 ${
                  isZarateLujan
                    ? 'bg-gradient-to-b from-[#F5D0FE] to-[#E879F9] ring-2 ring-fuchsia-400/65 shadow-[0_5px_0_#0A0B0D,0_8px_20px_rgba(232,121,249,0.45)]'
                    : isZarateEscobar
                    ? 'bg-gradient-to-b from-[#A7F3D0] to-[#10B981] ring-2 ring-emerald-400/65 shadow-[0_5px_0_#0A0B0D,0_8px_20px_rgba(16,185,129,0.45)]'
                    : 'bg-gradient-to-b from-[#FFF5AD] to-[#F2D94E] ring-2 ring-[#FFF19A]/45 shadow-[0_5px_0_#0A0B0D,0_8px_20px_rgba(255,241,154,0.34)]'
                }`}
              >
                <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border border-[#101114]/25 bg-white/25 flex items-center justify-center gap-0.5 pointer-events-none">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M8 6v6" />
                    <path d="M15 6v6" />
                    <path d="M2 12h19.6" />
                    <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3" />
                    <circle cx="7" cy="18" r="2" />
                    <path d="M9 18h5" />
                    <circle cx="16" cy="18" r="2" />
                  </svg>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </span>
                {activeZarateCount > 0 && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#101114] animate-pulse ${
                      isZarateLujan
                        ? 'bg-fuchsia-600'
                        : isZarateEscobar
                        ? 'bg-emerald-600'
                        : 'bg-red-500'
                    }`}
                  />
                )}
              </motion.button>
            )}
          </AnimatePresence>

          <div className="inline-flex items-center justify-center gap-2 px-2 py-1.5 rounded-2xl bg-[#101114]/75 backdrop-blur-md border border-white/10 shadow-[0_6px_18px_rgba(0,0,0,0.55)]">
            <motion.button
              type="button"
              whileHover={{ scale: 1.08, y: -1 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 450, damping: 24 }}
              onClick={() => {
                playMicroSound('ui_tap');
                setHoveredJoystickBtn(null);
                onRequestCloseExternalMenus?.();
                setIsMinimized(false);
                setDragOffsetY(0);
              }}
              className={`relative w-11 h-11 rounded-2xl uppa-glass-ios hover:border-[#FFF19A] hover:shadow-[0_0_12px_rgba(255,241,154,0.45)] text-white flex items-center justify-center cursor-pointer group transition-colors ${
                isZarateLujan
                  ? 'border-fuchsia-400/70'
                  : isZarateEscobar
                  ? 'border-emerald-400/70'
                  : 'border-[#FFF19A]/60'
              }`}
              title={`Opciones de transporte (${
                isZarateLujan
                  ? 'Zárate – Luján'
                  : isZarateEscobar
                  ? 'Zárate – Escobar'
                  : 'Zárate – Campana'
              })`}
              aria-label="Opciones de transporte"
            >
              <div className="flex items-center -space-x-1">
                <Bus
                  className={`w-4 h-4 ${
                    isZarateLujan
                      ? 'text-fuchsia-300'
                      : isZarateEscobar
                      ? 'text-emerald-300'
                      : 'text-[#FFF19A]'
                  }`}
                />
                <Car className="w-4 h-4 text-[#B7F36B]" />
              </div>
              <span
                className={`absolute -top-1 -right-1 w-4 h-4 rounded-full border border-[#101114] flex items-center justify-center shadow ${
                  isZarateLujan
                    ? 'bg-fuchsia-400 text-[#101114]'
                    : isZarateEscobar
                    ? 'bg-emerald-400 text-[#101114]'
                    : 'bg-[#FFF19A] text-[#101114]'
                }`}
              >
                <ChevronUp className="w-2.5 h-2.5 stroke-[3]" />
              </span>
            </motion.button>

            {isMapFreeMode && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.92 }}
                onClick={(e) => {
                  e.stopPropagation();
                  playMicroSound('ui_tap');
                  window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                }}
                className="relative w-7 h-7 rounded-full uppa-glass-ios border border-white/25 hover:border-[#FFF19A] hover:shadow-[0_0_10px_rgba(255,241,154,0.45)] text-[#FFF19A] flex items-center justify-center cursor-pointer transition-colors uppa-card-enter"
                title="Mostrar controles"
                aria-label="Modo Mapa Libre · Tocar para ver controles"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#B7F36B] border border-[#101114] animate-pulse" />
              </motion.button>
            )}
          </div>

          <AnimatePresence>
            {!isMapFreeMode && (
              <motion.button
                key={`joystick-return-${activeCorridor}`}
                type="button"
                title={rightBtnTitle}
                aria-label={rightBtnTitle}
                initial={{ opacity: 0, scale: 0.68, x: -14 }}
                animate={{ opacity: 1, scale: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.68, x: -14 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ scale: 1.08, y: -2 }}
                whileTap={{ scale: 0.91, y: 2 }}
                onClick={() =>
                  triggerJoystickBusReport(
                    isZarateLujan
                      ? 'hacia_lujan'
                      : isZarateEscobar
                      ? 'hacia_escobar'
                      : 'hacia_malvinas'
                  )
                }
                onMouseEnter={() => setJoystickHover('return')}
                onMouseLeave={() => setJoystickHover(null)}
                onFocus={() => setJoystickHover('return')}
                onBlur={() => setJoystickHover(null)}
                className={`relative w-14 h-14 sm:w-[60px] sm:h-[60px] rounded-full text-[#101114] border-[3px] border-[#101114] flex items-center justify-center cursor-pointer shrink-0 ${
                  isZarateLujan
                    ? 'bg-gradient-to-b from-[#DDD6FE] to-[#A855F7] ring-2 ring-purple-400/65 shadow-[0_5px_0_#0A0B0D,0_8px_20px_rgba(168,85,247,0.45)]'
                    : isZarateEscobar
                    ? 'bg-gradient-to-b from-[#99F6E4] to-[#14B8A6] ring-2 ring-teal-400/65 shadow-[0_5px_0_#0A0B0D,0_8px_20px_rgba(20,184,166,0.45)]'
                    : 'bg-gradient-to-b from-[#CBF989] to-[#9EE149] ring-2 ring-[#B7F36B]/45 shadow-[0_5px_0_#0A0B0D,0_8px_20px_rgba(183,243,107,0.34)]'
                }`}
              >
                <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border border-[#101114]/25 bg-white/25 flex items-center justify-center gap-0.5 pointer-events-none">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M19 12H5" />
                    <path d="m12 19-7-7 7-7" />
                  </svg>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M8 6v6" />
                    <path d="M15 6v6" />
                    <path d="M2 12h19.6" />
                    <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3" />
                    <circle cx="7" cy="18" r="2" />
                    <path d="M9 18h5" />
                    <circle cx="16" cy="18" r="2" />
                  </svg>
                </span>
                {activeReturnCount > 0 && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#101114] animate-pulse ${
                      isZarateLujan
                        ? 'bg-purple-600'
                        : isZarateEscobar
                        ? 'bg-teal-600'
                        : 'bg-blue-500'
                    }`}
                  />
                )}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  return (
    <div
      className="w-full max-w-2xl mx-auto px-2 sm:px-4 pointer-events-auto transition-transform"
      style={{
        transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
        transition: dragOffsetY === 0 ? 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
      }}
    >
      <div className="uppa-glass-ios rounded-t-3xl sm:rounded-3xl overflow-visible transition-all duration-300">
        {/* Barra superior de agarre */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          style={{ touchAction: 'none' }}
          className="w-full pt-2.5 pb-1 rounded-t-3xl flex flex-col items-center justify-center cursor-grab active:cursor-grabbing hover:bg-white/[0.03] transition-colors select-none group"
          title={isExpanded ? 'Contraer panel' : 'Expandir panel'}
        >
          <div className="w-14 h-1.5 bg-[#9299A5]/60 group-hover:bg-[#FFF19A] rounded-full transition-all group-active:w-20" />
          <div className="flex items-center gap-1.5 mt-1 text-[9.5px] font-bold text-[#9299A5] group-hover:text-[#FFF19A] transition-colors">
            <ChevronUp className="w-3 h-3 text-[#FFF19A]" />
            <span>{isExpanded ? 'Tocar para contraer' : 'Tocar para expandir'}</span>
            <span>·</span>
            <span>Arrastrar hacia abajo para ocultar</span>
            <ChevronDown className="w-3 h-3 text-[#9299A5]" />
          </div>
        </div>

        {/* Header */}
        <div className="px-3.5 sm:px-5 pt-1 pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] shrink-0" />
            <p className="text-xs sm:text-sm font-black text-white tracking-tight truncate">
              ¡Hola, {userName || 'Pasajero'}!
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isMapFreeMode && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.92 }}
                onClick={(e) => {
                  e.stopPropagation();
                  playMicroSound('ui_tap');
                  window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                }}
                className="relative w-7 h-7 rounded-full uppa-glass-ios border border-white/25 hover:border-[#FFF19A] hover:shadow-[0_0_10px_rgba(255,241,154,0.45)] text-[#FFF19A] flex items-center justify-center cursor-pointer transition-colors"
                title="Mostrar controles"
                aria-label="Mostrar controles"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#B7F36B] border border-[#101114] animate-pulse" />
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                playMicroSound('ui_tap');
                setIsExpanded(false);
                setIsMinimized(true);
                window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
              }}
              className="w-9 h-9 rounded-xl bg-[#101114] hover:border-rose-400 text-[#9299A5] hover:text-rose-300 border border-white/15 flex items-center justify-center transition-colors cursor-pointer"
              title="Minimizar panel"
              aria-label="Minimizar panel"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </motion.button>
          </div>
        </div>

        {/* 5 Action Cards (Solo iconos con funcionalidad completa y hover informativo) */}
        <div className="px-3.5 sm:px-5 pb-3">
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
            {/* Botón 1: Pedir Transporte Alternativo */}
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={() => {
                playMicroSound('ui_tap');
                onOpenPedirTransporte();
              }}
              title="Pedir Transporte Alternativo"
              aria-label="Pedir Transporte Alternativo"
              className="min-h-[56px] p-1.5 sm:p-2 rounded-2xl bg-[#101114] hover:border-[#FFF19A] border-2 border-[#FFF19A]/45 transition-colors group cursor-pointer flex items-center justify-center"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FFF19A] text-[#101114] flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                <Zap className="w-5 h-5 fill-[#101114]" />
              </div>
            </motion.button>

            {/* Botón 2: Taxi & Motos */}
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={() => {
                playMicroSound('ui_tap');
                onOpenTaxis();
              }}
              title="Taxis & Motos"
              aria-label="Taxis y Motos"
              className="min-h-[56px] p-1.5 sm:p-2 rounded-2xl bg-[#101114] hover:border-[#B7F36B] border-2 border-[#B7F36B]/45 transition-colors group cursor-pointer flex items-center justify-center"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#B7F36B] text-[#101114] flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                <div className="flex items-center -space-x-1">
                  <Bike className="w-4 h-4" />
                  <Car className="w-4 h-4" />
                </div>
              </div>
            </motion.button>

            {/* Botón 3: Viajante (Viaje Compartido & Agenda 2do Plano) */}
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={() => {
                playMicroSound('ui_tap');
                if (onOpenViajante) {
                  onOpenViajante();
                } else {
                  onOpenTaxis();
                }
              }}
              title="Viajante: Viaje Compartido y Programado"
              aria-label="Viajante: Viaje Compartido"
              className={`relative min-h-[56px] p-1.5 sm:p-2 rounded-2xl bg-[#101114] transition-colors group cursor-pointer flex items-center justify-center border-2 ${
                isViajanteActive
                  ? 'border-sky-300 shadow-[0_0_14px_rgba(125,211,252,0.35)]'
                  : 'border-sky-400/50 hover:border-sky-300'
              }`}
            >
              <div
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform ${
                  isViajanteActive
                    ? 'bg-sky-300 text-[#101114]'
                    : 'bg-sky-500/20 text-sky-300 border border-sky-400/50 group-hover:bg-sky-300 group-hover:text-[#101114]'
                }`}
              >
                <Users className="w-5 h-5" />
              </div>
              {isViajanteActive && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#B7F36B] shadow-[0_0_6px_#B7F36B]" />
              )}
            </motion.button>

            {/* Botón 4: Prestar Servicio (Choferes - Icono de Volante) */}
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={() => {
                playMicroSound('ui_tap');
                if (onOpenPrestarServicio) {
                  onOpenPrestarServicio();
                } else {
                  onOpenTaxis();
                }
              }}
              title="Choferes: Prestar Servicio"
              aria-label="Choferes - Prestar Servicio"
              className="min-h-[56px] p-1.5 sm:p-2 rounded-2xl bg-[#101114] hover:border-[#FFF19A] border-2 border-white/20 transition-colors group cursor-pointer flex items-center justify-center"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#202329] text-[#FFF19A] border border-white/20 group-hover:border-[#FFF19A]/60 flex items-center justify-center group-hover:scale-105 transition-transform">
                {/* Icono de Volante para identificar rápidamente a choferes */}
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-5 h-5"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="2.2" />
                  <path d="M12 14.2V21" />
                  <path d="M3.4 9.8C6.2 10.7 9 11.1 12 11.1s5.8-.4 8.6-1.3" />
                </svg>
              </div>
            </motion.button>

            {/* Botón 5: Chat Comunitario */}
            <motion.button
              type="button"
              whileHover={{ y: -2, scale: 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={() => {
                playMicroSound('ui_tap');
                onOpenChat();
              }}
              title={
                unreadChatCount > 0
                  ? `Chat Comunitario (${unreadChatCount})`
                  : 'Chat Comunitario'
              }
              aria-label="Chat Comunitario"
              className="relative min-h-[56px] p-1.5 sm:p-2 rounded-2xl bg-[#101114] hover:border-white/60 border-2 border-white/20 transition-colors group cursor-pointer flex items-center justify-center"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#202329] text-white border border-white/20 group-hover:text-[#FFF19A] group-hover:border-[#FFF19A]/50 flex items-center justify-center group-hover:scale-105 transition-all">
                <MessageSquare className="w-5 h-5" />
              </div>
            </motion.button>
          </div>
        </div>

        {/* Corredor Card (Línea 228 Zárate–Campana, Zárate–Luján o Zárate–Escobar) */}
        <div className="px-3.5 sm:px-5 pb-3">
          <div
            className={`p-3.5 rounded-2xl bg-[#101114] border-2 space-y-2.5 ${
              isZarateLujan
                ? 'border-fuchsia-400/35'
                : isZarateEscobar
                ? 'border-emerald-400/35'
                : 'border-white/10'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className="flex items-center gap-2 min-w-0"
                title={`${
                  isZarateLujan
                    ? 'Corredor Zárate – Luján'
                    : isZarateEscobar
                    ? 'Corredor Zárate – Escobar'
                    : 'Línea 228'
                } · ${activeCorridorStops.length} paradas (${corridorAiMetrics.communitySignalsCount} señales)`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                    isZarateLujan
                      ? 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/45'
                      : isZarateEscobar
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45'
                      : 'bg-[#202329] text-[#FFF19A] border-white/15'
                  }`}
                >
                  <Bus className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-xs sm:text-sm font-black text-white flex items-center gap-1.5">
                      <span>
                        {isZarateLujan
                          ? 'Zárate – Luján'
                          : isZarateEscobar
                          ? 'Zárate – Escobar'
                          : 'Línea 228'}
                      </span>
                      <LottieMicroIcon variant="radar" size={16} />
                    </h3>
                    {onChangeCorridor && (
                      <div className="inline-flex items-center rounded-lg bg-[#181B20] border border-white/15 p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            playMicroSound('ui_tap');
                            onChangeCorridor('zarate-campana');
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black transition-colors cursor-pointer ${
                            isZarateCampana
                              ? 'bg-[#FFF19A] text-[#101114]'
                              : 'text-[#9299A5] hover:text-white'
                          }`}
                          title="Cambiar a recorrido Zárate – Campana"
                        >
                          Z-C
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playMicroSound('ui_tap');
                            onChangeCorridor('zarate-lujan');
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black transition-colors cursor-pointer ${
                            isZarateLujan
                              ? 'bg-fuchsia-500 text-white'
                              : 'text-[#9299A5] hover:text-white'
                          }`}
                          title="Cambiar a recorrido Zárate – Luján"
                        >
                          Z-L
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playMicroSound('ui_tap');
                            onChangeCorridor('zarate-escobar');
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black transition-colors cursor-pointer ${
                            isZarateEscobar
                              ? 'bg-emerald-500 text-[#101114]'
                              : 'text-[#9299A5] hover:text-white'
                          }`}
                          title="Cambiar a recorrido Zárate – Escobar"
                        >
                          Z-E
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-[#9299A5] font-medium truncate">
                    {isZarateLujan
                      ? 'Ruta Provincial 6'
                      : isZarateEscobar
                      ? 'Corredor Panamericana'
                      : 'Corredor en vivo'}{' '}
                    · <strong className="text-white">{activeCorridorStops.length} paradas</strong>
                  </p>
                </div>
              </div>

              {/* Botón de Paradas arriba a la derecha */}
              <motion.button
                type="button"
                whileHover={{ y: -1, scale: 1.04 }}
                whileTap={{ scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onClick={() => {
                  playMicroSound('ui_tap');
                  setIsExpanded((prev) => !prev);
                }}
                aria-label={
                  isExpanded
                    ? `Ocultar ${activeCorridorStops.length} paradas`
                    : `Ver ${activeCorridorStops.length} paradas`
                }
                title={
                  isExpanded
                    ? `Ocultar ${activeCorridorStops.length} paradas`
                    : `Ver ${activeCorridorStops.length} paradas`
                }
                className={`min-h-[46px] min-w-[46px] p-1.5 rounded-2xl border-2 transition-colors group cursor-pointer flex items-center justify-center shrink-0 ${
                  isExpanded
                    ? 'bg-[#181B20] border-[#FFF19A] shadow-[0_0_12px_rgba(255,241,154,0.28)]'
                    : isZarateLujan
                    ? 'bg-[#181B20] border-fuchsia-400/55 hover:border-fuchsia-300'
                    : isZarateEscobar
                    ? 'bg-[#181B20] border-emerald-400/55 hover:border-emerald-300'
                    : 'bg-[#181B20] border-[#FFF19A]/45 hover:border-[#FFF19A]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform ${
                    isExpanded
                      ? 'bg-[#B7F36B] text-[#101114]'
                      : isZarateLujan
                      ? 'bg-fuchsia-500 text-white'
                      : isZarateEscobar
                      ? 'bg-emerald-500 text-[#101114]'
                      : 'bg-[#FFF19A] text-[#101114]'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-[18px] h-[18px]"
                    aria-hidden="true"
                  >
                    <path d="M7 21V4" />
                    <path d="M4 21h6" />
                    <rect x="7" y="4" width="12" height="9" rx="2" />
                    <path d="M10 8h6" />
                    <path d="M10 10.5h3.5" />
                    <circle cx="17" cy="18.5" r="2.2" />
                  </svg>
                </div>
              </motion.button>
            </div>

            {/* Micrográfico Analítico Dark FinTech: Actividad de viajes en colectivo 24 hs del corredor activo */}
            <BusActivityMicroChart
              events={combinedBusActivity24h}
              nowTs={nowTs}
              activeCorridor={activeCorridor}
            />

            {/* Banner en vivo: Lectura IA con análisis de sentimiento real del Chat Comunitario */}
            <div
              className={`rounded-xl border transition-colors ${corridorAiMetrics.borderToneClass}`}
            >
              <button
                type="button"
                onClick={() => {
                  if (corridorAiMetrics.liveChat.hasRealData) {
                    playMicroSound('ui_tap');
                    setIsAiDetailsOpen((prev) => !prev);
                  } else {
                    playMicroSound('ui_tap');
                    onOpenChat();
                  }
                }}
                className="w-full px-2.5 py-2 flex items-center gap-2 overflow-hidden cursor-pointer group text-left"
                title={
                  corridorAiMetrics.liveChat.hasRealData
                    ? `Lectura IA en vivo: ${corridorAiMetrics.marqueeLine} · Tocá para ver detalles del chat`
                    : 'Sin reportes recientes en el chat · Tocá para abrir el Chat Comunitario'
                }
              >
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9.5px] font-black shrink-0 ${corridorAiMetrics.badgeToneClass}`}
                >
                  <Sparkles className="w-2.5 h-2.5 shrink-0" />
                  <span>IA</span>
                  <span className="hidden sm:inline font-bold">
                    · {corridorAiMetrics.liveChat.statusBadge}
                  </span>
                </span>

                <div className="flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
                  <div className="animate-ai-micro-banner text-[10.5px] font-semibold text-white/95 whitespace-nowrap">
                    <span className="inline-flex items-center shrink-0 pr-12">
                      <strong className="text-[#B7F36B] mr-1">Lectura IA:</strong>
                      <span>{corridorAiMetrics.marqueeLine}</span>
                      <span className="mx-2 text-[#FFF19A]/60">•</span>
                    </span>
                    <span className="inline-flex items-center shrink-0 pr-12" aria-hidden="true">
                      <strong className="text-[#B7F36B] mr-1">Lectura IA:</strong>
                      <span>{corridorAiMetrics.marqueeLine}</span>
                      <span className="mx-2 text-[#FFF19A]/60">•</span>
                    </span>
                  </div>
                </div>

                {corridorAiMetrics.liveChat.hasRealData && (
                  <span className="shrink-0 text-[#9299A5] group-hover:text-white transition-colors">
                    {isAiDetailsOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </span>
                )}
              </button>

              {/* Chips de lectura rápida (solo se muestran categorías detectadas en mensajes reales) */}
              {corridorAiMetrics.liveChat.hasRealData && (
                <div className="px-2.5 pb-2 flex items-center gap-1.5 flex-wrap">
                  {corridorAiMetrics.liveChat.latestTransportNews && (
                    <button
                      type="button"
                      onClick={() => setIsAiDetailsOpen(true)}
                      className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[9.5px] font-bold hover:border-rose-300 cursor-pointer truncate max-w-full"
                    >
                      {corridorAiMetrics.liveChat.latestTransportNews.badge}
                    </button>
                  )}
                  {corridorAiMetrics.liveChat.delaysByDirection.haciaZarate && (
                    <button
                      type="button"
                      onClick={() => setIsAiDetailsOpen(true)}
                      className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[9.5px] font-bold hover:border-amber-300 cursor-pointer"
                    >
                      ⏱️ Demora → Zárate
                    </button>
                  )}
                  {corridorAiMetrics.liveChat.delaysByDirection.haciaMalvinas && (
                    <button
                      type="button"
                      onClick={() => setIsAiDetailsOpen(true)}
                      className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[9.5px] font-bold hover:border-amber-300 cursor-pointer"
                    >
                      ⏱️ Demora → Malvinas
                    </button>
                  )}
                  {!corridorAiMetrics.liveChat.delaysByDirection.haciaZarate &&
                    !corridorAiMetrics.liveChat.delaysByDirection.haciaMalvinas &&
                    corridorAiMetrics.liveChat.delaysByDirection.general && (
                      <button
                        type="button"
                        onClick={() => setIsAiDetailsOpen(true)}
                        className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[9.5px] font-bold hover:border-amber-300 cursor-pointer"
                      >
                        ⏱️ Demora reportada
                      </button>
                    )}
                  {corridorAiMetrics.liveChat.latestPassingLocation && (
                    <button
                      type="button"
                      onClick={() => setIsAiDetailsOpen(true)}
                      className="px-2 py-0.5 rounded-md bg-[#B7F36B]/15 border border-[#B7F36B]/40 text-[#B7F36B] text-[9.5px] font-bold hover:border-[#B7F36B] cursor-pointer truncate max-w-[200px]"
                    >
                      📍 {corridorAiMetrics.liveChat.latestPassingLocation.excerpt}
                    </button>
                  )}
                  {corridorAiMetrics.liveChat.subeStatus.state !== 'none' && (
                    <button
                      type="button"
                      onClick={() => setIsAiDetailsOpen(true)}
                      className={`px-2 py-0.5 rounded-md border text-[9.5px] font-bold cursor-pointer ${
                        corridorAiMetrics.liveChat.subeStatus.state === 'failing'
                          ? 'bg-rose-500/15 border-rose-400/45 text-rose-200'
                          : corridorAiMetrics.liveChat.subeStatus.state === 'working'
                          ? 'bg-[#B7F36B]/15 border-[#B7F36B]/45 text-[#B7F36B]'
                          : 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                      }`}
                    >
                      💳 SUBE: {corridorAiMetrics.liveChat.subeStatus.label}
                    </button>
                  )}
                  {corridorAiMetrics.liveChat.latestFareInfo && (
                    <button
                      type="button"
                      onClick={() => setIsAiDetailsOpen(true)}
                      className="px-2 py-0.5 rounded-md bg-[#FFF19A]/15 border border-[#FFF19A]/40 text-[#FFF19A] text-[9.5px] font-bold hover:border-[#FFF19A] cursor-pointer"
                    >
                      💵 Pasaje{' '}
                      {corridorAiMetrics.liveChat.latestFareInfo.detectedAmount || 'comentado'}
                    </button>
                  )}
                </div>
              )}

              {/* Desglose completo en vivo de mensajes reales detectados */}
              <AnimatePresence>
                {isAiDetailsOpen && corridorAiMetrics.liveChat.hasRealData && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden border-t border-white/10"
                  >
                    <div className="px-2.5 py-2 space-y-1.5 bg-[#101114]/70 rounded-b-xl">
                      <div className="flex items-center justify-between gap-2 text-[9.5px]">
                        <span className="font-bold text-[#9299A5]">
                          Sentimiento en vivo · {corridorAiMetrics.liveChat.evaluatedChatCount}{' '}
                          mensaje(s) real(es)
                          {corridorAiMetrics.liveChat.activeEventsCount > 0
                            ? ` + ${corridorAiMetrics.liveChat.activeEventsCount} alerta(s) mapa`
                            : ''}
                        </span>
                        {corridorAiMetrics.liveChat.score !== null && (
                          <span className="font-mono font-bold text-white/85">
                            Índice {corridorAiMetrics.liveChat.score}/100
                          </span>
                        )}
                      </div>

                      {corridorAiMetrics.liveChat.detailedInsights.length > 0 ? (
                        <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                          {corridorAiMetrics.liveChat.detailedInsights.map((item) => (
                            <div
                              key={`${item.category}_${item.id}`}
                              className="p-1.5 rounded-lg bg-[#181B20] border border-white/10 text-[10px] leading-snug"
                            >
                              <div className="flex items-center justify-between gap-1.5 mb-0.5">
                                <span
                                  className={`font-black ${
                                    item.severity === 'critical'
                                      ? 'text-rose-300'
                                      : item.severity === 'warning'
                                      ? 'text-amber-300'
                                      : item.severity === 'positive'
                                      ? 'text-[#B7F36B]'
                                      : 'text-[#FFF19A]'
                                  }`}
                                >
                                  {item.badge}
                                </span>
                                <span className="text-[9px] text-[#9299A5] font-mono shrink-0">
                                  {item.author} · {item.ageLabel}
                                </span>
                              </div>
                              <p className="text-white/90 break-words">"{item.excerpt}"</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[10px] text-white/80">
                          {corridorAiMetrics.liveChat.bannerHeadline}
                        </p>
                      )}

                      <div className="pt-1 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setIsAiDetailsOpen(false)}
                          className="text-[9.5px] font-bold text-[#9299A5] hover:text-white cursor-pointer"
                        >
                          Ocultar detalle
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playMicroSound('ui_tap');
                            onOpenChat();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#FFF19A] text-[#101114] font-black text-[10px] flex items-center gap-1 cursor-pointer hover:brightness-95"
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>Ir al Chat Comunitario</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Upward scrolling list of 62 stops */}
        <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.22 }}
            className="px-3.5 sm:px-5 pb-3 border-t border-white/10 pt-3"
          >
            <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-white/10 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    isZarateLujan
                      ? 'bg-fuchsia-400'
                      : isZarateEscobar
                      ? 'bg-emerald-400'
                      : 'bg-[#B7F36B]'
                  }`}
                />
                <span className="text-xs font-black text-white truncate">
                  {activeCorridorStops.length} Paradas{' '}
                  {isZarateLujan
                    ? 'Zárate – Luján'
                    : isZarateEscobar
                    ? 'Zárate – Escobar'
                    : 'de Línea 228'}
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#101114] text-[#FFF19A] border border-white/15">
                  {stopSearchResults.length}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FFF19A] text-[#101114] font-black text-xs flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                  title="Ocultar paradas"
                >
                  <ChevronUp className="w-3.5 h-3.5 stroke-[3]" />
                  <span>Ocultar</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsExpanded(false);
                    setIsMinimized(true);
                  }}
                  className="w-9 h-9 rounded-xl bg-[#101114] hover:border-rose-400 text-[#9299A5] hover:text-rose-300 border border-white/15 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
                  title="Minimizar"
                  aria-label="Minimizar panel"
                >
                  <X className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            </div>

            {/* Buscador inteligente y predictivo por calle, frase, parada o entre qué calles */}
            <div className="space-y-2 mb-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#FFF19A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onFocus={() => setIsSearchFocused(true)}
                  onBlur={() => {
                    setTimeout(() => setIsSearchFocused(false), 180);
                  }}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (selectedZone !== 'all' && e.target.value.trim().length > 0) {
                      setSelectedZone('all');
                    }
                  }}
                  placeholder="Escribí calle, frase, parada o 'entre Alberdi y Mitre'..."
                  title="Buscar calle, parada o cruce"
                  className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 focus:border-[#FFF19A] rounded-xl pl-8 pr-9 py-1.5 text-xs text-white placeholder-[#9299A5] focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg bg-[#202329] hover:bg-[#FFF19A] text-[#9299A5] hover:text-[#101114] flex items-center justify-center transition-colors cursor-pointer"
                    title="Limpiar"
                    aria-label="Limpiar búsqueda"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Sugerencias predictivas en tiempo real al escribir */}
                {isSearchFocused && searchQuery.trim().length > 0 && predictiveSuggestions.length > 0 && (
                  <div className="mt-1.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/45 shadow-[0_12px_28px_rgba(0,0,0,0.8)] overflow-hidden divide-y divide-white/10">
                    <div className="px-3 py-1.5 bg-[#181B20] flex items-center justify-between text-[9.5px] font-bold text-[#FFF19A]">
                      <span className="flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        <span>Predicciones rápidas de parada / calle</span>
                      </span>
                      <span className="text-[#9299A5] font-mono">{predictiveSuggestions.length} sugerencias</span>
                    </div>
                    {predictiveSuggestions.map((s) => (
                      <div
                        key={s.id}
                        className="px-3 py-2 hover:bg-[#202329] flex items-center justify-between gap-2 transition-colors"
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            playMicroSound('ui_tap');
                            setSelectedZone('all');
                            setSearchQuery(s.query);
                            setIsSearchFocused(false);
                          }}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                          title={`Filtrar por ${s.label}`}
                        >
                          <p className="text-[11px] font-bold text-white truncate flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase shrink-0 ${
                                s.kind === 'street'
                                  ? 'bg-[#FFF19A]/15 text-[#FFF19A] border border-[#FFF19A]/35'
                                  : s.kind === 'between'
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                                  : 'bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/35'
                              }`}
                            >
                              {s.kind === 'street' ? 'Calle' : s.kind === 'between' ? 'Entre' : 'Parada'}
                            </span>
                            <span className="truncate">{s.label}</span>
                          </p>
                          <p className="text-[9.5px] text-[#9299A5] truncate mt-0.5">
                            {s.subtitle}
                          </p>
                        </button>

                        {s.stop && onSelectStop && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              playMicroSound('ui_tap');
                              setIsExpanded(false);
                              setIsMinimized(true);
                              window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                              onSelectStop(s.stop!);
                            }}
                            className="px-2 py-1 rounded-lg bg-[#FFF19A] text-[#101114] font-black text-[10px] flex items-center gap-1 shrink-0 cursor-pointer hover:brightness-95"
                            title="Ver en mapa y GPS"
                          >
                            <Navigation className="w-3 h-3" />
                            <span>Ver</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Accesos predictivos por calle cuando la búsqueda está vacía */}
              {isZarateCampana && !searchQuery.trim() && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10px] scrollbar-none">
                  <span className="text-[9.5px] font-extrabold text-[#FFF19A] shrink-0 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    <span>Calles rápidas:</span>
                  </span>
                  {POPULAR_STREET_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => {
                        playMicroSound('ui_tap');
                        setSelectedZone('all');
                        setSearchQuery(chip.query);
                      }}
                      title={`Buscar ${chip.label}`}
                      className="px-2 py-1 rounded-lg bg-[#181B20] hover:bg-[#FFF19A] text-white/90 hover:text-[#101114] border border-white/15 font-bold shrink-0 transition-colors cursor-pointer"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Zone pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[10px] scrollbar-none">
                <button
                  type="button"
                  onClick={() => setSelectedZone('all')}
                  title="Todas las zonas"
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg font-black shrink-0 transition-all cursor-pointer border ${
                    selectedZone === 'all'
                      ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                      : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white'
                  }`}
                >
                  Todas ({activeCorridorStops.length})
                </button>
                {zones.map((zone) => (
                  <button
                    key={zone}
                    type="button"
                    onClick={() => setSelectedZone(zone)}
                    title={`Zona ${zone}`}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg font-bold shrink-0 transition-all cursor-pointer border ${
                      selectedZone === zone
                        ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                        : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    {zone}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable container with all 66 stops */}
            <div className="max-h-60 sm:max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {stopSearchResults.map(({ stop, betweenLabel }) => (
                <div
                  key={stop.id}
                  className="p-2.5 rounded-xl bg-[#101114] hover:border-[#FFF19A]/50 border border-white/10 flex items-center justify-between gap-2 transition-all group"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-7 h-7 rounded-lg bg-[#202329] border border-white/15 text-[#FFF19A] font-mono font-black text-[10px] flex items-center justify-center shrink-0">
                      #{stop.sequence}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate group-hover:text-[#FFF19A]">
                        {stop.name}
                      </p>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className="text-[9.5px] text-[#9299A5] truncate">
                          {stop.zone}
                        </span>
                        {stop.sequence === 1 && (
                          <span className="text-[8.5px] font-black text-[#101114] bg-[#B7F36B] px-1.5 rounded">
                            CABECERA ORIGEN
                          </span>
                        )}
                        {stop.sequence === activeCorridorStops.length && (
                          <span className="text-[8.5px] font-black text-rose-200 bg-rose-500/20 border border-rose-400/30 px-1.5 rounded">
                            TERMINAL DESTINO
                          </span>
                        )}
                        {stop.id === 'p228-mcdonalds' && (
                          <span className="text-[8.5px] font-black text-[#101114] bg-[#FFF19A] px-1.5 rounded">
                            PUNTO ESTRATÉGICO
                          </span>
                        )}
                      </div>
                      {betweenLabel && (
                        <p className="text-[9.5px] text-[#9299A5]/90 truncate mt-0.5">
                          {betweenLabel}
                        </p>
                      )}
                    </div>
                  </div>

                  {onSelectStop && (
                    <button
                      type="button"
                      onClick={() => {
                        playMicroSound('ui_tap');
                        setIsExpanded(false);
                        setIsMinimized(true);
                        window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                        onSelectStop(stop);
                      }}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202329] hover:bg-[#FFF19A] hover:text-[#101114] border border-white/15 text-white font-bold text-[10.5px] flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all"
                      title="Ver en mapa y GPS"
                    >
                      <Navigation className="w-3 h-3" />
                      <span>Ver</span>
                    </button>
                  )}
                </div>
              ))}

              {stopSearchResults.length === 0 && (
                <div className="text-center py-6 space-y-2 text-[#9299A5] text-xs">
                  <p>No encontramos paradas exactas con "{searchQuery}".</p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-3 py-1.5 rounded-xl bg-[#202329] hover:bg-[#FFF19A] text-white hover:text-[#101114] border border-white/15 font-bold text-[11px] cursor-pointer transition-colors"
                  >
                    Ver las {activeCorridorStops.length} paradas
                  </button>
                </div>
              )}
            </div>

            <div className="sticky bottom-0 -mx-1 px-2 pt-2.5 pb-1 bg-[#202329] border-t border-white/10 flex items-center justify-between gap-2 mt-2 rounded-b-2xl">
              <span className="text-[11px] text-[#9299A5] font-medium truncate">
                ¿Terminaste de consultar?
              </span>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExpanded(false)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl uppa-cta-yellow font-black text-xs flex items-center gap-1.5 cursor-pointer"
                  title="Ocultar paradas"
                >
                  <ChevronUp className="w-4 h-4 stroke-[3]" />
                  <span>Ocultar listado</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsExpanded(false);
                    setIsMinimized(true);
                    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-[#101114] hover:border-rose-400 text-white hover:text-rose-300 border border-white/15 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  title="Minimizar"
                  aria-label="Minimizar panel"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Cerrar (x)</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </div>
  );
};
