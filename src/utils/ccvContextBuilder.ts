import {
  AdListing,
  CalificacionChoferFirestore,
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
import { ZARATE_LUJAN_STOPS } from '../data/zarateLujanRoute';
import { ZARATE_ESCOBAR_STOPS } from '../data/zarateEscobarRoute';
import { LINEA_194_STOPS } from '../data/linea194Route';
import { LINEA_204_STOPS } from '../data/linea204Route';
import { LIMA_ZARATE_STOPS } from '../data/limaZarateRoute';
import {
  TRAIN_STATIONS_ORDER_ASC,
  MITRE_FULL_ROUTE_STATIONS,
  findNextTrainForStation,
  formatMinutesDelta,
  getDefaultTrainDayType,
  getMitreGridOverview,
} from '../data/trenMitreData';
import { GAS_STATIONS_DATA, HOSPITALS_DATA } from '../data/poiCorredorData';
import { getExactDistanceKm, UserLocation } from './geolocation';
import { isMapEventExpired } from './eventExpiration';
import { computeColectoraTrafficStatus } from './colectoraTraffic';
import {
  eventAppliesToCorridor,
  isGlobalAllLinesMapEvent,
  resolveStrictEventCorridor,
} from './eventSegmentation';
import {
  ACCIDENT_AND_SAFETY_EVENT_REGEX,
  DELAY_AND_UNIT_FAILURE_REGEX,
  extractAnalyzableChatText,
  FORCE_MAJEURE_AND_DISRUPTION_REGEX,
} from './chatTextAnalysisGuard';
import { resolvePassengerCity } from './cityResolver';
import {
  computeDriverAverageRating,
  getMessageTimestampMs,
} from '../services/realtimeFirebaseService';
import {
  filterTrafficAlertsForCorridor,
  TrafficNewsAlertItem,
  TrafficNewsHeadlineItem,
  TrafficNewsSourceId,
} from '../services/trafficNewsService';
import {
  analyzeLiveCommunityChat,
  LiveSentimentTone,
} from './sentiment';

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

function normalizeChatTextForSeg(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isChatIncidentOrNewsText(txtNorm: string): boolean {
  if (!txtNorm) return false;
  return (
    FORCE_MAJEURE_AND_DISRUPTION_REGEX.test(txtNorm) ||
    ACCIDENT_AND_SAFETY_EVENT_REGEX.test(txtNorm) ||
    DELAY_AND_UNIT_FAILURE_REGEX.test(txtNorm) ||
    /\b(calzada|semaforo|obra\w*|reten\w*|control policial|operativo)\b/.test(txtNorm)
  );
}

function resolveChatDirectionHint(
  sala: string,
  txtNorm: string
): 'campana_a_zarate' | 'zarate_a_campana' | null {
  if (
    sala === 'campana-zarate' ||
    /\b(malvinas a zarate|campana a zarate|hacia zarate|a zarate|sentido zarate)\b/.test(txtNorm)
  ) {
    return 'campana_a_zarate';
  }
  if (
    sala === 'zarate-campana' ||
    /\b(zarate a campana|zarate a malvinas|hacia campana|a campana|sentido campana)\b/.test(txtNorm)
  ) {
    return 'zarate_a_campana';
  }
  return null;
}

/**
 * Segmentación estricta de chats por línea/corredor:
 * - Si un mensaje fue enviado en una sala específica de línea (ej. 'linea-204', 'linea-194', 'campana-zarate', etc.),
 *   pertenece EXCLUSIVAMENTE a ese corredor y nunca se filtra a otra línea aunque mencione la rotonda u otra localidad.
 * - Si proviene de 'todos' o 'general', se asigna solo a las líneas explícitamente mencionadas en el texto.
 */
function chatBelongsToCorridor(msg: MensajeChatFirestore, corridor: CorridorId): boolean {
  const sala = (msg.salaId || 'todos').trim().toLowerCase();

  if (sala === 'campana-zarate' || sala === 'zarate-campana') {
    return corridor === 'zarate-campana';
  }
  if (sala === 'zarate-lujan') return corridor === 'zarate-lujan';
  if (sala === 'zarate-escobar') return corridor === 'zarate-escobar';
  if (sala === 'linea-194') return corridor === 'linea-194';
  if (sala === 'linea-204') return corridor === 'linea-204';
  if (sala === 'lima-zarate') return corridor === 'lima-zarate';

  // Salas abiertas ('todos', 'general', o sin sala): clasificar estrictamente por texto real escrito
  const txtNorm = normalizeChatTextForSeg(extractAnalyzableChatText(msg));
  if (!txtNorm) return false;

  const matchedCorridors = new Set<CorridorId>();
  if (/\b(204|linea 204)\b/.test(txtNorm)) matchedCorridors.add('linea-204');
  if (/\b(194|linea 194|once|plaza miserere|puente saavedra|palermo)\b/.test(txtNorm)) {
    matchedCorridors.add('linea-194');
  }
  if (/\b(lima|atuche)\b/.test(txtNorm)) matchedCorridors.add('lima-zarate');
  if (/\b(lujan|open door|cardales)\b/.test(txtNorm)) matchedCorridors.add('zarate-lujan');
  if (/\b(escobar|maschwitz|otamendi|rio lujan)\b/.test(txtNorm) && !/\b(194|204)\b/.test(txtNorm)) {
    matchedCorridors.add('zarate-escobar');
  }
  if (
    /\b(228|linea 228|malvinas|ariel del plata|dallas|campana a zarate|zarate a campana|malvinas a zarate|colectora)\b/.test(
      txtNorm
    )
  ) {
    matchedCorridors.add('zarate-campana');
  }

  // Si el mensaje en sala abierta identificó al menos una línea concreta, NO contaminar otras líneas
  if (matchedCorridors.size > 0) {
    return matchedCorridors.has(corridor);
  }

  // Alertas genéricas de Rotonda McDonald sin mención de otra línea aplican solo al corredor troncal Zárate ↔ Campana
  if (txtNorm.includes('rotonda') && corridor === 'zarate-campana') {
    return true;
  }

  return false;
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
  ratingCount: number;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
}

export interface CcvRankingEntrySnapshot {
  driverName: string;
  avgScore: number;
  votesCount: number;
  latestComment?: string;
  latestScore: number;
  serviceCategory?: 'auto' | 'moto' | 'delivery' | 'flete';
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
  flyerUrl?: string;
}

export interface CcvSegmentedChatMessage {
  id: string;
  salaId: string;
  author: string;
  role: string;
  text: string;
  minutesAgo: number;
  isIncidentOrNews: boolean;
  directionHint?: 'campana_a_zarate' | 'zarate_a_campana' | null;
}

export interface CcvCorridorSentimentSummary {
  hasRealData: boolean;
  tone: LiveSentimentTone;
  statusShortLabel: string;
  score: number | null;
  evaluatedIncidentMessages: number;
  activeIncidentEvents: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  estimatedDelayMinutes: number | null;
}

export interface CorridorRouteCatalogItem {
  corridorId: CorridorId;
  lineNumber: '228' | '194' | '204' | 'lima';
  title: string;
  localities: string[];
  stopsCount: number;
  nearestStop: {
    name: string;
    zone: string;
    distMeters: number;
    walkMin: number;
    stopsWithin1Km: number;
  } | null;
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
  recentChatMessages: CcvSegmentedChatMessage[];
  trafficIncidentChats: CcvSegmentedChatMessage[];
  sentimentSummary: CcvCorridorSentimentSummary;
}

export interface CcvSharedRequestSummary {
  id: string;
  passengerName: string;
  origin: string;
  destination: string;
  date?: string;
  time?: string;
  isBetweenViajantes: boolean;
  isWorkTrip: boolean;
  companyDestination: string | null;
  hasLinkedViajante: boolean;
  linkedViajanteName: string | null;
}

export interface CcvScheduledTripSummary {
  id: string;
  viajanteName: string;
  origin: string;
  destination: string;
  date: string;
  time: string;
  dayOfWeek: string;
  isSharedEnabled: boolean;
  isBackgroundPublished: boolean;
  isWorkTrip: boolean;
  companyDestination: string | null;
  hasPendingProposal: boolean;
  linkedPassengerName: string | null;
  notes?: string;
}

export interface CcvWorkTripSummary {
  source: 'solicitud' | 'programado';
  userName: string;
  origin: string;
  destination: string;
  company: string | null;
  scheduleLabel: string;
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
  externalTrafficAlerts?: TrafficNewsAlertItem[];
  externalNewsHeadlines?: Partial<Record<TrafficNewsSourceId, TrafficNewsHeadlineItem[]>>;
  ads?: AdListing[];
  calificaciones?: CalificacionChoferFirestore[];
  connectedUsersCount?: number;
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

  // Eventos segmentados estrictamente para la ubicación/corredor actual + alertas globales
  const activeCorridorEvents = input.events
    .filter((ev) => !isMapEventExpired(ev, nowMs))
    .filter((ev) => eventAppliesToCorridor(ev, input.activeCorridor));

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

  // Mensajes de chat segmentados estrictamente al corredor/ubicación del usuario (últimos 45 min · SOLO texto escrito, ignora fotos)
  const chatWindowMs = 45 * 60 * 1000;
  const recentValidChats = input.recentChatMessages
    .map((m) => ({ msg: m, analyzableText: extractAnalyzableChatText(m) }))
    .filter(({ msg, analyzableText }) => {
      if (!analyzableText) return false;
      const ts = getMessageTimestampMs(msg);
      return !ts || nowMs - ts <= chatWindowMs;
    })
    .map(({ msg, analyzableText }) => ({ ...msg, texto: analyzableText }));

  const toSegmentedChatItem = (m: MensajeChatFirestore): CcvSegmentedChatMessage => {
    const ts = getMessageTimestampMs(m);
    const cleanText = extractAnalyzableChatText(m).slice(0, 220);
    const txtNorm = normalizeChatTextForSeg(cleanText);
    const sala = (m.salaId || 'todos').trim().toLowerCase();
    return {
      id: m.id,
      salaId: sala,
      author: m.nombreUsuario || 'Vecino',
      role: m.rol || 'pasajero',
      text: cleanText,
      minutesAgo: ts ? Math.max(0, Math.round((nowMs - ts) / 60000)) : 0,
      isIncidentOrNews: isChatIncidentOrNewsText(txtNorm),
      directionHint: resolveChatDirectionHint(sala, txtNorm),
    };
  };

  const buildCorridorSentimentSummary = (
    corridorRawChats: MensajeChatFirestore[],
    corridorIncidentEvents: MapEvent[],
    corridorId: CorridorId
  ): CcvCorridorSentimentSummary => {
    const strictIncidentChats = corridorRawChats.filter((m) =>
      isChatIncidentOrNewsText(normalizeChatTextForSeg(m.texto || ''))
    );
    const report = analyzeLiveCommunityChat(
      strictIncidentChats,
      corridorIncidentEvents,
      nowMs,
      corridorId
    );
    return {
      hasRealData: report.hasRealData,
      tone: report.tone,
      statusShortLabel: report.statusShortLabel,
      score: report.score,
      evaluatedIncidentMessages: strictIncidentChats.length,
      activeIncidentEvents: corridorIncidentEvents.length,
      positiveCount: report.positiveCount,
      negativeCount: report.negativeCount,
      neutralCount: report.neutralCount,
      estimatedDelayMinutes: report.estimatedDelayMinutes,
    };
  };

  const activeCorridorRawChats = recentValidChats.filter((m) =>
    chatBelongsToCorridor(m, input.activeCorridor)
  );
  const segmentedChatMessages: CcvSegmentedChatMessage[] = activeCorridorRawChats
    .slice(-10)
    .map(toSegmentedChatItem);
  const trafficIncidentChats: CcvSegmentedChatMessage[] = segmentedChatMessages.filter(
    (m) => m.isIncidentOrNews
  );
  const activeCorridorIncidentRawEvents = activeCorridorEvents.filter(
    (ev) => ev.type !== 'bus_location'
  );
  const activeCorridorSentimentSummary = buildCorridorSentimentSummary(
    activeCorridorRawChats,
    activeCorridorIncidentRawEvents,
    input.activeCorridor
  );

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
  const mitreGridOverview = getMitreGridOverview(now);
  const isMitreInterruptedNow = Boolean(input.mitreOfficialState?.isServiceInterruptedNow);

  // Prestadores activos categorizados (sin mezclar Delivery/Flete con Auto/Moto) + promedio real
  const calificacionesList = input.calificaciones || [];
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
      const avgStats = computeDriverAverageRating(calificacionesList, {
        id: t.id,
        userId: t.userId,
        driverId: t.userId,
        driverName: t.driverName,
      });
      const resolvedRating =
        avgStats.count > 0 ? avgStats.average : typeof t.rating === 'number' ? t.rating : 5;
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
        rating: resolvedRating,
        ratingCount: avgStats.count,
        tipoVehiculoFlete: t.tipoVehiculoFlete,
        tiposCargaFlete: t.tiposCargaFlete,
        serviciosAdicionalesFlete: t.serviciosAdicionalesFlete,
      };
    });

  const topActiveProviders = [...activeProviders].sort((a, b) => {
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.ratingCount !== a.ratingCount) return b.ratingCount - a.ratingCount;
    return b.safetyIndex - a.safetyIndex;
  });

  // Mapa de categoría por conductor (para filtrar ranking de 3h según rol/categoría solicitada)
  const driverCategoryLookup = new Map<string, 'auto' | 'moto' | 'delivery' | 'flete'>();
  for (const t of input.availableTaxis) {
    const cat: 'auto' | 'moto' | 'delivery' | 'flete' =
      t.esFlete || t.serviceType === 'flete'
        ? 'flete'
        : t.bolsoDelivery || t.serviceType === 'delivery'
        ? 'delivery'
        : t.serviceType === 'moto' || t.vehicleType === 'moto'
        ? 'moto'
        : 'auto';
    if (t.id) driverCategoryLookup.set(t.id.trim().toLowerCase(), cat);
    if (t.userId) driverCategoryLookup.set(t.userId.trim().toLowerCase(), cat);
    if (t.driverName) driverCategoryLookup.set(t.driverName.trim().toLowerCase(), cat);
  }

  // Ranking real de las últimas 3 horas (misma ventana que RankingPrestadoresDropdown)
  const RANKING_3H_MS = 3 * 60 * 60 * 1000;
  const recent3hGrouped = new Map<
    string,
    {
      driverName: string;
      sum: number;
      count: number;
      latestComment?: string;
      latestScore: number;
      latestTimestamp: number;
      serviceCategory?: 'auto' | 'moto' | 'delivery' | 'flete';
    }
  >();
  for (const cal of calificacionesList) {
    if (!cal || typeof cal.puntuacion !== 'number' || nowMs - cal.timestamp > RANKING_3H_MS) {
      continue;
    }
    const idKey = (cal.driverId || '').trim().toLowerCase();
    const nameKey = (cal.driverName || '').trim().toLowerCase();
    const key = idKey || nameKey;
    if (!key) continue;
    const resolvedCat =
      (idKey ? driverCategoryLookup.get(idKey) : undefined) ||
      (nameKey ? driverCategoryLookup.get(nameKey) : undefined) ||
      (cal.rolCalificador === 'viajante' ? 'auto' : undefined);
    const prev = recent3hGrouped.get(key);
    if (!prev) {
      recent3hGrouped.set(key, {
        driverName: cal.driverName || 'Prestador UPPA',
        sum: cal.puntuacion,
        count: 1,
        latestComment: cal.comentario || undefined,
        latestScore: cal.puntuacion,
        latestTimestamp: cal.timestamp,
        serviceCategory: resolvedCat,
      });
    } else {
      prev.sum += cal.puntuacion;
      prev.count += 1;
      if (!prev.serviceCategory && resolvedCat) prev.serviceCategory = resolvedCat;
      if (cal.timestamp > prev.latestTimestamp) {
        prev.latestTimestamp = cal.timestamp;
        prev.latestScore = cal.puntuacion;
        if (cal.comentario) prev.latestComment = cal.comentario;
      }
    }
  }
  const top3HoursRanking: CcvRankingEntrySnapshot[] = Array.from(recent3hGrouped.values())
    .sort((a, b) => {
      const avgA = a.sum / a.count;
      const avgB = b.sum / b.count;
      if (avgB !== avgA) return avgB - avgA;
      if (b.count !== a.count) return b.count - a.count;
      return b.latestTimestamp - a.latestTimestamp;
    })
    .slice(0, 5)
    .map((entry) => ({
      driverName: entry.driverName,
      avgScore: Math.round((entry.sum / entry.count) * 10) / 10,
      votesCount: entry.count,
      latestComment: entry.latestComment,
      latestScore: entry.latestScore,
      serviceCategory: entry.serviceCategory,
    }));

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
    const corrEvs = allNonExpiredEvents.filter((ev) =>
      eventAppliesToCorridor(ev, spec.corridorId)
    );
    const corrRawChats = recentValidChats.filter((m) =>
      chatBelongsToCorridor(m, spec.corridorId)
    );
    const corrChats = corrRawChats.slice(-8).map(toSegmentedChatItem);
    const corrTrafficIncidentChats = corrChats.filter((m) => m.isIncidentOrNews);
    const corrIncidentRawEvs = corrEvs.filter((ev) => ev.type !== 'bus_location');
    const corrStops = resolveStopsForCorridor(spec.corridorId);
    let corrNearestStop: CorridorRouteCatalogItem['nearestStop'] = null;
    let stopsWithin1Km = 0;
    for (const st of corrStops) {
      const distKm = getExactDistanceKm(uLat, uLng, st.lat, st.lng);
      const distMeters = Math.round(distKm * 1000);
      if (distMeters <= 1000) stopsWithin1Km++;
      if (!corrNearestStop || distMeters < corrNearestStop.distMeters) {
        corrNearestStop = {
          name: st.name,
          zone: st.zone || resolvedCity,
          distMeters,
          walkMin: Math.max(1, Math.round((distKm / 4.5) * 60)),
          stopsWithin1Km: 0,
        };
      }
    }
    if (corrNearestStop) {
      corrNearestStop.stopsWithin1Km = stopsWithin1Km;
    }

    return {
      corridorId: spec.corridorId,
      lineNumber: spec.lineNumber,
      title: CORRIDOR_LABELS[spec.corridorId],
      localities: spec.localities,
      stopsCount: corrStops.length,
      nearestStop: corrNearestStop,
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
      recentIncidents: corrIncidentRawEvs
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
        .slice(0, 4)
        .map((ev) => ({
          type: ev.type,
          title: ev.title,
          street: ev.streetAddress || ev.description || '',
          minutesAgo: Math.max(0, Math.round((nowMs - (ev.createdAtMs || nowMs)) / 60000)),
        })),
      recentChatMessages: corrChats,
      trafficIncidentChats: corrTrafficIncidentChats,
      sentimentSummary: buildCorridorSentimentSummary(
        corrRawChats,
        corrIncidentRawEvs,
        spec.corridorId
      ),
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
      flyerUrl: ad.flyerUrl,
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

  // Viajes compartidos publicados, programados y destinos laborales (sin exponer DNI ni teléfonos privados)
  const detectWorkTrip = (
    isFlag?: boolean,
    company?: string | null,
    destination?: string,
    notes?: string
  ): { isWorkTrip: boolean; companyDestination: string | null } => {
    const cleanCompany = String(company || '').trim();
    if (cleanCompany) {
      return { isWorkTrip: true, companyDestination: cleanCompany };
    }
    const haystack = normalizeChatTextForSeg(`${destination || ''} ${notes || ''}`);
    const knownWorkplaces: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /\b(tenaris|siderca)\b/, label: 'Tenaris Siderca' },
      { pattern: /\b(axion)\b/, label: 'Axion Energy' },
      { pattern: /\b(toyota)\b/, label: 'Toyota' },
      { pattern: /\b(honda)\b/, label: 'Honda' },
      { pattern: /\b(atucha)\b/, label: 'Central Atucha' },
      { pattern: /\b(parque industrial|zona industrial)\b/, label: 'Parque Industrial' },
      { pattern: /\b(holcim)\b/, label: 'Holcim' },
      { pattern: /\b(puerto\s+(?:de\s+)?(?:zarate|campana))\b/, label: 'Puerto' },
      { pattern: /\b(fabrica|planta|trabajo|laboral|oficina|empresa|turno)\b/, label: '' },
    ];
    for (const wp of knownWorkplaces) {
      if (wp.pattern.test(haystack)) {
        return { isWorkTrip: true, companyDestination: wp.label || null };
      }
    }
    if (isFlag) {
      return { isWorkTrip: true, companyDestination: null };
    }
    return { isWorkTrip: false, companyDestination: null };
  };

  const openSharedRequests: CcvSharedRequestSummary[] = input.activeRequests
    .filter((r) => r.estado === 'pendiente' && Boolean(r.viajeCompartido))
    .slice(0, 10)
    .map((r) => {
      const workMeta = detectWorkTrip(r.viajeLaboral, r.empresaDestino, r.destino);
      return {
        id: r.id,
        passengerName: (r.nombrePasajero || 'Usuario').trim(),
        origin: (r.origen || 'Sin origen especificado').trim(),
        destination: (r.destino || 'Sin destino especificado').trim(),
        date: r.viajeCompartidoFecha || undefined,
        time: r.viajeCompartidoHora || undefined,
        isBetweenViajantes: Boolean(r.esEntreViajantes),
        isWorkTrip: workMeta.isWorkTrip,
        companyDestination: workMeta.companyDestination,
        hasLinkedViajante: Boolean(r.viajanteNombre),
        linkedViajanteName: r.viajanteNombre ? r.viajanteNombre.trim() : null,
      };
    });

  const scheduledTrips: CcvScheduledTripSummary[] = input.viajesProgramados
    .filter((v) => v.estado === 'activo')
    .slice(0, 10)
    .map((v) => {
      const workMeta = detectWorkTrip(v.viajeLaboral, v.empresaDestino, v.destino, v.notas);
      return {
        id: v.id,
        viajanteName: (v.viajanteNombre || 'Viajante').trim(),
        origin: (v.origen || 'Sin origen especificado').trim(),
        destination: (v.destino || 'Sin destino especificado').trim(),
        date: v.fecha || '',
        time: v.hora || '',
        dayOfWeek: v.diaSemana || '',
        isSharedEnabled: v.viajeCompartido !== false,
        isBackgroundPublished: Boolean(v.publicadoSegundoPlano),
        isWorkTrip: workMeta.isWorkTrip,
        companyDestination: workMeta.companyDestination,
        hasPendingProposal: v.propuestaEstado === 'pendiente',
        linkedPassengerName: v.pasajeroVinculadoNombre ? v.pasajeroVinculadoNombre.trim() : null,
        notes: v.notas ? v.notas.trim().slice(0, 120) : undefined,
      };
    });

  const workTrips: CcvWorkTripSummary[] = [
    ...openSharedRequests
      .filter((r) => r.isWorkTrip)
      .map((r) => ({
        source: 'solicitud' as const,
        userName: r.passengerName,
        origin: r.origin,
        destination: r.destination,
        company: r.companyDestination,
        scheduleLabel:
          r.date || r.time
            ? [r.date, r.time ? `${r.time} hs` : ''].filter(Boolean).join(' ')
            : 'ahora / viaje abierto',
      })),
    ...scheduledTrips
      .filter((v) => v.isWorkTrip)
      .map((v) => ({
        source: 'programado' as const,
        userName: v.viajanteName,
        origin: v.origin,
        destination: v.destination,
        company: v.companyDestination,
        scheduleLabel:
          [v.dayOfWeek, v.date, v.time ? `${v.time} hs` : ''].filter(Boolean).join(' ') ||
          'horario programado',
      })),
  ].slice(0, 10);

  const sharedDestinations = Array.from(
    new Set([
      ...scheduledTrips.map((v) => v.destination).filter(Boolean),
      ...openSharedRequests.map((r) => r.destination).filter(Boolean),
    ])
  ).slice(0, 8);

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
      platformPresence: {
        connectedUsersCount: Math.max(1, Math.round(input.connectedUsersCount ?? 1)),
      },
      globalAlerts: allNonExpiredEvents
        .filter((ev) => isGlobalAllLinesMapEvent(ev))
        .slice(0, 4)
        .map((ev) => ({
          type: ev.type,
          title: ev.title,
          street: ev.streetAddress || ev.description || '',
          minutesAgo: Math.max(0, Math.round((nowMs - (ev.createdAtMs || nowMs)) / 60000)),
        })),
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
            precipitationMm: weather.precipitationMm,
            windSpeedKmh: weather.windSpeedKmh,
            humidityPercent: weather.humidityPercent,
            visibilityKm: weather.visibilityKm,
            pressureHpa: weather.pressureHpa,
            isDay: weather.isDay,
            source: weather.source,
            isRaining: weather.isRaining,
            willRainSoon: weather.willRainSoon,
            isHighRainRisk: weather.isHighRainRisk,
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
        trafficIncidentChats,
        sentimentSummary: activeCorridorSentimentSummary,
        externalTrafficNews: filterTrafficAlertsForCorridor(
          input.externalTrafficAlerts || [],
          input.activeCorridor
        ).slice(0, 6),
      },
      allExternalTrafficNews: (input.externalTrafficAlerts || [])
        .filter((item) => item.isStillActive !== false)
        .slice(0, 28),
      externalNewsHeadlines: input.externalNewsHeadlines || {},
      allCorridorCatalog,
      trainMitre: {
        dayType: todayDayType,
        officialNotice: input.mitreOfficialState?.notice?.hasNotice
          ? {
              title: input.mitreOfficialState.notice.primaryTitle,
              body: input.mitreOfficialState.notice.primaryBody,
              isInterruptedNow: isMitreInterruptedNow,
              pauseReasonLabel: input.mitreOfficialState.pauseReasonLabel || null,
            }
          : null,
        isServiceInterruptedNow: isMitreInterruptedNow,
        pauseReasonLabel: input.mitreOfficialState?.pauseReasonLabel || null,
        upcomingByStation: trainSchedulesSummary,
        gridOverview: {
          ...mitreGridOverview,
          inTransitNow: isMitreInterruptedNow ? [] : mitreGridOverview.inTransitNow,
        },
      },
      providers: {
        counts: countsByCategory,
        list: activeProviders,
        ranking: {
          top3Hours: top3HoursRanking,
          topActive: topActiveProviders,
        },
      },
      comercios: activeComercios,
      sharedRides: {
        activeViajantesCount: input.viajesProgramados.filter((v) => v.estado === 'activo').length,
        openSharedRequestsCount: input.activeRequests.filter(
          (r) => r.estado === 'pendiente' && r.viajeCompartido
        ).length,
        workTripsCount: workTrips.length,
        sharedDestinations,
        openSharedRequests,
        scheduledTrips,
        workTrips,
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
