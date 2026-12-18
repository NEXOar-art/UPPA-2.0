import {
  AdListing,
  CorridorId,
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  MitreOfficialLiveState,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
} from '../types';
import { LINEA_228_STOPS } from '../data/linea228Stops';
import { ZARATE_LUJAN_STOPS, isZarateLujanEvent } from '../data/zarateLujanRoute';
import { ZARATE_ESCOBAR_STOPS, isZarateEscobarEvent } from '../data/zarateEscobarRoute';
import { LINEA_194_STOPS, isLinea194Event } from '../data/linea194Route';
import { LINEA_204_STOPS, isLinea204Event } from '../data/linea204Route';
import { LIMA_ZARATE_STOPS, isLimaZarateEvent } from '../data/limaZarateRoute';
import {
  TRAIN_STATIONS_ORDER_ASC,
  MITRE_FULL_ROUTE_STATIONS,
  findNextTrainForStation,
  formatMinutesDelta,
  getDefaultTrainDayType,
} from '../data/trenMitreData';
import { GAS_STATIONS_DATA, HOSPITALS_DATA } from '../data/poiCorredorData';
import { getExactDistanceKm, UserLocation } from './geolocation';
import { isMapEventExpired } from './eventExpiration';
import { computeColectoraTrafficStatus, isColectoraMapEvent } from './colectoraTraffic';
import { resolvePassengerCity } from './cityResolver';
import { getMessageTimestampMs } from '../services/realtimeFirebaseService';

const MONTHS_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

const WEEKDAYS_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const CORRIDOR_LABELS: Record<CorridorId, string> = {
  'zarate-campana': 'Línea 228 · Zárate ↔ Campana',
  'zarate-lujan': 'Línea 228 · Zárate ↔ Luján',
  'zarate-escobar': 'Línea 228 · Zárate ↔ Escobar',
  'linea-194': 'Línea 194 · Zárate ↔ Once',
  'linea-204': 'Línea 204 · Zárate ↔ Escobar',
  'lima-zarate': 'Colectivos · Lima ↔ Zárate',
};

function getEventCorridor(ev: {
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
}): CorridorId {
  if (isZarateLujanEvent(ev)) return 'zarate-lujan';
  if (isZarateEscobarEvent(ev)) return 'zarate-escobar';
  if (isLinea194Event(ev)) return 'linea-194';
  if (isLinea204Event(ev)) return 'linea-204';
  if (isLimaZarateEvent(ev)) return 'lima-zarate';
  return 'zarate-campana';
}

function chatBelongsToCorridor(msg: MensajeChatFirestore, corridor: CorridorId): boolean {
  const sala = msg.salaId || 'todos';
  const txt = (msg.texto || '').toLowerCase();
  if (txt.includes('[rotonda macdonald]') || txt.includes('rotonda')) return true;

  if (corridor === 'zarate-lujan') {
    return sala === 'zarate-lujan' || txt.includes('luján') || txt.includes('lujan');
  }
  if (corridor === 'zarate-escobar') {
    return sala === 'zarate-escobar' || txt.includes('escobar');
  }
  if (corridor === 'linea-194') {
    return sala === 'linea-194' || txt.includes('194') || txt.includes('once');
  }
  if (corridor === 'linea-204') {
    return sala === 'linea-204' || txt.includes('204');
  }
  if (corridor === 'lima-zarate') {
    return sala === 'lima-zarate' || txt.includes('lima');
  }

  // Corredor base Zárate ↔ Campana: descartar ruido exclusivo de otras líneas
  if (
    sala === 'zarate-lujan' ||
    sala === 'zarate-escobar' ||
    sala === 'linea-194' ||
    sala === 'linea-204' ||
    sala === 'lima-zarate'
  ) {
    return false;
  }
  return true;
}

function resolveStopsForCorridor(corridor: CorridorId) {
  switch (corridor) {
    case 'zarate-lujan':
      return ZARATE_LUJAN_STOPS;
    case 'zarate-escobar':
      return ZARATE_ESCOBAR_STOPS;
    case 'linea-194':
      return LINEA_194_STOPS;
    case 'linea-204':
      return LINEA_204_STOPS;
    case 'lima-zarate':
      return LIMA_ZARATE_STOPS;
    default:
      return LINEA_228_STOPS;
  }
}

export interface CcvProviderSnapshot {
  id: string;
  driverName: string;
  serviceCategory: 'auto' | 'moto' | 'delivery' | 'flete';
  vehicleModel: string;
  zone: string;
  ciudad: string;
  whatsapp: string;
  seats: number;
  safetyIndex: number;
  rating: number;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
}

export interface CcvComercioSnapshot {
  id: string;
  businessName: string;
  category: string;
  title: string;
  description: string;
  phone: string;
  zone: string;
  whatsappUrl?: string;
  linkUrl?: string;
  discountBadge?: string;
}

export interface CorridorRouteCatalogItem {
  corridorId: CorridorId;
  lineNumber: '228' | '194' | '204' | 'lima';
  title: string;
  localities: string[];
  stopsCount: number;
  recentSightings: Array<{
    direction: string;
    street: string;
    minutesAgo: number;
    speedKmH?: number;
  }>;
  recentIncidents: Array<{
    type: string;
    title: string;
    street: string;
    minutesAgo: number;
  }>;
}

export interface CcvContextBuildInput {
  now?: Date;
  userLocation: UserLocation | null;
  activeCorridor: CorridorId;
  gpsWeather: GpsWeatherData | null;
  events: MapEvent[];
  recentChatMessages: MensajeChatFirestore[];
  availableTaxis: TaxiListing[];
  viajesProgramados: ViajeProgramadoFirestore[];
  activeRequests: SolicitudTransporteFirestore[];
  mitreOfficialState: MitreOfficialLiveState | null;
  ads?: AdListing[];
  userSummary: {
    name: string;
    phone?: string;
    roleLabel: string;
    isPasajero: boolean;
    isViajante: boolean;
    isDriver: boolean;
    hasActiveRideLock: boolean;
    activeRideLockMessage?: string;
  };
}

export function buildCcvPlatformContext(input: CcvContextBuildInput) {
  const now = input.now || new Date();
  const nowMs = now.getTime();
  const dayName = WEEKDAYS_ES[now.getDay()] || 'Hoy';
  const dayNum = now.getDate();
  const monthName = MONTHS_ES[now.getMonth()] || '';
  const year = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');

  const resolvedCity = resolvePassengerCity(input.userLocation) || 'Campana / Zárate';
  const hasRealGps = Boolean(input.userLocation && !input.userLocation.isSimulated);
  const uLat = input.userLocation?.lat ?? -34.165;
  const uLng = input.userLocation?.lng ?? -58.96;

  // Parada más cercana del corredor activo
  const corridorStops = resolveStopsForCorridor(input.activeCorridor);
  let nearestStop: { name: string; zone: string; distMeters: number; walkMin: number } | null = null;
  for (const st of corridorStops) {
    const distKm = getExactDistanceKm(uLat, uLng, st.lat, st.lng);
    const distMeters = Math.round(distKm * 1000);
    if (!nearestStop || distMeters < nearestStop.distMeters) {
      nearestStop = {
        name: st.name,
        zone: st.zone || resolvedCity,
        distMeters,
        walkMin: Math.max(1, Math.round((distKm / 4.5) * 60)),
      };
    }
  }

  // Eventos segmentados únicamente para la ubicación/corredor actual
  const activeCorridorEvents = input.events
    .filter((ev) => !isMapEventExpired(ev, nowMs))
    .filter(
      (ev) => getEventCorridor(ev) === input.activeCorridor || isColectoraMapEvent(ev)
    );

  const recentBusSightings = activeCorridorEvents
    .filter((ev) => ev.type === 'bus_location')
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 5)
    .map((ev) => ({
      direction: ev.direction || ev.sentido || '',
      street: ev.streetAddress || ev.description || '',
      minutesAgo: Math.max(0, Math.round((nowMs - (ev.createdAtMs || nowMs)) / 60000)),
      speedKmH: ev.velocidadKmH,
    }));

  const incidentEvents = activeCorridorEvents
    .filter((ev) => ev.type !== 'bus_location')
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 6)
    .map((ev) => ({
      type: ev.type,
      title: ev.title,
      street: ev.streetAddress || ev.description || '',
      minutesAgo: Math.max(0, Math.round((nowMs - (ev.createdAtMs || nowMs)) / 60000)),
    }));

  const rotondaStatus = computeColectoraTrafficStatus(input.events, input.recentChatMessages, nowMs);

  // Mensajes de chat segmentados estrictamente al corredor/ubicación del usuario (últimos 45 min)
  const chatWindowMs = 45 * 60 * 1000;
  const segmentedChatMessages = input.recentChatMessages
    .filter((m) => {
      const ts = getMessageTimestampMs(m);
      return !ts || nowMs - ts <= chatWindowMs;
    })
    .filter((m) => chatBelongsToCorridor(m, input.activeCorridor))
    .slice(-10)
    .map((m) => {
      const ts = getMessageTimestampMs(m);
      return {
        author: m.nombreUsuario || 'Vecino',
        role: m.rol || 'pasajero',
        text: String(m.texto || '').slice(0, 180),
        minutesAgo: ts ? Math.max(0, Math.round((nowMs - ts) / 60000)) : 0,
      };
    });

  // Estación de Tren Mitre más cercana + próximos horarios en ambos sentidos
  let nearestStation = MITRE_FULL_ROUTE_STATIONS[2]; // Campana por defecto
  let bestStationDistKm = Number.POSITIVE_INFINITY;
  for (const st of MITRE_FULL_ROUTE_STATIONS) {
    if (!TRAIN_STATIONS_ORDER_ASC.some((s) => s.id === st.id)) continue;
    const d = getExactDistanceKm(uLat, uLng, st.lat, st.lng);
    if (d < bestStationDistKm) {
      bestStationDistKm = d;
      nearestStation = st;
    }
  }

  const todayDayType = getDefaultTrainDayType(now);
  const trainTargets = ['campana', 'zarate', nearestStation.id].filter(
    (id, idx, arr) => arr.indexOf(id) === idx
  );
  const trainSchedulesSummary = trainTargets.map((stationId) => {
    const stMeta = TRAIN_STATIONS_ORDER_ASC.find((s) => s.id === stationId);
    const nextBallester = findNextTrainForStation(todayDayType, 'hacia_ballester', stationId, now);
    const nextZarate = findNextTrainForStation(todayDayType, 'hacia_zarate', stationId, now);
    return {
      stationId,
      stationName: stMeta?.name || stationId,
      haciaRetiroYBallester: nextBallester
        ? {
            trainNo: nextBallester.service.trainNo,
            departureTime: nextBallester.stationTime,
            inLabel: formatMinutesDelta(nextBallester.minutesUntil),
            retiroCombo: nextBallester.combo.summary,
          }
        : null,
      haciaZarate: nextZarate
        ? {
            trainNo: nextZarate.service.trainNo,
            departureTime: nextZarate.stationTime,
            inLabel: formatMinutesDelta(nextZarate.minutesUntil),
            fromRetiro: nextZarate.combo.hasCombo ? nextZarate.combo.summary : null,
          }
        : null,
    };
  });

  // Prestadores activos categorizados (sin mezclar Delivery/Flete con Auto/Moto)
  const activeProviders: CcvProviderSnapshot[] = input.availableTaxis
    .filter((t) => t.status === 'active' && (!t.endsAt || t.endsAt > nowMs))
    .map((t) => {
      const cat: CcvProviderSnapshot['serviceCategory'] =
        t.esFlete || t.serviceType === 'flete'
          ? 'flete'
          : t.bolsoDelivery || t.serviceType === 'delivery'
          ? 'delivery'
          : t.serviceType === 'moto' || t.vehicleType === 'moto'
          ? 'moto'
          : 'auto';
      return {
        id: t.id,
        driverName: t.driverName,
        serviceCategory: cat,
        vehicleModel: t.vehicleModel || t.tipoVehiculoFlete || cat,
        zone: t.zone || t.ciudad || 'Zárate ↔ Campana',
        ciudad: t.ciudad || t.zone || resolvedCity,
        whatsapp: t.whatsapp,
        seats: typeof t.asientos === 'number' ? t.asientos : cat === 'moto' ? 1 : 4,
        safetyIndex: typeof t.indiceSeguridad === 'number' ? t.indiceSeguridad : 80,
        rating: typeof t.rating === 'number' ? t.rating : 5,
        tipoVehiculoFlete: t.tipoVehiculoFlete,
        tiposCargaFlete: t.tiposCargaFlete,
        serviciosAdicionalesFlete: t.serviciosAdicionalesFlete,
      };
    });

  const countsByCategory = {
    auto: activeProviders.filter((p) => p.serviceCategory === 'auto').length,
    moto: activeProviders.filter((p) => p.serviceCategory === 'moto').length,
    delivery: activeProviders.filter((p) => p.serviceCategory === 'delivery').length,
    flete: activeProviders.filter((p) => p.serviceCategory === 'flete').length,
  };

  // Clima y recomendaciones concretas de resguardo
  const weather = input.gpsWeather;
  const isWeatherAlert = Boolean(
    weather && (weather.isRaining || weather.willRainSoon || weather.isHighRainRisk)
  );
  const shelterPlaces = [
    nearestStation?.name,
    'Estación de Trenes de Campana (andén techado)',
    'Terminal / Estación de Zárate',
    'Rotonda McDonald\'s Colectora Panamericana (parador comercial)',
  ].filter(Boolean);

  // Catálogo determinístico completo de corredores de colectivos y reportes vigentes por línea
  const allNonExpiredEvents = input.events.filter((ev) => !isMapEventExpired(ev, nowMs));
  const corridorMetaSpecs: Array<{
    corridorId: CorridorId;
    lineNumber: '228' | '194' | '204' | 'lima';
    localities: string[];
  }> = [
    {
      corridorId: 'zarate-campana',
      lineNumber: '228',
      localities: ['zarate', 'campana', 'ariel del plata', 'malvinas', 'colectora'],
    },
    {
      corridorId: 'zarate-lujan',
      lineNumber: '228',
      localities: ['zarate', 'campana', 'lujan', 'capilla', 'ruta 6'],
    },
    {
      corridorId: 'zarate-escobar',
      lineNumber: '228',
      localities: ['zarate', 'campana', 'escobar', 'maschwitz', 'otamendi', 'rio lujan'],
    },
    {
      corridorId: 'linea-194',
      lineNumber: '194',
      localities: ['zarate', 'campana', 'escobar', 'once', 'palermo', 'puente saavedra', 'panamericana'],
    },
    {
      corridorId: 'linea-204',
      lineNumber: '204',
      localities: ['zarate', 'campana', 'escobar', 'garin', 'pacheco'],
    },
    {
      corridorId: 'lima-zarate',
      lineNumber: 'lima',
      localities: ['lima', 'zarate', 'atuche'],
    },
  ];

  const allCorridorCatalog: CorridorRouteCatalogItem[] = corridorMetaSpecs.map((spec) => {
    const corrEvs = allNonExpiredEvents.filter((ev) => getEventCorridor(ev) === spec.corridorId);
    return {
      corridorId: spec.corridorId,
      lineNumber: spec.lineNumber,
      title: CORRIDOR_LABELS[spec.corridorId],
      localities: spec.localities,
      stopsCount: resolveStopsForCorridor(spec.corridorId).length,
      recentSightings: corrEvs
        .filter((ev) => ev.type === 'bus_location')
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
        .slice(0, 4)
        .map((ev) => ({
          direction: ev.direction || ev.sentido || '',
          street: ev.streetAddress || ev.description || '',
          minutesAgo: Math.max(0, Math.round((nowMs - (ev.createdAtMs || nowMs)) / 60000)),
          speedKmH: ev.velocidadKmH,
        })),
      recentIncidents: corrEvs
        .filter((ev) => ev.type !== 'bus_location')
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
        .slice(0, 4)
        .map((ev) => ({
          type: ev.type,
          title: ev.title,
          street: ev.streetAddress || ev.description || '',
          minutesAgo: Math.max(0, Math.round((nowMs - (ev.createdAtMs || nowMs)) / 60000)),
        })),
    };
  });

  // Directorio comercial activo (solo comercios públicos habilitados, sin información privada)
  const cityLower = resolvedCity.toLowerCase();
  const activeComercios: CcvComercioSnapshot[] = (input.ads || [])
    .filter((ad) => ad.isActive)
    .sort((a, b) => {
      const aMatch = a.zone.toLowerCase().includes(cityLower) ? 0 : 1;
      const bMatch = b.zone.toLowerCase().includes(cityLower) ? 0 : 1;
      return aMatch - bMatch;
    })
    .map((ad) => ({
      id: ad.id,
      businessName: ad.businessName,
      category: ad.category,
      title: ad.title,
      description: ad.description,
      phone: ad.phone,
      zone: ad.zone,
      whatsappUrl: ad.whatsappUrl,
      linkUrl: ad.linkUrl,
      discountBadge: ad.discountBadge,
    }));

  // Hospital / guardia y estación de servicio más cercana para resguardo o emergencia
  const nearestHospital = HOSPITALS_DATA.map((h) => ({
    name: h.name,
    address: h.address,
    zone: h.zone,
    distKm: Number(getExactDistanceKm(uLat, uLng, h.lat, h.lng).toFixed(1)),
  })).sort((a, b) => a.distKm - b.distKm)[0] || null;

  const nearestGasStation = GAS_STATIONS_DATA.map((g) => ({
    name: g.name,
    address: g.address,
    zone: g.zone,
    distKm: Number(getExactDistanceKm(uLat, uLng, g.lat, g.lng).toFixed(1)),
  })).sort((a, b) => a.distKm - b.distKm)[0] || null;

  // Viajes compartidos abiertos
  const sharedDestinations = Array.from(
    new Set([
      ...input.viajesProgramados
        .filter((v) => v.estado === 'activo' && v.destino)
        .map((v) => v.destino),
      ...input.activeRequests
        .filter((r) => r.estado === 'pendiente' && r.viajeCompartido && r.destino)
        .map((r) => r.destino),
    ])
  ).slice(0, 6);

  return {
    snapshot: {
      dateTime: {
        dayName,
        day: dayNum,
        month: monthName,
        year,
        timeStr: `${hh}:${min} hs`,
        fullLabel: `${dayName} ${dayNum} de ${monthName} de ${year} · ${hh}:${min} hs`,
        updatedAtMs: nowMs,
      },
      user: input.userSummary,
      location: {
        hasRealGps,
        address: input.userLocation?.address || resolvedCity,
        city: resolvedCity,
        activeCorridor: input.activeCorridor,
        corridorTitle: CORRIDOR_LABELS[input.activeCorridor],
        nearestStop,
        nearestTrainStation: {
          id: nearestStation.id,
          name: nearestStation.name,
          distKm: Number(bestStationDistKm.toFixed(1)),
        },
        nearestHospital,
        nearestGasStation,
      },
      weather: weather
        ? {
            temperatureC: weather.temperatureC,
            apparentTemperatureC: weather.apparentTemperatureC,
            conditionLabel: weather.conditionLabel,
            rainProbability: weather.rainProbability,
            isRaining: weather.isRaining,
            willRainSoon: weather.willRainSoon,
            isHighRainRisk: weather.isHighRainRisk,
            windSpeedKmh: weather.windSpeedKmh,
            visibilityKm: weather.visibilityKm,
            isWeatherAlert,
            shelterSuggestions: isWeatherAlert ? shelterPlaces : [],
          }
        : null,
      corridorStatus: {
        rotondaStage: rotondaStatus.label,
        rotondaSummary: rotondaStatus.summary,
        recentBusSightings,
        incidentEvents,
        segmentedChatMessages,
      },
      allCorridorCatalog,
      trainMitre: {
        dayType: todayDayType,
        officialNotice: input.mitreOfficialState?.notice?.hasNotice
          ? {
              title: input.mitreOfficialState.notice.primaryTitle,
              body: input.mitreOfficialState.notice.primaryBody,
              isInterruptedNow: Boolean(input.mitreOfficialState.isServiceInterruptedNow),
              pauseReasonLabel: input.mitreOfficialState.pauseReasonLabel || null,
            }
          : null,
        isServiceInterruptedNow: Boolean(input.mitreOfficialState?.isServiceInterruptedNow),
        pauseReasonLabel: input.mitreOfficialState?.pauseReasonLabel || null,
        upcomingByStation: trainSchedulesSummary,
      },
      providers: {
        counts: countsByCategory,
        list: activeProviders,
      },
      comercios: activeComercios,
      sharedRides: {
        activeViajantesCount: input.viajesProgramados.filter((v) => v.estado === 'activo').length,
        openSharedRequestsCount: input.activeRequests.filter(
          (r) => r.estado === 'pendiente' && r.viajeCompartido
        ).length,
        sharedDestinations,
      },
    },
    activeProviders,
    activeComercios,
    nearestStop,
    nearestStation,
    resolvedCity,
  };
}

export type UppaKnowledgeContext = ReturnType<typeof buildCcvPlatformContext>;
