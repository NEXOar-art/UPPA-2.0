import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  TrainFront,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  ArrowRight,
  ArrowLeft,
  X,
  CalendarDays,
  Compass,
  Repeat,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ALL_MITRE_TRAIN_SERVICES,
  MITRE_FULL_ROUTE_STATIONS,
  TRAIN_DAY_LABELS,
  TRAIN_STATIONS_ORDER_ASC,
  TrainDayType,
  TrainDirection,
  getActiveInTransitTrainsOnTrack,
  getDefaultTrainDayType,
  getRetiroComboSuggestion,
  getStationLiveStatus,
  formatMinutesDelta,
  parseTrainMinutes,
  getServiceStartHourHint,
} from '../../data/trenMitreData';
import { getExactDistanceKm } from '../../utils/geolocation';
import { playMicroSound } from '../../utils/soundEffects';
import { formatLiveDateTimeParts } from '../../utils/liveDateTime';
import {
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  MitreOfficialLiveState,
} from '../../types';
import {
  ensureFreshTrafficNewsAlerts,
  fetchTrafficNewsAlerts,
  getCachedTrafficNewsPayload,
  subscribeTrafficNews,
  TRAFFIC_NEWS_POLL_INTERVAL_MS,
  TrafficNewsAlertItem,
} from '../../services/trafficNewsService';
import {
  isGlobalAllLinesMapEvent,
  isGlobalTrafficNewsItem,
} from '../../utils/eventSegmentation';
import { isMapEventExpired } from '../../utils/eventExpiration';
import {
  getMessageTimestampMs,
  isRealChatMessage,
} from '../../services/realtimeFirebaseService';
import {
  formatWeatherClockHHMM,
  getLiveWeatherFlags,
  isWeatherSnapshotFresh,
  reconcileNewsAlertWithWeather,
} from '../../utils/weatherConsistency';
import {
  extractAnalyzableChatText,
  isTrainRelevantChatText,
} from '../../utils/chatTextAnalysisGuard';

interface TrenesMitreLiveContainerProps {
  userLocation?: { lat: number; lng: number; address?: string; isSimulated?: boolean } | null;
  allEvents?: MapEvent[];
  recentChatMessages?: MensajeChatFirestore[];
  hasActivePassengerTracking?: boolean;
  isExternalMenuOpen?: boolean;
  onOpenTrainSection: (stationId: string) => void;
  mitreOfficialState?: MitreOfficialLiveState | null;
  weather?: GpsWeatherData | null;
  onExpandedChange?: (expanded: boolean) => void;
}

export const TrenesMitreLiveContainer: React.FC<TrenesMitreLiveContainerProps> = ({
  userLocation = null,
  allEvents = [],
  recentChatMessages = [],
  hasActivePassengerTracking = false,
  isExternalMenuOpen = false,
  onOpenTrainSection,
  mitreOfficialState = null,
  weather = null,
  onExpandedChange,
}) => {
  // Al activarse el recorrido de Estaciones de Trenes, aparece visible de inmediato
  // y si el usuario cierra con "X", queda oculto hasta volver a presionar "Líneas".
  const [isVisible, setIsVisible] = useState(true);
  const [isAiDetailsOpen, setIsAiDetailsOpen] = useState(false);
  const [manualStationId, setManualStationId] = useState<string | null>(null);
  const [gridDirection, setGridDirection] = useState<TrainDirection>('hacia_ballester');
  const [gridDayType, setGridDayType] = useState<TrainDayType>(() => getDefaultTrainDayType());
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  const [externalTrafficAlerts, setExternalTrafficAlerts] = useState<TrafficNewsAlertItem[]>(() => {
    const cached = getCachedTrafficNewsPayload();
    return Array.isArray(cached?.items) ? cached.items : [];
  });
  const [lastSyncAtMs, setLastSyncAtMs] = useState<number>(
    () => getCachedTrafficNewsPayload()?.fetchedAt || 0
  );
  const isDismissedByCloseRef = useRef(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeTrafficNews((payload) => {
      if (!active || !payload?.items) return;
      setExternalTrafficAlerts(payload.items);
      setLastSyncAtMs(payload.fetchedAt || Date.now());
      setNowDate(new Date());
    });
    const loadAlerts = async (ensureFresh = false, forceServer = false) => {
      const payload = ensureFresh
        ? await ensureFreshTrafficNewsAlerts(TRAFFIC_NEWS_POLL_INTERVAL_MS, forceServer)
        : await fetchTrafficNewsAlerts();
      if (active && payload?.items) {
        setExternalTrafficAlerts(payload.items);
        setLastSyncAtMs(payload.fetchedAt || Date.now());
        setNowDate(new Date());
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
    const timer = window.setInterval(() => {
      setNowDate(new Date());
      void loadAlerts(true, true);
    }, TRAFFIC_NEWS_POLL_INTERVAL_MS);
    return () => {
      active = false;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 10000);
    return () => window.clearInterval(id);
  }, []);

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

  // Estación de ramal Mitre más cercana según la ubicación GPS del usuario
  const nearestGpsStation = useMemo(() => {
    const ramalCoords = MITRE_FULL_ROUTE_STATIONS.filter((st) => !st.isRetiroCombo);
    const refLat = userLocation?.lat ?? -34.156839; // Campana por defecto si no hay GPS aún
    const refLng = userLocation?.lng ?? -58.958484;

    let best = ramalCoords[0];
    let minDistKm = Infinity;
    for (const st of ramalCoords) {
      const d = getExactDistanceKm(refLat, refLng, st.lat, st.lng);
      if (d < minDistKm) {
        minDistKm = d;
        best = st;
      }
    }
    return {
      station: best,
      distanceKm: Number(minDistKm.toFixed(2)),
    };
  }, [userLocation?.lat, userLocation?.lng]);

  const activeStation = useMemo(() => {
    if (manualStationId) {
      const found = MITRE_FULL_ROUTE_STATIONS.find(
        (s) => s.id === manualStationId && !s.isRetiroCombo
      );
      if (found) return found;
    }
    return nearestGpsStation.station;
  }, [manualStationId, nearestGpsStation.station]);

  const activeStationDistanceKm = useMemo(() => {
    if (!userLocation) return null;
    return Number(
      getExactDistanceKm(
        userLocation.lat,
        userLocation.lng,
        activeStation.lat,
        activeStation.lng
      ).toFixed(2)
    );
  }, [userLocation, activeStation]);

  // Estado en vivo de la estación enfocada + trenes actualmente en circulación sobre las vías
  const trainLiveIntel = useMemo(() => {
    const stationStatus = getStationLiveStatus(activeStation.id, nowDate);
    const inTransitAll = getActiveInTransitTrainsOnTrack(nowDate);
    const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();

    const inTransitEnriched = inTransitAll.map((tr) => {
      const arrivalAtUserStation = tr.service.stops[activeStation.id] ?? null;
      const hint = getServiceStartHourHint(tr.service);
      const arrivalMins = parseTrainMinutes(arrivalAtUserStation, hint);
      const effectiveNow = nowDate.getHours() < 4 && hint >= 18 ? nowMins + 1440 : nowMins;
      const minsToUserStation =
        arrivalMins !== null ? arrivalMins - effectiveNow : null;
      const combo = getRetiroComboSuggestion(tr.service);
      return {
        ...tr,
        arrivalAtUserStation,
        minsToUserStation,
        combo,
      };
    });

    // Priorizar trenes que todavía no pasaron por la estación del usuario
    const sortedInTransit = [...inTransitEnriched].sort((a, b) => {
      const aFuture = a.minsToUserStation !== null && a.minsToUserStation >= -1 ? 0 : 1;
      const bFuture = b.minsToUserStation !== null && b.minsToUserStation >= -1 ? 0 : 1;
      if (aFuture !== bFuture) return aFuture - bFuture;
      return Math.abs(a.minsToUserStation ?? 999) - Math.abs(b.minsToUserStation ?? 999);
    });

    const isInterruptedNow = Boolean(mitreOfficialState?.isServiceInterruptedNow);
    const officialNotice = mitreOfficialState?.notice;

    const primaryTransit = isInterruptedNow ? null : (sortedInTransit[0] ?? null);
    const nextRetiro = stationStatus.nextHaciaBallester;
    const nextZarate = stationStatus.nextHaciaZarate;

    let statusBadge = 'EN VIVO';
    let badgeToneClass = 'border-sky-400/50 text-sky-300 bg-sky-500/15';
    let borderToneClass = 'border-sky-400/40 bg-[#101114]/90';

    if (isInterruptedNow) {
      statusBadge = 'INTERRUMPIDO';
      badgeToneClass = 'border-rose-400/75 text-rose-200 bg-rose-500/25';
      borderToneClass = 'border-rose-400/65 bg-rose-500/[0.10]';
    } else if (stationStatus.tier === 'arrived_now') {
      statusBadge = 'EN ESTACIÓN';
      badgeToneClass = 'border-emerald-400/60 text-emerald-300 bg-emerald-500/20';
      borderToneClass = 'border-emerald-400/55 bg-emerald-500/[0.07]';
    } else if (stationStatus.tier === 'imminent') {
      statusBadge = 'LLEGANDO';
      badgeToneClass = 'border-[#FFF19A]/65 text-[#FFF19A] bg-[#FFF19A]/15';
      borderToneClass = 'border-[#FFF19A]/55 bg-[#FFF19A]/[0.06]';
    } else if (stationStatus.tier === 'approaching') {
      statusBadge = 'ACERCÁNDOSE';
      badgeToneClass = 'border-orange-400/60 text-orange-300 bg-orange-500/15';
      borderToneClass = 'border-orange-400/50 bg-orange-500/[0.05]';
    } else if (sortedInTransit.length > 0) {
      statusBadge = `${sortedInTransit.length} EN VÍA`;
      badgeToneClass = 'border-[#B7F36B]/55 text-[#B7F36B] bg-[#B7F36B]/15';
      borderToneClass = 'border-[#B7F36B]/40 bg-[#101114]/90';
    }

    const marqueeParts: string[] = [];
    const nowMs = nowDate.getTime();

    // Alertas globales que afectan a TODAS las líneas (ej. paro nacional, estado de sitio, huelga general)
    const activeGlobalMapEvents = allEvents.filter(
      (ev) => !isMapEventExpired(ev, nowMs) && isGlobalAllLinesMapEvent(ev)
    );
    activeGlobalMapEvents.slice(0, 2).forEach((ev) => {
      const confBit =
        ev.isVerified || (ev.confirmations || 0) >= 1
          ? ` ✓${ev.confirmations || 1} conf.`
          : '';
      marqueeParts.push(
        `🚨 ALERTA GENERAL${confBit} · ${ev.title}${ev.streetAddress ? ` (${ev.streetAddress})` : ''}`
      );
    });

    // Eventos publicados relevantes (retén policial, retrasos, cortes, accidentes) vigentes en el corredor (<= 60 min si son verificados/incidentes, <= 10 min otros)
    const activeUserEvents = allEvents
      .filter((ev) => {
        if (ev.type === 'bus_location') return false;
        if (ev.estado === 'resuelto' || ev.estado === 'oculto') return false;
        if (isMapEventExpired(ev, nowMs) || isGlobalAllLinesMapEvent(ev)) return false;
        const evTs = ev.createdAtMs || (typeof ev.reportedAt === 'number' ? ev.reportedAt : nowMs);
        const ageMs = Math.max(0, nowMs - evTs);
        const isHighSignal = Boolean(
          ev.isVerified ||
            (ev.confirmations || 0) >= 1 ||
            ev.type === 'control' ||
            ev.type === 'late' ||
            ev.type === 'corte' ||
            ev.type === 'accident' ||
            ev.type === 'inundacion'
        );
        return ageMs <= (isHighSignal ? 60 * 60 * 1000 : 10 * 60 * 1000);
      })
      .sort((a, b) => (b.confirmations || 0) - (a.confirmations || 0));

    activeUserEvents.slice(0, 2).forEach((ev) => {
      const confBit =
        ev.isVerified || (ev.confirmations || 0) >= 1
          ? ` ✓${ev.confirmations || 1} conf.`
          : '';
      const label =
        ev.type === 'control'
          ? 'RETÉN/CONTROL'
          : ev.type === 'late'
          ? 'RETRASO'
          : ev.type === 'corte'
          ? 'CORTE'
          : ev.type === 'accident'
          ? 'ACCIDENTE'
          : 'EVENTO';
      marqueeParts.push(
        `⚠️ ${label}${confBit} · ${ev.title}${ev.streetAddress ? ` (${ev.streetAddress})` : ''}`
      );
    });

    // Reportes recientes del chat comunitario (<= 10 min · SOLO texto escrito relevante, ignora fotos/imágenes y temas ajenos)
    const recentChatAlerts = recentChatMessages
      .filter((m) => isRealChatMessage(m))
      .map((m) => ({
        msg: m,
        cleanText: extractAnalyzableChatText(m),
        ts: getMessageTimestampMs(m.enviadoEn),
      }))
      .filter(({ cleanText, ts }) => {
        if (!cleanText || nowMs - ts > 10 * 60 * 1000) return false;
        return isTrainRelevantChatText(cleanText);
      })
      .sort((a, b) => b.ts - a.ts);

    recentChatAlerts.slice(0, 2).forEach(({ cleanText, ts }) => {
      const minsAgo = Math.max(1, Math.floor((nowMs - ts) / 60000));
      const clean = cleanText.replace(/\s+/g, ' ').trim().slice(0, 88);
      marqueeParts.push(`💬 CHAT (${minsAgo}m) · "${clean}"`);
    });

    const reconcileNews = (item: TrafficNewsAlertItem) => {
      const check = reconcileNewsAlertWithWeather(item, weather, nowMs);
      if (!check.keep) return null;
      return {
        item,
        severity: check.adjustedSeverity,
        badgeOverride: check.badgeOverride,
      };
    };

    const activeGlobalNews = externalTrafficAlerts
      .filter((item) => item.isStillActive !== false && isGlobalTrafficNewsItem(item))
      .map(reconcileNews)
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const activeRegionalNews = externalTrafficAlerts
      .filter(
        (item) =>
          item.isStillActive !== false &&
          !isGlobalTrafficNewsItem(item) &&
          (item.category === 'clima_calzada' ||
            item.category === 'desvio_transporte' ||
            item.category === 'obras_viales' ||
            item.affectedCorridors.includes('zarate-campana') ||
            item.affectedCorridors.includes('zarate-escobar'))
      )
      .map(reconcileNews)
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (weather) {
      const weatherClock = formatWeatherClockHHMM(weather.fetchedAt || nowMs);
      const flags = getLiveWeatherFlags(weather);
      const isFresh = isWeatherSnapshotFresh(weather, nowMs);
      if (flags.hasAnyHazard) {
        marqueeParts.push(
          `🌦️ Clima actual (${isFresh ? 'Act. ' : ''}${weatherClock} hs): ${weather.conditionLabel} · ${weather.temperatureC}°C · ${weather.rainProbability}% lluvia`
        );
      } else {
        marqueeParts.push(
          `🌤️ Clima actual (${weatherClock} hs · c/10m): ${weather.conditionLabel} · ${weather.temperatureC}°C · ${weather.rainProbability}% lluvia`
        );
      }
    }

    activeGlobalNews.slice(0, 2).forEach(({ item, badgeOverride }) => {
      const badgeBit = badgeOverride ? ` [${badgeOverride}]` : '';
      marqueeParts.push(
        `🚨 ${item.tag || item.sourceLabel}${badgeBit} · ${item.headline.trim().replace(/[.!?]+$/, '')}`
      );
    });
    activeRegionalNews.slice(0, 2).forEach(({ item, badgeOverride }) => {
      const icon = item.category === 'clima_calzada' ? '🌦️' : item.category === 'obras_viales' ? '🛠️' : 'ℹ️';
      const badgeBit = badgeOverride ? ` [${badgeOverride}]` : '';
      marqueeParts.push(
        `${icon} ${item.tag || item.sourceLabel}${badgeBit} · ${item.headline.trim().replace(/[.!?]+$/, '')}`
      );
    });

    const liveWeatherAlert = Boolean(
      weather &&
        isWeatherSnapshotFresh(weather, nowMs) &&
        (weather.conditionKey === 'storm' || weather.isRaining || weather.rainProbability >= 75)
    );

    if (activeGlobalMapEvents.length > 0 || activeGlobalNews.some((n) => n.severity === 'rojo')) {
      if (!isInterruptedNow) {
        statusBadge = 'ALERTA GLOBAL';
        badgeToneClass = 'border-rose-400/75 text-rose-200 bg-rose-500/25';
        borderToneClass = 'border-rose-400/60 bg-rose-500/[0.08]';
      }
    } else if (liveWeatherAlert || activeRegionalNews.some((n) => n.severity === 'rojo')) {
      if (!isInterruptedNow) {
        statusBadge = 'ALERTA CLIMA';
        badgeToneClass = 'border-amber-400/75 text-amber-200 bg-amber-500/20';
        borderToneClass = 'border-amber-400/55 bg-amber-500/[0.08]';
      }
    }

    if (officialNotice?.hasNotice && officialNotice.combinedBannerText) {
      marqueeParts.push(
        `${isInterruptedNow ? '⛔' : 'ℹ️'} Oficial Mitre · ${officialNotice.combinedBannerText}`
      );
    }

    marqueeParts.push(
      `📍 Est. ${activeStation.shortName}${
        activeStationDistanceKm !== null ? ` (${activeStationDistanceKm} km)` : ''
      }`
    );

    if (isInterruptedNow) {
      marqueeParts.push(
        mitreOfficialState?.notice?.timeWindow
          ? `Animación de trenes en pausa hasta las ${mitreOfficialState.notice.timeWindow.endLabel} hs (luego se reactiva automáticamente)`
          : 'Animación de trenes en pausa hasta nueva actualización oficial'
      );
    } else if (stationStatus.activeTrigger) {
      const trig = stationStatus.activeTrigger;
      const trigDir =
        trig.service.direction === 'hacia_zarate' ? '→ Zárate' : '→ V. Ballester/Retiro';
      const trigCombo = getRetiroComboSuggestion(trig.service);
      marqueeParts.push(
        `⚡ Tren N° ${trig.service.trainNo} (${trigDir}) ${
          trig.diffMins <= 0 ? 'en estación ahora' : `llega ${trig.timeStr} hs (en ${trig.diffMins}m)`
        }${trigCombo.hasCombo && trigCombo.retiroTime ? ` · Comb. Retiro ${trigCombo.retiroTime} hs` : ''}`
      );
    }

    if (!isInterruptedNow && sortedInTransit.length > 0) {
      sortedInTransit.slice(0, 2).forEach((tr) => {
        const dirShort =
          tr.service.direction === 'hacia_zarate' ? '→ Zárate' : '→ V. Ballester';
        const arrivalBit =
          tr.arrivalAtUserStation && tr.minsToUserStation !== null && tr.minsToUserStation >= 0
            ? ` · Llega a ${activeStation.shortName} ${tr.arrivalAtUserStation} hs (${formatMinutesDelta(
                tr.minsToUserStation
              )})`
            : '';
        const retiroBit =
          tr.combo.hasCombo && tr.combo.retiroTime
            ? ` · ${
                tr.service.direction === 'hacia_ballester' ? 'Combina a Retiro' : 'Desde Retiro'
              } ${tr.combo.retiroTime} hs`
            : '';
        marqueeParts.push(
          `🚆 Tren N° ${tr.service.trainNo} (${dirShort}) ahora entre ${tr.fromStation.shortName} (${tr.fromTime}) y ${tr.toStation.shortName} (${tr.toTime})${arrivalBit}${retiroBit}`
        );
      });
    } else if (!isInterruptedNow) {
      marqueeParts.push('Sin trenes en vía en este instante');
    }

    if (nextRetiro) {
      marqueeParts.push(
        `→ Ballester/Retiro: Tren N° ${nextRetiro.service.trainNo} llega ${nextRetiro.stationTime} hs (${formatMinutesDelta(
          nextRetiro.minutesUntil
        )})${
          nextRetiro.combo.hasCombo && nextRetiro.combo.retiroTime
            ? ` · Combina a Retiro ${nextRetiro.combo.retiroTime} hs`
            : ' · Sin comb. directa Retiro'
        }`
      );
    }

    if (nextZarate) {
      marqueeParts.push(
        `→ Escobar/Zárate: Tren N° ${nextZarate.service.trainNo} llega ${nextZarate.stationTime} hs (${formatMinutesDelta(
          nextZarate.minutesUntil
        )})${
          nextZarate.combo.hasCombo && nextZarate.combo.retiroTime
            ? ` · Sale de Retiro ${nextZarate.combo.retiroTime} hs`
            : ''
        }`
      );
    }

    marqueeParts.push(`Grilla ${TRAIN_DAY_LABELS[stationStatus.dayType].shortLabel}`);

    return {
      stationStatus,
      inTransit: isInterruptedNow ? [] : sortedInTransit,
      primaryTransit,
      nextRetiro,
      nextZarate,
      statusBadge,
      badgeToneClass,
      borderToneClass,
      marqueeLine: marqueeParts.join(' · '),
      isInterruptedNow,
      officialNotice,
    };
  }, [
    activeStation,
    activeStationDistanceKm,
    nowDate,
    mitreOfficialState,
    allEvents,
    externalTrafficAlerts,
    recentChatMessages,
    weather,
  ]);

  // Grilla de horarios del día para la estación enfocada y sentido seleccionado
  const scheduleRows = useMemo(() => {
    const todayType = getDefaultTrainDayType(nowDate);
    const isToday = gridDayType === todayType;
    const rawNow = nowDate.getHours() * 60 + nowDate.getMinutes();
    const inTransitIds = new Set(trainLiveIntel.inTransit.map((t) => t.service.id));
    const nextId =
      gridDirection === 'hacia_ballester'
        ? trainLiveIntel.nextRetiro?.service.id
        : trainLiveIntel.nextZarate?.service.id;

    return ALL_MITRE_TRAIN_SERVICES.filter(
      (s) => s.dayType === gridDayType && s.direction === gridDirection
    ).map((service) => {
      const stationTime = service.stops[activeStation.id] ?? null;
      const terminalTime =
        gridDirection === 'hacia_ballester'
          ? service.stops.villa_ballester ?? '—'
          : service.stops.zarate ?? service.stops.escobar ?? '—';
      const combo = getRetiroComboSuggestion(service);
      const hint = getServiceStartHourHint(service);
      const sMins = parseTrainMinutes(stationTime, hint);
      const effNow = nowDate.getHours() < 4 && hint >= 18 ? rawNow + 1440 : rawNow;
      const diffMins = isToday && sMins !== null ? sMins - effNow : null;
      return {
        service,
        stationTime,
        terminalTime,
        combo,
        diffMins,
        isInTransit: isToday && inTransitIds.has(service.id),
        isNext: isToday && nextId === service.id,
      };
    });
  }, [gridDayType, gridDirection, activeStation.id, nowDate, trainLiveIntel]);

  const setContainerHovering = (hovering: boolean) => {
    window.dispatchEvent(
      new CustomEvent('uppa-map-hover-controls', { detail: { hovering } })
    );
  };

  // Resumen compacto de cabecera (próximo tren en tu estación o tren en vía)
  const headlineMatch = trainLiveIntel.nextRetiro || trainLiveIntel.nextZarate;
  const liveDateTime = useMemo(() => formatLiveDateTimeParts(nowDate), [nowDate]);
  const lastSyncLabel = useMemo(() => {
    const mitreTs = mitreOfficialState?.notice?.fetchedAt || 0;
    const weatherTs = weather?.fetchedAt || 0;
    const latest = Math.max(lastSyncAtMs, mitreTs, weatherTs);
    if (!latest) return '24/7 c/10m';
    const d = new Date(latest);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `Act. ${hh}:${mm} · c/10m`;
  }, [lastSyncAtMs, mitreOfficialState?.notice?.fetchedAt, weather?.fetchedAt]);

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.section
          key="trenes-mitre-live-container"
          aria-label={`Estaciones de Trenes · Línea Mitre · ${activeStation.name}`}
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
          <div className="uppa-glass-ios rounded-2xl border-2 border-sky-400/55 shadow-[0_10px_28px_rgba(0,0,0,0.78)] p-2 sm:p-2.5 space-y-1.5 min-h-0 max-h-full flex flex-col">
            {/* Cabecera compacta de Estaciones de Trenes · Ubicación del usuario + próximo tren */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl border bg-sky-500 text-[#101114] border-sky-200/80 flex items-center justify-center shrink-0 shadow-sm">
                  <TrainFront className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap leading-none">
                    <h3 className="text-xs sm:text-sm font-black text-white tracking-tight">
                      Trenes Mitre
                    </h3>
                    <span className="text-[11px] font-bold text-[#FFF19A] truncate">
                      Est. {activeStation.shortName}
                    </span>
                    {activeStationDistanceKm !== null && (
                      <span className="text-[9.5px] font-mono text-sky-300 font-bold">
                        ({activeStationDistanceKm} km)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[#9299A5] font-medium mt-0.5 tabular-nums flex-wrap leading-none">
                    <span>{TRAIN_DAY_LABELS[trainLiveIntel.stationStatus.dayType].shortLabel}</span>
                    {headlineMatch && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-300 font-bold font-mono">
                          Tren N° {headlineMatch.service.trainNo}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#B7F36B] font-bold">
                          {headlineMatch.stationTime} hs ({formatMinutesDelta(headlineMatch.minutesUntil)})
                        </span>
                      </>
                    )}
                    {trainLiveIntel.nextRetiro?.combo.hasCombo &&
                      trainLiveIntel.nextRetiro.combo.retiroTime && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#FFF19A] font-bold">
                            Retiro {trainLiveIntel.nextRetiro.combo.retiroTime} hs
                          </span>
                        </>
                      )}
                  </div>
                </div>
              </div>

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
                className="w-7 h-7 rounded-lg bg-[#101114] hover:border-sky-400 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                title="Cerrar panel de trenes hasta volver a tocar Líneas"
                aria-label="Cerrar panel de trenes"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Día, Fecha y Hora en vivo de una sola mirada */}
            <div
              className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-[#101114]/75 border border-white/10 text-[10px] sm:text-[10.5px] tabular-nums shrink-0"
              title={liveDateTime.fullLabel}
            >
              <span className="flex items-center gap-1.5 text-white/95 font-bold min-w-0 truncate">
                <CalendarDays className="w-3 h-3 text-sky-300 shrink-0" />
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

            {/* Banner IA en vivo: Tren circulando ahora, llegada a tu estación, N° de tren, combinación a Retiro */}
            <div className={`rounded-xl border transition-colors flex flex-col min-h-0 flex-1 ${trainLiveIntel.borderToneClass}`}>
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  const next = !isAiDetailsOpen;
                  setIsAiDetailsOpen(next);
                  setContainerHovering(next);
                }}
                className="w-full px-2 py-1.5 flex items-center gap-1.5 overflow-hidden cursor-pointer group text-left shrink-0"
                title={`IA Trenes Mitre: ${trainLiveIntel.marqueeLine}`}
              >
                <span
                  className={`font-news-banner inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[9.5px] sm:text-[10px] font-black uppercase tracking-wider shrink-0 ${trainLiveIntel.badgeToneClass}`}
                >
                  <TrainFront className="w-3 h-3 shrink-0" />
                  <span>TRENES</span>
                  <span className="font-bold">· {trainLiveIntel.statusBadge}</span>
                </span>

                <div className="flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
                  <div className="animate-ai-micro-banner-slow font-news-banner text-[12px] sm:text-[13px] font-bold tracking-tight text-white/95 whitespace-nowrap">
                    <span className="inline-flex items-center shrink-0 pr-10">
                      <span>{trainLiveIntel.marqueeLine}</span>
                      <span className="mx-2 text-sky-400/70">///</span>
                    </span>
                    <span className="inline-flex items-center shrink-0 pr-10" aria-hidden="true">
                      <span>{trainLiveIntel.marqueeLine}</span>
                      <span className="mx-2 text-sky-400/70">///</span>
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

              <AnimatePresence>
                {isAiDetailsOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden border-t border-white/10 flex flex-col min-h-0 flex-1"
                  >
                    <div className="px-2 py-2 space-y-2 bg-[#101114]/90 rounded-b-xl max-h-[36dvh] sm:max-h-[44dvh] min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                      {/* 0. Información oficial ("i") extraída de Trenes Argentinos (argentina.gob.ar) */}
                      {trainLiveIntel.officialNotice?.hasNotice && (
                        <div
                          className={`p-2 rounded-lg border text-[10px] space-y-1 ${
                            trainLiveIntel.isInterruptedNow
                              ? 'bg-rose-500/15 border-rose-400/60 text-rose-100'
                              : 'bg-sky-500/12 border-sky-400/45 text-sky-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black uppercase tracking-wider text-[9.5px] flex items-center gap-1 text-[#FFF19A]">
                              <span>{trainLiveIntel.isInterruptedNow ? '⛔' : 'ℹ️'}</span>
                              <span>{trainLiveIntel.officialNotice.primaryTitle}</span>
                            </span>
                            <span className="text-[8.5px] font-mono text-white/70 shrink-0">
                              Oficial Mitre
                            </span>
                          </div>
                          {trainLiveIntel.officialNotice.primaryBody && (
                            <p className="text-[10px] leading-snug text-white/90">
                              {trainLiveIntel.officialNotice.primaryBody}
                            </p>
                          )}
                          {trainLiveIntel.isInterruptedNow && (
                            <p className="text-[9.5px] font-bold text-rose-200">
                              Animación de circulación en pausa
                              {trainLiveIntel.officialNotice.timeWindow
                                ? ` hasta las ${trainLiveIntel.officialNotice.timeWindow.endLabel} hs (luego se reactiva automáticamente).`
                                : ' hasta que se restablezca el servicio oficial.'}
                            </p>
                          )}
                        </div>
                      )}

                      {/* 1. Selector de Estación con detección GPS automática */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[9.5px]">
                          <span className="font-black text-sky-300 uppercase tracking-wider flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            <span>
                              {manualStationId
                                ? `Estación elegida: ${activeStation.name}`
                                : `Más cercana a tu GPS: ${activeStation.name}`}
                            </span>
                          </span>
                          {manualStationId && (
                            <button
                              type="button"
                              onClick={() => setManualStationId(null)}
                              className="text-[9.5px] font-bold text-[#FFF19A] hover:underline cursor-pointer"
                            >
                              Usar GPS ({nearestGpsStation.station.shortName})
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                          {TRAIN_STATIONS_ORDER_ASC.map((st) => {
                            const isSelected = st.id === activeStation.id;
                            const isGpsNearest = st.id === nearestGpsStation.station.id;
                            return (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => {
                                  playMicroSound('ui_tap');
                                  setManualStationId(st.id);
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[9.5px] font-extrabold border whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-sky-500 text-[#101114] border-sky-300'
                                    : isGpsNearest
                                    ? 'bg-[#202329] text-[#B7F36B] border-[#B7F36B]/50 hover:border-sky-400'
                                    : 'bg-[#181B20] text-[#9299A5] border-white/10 hover:text-white'
                                }`}
                              >
                                {isGpsNearest ? '📍 ' : ''}
                                {st.shortName}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 2. Dónde está el tren en este momento (en circulación sobre la traza) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[9.5px] font-black uppercase tracking-wider text-[#B7F36B]">
                          <span className="flex items-center gap-1">
                            <Compass className="w-3 h-3" />
                            <span>Dónde está el tren ahora ({trainLiveIntel.inTransit.length})</span>
                          </span>
                          <span className="font-mono text-[#9299A5]">
                            {nowDate.toLocaleTimeString('es-AR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            hs
                          </span>
                        </div>

                        {trainLiveIntel.isInterruptedNow ? (
                          <div className="p-2 rounded-lg bg-rose-500/12 border border-rose-400/45 text-[10px] text-rose-100 font-semibold">
                            ⛔ Servicio interrumpido informado oficialmente: circulación en pausa temporal
                            {trainLiveIntel.officialNotice?.timeWindow
                              ? ` (${trainLiveIntel.officialNotice.timeWindow.startLabel}–${trainLiveIntel.officialNotice.timeWindow.endLabel} hs). Se reactivará en automático al finalizar.`
                              : '.'}
                          </div>
                        ) : trainLiveIntel.inTransit.length > 0 ? (
                          <div className="space-y-1">
                            {trainLiveIntel.inTransit.map((tr) => (
                              <div
                                key={tr.service.id}
                                className="p-1.5 rounded-lg bg-[#181B20] border border-emerald-400/35 text-[10px] space-y-1"
                              >
                                <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                  <span className="font-black text-emerald-300 font-mono">
                                    🚆 Tren N° {tr.service.trainNo}{' '}
                                    <span className="text-white font-sans font-bold">
                                      (
                                      {tr.service.direction === 'hacia_zarate'
                                        ? '→ Zárate'
                                        : '→ V. Ballester / Retiro'}
                                      )
                                    </span>
                                  </span>
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold text-[9px]">
                                    {Math.round(tr.progress * 100)}% tramo
                                  </span>
                                </div>
                                <div className="text-white/90 font-semibold">
                                  Entre <strong className="text-[#FFF19A]">{tr.fromStation.shortName}</strong> ({tr.fromTime}) ➔{' '}
                                  <strong className="text-[#B7F36B]">{tr.toStation.shortName}</strong> ({tr.toTime})
                                </div>
                                <div className="w-full h-1 rounded-full bg-white/10 overflow-hidden">
                                  <div
                                    className="h-full bg-emerald-400 rounded-full"
                                    style={{ width: `${Math.max(8, Math.round(tr.progress * 100))}%` }}
                                  />
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[9.5px] text-[#9299A5] flex-wrap">
                                  <span>
                                    {tr.arrivalAtUserStation ? (
                                      <>
                                        Est. {activeStation.shortName}:{' '}
                                        <strong className="text-white font-mono">
                                          {tr.arrivalAtUserStation} hs
                                        </strong>
                                        {tr.minsToUserStation !== null && tr.minsToUserStation >= 0
                                          ? ` (${formatMinutesDelta(tr.minsToUserStation)})`
                                          : tr.minsToUserStation !== null
                                          ? ' (ya pasó)'
                                          : ''}
                                      </>
                                    ) : (
                                      `No para en ${activeStation.shortName}`
                                    )}
                                  </span>
                                  {tr.combo.hasCombo && tr.combo.retiroTime && (
                                    <span className="text-[#FFF19A] font-bold">
                                      <Repeat className="w-2.5 h-2.5 inline mr-0.5" />
                                      {tr.service.direction === 'hacia_ballester'
                                        ? `Comb. Retiro ${tr.combo.retiroTime} hs`
                                        : `Desde Retiro ${tr.combo.retiroTime} hs`}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-1.5 rounded-lg bg-[#181B20] border border-white/10 text-[10px] text-[#9299A5]">
                            En este instante no hay formaciones entre estaciones; consultá los próximos arribos abajo.
                          </div>
                        )}
                      </div>

                      {/* 3. Próximos trenes para tu estación + Combinación a Retiro */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {[
                          {
                            label: '→ Hacia V. Ballester / Retiro',
                            match: trainLiveIntel.nextRetiro,
                            accent: 'border-[#B7F36B]/40 text-[#B7F36B]',
                          },
                          {
                            label: '→ Hacia Escobar / Zárate',
                            match: trainLiveIntel.nextZarate,
                            accent: 'border-sky-400/40 text-sky-300',
                          },
                        ].map((card) => (
                          <div
                            key={card.label}
                            className={`p-1.5 rounded-lg bg-[#181B20] border ${card.accent} text-[10px] space-y-0.5`}
                          >
                            <div className="font-black text-[9.5px] uppercase">{card.label}</div>
                            {card.match ? (
                              <>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-mono font-black text-white">
                                    Tren N° {card.match.service.trainNo}
                                  </span>
                                  <span className="font-mono font-black text-[#FFF19A]">
                                    {card.match.stationTime} hs ({formatMinutesDelta(card.match.minutesUntil)})
                                  </span>
                                </div>
                                <div className="text-[9.5px] text-white/85">
                                  {card.match.combo.hasCombo
                                    ? card.match.service.direction === 'hacia_ballester'
                                      ? `Combina en V. Ballester (${card.match.combo.ballesterTime} hs) → Retiro ${card.match.combo.retiroTime} hs`
                                      : `Sale de Retiro ${card.match.combo.retiroTime} hs → V. Ballester ${card.match.combo.ballesterTime} hs`
                                    : card.match.combo.summary}
                                </div>
                              </>
                            ) : (
                              <div className="text-[#9299A5]">Sin parada programada en esta estación.</div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* 4. Grilla de Horarios completa (según estación seleccionada y sentido) */}
                      <div className="space-y-1.5 pt-0.5">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span className="text-[9.5px] font-black uppercase tracking-wider text-[#FFF19A] flex items-center gap-1">
                            <CalendarDays className="w-3 h-3" />
                            <span>Grilla de Horarios · {activeStation.shortName}</span>
                          </span>
                          <div className="flex items-center gap-1">
                            {(['lunes_viernes', 'sabados', 'domingos_feriados'] as TrainDayType[]).map(
                              (dt) => (
                                <button
                                  key={dt}
                                  type="button"
                                  onClick={() => setGridDayType(dt)}
                                  className={`px-1.5 py-0.5 rounded text-[8.5px] font-black cursor-pointer border ${
                                    gridDayType === dt
                                      ? 'bg-[#FFF19A] text-[#101114] border-[#FFF19A]'
                                      : 'bg-[#181B20] text-[#9299A5] border-white/10'
                                  }`}
                                >
                                  {TRAIN_DAY_LABELS[dt].shortLabel}
                                </button>
                              )
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-1">
                          <button
                            type="button"
                            onClick={() => setGridDirection('hacia_ballester')}
                            className={`py-1 px-2 rounded-lg text-[9.5px] font-black border cursor-pointer flex items-center justify-center gap-1 ${
                              gridDirection === 'hacia_ballester'
                                ? 'bg-[#B7F36B] text-[#101114] border-[#B7F36B]'
                                : 'bg-[#181B20] text-[#9299A5] border-white/10'
                            }`}
                          >
                            <ArrowRight className="w-3 h-3" />
                            <span>A V. Ballester / Retiro</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGridDirection('hacia_zarate')}
                            className={`py-1 px-2 rounded-lg text-[9.5px] font-black border cursor-pointer flex items-center justify-center gap-1 ${
                              gridDirection === 'hacia_zarate'
                                ? 'bg-sky-400 text-[#101114] border-sky-300'
                                : 'bg-[#181B20] text-[#9299A5] border-white/10'
                            }`}
                          >
                            <ArrowLeft className="w-3 h-3" />
                            <span>A Escobar / Zárate</span>
                          </button>
                        </div>

                        <div className="rounded-lg border border-white/10 overflow-hidden bg-[#181B20]">
                          <div className="grid grid-cols-4 gap-1 px-2 py-1 bg-[#202329] text-[8.5px] font-black uppercase text-[#9299A5] border-b border-white/10">
                            <span>Tren N°</span>
                            <span>{activeStation.shortName}</span>
                            <span>{gridDirection === 'hacia_ballester' ? 'V. Ballester' : 'Zárate'}</span>
                            <span>Retiro</span>
                          </div>
                          <div className="divide-y divide-white/5 max-h-32 overflow-y-auto">
                            {scheduleRows.map((row) => (
                              <div
                                key={row.service.id}
                                className={`grid grid-cols-4 gap-1 px-2 py-1 text-[9.5px] font-mono items-center ${
                                  row.isInTransit
                                    ? 'bg-emerald-500/15 text-emerald-200 font-black'
                                    : row.isNext
                                    ? 'bg-[#FFF19A]/15 text-[#FFF19A] font-black'
                                    : row.diffMins !== null && row.diffMins < -1
                                    ? 'text-[#9299A5]/60'
                                    : 'text-white/90'
                                }`}
                              >
                                <span className="flex items-center gap-1 truncate">
                                  <span>{row.service.trainNo}</span>
                                  {row.isInTransit && (
                                    <span className="px-1 rounded bg-emerald-500 text-[#101114] text-[7.5px] font-sans font-black">
                                      VÍA
                                    </span>
                                  )}
                                  {!row.isInTransit && row.isNext && (
                                    <span className="px-1 rounded bg-[#FFF19A] text-[#101114] text-[7.5px] font-sans font-black">
                                      PRÓX
                                    </span>
                                  )}
                                </span>
                                <span className="font-bold">{row.stationTime ?? '—'}</span>
                                <span>{row.terminalTime}</span>
                                <span className="text-[#FFF19A] truncate">
                                  {row.combo.hasCombo && row.combo.retiroTime
                                    ? row.combo.retiroTime
                                    : '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="pt-0.5 flex items-center justify-between gap-2">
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
                            onOpenTrainSection(activeStation.id);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-400 text-[#101114] font-black text-[10px] flex items-center gap-1 cursor-pointer hover:brightness-95"
                        >
                          <TrainFront className="w-3 h-3" />
                          <span>Abrir Servicio Inteligente Completo</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Botones fijos inferiores del contenedor de Estaciones de Trenes */}
            <div className="grid grid-cols-2 gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  const next = !isAiDetailsOpen;
                  setIsAiDetailsOpen(next);
                  setContainerHovering(next);
                }}
                title="Ver grilla de horarios, ubicación en vivo del tren y combinación a Retiro"
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl border-2 font-black text-[11px] flex items-center justify-between gap-1 active:scale-95 transition-all cursor-pointer shadow-sm bg-[#B7F36B] hover:brightness-95 text-[#101114] border-[#101114]"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {isAiDetailsOpen ? 'Ocultar Grilla' : 'Grilla & En Vivo'}
                  </span>
                </span>
                {headlineMatch && (
                  <span className="px-1.5 py-0.2 rounded bg-black/15 font-mono text-[9.5px] tabular-nums shrink-0">
                    {headlineMatch.stationTime}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  onOpenTrainSection(activeStation.id);
                }}
                title="Abrir Servicio Inteligente de Trenes (Línea Mitre)"
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl border-2 font-black text-[11px] flex items-center justify-between gap-1 active:scale-95 transition-all cursor-pointer shadow-sm bg-[#FFF19A] hover:brightness-95 text-[#101114] border-[#101114]"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <TrainFront className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Servicio Inteligente</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
};
