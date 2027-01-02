import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { TransitRoute, MapEvent, LiveBus, TaxiListing, BusStop, EventType, SolicitudTransporteFirestore, BusDirection, CorridorId, MensajeChatFirestore, MitreOfficialLiveState } from '../../types';
import {
  UserLocation,
  getExactDistanceKm,
  getDistanceMeters,
  isCoordinateAddress,
  isWithinTacticalGpsMargin,
  GPS_TARGET_ACCURACY_METERS,
} from '../../utils/geolocation';
import { getVisibleDnisForSolicitud, formatDniDisplay } from '../../utils/dniPrivacy';
import {
  calculateRealBusSpeed,
  calculateRealBusHeading,
  captureMostPreciseGpsReading,
  formatHeadingCardinal,
} from '../../utils/busSpeedEstimator';

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
import {
  playMicroSound,
  startPassengerApproachAlarm,
  stopPassengerApproachAlarm,
  unlockSoundEffectsOnUserGesture,
} from '../../utils/soundEffects';
import {
  speakAnnouncementReliable,
  unlockMobileVoiceOnUserGesture,
} from '../../utils/mobileVoiceAudio';
import { MAP_CONFIG } from '../../config/api';
import {
  Crosshair,
  Layers,
  Navigation,
  CloudRain,
  Radio,
  Car,
  Compass,
  CheckCircle,
  Eye,
  Bus,
  Clock,
  MapPin,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  X,
  Maximize2,
  Key,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  MessageCircle,
  Zap,
  Bike,
  ExternalLink,
  Search,
  Fuel,
  GraduationCap,
  Plus,
  SlidersHorizontal,
  EyeOff,
  RotateCcw,
  Filter,
} from 'lucide-react';
import { isRealCommunityReport } from '../../services/realtimeFirebaseService';
import {
  GAS_STATIONS_DATA,
  SCHOOLS_DATA,
  HOSPITALS_DATA,
  PointOfInterest,
} from '../../data/poiCorredorData';
import {
  MITRE_FULL_ROUTE_STATIONS,
  TRAIN_DAY_LABELS,
  TrainStationProximityTier,
  formatMinutesDelta,
  getActiveInTransitTrainsOnTrack,
  getStationLiveStatus,
} from '../../data/trenMitreData';
import { LINEA_228_STOPS, LINEA_228_COORDINATES } from '../../data/linea228Stops';
import {
  ZARATE_LUJAN_STOPS,
  ZARATE_LUJAN_COORDINATES,
  ZARATE_LUJAN_ROUTE_COLOR,
  ZARATE_LUJAN_ROUTE_GLOW_COLOR,
  ZARATE_LUJAN_ROUTE_ID,
  isZarateLujanEvent,
} from '../../data/zarateLujanRoute';
import {
  ZARATE_ESCOBAR_STOPS,
  ZARATE_ESCOBAR_COORDINATES,
  ZARATE_ESCOBAR_ROUTE_COLOR,
  ZARATE_ESCOBAR_ROUTE_GLOW_COLOR,
  ZARATE_ESCOBAR_ROUTE_ID,
  isZarateEscobarEvent,
} from '../../data/zarateEscobarRoute';
import {
  LINEA_194_STOPS,
  LINEA_194_COORDINATES,
  LINEA_194_ROUTE_COLOR,
  LINEA_194_ROUTE_GLOW_COLOR,
  LINEA_194_ROUTE_ID,
  isLinea194Event,
} from '../../data/linea194Route';
import {
  LINEA_204_STOPS,
  LINEA_204_COORDINATES,
  LINEA_204_ROUTE_COLOR,
  LINEA_204_ROUTE_GLOW_COLOR,
  LINEA_204_FLOW_COLOR,
  LINEA_204_ROUTE_ID,
  isLinea204Event,
} from '../../data/linea204Route';
import {
  LIMA_ZARATE_STOPS,
  LIMA_ZARATE_COORDINATES,
  LIMA_ZARATE_ROUTE_COLOR,
  LIMA_ZARATE_ROUTE_GLOW_COLOR,
  LIMA_ZARATE_FLOW_COLOR,
  LIMA_ZARATE_ROUTE_ID,
  isLimaZarateEvent,
} from '../../data/limaZarateRoute';
import {
  COLECTORA_CIRCUIT_COORDINATES,
  COLECTORA_CIRCUIT_CENTROID,
  COLECTORA_CIRCUIT_INDICATOR_ANCHOR,
  COLECTORA_CIRCUIT_NAME,
  ColectoraTrafficStage,
  getMinDistanceMetersToColectora,
} from '../../data/colectoraCircuitRoute';
import { computeColectoraTrafficStatus, isColectoraMapEvent } from '../../utils/colectoraTraffic';
import { computeEventExpiresAtMs, isMapEventExpired } from '../../utils/eventExpiration';
import {
  AnimatedBusSpec,
  buildRoutePolylineMetrics,
  RoutePolylineMetrics,
  sampleAnimatedBusState,
  samplePointAtDistance,
} from '../../utils/routeBusAnimator';
import {
  buildRotondaVehicleRoster,
  buildRotondaVehicleSvg,
} from '../../utils/rotondaVehicleIcons';
import {
  fetchZarateRiverLevel,
  getCachedZarateRiverLevel,
  getRiverAlertPresentation,
  subscribeZarateRiverLevel,
  ZarateRiverLevelData,
} from '../../services/riverLevelService';

// Coordenadas reales del eje central del Río Paraná de las Palmas (OpenStreetMap)
// Las indicaciones quedan ancladas geográficamente SOLO sobre el río para nunca amontonarse al desplazar el mapa.
const PARANA_PALMAS_FLOW_COORDS: [number, number][] = [
  [-34.048116, -59.038778],
  [-34.072500, -59.024200],
  [-34.089614, -59.012120],
  [-34.098552, -59.009287],
  [-34.105614, -58.996962],
  [-34.110093, -58.982396],
  [-34.116105, -58.974872],
  [-34.125681, -58.971713],
  [-34.134206, -58.982814],
  [-34.144144, -58.977074],
  [-34.152602, -58.949502],
];

const PARANA_PALMAS_ANCHORS: Array<{
  id: string;
  lat: number;
  lng: number;
  isPrimary: boolean;
  label: string;
}> = [
  { id: 'zarate-costanera', lat: -34.089614, lng: -59.012120, isPrimary: true, label: 'Zárate' },
  { id: 'puente-mitre', lat: -34.105614, lng: -58.996962, isPrimary: false, label: 'Puente Mitre' },
  { id: 'campana-ribera', lat: -34.152602, lng: -58.949502, isPrimary: false, label: 'Ribera Campana' },
];

// Curva suave (Catmull-Rom) y tabla de longitudes acumuladas para animar la corriente sobre el cauce real
function buildSmoothRiverGeometry(
  rawPoints: [number, number][],
  subdivisionsPerSegment = 4
): {
  coords: [number, number][];
  cumLengths: number[];
  totalLength: number;
} {
  if (rawPoints.length < 2) {
    return { coords: rawPoints, cumLengths: [0], totalLength: 0 };
  }
  const coords: [number, number][] = [];
  const n = rawPoints.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = rawPoints[Math.max(0, i - 1)];
    const p1 = rawPoints[i];
    const p2 = rawPoints[i + 1];
    const p3 = rawPoints[Math.min(n - 1, i + 2)];
    for (let step = 0; step < subdivisionsPerSegment; step++) {
      const t = step / subdivisionsPerSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const lat =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const lng =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      coords.push([lat, lng]);
    }
  }
  coords.push(rawPoints[n - 1]);

  const cosLat = Math.cos((-34.1 * Math.PI) / 180);
  const cumLengths: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const dLat = coords[i][0] - coords[i - 1][0];
    const dLng = (coords[i][1] - coords[i - 1][1]) * cosLat;
    total += Math.hypot(dLat, dLng);
    cumLengths.push(total);
  }
  return { coords, cumLengths, totalLength: total };
}

const PARANA_PALMAS_SMOOTH_GEOM = buildSmoothRiverGeometry(PARANA_PALMAS_FLOW_COORDS, 4);

function sampleRiverPointAt(progress01: number): {
  lat: number;
  lng: number;
  bearingDeg: number;
} {
  const { coords, cumLengths, totalLength } = PARANA_PALMAS_SMOOTH_GEOM;
  const target = Math.max(0, Math.min(1, progress01)) * totalLength;
  let idx = 0;
  while (idx < cumLengths.length - 2 && cumLengths[idx + 1] < target) {
    idx++;
  }
  const segStart = cumLengths[idx];
  const segLen = Math.max(1e-9, cumLengths[idx + 1] - segStart);
  const frac = Math.max(0, Math.min(1, (target - segStart) / segLen));
  const a = coords[idx];
  const b = coords[idx + 1];
  const lat = a[0] + (b[0] - a[0]) * frac;
  const lng = a[1] + (b[1] - a[1]) * frac;
  const cosLat = Math.cos((-34.1 * Math.PI) / 180);
  const dLat = b[0] - a[0];
  const dLng = (b[1] - a[1]) * cosLat;
  const bearingDeg = (Math.atan2(dLng, dLat) * 180) / Math.PI;
  return { lat, lng, bearingDeg };
}

export const CARTOGRAPHY_API_KEY = MAP_CONFIG.API_KEY;

const TILE_PROVIDERS = {
  'tesla-dark': {
    name: 'Tesla Dark Moderno (Sin marcas)',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    fallbackUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    subdomains: 'abcd',
    attribution: '© CARTO, OpenStreetMap & UPPA',
    maxZoom: 20,
  },
  'streets': {
    name: 'Calles & Rutas (HD)',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    fallbackUrl: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    subdomains: 'abcd',
    attribution: '© CARTO, OpenStreetMap & UPPA',
    maxZoom: 20,
  },
  'osm': {
    name: 'OpenStreetMap Estándar',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    fallbackUrl: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19,
  },
  'weather-radar': {
    name: 'Radar de Lluvia',
    url: 'https://tile.openweathermap.org/map/precipitation_new/{z}/{x}/{y}.png?appid=0a49b2d34b5b7e8b65a6bd7da25e4bd8',
    attribution: '© OWM',
    maxZoom: 18,
  },
};

interface TeslaMapProps {
  routes: TransitRoute[];
  events: MapEvent[];
  liveBuses: LiveBus[];
  taxis: TaxiListing[];
  selectedEvent: MapEvent | null;
  onSelectEvent: (event: MapEvent) => void;
  onSelectTaxi: (taxi: TaxiListing) => void;
  onOpenReportModal?: () => void;
  onOpenTaxisView?: () => void;
  onMapClickLocation?: (lat: number, lng: number) => void;
  isPinDropMode?: boolean;
  selectedRouteId: string;
  onSelectRouteId: (routeId: string) => void;
  userLocation?: UserLocation | null;
  isDriverMode?: boolean;
  isDriverOnline?: boolean;
  driverDisponibilidad?: 'desocupado' | 'ocupado' | 'en_pausa';
  onToggleDriverDisponibilidad?: () => void;
  hasUnvalidatedRide?: boolean;
  hasActiveRide?: boolean;
  activeTrackingTaxi?: TaxiListing | null;
  onClearTrackingTaxi?: () => void;
  activeTrackingPassenger?: SolicitudTransporteFirestore | null;
  onClearTrackingPassenger?: () => void;
  onFinalizePassengerRide?: (solicitudId: string) => void | Promise<void>;
  onOpenPedirTransporte?: () => void;
  onAddEvent?: (event: Omit<MapEvent, 'id' | 'confirmations' | 'confirmedByUserIds' | 'reportedAt'>) => void;
  currentUserName?: string;
  currentUserId?: string;
  hideTopBarButtons?: boolean;
  onOpenTrainSection?: (stationId: string) => void;
  onUpdateUserLocation?: (loc: UserLocation) => void;
  onRequestActivateGps?: () => void;
  activeCorridor?: CorridorId;
  onChangeCorridor?: (corridor: CorridorId) => void;
  isTrainCorridorActive?: boolean;
  onSetTrainCorridorActive?: (active: boolean) => void;
  showTaxis?: boolean;
  onSetShowTaxis?: (show: boolean) => void;
  isStopsPanelOpen?: boolean;
  onSetIsStopsPanelOpen?: (open: boolean) => void;
  recentChatMessages?: MensajeChatFirestore[];
  hasTranslucentBottomDock?: boolean;
  hasAdBannerOffset?: boolean;
  mitreOfficialState?: MitreOfficialLiveState | null;
  isLiveCardExpandedProp?: boolean;
  isProfileMenuOpenProp?: boolean;
}

export const TRANSIT_EVENT_TYPES: {
  id: string;
  type: EventType;
  icon: string;
  label: string;
  subtitle: string;
  defaultTitle: string;
  colorClass: string;
  isPrimary?: boolean;
}[] = [
  {
    id: 'ubicacion_colectivo',
    type: 'bus_location',
    icon: '📍',
    label: 'Ubicación de colectivo ahora',
    subtitle: 'Reportá el paso de la unidad en este instante (vigente por 1 minuto)',
    defaultTitle: 'Ubicación de colectivo ahora',
    colorClass: 'bg-gradient-to-r from-cyan-500/25 via-sky-500/20 to-blue-500/25 hover:from-cyan-500/35 hover:to-blue-500/35 border-cyan-400/60 text-cyan-100 ring-1 ring-cyan-400/50 shadow-md shadow-cyan-500/20',
    isPrimary: true,
  },
  {
    id: 'accidente',
    type: 'accident',
    icon: '💥',
    label: 'Accidente en Ruta / Calle',
    subtitle: 'Choque o siniestro vial que obstruye la calzada · Exposición 3 hs',
    defaultTitle: 'Accidente vial',
    colorClass: 'bg-red-500/10 hover:bg-red-500/20 border-red-500/30 text-red-200',
  },
  {
    id: 'demora',
    type: 'late',
    icon: '⏳',
    label: 'Demora Prolongada',
    subtitle: 'Colectivo con atraso mayor a 20 minutos · Exposición 2 hs',
    defaultTitle: 'Demora en servicio',
    colorClass: 'bg-yellow-500/10 hover:bg-yellow-500/20 border-yellow-500/30 text-yellow-200',
  },
  {
    id: 'congestion',
    type: 'traffic',
    icon: '🚗',
    label: 'Congestión / Tránsito Lento',
    subtitle: 'Tránsito a paso de hombre en rotonda o colectora · Exposición 2 hs',
    defaultTitle: 'Tránsito lento',
    colorClass: 'bg-orange-500/10 hover:bg-orange-500/20 border-orange-500/30 text-orange-200',
  },
  {
    id: 'corte',
    type: 'corte',
    icon: '🚧',
    label: 'Corte de Calle / Desvío',
    subtitle: 'Calle cerrada por obras, baches o piquete con desvío · Exposición 3 hs',
    defaultTitle: 'Corte y desvío',
    colorClass: 'bg-purple-500/10 hover:bg-purple-500/20 border-purple-500/30 text-purple-200',
  },
  {
    id: 'averia',
    type: 'breakdown',
    icon: '🔧',
    label: 'Unidad Averiada',
    subtitle: 'Colectivo detenido por desperfecto mecánico o neumático · Exposición 5 hs',
    defaultTitle: 'Micro averiado',
    colorClass: 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/30 text-rose-200',
  },
  {
    id: 'salteo',
    type: 'missed',
    icon: '❌',
    label: 'No Paró / Colectivo Lleno',
    subtitle: 'El chofer no se detuvo en la parada o venía colmado · Exposición 5 min',
    defaultTitle: 'No frenó en parada',
    colorClass: 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-200',
  },
  {
    id: 'control',
    type: 'control',
    icon: '👮',
    label: 'Control Policial / Tránsito',
    subtitle: 'Operativo de control o fiscalización en la traza · Exposición 3.5 hs',
    defaultTitle: 'Control vehicular',
    colorClass: 'bg-indigo-500/10 hover:bg-indigo-500/20 border-indigo-500/30 text-indigo-200',
  },
  {
    id: 'inundacion',
    type: 'inundacion',
    icon: '🌧️',
    label: 'Calle Anegada / Inundada',
    subtitle: 'Acumulación de agua de lluvia o pozo profundo · Exposición 24 hs',
    defaultTitle: 'Calle anegada',
    colorClass: 'bg-cyan-500/10 hover:bg-cyan-500/20 border-cyan-500/30 text-cyan-200',
  },
  {
    id: 'normal',
    type: 'moving',
    icon: '⚡',
    label: 'Servicio Normal / Con Asiento',
    subtitle: 'Colectivo circulando a horario y con lugares disponibles · Exposición 5 min',
    defaultTitle: 'Recorrido fluido',
    colorClass: 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-200',
  },
  {
    id: 'alerta',
    type: 'danger',
    icon: '⚠️',
    label: 'Alerta General / Peligro',
    subtitle: 'Semáforo fuera de servicio o peligro en calzada · Exposición 6 hs',
    defaultTitle: 'Alerta de tránsito',
    colorClass: 'bg-amber-400/10 hover:bg-amber-400/20 border-amber-400/30 text-amber-200',
  },
];

export const EVENT_FILTER_CATEGORIES: {
  key: string;
  icon: string;
  tooltip: string;
  ring: string;
  bg: string;
}[] = [
  { key: 'bus_location', icon: '📍', tooltip: 'Colectivo en vivo', ring: 'ring-cyan-400/60', bg: 'bg-cyan-500/25 text-cyan-200 border-cyan-500/50 shadow-cyan-500/30' },
  { key: 'accident', icon: '💥', tooltip: 'Accidentes', ring: 'ring-red-400/60', bg: 'bg-red-500/25 text-red-200 border-red-500/50 shadow-red-500/30' },
  { key: 'late', icon: '⏳', tooltip: 'Demoras', ring: 'ring-yellow-400/60', bg: 'bg-yellow-500/25 text-yellow-200 border-yellow-500/50 shadow-yellow-500/30' },
  { key: 'traffic', icon: '🚗', tooltip: 'Tránsito lento', ring: 'ring-orange-400/60', bg: 'bg-orange-500/25 text-orange-200 border-orange-500/50 shadow-orange-500/30' },
  { key: 'corte', icon: '🚧', tooltip: 'Cortes y desvíos', ring: 'ring-purple-400/60', bg: 'bg-purple-500/25 text-purple-200 border-purple-500/50 shadow-purple-500/30' },
  { key: 'control', icon: '👮', tooltip: 'Controles', ring: 'ring-indigo-400/60', bg: 'bg-indigo-500/25 text-indigo-200 border-indigo-500/50 shadow-indigo-500/30' },
  { key: 'breakdown', icon: '🔧', tooltip: 'Averías', ring: 'ring-rose-400/60', bg: 'bg-rose-500/25 text-rose-200 border-rose-500/50 shadow-rose-500/30' },
  { key: 'missed', icon: '❌', tooltip: 'No paró / Lleno', ring: 'ring-amber-400/60', bg: 'bg-amber-500/25 text-amber-200 border-amber-500/50 shadow-amber-500/30' },
  { key: 'inundacion', icon: '🌧️', tooltip: 'Calles anegadas', ring: 'ring-cyan-400/60', bg: 'bg-cyan-500/25 text-cyan-200 border-cyan-500/50 shadow-cyan-500/30' },
  { key: 'moving', icon: '⚡', tooltip: 'Servicio fluido', ring: 'ring-emerald-400/60', bg: 'bg-emerald-500/25 text-emerald-200 border-emerald-500/50 shadow-emerald-500/30' },
  { key: 'colectora', icon: '🛣️', tooltip: 'Reportes en Circuito Colectora (recorrido siempre activo)', ring: 'ring-lime-400/60', bg: 'bg-lime-500/25 text-lime-200 border-lime-500/50 shadow-lime-500/30' },
  { key: 'other', icon: '⚠️', tooltip: 'Otras alertas', ring: 'ring-amber-400/60', bg: 'bg-amber-500/25 text-amber-200 border-amber-500/50 shadow-amber-500/30' },
];

interface TrajectoryResult {
  coordinates: [number, number][];
  distKm: number;
  etaMinutes: number;
}

export const TeslaMap: React.FC<TeslaMapProps> = ({
  routes,
  events,
  liveBuses,
  taxis,
  selectedEvent,
  onSelectEvent,
  onSelectTaxi,
  onOpenReportModal,
  onOpenTaxisView,
  onMapClickLocation,
  isPinDropMode = false,
  selectedRouteId,
  onSelectRouteId,
  userLocation,
  isDriverMode = false,
  isDriverOnline = false,
  driverDisponibilidad = 'desocupado',
  activeTrackingTaxi,
  onClearTrackingTaxi,
  activeTrackingPassenger,
  onClearTrackingPassenger,
  onFinalizePassengerRide,
  onOpenPedirTransporte,
  onAddEvent,
  currentUserName,
  currentUserId,
  hideTopBarButtons = false,
  onOpenTrainSection,
  onUpdateUserLocation,
  onRequestActivateGps,
  activeCorridor,
  onChangeCorridor,
  isTrainCorridorActive = false,
  onSetTrainCorridorActive,
  showTaxis: controlledShowTaxis,
  onSetShowTaxis,
  isStopsPanelOpen: controlledStopsPanelOpen,
  onSetIsStopsPanelOpen,
  recentChatMessages = [],
  hasTranslucentBottomDock = false,
  hasAdBannerOffset = false,
  mitreOfficialState = null,
  isLiveCardExpandedProp = false,
  isProfileMenuOpenProp = false,
}) => {
  const currentCorridor: CorridorId =
    activeCorridor ??
    (selectedRouteId === ZARATE_LUJAN_ROUTE_ID
      ? 'zarate-lujan'
      : selectedRouteId === ZARATE_ESCOBAR_ROUTE_ID
      ? 'zarate-escobar'
      : selectedRouteId === LINEA_194_ROUTE_ID
      ? 'linea-194'
      : selectedRouteId === LINEA_204_ROUTE_ID
      ? 'linea-204'
      : selectedRouteId === LIMA_ZARATE_ROUTE_ID
      ? 'lima-zarate'
      : 'zarate-campana');

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const onOpenTrainSectionRef = useRef(onOpenTrainSection);
  onOpenTrainSectionRef.current = onOpenTrainSection;

  // Layers
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const weatherLayerRef = useRef<L.TileLayer | null>(null);
  const polylinesLayerRef = useRef<L.LayerGroup | null>(null);
  const stopsLayerRef = useRef<L.LayerGroup | null>(null);
  const eventsLayerRef = useRef<L.LayerGroup | null>(null);
  const busesLayerRef = useRef<L.LayerGroup | null>(null);
  const taxisLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.LayerGroup | null>(null);
  const trajectoryLayerRef = useRef<L.LayerGroup | null>(null);
  const stopTrajectoryLayerRef = useRef<L.LayerGroup | null>(null);
  const passengerTrackingLayerRef = useRef<L.LayerGroup | null>(null);
  const gasStationsLayerRef = useRef<L.LayerGroup | null>(null);
  const schoolsLayerRef = useRef<L.LayerGroup | null>(null);
  const hospitalsLayerRef = useRef<L.LayerGroup | null>(null);
  const trainStationsLayerRef = useRef<L.LayerGroup | null>(null);
  const zarateLujanLayerRef = useRef<L.LayerGroup | null>(null);
  const zarateEscobarLayerRef = useRef<L.LayerGroup | null>(null);
  const linea194LayerRef = useRef<L.LayerGroup | null>(null);
  const linea204LayerRef = useRef<L.LayerGroup | null>(null);
  const limaZarateLayerRef = useRef<L.LayerGroup | null>(null);
  const colectoraLayerRef = useRef<L.LayerGroup | null>(null);
  const rotondaVehiclesLayerRef = useRef<L.LayerGroup | null>(null);
  const rotondaBadgeLayerRef = useRef<L.LayerGroup | null>(null);
  const riverLevelLayerRef = useRef<L.LayerGroup | null>(null);
  const primaryRiverMarkerRef = useRef<L.Marker | null>(null);
  const riverFocusTimeoutRef = useRef<number | null>(null);
  const [zarateRiverLevel, setZarateRiverLevel] = useState<ZarateRiverLevelData | null>(() =>
    getCachedZarateRiverLevel()
  );
  const [dismissedRiverAlertRank, setDismissedRiverAlertRank] = useState<number>(0);
  const [mapZoomLevel, setMapZoomLevel] = useState<number>(13);

  const riverAlertInfo = useMemo(
    () => (zarateRiverLevel ? getRiverAlertPresentation(zarateRiverLevel) : null),
    [zarateRiverLevel]
  );

  // Si el río baja a nivel normal, resetear el descarte para futuras crecidas
  useEffect(() => {
    if (riverAlertInfo && riverAlertInfo.severityRank === 0 && dismissedRiverAlertRank !== 0) {
      setDismissedRiverAlertRank(0);
    }
  }, [riverAlertInfo, dismissedRiverAlertRank]);

  useEffect(() => {
    return () => {
      if (riverFocusTimeoutRef.current !== null) {
        window.clearTimeout(riverFocusTimeoutRef.current);
        riverFocusTimeoutRef.current = null;
      }
    };
  }, []);

  const handleFocusRiverAlert = useCallback(() => {
    const map = mapInstanceRef.current;
    const primaryAnchor = PARANA_PALMAS_ANCHORS.find((a) => a.isPrimary) || PARANA_PALMAS_ANCHORS[0];
    if (!map || !primaryAnchor) return;
    playMicroSound('ui_tap');
    map.flyTo([primaryAnchor.lat, primaryAnchor.lng], Math.max(map.getZoom(), 13), {
      duration: 0.65,
    });
    if (riverFocusTimeoutRef.current !== null) {
      window.clearTimeout(riverFocusTimeoutRef.current);
    }
    riverFocusTimeoutRef.current = window.setTimeout(() => {
      riverFocusTimeoutRef.current = null;
      primaryRiverMarkerRef.current?.openPopup();
    }, 700);
  }, []);

  // Passenger Trajectory state for drivers navigating to passenger pickup
  const [passengerTrajectoryInfo, setPassengerTrajectoryInfo] = useState<{
    solicitud: SolicitudTransporteFirestore;
    distKm: number;
    etaDriveMin: number;
    driverLat: number;
    driverLng: number;
    passengerLat: number;
    passengerLng: number;
  } | null>(null);
  const [isPassengerHudMinimized, setIsPassengerHudMinimized] = useState(false);

  // Map state
  const [activeTileStyle, setActiveTileStyle] = useState<'streets' | 'tesla-dark' | 'osm'>('osm');
  const [showWeatherRadar, setShowWeatherRadar] = useState(false);
  const [showStops, setShowStops] = useState(currentCorridor === 'zarate-campana');
  const [showZarateLujanRoute, setShowZarateLujanRoute] = useState(currentCorridor === 'zarate-lujan');
  const [showZarateEscobarRoute, setShowZarateEscobarRoute] = useState(currentCorridor === 'zarate-escobar');
  const [showLinea194Route, setShowLinea194Route] = useState(currentCorridor === 'linea-194');
  const [showLinea204Route, setShowLinea204Route] = useState(currentCorridor === 'linea-204');
  const [showLimaZarateRoute, setShowLimaZarateRoute] = useState(currentCorridor === 'lima-zarate');

  useEffect(() => {
    if (isTrainCorridorActive) {
      setShowTrainStations(true);
      setShowStops(false);
      setShowZarateLujanRoute(false);
      setShowZarateEscobarRoute(false);
      setShowLinea194Route(false);
      setShowLinea204Route(false);
      setShowLimaZarateRoute(false);
      return;
    }
    setShowTrainStations(false);
    if (currentCorridor === 'zarate-lujan') {
      setShowZarateLujanRoute(true);
      setShowZarateEscobarRoute(false);
      setShowLinea194Route(false);
      setShowLinea204Route(false);
      setShowLimaZarateRoute(false);
      setShowStops(false);
    } else if (currentCorridor === 'zarate-escobar') {
      setShowZarateEscobarRoute(true);
      setShowZarateLujanRoute(false);
      setShowLinea194Route(false);
      setShowLinea204Route(false);
      setShowLimaZarateRoute(false);
      setShowStops(false);
    } else if (currentCorridor === 'linea-194') {
      setShowLinea194Route(true);
      setShowZarateLujanRoute(false);
      setShowZarateEscobarRoute(false);
      setShowLinea204Route(false);
      setShowLimaZarateRoute(false);
      setShowStops(false);
    } else if (currentCorridor === 'linea-204') {
      setShowLinea204Route(true);
      setShowZarateLujanRoute(false);
      setShowZarateEscobarRoute(false);
      setShowLinea194Route(false);
      setShowLimaZarateRoute(false);
      setShowStops(false);
    } else if (currentCorridor === 'lima-zarate') {
      setShowLimaZarateRoute(true);
      setShowZarateLujanRoute(false);
      setShowZarateEscobarRoute(false);
      setShowLinea194Route(false);
      setShowLinea204Route(false);
      setShowStops(false);
    } else {
      setShowStops(true);
      setShowZarateLujanRoute(false);
      setShowZarateEscobarRoute(false);
      setShowLinea194Route(false);
      setShowLinea204Route(false);
      setShowLimaZarateRoute(false);
    }
  }, [currentCorridor, isTrainCorridorActive]);

  const [showGasStations, setShowGasStations] = useState(false);
  const [showSchools, setShowSchools] = useState(false);
  const [showHospitals, setShowHospitals] = useState(false);
  const [showTrainStations, setShowTrainStations] = useState(false);
  const [showEvents, setShowEvents] = useState(true);
  const [internalShowTaxis, setInternalShowTaxis] = useState(true);
  const showTaxis = controlledShowTaxis ?? internalShowTaxis;
  const setShowTaxis = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(showTaxis) : next;
    if (onSetShowTaxis) {
      onSetShowTaxis(resolved);
    } else {
      setInternalShowTaxis(resolved);
    }
  };
  const [isEventFilterPanelOpen, setIsEventFilterPanelOpen] = useState(false);
  const [activeEventCategories, setActiveEventCategories] = useState<Record<string, boolean>>({
    bus_location: true,
    accident: true,
    late: true,
    traffic: true,
    corte: true,
    control: true,
    breakdown: true,
    missed: true,
    inundacion: true,
    moving: true,
    colectora: true,
    other: true,
  });
  const [internalStopsPanelOpen, setInternalStopsPanelOpen] = useState(false);
  const isStopsPanelOpen = controlledStopsPanelOpen ?? internalStopsPanelOpen;
  const setIsStopsPanelOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(isStopsPanelOpen) : next;
    if (onSetIsStopsPanelOpen) {
      onSetIsStopsPanelOpen(resolved);
    } else {
      setInternalStopsPanelOpen(resolved);
    }
  };
  const [isEventsPanelOpen, setIsEventsPanelOpen] = useState(false);
  const [highlightRotondaReportCard, setHighlightRotondaReportCard] = useState(false);
  const rotondaReportCardRef = useRef<HTMLDivElement | null>(null);
  const [stopSearchQuery, setStopSearchQuery] = useState('');
  const [eventCustomNote, setEventCustomNote] = useState('');
  const [eventRegisteredToast, setEventRegisteredToast] = useState<string | null>(null);
  const [gpsCalibrationStatus, setGpsCalibrationStatus] = useState<{
    samples: number;
    bestAccuracy: number;
    speedKmH?: number;
    headingCardinal?: string;
  } | null>(null);
  const [selectedStop, setSelectedStop] = useState<{ stop: BusStop; route: TransitRoute } | null>(null);
  const userLocationRef = useRef<UserLocation | null | undefined>(userLocation);
  userLocationRef.current = userLocation;

  // Live ticker: 15s para estados generales/reloj; la cuenta regresiva 60s de colectivos se actualiza directo en DOM sin destruir marcadores ni tooltips
  const hasActiveBusLocationEvent = useMemo(
    () => events.some((ev) => ev.type === 'bus_location'),
    [events]
  );
  const [nowTimestamp, setNowTimestamp] = useState<number>(Date.now());
  const [eventsExpiryTick, setEventsExpiryTick] = useState<number>(0);

  useEffect(() => {
    setNowTimestamp(Date.now());
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        setNowTimestamp(Date.now());
      }
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!hasActiveBusLocationEvent) return;
    const updateCountdowns = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const container = mapContainerRef.current;
      if (!container) return;
      const now = Date.now();
      const nodes = container.querySelectorAll<HTMLElement>('.uppa-bus-countdown[data-created-ms]');
      nodes.forEach((el) => {
        const createdMs = Number(el.dataset.createdMs);
        if (!Number.isFinite(createdMs)) return;
        const remainingSec = Math.max(0, 60 - Math.floor((now - createdMs) / 1000));
        const nextText = `${remainingSec}s`;
        if (el.textContent !== nextText) {
          el.textContent = nextText;
        }
      });
    };
    const timer = setInterval(updateCountdowns, 1000);
    return () => clearInterval(timer);
  }, [hasActiveBusLocationEvent]);

  useEffect(() => {
    const now = Date.now();
    let earliestRemainingMs = Infinity;
    for (const ev of events) {
      if (isMapEventExpired(ev, now)) continue;
      const exp = computeEventExpiresAtMs(
        ev.type,
        ev.createdAtMs || (typeof ev.reportedAt === 'number' ? ev.reportedAt : now),
        ev.expiresAtMs
      );
      if (typeof exp !== 'number') continue;
      const rem = exp - now;
      if (rem >= 0 && rem < earliestRemainingMs) {
        earliestRemainingMs = rem;
      }
    }
    if (!Number.isFinite(earliestRemainingMs)) return;
    const timeout = setTimeout(() => {
      setEventsExpiryTick((t) => t + 1);
    }, Math.min(Math.max(250, earliestRemainingMs + 80), 24 * 60 * 60 * 1000));
    return () => clearTimeout(timeout);
  }, [events, eventsExpiryTick]);

  const nowDateForTrain = new Date(nowTimestamp);
  const trainMinuteBucket = `${nowDateForTrain.getFullYear()}-${nowDateForTrain.getMonth()}-${nowDateForTrain.getDate()}-${nowDateForTrain.getHours()}-${nowDateForTrain.getMinutes()}`;

  const colectoraTraffic = useMemo(
    () => computeColectoraTrafficStatus(events, recentChatMessages, nowTimestamp),
    [events, recentChatMessages, nowTimestamp]
  );

  const [isRotondaIndicatorVisible, setIsRotondaIndicatorVisible] = useState(true);
  const rotondaHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasNearRotondaGpsRef = useRef(false);
  const triggerRotondaIndicatorRef = useRef<() => void>(() => {});

  const triggerRotondaIndicator = useCallback(() => {
    setIsRotondaIndicatorVisible(true);
    if (rotondaHideTimerRef.current) {
      clearTimeout(rotondaHideTimerRef.current);
    }
    rotondaHideTimerRef.current = setTimeout(() => {
      setIsRotondaIndicatorVisible(false);
      rotondaHideTimerRef.current = null;
    }, 2000);
  }, []);

  triggerRotondaIndicatorRef.current = triggerRotondaIndicator;

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeZarateRiverLevel((data) => {
      if (active) setZarateRiverLevel(data);
    });
    void fetchZarateRiverLevel(false);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void fetchZarateRiverLevel(false);
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);

  useEffect(() => {
    triggerRotondaIndicator();
  }, [
    colectoraTraffic.stage,
    colectoraTraffic.reportsCount,
    colectoraTraffic.chatSignalsCount,
    colectoraTraffic.totalSignalsCount,
    colectoraTraffic.consensusLabel,
    triggerRotondaIndicator,
  ]);

  useEffect(() => {
    return () => {
      if (rotondaHideTimerRef.current) {
        clearTimeout(rotondaHideTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!userLocation || !Number.isFinite(userLocation.lat) || !Number.isFinite(userLocation.lng)) {
      wasNearRotondaGpsRef.current = false;
      return;
    }
    const nearRotonda = getMinDistanceMetersToColectora(userLocation.lat, userLocation.lng) <= 260;
    if (nearRotonda && !wasNearRotondaGpsRef.current) {
      triggerRotondaIndicator();
    }
    wasNearRotondaGpsRef.current = nearRotonda;
  }, [userLocation, triggerRotondaIndicator]);

  const handleFocusColectoraCircuit = () => {
    if (!mapInstanceRef.current) return;
    const bounds = L.latLngBounds(COLECTORA_CIRCUIT_COORDINATES);
    mapInstanceRef.current.fitBounds(bounds, { padding: [38, 38], maxZoom: 17, animate: true });
    triggerRotondaIndicator();
  };

  // Dirección seleccionada para "Ubicación de colectivo ahora"
  const [busDirection, setBusDirection] = useState<BusDirection>('hacia_zarate');

  // Trajectory state for driver tracking
  const [trajectoryInfo, setTrajectoryInfo] = useState<TrajectoryResult | null>(null);

  // Trajectory state for stop tracking (Punto A Usuario -> Punto B Parada Titilando)
  const [stopTrajectoryInfo, setStopTrajectoryInfo] = useState<{
    stop: BusStop;
    route: TransitRoute;
    distKm: number;
    etaWalkMin: number;
    etaTransitMin: number;
    userLat: number;
    userLng: number;
  } | null>(null);

  const formatStopNameForSpeech = (rawName: string): string =>
    rawName
      .replace(/\bC\.\s*Chapuis\b/gi, 'Claudio Chapuis')
      .replace(/\bDr\.\s*/gi, 'Doctor ')
      .replace(/\bAv\.\s*/gi, 'Avenida ')
      .replace(/\bB°\s*/gi, 'Barrio ')
      .replace(/\bRP\s*6\b/gi, 'Ruta Provincial 6')
      .replace(/\bRN\s*9\b/gi, 'Ruta Nacional 9');

  const speakStopAnnouncement = (stop: BusStop, mode: 'select' | 'gps' = 'select') => {
    try {
      unlockSoundEffectsOnUserGesture();
      unlockMobileVoiceOnUserGesture({ skipAudioElement: true });
      playMicroSound('ui_tap');
      const spokenName = formatStopNameForSpeech(stop.name);
      const seqPart = stop.sequence ? `Parada ${stop.sequence}, ` : 'Parada ';
      const text =
        mode === 'gps'
          ? `Iniciando guía GPS hacia ${seqPart}${spokenName}`
          : `${seqPart}${spokenName}`;
      speakAnnouncementReliable(text);
    } catch {}
  };

  // Tarjetas de trayecto/parada visibles al activarse y botones rápidos del mapa siempre accesibles
  const [areCardsVisible, setAreCardsVisible] = useState(true);
  const [isHoveringCards, setIsHoveringCards] = useState(false);
  const [isLiveCardExpanded, setIsLiveCardExpanded] = useState(false);
  const [isLiveCardShowing, setIsLiveCardShowing] = useState(true);
  const hideTimerRef = useRef<NodeJS.Timeout | null>(null);

  const isHoveringCardsRef = useRef(false);
  const isStopsPanelOpenRef = useRef(false);
  const isEventsPanelOpenRef = useRef(false);
  const isEventFilterPanelOpenRef = useRef(false);
  isHoveringCardsRef.current = isHoveringCards;
  isStopsPanelOpenRef.current = isStopsPanelOpen;
  isEventsPanelOpenRef.current = isEventsPanelOpen;
  isEventFilterPanelOpenRef.current = isEventFilterPanelOpen;

  const passengerAlarmUntilRef = useRef<number>(0);
  const scheduleHideTimerRef = useRef<(customDurationMs?: number) => void>(() => {});
  const resetHideTimerRef = useRef<() => void>(() => {});
  const scheduleHideTimer = (customDurationMs: number = 5000) => {
    setAreCardsVisible(true);

    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }

    const remainingAlarmMs = Math.max(0, passengerAlarmUntilRef.current - Date.now());
    const effectiveDurationMs = Math.max(customDurationMs, remainingAlarmMs);

    hideTimerRef.current = setTimeout(() => {
      // Don't auto-hide if user is hovering cards or interacting with stops or events panel
      if (
        !isHoveringCardsRef.current &&
        !isStopsPanelOpenRef.current &&
        !isEventsPanelOpenRef.current &&
        !isEventFilterPanelOpenRef.current
      ) {
        setAreCardsVisible(false);
      }
    }, effectiveDurationMs);
  };
  const resetHideTimer = () => scheduleHideTimer(5000);
  scheduleHideTimerRef.current = scheduleHideTimer;
  resetHideTimerRef.current = resetHideTimer;

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('uppa-map-cards-visibility', {
        detail: { visible: areCardsVisible },
      })
    );
  }, [areCardsVisible]);

  useEffect(() => {
    if (hideTopBarButtons) {
      setIsStopsPanelOpen(false);
      setIsEventFilterPanelOpen(false);
      setIsEventsPanelOpen(false);
    }
  }, [hideTopBarButtons]);

  useEffect(() => {
    const handleShowControls = () => {
      resetHideTimerRef.current();
    };
    const handleHideControls = () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setIsHoveringCards(false);
      setAreCardsVisible(false);
    };
    const handleHoverControls = (e: Event) => {
      const custom = e as CustomEvent<{ hovering: boolean }>;
      const hovering = Boolean(custom.detail?.hovering);
      setIsHoveringCards(hovering);
      if (hovering) {
        setAreCardsVisible(true);
        if (hideTimerRef.current) {
          clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
      } else {
        resetHideTimerRef.current();
      }
    };
    const handleLiveCardExpanded = (e: Event) => {
      const custom = e as CustomEvent<{ expanded?: boolean }>;
      setIsLiveCardExpanded(Boolean(custom.detail?.expanded));
    };
    const handleLiveCardVisibility = (e: Event) => {
      const custom = e as CustomEvent<{ visible?: boolean }>;
      setIsLiveCardShowing(Boolean(custom.detail?.visible));
    };
    window.addEventListener('uppa-map-show-controls', handleShowControls);
    window.addEventListener('uppa-map-hide-controls', handleHideControls);
    window.addEventListener('uppa-map-hover-controls', handleHoverControls);
    window.addEventListener('uppa-live-card-expanded', handleLiveCardExpanded);
    window.addEventListener('uppa-linea228-visibility', handleLiveCardVisibility);
    return () => {
      window.removeEventListener('uppa-map-show-controls', handleShowControls);
      window.removeEventListener('uppa-map-hide-controls', handleHideControls);
      window.removeEventListener('uppa-map-hover-controls', handleHoverControls);
      window.removeEventListener('uppa-live-card-expanded', handleLiveCardExpanded);
      window.removeEventListener('uppa-linea228-visibility', handleLiveCardVisibility);
    };
  }, []);

  const effectiveLiveCardExpanded = isLiveCardExpanded || Boolean(isLiveCardExpandedProp);
  const shouldHideMapCornerButtons =
    effectiveLiveCardExpanded ||
    Boolean(isProfileMenuOpenProp) ||
    Boolean(hasAdBannerOffset && isLiveCardShowing);

  useEffect(() => {
    if (shouldHideMapCornerButtons) {
      setIsEventsPanelOpen(false);
      setIsEventFilterPanelOpen(false);
      setIsStopsPanelOpen(false);
    }
  }, [shouldHideMapCornerButtons]);

  const getEventCategoryKey = (type: any): string => {
    switch (type) {
      case 'bus_location':
      case 'ubicacion_colectivo':
        return 'bus_location';
      case 'accident':
      case 'accidente':
        return 'accident';
      case 'late':
      case 'demora':
        return 'late';
      case 'traffic':
      case 'congestion':
        return 'traffic';
      case 'corte':
      case 'desvio':
        return 'corte';
      case 'danger':
      case 'alerta':
      case 'peligro':
        return 'other';
      case 'control':
      case 'control_policial':
        return 'control';
      case 'breakdown':
      case 'desperfecto':
      case 'averia':
        return 'breakdown';
      case 'missed':
      case 'no_paro':
      case 'salteo':
        return 'missed';
      case 'inundacion':
        return 'inundacion';
      case 'moving':
      case 'servicio_normal':
      case 'con_asiento':
      case 'normal':
        return 'moving';
      default:
        return 'other';
    }
  };

  const handleRegisterEventFromDropdown = async (
    evOpt: {
      id: string;
      type: EventType;
      icon: string;
      label: string;
      subtitle: string;
      defaultTitle: string;
      colorClass: string;
      isPrimary?: boolean;
      isColectoraReport?: boolean;
    },
    overrideDirection?: BusDirection,
    overrideCorridor?: CorridorId
  ) => {
    if (gpsCalibrationStatus) return;

    // Desbloquear audio/voz en móvil sincrónicamente dentro del toque del usuario
    // ANTES de cualquier await (calibración GPS de hasta 3s) para que iOS/Android no expiren el gesto.
    unlockSoundEffectsOnUserGesture();
    unlockMobileVoiceOnUserGesture();

    const targetCorridor: CorridorId = overrideCorridor || currentCorridor;
    const isTargetZl = targetCorridor === 'zarate-lujan';
    const isTargetZe = targetCorridor === 'zarate-escobar';
    const isTarget194 = targetCorridor === 'linea-194';
    const isTarget204 = targetCorridor === 'linea-204';
    const isTargetLz = targetCorridor === 'lima-zarate';
    const isColectoraQuickReport = Boolean(evOpt.isColectoraReport);

    const currentLoc = userLocationRef.current;
    const hasRealUserGps = Boolean(
      currentLoc &&
        !currentLoc.isSimulated &&
        typeof currentLoc.lat === 'number' &&
        typeof currentLoc.lng === 'number'
    );
    const hasRecentRealUserGps = Boolean(
      hasRealUserGps &&
        (!currentLoc?.timestamp || Date.now() - currentLoc.timestamp <= 45000) &&
        (currentLoc?.accuracy ?? 9999) <= 500
    );

    const fallbackLat = hasRealUserGps ? currentLoc!.lat : isColectoraQuickReport ? COLECTORA_CIRCUIT_CENTROID[0] : 0;
    const fallbackLng = hasRealUserGps ? currentLoc!.lng : isColectoraQuickReport ? COLECTORA_CIRCUIT_CENTROID[1] : 0;
    const fallbackAccuracy = hasRealUserGps ? currentLoc!.accuracy || 25 : isColectoraQuickReport ? 35 : 9999;

    // Buscar si existe un reporte previo de colectivo del mismo corredor y sentido para deducir velocidad real
    const targetDir = overrideDirection || (evOpt.type === 'bus_location' ? busDirection : undefined);
    const previousBusReport = events.find((e) => {
      if (e.type !== 'bus_location') return false;
      const evCorridor: CorridorId = isZarateLujanEvent(e)
        ? 'zarate-lujan'
        : isZarateEscobarEvent(e)
        ? 'zarate-escobar'
        : isLinea194Event(e)
        ? 'linea-194'
        : isLinea204Event(e)
        ? 'linea-204'
        : isLimaZarateEvent(e)
        ? 'lima-zarate'
        : 'zarate-campana';
      if (evCorridor !== targetCorridor) return false;
      if (!e.createdAtMs || Date.now() - e.createdAtMs >= 360000) return false;
      return !targetDir || e.direction === targetDir || e.sentido === targetDir;
    });

    const initialSpeed = hasRealUserGps
      ? calculateRealBusSpeed(fallbackLat, fallbackLng, previousBusReport || null).speedKmH
      : 0;
    const initialHeading =
      calculateRealBusHeading().cardinalLabel !== '—'
        ? calculateRealBusHeading().cardinalLabel
        : formatHeadingCardinal(hasRealUserGps ? currentLoc?.heading : null);

    let preciseFix: Awaited<ReturnType<typeof captureMostPreciseGpsReading>>;
    if (isColectoraQuickReport && !hasRealUserGps) {
      preciseFix = {
        lat: COLECTORA_CIRCUIT_CENTROID[0],
        lng: COLECTORA_CIRCUIT_CENTROID[1],
        accuracyMeters: 25,
        samplesCollected: 1,
        discardedCount: 0,
        speedKmH: 0,
        headingDeg: null,
        headingCardinal: '—',
        rawSpeedMps: null,
        inferredDirection: null,
        withinTacticalMargin: true,
        usedRealGps: false,
        geoErrorCode: null,
      };
    } else {
      setGpsCalibrationStatus({
        samples: hasRecentRealUserGps ? 1 : 0,
        bestAccuracy: hasRealUserGps ? Math.round(fallbackAccuracy) : 999,
        speedKmH: initialSpeed,
        headingCardinal: initialHeading,
      });

      try {
        // Calibración táctica ±50m: hasta 8 lecturas GPS reales con fusión ponderada
        preciseFix = await captureMostPreciseGpsReading({
          fallbackLat,
          fallbackLng,
          fallbackAccuracy,
          fallbackSpeedMps: hasRealUserGps ? (currentLoc?.speed ?? null) : null,
          fallbackHeadingDeg: hasRealUserGps ? (currentLoc?.heading ?? null) : null,
          previousReport: previousBusReport
            ? {
                lat: previousBusReport.lat,
                lng: previousBusReport.lng,
                createdAtMs: previousBusReport.createdAtMs,
              }
            : null,
          maxDurationMs: 3000,
          targetSamples: 8,
          onProgress: ({ samplesCollected, bestAccuracyMeters, speedKmH, headingCardinal }) => {
            setGpsCalibrationStatus({
              samples: samplesCollected,
              bestAccuracy: bestAccuracyMeters,
              speedKmH,
              headingCardinal,
            });
          },
        });
      } finally {
        setGpsCalibrationStatus(null);
      }
    }

    const hasValidGpsFix =
      isColectoraQuickReport ||
      ((preciseFix.usedRealGps || hasRecentRealUserGps) &&
        Number.isFinite(preciseFix.lat) &&
        Number.isFinite(preciseFix.lng) &&
        !(preciseFix.lat === 0 && preciseFix.lng === 0) &&
        preciseFix.accuracyMeters <= 3500);

    if (!hasValidGpsFix) {
      const errorMsg =
        preciseFix.geoErrorCode === 1
          ? '📡 Permiso de GPS denegado. Activá la ubicación del teléfono para publicar coordenadas reales (±50m).'
          : preciseFix.accuracyMeters > 3500 && preciseFix.usedRealGps
          ? `📡 Señal GPS fuera de rango (±${preciseFix.accuracyMeters}m). Movete a cielo abierto o activá alta precisión.`
          : '📡 No se detectó GPS real del teléfono. Activá la geolocalización antes de marcar el punto.';
      setEventRegisteredToast(errorMsg);
      setTimeout(() => {
        setEventRegisteredToast(null);
      }, 5200);
      onRequestActivateGps?.();
      return;
    }

    const isNearColectora =
      Number.isFinite(preciseFix.lat) &&
      Number.isFinite(preciseFix.lng) &&
      getMinDistanceMetersToColectora(preciseFix.lat, preciseFix.lng) <= 900;
    const lat = isColectoraQuickReport && !isNearColectora ? COLECTORA_CIRCUIT_CENTROID[0] : preciseFix.lat;
    const lng = isColectoraQuickReport && !isNearColectora ? COLECTORA_CIRCUIT_CENTROID[1] : preciseFix.lng;

    // Sincronizar la posición real del usuario en la app para que el punto propio coincida exacto con el pin publicado
    if (preciseFix.usedRealGps) {
      onUpdateUserLocation?.({
        lat,
        lng,
        accuracy: preciseFix.accuracyMeters,
        speed: preciseFix.rawSpeedMps,
        heading: preciseFix.headingDeg,
        address: currentLoc?.address,
        timestamp: Date.now(),
        isSimulated: false,
      });
    }

    const rawDirection: BusDirection =
      overrideDirection ||
      (evOpt.type === 'bus_location'
        ? busDirection
        : preciseFix.inferredDirection ||
          (isTargetZl
            ? 'hacia_lujan'
            : isTargetZe
            ? 'hacia_escobar'
            : isTarget194
            ? 'hacia_once'
            : isTarget204
            ? 'hacia_escobar_204'
            : isTargetLz
            ? 'hacia_lima'
            : 'hacia_malvinas'));

    const directionToUse: BusDirection = isTargetZl
      ? rawDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_lujan'
      : isTargetZe
      ? rawDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_escobar'
      : isTarget194
      ? rawDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_once'
      : isTarget204
      ? rawDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_escobar_204'
      : isTargetLz
      ? rawDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_lima'
      : rawDirection === 'hacia_zarate'
      ? 'hacia_zarate'
      : 'hacia_malvinas';

    const dirFullLabel = isTargetZl
      ? directionToUse === 'hacia_zarate'
        ? 'de Luján hacia Zárate'
        : 'de Zárate hacia Luján'
      : isTargetZe
      ? directionToUse === 'hacia_zarate'
        ? 'de Escobar hacia Zárate'
        : 'de Zárate hacia Escobar'
      : isTarget194
      ? directionToUse === 'hacia_zarate'
        ? 'de Once hacia Zárate'
        : 'de Zárate hacia Once'
      : isTarget204
      ? directionToUse === 'hacia_zarate'
        ? 'Línea 204 de Escobar hacia Zárate'
        : 'Línea 204 de Zárate hacia Escobar'
      : isTargetLz
      ? directionToUse === 'hacia_zarate'
        ? 'de Lima hacia Zárate'
        : 'de Zárate hacia Lima'
      : directionToUse === 'hacia_zarate'
      ? 'de Campana hacia Zárate'
      : 'de Zárate hacia Malvinas';

    const dirTitleSuffix = isTargetZl
      ? directionToUse === 'hacia_zarate'
        ? 'De Luján hacia Zárate'
        : 'De Zárate hacia Luján'
      : isTargetZe
      ? directionToUse === 'hacia_zarate'
        ? 'De Escobar hacia Zárate'
        : 'De Zárate hacia Escobar'
      : isTarget194
      ? directionToUse === 'hacia_zarate'
        ? 'De Once hacia Zárate'
        : 'De Zárate hacia Once'
      : isTarget204
      ? directionToUse === 'hacia_zarate'
        ? 'Línea 204 · De Escobar hacia Zárate'
        : 'Línea 204 · De Zárate hacia Escobar'
      : isTargetLz
      ? directionToUse === 'hacia_zarate'
        ? 'De Lima hacia Zárate'
        : 'De Zárate hacia Lima'
      : directionToUse === 'hacia_zarate'
      ? 'De Campana hacia Zárate'
      : 'De Zárate hacia Malvinas';

    const now = Date.now();
    const customNoteTrimmed = eventCustomNote.trim();
    const note = isColectoraQuickReport
      ? customNoteTrimmed
        ? `${evOpt.defaultTitle} · ${customNoteTrimmed}`
        : evOpt.subtitle
      : customNoteTrimmed || evOpt.subtitle;
    const title = isColectoraQuickReport
      ? evOpt.defaultTitle
      : evOpt.type === 'bus_location'
      ? `Ubicación de colectivo ahora · ${dirTitleSuffix}`
      : `${evOpt.label} (${
          isTargetZl
            ? 'Zárate–Luján'
            : isTargetZe
            ? 'Zárate–Escobar'
            : isTarget194
            ? 'Línea 194 · Zárate–Once'
            : isTarget204
            ? 'Línea 204 · Zárate–Escobar'
            : isTargetLz
            ? 'Lima–Zárate'
            : 'Zárate–Campana'
        })`;

    const resolvedRouteId = isTargetZl
      ? ZARATE_LUJAN_ROUTE_ID
      : isTargetZe
      ? ZARATE_ESCOBAR_ROUTE_ID
      : isTarget194
      ? LINEA_194_ROUTE_ID
      : isTarget204
      ? LINEA_204_ROUTE_ID
      : isTargetLz
      ? LIMA_ZARATE_ROUTE_ID
      : selectedRouteId &&
        selectedRouteId !== ZARATE_LUJAN_ROUTE_ID &&
        selectedRouteId !== ZARATE_ESCOBAR_ROUTE_ID &&
        selectedRouteId !== LINEA_194_ROUTE_ID &&
        selectedRouteId !== LINEA_204_ROUTE_ID &&
        selectedRouteId !== LIMA_ZARATE_ROUTE_ID
      ? selectedRouteId
      : 'route-zarate-malvinas';

    const newEvent: Omit<MapEvent, 'id' | 'confirmations' | 'confirmedByUserIds' | 'reportedAt'> = {
      routeId: resolvedRouteId,
      ruta: isTargetZl
        ? 'zarate-lujan'
        : isTargetZe
        ? 'zarate-escobar'
        : isTarget194
        ? 'linea-194'
        : isTarget204
        ? 'linea-204'
        : isTargetLz
        ? 'lima-zarate'
        : 'campana-zarate',
      type: evOpt.type,
      title,
      description: note,
      lat,
      lng,
      reportedBy: currentUserName || 'Vecino UPPA',
      reportedByUserId: currentUserId || 'usr-vecino',
      direction: directionToUse,
      sentido: directionToUse,
      velocidadKmH: preciseFix.speedKmH,
      rumboGrados: preciseFix.headingDeg,
      rumboCardinal: preciseFix.headingCardinal,
      precisionMetros: preciseFix.accuracyMeters,
      lecturasGps: preciseFix.samplesCollected,
      createdAtMs: now,
      expiresAtMs: computeEventExpiresAtMs(evOpt.type, now),
      isVerified: true,
      estado: 'activo',
    };

    if (onAddEvent) {
      onAddEvent(newEvent);
    }

    if (mapInstanceRef.current) {
      if (isColectoraQuickReport) {
        const bounds = L.latLngBounds(COLECTORA_CIRCUIT_COORDINATES);
        mapInstanceRef.current.fitBounds(bounds, { padding: [36, 36], maxZoom: 17, animate: true });
        triggerRotondaIndicatorRef.current();
      } else if (evOpt.type === 'bus_location') {
        mapInstanceRef.current.flyTo([lat, lng], 15, { animate: true });
      } else {
        const currentZoom = mapInstanceRef.current.getZoom();
        mapInstanceRef.current.flyTo([lat, lng], Math.max(currentZoom, 14), { animate: true });
        if (
          isColectoraMapEvent({
            ...newEvent,
            id: 'preview-colectora',
            confirmations: 1,
            confirmedByUserIds: [],
            reportedAt: 'Recién',
          })
        ) {
          triggerRotondaIndicatorRef.current();
        }
      }
    }

    try {
      unlockSoundEffectsOnUserGesture();
      unlockMobileVoiceOnUserGesture({ skipAudioElement: true });
      playMicroSound(evOpt.type === 'bus_location' ? 'driver_near' : 'step_progress');
      const speechText =
        evOpt.type === 'bus_location'
          ? `Colectivo ${dirFullLabel} registrado en el mapa. Velocidad: ${preciseFix.speedKmH} kilómetros por hora.`
          : `Evento publicado en el mapa para todos los usuarios en ${
              isTargetZl
                ? 'Zárate Luján'
                : isTargetZe
                ? 'Zárate Escobar'
                : isTarget194
                ? 'Línea 194 Zárate Once'
                : isTarget204
                ? 'Línea 204 Zárate Escobar'
                : isTargetLz
                ? 'Lima Zárate'
                : 'Zárate Campana'
            }: ${evOpt.label}`;
      speakAnnouncementReliable(speechText);
    } catch {}

    const headingSuffix =
      preciseFix.headingCardinal && preciseFix.headingCardinal !== '—'
        ? ` · Rumbo ${preciseFix.headingCardinal}`
        : '';
    const precisionSuffix = preciseFix.withinTacticalMargin
      ? ` · 🎯 ±${preciseFix.accuracyMeters}m ≤50m (${preciseFix.samplesCollected} lect.)`
      : ` · 📡 ±${preciseFix.accuracyMeters}m (${preciseFix.samplesCollected} lect.)`;
    const toastMessage =
      evOpt.type === 'bus_location'
        ? `¡📍 Colectivo ${dirFullLabel} · ${preciseFix.speedKmH} km/h${headingSuffix}${precisionSuffix}!`
        : `¡${evOpt.icon} ${title} fijado en el Mapa para todos los usuarios!`;

    setEventRegisteredToast(toastMessage);
    setTimeout(() => {
      setEventRegisteredToast(null);
    }, 4800);

    setEventCustomNote('');
    setIsEventsPanelOpen(false);
    resetHideTimer();
  };

  // Re-start 8s exposure timer on mount (e.g. when returning from another section/tab)
  useEffect(() => {
    resetHideTimer();
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  const handleCardMouseEnter = () => {
    setIsHoveringCards(true);
    setAreCardsVisible(true);
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const handleCardMouseLeave = () => {
    setIsHoveringCards(false);
    resetHideTimer();
  };

  const totalRoute: TransitRoute = routes.find((r) => r.id === 'route-zarate-malvinas') || routes.find((r) => r.stops.length > 30) || {
    id: 'route-zarate-malvinas',
    name: 'Linea 228(Malvinas-Zarate)',
    shortName: 'Linea 228(Malvinas-Zarate)',
    code: '228',
    description: 'Recorrido oficial completo desde Barrio Malvinas pasando por Las Campanas, Ariel del Plata, Colectora Panamericana, Casco Céntrico y RP 6 hasta Zárate Centro.',
    color: '#06b6d4',
    status: 'normal',
    frequencyMinutes: 12,
    currentDelayMinutes: 0,
    lastUpdated: 'En vivo',
    coordinates: LINEA_228_COORDINATES,
    stops: LINEA_228_STOPS,
  };
  const trainStopsList: BusStop[] = MITRE_FULL_ROUTE_STATIONS.map((st, idx) => ({
    id: `mitre-${st.id}`,
    name: st.name,
    lat: st.lat,
    lng: st.lng,
    sequence: idx + 1,
    zone: st.zone,
    description: st.details,
  }));
  const corridorStopsList: BusStop[] = isTrainCorridorActive
    ? trainStopsList
    : currentCorridor === 'zarate-lujan'
    ? ZARATE_LUJAN_STOPS
    : currentCorridor === 'zarate-escobar'
    ? ZARATE_ESCOBAR_STOPS
    : currentCorridor === 'linea-194'
    ? LINEA_194_STOPS
    : currentCorridor === 'linea-204'
    ? LINEA_204_STOPS
    : currentCorridor === 'lima-zarate'
    ? LIMA_ZARATE_STOPS
    : LINEA_228_STOPS;
  const corridorStopRoute: TransitRoute = isTrainCorridorActive
    ? {
        ...totalRoute,
        id: 'route-mitre-trenes',
        name: 'Línea Mitre · Estaciones de Trenes',
        shortName: 'Estaciones de Trenes',
        color: '#38bdf8',
        coordinates: MITRE_FULL_ROUTE_STATIONS.map((s) => [s.lat, s.lng] as [number, number]),
        stops: trainStopsList,
      }
    : currentCorridor === 'zarate-lujan'
    ? routes.find((r) => r.id === ZARATE_LUJAN_ROUTE_ID) || {
        ...totalRoute,
        id: ZARATE_LUJAN_ROUTE_ID,
        name: 'Línea 228 · Zárate ↔ Luján',
        shortName: 'Zárate - Luján',
        color: ZARATE_LUJAN_ROUTE_COLOR,
        coordinates: ZARATE_LUJAN_COORDINATES,
        stops: ZARATE_LUJAN_STOPS,
      }
    : currentCorridor === 'zarate-escobar'
    ? routes.find((r) => r.id === ZARATE_ESCOBAR_ROUTE_ID) || {
        ...totalRoute,
        id: ZARATE_ESCOBAR_ROUTE_ID,
        name: 'Línea 228 · Zárate ↔ Escobar',
        shortName: 'Zárate - Escobar',
        color: ZARATE_ESCOBAR_ROUTE_COLOR,
        coordinates: ZARATE_ESCOBAR_COORDINATES,
        stops: ZARATE_ESCOBAR_STOPS,
      }
    : currentCorridor === 'linea-194'
    ? routes.find((r) => r.id === LINEA_194_ROUTE_ID) || {
        ...totalRoute,
        id: LINEA_194_ROUTE_ID,
        name: 'Línea 194 · Zárate ↔ Once',
        shortName: 'Línea 194 · Zárate ↔ Once',
        color: LINEA_194_ROUTE_COLOR,
        coordinates: LINEA_194_COORDINATES,
        stops: LINEA_194_STOPS,
      }
    : currentCorridor === 'linea-204'
    ? routes.find((r) => r.id === LINEA_204_ROUTE_ID) || {
        ...totalRoute,
        id: LINEA_204_ROUTE_ID,
        name: 'Línea 204 · Terminal Zárate ↔ Terminal Escobar',
        shortName: 'Línea 204 · Zárate ↔ Escobar',
        color: LINEA_204_ROUTE_COLOR,
        coordinates: LINEA_204_COORDINATES,
        stops: LINEA_204_STOPS,
      }
    : currentCorridor === 'lima-zarate'
    ? routes.find((r) => r.id === LIMA_ZARATE_ROUTE_ID) || {
        ...totalRoute,
        id: LIMA_ZARATE_ROUTE_ID,
        name: 'Corredor Lima ↔ Zárate',
        shortName: 'Lima ↔ Zárate',
        color: LIMA_ZARATE_ROUTE_COLOR,
        coordinates: LIMA_ZARATE_COORDINATES,
        stops: LIMA_ZARATE_STOPS,
      }
    : totalRoute;
  const activeRoute = totalRoute;
  const nearestBus = liveBuses[0];

  const createResilientTileLayer = (styleKey: 'streets' | 'tesla-dark' | 'osm') => {
    const config = TILE_PROVIDERS[styleKey];
    const layer = L.tileLayer(config.url, {
      maxZoom: config.maxZoom,
      subdomains: config.subdomains,
      attribution: config.attribution,
    });

    layer.on('tileerror', (errorEvent: any) => {
      if (config.fallbackUrl && errorEvent.tile && !errorEvent.tile.dataset.fallbackTried) {
        errorEvent.tile.dataset.fallbackTried = 'true';
        const coords = errorEvent.coords;
        const sub = config.subdomains[Math.floor(Math.random() * config.subdomains.length)] || 'a';
        errorEvent.tile.src = config.fallbackUrl
          .replace('{s}', sub)
          .replace('{z}', coords.z.toString())
          .replace('{x}', coords.x.toString())
          .replace('{y}', coords.y.toString())
          .replace('{r}', '');
      }
    });

    return layer;
  };

  // Map Initialization
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: MAP_CONFIG.DEFAULT_CENTER,
      zoom: 12,
      zoomControl: false,
      attributionControl: false,
    });

    // Initialise with 'streets' (Calles & Rutas LocationIQ)
    const baseTile = createResilientTileLayer('streets').addTo(map);
    tileLayerRef.current = baseTile;

    polylinesLayerRef.current = L.layerGroup().addTo(map);
    stopsLayerRef.current = L.layerGroup().addTo(map);
    eventsLayerRef.current = L.layerGroup().addTo(map);
    busesLayerRef.current = L.layerGroup().addTo(map);
    taxisLayerRef.current = L.layerGroup().addTo(map);
    userMarkerRef.current = L.layerGroup().addTo(map);
    trajectoryLayerRef.current = L.layerGroup().addTo(map);
    stopTrajectoryLayerRef.current = L.layerGroup().addTo(map);
    passengerTrackingLayerRef.current = L.layerGroup().addTo(map);
    gasStationsLayerRef.current = L.layerGroup().addTo(map);
    schoolsLayerRef.current = L.layerGroup().addTo(map);
    hospitalsLayerRef.current = L.layerGroup().addTo(map);
    trainStationsLayerRef.current = L.layerGroup().addTo(map);
    zarateLujanLayerRef.current = L.layerGroup().addTo(map);
    zarateEscobarLayerRef.current = L.layerGroup().addTo(map);
    linea194LayerRef.current = L.layerGroup().addTo(map);
    linea204LayerRef.current = L.layerGroup().addTo(map);
    limaZarateLayerRef.current = L.layerGroup().addTo(map);
    colectoraLayerRef.current = L.layerGroup().addTo(map);
    rotondaVehiclesLayerRef.current = L.layerGroup().addTo(map);
    rotondaBadgeLayerRef.current = L.layerGroup().addTo(map);
    riverLevelLayerRef.current = L.layerGroup().addTo(map);
    setMapZoomLevel(map.getZoom());

    mapInstanceRef.current = map;

    const handleMapUserAction = () => {
      resetHideTimerRef.current();
    };

    let lastRotondaApproachPing = 0;
    const handleMapRotondaApproach = (e: L.LeafletMouseEvent) => {
      if (!e?.latlng) return;
      if (getMinDistanceMetersToColectora(e.latlng.lat, e.latlng.lng) <= 130) {
        const nowPing = Date.now();
        if (nowPing - lastRotondaApproachPing >= 650) {
          lastRotondaApproachPing = nowPing;
          triggerRotondaIndicatorRef.current();
        }
      }
    };
    const handleMapRotondaTouch = (e: L.LeafletMouseEvent) => {
      if (!e?.latlng) return;
      if (getMinDistanceMetersToColectora(e.latlng.lat, e.latlng.lng) <= 130) {
        triggerRotondaIndicatorRef.current();
      }
    };

    const handleZoomSync = () => {
      if (mapInstanceRef.current) {
        setMapZoomLevel(mapInstanceRef.current.getZoom());
      }
    };

    map.on('click', handleMapUserAction);
    map.on('click', handleMapRotondaTouch);
    map.on('mousemove', handleMapRotondaApproach);
    map.on('mousedown', handleMapUserAction);
    map.on('touchstart', handleMapUserAction);
    map.on('dragstart', handleMapUserAction);
    map.on('zoomstart', handleMapUserAction);
    map.on('zoomend', handleZoomSync);

    const handleResize = () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize();
      }
    };
    window.addEventListener('resize', handleResize);
    const initialResizeTimer = setTimeout(handleResize, 250);

    return () => {
      clearTimeout(initialResizeTimer);
      window.removeEventListener('resize', handleResize);
      map.off('click', handleMapUserAction);
      map.off('click', handleMapRotondaTouch);
      map.off('zoomend', handleZoomSync);
      map.off('mousemove', handleMapRotondaApproach);
      map.off('mousedown', handleMapUserAction);
      map.off('touchstart', handleMapUserAction);
      map.off('dragstart', handleMapUserAction);
      map.off('zoomstart', handleMapUserAction);
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update Base Tile Layer
  useEffect(() => {
    if (!mapInstanceRef.current || !tileLayerRef.current) return;
    const map = mapInstanceRef.current;

    map.removeLayer(tileLayerRef.current);
    const newBase = createResilientTileLayer(activeTileStyle).addTo(map);

    newBase.bringToBack();
    tileLayerRef.current = newBase;
  }, [activeTileStyle]);

  // Weather Radar Layer
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    if (showWeatherRadar) {
      if (!weatherLayerRef.current) {
        weatherLayerRef.current = L.tileLayer(TILE_PROVIDERS['weather-radar'].url, {
          maxZoom: 18,
          opacity: 0.65,
        });
      }
      weatherLayerRef.current.addTo(map);
    } else {
      if (weatherLayerRef.current && map.hasLayer(weatherLayerRef.current)) {
        map.removeLayer(weatherLayerRef.current);
      }
    }
  }, [showWeatherRadar]);

  // Gas Stations Markers Layer (Toggleable via right-side icon)
  useEffect(() => {
    if (!mapInstanceRef.current || !gasStationsLayerRef.current) return;
    const layer = gasStationsLayerRef.current;
    layer.clearLayers();

    if (!showGasStations) return;

    GAS_STATIONS_DATA.forEach((station) => {
      const safeStationShort = escapeHtml(station.name.split('(')[0].trim());
      const safeStationName = escapeHtml(station.name);
      const safeStationCategory = escapeHtml(station.categoryName);
      const safeStationAddress = escapeHtml(station.address);
      const safeStationZone = escapeHtml(station.zone);
      const safeStationDetails = escapeHtml(station.details);
      const icon = L.divIcon({
        className: 'custom-gas-marker',
        html: `
          <div class="relative flex items-center justify-center cursor-pointer group">
            <div class="w-8 h-8 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 border-2 border-white text-slate-950 flex items-center justify-center text-sm shadow-[0_0_15px_rgba(245,158,11,0.6)] font-bold transition-transform group-hover:scale-125">
              ⛽
            </div>
            <div class="absolute -bottom-5 bg-black/90 text-amber-300 text-[9px] font-bold px-1.5 py-0.2 rounded-md border border-amber-400/40 whitespace-nowrap shadow-md pointer-events-none">
              ${safeStationShort}
            </div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([station.lat, station.lng], { icon });
      marker.bindPopup(`
        <div style="font-family: inherit; padding: 4px; color: #0f172a; max-width: 240px;">
          <div style="font-size: 13px; font-weight: 800; display: flex; align-items: center; gap: 4px; color: #0f172a;">
            <span>⛽</span> <span>${safeStationName}</span>
          </div>
          <div style="font-size: 10px; color: #d97706; font-weight: 800; text-transform: uppercase; margin-top: 2px;">
            ${safeStationCategory}
          </div>
          <div style="font-size: 11px; color: #334155; margin-top: 4px; line-height: 1.3;">
            ${safeStationAddress} <span style="color: #64748b;">(${safeStationZone})</span>
          </div>
          <div style="font-size: 10.5px; color: #475569; margin-top: 4px; background: #f8fafc; padding: 4px 6px; border-radius: 6px; border: 1px solid #e2e8f0;">
            ${safeStationDetails}
          </div>
          <div style="margin-top: 8px;">
            <a href="https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}" target="_blank" rel="noopener noreferrer" title="Abrir Google Maps" style="display: block; text-align: center; background: #FFF19A; color: #101114; font-size: 11px; font-weight: 800; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
              Llevarme a esta Estación ➔
            </a>
          </div>
        </div>
      `);
      marker.addTo(layer);
    });
  }, [showGasStations]);

  // Schools & Educational Institutions Markers Layer (Toggleable via right-side icon)
  useEffect(() => {
    if (!mapInstanceRef.current || !schoolsLayerRef.current) return;
    const layer = schoolsLayerRef.current;
    layer.clearLayers();

    if (!showSchools) return;

    SCHOOLS_DATA.forEach((school) => {
      const safeSchoolShort = escapeHtml(school.name.split('(')[0].trim());
      const safeSchoolName = escapeHtml(school.name);
      const safeSchoolCategory = escapeHtml(school.categoryName);
      const safeSchoolAddress = escapeHtml(school.address);
      const safeSchoolZone = escapeHtml(school.zone);
      const safeSchoolDetails = escapeHtml(school.details);
      const icon = L.divIcon({
        className: 'custom-school-marker',
        html: `
          <div class="relative flex items-center justify-center cursor-pointer group">
            <div class="w-8 h-8 rounded-2xl bg-gradient-to-br from-indigo-500 to-sky-500 border-2 border-white text-white flex items-center justify-center text-sm shadow-[0_0_15px_rgba(99,102,241,0.6)] font-bold transition-transform group-hover:scale-125">
              🏫
            </div>
            <div class="absolute -bottom-5 bg-black/90 text-indigo-200 text-[9px] font-bold px-1.5 py-0.2 rounded-md border border-indigo-400/40 whitespace-nowrap shadow-md pointer-events-none">
              ${safeSchoolShort}
            </div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([school.lat, school.lng], { icon });
      marker.bindPopup(`
        <div style="font-family: inherit; padding: 4px; color: #0f172a; max-width: 240px;">
          <div style="font-size: 13px; font-weight: 800; display: flex; align-items: center; gap: 4px; color: #0f172a;">
            <span>🏫</span> <span>${safeSchoolName}</span>
          </div>
          <div style="font-size: 10px; color: #4f46e5; font-weight: 800; text-transform: uppercase; margin-top: 2px;">
            ${safeSchoolCategory}
          </div>
          <div style="font-size: 11px; color: #334155; margin-top: 4px; line-height: 1.3;">
            ${safeSchoolAddress} <span style="color: #64748b;">(${safeSchoolZone})</span>
          </div>
          <div style="font-size: 10.5px; color: #475569; margin-top: 4px; background: #f8fafc; padding: 4px 6px; border-radius: 6px; border: 1px solid #e2e8f0;">
            ${safeSchoolDetails}
          </div>
          <div style="margin-top: 8px;">
            <a href="https://www.google.com/maps/dir/?api=1&destination=${school.lat},${school.lng}" target="_blank" rel="noopener noreferrer" title="Abrir Google Maps" style="display: block; text-align: center; background: #FFF19A; color: #101114; font-size: 11px; font-weight: 800; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
              Llevarme a esta Escuela ➔
            </a>
          </div>
        </div>
      `);
      marker.addTo(layer);
    });
  }, [showSchools]);

  // Hospitals & Health Centers Markers Layer (Toggleable via top-bar icon)
  useEffect(() => {
    if (!mapInstanceRef.current || !hospitalsLayerRef.current) return;
    const layer = hospitalsLayerRef.current;
    layer.clearLayers();

    if (!showHospitals) return;

    const seenCoordCounts = new Map<string, number>();

    HOSPITALS_DATA.forEach((hospital) => {
      const coordKey = `${hospital.lat.toFixed(5)}_${hospital.lng.toFixed(5)}`;
      const dupIndex = seenCoordCounts.get(coordKey) ?? 0;
      seenCoordCounts.set(coordKey, dupIndex + 1);

      const markerLat = hospital.lat + dupIndex * 0.00018;
      const markerLng = hospital.lng + dupIndex * 0.00018;

      const icon = L.divIcon({
        className: 'custom-hospital-marker',
        html: `
          <div class="relative flex items-center justify-center cursor-pointer group">
            <div class="w-8 h-8 rounded-2xl bg-gradient-to-br from-rose-500 to-red-600 border-2 border-white text-white flex items-center justify-center text-sm shadow-[0_0_15px_rgba(244,63,94,0.6)] font-bold transition-transform group-hover:scale-125">
              🏥
            </div>
            <div class="absolute -bottom-5 bg-black/90 text-rose-200 text-[9px] font-bold px-1.5 py-0.2 rounded-md border border-rose-400/40 whitespace-nowrap shadow-md pointer-events-none">
              ${escapeHtml(hospital.name.split('(')[0].trim())}
            </div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([markerLat, markerLng], { icon });
      marker.bindPopup(`
        <div style="font-family: inherit; padding: 4px; color: #0f172a; max-width: 240px;">
          <div style="font-size: 13px; font-weight: 800; display: flex; align-items: center; gap: 4px; color: #0f172a;">
            <span>🏥</span> <span>${escapeHtml(hospital.name)}</span>
          </div>
          <div style="font-size: 10px; color: #e11d48; font-weight: 800; text-transform: uppercase; margin-top: 2px;">
            ${escapeHtml(hospital.categoryName)}
          </div>
          <div style="font-size: 11px; color: #334155; margin-top: 4px; line-height: 1.3;">
            ${escapeHtml(hospital.address)} <span style="color: #64748b;">(${escapeHtml(hospital.zone)})</span>
          </div>
          <div style="font-size: 10.5px; color: #475569; margin-top: 4px; background: #f8fafc; padding: 4px 6px; border-radius: 6px; border: 1px solid #e2e8f0;">
            ${escapeHtml(hospital.details)}
          </div>
          <div style="margin-top: 8px;">
            <a href="https://www.google.com/maps/dir/?api=1&destination=${hospital.lat},${hospital.lng}" target="_blank" rel="noopener noreferrer" title="Abrir Google Maps" style="display: block; text-align: center; background: #FFF19A; color: #101114; font-size: 11px; font-weight: 800; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
              Llevarme a este Hospital ➔
            </a>
          </div>
        </div>
      `);
      marker.addTo(layer);
    });
  }, [showHospitals]);

  // Train Stations & Full Railway Route Layer (Zárate -> V. Ballester -> Comb. a Retiro)
  // Se habilita únicamente al activar "Mostrar estaciones de trenes" y titila en vivo según horario Mitre
  useEffect(() => {
    if (!mapInstanceRef.current || !trainStationsLayerRef.current) return;
    const layer = trainStationsLayerRef.current;
    layer.clearLayers();

    if (!showTrainStations) return;

    const nowDate = new Date();
    const isMitreServiceInterrupted = Boolean(mitreOfficialState?.isServiceInterruptedNow);
    const officialPauseReason =
      mitreOfficialState?.pauseReasonLabel ||
      mitreOfficialState?.notice?.primaryTitle ||
      'Servicio interrumpido';

    // 1. Trazado ferroviario completo desde Zárate hasta Comb. a Retiro
    const branchZarateBallesterCoords: [number, number][] = MITRE_FULL_ROUTE_STATIONS.slice(0, 11).map(
      (s) => [s.lat, s.lng]
    );
    const comboRetiroCoords: [number, number][] = MITRE_FULL_ROUTE_STATIONS.slice(10).map(
      (s) => [s.lat, s.lng]
    );

    // Base oscura + vía celeste principal (o pausada en rojo si el servicio está interrumpido)
    L.polyline(branchZarateBallesterCoords, {
      color: '#101114',
      weight: 8,
      opacity: 0.85,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    const ramalLine = L.polyline(branchZarateBallesterCoords, {
      color: isMitreServiceInterrupted ? '#f43f5e' : '#38bdf8',
      weight: 4,
      opacity: isMitreServiceInterrupted ? 0.78 : 0.95,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    L.polyline(branchZarateBallesterCoords, {
      color: isMitreServiceInterrupted ? '#fecdd3' : '#e0f2fe',
      weight: 1.5,
      opacity: isMitreServiceInterrupted ? 0.55 : 0.7,
      dashArray: '6, 10',
    }).addTo(layer);

    ramalLine.bindTooltip(
      isMitreServiceInterrupted
        ? `⛔ Línea Mitre · ${escapeHtml(officialPauseReason)} (animación en pausa)`
        : '🚆 Línea Mitre · Ramal Zárate – V. Ballester',
      {
        sticky: true,
        className: 'uppa-map-tooltip',
      }
    );

    // Conexión V. Ballester -> Comb. a Retiro
    L.polyline(comboRetiroCoords, {
      color: '#101114',
      weight: 7,
      opacity: 0.8,
      lineCap: 'round',
    }).addTo(layer);

    const retiroLine = L.polyline(comboRetiroCoords, {
      color: isMitreServiceInterrupted ? '#fda4af' : '#FFF19A',
      weight: 3.5,
      opacity: isMitreServiceInterrupted ? 0.7 : 0.92,
      dashArray: '9, 7',
      lineCap: 'round',
    }).addTo(layer);

    retiroLine.bindTooltip(
      isMitreServiceInterrupted
        ? `⛔ Combinación Eléctrica Mitre · En pausa (${escapeHtml(officialPauseReason)})`
        : '🚆 Combinación Eléctrica Mitre · V. Ballester ↔ Retiro',
      {
        sticky: true,
        className: 'uppa-map-tooltip',
      }
    );

    // 2. Trenes actualmente en circulación sobre la traza (en pausa si el servicio está interrumpido)
    const activeTrains = isMitreServiceInterrupted
      ? []
      : getActiveInTransitTrainsOnTrack(nowDate);
    activeTrains.forEach((tr) => {
      L.polyline(
        [
          [tr.fromStation.lat, tr.fromStation.lng],
          [tr.toStation.lat, tr.toStation.lng],
        ],
        {
          color: '#10b981',
          weight: 5.5,
          opacity: 0.9,
          lineCap: 'round',
        }
      ).addTo(layer);

      const dirLabel =
        tr.service.direction === 'hacia_zarate' ? 'Rumbo a Zárate' : 'Rumbo a V. Ballester';
      const trainIcon = L.divIcon({
        className: 'custom-live-train-marker',
        html: `
          <div class="relative flex items-center justify-center pointer-events-auto">
            <div class="px-2 py-0.5 rounded-full bg-emerald-500 border-2 border-white text-[#101114] text-[10px] font-black shadow-[0_0_16px_rgba(16,185,129,0.95)] flex items-center gap-1 whitespace-nowrap train-blink-arrived">
              <span>🚆</span>
              <span>N° ${escapeHtml(tr.service.trainNo)}</span>
            </div>
          </div>
        `,
        iconSize: [74, 24],
        iconAnchor: [37, 12],
      });

      const trainMarker = L.marker([tr.lat, tr.lng], {
        icon: trainIcon,
        zIndexOffset: 650,
      }).addTo(layer);

      trainMarker.bindTooltip(
        `<div style="font-size:11px;font-weight:800;color:#ffffff;">
          🚆 Tren N° ${escapeHtml(tr.service.trainNo)} en recorrido<br/>
          <span style="color:#6ee7b7;">${escapeHtml(dirLabel)}</span> · ${escapeHtml(tr.fromStation.shortName)} (${escapeHtml(tr.fromTime)}) → ${escapeHtml(tr.toStation.shortName)} (${escapeHtml(tr.toTime)})
        </div>`,
        { direction: 'top', offset: [0, -10], className: 'uppa-map-tooltip' }
      );
    });

    // Estilo por nivel de proximidad (idéntico a "Servicio Inteligente · Estación Campana")
    const getTierVisual = (tier: TrainStationProximityTier, isRetiroCombo?: boolean) => {
      switch (tier) {
        case 'arrived_now':
          return {
            circleClass: 'bg-emerald-500 border-white text-[#101114] train-blink-arrived',
            badgeClass: 'bg-emerald-950/95 text-emerald-300 border-emerald-400',
            dotColor: '#10b981',
            statusLabel: 'PASANDO AHORA',
          };
        case 'imminent':
          return {
            circleClass: 'bg-[#FFF19A] border-amber-400 text-[#101114] train-blink-imminent',
            badgeClass: 'bg-amber-950/95 text-[#FFF19A] border-amber-400',
            dotColor: '#FFF19A',
            statusLabel: 'ARRIBO INMINENTE',
          };
        case 'approaching':
          return {
            circleClass: 'bg-orange-500 border-orange-200 text-white train-blink-approaching',
            badgeClass: 'bg-orange-950/95 text-orange-200 border-orange-400',
            dotColor: '#f97316',
            statusLabel: 'ACERCÁNDOSE',
          };
        case 'upcoming':
          return {
            circleClass: 'bg-sky-500 border-sky-200 text-white train-blink-upcoming',
            badgeClass: 'bg-sky-950/95 text-sky-200 border-sky-400',
            dotColor: '#38bdf8',
            statusLabel: 'PRÓXIMO TREN',
          };
        default:
          return {
            circleClass: isRetiroCombo
              ? 'bg-gradient-to-br from-amber-500 to-yellow-600 border-[#FFF19A] text-[#101114]'
              : 'bg-gradient-to-br from-sky-600 to-blue-800 border-sky-300/80 text-white',
            badgeClass: isRetiroCombo
              ? 'bg-[#101114]/95 text-[#FFF19A] border-[#FFF19A]/70'
              : 'bg-black/95 text-sky-200 border-sky-400/60',
            dotColor: '#94a3b8',
            statusLabel: 'EN SERVICIO',
          };
      }
    };

    // 3. Marcadores circulares de las 12 estaciones (titilan en vivo o quedan estáticos en pausa si el servicio está interrumpido)
    MITRE_FULL_ROUTE_STATIONS.forEach((station) => {
      const live = getStationLiveStatus(station.id, nowDate);
      const visual = isMitreServiceInterrupted
        ? {
            circleClass: 'bg-rose-950/90 border-rose-400/80 text-rose-200',
            badgeClass: 'bg-[#101114]/95 text-rose-200 border-rose-400/70',
            dotColor: '#fb7185',
            statusLabel: 'SERVICIO EN PAUSA',
          }
        : getTierVisual(live.tier, station.isRetiroCombo);
      const isActiveBlink =
        !isMitreServiceInterrupted &&
        (live.tier === 'arrived_now' ||
          live.tier === 'imminent' ||
          live.tier === 'approaching' ||
          live.tier === 'upcoming');

      const sizeClass = station.isMainHub ? 'w-9 h-9 text-sm' : 'w-7 h-7 text-xs';
      const iconSizePx = station.isMainHub ? 36 : 28;

      const liveTimeChip = live.activeTrigger
        ? live.tier === 'arrived_now'
          ? `● ${live.activeTrigger.timeStr}`
          : `${live.activeTrigger.timeStr} (${live.activeTrigger.diffMins}m)`
        : '';

      const icon = L.divIcon({
        className: 'custom-train-station-marker',
        html: `
          <div class="relative flex items-center justify-center cursor-pointer group">
            <div class="${sizeClass} rounded-full border-2 flex items-center justify-center font-bold shadow-[0_0_14px_rgba(14,165,233,0.6)] transition-transform group-hover:scale-125 ${visual.circleClass}">
              🚆
            </div>
            <div class="absolute -bottom-5 px-1.5 py-0.2 rounded-md border text-[9px] font-black whitespace-nowrap shadow-md pointer-events-none flex items-center gap-1 ${visual.badgeClass}">
              <span>${escapeHtml(station.shortName)}</span>
              ${
                isMitreServiceInterrupted
                  ? `<span style="color:#fda4af;">· EN PAUSA</span>`
                  : isActiveBlink && liveTimeChip
                  ? `<span style="color:${visual.dotColor};">· ${escapeHtml(liveTimeChip)}</span>`
                  : ''
              }
            </div>
          </div>
        `,
        iconSize: [iconSizePx, iconSizePx],
        iconAnchor: [iconSizePx / 2, iconSizePx / 2],
      });

      const targetScheduleStationId = station.isRetiroCombo ? 'villa_ballester' : station.id;
      const dayLabel = TRAIN_DAY_LABELS[live.dayType].shortLabel;

      const liveBannerHtml = isMitreServiceInterrupted
        ? `
          <div style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#1f1215;border:1.5px solid #fb7185;">
            <div style="font-size:10px;font-weight:900;color:#fda4af;text-transform:uppercase;letter-spacing:0.04em;">
              ⛔ ${escapeHtml(officialPauseReason)}
            </div>
            <div style="font-size:10.5px;color:#ffe4e6;margin-top:2px;">
              Recorrido en pausa hasta que se normalice el servicio oficial.
            </div>
          </div>
        `
        : live.activeTrigger
        ? `
          <div style="margin-top:6px;padding:6px 8px;border-radius:8px;background:#101114;border:1.5px solid ${visual.dotColor};">
            <div style="font-size:10px;font-weight:900;color:${visual.dotColor};text-transform:uppercase;letter-spacing:0.04em;">
              ● ${visual.statusLabel} · Tren N° ${escapeHtml(live.activeTrigger.service.trainNo)}
            </div>
            <div style="font-size:11px;font-weight:700;color:#ffffff;margin-top:2px;">
              ${
                live.activeTrigger.service.direction === 'hacia_zarate'
                  ? 'Hacia Zárate'
                  : 'Hacia V. Ballester / Retiro'
              }: <span style="color:${visual.dotColor};font-family:monospace;">${escapeHtml(live.activeTrigger.timeStr)} hs</span>
              <span style="color:#cbd5e1;font-size:10px;">(${
                live.activeTrigger.diffMins <= 0
                  ? 'En estación ahora'
                  : `en ${live.activeTrigger.diffMins} min`
              })</span>
            </div>
          </div>
        `
        : '';

      const nextZarateHtml = live.nextHaciaZarate
        ? `<div style="display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:#e2e8f0;">
            <span>${station.isRetiroCombo ? 'Sale de Retiro → Zárate' : '→ Hacia Zárate'}:</span>
            <strong style="color:#38bdf8;font-family:monospace;">${escapeHtml(live.nextHaciaZarate.stationTime)} hs (${escapeHtml(formatMinutesDelta(live.nextHaciaZarate.minutesUntil))})</strong>
          </div>`
        : '';

      const nextBallesterHtml = live.nextHaciaBallester
        ? `<div style="display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:#e2e8f0;">
            <span>${station.isRetiroCombo ? 'Comb. V. Ballester → Retiro' : '→ Hacia V. Ballester / Retiro'}:</span>
            <strong style="color:#B7F36B;font-family:monospace;">${escapeHtml(live.nextHaciaBallester.stationTime)} hs (${escapeHtml(formatMinutesDelta(live.nextHaciaBallester.minutesUntil))})</strong>
          </div>`
        : '';

      const marker = L.marker([station.lat, station.lng], {
        icon,
        zIndexOffset: isActiveBlink ? 500 : 300,
      });

      marker.bindPopup(
        `
        <div style="font-family: inherit; padding: 2px; color: #ffffff; max-width: 280px;">
          <div style="font-size: 13px; font-weight: 900; display: flex; align-items: center; gap: 6px; color: #ffffff;">
            <span>🚆</span> <span>${escapeHtml(station.name)}</span>
          </div>
          <div style="font-size: 10px; color: #38bdf8; font-weight: 800; text-transform: uppercase; margin-top: 2px;">
            ${escapeHtml(station.categoryName)} · ${escapeHtml(dayLabel)}
          </div>
          <div style="font-size: 10.5px; color: #cbd5e1; margin-top: 3px;">
            ${escapeHtml(station.zone)}
          </div>
          ${liveBannerHtml}
          <div style="margin-top: 6px; background: #101114; padding: 6px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.12); display: flex; flex-direction: column; gap: 4px;">
            ${nextZarateHtml}
            ${nextBallesterHtml}
          </div>
          <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 6px;">
            <button type="button" data-open-train-section="${escapeHtml(targetScheduleStationId)}" style="width: 100%; border: 1.5px solid #38bdf8; cursor: pointer; text-align: center; background: #101114; color: #FFF19A; font-size: 11.5px; font-weight: 900; padding: 9px 10px; border-radius: 8px; box-shadow: 0 4px 12px rgba(56,189,248,0.28); position: relative; z-index: 20;">
              🚆 Servicio Inteligente de ${escapeHtml(station.shortName)} ➔
            </button>
            <a href="https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}" target="_blank" rel="noopener noreferrer" title="Abrir Google Maps" style="display: block; text-align: center; background: #FFF19A; color: #101114; font-size: 11px; font-weight: 800; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
              Llévame a esta Estación ➔
            </a>
          </div>
        </div>
      `,
        {
          autoPan: false,
          closeOnClick: false,
          offset: [0, -8],
        }
      );

      let hoverCloseTimer: number | null = null;
      const clearHoverCloseTimer = () => {
        if (hoverCloseTimer !== null) {
          window.clearTimeout(hoverCloseTimer);
          hoverCloseTimer = null;
        }
      };
      const scheduleHoverClose = () => {
        clearHoverCloseTimer();
        hoverCloseTimer = window.setTimeout(() => {
          marker.closePopup();
        }, 650);
      };

      marker.on('mouseover', () => {
        clearHoverCloseTimer();
        if (!marker.isPopupOpen()) {
          marker.openPopup();
        }
      });
      marker.on('mouseout', scheduleHoverClose);
      marker.on('click', () => {
        clearHoverCloseTimer();
        if (!marker.isPopupOpen()) {
          marker.openPopup();
        }
      });
      marker.on('remove', clearHoverCloseTimer);

      marker.on('popupopen', (e) => {
        clearHoverCloseTimer();
        const popupEl = e.popup.getElement();
        if (!popupEl) return;

        L.DomEvent.disableClickPropagation(popupEl);
        L.DomEvent.disableScrollPropagation(popupEl);

        popupEl.onmouseenter = clearHoverCloseTimer;
        popupEl.onmousemove = clearHoverCloseTimer;
        popupEl.onmouseleave = scheduleHoverClose;

        const btn = popupEl.querySelector('[data-open-train-section]') as HTMLElement | null;
        if (!btn) return;

        const handleOpenTrain = (ev: Event) => {
          L.DomEvent.stop(ev);
          clearHoverCloseTimer();
          marker.closePopup();
          onOpenTrainSectionRef.current?.(targetScheduleStationId);
        };

        btn.onmouseenter = clearHoverCloseTimer;
        btn.onmousedown = (ev) => ev.stopPropagation();
        btn.ontouchstart = (ev) => ev.stopPropagation();
        btn.onpointerdown = (ev) => ev.stopPropagation();
        btn.onclick = handleOpenTrain;
      });

      marker.addTo(layer);
    });
  }, [
    showTrainStations,
    trainMinuteBucket,
    mitreOfficialState?.isServiceInterruptedNow,
    mitreOfficialState?.pauseReasonLabel,
  ]);

  // Handle map click
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (onMapClickLocation) {
        onMapClickLocation(e.latlng.lat, e.latlng.lng);
      }
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [onMapClickLocation]);

  // User Live Location Marker (Pulsating Beacon)
  useEffect(() => {
    if (!mapInstanceRef.current || !userMarkerRef.current) return;
    const layer = userMarkerRef.current;
    layer.clearLayers();

    if (!userLocation) return;

    const isDriver = isDriverMode;
    const isDriverOcupado = isDriver && driverDisponibilidad === 'ocupado';
    const isDriverPaused = isDriver && (!isDriverOnline || driverDisponibilidad === 'en_pausa');

    if (userLocation.accuracy && userLocation.accuracy <= 100) {
      L.circle([userLocation.lat, userLocation.lng], {
        radius: userLocation.accuracy,
        color: isDriver
          ? isDriverOcupado
            ? '#f59e0b'
            : isDriverPaused
            ? '#94a3b8'
            : '#22c55e'
          : '#38bdf8',
        fillColor: isDriver
          ? isDriverOcupado
            ? '#FFF19A'
            : isDriverPaused
            ? '#cbd5e1'
            : '#86efac'
          : '#7dd3fc',
        fillOpacity: 0.14,
        weight: 1.5,
      }).addTo(layer);
    }

    // Anillo táctico de referencia ±50m
    if (!userLocation.isSimulated) {
      L.circle([userLocation.lat, userLocation.lng], {
        radius: GPS_TARGET_ACCURACY_METERS,
        color: isWithinTacticalGpsMargin(userLocation.accuracy) ? '#B7F36B' : '#FFF19A',
        fill: false,
        weight: 1,
        dashArray: '4 4',
        opacity: 0.45,
        interactive: false,
      }).addTo(layer);
    }

    const beaconIcon = L.divIcon({
      className: 'custom-user-beacon',
      html: `
        <div class="relative flex items-center justify-center">
          <div class="absolute -inset-2.5 rounded-full ${
            isDriver
              ? isDriverOcupado
                ? 'bg-amber-400/35 animate-pulse-ring'
                : isDriverPaused
                ? 'bg-slate-400/25'
                : 'bg-emerald-400/30 animate-pulse-ring'
              : 'bg-sky-400/30 animate-pulse-ring'
          }"></div>
          <div class="w-5 h-5 rounded-full ${
            isDriver
              ? isDriverOcupado
                ? 'bg-[#FFF19A] border-2 border-[#101114]'
                : isDriverPaused
                ? 'bg-[#2A2E37] border-2 border-white/75 text-white'
                : 'bg-emerald-400 border-2 border-white'
              : 'bg-sky-400 border-2 border-white'
          } shadow-[0_0_15px_${
            isDriver ? (isDriverOcupado ? '#FFF19A' : isDriverPaused ? '#94a3b8' : '#86efac') : '#7dd3fc'
          }] flex items-center justify-center text-[10px] ${isDriverPaused ? 'text-white' : 'text-slate-950'} font-bold">
            ${isDriver ? '🚕' : '●'}
          </div>
        </div>
      `,
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });

    const userMarker = L.marker([userLocation.lat, userLocation.lng], { icon: beaconIcon }).addTo(layer);
    const speedKmH =
      userLocation.speed != null && Number.isFinite(userLocation.speed) && userLocation.speed > 0
        ? Math.round(userLocation.speed * 3.6)
        : 0;
    const headingText = formatHeadingCardinal(userLocation.heading);
    const roundedAcc = userLocation.accuracy ? Math.round(userLocation.accuracy) : 15;
    const accText = isWithinTacticalGpsMargin(roundedAcc)
      ? `±${roundedAcc}m (≤50m)`
      : `±${roundedAcc}m (obj. ±50m)`;
    const baseRoleLabel = isDriverMode
      ? isDriverOcupado
        ? 'Tu móvil · OCUPADO'
        : isDriverPaused
        ? 'Tu móvil · EN PAUSA'
        : 'Tu móvil · DISPONIBLE'
      : userLocation.isSimulated
      ? 'Ubicación de referencia (Activá GPS)'
      : 'Tu ubicación GPS táctica';
    const telemetryLine = `${accText}${speedKmH > 0 ? ` · ${speedKmH} km/h` : ''}${
      headingText && headingText !== '—' ? ` · Rumbo ${headingText}` : ''
    }`;
    userMarker.bindTooltip(
      `<div style="font-size:11px;line-height:1.3;">
        <div style="font-weight:900;color:#FFFFFF;">${baseRoleLabel}</div>
        <div style="font-size:9.5px;font-family:monospace;color:${
          userLocation.isSimulated ? '#FFF19A' : isDriverPaused ? '#CBD5E1' : '#B7F36B'
        };margin-top:2px;">📡 ${telemetryLine}</div>
      </div>`,
      { direction: 'top', offset: [0, -10], className: 'uppa-map-tooltip' }
    );
  }, [userLocation, isDriverMode, isDriverOnline, driverDisponibilidad]);

  const handleClearStopTrajectory = () => {
    setStopTrajectoryInfo(null);
    if (stopTrajectoryLayerRef.current) {
      stopTrajectoryLayerRef.current.clearLayers();
    }
  };

  const handleCalculateStopTrajectory = async (stop: BusStop, route: TransitRoute) => {
    if (!mapInstanceRef.current || !stopTrajectoryLayerRef.current) return;
    const map = mapInstanceRef.current;
    const layer = stopTrajectoryLayerRef.current;
    layer.clearLayers();

    // Clear driver tracking if any to avoid visual conflict
    if (activeTrackingTaxi && onClearTrackingTaxi) {
      onClearTrackingTaxi();
    }

    const userLat = userLocation?.lat || -34.1950;
    const userLng = userLocation?.lng || -58.9720;
    const distKm = getExactDistanceKm(userLat, userLng, stop.lat, stop.lng);
    const etaWalkMin = Math.max(1, Math.round((distKm / 4.5) * 60));
    const etaTransitMin = Math.max(1, Math.round((distKm / 32) * 60));

    // Anuncio de voz amigable para guía GPS con ubicación y número de parada actualizados
    speakStopAnnouncement(stop, 'gps');

    setStopTrajectoryInfo({
      stop,
      route,
      distKm: Math.round(distKm * 10) / 10,
      etaWalkMin,
      etaTransitMin,
      userLat,
      userLng,
    });

    let coords: [number, number][] = [];

    // Query LocationIQ directions API with verified cartography key
    try {
      const response = await fetch(
        `https://us1.locationiq.com/v1/directions/driving/${userLng},${userLat};${stop.lng},${stop.lat}?key=${CARTOGRAPHY_API_KEY}&overview=full&geometries=geojson`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (response.ok) {
        const data = await response.json();
        if (data && data.routes && data.routes[0]) {
          const rawCoords: [number, number][] = data.routes[0].geometry.coordinates.map(
            ([lng, lat]: [number, number]) => [lat, lng]
          );
          if (rawCoords.length >= 2) {
            coords = rawCoords;
          }
        }
      }
    } catch {
      // offline/timeout fallback
    }

    if (coords.length === 0) {
      // Interpolate realistic intermediate point
      const midLat = (userLat + stop.lat) / 2;
      const midLng = (userLng + stop.lng) / 2;
      coords = [[userLat, userLng], [midLat, midLng], [stop.lat, stop.lng]];
    }

    // 1. PUNTO A (Usuario)
    const userPointIcon = L.divIcon({
      className: 'custom-stop-user-marker',
      html: `
        <div class="relative flex items-center justify-center">
          <div class="absolute -inset-3 rounded-full bg-sky-400/40 animate-pulse"></div>
          <div class="relative w-8 h-8 rounded-full bg-sky-500 border-2 border-white flex items-center justify-center text-xs shadow-[0_0_20px_#38bdf8] z-10 text-white font-bold">
            👤
          </div>
          <div class="absolute -bottom-6 bg-[#07090e]/95 text-sky-200 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-sky-400/80 shadow-2xl whitespace-nowrap z-20 flex items-center gap-1">
            <span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
            <span>PUNTO A · Tu Ubicación</span>
          </div>
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    L.marker([userLat, userLng], { icon: userPointIcon }).addTo(layer);

    // 2. PUNTO B (Parada Seleccionada Titilando)
    const stopPointIcon = L.divIcon({
      className: 'custom-stop-point-marker',
      html: `
        <div class="relative flex items-center justify-center">
          <div class="absolute -inset-4 rounded-full bg-cyan-400/40 marker-titilando-cyan"></div>
          <div class="absolute -inset-2 rounded-full bg-cyan-300/60 animate-ping"></div>
          <div class="relative w-9 h-9 rounded-full bg-cyan-500 border-2 border-white flex items-center justify-center text-sm shadow-[0_0_25px_#06b6d4] z-10 text-white font-bold">
            🚏
          </div>
          <div class="absolute -bottom-6 bg-[#07090e]/95 text-cyan-200 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-cyan-400/80 shadow-2xl whitespace-nowrap z-20 flex items-center gap-1">
            <span class="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
            <span>PUNTO B · Parada</span>
          </div>
        </div>
      `,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });
    L.marker([stop.lat, stop.lng], { icon: stopPointIcon }).addTo(layer);

    // 3. Trajectory line with glow and animated dash flow
    L.polyline(coords, {
      color: '#06b6d4',
      weight: 8,
      opacity: 0.35,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    L.polyline(coords, {
      color: '#22d3ee',
      weight: 4,
      opacity: 0.95,
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 4. Fit bounds
    try {
      map.fitBounds([[userLat, userLng], [stop.lat, stop.lng]], {
        padding: [80, 80],
        maxZoom: 16,
      });
    } catch {}
  };

  // Cartografía del Trazado Troncal Zárate ↔ Campana (Toggleable con showStops + flujo animado)
  useEffect(() => {
    if (!mapInstanceRef.current || !polylinesLayerRef.current) return;
    const layer = polylinesLayerRef.current;
    layer.clearLayers();

    if (!showStops) return;

    // 1. Soft atmospheric glow del recorrido troncal
    L.polyline(totalRoute.coordinates, {
      color: '#06b6d4',
      weight: 12,
      opacity: 0.28,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Línea principal de trazado
    const mainLinea228 = L.polyline(totalRoute.coordinates, {
      color: '#22d3ee',
      weight: 5,
      opacity: 0.95,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Flujo direccional punteado animado (efectos visuales simétricos con Zárate – Luján)
    L.polyline(totalRoute.coordinates, {
      color: '#cffafe',
      weight: 2,
      opacity: 0.85,
      dashArray: '8, 10',
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainLinea228.bindTooltip('🚌 Recorrido Zárate – Campana (Línea 228)', {
      sticky: true,
      className: 'uppa-map-tooltip',
    });
  }, [totalRoute, showStops]);

  // Paradas del recorrido total B° Malvinas ↔ Zárate Terminal (Toggleable con showStops)
  useEffect(() => {
    if (!mapInstanceRef.current || !stopsLayerRef.current) return;
    const layer = stopsLayerRef.current;
    layer.clearLayers();

    if (!showStops) return;

    totalRoute.stops.forEach((stop) => {
      const isMcDonalds = stop.name.toLowerCase().includes('mcdonald');
      const isVigalondo = stop.name.toLowerCase().includes('vigalondo');
      const isTerminal = stop.name.toLowerCase().includes('terminal');
      const isRocca = stop.name.toLowerCase().includes('roberto rocca');

      const size = isMcDonalds ? 26 : isVigalondo || isTerminal || isRocca ? 22 : 16;
      const anchor = size / 2;

      const haloClass = isMcDonalds
        ? 'bg-amber-400/35 marker-titilando-amber'
        : isVigalondo || isTerminal || isRocca
        ? 'bg-cyan-400/30 marker-titilando-cyan'
        : 'bg-cyan-400/20 marker-titilando-cyan';

      const dotHtml = isMcDonalds
        ? `<div class="relative w-5 h-5 rounded-full bg-amber-400 border border-white text-[10px] flex items-center justify-center shadow-[0_0_8px_rgba(245,158,11,0.7)] z-10 font-black text-amber-950 transition-transform group-hover:scale-125" title="McDonald's Campana">🍔</div>`
        : isTerminal
        ? `<div class="relative w-5 h-5 rounded-full bg-cyan-400 border border-white text-[10px] flex items-center justify-center shadow-[0_0_8px_rgba(6,182,212,0.7)] z-10 font-black text-slate-950 transition-transform group-hover:scale-125" title="Terminal Zárate">🏁</div>`
        : `<div class="relative ${
            isVigalondo ? 'w-3 h-3 bg-cyan-200 ring-2 ring-cyan-400/50' : 'w-2.5 h-2.5 bg-cyan-300'
          } rounded-full border border-white/90 shadow-[0_0_6px_rgba(6,182,212,0.5)] z-10 transition-transform group-hover:scale-130"></div>`;

      const safeStopName = escapeHtml(stop.name);
      const safeStopZone = escapeHtml(stop.zone);

      const stopTitilandoIcon = L.divIcon({
        className: 'custom-stop-titilando-marker',
        html: `
          <div class="relative w-full h-full flex items-center justify-center cursor-pointer group" style="width: ${size}px; height: ${size}px;" title="Parada #${stop.sequence}: ${safeStopName} (${safeStopZone})">
            <!-- Halo titilando centrado -->
            <div class="absolute -inset-1 rounded-full ${haloClass} pointer-events-none"></div>
            <!-- Punto central exacto -->
            ${dotHtml}
          </div>
        `,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor],
      });

      const stopMarker = L.marker([stop.lat, stop.lng], { icon: stopTitilandoIcon });

      // Tooltip visible al pasar el cursor o interactuar con la cartografía
      stopMarker.bindTooltip(
        `<div style="display:flex;align-items:center;gap:5px;">
          <span style="background:rgba(6,182,212,0.25);color:#22d3ee;font-weight:900;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:10px;">#${stop.sequence}</span>
          <span style="font-weight:700;color:#f8fafc;font-size:11px;">${safeStopName}</span>
        </div>`,
        {
          direction: 'top',
          offset: [0, -anchor - 2],
          opacity: 0.98,
          className: 'uppa-stop-leaflet-tooltip',
        }
      );

      stopMarker.on('click', () => {
        // Abrir Google Maps directamente para iniciar el recorrido por medio del GPS + anunciar por voz
        resetHideTimer();
        setSelectedStop({ stop, route: totalRoute });
        speakStopAnnouncement(stop, 'gps');
        if (stopTrajectoryLayerRef.current) {
          stopTrajectoryLayerRef.current.clearLayers();
        }
        setStopTrajectoryInfo(null);
        if (mapInstanceRef.current) {
          mapInstanceRef.current.panTo([stop.lat, stop.lng], { animate: true });
        }

        const currLoc = userLocationRef.current;
        const originParam = currLoc ? `origin=${currLoc.lat},${currLoc.lng}&` : '';
        const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&${originParam}destination=${stop.lat},${stop.lng}&travelmode=walking`;
        try {
          const anchor = document.createElement('a');
          anchor.href = googleMapsUrl;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
        } catch {}
      });
      stopMarker.addTo(layer);
    });
  }, [totalRoute, showStops]);

  // Recorrido y Paradas Zárate ↔ Luján (Toggleable con showZarateLujanRoute en color identificatorio Magenta/Fucsia)
  useEffect(() => {
    if (!mapInstanceRef.current || !zarateLujanLayerRef.current) return;
    const layer = zarateLujanLayerRef.current;
    layer.clearLayers();

    if (!showZarateLujanRoute) return;

    // 1. Glow exterior identificatorio del corredor Zárate - Luján
    L.polyline(ZARATE_LUJAN_COORDINATES, {
      color: ZARATE_LUJAN_ROUTE_GLOW_COLOR,
      weight: 12,
      opacity: 0.34,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Línea principal en color magenta vibrante (#e879f9) distinto a Línea 228 (cian) y Mitre (celeste/amarillo)
    const mainCorridorLine = L.polyline(ZARATE_LUJAN_COORDINATES, {
      color: ZARATE_LUJAN_ROUTE_COLOR,
      weight: 5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Flujo direccional punteado interno
    L.polyline(ZARATE_LUJAN_COORDINATES, {
      color: '#fae8ff',
      weight: 1.8,
      opacity: 0.8,
      dashArray: '8, 10',
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainCorridorLine.bindTooltip('🚌 Recorrido Zárate – Luján (Ruta Provincial 6)', {
      sticky: true,
      className: 'uppa-map-tooltip',
    });

    // 4. Paradas oficiales del corredor Zárate - Luján (todas del mismo tamaño uniforme)
    ZARATE_LUJAN_STOPS.forEach((stop) => {
      const size = 22;
      const anchor = size / 2;

      const markerHtml = `
        <div class="relative flex items-center justify-center cursor-pointer group" style="width:${size}px;height:${size}px;">
          <div class="absolute -inset-1.5 rounded-full bg-fuchsia-400/35 animate-pulse pointer-events-none"></div>
          <div class="relative w-[22px] h-[22px] text-[10px] rounded-full bg-fuchsia-500 border-2 border-white text-white font-black flex items-center justify-center shadow-[0_0_14px_rgba(232,121,249,0.85)] z-10 transition-transform group-hover:scale-125">
            ${stop.sequence}
          </div>
          <div class="absolute -bottom-5 px-1.5 py-0.2 rounded-md bg-[#101114]/95 border border-fuchsia-400/80 text-fuchsia-200 text-[9px] font-black whitespace-nowrap shadow-md pointer-events-none">
            #${stop.sequence} ${escapeHtml(stop.shortName)}
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'custom-zarate-lujan-stop-marker',
        html: markerHtml,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor],
      });

      const stopMarker = L.marker([stop.lat, stop.lng], {
        icon,
        zIndexOffset: stop.isTerminal ? 480 : 420,
      });

      stopMarker.bindTooltip(
        `<div style="display:flex;align-items:center;gap:6px;">
          <span style="background:rgba(232,121,249,0.25);color:#f0abfc;font-weight:900;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:10px;">Z-L #${stop.sequence}</span>
          <span style="font-weight:800;color:#ffffff;font-size:11px;">${escapeHtml(stop.name)}</span>
        </div>`,
        {
          direction: 'top',
          offset: [0, -anchor - 2],
          opacity: 0.98,
          className: 'uppa-stop-leaflet-tooltip',
        }
      );

      stopMarker.bindPopup(
        `
        <div style="font-family: inherit; padding: 2px; color: #ffffff; max-width: 260px;">
          <div style="font-size: 10px; color: #f0abfc; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em;">
            🚌 Corredor Zárate – Luján · Parada #${stop.sequence}
          </div>
          <div style="font-size: 13px; font-weight: 900; color: #ffffff; margin-top: 2px;">
            ${escapeHtml(stop.name)}
          </div>
          <div style="font-size: 10.5px; color: #cbd5e1; margin-top: 2px;">
            ${escapeHtml(stop.zone)} · ${escapeHtml(stop.description)}
          </div>
          <div style="margin-top: 6px; font-size: 10px; font-family: monospace; color: #e879f9;">
            ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}
          </div>
          <a href="https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}" target="_blank" rel="noopener noreferrer" style="display: block; margin-top: 8px; text-align: center; background: #e879f9; color: #101114; font-size: 11px; font-weight: 900; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
            Llévame a esta Parada ➔
          </a>
        </div>
        `,
        {
          autoPan: false,
          offset: [0, -anchor],
        }
      );

      stopMarker.addTo(layer);
    });
  }, [showZarateLujanRoute]);

  // Recorrido y Paradas Zárate ↔ Escobar (Toggleable con showZarateEscobarRoute en color identificatorio Verde Esmeralda)
  useEffect(() => {
    if (!mapInstanceRef.current || !zarateEscobarLayerRef.current) return;
    const layer = zarateEscobarLayerRef.current;
    layer.clearLayers();

    if (!showZarateEscobarRoute) return;

    // 1. Glow exterior identificatorio del corredor Zárate - Escobar
    L.polyline(ZARATE_ESCOBAR_COORDINATES, {
      color: ZARATE_ESCOBAR_ROUTE_GLOW_COLOR,
      weight: 12,
      opacity: 0.34,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Línea principal en color esmeralda vibrante (#10b981) distinto a Línea 228 (cian) y Zárate-Luján (fucsia)
    const mainCorridorLine = L.polyline(ZARATE_ESCOBAR_COORDINATES, {
      color: ZARATE_ESCOBAR_ROUTE_COLOR,
      weight: 5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Flujo direccional punteado interno animado
    L.polyline(ZARATE_ESCOBAR_COORDINATES, {
      color: '#d1fae5',
      weight: 1.9,
      opacity: 0.85,
      dashArray: '8, 10',
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainCorridorLine.bindTooltip('🚌 Recorrido Zárate – Escobar (Panamericana)', {
      sticky: true,
      className: 'uppa-map-tooltip',
    });

    // 4. Paradas oficiales del corredor Zárate - Escobar (todas del mismo tamaño uniforme)
    ZARATE_ESCOBAR_STOPS.forEach((stop) => {
      const size = 22;
      const anchor = size / 2;

      const markerHtml = `
        <div class="relative flex items-center justify-center cursor-pointer group" style="width:${size}px;height:${size}px;">
          <div class="absolute -inset-1.5 rounded-full bg-emerald-400/35 animate-pulse pointer-events-none"></div>
          <div class="relative w-[22px] h-[22px] text-[10px] rounded-full bg-emerald-500 border-2 border-white text-[#101114] font-black flex items-center justify-center shadow-[0_0_14px_rgba(16,185,129,0.85)] z-10 transition-transform group-hover:scale-125">
            ${stop.sequence}
          </div>
          <div class="absolute -bottom-5 px-1.5 py-0.2 rounded-md bg-[#101114]/95 border border-emerald-400/80 text-emerald-200 text-[9px] font-black whitespace-nowrap shadow-md pointer-events-none">
            #${stop.sequence} ${escapeHtml(stop.shortName)}
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'custom-zarate-escobar-stop-marker',
        html: markerHtml,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor],
      });

      const stopMarker = L.marker([stop.lat, stop.lng], {
        icon,
        zIndexOffset: stop.isTerminal ? 480 : 420,
      });

      stopMarker.bindTooltip(
        `<div style="display:flex;align-items:center;gap:6px;">
          <span style="background:rgba(16,185,129,0.25);color:#6ee7b7;font-weight:900;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:10px;">Z-E #${stop.sequence}</span>
          <span style="font-weight:800;color:#ffffff;font-size:11px;">${escapeHtml(stop.name)}</span>
        </div>`,
        {
          direction: 'top',
          offset: [0, -anchor - 2],
          opacity: 0.98,
          className: 'uppa-stop-leaflet-tooltip',
        }
      );

      stopMarker.bindPopup(
        `
        <div style="font-family: inherit; padding: 2px; color: #ffffff; max-width: 260px;">
          <div style="font-size: 10px; color: #6ee7b7; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em;">
            🚌 Corredor Zárate – Escobar · Parada #${stop.sequence}
          </div>
          <div style="font-size: 13px; font-weight: 900; color: #ffffff; margin-top: 2px;">
            ${escapeHtml(stop.name)}
          </div>
          <div style="font-size: 10.5px; color: #cbd5e1; margin-top: 2px;">
            ${escapeHtml(stop.zone)} · ${escapeHtml(stop.description)}
          </div>
          <div style="margin-top: 6px; font-size: 10px; font-family: monospace; color: #34d399;">
            ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}
          </div>
          <a href="https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}" target="_blank" rel="noopener noreferrer" style="display: block; margin-top: 8px; text-align: center; background: #10b981; color: #101114; font-size: 11px; font-weight: 900; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
            Llévame a esta Parada ➔
          </a>
        </div>
        `,
        {
          autoPan: false,
          offset: [0, -anchor],
        }
      );

      stopMarker.addTo(layer);
    });
  }, [showZarateEscobarRoute]);

  // Recorrido y Paradas Línea 194 Zárate ↔ Once (Toggleable con showLinea194Route en color identificatorio Naranja Vibrante)
  useEffect(() => {
    if (!mapInstanceRef.current || !linea194LayerRef.current) return;
    const layer = linea194LayerRef.current;
    layer.clearLayers();

    if (!showLinea194Route) return;

    // 1. Glow exterior identificatorio Línea 194
    L.polyline(LINEA_194_COORDINATES, {
      color: LINEA_194_ROUTE_GLOW_COLOR,
      weight: 13,
      opacity: 0.36,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Línea principal en color naranja vibrante (#f97316) distinto a 228 (cian), Z-L (magenta) y Z-E (esmeralda)
    const mainCorridorLine = L.polyline(LINEA_194_COORDINATES, {
      color: LINEA_194_ROUTE_COLOR,
      weight: 5.5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Efecto de recorrido animado con flujo direccional punteado
    L.polyline(LINEA_194_COORDINATES, {
      color: '#ffedd5',
      weight: 2.2,
      opacity: 0.9,
      dashArray: '10, 12',
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainCorridorLine.bindTooltip('🚌 Recorrido Línea 194 · Zárate ↔ Once (Panamericana)', {
      sticky: true,
      className: 'uppa-map-tooltip',
    });

    // 4. Paradas oficiales de Línea 194 Zárate ↔ Once
    const linea194RouteObj: TransitRoute =
      routes.find((r) => r.id === LINEA_194_ROUTE_ID) || {
        id: LINEA_194_ROUTE_ID,
        name: 'Línea 194 · Zárate ↔ Once',
        shortName: 'Línea 194 · Zárate ↔ Once',
        code: '194',
        description: 'Recorrido Zárate ↔ Once por Panamericana',
        color: LINEA_194_ROUTE_COLOR,
        status: 'normal',
        frequencyMinutes: 20,
        currentDelayMinutes: 0,
        lastUpdated: 'En vivo',
        coordinates: LINEA_194_COORDINATES,
        stops: LINEA_194_STOPS,
      };

    LINEA_194_STOPS.forEach((stop) => {
      const size = stop.isTerminal ? 24 : 22;
      const anchor = size / 2;

      const markerHtml = `
        <div class="relative flex items-center justify-center cursor-pointer group" style="width:${size}px;height:${size}px;">
          <div class="absolute -inset-2 rounded-full bg-orange-400/40 animate-pulse pointer-events-none"></div>
          <div class="relative text-[10px] rounded-full ${
            stop.isTerminal ? 'bg-orange-500 ring-2 ring-amber-200/80' : 'bg-orange-500'
          } border-2 border-white text-[#101114] font-black flex items-center justify-center shadow-[0_0_16px_rgba(249,115,22,0.9)] z-10 transition-transform group-hover:scale-125" style="width:${size}px;height:${size}px;">
            ${stop.isTerminal ? '🏁' : stop.sequence}
          </div>
          <div class="absolute -bottom-5 px-1.5 py-0.2 rounded-md bg-[#101114]/95 border border-orange-400/85 text-orange-200 text-[9px] font-black whitespace-nowrap shadow-md pointer-events-none">
            #${stop.sequence} ${escapeHtml(stop.shortName)}
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'custom-linea194-stop-marker',
        html: markerHtml,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor],
      });

      const stopMarker = L.marker([stop.lat, stop.lng], {
        icon,
        zIndexOffset: stop.isTerminal ? 500 : 430,
      });

      stopMarker.bindTooltip(
        `<div style="display:flex;align-items:center;gap:6px;">
          <span style="background:rgba(249,115,22,0.25);color:#fdba74;font-weight:900;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:10px;">194 #${stop.sequence}</span>
          <span style="font-weight:800;color:#ffffff;font-size:11px;">${escapeHtml(stop.name)}</span>
        </div>`,
        {
          direction: 'top',
          offset: [0, -anchor - 2],
          opacity: 0.98,
          className: 'uppa-stop-leaflet-tooltip',
        }
      );

      stopMarker.bindPopup(
        `
        <div style="font-family: inherit; padding: 2px; color: #ffffff; max-width: 265px;">
          <div style="font-size: 10px; color: #fdba74; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em;">
            🚌 Línea 194 · Zárate ↔ Once · Parada #${stop.sequence}
          </div>
          <div style="font-size: 13px; font-weight: 900; color: #ffffff; margin-top: 2px;">
            ${escapeHtml(stop.name)}
          </div>
          <div style="font-size: 10.5px; color: #cbd5e1; margin-top: 2px;">
            ${escapeHtml(stop.zone)} · ${escapeHtml(stop.description)}
          </div>
          <div style="margin-top: 6px; font-size: 10px; font-family: monospace; color: #fb923c;">
            ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}
          </div>
          <a href="https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}" target="_blank" rel="noopener noreferrer" style="display: block; margin-top: 8px; text-align: center; background: #f97316; color: #101114; font-size: 11px; font-weight: 900; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
            Llévame a esta Parada ➔
          </a>
        </div>
        `,
        {
          autoPan: false,
          offset: [0, -anchor],
        }
      );

      stopMarker.on('click', () => {
        resetHideTimer();
        setSelectedStop({ stop, route: linea194RouteObj });
        speakStopAnnouncement(stop, 'gps');
        if (mapInstanceRef.current) {
          mapInstanceRef.current.panTo([stop.lat, stop.lng], { animate: true });
        }
      });

      stopMarker.addTo(layer);
    });
  }, [showLinea194Route, routes]);

  // Recorrido y Paradas Línea 204 Terminal de Zárate ↔ Terminal Escobar (Índigo Eléctrico con efecto de recorrido)
  useEffect(() => {
    if (!mapInstanceRef.current || !linea204LayerRef.current) return;
    const layer = linea204LayerRef.current;
    layer.clearLayers();

    if (!showLinea204Route) return;

    // 1. Glow exterior identificatorio Línea 204
    L.polyline(LINEA_204_COORDINATES, {
      color: LINEA_204_ROUTE_GLOW_COLOR,
      weight: 13,
      opacity: 0.38,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Línea principal en color Índigo Eléctrico (#6366f1) distinto a 228 (cian), Z-L (magenta), Z-E (esmeralda) y 194 (naranja)
    const mainCorridorLine = L.polyline(LINEA_204_COORDINATES, {
      color: LINEA_204_ROUTE_COLOR,
      weight: 5.5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Efecto de recorrido animado con flujo direccional punteado
    L.polyline(LINEA_204_COORDINATES, {
      color: LINEA_204_FLOW_COLOR,
      weight: 2.3,
      opacity: 0.92,
      dashArray: '10, 12',
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainCorridorLine.bindTooltip('🚌 Recorrido Línea 204 · Terminal Zárate ↔ Terminal Escobar', {
      sticky: true,
      className: 'uppa-map-tooltip',
    });

    // 4. Paradas oficiales de Línea 204
    const linea204RouteObj: TransitRoute =
      routes.find((r) => r.id === LINEA_204_ROUTE_ID) || {
        id: LINEA_204_ROUTE_ID,
        name: 'Línea 204 · Terminal Zárate ↔ Terminal Escobar',
        shortName: 'Línea 204 · Zárate ↔ Escobar',
        code: '204',
        description: 'Recorrido Terminal Zárate ↔ Terminal Escobar por RP 6, Campana y Colectora',
        color: LINEA_204_ROUTE_COLOR,
        status: 'normal',
        frequencyMinutes: 22,
        currentDelayMinutes: 0,
        lastUpdated: 'En vivo',
        coordinates: LINEA_204_COORDINATES,
        stops: LINEA_204_STOPS,
      };

    LINEA_204_STOPS.forEach((stop) => {
      const size = stop.isTerminal ? 24 : 21;
      const anchor = size / 2;

      const markerHtml = `
        <div class="relative flex items-center justify-center cursor-pointer group" style="width:${size}px;height:${size}px;">
          <div class="absolute -inset-2 rounded-full bg-indigo-400/40 animate-pulse pointer-events-none"></div>
          <div class="relative text-[10px] rounded-full ${
            stop.isTerminal ? 'bg-indigo-500 ring-2 ring-indigo-200/85' : 'bg-indigo-500'
          } border-2 border-white text-white font-black flex items-center justify-center shadow-[0_0_16px_rgba(99,102,241,0.92)] z-10 transition-transform group-hover:scale-125" style="width:${size}px;height:${size}px;">
            ${stop.isTerminal ? '🏁' : stop.sequence}
          </div>
          <div class="absolute -bottom-5 px-1.5 py-0.2 rounded-md bg-[#101114]/95 border border-indigo-400/85 text-indigo-200 text-[9px] font-black whitespace-nowrap shadow-md pointer-events-none">
            #${stop.sequence} ${escapeHtml(stop.shortName)}
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'custom-linea204-stop-marker',
        html: markerHtml,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor],
      });

      const stopMarker = L.marker([stop.lat, stop.lng], {
        icon,
        zIndexOffset: stop.isTerminal ? 500 : 430,
      });

      stopMarker.bindTooltip(
        `<div style="display:flex;align-items:center;gap:6px;">
          <span style="background:rgba(99,102,241,0.28);color:#c7d2fe;font-weight:900;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:10px;">204 #${stop.sequence}</span>
          <span style="font-weight:800;color:#ffffff;font-size:11px;">${escapeHtml(stop.name)}</span>
        </div>`,
        {
          direction: 'top',
          offset: [0, -anchor - 2],
          opacity: 0.98,
          className: 'uppa-stop-leaflet-tooltip',
        }
      );

      stopMarker.bindPopup(
        `
        <div style="font-family: inherit; padding: 2px; color: #ffffff; max-width: 265px;">
          <div style="font-size: 10px; color: #c7d2fe; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em;">
            🚌 Línea 204 · Zárate ↔ Escobar · Parada #${stop.sequence}
          </div>
          <div style="font-size: 13px; font-weight: 900; color: #ffffff; margin-top: 2px;">
            ${escapeHtml(stop.name)}
          </div>
          <div style="font-size: 10.5px; color: #cbd5e1; margin-top: 2px;">
            ${escapeHtml(stop.zone)} · ${escapeHtml(stop.description)}
          </div>
          <div style="margin-top: 6px; font-size: 10px; font-family: monospace; color: #a5b4fc;">
            ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}
          </div>
          <a href="https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}" target="_blank" rel="noopener noreferrer" style="display: block; margin-top: 8px; text-align: center; background: #6366f1; color: #ffffff; font-size: 11px; font-weight: 900; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
            Llévame a esta Parada ➔
          </a>
        </div>
        `,
        {
          autoPan: false,
          offset: [0, -anchor],
        }
      );

      stopMarker.on('click', () => {
        resetHideTimer();
        setSelectedStop({ stop, route: linea204RouteObj });
        speakStopAnnouncement(stop, 'gps');
        if (mapInstanceRef.current) {
          mapInstanceRef.current.panTo([stop.lat, stop.lng], { animate: true });
        }
      });

      stopMarker.addTo(layer);
    });
  }, [showLinea204Route, routes]);

  // Recorrido y Paradas Lima ↔ Terminal de Transferencia Zárate (Rosa Coral #f43f5e con efecto animado de recorrido)
  useEffect(() => {
    if (!mapInstanceRef.current || !limaZarateLayerRef.current) return;
    const layer = limaZarateLayerRef.current;
    layer.clearLayers();

    if (!showLimaZarateRoute) return;

    // 1. Glow exterior identificatorio Lima ↔ Zárate
    L.polyline(LIMA_ZARATE_COORDINATES, {
      color: LIMA_ZARATE_ROUTE_GLOW_COLOR,
      weight: 13,
      opacity: 0.4,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Traza principal en Rosa Coral (#f43f5e) distinta a 228 (cian), Z-L (magenta), Z-E (esmeralda), 194 (naranja) y 204 (índigo)
    const mainCorridorLine = L.polyline(LIMA_ZARATE_COORDINATES, {
      color: LIMA_ZARATE_ROUTE_COLOR,
      weight: 5.5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Efecto de recorrido animado con flujo direccional punteado
    L.polyline(LIMA_ZARATE_COORDINATES, {
      color: LIMA_ZARATE_FLOW_COLOR,
      weight: 2.3,
      opacity: 0.94,
      dashArray: '10, 12',
      className: 'leaflet-route-flow',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainCorridorLine.bindTooltip('🚌 Recorrido Lima ↔ Terminal de Transferencia Zárate', {
      sticky: true,
      className: 'uppa-map-tooltip',
    });

    // 4. Paradas oficiales de Lima ↔ Zárate (28 paradas exactas)
    const limaZarateRouteObj: TransitRoute =
      routes.find((r) => r.id === LIMA_ZARATE_ROUTE_ID) || {
        id: LIMA_ZARATE_ROUTE_ID,
        name: 'Corredor Lima ↔ Zárate',
        shortName: 'Lima ↔ Zárate',
        code: 'L-Z',
        description: 'Estación Lima, Rotonda Lima, Colectora Norte, Av. Antártida Argentina y Terminal de Transferencia Zárate',
        color: LIMA_ZARATE_ROUTE_COLOR,
        status: 'normal',
        frequencyMinutes: 20,
        currentDelayMinutes: 0,
        lastUpdated: 'En vivo',
        coordinates: LIMA_ZARATE_COORDINATES,
        stops: LIMA_ZARATE_STOPS,
      };

    LIMA_ZARATE_STOPS.forEach((stop) => {
      const size = stop.isTerminal ? 24 : 21;
      const anchor = size / 2;

      const markerHtml = `
        <div class="relative flex items-center justify-center cursor-pointer group" style="width:${size}px;height:${size}px;">
          <div class="absolute -inset-2 rounded-full bg-rose-400/40 animate-pulse pointer-events-none"></div>
          <div class="relative text-[10px] rounded-full ${
            stop.isTerminal ? 'bg-rose-500 ring-2 ring-rose-200/85' : 'bg-rose-500'
          } border-2 border-white text-white font-black flex items-center justify-center shadow-[0_0_16px_rgba(244,63,94,0.92)] z-10 transition-transform group-hover:scale-125" style="width:${size}px;height:${size}px;">
            ${stop.isTerminal ? '🏁' : stop.sequence}
          </div>
          <div class="absolute -bottom-5 px-1.5 py-0.2 rounded-md bg-[#101114]/95 border border-rose-400/85 text-rose-200 text-[9px] font-black whitespace-nowrap shadow-md pointer-events-none">
            #${stop.sequence} ${escapeHtml(stop.shortName)}
          </div>
        </div>
      `;

      const icon = L.divIcon({
        className: 'custom-lima-zarate-stop-marker',
        html: markerHtml,
        iconSize: [size, size],
        iconAnchor: [anchor, anchor],
      });

      const stopMarker = L.marker([stop.lat, stop.lng], {
        icon,
        zIndexOffset: stop.isTerminal ? 500 : 430 + stop.sequence,
      });

      stopMarker.bindTooltip(
        `<div style="display:flex;align-items:center;gap:6px;">
          <span style="background:rgba(244,63,94,0.28);color:#fecdd3;font-weight:900;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:10px;">L-Z #${stop.sequence}</span>
          <span style="font-weight:800;color:#ffffff;font-size:11px;">${escapeHtml(stop.name)}</span>
        </div>`,
        {
          direction: 'top',
          offset: [0, -anchor - 2],
          opacity: 0.98,
          className: 'uppa-stop-leaflet-tooltip',
        }
      );

      stopMarker.bindPopup(
        `
        <div style="font-family: inherit; padding: 2px; color: #ffffff; max-width: 265px;">
          <div style="font-size: 10px; color: #fecdd3; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em;">
            🚌 Lima ↔ Zárate · Parada #${stop.sequence}
          </div>
          <div style="font-size: 13px; font-weight: 900; color: #ffffff; margin-top: 2px;">
            ${escapeHtml(stop.name)}
          </div>
          <div style="font-size: 10.5px; color: #cbd5e1; margin-top: 2px;">
            ${escapeHtml(stop.zone)} · ${escapeHtml(stop.description)}
          </div>
          <div style="margin-top: 6px; font-size: 10px; font-family: monospace; color: #fda4af;">
            ${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}
          </div>
          <a href="https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}" target="_blank" rel="noopener noreferrer" style="display: block; margin-top: 8px; text-align: center; background: #f43f5e; color: #ffffff; font-size: 11px; font-weight: 900; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
            Llévame a esta Parada ➔
          </a>
        </div>
        `,
        {
          autoPan: false,
          offset: [0, -anchor],
        }
      );

      stopMarker.on('click', () => {
        resetHideTimer();
        setSelectedStop({ stop, route: limaZarateRouteObj });
        speakStopAnnouncement(stop, 'gps');
        if (mapInstanceRef.current) {
          mapInstanceRef.current.panTo([stop.lat, stop.lng], { animate: true });
        }
      });

      stopMarker.addTo(layer);
    });
  }, [showLimaZarateRoute, routes]);

  // Circuito del Recorrido de la Colectora — SIEMPRE ACTIVO en todos los corredores, con color dinámico según reportes y sentimiento del chat
  useEffect(() => {
    if (!mapInstanceRef.current || !colectoraLayerRef.current) return;
    const layer = colectoraLayerRef.current;
    layer.clearLayers();

    // 1. Glow exterior según estadio de tránsito (Verde / Amarillo / Naranja / Rojo)
    const glowCircuitLine = L.polyline(COLECTORA_CIRCUIT_COORDINATES, {
      color: colectoraTraffic.glowColor,
      weight: 14,
      opacity: 0.45,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 2. Traza principal del circuito de Colectora
    const mainCircuitLine = L.polyline(COLECTORA_CIRCUIT_COORDINATES, {
      color: colectoraTraffic.color,
      weight: 6.5,
      opacity: 0.98,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    // 3. Efecto de flujo direccional de tránsito animado según velocidad del estadio
    const flowCircuitLine = L.polyline(COLECTORA_CIRCUIT_COORDINATES, {
      color: colectoraTraffic.flowColor,
      weight: 2.5,
      opacity: 0.92,
      dashArray:
        colectoraTraffic.stage === 'fluido'
          ? '10, 12'
          : colectoraTraffic.stage === 'moderado'
          ? '8, 12'
          : colectoraTraffic.stage === 'denso'
          ? '6, 12'
          : '4, 14',
      className: colectoraTraffic.flowClassName,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    glowCircuitLine.bringToFront();
    mainCircuitLine.bringToFront();
    flowCircuitLine.bringToFront();

    const totalOp = colectoraTraffic.totalSignalsCount;
    const sc = colectoraTraffic.stageCounts;
    const opinionBarHtml =
      totalOp > 0
        ? `<div style="margin-top:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#cbd5e1;margin-bottom:3px;">
              <span>Equilibrio de ${totalOp} opini${totalOp === 1 ? 'ón' : 'ones'}</span>
              <span style="font-weight:800;color:${colectoraTraffic.badgeTextColor};">${escapeHtml(colectoraTraffic.consensusLabel)}</span>
            </div>
            <div style="display:flex;width:100%;height:5px;border-radius:9999px;overflow:hidden;background:rgba(255,255,255,0.12);gap:1px;">
              ${sc.fluido > 0 ? `<span style="width:${(sc.fluido / totalOp) * 100}%;background:#22c55e;"></span>` : ''}
              ${sc.moderado > 0 ? `<span style="width:${(sc.moderado / totalOp) * 100}%;background:#eab308;"></span>` : ''}
              ${sc.denso > 0 ? `<span style="width:${(sc.denso / totalOp) * 100}%;background:#f97316;"></span>` : ''}
              ${sc.severa > 0 ? `<span style="width:${(sc.severa / totalOp) * 100}%;background:#ef4444;"></span>` : ''}
            </div>
          </div>`
        : '';

    const vehicleMixHtml = `<div style="margin-top:4px;font-size:9.5px;color:#cbd5e1;display:flex;align-items:center;gap:5px;">
      <span>🚗 ${colectoraTraffic.vehicleMix.cars}</span>
      <span>🚌 ${colectoraTraffic.vehicleMix.buses}</span>
      <span>🏍️ ${colectoraTraffic.vehicleMix.motos}</span>
      <span style="color:#94a3b8;">· ${colectoraTraffic.vehiclesCount} en simulación real</span>
    </div>`;

    const reasonsHtml =
      colectoraTraffic.reasons.length > 0
        ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12);font-size:10px;color:#cbd5e1;display:flex;flex-direction:column;gap:3px;">
            ${colectoraTraffic.reasons
              .map((r) => `<div>• ${escapeHtml(r)}</div>`)
              .join('')}
          </div>`
        : '';

    const tooltipHtml = `
      <div style="min-width:190px;max-width:265px;line-height:1.3;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px;">
          <span style="font-size:11px;font-weight:900;color:#ffffff;">🛣️ ${COLECTORA_CIRCUIT_NAME}</span>
          <span style="background:${colectoraTraffic.badgeBgCss};color:${colectoraTraffic.badgeTextColor};border:1px solid ${colectoraTraffic.badgeBorderCss};font-size:9.5px;font-weight:900;padding:1px 6px;border-radius:6px;">
            ${escapeHtml(colectoraTraffic.label)}
          </span>
        </div>
        <div style="font-size:10px;color:#e2e8f0;">${escapeHtml(colectoraTraffic.summary)}</div>
        ${vehicleMixHtml}
        <div style="font-size:9.5px;color:#94a3b8;margin-top:3px;">Siempre activo · Tocá para ver detalle y reportar</div>
      </div>
    `;

    const popupHtml = `
      <div style="font-family:inherit;padding:2px;color:#ffffff;max-width:275px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span style="font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:0.04em;color:${colectoraTraffic.badgeTextColor};">
            🛣️ ${COLECTORA_CIRCUIT_NAME} · En Vivo
          </span>
          <span style="font-size:9px;font-weight:900;padding:1px 5px;border-radius:5px;background:rgba(255,255,255,0.1);color:#e2e8f0;">
            ${colectoraTraffic.vehiclesCount} veh.
          </span>
        </div>
        <div style="margin-top:5px;padding:6px 8px;border-radius:10px;background:${colectoraTraffic.badgeBgCss};border:1px solid ${colectoraTraffic.badgeBorderCss};display:flex;align-items:center;gap:7px;">
          <span style="width:10px;height:10px;border-radius:9999px;background:${colectoraTraffic.color};box-shadow:0 0 8px ${colectoraTraffic.color};display:inline-block;flex-shrink:0;"></span>
          <div>
            <div style="font-size:12px;font-weight:900;color:${colectoraTraffic.badgeTextColor};">${escapeHtml(colectoraTraffic.label)}</div>
            <div style="font-size:10px;color:#f1f5f9;">${escapeHtml(colectoraTraffic.summary)}</div>
          </div>
        </div>
        ${opinionBarHtml}
        ${vehicleMixHtml}
        ${reasonsHtml}
        <div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.12);display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:9.5px;color:#cbd5e1;">
          <div style="display:flex;align-items:center;gap:4px;"><span style="width:7px;height:7px;border-radius:9999px;background:#22c55e;display:inline-block;"></span>Fluido (Verde)</div>
          <div style="display:flex;align-items:center;gap:4px;"><span style="width:7px;height:7px;border-radius:9999px;background:#eab308;display:inline-block;"></span>Moderado (Amarillo)</div>
          <div style="display:flex;align-items:center;gap:4px;"><span style="width:7px;height:7px;border-radius:9999px;background:#f97316;display:inline-block;"></span>Denso (Naranja)</div>
          <div style="display:flex;align-items:center;gap:4px;"><span style="width:7px;height:7px;border-radius:9999px;background:#ef4444;display:inline-block;"></span>Severa (Rojo)</div>
        </div>
        <button
          type="button"
          data-rotonda-report-btn="true"
          style="margin-top:8px;width:100%;padding:7px 10px;border-radius:10px;background:#FFF19A;color:#101114;border:1.5px solid #101114;font-size:10.5px;font-weight:900;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;box-shadow:0 2px 8px rgba(0,0,0,0.45);"
        >
          <span>🛣️</span>
          <span>Reportar en Circuito Rotonda Macdonald</span>
          <span>➔</span>
        </button>
      </div>
    `;

    const hitAreaLine = L.polyline(COLECTORA_CIRCUIT_COORDINATES, {
      color: colectoraTraffic.color,
      weight: 22,
      opacity: 0.01,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(layer);

    mainCircuitLine.bindTooltip(tooltipHtml, {
      sticky: true,
      className: 'uppa-map-tooltip',
    });
    mainCircuitLine.bindPopup(popupHtml, { autoPan: false });
    flowCircuitLine.bindPopup(popupHtml, { autoPan: false });
    hitAreaLine.bindPopup(popupHtml, { autoPan: false });

    const revealOnInteract = () => {
      triggerRotondaIndicatorRef.current();
    };
    mainCircuitLine.on('mouseover click mousedown touchstart', revealOnInteract);
    flowCircuitLine.on('mouseover click mousedown touchstart', revealOnInteract);
    hitAreaLine.on('mouseover click mousedown touchstart', revealOnInteract);

    const bindPopupReportButton = (ev: L.PopupEvent) => {
      const popupEl = ev.popup.getElement();
      if (!popupEl) return;
      const btn = popupEl.querySelector('[data-rotonda-report-btn="true"]') as HTMLButtonElement | null;
      if (!btn) return;
      btn.onclick = (clickEv) => {
        clickEv.preventDefault();
        clickEv.stopPropagation();
        playMicroSound('ui_tap');
        mapInstanceRef.current?.closePopup();
        resetHideTimerRef.current();
        setIsStopsPanelOpen(false);
        setIsEventFilterPanelOpen(false);
        setIsEventsPanelOpen(true);
        setHighlightRotondaReportCard(true);
        setTimeout(() => {
          rotondaReportCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
        setTimeout(() => {
          setHighlightRotondaReportCard(false);
        }, 2600);
      };
    };

    mainCircuitLine.on('popupopen', bindPopupReportButton);
    flowCircuitLine.on('popupopen', bindPopupReportButton);
    hitAreaLine.on('popupopen', bindPopupReportButton);
  }, [colectoraTraffic]);

  // Indicador flotante compacto ("Fluido" / "Moderado" / "Denso" / "Severo") con flechita externa por encima de la rotonda y exposición de 2s
  useEffect(() => {
    if (!mapInstanceRef.current || !rotondaBadgeLayerRef.current) return;
    const badgeLayer = rotondaBadgeLayerRef.current;
    badgeLayer.clearLayers();
    if (!isRotondaIndicatorVisible) return;

    const badgeMarker = L.marker(COLECTORA_CIRCUIT_INDICATOR_ANCHOR, {
      icon: L.divIcon({
        className: 'custom-colectora-circuit-badge',
        html: `
          <div style="display:inline-flex;flex-direction:column;align-items:center;cursor:pointer;transform:translate(-50%,calc(-100% - 6px));pointer-events:auto;">
            <div style="display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:9999px;background:rgba(16,17,20,0.94);border:1.5px solid ${colectoraTraffic.color};box-shadow:0 2px 8px ${colectoraTraffic.glowColor}66;white-space:nowrap;">
              <span style="width:6px;height:6px;border-radius:9999px;background:${colectoraTraffic.color};box-shadow:0 0 4px ${colectoraTraffic.color};display:inline-block;flex-shrink:0;"></span>
              <span style="font-size:9px;line-height:1.1;font-weight:900;color:#ffffff;letter-spacing:0.01em;">${escapeHtml(colectoraTraffic.shortLabel)}</span>
            </div>
            <svg width="10" height="8" viewBox="0 0 10 8" fill="none" style="display:block;margin-top:-1px;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.65));" aria-hidden="true">
              <path d="M5 7.5L1 1.5H9L5 7.5Z" fill="${colectoraTraffic.color}" />
            </svg>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
      zIndexOffset: 470,
    });
    badgeMarker.on('click mousedown touchstart', () => {
      triggerRotondaIndicatorRef.current();
    });
    badgeMarker.addTo(badgeLayer);
  }, [isRotondaIndicatorVisible, colectoraTraffic]);

  // Animación dinámica de autitos, colectivos y motos sobre la traza cerrada de la Rotonda Macdonald
  // Cantidad, mezcla, velocidad y efecto freno/cola reflejan en vivo el equilibrio real de opiniones.
  useEffect(() => {
    if (!mapInstanceRef.current || !rotondaVehiclesLayerRef.current) return;
    const layer = rotondaVehiclesLayerRef.current;
    layer.clearLayers();

    const metrics = buildRoutePolylineMetrics(COLECTORA_CIRCUIT_COORDINATES, [], true);
    if (metrics.totalDistM <= 0 || metrics.coords.length < 2) return;

    const { vehicleMix, densityFactor, speedCycleSec } = colectoraTraffic;
    const roster = buildRotondaVehicleRoster(vehicleMix, densityFactor);
    if (roster.length === 0) return;

    const isHeavyBraking = densityFactor >= 0.52;
    const waveAmplitude =
      densityFactor >= 0.78 ? 0.016 : densityFactor >= 0.52 ? 0.008 : 0.0;
    const waveFreq = densityFactor >= 0.78 ? 1.5 : 1.05;

    const computeVehiclePos = (
      spec: (typeof roster)[number],
      elapsedSec: number
    ): { lat: number; lng: number; headingDeg: number } => {
      const baseProgress = (spec.baseFraction + (elapsedSec / speedCycleSec) * spec.speedJitter) % 1;
      const stopAndGo =
        waveAmplitude > 0
          ? Math.sin(elapsedSec * waveFreq + spec.phaseOffset) * waveAmplitude
          : 0;
      let frac = (baseProgress + stopAndGo) % 1;
      if (frac < 0) frac += 1;

      const sample = samplePointAtDistance(metrics, frac * metrics.totalDistM, 1);

      // Desplazamiento lateral perpendicular mínimo para carriles y sobrepaso sutil de motos
      const dynamicSway =
        spec.kind === 'moto' && isHeavyBraking
          ? Math.sin(elapsedSec * 1.4 + spec.phaseOffset) * 0.000014
          : 0;
      const offset = spec.laneOffsetDeg + dynamicSway;
      const headingRad = (sample.headingDeg * Math.PI) / 180;
      const latOffset = -Math.sin(headingRad) * offset;
      const lngOffset = Math.cos(headingRad) * offset * 1.18;

      return {
        lat: sample.lat + latOffset,
        lng: sample.lng + lngOffset,
        headingDeg: sample.headingDeg,
      };
    };

    const initSec = Date.now() / 1000;
    const entries = roster.map((spec) => {
      const initPos = computeVehiclePos(spec, initSec);
      const sizeW = spec.kind === 'bus' ? 13 : spec.kind === 'moto' ? 9 : 12;
      const sizeH = spec.kind === 'bus' ? 24 : spec.kind === 'moto' ? 16 : 19;
      const svg = buildRotondaVehicleSvg(spec, isHeavyBraking);

      const marker = L.marker([initPos.lat, initPos.lng], {
        interactive: false,
        keyboard: false,
        zIndexOffset: spec.kind === 'bus' ? 452 : spec.kind === 'moto' ? 455 : 450,
        icon: L.divIcon({
          className: 'uppa-rotonda-vehicle-wrapper',
          html: `<div class="uppa-rotonda-vehicle-rot" style="width:${sizeW}px;height:${sizeH}px;transform:rotate(${Math.round(initPos.headingDeg)}deg);">${svg}</div>`,
          iconSize: [sizeW, sizeH],
          iconAnchor: [sizeW / 2, sizeH / 2],
        }),
      }).addTo(layer);

      return {
        spec,
        marker,
        lastHeading: Math.round(initPos.headingDeg),
      };
    });

    let rafId: number | null = null;
    let lastTickMs = 0;

    const step = (nowMs: number) => {
      rafId = window.requestAnimationFrame(step);
      if (document.hidden) return;
      if (nowMs - lastTickMs < 55) return;
      lastTickMs = nowMs;

      const elapsedSec = Date.now() / 1000;
      for (const entry of entries) {
        const pos = computeVehiclePos(entry.spec, elapsedSec);
        entry.marker.setLatLng([pos.lat, pos.lng]);

        const roundedHeading = Math.round(pos.headingDeg);
        if (Math.abs(roundedHeading - entry.lastHeading) >= 2) {
          entry.lastHeading = roundedHeading;
          const el = entry.marker.getElement();
          const rotEl = el?.querySelector<HTMLElement>('.uppa-rotonda-vehicle-rot');
          if (rotEl) {
            rotEl.style.transform = `rotate(${roundedHeading}deg)`;
          }
        }
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      layer.clearLayers();
    };
  }, [
    colectoraTraffic.vehiclesCount,
    colectoraTraffic.densityFactor,
    colectoraTraffic.speedCycleSec,
    colectoraTraffic.vehicleMix.cars,
    colectoraTraffic.vehicleMix.buses,
    colectoraTraffic.vehicleMix.motos,
  ]);

  // Río Paraná de las Palmas: micro indicadores animados anclados estrictamente sobre el cauce del río
  // (no siguen el desplazamiento ni flotan encima de otros datos del mapa al hacer scroll/pan).
  useEffect(() => {
    if (!mapInstanceRef.current || !riverLevelLayerRef.current) return;
    const layer = riverLevelLayerRef.current;
    layer.clearLayers();
    primaryRiverMarkerRef.current = null;
    if (!zarateRiverLevel || !riverAlertInfo) return;

    const accent = riverAlertInfo.accentHex;
    const glow = riverAlertInfo.glowHex;
    const badgeBg = riverAlertInfo.badgeBg;
    const badgeBorder = riverAlertInfo.badgeBorder;
    const isHighAlert = riverAlertInfo.isHighAlert;
    const rippleDur = `${riverAlertInfo.rippleDurationSec}s`;

    // Cauce suavizado y animado en 3 capas estrictamente sobre el eje del Río Paraná de las Palmas
    L.polyline(PARANA_PALMAS_SMOOTH_GEOM.coords, {
      color: glow,
      weight: isHighAlert ? 16 : 12,
      opacity: isHighAlert ? 0.34 : 0.22,
      className: isHighAlert ? 'uppa-river-bed-glow-alert' : 'uppa-river-bed-glow',
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(layer);

    L.polyline(PARANA_PALMAS_SMOOTH_GEOM.coords, {
      color: accent,
      weight: isHighAlert ? 3.5 : 2.6,
      opacity: isHighAlert ? 0.90 : 0.68,
      dashArray: '14, 14',
      className: isHighAlert ? 'uppa-river-flow-line-alert' : 'uppa-river-flow-line',
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(layer);

    L.polyline(PARANA_PALMAS_SMOOTH_GEOM.coords, {
      color: '#f0f9ff',
      weight: isHighAlert ? 1.8 : 1.4,
      opacity: isHighAlert ? 0.72 : 0.50,
      dashArray: '6, 22',
      className: isHighAlert ? 'uppa-river-flow-shimmer-alert' : 'uppa-river-flow-shimmer',
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(layer);

    // Marcadores direccionales (flechas de corriente) fluyendo río abajo sobre el cauce real
    const chevronCount = 7;
    const cycleSec =
      riverAlertInfo.tier === 'evacuacion'
        ? 10
        : riverAlertInfo.tier === 'alerta'
        ? 14
        : riverAlertInfo.tier === 'alto'
        ? 19
        : 26;
    const chevronColor = riverAlertInfo.tier === 'normal' ? '#e0f2fe' : '#fff7ed';
    const chevronSvg = `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 8.5L6 4L9.5 8.5" stroke="${chevronColor}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 10.6L6 7.4L8.5 10.6" stroke="${accent}" stroke-width="1.3" stroke-opacity="0.85" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    const chevronEntries = Array.from({ length: chevronCount }, (_, i) => {
      const phase = i / chevronCount;
      const initPos = sampleRiverPointAt(phase);
      const marker = L.marker([initPos.lat, initPos.lng], {
        interactive: false,
        keyboard: false,
        zIndexOffset: 95,
        icon: L.divIcon({
          className: 'uppa-river-chevron-wrapper',
          html: `<div class="uppa-river-chevron-rot" style="width:12px;height:12px;--uppa-river-glow:${glow}cc;transform:rotate(${Math.round(initPos.bearingDeg)}deg);opacity:0.9;">${chevronSvg}</div>`,
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        }),
      }).addTo(layer);
      return {
        phase,
        marker,
        lastBearing: Math.round(initPos.bearingDeg),
      };
    });

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let riverRafId: number | null = null;
    let lastRiverTickMs = 0;

    if (!prefersReducedMotion) {
      const animateRiverFlow = (nowMs: number) => {
        riverRafId = window.requestAnimationFrame(animateRiverFlow);
        if (document.hidden) return;
        if (nowMs - lastRiverTickMs < 50) return;
        lastRiverTickMs = nowMs;

        const baseProgress = (nowMs / (cycleSec * 1000)) % 1;
        for (const entry of chevronEntries) {
          const p = (entry.phase + baseProgress) % 1;
          const pos = sampleRiverPointAt(p);
          entry.marker.setLatLng([pos.lat, pos.lng]);

          // Desvanecimiento suave en los extremos del tramo visible del río
          const edgeFade = Math.min(1, p / 0.1, (1 - p) / 0.1);
          const el = entry.marker.getElement();
          const rotEl = el?.querySelector<HTMLElement>('.uppa-river-chevron-rot');
          if (rotEl) {
            const rounded = Math.round(pos.bearingDeg);
            if (Math.abs(rounded - entry.lastBearing) >= 1) {
              entry.lastBearing = rounded;
              rotEl.style.transform = `rotate(${rounded}deg)`;
            }
            rotEl.style.opacity = `${(0.2 + edgeFade * 0.78).toFixed(2)}`;
          }
        }
      };
      riverRafId = window.requestAnimationFrame(animateRiverFlow);
    }

    const maxScaleMeters = Math.max(2.6, (zarateRiverLevel.evacuationLevelMeters || 2.4) * 1.15);
    const barPct =
      zarateRiverLevel.heightMeters !== null
        ? Math.max(4, Math.min(100, (zarateRiverLevel.heightMeters / maxScaleMeters) * 100))
        : Math.max(4, Math.min(100, riverAlertInfo.percentOfAlert));
    const alertMarkPct = Math.max(
      10,
      Math.min(96, ((zarateRiverLevel.alertLevelMeters || 2.2) / maxScaleMeters) * 100)
    );
    const evacMarkPct = Math.max(
      15,
      Math.min(98, ((zarateRiverLevel.evacuationLevelMeters || 2.4) / maxScaleMeters) * 100)
    );

    const alertCalloutHtml = isHighAlert
      ? `
        <div style="margin-top:6px;padding:6px 8px;border-radius:10px;background:${badgeBg};border:1px solid ${badgeBorder};display:flex;flex-direction:column;gap:2px;">
          <div style="font-size:10.5px;font-weight:900;color:${accent};letter-spacing:0.02em;">
            ${riverAlertInfo.tier === 'evacuacion' ? '🚨' : '⚠️'} ${escapeHtml(riverAlertInfo.headline)}
          </div>
          ${
            riverAlertInfo.excessLabel
              ? `<div style="font-size:9.5px;font-weight:700;color:#f8fafc;">${escapeHtml(riverAlertInfo.excessLabel)}</div>`
              : ''
          }
        </div>
      `
      : '';

    const popupHtml = `
      <div style="font-family:inherit;padding:2px;color:#ffffff;min-width:230px;max-width:280px;line-height:1.35;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span style="font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:0.04em;color:${accent};">
            ${isHighAlert ? '⚠️' : '🌊'} Río Paraná de las Palmas
          </span>
          <span style="font-size:9px;font-weight:900;padding:1px 6px;border-radius:6px;background:${badgeBg};border:1px solid ${badgeBorder};color:${accent};">
            ${escapeHtml(riverAlertInfo.statusLabel)}
          </span>
        </div>
        ${alertCalloutHtml}
        <div style="margin-top:6px;display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
          <div style="font-size:22px;font-weight:900;color:#ffffff;font-variant-numeric:tabular-nums;">
            ${escapeHtml(zarateRiverLevel.heightLabel)}
          </div>
          <div style="font-size:11px;font-weight:800;color:${
            zarateRiverLevel.trend === 'subiendo'
              ? '#fbbf24'
              : zarateRiverLevel.trend === 'bajando'
              ? '#7dd3fc'
              : '#cbd5e1'
          };">
            ${zarateRiverLevel.trendSymbol} ${
              zarateRiverLevel.trend === 'subiendo'
                ? 'Subiendo'
                : zarateRiverLevel.trend === 'bajando'
                ? 'Bajando'
                : 'Estable'
            }
          </div>
        </div>
        <div style="margin-top:6px;position:relative;width:100%;height:7px;border-radius:9999px;background:rgba(255,255,255,0.12);overflow:visible;">
          <div style="width:${barPct}%;height:100%;background:${accent};border-radius:9999px;"></div>
          <span title="Alerta (${zarateRiverLevel.alertLevelMeters.toFixed(2).replace('.', ',')} m)" style="position:absolute;left:${alertMarkPct}%;top:-2px;width:2px;height:11px;background:#f59e0b;border-radius:1px;"></span>
          <span title="Evacuación (${zarateRiverLevel.evacuationLevelMeters.toFixed(2).replace('.', ',')} m)" style="position:absolute;left:${evacMarkPct}%;top:-2px;width:2px;height:11px;background:#ef4444;border-radius:1px;"></span>
        </div>
        <div style="margin-top:3px;display:flex;justify-content:space-between;font-size:8.5px;color:#94a3b8;font-variant-numeric:tabular-nums;">
          <span>0 m</span>
          <span style="color:#fbbf24;">Alerta ${zarateRiverLevel.alertLevelMeters.toFixed(2).replace('.', ',')} m</span>
          <span style="color:#f87171;">Evac. ${zarateRiverLevel.evacuationLevelMeters.toFixed(2).replace('.', ',')} m</span>
        </div>
        ${
          zarateRiverLevel.distanceToAlertLabel &&
          !(riverAlertInfo.tier === 'evacuacion' && riverAlertInfo.excessLabel)
            ? `<div style="margin-top:5px;font-size:10px;color:#e2e8f0;">${escapeHtml(zarateRiverLevel.distanceToAlertLabel)}</div>`
            : ''
        }
        ${
          zarateRiverLevel.trendSummary
            ? `<div style="margin-top:3px;font-size:10px;color:#cbd5e1;">${zarateRiverLevel.trendSymbol} ${escapeHtml(zarateRiverLevel.trendSummary)}</div>`
            : ''
        }
        <div style="margin-top:6px;display:flex;gap:10px;flex-wrap:wrap;font-size:10px;color:#cbd5e1;font-variant-numeric:tabular-nums;">
          ${zarateRiverLevel.delta24hLabel ? `<span>24 h: <b style="color:#fff;">${escapeHtml(zarateRiverLevel.delta24hLabel)}</b></span>` : ''}
          ${zarateRiverLevel.delta7dLabel ? `<span>7 d: <b style="color:#fff;">${escapeHtml(zarateRiverLevel.delta7dLabel)}</b></span>` : ''}
        </div>
        ${
          zarateRiverLevel.readingLabel
            ? `<div style="margin-top:6px;padding-top:5px;border-top:1px solid rgba(255,255,255,0.12);font-size:9.5px;color:#94a3b8;">${escapeHtml(zarateRiverLevel.readingLabel)}</div>`
            : ''
        }
        ${
          zarateRiverLevel.prefecturaLabel
            ? `<div style="margin-top:2px;font-size:9.5px;color:#94a3b8;">${escapeHtml(zarateRiverLevel.prefecturaLabel)}</div>`
            : ''
        }
        <div style="margin-top:5px;font-size:9px;color:#64748b;">
          Fuente: <a href="${escapeHtml(zarateRiverLevel.sourceUrl)}" target="_blank" rel="noopener noreferrer" style="color:${accent};text-decoration:underline;">Copernicus Argentina</a> · Prefectura / SNIH / INA · cada 10 min
        </div>
      </div>
    `;

    const showCompactPill = mapZoomLevel >= 10 || isHighAlert;
    const alertIconSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="${accent}" stroke="#0a1320" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4" stroke="#0a1320" stroke-width="2.4"/><path d="M12 17h.01" stroke="#0a1320" stroke-width="2.6"/></svg>`;
    const waveSvg = `<svg width="11" height="8" viewBox="0 0 12 8" fill="none" aria-hidden="true" style="flex-shrink:0;"><path d="M1 3.2C2.3 1.5 3.7 1.5 5 3.2C6.3 4.9 7.7 4.9 9 3.2C9.8 2.2 10.4 1.9 11 2.2" stroke="${accent}" stroke-width="1.5" stroke-linecap="round"/><path d="M1 6.2C2.3 4.5 3.7 4.5 5 6.2C6.3 7.9 7.7 7.9 9 6.2C9.8 5.2 10.4 4.9 11 5.2" stroke="${accent}" stroke-width="1.2" stroke-opacity="0.7" stroke-linecap="round"/></svg>`;

    PARANA_PALMAS_ANCHORS.forEach((anchor, idx) => {
      const rippleDelay = `${(idx * 0.65).toFixed(2)}s`;
      const html =
        anchor.isPrimary && showCompactPill
          ? `
            <div style="position:relative;width:0;height:0;--uppa-river-color:${accent};--uppa-river-glow:${glow}aa;">
              <span class="uppa-river-ripple-ring" style="animation-duration:${rippleDur};${isHighAlert ? 'width:46px;height:46px;border-width:2px;' : ''}"></span>
              <span class="uppa-river-ripple-ring uppa-river-ripple-ring-delayed" style="animation-duration:${rippleDur};animation-delay:${(riverAlertInfo.rippleDurationSec / 2).toFixed(2)}s;${isHighAlert ? 'width:46px;height:46px;border-width:2px;' : ''}"></span>
              <div class="uppa-river-micro-node ${isHighAlert ? 'uppa-river-micro-node-alert' : ''}" style="display:inline-flex;align-items:center;gap:4px;padding:${isHighAlert ? '3px 7px' : '2px 6px'};border-radius:9999px;background:${isHighAlert ? 'rgba(15,18,24,0.94)' : 'rgba(10,19,32,0.88)'};border:${isHighAlert ? '1.5px' : '1px'} solid ${badgeBorder};box-shadow:0 2px 10px ${glow}77;white-space:nowrap;cursor:pointer;backdrop-filter:blur(4px);">
                ${isHighAlert ? alertIconSvg : waveSvg}
                ${
                  isHighAlert && riverAlertInfo.mapTag
                    ? `<span style="font-size:8.5px;line-height:1;font-weight:900;letter-spacing:0.04em;color:${accent};">${escapeHtml(riverAlertInfo.mapTag)}</span>`
                    : ''
                }
                <span style="font-size:9.5px;line-height:1.1;font-weight:900;color:#f0f9ff;font-variant-numeric:tabular-nums;">${escapeHtml(zarateRiverLevel.heightLabel)}</span>
                <span style="font-size:9px;line-height:1;font-weight:900;color:${
                  zarateRiverLevel.trend === 'subiendo'
                    ? '#fbbf24'
                    : zarateRiverLevel.trend === 'bajando'
                    ? '#7dd3fc'
                    : '#94a3b8'
                };">${zarateRiverLevel.trendSymbol}</span>
              </div>
            </div>
          `
          : `
            <div style="position:relative;width:0;height:0;--uppa-river-color:${accent};">
              <span class="uppa-river-ripple-ring" style="width:${isHighAlert ? 28 : 20}px;height:${isHighAlert ? 28 : 20}px;animation-duration:${rippleDur};animation-delay:${rippleDelay};${isHighAlert ? 'border-width:2px;' : ''}"></span>
              <span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:${isHighAlert ? 10 : 8}px;height:${isHighAlert ? 10 : 8}px;border-radius:9999px;background:${accent};border:1.5px solid rgba(10,19,32,0.92);box-shadow:0 0 ${isHighAlert ? 9 : 6}px ${accent};display:block;cursor:pointer;"></span>
            </div>
          `;

      const marker = L.marker([anchor.lat, anchor.lng], {
        icon: L.divIcon({
          className: 'uppa-river-marker-wrapper',
          html,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        }),
        zIndexOffset: anchor.isPrimary ? (isHighAlert ? 210 : 130) : isHighAlert ? 170 : 115,
      }).addTo(layer);

      marker.bindPopup(popupHtml, { autoPan: false });
      if (anchor.isPrimary) {
        primaryRiverMarkerRef.current = marker;
      }
    });

    return () => {
      if (riverRafId !== null) {
        window.cancelAnimationFrame(riverRafId);
      }
      layer.clearLayers();
      primaryRiverMarkerRef.current = null;
    };
  }, [zarateRiverLevel, riverAlertInfo, mapZoomLevel]);

  // Events Markers (Waze Style with Pastel Tones & Category Filtering)
  useEffect(() => {
    if (!mapInstanceRef.current || !eventsLayerRef.current) return;
    const layer = eventsLayerRef.current;
    layer.clearLayers();

    if (!showEvents) return;

    const getEventBadge = (type: any) => {
      switch (type) {
        case 'bus_location':
        case 'ubicacion_colectivo':
          // CYAN / CELESTE VIBRANTE: Ubicación del Colectivo en tiempo real
          return { icon: '📍', shortLabel: 'Colectivo', bg: 'bg-cyan-500', ring: 'ring-cyan-300/80 animate-pulse', border: 'border-cyan-400' };
        case 'accident':
        case 'accidente':
          // ROJO: Accidente
          return { icon: '💥', shortLabel: 'Accidente', bg: 'bg-red-600', ring: 'ring-red-400/70', border: 'border-red-500' };
        case 'late':
        case 'demora':
          // AMARILLO: Demora (2 hs)
          return { icon: '⏳', shortLabel: 'Demora', bg: 'bg-yellow-500', ring: 'ring-yellow-300/70', border: 'border-yellow-400' };
        case 'traffic':
        case 'congestion':
          // NARANJA: Congestión / Tránsito lento (2 hs)
          return { icon: '🚗', shortLabel: 'Tránsito lento', bg: 'bg-orange-500', ring: 'ring-orange-400/70', border: 'border-orange-400' };
        case 'corte':
        case 'desvio':
          // VIOLETA: Corte de calle / Desvío (3 hs)
          return { icon: '🚧', shortLabel: 'Corte / Desvío', bg: 'bg-purple-600', ring: 'ring-purple-400/70', border: 'border-purple-400' };
        case 'alerta':
        case 'peligro':
        case 'incidente':
        case 'danger':
          // ÁMBAR: Alerta General / Peligro (6 hs)
          return { icon: '⚠️', shortLabel: 'Alerta', bg: 'bg-amber-500', ring: 'ring-amber-400/70', border: 'border-amber-400' };
        case 'control':
        case 'control_policial':
          return { icon: '👮', shortLabel: 'Control policial', bg: 'bg-indigo-600', ring: 'ring-indigo-300/85', border: 'border-indigo-400' };
        case 'transporte_alternativo':
          // AZUL: Transporte alternativo
          return { icon: '🚕', shortLabel: 'Alternativo', bg: 'bg-blue-600', ring: 'ring-blue-400/70', border: 'border-blue-400' };
        case 'moving':
        case 'servicio_normal':
        case 'con_asiento':
        case 'normal':
          // VERDE: Servicio normal / con asiento (5 min)
          return { icon: '⚡', shortLabel: 'Fluido', bg: 'bg-emerald-500', ring: 'ring-emerald-400/70', border: 'border-emerald-400' };
        case 'breakdown':
        case 'desperfecto':
        case 'averiado':
        case 'averia':
          // ROSA: Unidad averiada (5 hs)
          return { icon: '🔧', shortLabel: 'Avería', bg: 'bg-rose-600', ring: 'ring-rose-400/70', border: 'border-rose-400' };
        case 'missed':
        case 'no_paro':
        case 'salteo':
          // NARANJA OSCURO: No paró el colectivo (5 min)
          return { icon: '❌', shortLabel: 'No paró', bg: 'bg-amber-600', ring: 'ring-amber-400/70', border: 'border-amber-400' };
        case 'inundacion':
          // CIAN: Calle anegada / inundada (24 hs)
          return { icon: '🌧️', shortLabel: 'Inundación', bg: 'bg-cyan-600', ring: 'ring-cyan-400/70', border: 'border-cyan-400' };
        default:
          return { icon: '⚠️', shortLabel: 'Evento', bg: 'bg-amber-500', ring: 'ring-amber-400/70', border: 'border-amber-400' };
      }
    };

    events.forEach((ev) => {
      // Filtrar y descartar de forma infalible cualquier evento simulado o de prueba
      if (!isRealCommunityReport(ev)) return;
      if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng) || (ev.lat === 0 && ev.lng === 0)) return;

      // Identificar el corredor del evento para etiquetado; las ubicaciones de colectivo (60s) se filtran por el corredor activo,
      // mientras que los eventos comunitarios (control policial, accidente, corte, inundación, etc.) permanecen incrustados
      // en el mapa visibles para todos los usuarios de la plataforma.
      const evIsZl = isZarateLujanEvent(ev);
      const evIsZe = !evIsZl && isZarateEscobarEvent(ev);
      const evIs194 = !evIsZl && !evIsZe && isLinea194Event(ev);
      const evIs204 = !evIsZl && !evIsZe && !evIs194 && isLinea204Event(ev);
      const evIsLz = !evIsZl && !evIsZe && !evIs194 && !evIs204 && isLimaZarateEvent(ev);
      const evCorridor: CorridorId = evIsZl
        ? 'zarate-lujan'
        : evIsZe
        ? 'zarate-escobar'
        : evIs194
        ? 'linea-194'
        : evIs204
        ? 'linea-204'
        : evIsLz
        ? 'lima-zarate'
        : 'zarate-campana';
      if (ev.type === 'bus_location' && evCorridor !== currentCorridor) return;

      const catKey = getEventCategoryKey(ev.type);
      if (activeEventCategories[catKey] === false) return;
      if (isColectoraMapEvent(ev) && activeEventCategories.colectora === false) return;

      const renderNowMs = Date.now();
      // Caducidad automática según tipo configurado en eventExpiration.ts
      if (isMapEventExpired(ev, renderNowMs)) {
        return;
      }

      const isSelected = selectedEvent?.id === ev.id;

      let eventIcon: L.DivIcon;

      if (ev.type === 'bus_location') {
        const created = ev.createdAtMs || (typeof ev.reportedAt === 'number' ? ev.reportedAt : renderNowMs);
        const remainingSec = Math.max(0, 60 - Math.floor((renderNowMs - created) / 1000));
        const isZarateDir = ev.direction === 'hacia_zarate' || ev.sentido === 'hacia_zarate';
        const dirLabel = evIsZl
          ? isZarateDir
            ? 'Z-L · ➡️ A Zárate'
            : 'Z-L · ⬅️ A Luján'
          : evIsZe
          ? isZarateDir
            ? 'Z-E · ➡️ A Zárate'
            : 'Z-E · ⬅️ A Escobar'
          : evIs194
          ? isZarateDir
            ? '194 · ➡️ A Zárate'
            : '194 · ⬅️ A Once'
          : evIs204
          ? isZarateDir
            ? '204 · ➡️ A Zárate'
            : '204 · ⬅️ A Escobar'
          : evIsLz
          ? isZarateDir
            ? 'L-Z · ➡️ A Zárate'
            : 'L-Z · ⬅️ A Lima'
          : isZarateDir
          ? 'Z-C · ➡️ A Zárate'
          : 'Z-C · ⬅️ A Malvinas';
        const speedText = ev.velocidadKmH ? `${ev.velocidadKmH} km/h` : '';

        const pinBg = evIsZl
          ? isZarateDir
            ? 'bg-fuchsia-600'
            : 'bg-purple-600'
          : evIsZe
          ? isZarateDir
            ? 'bg-emerald-600'
            : 'bg-teal-600'
          : evIs194
          ? isZarateDir
            ? 'bg-orange-600'
            : 'bg-amber-600'
          : evIs204
          ? isZarateDir
            ? 'bg-indigo-600'
            : 'bg-violet-600'
          : evIsLz
          ? isZarateDir
            ? 'bg-rose-600'
            : 'bg-pink-600'
          : isZarateDir
          ? 'bg-red-600'
          : 'bg-blue-600';
        const pinShadow = evIsZl
          ? isZarateDir
            ? 'shadow-[0_0_20px_rgba(192,38,211,0.9)]'
            : 'shadow-[0_0_20px_rgba(147,51,234,0.9)]'
          : evIsZe
          ? isZarateDir
            ? 'shadow-[0_0_20px_rgba(5,150,105,0.9)]'
            : 'shadow-[0_0_20px_rgba(13,148,136,0.9)]'
          : evIs194
          ? isZarateDir
            ? 'shadow-[0_0_20px_rgba(234,88,12,0.92)]'
            : 'shadow-[0_0_20px_rgba(217,119,6,0.92)]'
          : evIs204
          ? isZarateDir
            ? 'shadow-[0_0_20px_rgba(79,70,229,0.92)]'
            : 'shadow-[0_0_20px_rgba(124,58,237,0.92)]'
          : evIsLz
          ? isZarateDir
            ? 'shadow-[0_0_20px_rgba(244,63,94,0.92)]'
            : 'shadow-[0_0_20px_rgba(236,72,153,0.92)]'
          : isZarateDir
          ? 'shadow-[0_0_20px_rgba(220,38,38,0.85)]'
          : 'shadow-[0_0_20px_rgba(37,99,235,0.85)]';
        const pinRing = evIsZl
          ? isZarateDir
            ? 'ring-fuchsia-300'
            : 'ring-purple-300'
          : evIsZe
          ? isZarateDir
            ? 'ring-emerald-300'
            : 'ring-teal-300'
          : evIs194
          ? isZarateDir
            ? 'ring-orange-300'
            : 'ring-amber-300'
          : evIs204
          ? isZarateDir
            ? 'ring-indigo-300'
            : 'ring-violet-300'
          : evIsLz
          ? isZarateDir
            ? 'ring-rose-300'
            : 'ring-pink-300'
          : isZarateDir
          ? 'ring-red-300'
          : 'ring-blue-300';
        const pingBg = evIsZl
          ? isZarateDir
            ? 'bg-fuchsia-400'
            : 'bg-purple-400'
          : evIsZe
          ? isZarateDir
            ? 'bg-emerald-400'
            : 'bg-teal-400'
          : evIs194
          ? isZarateDir
            ? 'bg-orange-400'
            : 'bg-amber-400'
          : evIs204
          ? isZarateDir
            ? 'bg-indigo-400'
            : 'bg-violet-400'
          : evIsLz
          ? isZarateDir
            ? 'bg-rose-400'
            : 'bg-pink-400'
          : isZarateDir
          ? 'bg-red-400'
          : 'bg-blue-400';
        const dotBg = evIsZl
          ? isZarateDir
            ? 'bg-fuchsia-200'
            : 'bg-purple-200'
          : evIsZe
          ? isZarateDir
            ? 'bg-emerald-200'
            : 'bg-teal-200'
          : evIs194
          ? isZarateDir
            ? 'bg-orange-200'
            : 'bg-amber-200'
          : evIs204
          ? isZarateDir
            ? 'bg-indigo-200'
            : 'bg-violet-200'
          : evIsLz
          ? isZarateDir
            ? 'bg-rose-200'
            : 'bg-pink-200'
          : isZarateDir
          ? 'bg-red-300'
          : 'bg-blue-300';
        const badgeBorder = evIsZl
          ? isZarateDir
            ? 'border-fuchsia-400/85'
            : 'border-purple-400/85'
          : evIsZe
          ? isZarateDir
            ? 'border-emerald-400/85'
            : 'border-teal-400/85'
          : evIs194
          ? isZarateDir
            ? 'border-orange-400/85'
            : 'border-amber-400/85'
          : evIs204
          ? isZarateDir
            ? 'border-indigo-400/85'
            : 'border-violet-400/85'
          : evIsLz
          ? isZarateDir
            ? 'border-rose-400/85'
            : 'border-pink-400/85'
          : isZarateDir
          ? 'border-red-400/80'
          : 'border-blue-400/80';
        const badgeText = evIsZl
          ? isZarateDir
            ? 'text-fuchsia-200'
            : 'text-purple-200'
          : evIsZe
          ? isZarateDir
            ? 'text-emerald-200'
            : 'text-teal-200'
          : evIs194
          ? isZarateDir
            ? 'text-orange-200'
            : 'text-amber-200'
          : evIs204
          ? isZarateDir
            ? 'text-indigo-200'
            : 'text-violet-200'
          : evIsLz
          ? isZarateDir
            ? 'text-rose-200'
            : 'text-pink-200'
          : isZarateDir
          ? 'text-red-200'
          : 'text-blue-200';

        if (ev.precisionMetros && ev.precisionMetros <= 120) {
          L.circle([ev.lat, ev.lng], {
            radius: ev.precisionMetros,
            color: evIsZl
              ? isZarateDir
                ? '#e879f9'
                : '#c084fc'
              : evIsZe
              ? isZarateDir
                ? '#34d399'
                : '#2dd4bf'
              : evIs194
              ? isZarateDir
                ? '#fb923c'
                : '#fbbf24'
              : evIs204
              ? isZarateDir
                ? '#818cf8'
                : '#a78bfa'
              : evIsLz
              ? isZarateDir
                ? '#fb7185'
                : '#f472b6'
              : isZarateDir
              ? '#f87171'
              : '#60a5fa',
            fillColor: evIsZl
              ? isZarateDir
                ? '#d946ef'
                : '#9333ea'
              : evIsZe
              ? isZarateDir
                ? '#10b981'
                : '#14b8a6'
              : evIs194
              ? isZarateDir
                ? '#f97316'
                : '#f59e0b'
              : evIs204
              ? isZarateDir
                ? '#6366f1'
                : '#8b5cf6'
              : evIsLz
              ? isZarateDir
                ? '#f43f5e'
                : '#ec4899'
              : isZarateDir
              ? '#ef4444'
              : '#3b82f6',
            fillOpacity: isSelected ? 0.14 : 0.06,
            weight: 1,
            dashArray: '3 3',
            interactive: false,
          }).addTo(layer);
        }

        eventIcon = L.divIcon({
          className: 'custom-bus-location-marker',
          html: `
            <div class="w-[156px] flex flex-col items-center cursor-pointer group">
              <div class="relative w-9 h-9 rounded-2xl ${pinBg} text-white ${pinShadow} flex items-center justify-center text-lg font-black ring-2 ${pinRing} hover:scale-110 transition-transform">
                📍
                <span class="absolute -bottom-1 -right-1 flex h-3 w-3">
                  <span class="animate-ping absolute inline-flex h-full w-full rounded-full ${pingBg} opacity-80"></span>
                  <span class="relative inline-flex rounded-full h-3 w-3 ${dotBg} ring-2 ring-black"></span>
                </span>
              </div>
              <div class="mt-1 px-2 py-0.5 rounded-lg bg-black/90 border ${badgeBorder} text-[9.5px] font-mono font-black ${badgeText} whitespace-nowrap shadow-xl flex items-center gap-1.5 pointer-events-none">
                <span>${dirLabel}</span>
                <span class="text-white/40">·</span>
                <span class="uppa-bus-countdown text-amber-300 font-bold" data-created-ms="${created}">${remainingSec}s</span>
                ${speedText ? `<span class="text-emerald-300 font-bold">· ${speedText}</span>` : ''}
              </div>
            </div>
          `,
          iconSize: [156, 58],
          iconAnchor: [78, 18],
        });
      } else {
        const badge = getEventBadge(ev.type);
        const corridorRing = evIsZl
          ? 'ring-fuchsia-400/85'
          : evIsZe
          ? 'ring-emerald-400/85'
          : evIs194
          ? 'ring-orange-400/85'
          : evIs204
          ? 'ring-indigo-400/85'
          : evIsLz
          ? 'ring-rose-400/85'
          : badge.ring;
        const safeShortLabel = escapeHtml(badge.shortLabel);
        eventIcon = L.divIcon({
          className: 'custom-event-marker',
          html: `
            <div class="w-[108px] flex flex-col items-center cursor-pointer group">
              <div class="relative flex items-center justify-center">
                <div class="${badge.bg} text-white w-9 h-9 rounded-2xl flex items-center justify-center text-base font-bold shadow-[0_6px_16px_rgba(0,0,0,0.65)] ring-2 ${
            isSelected ? 'ring-[#FFF19A] scale-125' : corridorRing
          } border border-white/80 group-hover:scale-110 transition-transform">
                  ${badge.icon}
                </div>
                <div class="absolute -top-1.5 -right-2 bg-[#101114] text-[9px] font-mono text-[#B7F36B] font-black px-1.5 py-0.2 rounded-full border border-[#B7F36B]/50 shadow-md">
                  +${ev.confirmations || 1}
                </div>
              </div>
              <div class="mt-0.5 px-1.5 py-0.5 rounded-md bg-black/90 border border-white/20 text-[9px] font-extrabold text-white whitespace-nowrap shadow-lg pointer-events-none">
                ${safeShortLabel}
              </div>
            </div>
          `,
          iconSize: [108, 52],
          iconAnchor: [54, 18],
        });
      }

      const marker = L.marker([ev.lat, ev.lng], {
        icon: eventIcon,
        zIndexOffset: isSelected ? 720 : ev.type === 'bus_location' ? 540 : 500,
      });

      const badge = getEventBadge(ev.type);
      const hasResolvedStreet = Boolean(ev.streetAddress && !isCoordinateAddress(ev.streetAddress));
      const streetText = hasResolvedStreet
        ? escapeHtml(ev.streetAddress)
        : 'Obteniendo dirección exacta...';
      const coordsLabel = `${ev.lat.toFixed(5)}, ${ev.lng.toFixed(5)}`;
      const safeTitle = escapeHtml(ev.title || 'Evento en ruta');
      const safeReporter = escapeHtml(ev.reportedBy || 'Vecino UPPA');
      const safeDesc =
        ev.description && ev.description.trim() !== ev.title.trim()
          ? escapeHtml(ev.description.trim())
          : '';
      const isZarateDirMeta = ev.direction === 'hacia_zarate' || ev.sentido === 'hacia_zarate';
      const telemetryParts: string[] = [];
      if (ev.velocidadKmH) telemetryParts.push(`${ev.velocidadKmH} km/h`);
      if (ev.rumboCardinal && ev.rumboCardinal !== '—') telemetryParts.push(`Rumbo ${escapeHtml(ev.rumboCardinal)}`);
      if (ev.precisionMetros) telemetryParts.push(`±${ev.precisionMetros}m`);

      const busDirectionMetaLabel = evIsZl
        ? isZarateDirMeta
          ? '🟣 ➡️ De Luján hacia Zárate'
          : '🟣 ⬅️ De Zárate hacia Luján'
        : evIsZe
        ? isZarateDirMeta
          ? '🟢 ➡️ De Escobar hacia Zárate'
          : '🟢 ⬅️ De Zárate hacia Escobar'
        : evIs194
        ? isZarateDirMeta
          ? '🟠 ➡️ De Once hacia Zárate'
          : '🟠 ⬅️ De Zárate hacia Once'
        : evIs204
        ? isZarateDirMeta
          ? '🟣 ➡️ De Escobar hacia Zárate (L204)'
          : '🟣 ⬅️ De Zárate hacia Escobar (L204)'
        : evIsLz
        ? isZarateDirMeta
          ? '🩷 ➡️ De Lima hacia Zárate'
          : '🩷 ⬅️ De Zárate hacia Lima'
        : isZarateDirMeta
        ? '🔴 ➡️ De Campana hacia Zárate'
        : '🔵 ⬅️ De Zárate hacia Malvinas';

      const busMetaHtml =
        ev.type === 'bus_location'
          ? `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:4px;font-size:10.5px;font-weight:800;color:${
              evIsZl
                ? '#f0abfc'
                : evIsZe
                ? '#6ee7b7'
                : evIs194
                ? '#fdba74'
                : evIs204
                ? '#a5b4fc'
                : evIsLz
                ? '#fda4af'
                : isZarateDirMeta
                ? '#fca5a5'
                : '#93c5fd'
            };">
              <span>${busDirectionMetaLabel}</span>
              ${telemetryParts.length > 0 ? `<span style="color:#B7F36B;">· ${telemetryParts.join(' · ')}</span>` : ''}
            </div>`
          : telemetryParts.length > 0
          ? `<div style="font-size:10px;font-family:monospace;color:#7dd3fc;margin-top:4px;font-weight:700;">📡 ${telemetryParts.join(' · ')}</div>`
          : '';

      const corridorBadgeHtml = `<div style="display:inline-block;margin-bottom:4px;padding:1px 6px;border-radius:5px;font-size:9px;font-weight:900;background:${
        evIsZl
          ? 'rgba(232,121,249,0.22)'
          : evIsZe
          ? 'rgba(16,185,129,0.22)'
          : evIs194
          ? 'rgba(249,115,22,0.22)'
          : evIs204
          ? 'rgba(99,102,241,0.22)'
          : evIsLz
          ? 'rgba(244,63,94,0.22)'
          : 'rgba(56,189,248,0.16)'
      };color:${evIsZl ? '#f0abfc' : evIsZe ? '#6ee7b7' : evIs194 ? '#fdba74' : evIs204 ? '#a5b4fc' : evIsLz ? '#fda4af' : '#7dd3fc'};border:1px solid ${
        evIsZl
          ? 'rgba(232,121,249,0.45)'
          : evIsZe
          ? 'rgba(16,185,129,0.45)'
          : evIs194
          ? 'rgba(249,115,22,0.45)'
          : evIs204
          ? 'rgba(99,102,241,0.45)'
          : evIsLz
          ? 'rgba(244,63,94,0.45)'
          : 'rgba(56,189,248,0.35)'
      };">${
        evIsZl
          ? '🟣 Corredor Zárate–Luján'
          : evIsZe
          ? '🟢 Corredor Zárate–Escobar'
          : evIs194
          ? '🟠 Línea 194 · Zárate–Once'
          : evIs204
          ? '🟣 Línea 204 · Zárate–Escobar'
          : evIsLz
          ? '🩷 Corredor Lima–Zárate'
          : '🔵 Corredor Zárate–Campana'
      }</div>`;

      marker.bindTooltip(
        `<div style="min-width:190px;max-width:255px;line-height:1.3;">
          ${corridorBadgeHtml}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
            <span style="font-size:11.5px;font-weight:900;color:#FFFFFF;">${badge.icon} ${safeTitle}</span>
            <span style="background:rgba(183,243,107,0.2);color:#B7F36B;font-family:monospace;font-size:9.5px;font-weight:900;padding:1px 5px;border-radius:6px;border:1px solid rgba(183,243,107,0.45);flex-shrink:0;">+${ev.confirmations}</span>
          </div>
          <div style="background:rgba(255,241,154,0.12);border:1px solid rgba(255,241,154,0.35);border-radius:8px;padding:5px 7px;margin-bottom:4px;">
            <div style="font-size:9px;text-transform:uppercase;letter-spacing:0.05em;color:#9299A5;font-weight:800;">Dirección exacta (GPS${ev.precisionMetros ? ` ±${ev.precisionMetros}m` : ''})</div>
            <div style="font-size:11px;font-weight:800;color:#FFF19A;">📍 ${streetText}</div>
            <div style="font-size:9px;font-family:monospace;color:#9299A5;margin-top:2px;">${coordsLabel}</div>
          </div>
          ${busMetaHtml}
          ${safeDesc ? `<div style="font-size:10.5px;color:#E2E8F0;margin-top:3px;">${safeDesc}</div>` : ''}
          <div style="margin-top:4px;font-size:9.5px;color:#9299A5;display:flex;justify-content:space-between;gap:6px;">
            <span>Por <strong style="color:#FFFFFF;">${safeReporter}</strong></span>
            <span style="color:#FFF19A;font-weight:700;">Clic p/ detalle</span>
          </div>
        </div>`,
        {
          direction: 'top',
          offset: [0, ev.type === 'bus_location' ? -22 : -16],
          opacity: 0.98,
          className: 'uppa-map-tooltip',
        }
      );

      marker.on('click', () => {
        onSelectEvent(ev);
      });
      marker.addTo(layer);
    });
  }, [events, selectedEvent, onSelectEvent, showEvents, activeEventCategories, eventsExpiryTick, currentCorridor]);

  // Animación fluida de colectivos sobre el trazado exacto (polyline) de TODAS las líneas activas
  useEffect(() => {
    if (!mapInstanceRef.current || !busesLayerRef.current) return;
    const layer = busesLayerRef.current;
    layer.clearLayers();

    const specs: AnimatedBusSpec[] = [];

    // Línea 228 (Malvinas ↔ Zárate)
    if (showStops && totalRoute.coordinates.length >= 2) {
      specs.push(
        {
          id: 'anim-228-38',
          routeId: totalRoute.id,
          routeLabel: 'Línea 228 (Malvinas ↔ Zárate)',
          routeCode: '228',
          internalNumber: 'Int. 38',
          color: '#06b6d4',
          glowColor: 'rgba(6,182,212,0.55)',
          textColor: '#04131c',
          startFraction: 0.14,
          startDirection: 1,
          speedKmH: 42,
          coords: totalRoute.coordinates,
          stops: totalRoute.stops,
        },
        {
          id: 'anim-228-15',
          routeId: totalRoute.id,
          routeLabel: 'Línea 228 (Malvinas ↔ Zárate)',
          routeCode: '228',
          internalNumber: 'Int. 15',
          color: '#06b6d4',
          glowColor: 'rgba(6,182,212,0.55)',
          textColor: '#04131c',
          startFraction: 0.56,
          startDirection: -1,
          speedKmH: 36,
          speedFactor: 0.92,
          coords: totalRoute.coordinates,
          stops: totalRoute.stops,
        },
        {
          id: 'anim-228-22',
          routeId: totalRoute.id,
          routeLabel: 'Línea 228 (Malvinas ↔ Zárate)',
          routeCode: '228',
          internalNumber: 'Int. 22',
          color: '#22d3ee',
          glowColor: 'rgba(34,211,238,0.5)',
          textColor: '#04131c',
          startFraction: 0.84,
          startDirection: -1,
          speedKmH: 39,
          speedFactor: 1.05,
          coords: totalRoute.coordinates,
          stops: totalRoute.stops,
        }
      );
    }

    // Corredor Zárate ↔ Luján (RP 6)
    if (showZarateLujanRoute && ZARATE_LUJAN_COORDINATES.length >= 2) {
      specs.push(
        {
          id: 'anim-zl-01',
          routeId: ZARATE_LUJAN_ROUTE_ID,
          routeLabel: 'Zárate ↔ Luján (RP 6)',
          routeCode: 'Z-L',
          internalNumber: 'Int. L-01',
          color: ZARATE_LUJAN_ROUTE_COLOR,
          glowColor: 'rgba(217,70,239,0.55)',
          textColor: '#ffffff',
          startFraction: 0.18,
          startDirection: 1,
          speedKmH: 52,
          coords: ZARATE_LUJAN_COORDINATES,
          stops: ZARATE_LUJAN_STOPS,
        },
        {
          id: 'anim-zl-02',
          routeId: ZARATE_LUJAN_ROUTE_ID,
          routeLabel: 'Zárate ↔ Luján (RP 6)',
          routeCode: 'Z-L',
          internalNumber: 'Int. L-02',
          color: ZARATE_LUJAN_ROUTE_COLOR,
          glowColor: 'rgba(217,70,239,0.55)',
          textColor: '#ffffff',
          startFraction: 0.72,
          startDirection: -1,
          speedKmH: 48,
          speedFactor: 0.94,
          coords: ZARATE_LUJAN_COORDINATES,
          stops: ZARATE_LUJAN_STOPS,
        }
      );
    }

    // Corredor Zárate ↔ Escobar (Panamericana)
    if (showZarateEscobarRoute && ZARATE_ESCOBAR_COORDINATES.length >= 2) {
      specs.push(
        {
          id: 'anim-ze-01',
          routeId: ZARATE_ESCOBAR_ROUTE_ID,
          routeLabel: 'Zárate ↔ Escobar',
          routeCode: 'Z-E',
          internalNumber: 'Int. E-01',
          color: ZARATE_ESCOBAR_ROUTE_COLOR,
          glowColor: 'rgba(16,185,129,0.55)',
          textColor: '#052e16',
          startFraction: 0.22,
          startDirection: 1,
          speedKmH: 54,
          coords: ZARATE_ESCOBAR_COORDINATES,
          stops: ZARATE_ESCOBAR_STOPS,
        },
        {
          id: 'anim-ze-02',
          routeId: ZARATE_ESCOBAR_ROUTE_ID,
          routeLabel: 'Zárate ↔ Escobar',
          routeCode: 'Z-E',
          internalNumber: 'Int. E-02',
          color: ZARATE_ESCOBAR_ROUTE_COLOR,
          glowColor: 'rgba(16,185,129,0.55)',
          textColor: '#052e16',
          startFraction: 0.76,
          startDirection: -1,
          speedKmH: 49,
          speedFactor: 0.93,
          coords: ZARATE_ESCOBAR_COORDINATES,
          stops: ZARATE_ESCOBAR_STOPS,
        }
      );
    }

    // Línea 194 (Zárate ↔ Once)
    if (showLinea194Route && LINEA_194_COORDINATES.length >= 2) {
      specs.push(
        {
          id: 'anim-194-01',
          routeId: LINEA_194_ROUTE_ID,
          routeLabel: 'Línea 194 (Zárate ↔ Once)',
          routeCode: '194',
          internalNumber: 'Int. 194-01',
          color: LINEA_194_ROUTE_COLOR,
          glowColor: 'rgba(249,115,22,0.55)',
          textColor: '#1c0a00',
          startFraction: 0.12,
          startDirection: 1,
          speedKmH: 60,
          coords: LINEA_194_COORDINATES,
          stops: LINEA_194_STOPS,
        },
        {
          id: 'anim-194-02',
          routeId: LINEA_194_ROUTE_ID,
          routeLabel: 'Línea 194 (Zárate ↔ Once)',
          routeCode: '194',
          internalNumber: 'Int. 194-02',
          color: LINEA_194_ROUTE_COLOR,
          glowColor: 'rgba(249,115,22,0.55)',
          textColor: '#1c0a00',
          startFraction: 0.64,
          startDirection: -1,
          speedKmH: 56,
          speedFactor: 0.95,
          coords: LINEA_194_COORDINATES,
          stops: LINEA_194_STOPS,
        }
      );
    }

    // Línea 204 (Zárate ↔ Escobar)
    if (showLinea204Route && LINEA_204_COORDINATES.length >= 2) {
      specs.push(
        {
          id: 'anim-204-01',
          routeId: LINEA_204_ROUTE_ID,
          routeLabel: 'Línea 204 (Zárate ↔ Escobar)',
          routeCode: '204',
          internalNumber: 'Int. 204-01',
          color: LINEA_204_ROUTE_COLOR,
          glowColor: 'rgba(99,102,241,0.55)',
          textColor: '#ffffff',
          startFraction: 0.16,
          startDirection: 1,
          speedKmH: 45,
          coords: LINEA_204_COORDINATES,
          stops: LINEA_204_STOPS,
        },
        {
          id: 'anim-204-02',
          routeId: LINEA_204_ROUTE_ID,
          routeLabel: 'Línea 204 (Zárate ↔ Escobar)',
          routeCode: '204',
          internalNumber: 'Int. 204-02',
          color: LINEA_204_ROUTE_COLOR,
          glowColor: 'rgba(99,102,241,0.55)',
          textColor: '#ffffff',
          startFraction: 0.68,
          startDirection: -1,
          speedKmH: 41,
          speedFactor: 0.91,
          coords: LINEA_204_COORDINATES,
          stops: LINEA_204_STOPS,
        }
      );
    }

    // Corredor Lima ↔ Zárate
    if (showLimaZarateRoute && LIMA_ZARATE_COORDINATES.length >= 2) {
      specs.push(
        {
          id: 'anim-lz-01',
          routeId: LIMA_ZARATE_ROUTE_ID,
          routeLabel: 'Lima ↔ Zárate',
          routeCode: 'L-Z',
          internalNumber: 'Int. LZ-01',
          color: LIMA_ZARATE_ROUTE_COLOR,
          glowColor: 'rgba(244,63,94,0.55)',
          textColor: '#ffffff',
          startFraction: 0.2,
          startDirection: 1,
          speedKmH: 44,
          coords: LIMA_ZARATE_COORDINATES,
          stops: LIMA_ZARATE_STOPS,
        },
        {
          id: 'anim-lz-02',
          routeId: LIMA_ZARATE_ROUTE_ID,
          routeLabel: 'Lima ↔ Zárate',
          routeCode: 'L-Z',
          internalNumber: 'Int. LZ-02',
          color: LIMA_ZARATE_ROUTE_COLOR,
          glowColor: 'rgba(244,63,94,0.55)',
          textColor: '#ffffff',
          startFraction: 0.74,
          startDirection: -1,
          speedKmH: 40,
          speedFactor: 0.94,
          coords: LIMA_ZARATE_COORDINATES,
          stops: LIMA_ZARATE_STOPS,
        }
      );
    }

    // Circuito Colectora (siempre visible sobre la traza de Colectora)
    if (!isTrainCorridorActive && COLECTORA_CIRCUIT_COORDINATES.length >= 2) {
      specs.push({
        id: 'anim-colectora-01',
        routeId: 'colectora-circuit',
        routeLabel: COLECTORA_CIRCUIT_NAME,
        routeCode: 'COL',
        internalNumber: 'Int. C-01',
        color: colectoraTraffic.color,
        glowColor: colectoraTraffic.glowColor,
        textColor: '#0f172a',
        startFraction: 0.35,
        startDirection: 1,
        speedKmH: 48,
        oneWaySeconds: 85,
        isLoop: true,
        coords: COLECTORA_CIRCUIT_COORDINATES,
        stops: [],
      });
    }

    // Cualquier otra línea de colectivo seleccionada manualmente desde el selector (ej. Ariel del Plata, Local Zárate, Vigalondo)
    const coveredRouteIds = new Set(specs.map((s) => s.routeId));
    const selectedCustomRoute = routes.find(
      (r) =>
        r.id === selectedRouteId &&
        !coveredRouteIds.has(r.id) &&
        r.coordinates.length >= 2
    );
    if (!isTrainCorridorActive && selectedCustomRoute) {
      specs.push(
        {
          id: `anim-custom-${selectedCustomRoute.id}-1`,
          routeId: selectedCustomRoute.id,
          routeLabel: selectedCustomRoute.shortName || selectedCustomRoute.name,
          routeCode: selectedCustomRoute.code || 'BUS',
          internalNumber: 'Int. 01',
          color: selectedCustomRoute.color || '#38bdf8',
          glowColor: 'rgba(56,189,248,0.5)',
          textColor: '#0f172a',
          startFraction: 0.2,
          startDirection: 1,
          speedKmH: 38,
          coords: selectedCustomRoute.coordinates,
          stops: selectedCustomRoute.stops,
        },
        {
          id: `anim-custom-${selectedCustomRoute.id}-2`,
          routeId: selectedCustomRoute.id,
          routeLabel: selectedCustomRoute.shortName || selectedCustomRoute.name,
          routeCode: selectedCustomRoute.code || 'BUS',
          internalNumber: 'Int. 02',
          color: selectedCustomRoute.color || '#38bdf8',
          glowColor: 'rgba(56,189,248,0.5)',
          textColor: '#0f172a',
          startFraction: 0.72,
          startDirection: -1,
          speedKmH: 35,
          speedFactor: 0.92,
          coords: selectedCustomRoute.coordinates,
          stops: selectedCustomRoute.stops,
        }
      );
    }

    if (specs.length === 0) return;

    // Precomputar métricas acumuladas una sola vez por línea
    const initialElapsedSec = Date.now() / 1000;
    const metricsByKey = new Map<string, RoutePolylineMetrics>();
    const entries = specs.map((spec) => {
      const key = `${spec.routeId}:${spec.isLoop ? 'loop' : 'line'}`;
      let metrics = metricsByKey.get(key);
      if (!metrics) {
        metrics = buildRoutePolylineMetrics(spec.coords, spec.stops, Boolean(spec.isLoop));
        metricsByKey.set(key, metrics);
      }
      const initialSample = sampleAnimatedBusState(spec, metrics, initialElapsedSec);
      const busIcon = L.divIcon({
        className: 'custom-bus-marker',
        html: `
          <div class="relative flex flex-col items-center justify-center cursor-pointer select-none" style="width:46px;height:46px;">
            <div class="uppa-bus-arrow absolute -top-0.5 flex items-center justify-center pointer-events-none" style="transform: rotate(${Math.round(initialSample.headingDeg)}deg); width:38px; height:38px; transition: transform 0.25s linear;">
              <div style="position:absolute;top:-5px;width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:7px solid ${escapeHtml(spec.color)};filter:drop-shadow(0 0 3px ${escapeHtml(spec.glowColor)});"></div>
            </div>
            <div class="relative w-8 h-8 rounded-2xl flex items-center justify-center text-[14px] shadow-lg" style="background:rgba(12,18,30,0.92);border:2px solid ${escapeHtml(spec.color)};box-shadow:0 0 12px ${escapeHtml(spec.glowColor)},0 4px 10px rgba(0,0,0,0.55);">
              <span>🚌</span>
            </div>
            <div class="uppa-bus-badge -mt-1.5 px-1.5 py-[1px] rounded-full text-[8.5px] font-black font-mono whitespace-nowrap border border-black/40 shadow" style="background:${escapeHtml(spec.color)};color:${escapeHtml(spec.textColor || '#0f172a')};line-height:1.1;">
              ${escapeHtml(spec.routeCode)}
            </div>
          </div>
        `,
        iconSize: [46, 46],
        iconAnchor: [23, 21],
      });

      const marker = L.marker([initialSample.lat, initialSample.lng], {
        icon: busIcon,
        zIndexOffset: 520,
      }).addTo(layer);

      const buildTooltipHtml = (s: typeof initialSample) => {
        const dirText = spec.isLoop ? 'Circuito continuo' : s.direction === 'ida' ? 'Sentido Ida →' : '← Sentido Vuelta';
        return `<div style="font-size:11px;line-height:1.35;min-width:165px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px;">
            <span style="font-weight:900;color:#ffffff;">🚌 ${escapeHtml(spec.internalNumber)}</span>
            <span style="background:${escapeHtml(spec.color)};color:${escapeHtml(spec.textColor || '#0f172a')};font-size:9px;font-weight:900;padding:1px 6px;border-radius:6px;">${escapeHtml(spec.routeCode)}</span>
          </div>
          <div style="font-weight:700;color:#e2e8f0;margin-bottom:2px;">${escapeHtml(spec.routeLabel)}</div>
          <div style="color:${escapeHtml(spec.color)};font-size:10px;font-weight:800;margin-bottom:2px;">${dirText} · ${s.speedKmH} km/h</div>
          <div style="color:#cbd5e1;font-size:10px;">Próx.: <strong style="color:#ffffff;">${escapeHtml(s.nextStopName)}</strong> (${s.etaMinutes} min)</div>
        </div>`;
      };

      marker.bindTooltip(buildTooltipHtml(initialSample), {
        direction: 'top',
        offset: [0, -18],
        opacity: 0.98,
        className: 'uppa-map-tooltip',
      });

      return {
        spec,
        metrics,
        marker,
        buildTooltipHtml,
        lastTooltipKey: `${initialSample.direction}|${initialSample.nextStopName}|${initialSample.etaMinutes}`,
        lastHeading: Math.round(initialSample.headingDeg),
      };
    });

    // Sincronizado con el reloj del sistema para continuidad al cambiar de pestaña o línea
    let rafId: number | null = null;
    let lastTickMs = 0;

    const step = (nowMs: number) => {
      rafId = window.requestAnimationFrame(step);
      if (document.hidden) return;
      if (nowMs - lastTickMs < 55) return;
      lastTickMs = nowMs;

      const elapsedSec = Date.now() / 1000;
      for (const entry of entries) {
        const s = sampleAnimatedBusState(entry.spec, entry.metrics, elapsedSec);
        entry.marker.setLatLng([s.lat, s.lng]);

        const roundedHeading = Math.round(s.headingDeg);
        if (Math.abs(roundedHeading - entry.lastHeading) >= 3) {
          entry.lastHeading = roundedHeading;
          const el = entry.marker.getElement();
          const arrowEl = el?.querySelector<HTMLElement>('.uppa-bus-arrow');
          if (arrowEl) {
            arrowEl.style.transform = `rotate(${roundedHeading}deg)`;
          }
        }

        const tooltipKey = `${s.direction}|${s.nextStopName}|${s.etaMinutes}`;
        if (tooltipKey !== entry.lastTooltipKey) {
          entry.lastTooltipKey = tooltipKey;
          entry.marker.setTooltipContent(entry.buildTooltipHtml(s));
        }
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [
    showStops,
    showZarateLujanRoute,
    showZarateEscobarRoute,
    showLinea194Route,
    showLinea204Route,
    showLimaZarateRoute,
    isTrainCorridorActive,
    totalRoute,
    routes,
    selectedRouteId,
    colectoraTraffic.color,
    colectoraTraffic.glowColor,
  ]);

  // Taxi Markers (Clean Vehicle Icons) - VISIBLE ÚNICAMENTE PARA PASAJEROS
  useEffect(() => {
    if (!mapInstanceRef.current || !taxisLayerRef.current) return;
    const layer = taxisLayerRef.current;
    layer.clearLayers();

    // Regla de Visibilidad: Los choferes/prestadores de servicio NO ven taxis en el mapa, solo los pasajeros
    if (isDriverMode || !showTaxis) return;

    const uLat = userLocation?.lat ?? -34.1683;
    const uLng = userLocation?.lng ?? -58.9592;

    taxis.forEach((taxi) => {
      // Don't render generic taxi marker if this driver is already featured in the tracking trajectory layer
      if (activeTrackingTaxi?.id === taxi.id) return;

      const isMoto = taxi.vehicleType === 'moto';
      const isFlete = Boolean(taxi.esFlete || taxi.serviceType === 'flete');
      const isDelivery = isMoto && Boolean(taxi.bolsoDelivery || taxi.serviceType === 'delivery');
      const serviceEmoji = isFlete ? '🚚' : isDelivery ? '🛵' : isMoto ? '🏍️' : '🚕';
      const isOcupado = taxi.disponibilidad === 'ocupado';
      const isPaused = !isOcupado && (taxi.disponibilidad === 'en_pausa' || taxi.isOnline === false);
      const distKm = getExactDistanceKm(uLat, uLng, taxi.lat, taxi.lng);
      const distStr = distKm < 1 ? `${Math.round(distKm * 1000)}m` : `${distKm.toFixed(1)}km`;

      const taxiIcon = L.divIcon({
        className: 'custom-taxi-marker',
        html: `
          <div class="relative flex flex-col items-center justify-center cursor-pointer group" style="transform: translate(-50%, -50%);">
            <div class="relative w-8 h-8 rounded-full ${
              isOcupado
                ? 'bg-amber-600/30 border-2 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.6)]'
                : isPaused
                ? 'bg-slate-700/50 border-2 border-slate-400 opacity-85'
                : 'bg-emerald-600/30 border-2 border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.6)]'
            } flex items-center justify-center text-xs hover:scale-115 transition-transform">
              ${serviceEmoji}
              <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ${
                isOcupado
                  ? 'bg-amber-400 animate-ping'
                  : isPaused
                  ? 'bg-slate-400'
                  : 'bg-emerald-400 animate-pulse'
              } ring-1 ring-black"></span>
            </div>
            <div class="mt-0.5 px-1 py-0.2 rounded-md bg-black/85 border border-white/20 text-[9px] font-mono font-black text-white whitespace-nowrap shadow-md pointer-events-none">
              ${distStr}
            </div>
          </div>
        `,
        iconSize: [32, 42],
        iconAnchor: [16, 21],
      });

      const marker = L.marker([taxi.lat, taxi.lng], { icon: taxiIcon });

      const safeDriver = escapeHtml(taxi.driverName || 'Prestador UPPA');
      const safeModel = escapeHtml(
        isFlete
          ? `Flete · ${taxi.tipoVehiculoFlete || taxi.vehicleModel || 'Flete'}`
          : isDelivery
          ? `Delivery · ${taxi.vehicleModel || 'Moto Delivery'}`
          : taxi.vehicleModel || (isMoto ? 'Moto Taxi' : 'Auto Taxi')
      );
      const safePatente = escapeHtml(taxi.patente || taxi.plate || '');
      const safeZone = escapeHtml(taxi.zone || 'Zárate ↔ Campana');
      const ratingLabel =
        taxi.rating > 0
          ? `⭐ ${taxi.rating.toFixed(1)}${taxi.ratingCount ? ` (${taxi.ratingCount})` : ''}`
          : '⭐ Nuevo';
      const badgeStyle = isOcupado
        ? 'background:#FFF19A;color:#101114;'
        : isPaused
        ? 'background:#2A2E37;color:#FFFFFF;border:1px solid rgba(255,255,255,0.28);'
        : 'background:#B7F36B;color:#101114;';
      const badgeLabel = isOcupado ? 'OCUPADO' : isPaused ? 'EN PAUSA' : 'DISPONIBLE';

      marker.bindTooltip(
        `<div style="min-width:175px;max-width:240px;line-height:1.3;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
            <span style="font-size:12px;font-weight:900;color:#FFFFFF;">${serviceEmoji} ${safeDriver}</span>
            <span style="${badgeStyle}font-size:9px;font-weight:900;padding:1px 6px;border-radius:6px;flex-shrink:0;">
              ${badgeLabel}
            </span>
          </div>
          <div style="font-size:10.5px;color:#E2E8F0;font-weight:700;margin-bottom:4px;">
            ${safeModel}${safePatente ? ` · <span style="font-family:monospace;color:#FFF19A;">${safePatente}</span>` : ''}
          </div>
          <div style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);border-radius:8px;padding:4px 6px;margin-bottom:4px;">
            <div style="font-size:9px;text-transform:uppercase;letter-spacing:0.05em;color:#9299A5;font-weight:800;">Ubicación GPS actual</div>
            <div style="font-size:10.5px;font-weight:700;color:#B7F36B;">📍 ${safeZone}</div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10px;color:#9299A5;">
            <span style="color:#FFF19A;font-weight:800;">${ratingLabel} · ${taxi.completedRides} viajes</span>
            <span style="font-family:monospace;color:#FFFFFF;font-weight:800;">a ${distStr}</span>
          </div>
        </div>`,
        {
          direction: 'top',
          offset: [0, -22],
          opacity: 0.98,
          className: 'uppa-map-tooltip',
        }
      );

      marker.on('click', () => {
        onSelectTaxi(taxi);
      });
      marker.addTo(layer);
    });
  }, [taxis, onSelectTaxi, activeTrackingTaxi, showTaxis, userLocation, isDriverMode]);

  // =========================================================================
  // DRIVER TRACKING TRAJECTORY & ETA (Punto A -> Punto B Titilando)
  // =========================================================================
  const lastFittedTaxiTrackIdRef = useRef<string | null>(null);
  const lastTaxiSoundIdRef = useRef<string | null>(null);
  const taxiRouteCacheRef = useRef<{
    id: string;
    dLat: number;
    dLng: number;
    uLat: number;
    uLng: number;
    coords: [number, number][];
    distKm: number;
    etaMin: number;
    fetchedAt: number;
  } | null>(null);

  useEffect(() => {
    if (!mapInstanceRef.current || !trajectoryLayerRef.current) return;
    const map = mapInstanceRef.current;
    const layer = trajectoryLayerRef.current;
    layer.clearLayers();

    if (!activeTrackingTaxi) {
      lastFittedTaxiTrackIdRef.current = null;
      lastTaxiSoundIdRef.current = null;
      setTrajectoryInfo(null);
      return;
    }

    const driverLat = activeTrackingTaxi.lat;
    const driverLng = activeTrackingTaxi.lng;

    // Punto B: User location (or fallback to Malvinas destination)
    const userLat = userLocation?.lat || -34.1950;
    const userLng = userLocation?.lng || -58.9720;

    let isMounted = true;

    // Helper to compute driving trajectory
    const fetchTrajectory = async () => {
      let finalCoords: [number, number][] = [];
      let calculatedDistKm = getExactDistanceKm(driverLat, driverLng, userLat, userLng);
      let calculatedEtaMin = Math.max(2, Math.round((calculatedDistKm / 35) * 60));

      const cache = taxiRouteCacheRef.current;
      const canReuseDirections =
        cache &&
        cache.id === activeTrackingTaxi.id &&
        Date.now() - cache.fetchedAt < 15000 &&
        getDistanceMeters(cache.dLat, cache.dLng, driverLat, driverLng) < GPS_TARGET_ACCURACY_METERS &&
        getDistanceMeters(cache.uLat, cache.uLng, userLat, userLng) < GPS_TARGET_ACCURACY_METERS;

      if (canReuseDirections && cache) {
        finalCoords = [[driverLat, driverLng], ...cache.coords.slice(1, -1), [userLat, userLng]];
      } else {
        // Attempt LocationIQ Directions API with the verified API key
        try {
          const response = await fetch(
            `https://us1.locationiq.com/v1/directions/driving/${driverLng},${driverLat};${userLng},${userLat}?key=${CARTOGRAPHY_API_KEY}&overview=full&geometries=geojson`,
            { signal: AbortSignal.timeout(3000) }
          );

          if (response.ok) {
            const data = await response.json();
            if (data && data.routes && data.routes[0]) {
              const rawCoords: [number, number][] = data.routes[0].geometry.coordinates.map(
                ([lng, lat]: [number, number]) => [lat, lng]
              );
              if (rawCoords.length >= 2) {
                finalCoords = rawCoords;
                calculatedDistKm = Math.round((data.routes[0].distance / 1000) * 10) / 10;
                calculatedEtaMin = Math.max(1, Math.round(data.routes[0].duration / 60));
                taxiRouteCacheRef.current = {
                  id: activeTrackingTaxi.id,
                  dLat: driverLat,
                  dLng: driverLng,
                  uLat: userLat,
                  uLng: userLng,
                  coords: rawCoords,
                  distKm: calculatedDistKm,
                  etaMin: calculatedEtaMin,
                  fetchedAt: Date.now(),
                };
              }
            }
          }
        } catch {
          // network or timeout: fallback to corridor interpolation
        }
      }

      // Fallback street path interpolation if API was unavailable
      if (finalCoords.length === 0) {
        const CORRIDOR_WAYPOINTS: [number, number][] = [
          [-34.1023, -59.0354], // Terminal Zárate
          [-34.1085, -59.0220], // Hospital Zárate
          [-34.1205, -59.0080], // Rotonda RN9
          [-34.1350, -58.9890], // Colectora
          [-34.1520, -58.9730], // Tenaris
          [-34.1610, -58.9640], // Rotonda Campana Norte
          [-34.1683, -58.9592], // Plaza Eduardo Costa
          [-34.1750, -58.9610], // Av. Rivadavia
          [-34.1840, -58.9670], // Ingreso Ruta 6
          [-34.1950, -58.9720], // B° Malvinas Centro
        ];

        const minLat = Math.min(driverLat, userLat);
        const maxLat = Math.max(driverLat, userLat);
        const intermediate = CORRIDOR_WAYPOINTS.filter(([lat]) => lat > minLat && lat < maxLat);

        if (driverLat > userLat) {
          intermediate.sort((a, b) => b[0] - a[0]);
        } else {
          intermediate.sort((a, b) => a[0] - b[0]);
        }

        finalCoords = [[driverLat, driverLng], ...intermediate, [userLat, userLng]];
      }

      if (!isMounted) return;

      setTrajectoryInfo({
        coordinates: finalCoords,
        distKm: calculatedDistKm,
        etaMinutes: calculatedEtaMin,
      });
      if (
        (calculatedDistKm <= 0.5 || calculatedEtaMin <= 2) &&
        lastTaxiSoundIdRef.current !== activeTrackingTaxi.id
      ) {
        lastTaxiSoundIdRef.current = activeTrackingTaxi.id;
        playMicroSound('driver_near');
      }

      // 1. PUNTO A (Driver): TITILANDO con halo pulsante
      const driverTitilandoIcon = L.divIcon({
        className: 'custom-driver-titilando-marker',
        html: `
          <div class="relative flex items-center justify-center">
            <!-- Ripple Wave Rings -->
            <div class="absolute -inset-4 rounded-full bg-emerald-400/40 marker-titilando"></div>
            <div class="absolute -inset-2 rounded-full bg-emerald-500/60 animate-ping"></div>
            <!-- Core Vehicle Circle -->
            <div class="relative w-9 h-9 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center text-sm shadow-[0_0_25px_#10b981] z-10 font-bold">
              ${activeTrackingTaxi.esFlete || activeTrackingTaxi.serviceType === 'flete' ? '🚚' : activeTrackingTaxi.bolsoDelivery || activeTrackingTaxi.serviceType === 'delivery' ? '🛵' : activeTrackingTaxi.vehicleType === 'moto' ? '🏍️' : '🚕'}
            </div>
            <!-- Punto A Tag -->
            <div class="absolute -bottom-6 bg-[#07090e]/95 text-emerald-300 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-400/80 shadow-2xl whitespace-nowrap z-20 flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>PUNTO A · ${escapeHtml(activeTrackingTaxi.driverName)}</span>
            </div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      L.marker([driverLat, driverLng], { icon: driverTitilandoIcon }).addTo(layer);

      // 2. PUNTO B (Usuario / Destino)
      const userDestinationIcon = L.divIcon({
        className: 'custom-user-destination-marker',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="absolute -inset-3 rounded-full bg-sky-400/40 animate-pulse"></div>
            <div class="relative w-8 h-8 rounded-full bg-sky-500 border-2 border-white flex items-center justify-center text-xs shadow-[0_0_20px_#38bdf8] z-10 text-white font-bold">
              👤
            </div>
            <div class="absolute -bottom-6 bg-[#07090e]/95 text-sky-200 font-mono text-[10px] font-bold px-2 py-0.5 rounded-full border border-sky-400/80 shadow-2xl whitespace-nowrap z-20 flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
              <span>PUNTO B · Tu Ubicación</span>
            </div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      L.marker([userLat, userLng], { icon: userDestinationIcon }).addTo(layer);

      // 3. Trajectory Polyline: Glow line + Animated dashed flow
      L.polyline(finalCoords, {
        color: '#10b981',
        weight: 9,
        opacity: 0.35,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      L.polyline(finalCoords, {
        color: '#34d399',
        weight: 4,
        opacity: 0.95,
        className: 'leaflet-route-flow',
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      // 4. Auto-fit bounds only when starting tracking for this taxi ID
      if (lastFittedTaxiTrackIdRef.current !== activeTrackingTaxi.id) {
        lastFittedTaxiTrackIdRef.current = activeTrackingTaxi.id;
        try {
          const bounds = L.latLngBounds([[driverLat, driverLng], [userLat, userLng]]);
          map.fitBounds(bounds, { padding: [80, 80], maxZoom: 15 });
        } catch {}
      }
    };

    fetchTrajectory();

    return () => {
      isMounted = false;
      layer.clearLayers();
    };
  }, [activeTrackingTaxi, userLocation]);

  // =========================================================================
  // PASSENGER APPROACH ALARM (Solo alarma por 10s sin voz al habilitar GPS)
  // =========================================================================
  const trackedPassengerId = activeTrackingPassenger?.id || null;
  useEffect(() => {
    if (!trackedPassengerId) {
      passengerAlarmUntilRef.current = 0;
      stopPassengerApproachAlarm();
      return;
    }

    setIsPassengerHudMinimized(false);
    window.dispatchEvent(new CustomEvent('uppa-map-hide-controls'));
    passengerAlarmUntilRef.current = Date.now() + 10000;
    scheduleHideTimerRef.current(10000);
    const stopAlarm = startPassengerApproachAlarm(10000);

    return () => {
      passengerAlarmUntilRef.current = 0;
      stopAlarm();
    };
  }, [trackedPassengerId]);

  // =========================================================================
  // PASSENGER TRACKING TRAJECTORY & GPS (Chofer hacia Pasajero)
  // =========================================================================
  const lastFittedPassengerTrackIdRef = useRef<string | null>(null);
  const passengerRouteCacheRef = useRef<{
    id: string;
    dLat: number;
    dLng: number;
    pLat: number;
    pLng: number;
    coords: [number, number][];
    fetchedAt: number;
  } | null>(null);

  useEffect(() => {
    if (!mapInstanceRef.current || !passengerTrackingLayerRef.current) return;
    const map = mapInstanceRef.current;
    const layer = passengerTrackingLayerRef.current;
    layer.clearLayers();

    if (!activeTrackingPassenger) {
      lastFittedPassengerTrackIdRef.current = null;
      setPassengerTrajectoryInfo(null);
      return;
    }

    resetHideTimerRef.current();

    // Driver location (or fallback to Campana Centro)
    const driverLat = userLocation?.lat || -34.1683;
    const driverLng = userLocation?.lng || -58.9592;

    // Target location: Pasajero origin, or Viajante waiting location once pasajero boarded a shared ride
    const isRoutingToViajante = Boolean(
      activeTrackingPassenger.viajeCompartido &&
        activeTrackingPassenger.viajanteId &&
        activeTrackingPassenger.pasajeroSubioVehiculo
    );
    const routeTrackKey = `${activeTrackingPassenger.id}-${isRoutingToViajante ? 'viajante' : 'pasajero'}`;

    let isMounted = true;

    // Silenciar cualquier voz previa: solo debe sonar la alarma de acercamiento al pasajero
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}

    const fetchPassengerTrajectory = async () => {
      let passengerLat = activeTrackingPassenger.origenCoords?.lat || -34.2096;
      let passengerLng = activeTrackingPassenger.origenCoords?.lng || -58.9426;

      if (isRoutingToViajante) {
        if (
          activeTrackingPassenger.viajanteCoords &&
          typeof activeTrackingPassenger.viajanteCoords.lat === 'number' &&
          typeof activeTrackingPassenger.viajanteCoords.lng === 'number'
        ) {
          passengerLat = activeTrackingPassenger.viajanteCoords.lat;
          passengerLng = activeTrackingPassenger.viajanteCoords.lng;
        } else if (activeTrackingPassenger.viajanteOrigen) {
          try {
            const geoRes = await fetch(
              `https://us1.locationiq.com/v1/search?key=${CARTOGRAPHY_API_KEY}&q=${encodeURIComponent(
                `${activeTrackingPassenger.viajanteOrigen}, Buenos Aires, Argentina`
              )}&format=json&limit=1`,
              { signal: AbortSignal.timeout(2500) }
            );
            if (geoRes.ok) {
              const geoJson = await geoRes.json();
              if (Array.isArray(geoJson) && geoJson[0]?.lat && geoJson[0]?.lon) {
                const parsedLat = Number(geoJson[0].lat);
                const parsedLng = Number(geoJson[0].lon);
                if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
                  passengerLat = parsedLat;
                  passengerLng = parsedLng;
                }
              }
            }
          } catch {}
        }
      }

      if (!isMounted) return;

      let finalCoords: [number, number][] = [];
      let calculatedDistKm = getExactDistanceKm(driverLat, driverLng, passengerLat, passengerLng);
      let calculatedEtaMin = Math.max(1, Math.round((calculatedDistKm / 35) * 60));

      const cache = passengerRouteCacheRef.current;
      const canReuseDirections =
        cache &&
        cache.id === routeTrackKey &&
        Date.now() - cache.fetchedAt < 15000 &&
        getDistanceMeters(cache.dLat, cache.dLng, driverLat, driverLng) < GPS_TARGET_ACCURACY_METERS &&
        getDistanceMeters(cache.pLat, cache.pLng, passengerLat, passengerLng) < GPS_TARGET_ACCURACY_METERS;

      if (canReuseDirections && cache) {
        finalCoords = [[driverLat, driverLng], ...cache.coords.slice(1, -1), [passengerLat, passengerLng]];
      } else {
        try {
          const response = await fetch(
            `https://us1.locationiq.com/v1/directions/driving/${driverLng},${driverLat};${passengerLng},${passengerLat}?key=${CARTOGRAPHY_API_KEY}&overview=full&geometries=geojson`,
            { signal: AbortSignal.timeout(3000) }
          );

          if (response.ok) {
            const data = await response.json();
            if (data && data.routes && data.routes[0]) {
              const rawCoords: [number, number][] = data.routes[0].geometry.coordinates.map(
                ([lng, lat]: [number, number]) => [lat, lng]
              );
              if (rawCoords.length >= 2) {
                finalCoords = rawCoords;
                calculatedDistKm = Math.round((data.routes[0].distance / 1000) * 10) / 10;
                calculatedEtaMin = Math.max(1, Math.round(data.routes[0].duration / 60));
                passengerRouteCacheRef.current = {
                  id: routeTrackKey,
                  dLat: driverLat,
                  dLng: driverLng,
                  pLat: passengerLat,
                  pLng: passengerLng,
                  coords: rawCoords,
                  fetchedAt: Date.now(),
                };
              }
            }
          }
        } catch {}
      }

      if (finalCoords.length === 0) {
        const midLat = (driverLat + passengerLat) / 2;
        const midLng = (driverLng + passengerLng) / 2;
        finalCoords = [[driverLat, driverLng], [midLat, midLng], [passengerLat, passengerLng]];
      }

      if (!isMounted) return;

      setPassengerTrajectoryInfo({
        solicitud: activeTrackingPassenger,
        distKm: calculatedDistKm,
        etaDriveMin: calculatedEtaMin,
        driverLat,
        driverLng,
        passengerLat,
        passengerLng,
      });

      // 1. PUNTO A (Chofer GPS en camino)
      const driverMarkerIcon = L.divIcon({
        className: 'custom-driver-origin-marker',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="absolute -inset-3 rounded-full bg-emerald-400/40 animate-pulse"></div>
            <div class="relative w-9 h-9 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center text-sm shadow-[0_0_20px_#10b981] z-10 font-bold">
              ${activeTrackingPassenger.tipoVehiculoRequerido === 'moto' ? '🏍️' : '🚕'}
            </div>
            <div class="absolute -bottom-6 bg-[#07090e]/95 text-emerald-300 font-mono text-[9.5px] font-bold px-2 py-0.5 rounded-full border border-emerald-400/80 shadow-2xl whitespace-nowrap z-20 flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>TU VEHÍCULO</span>
            </div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
      L.marker([driverLat, driverLng], { icon: driverMarkerIcon }).addTo(layer);

      // 2. PUNTO B (Pasajero o Viajante con Beacon Titilando)
      const targetPersonLabel = isRoutingToViajante
        ? `VIAJANTE: ${escapeHtml(activeTrackingPassenger.viajanteNombre || 'Viajante')}`
        : `PASAJERO: ${escapeHtml(activeTrackingPassenger.nombrePasajero)}`;
      const targetPopupName = isRoutingToViajante
        ? escapeHtml(activeTrackingPassenger.viajanteNombre || 'Viajante')
        : escapeHtml(activeTrackingPassenger.nombrePasajero);
      const targetPopupOrigin = isRoutingToViajante
        ? escapeHtml(activeTrackingPassenger.viajanteOrigen || 'Punto de espera Viajante')
        : escapeHtml(activeTrackingPassenger.origen);

      const passengerBeaconIcon = L.divIcon({
        className: 'custom-passenger-beacon-marker',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="absolute -inset-4 rounded-full bg-cyan-400/40 animate-ping"></div>
            <div class="absolute -inset-2 rounded-full bg-cyan-500/60 marker-titilando"></div>
            <div class="relative w-9 h-9 rounded-full bg-gradient-to-br from-cyan-400 to-sky-600 border-2 border-white flex items-center justify-center text-sm shadow-[0_0_25px_#06b6d4] z-10 font-bold text-white">
              ${isRoutingToViajante ? '🤝' : '🧑'}
            </div>
            <div class="absolute -bottom-6 bg-[#07090e]/95 text-cyan-200 font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-cyan-400/80 shadow-2xl whitespace-nowrap z-20 flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping"></span>
              <span>${targetPersonLabel}</span>
            </div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      const pMarker = L.marker([passengerLat, passengerLng], { icon: passengerBeaconIcon }).addTo(layer);
      pMarker.bindPopup(`
        <div style="font-family: inherit; padding: 4px; color: #0f172a; max-width: 250px;">
          <div style="font-size: 13px; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 4px;">
            <span>${isRoutingToViajante ? '🤝' : '🧑'}</span> <span>${targetPopupName}</span>
          </div>
          <div style="font-size: 11px; color: #0369a1; font-weight: 700; margin-top: 2px;">
            📍 ${isRoutingToViajante ? 'Espera Viajante' : 'Origen'}: ${targetPopupOrigin}
          </div>
          <div style="font-size: 10.5px; color: #475569; margin-top: 2px;">
            🏁 Destino: ${escapeHtml(activeTrackingPassenger.destino)}
          </div>
          <div style="margin-top: 8px;">
            <a href="https://www.google.com/maps/dir/?api=1&destination=${passengerLat},${passengerLng}&travelmode=driving" target="_blank" rel="noopener noreferrer" title="Abrir Google Maps" style="display: block; text-align: center; background: #B7F36B; color: #101114; font-size: 11px; font-weight: 800; padding: 6px 10px; border-radius: 8px; text-decoration: none;">
              Iniciar Guía GPS en Google Maps ➔
            </a>
          </div>
        </div>
      `);

      // 3. Trajectory Polyline
      L.polyline(finalCoords, {
        color: '#06b6d4',
        weight: 10,
        opacity: 0.35,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      L.polyline(finalCoords, {
        color: '#22d3ee',
        weight: 5,
        opacity: 0.95,
        className: 'leaflet-route-flow',
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      // 4. Auto-fit bounds only on initial tracking session start
      if (lastFittedPassengerTrackIdRef.current !== routeTrackKey) {
        lastFittedPassengerTrackIdRef.current = routeTrackKey;
        try {
          const bounds = L.latLngBounds([[driverLat, driverLng], [passengerLat, passengerLng]]);
          map.fitBounds(bounds, { padding: [80, 80], maxZoom: 16 });
        } catch {}
      }
    };

    fetchPassengerTrajectory();

    return () => {
      isMounted = false;
      layer.clearLayers();
    };
  }, [activeTrackingPassenger, userLocation]);

  const handleFitEntireRoute = () => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    if (stopTrajectoryInfo) {
      map.fitBounds(
        [
          [stopTrajectoryInfo.userLat, stopTrajectoryInfo.userLng],
          [stopTrajectoryInfo.stop.lat, stopTrajectoryInfo.stop.lng],
        ],
        { padding: [70, 70], maxZoom: 16 }
      );
      return;
    }

    if (activeTrackingTaxi) {
      const userLat = userLocation?.lat || -34.1950;
      const userLng = userLocation?.lng || -58.9720;
      map.fitBounds(L.latLngBounds([[activeTrackingTaxi.lat, activeTrackingTaxi.lng], [userLat, userLng]]), {
        padding: [70, 70],
        maxZoom: 15,
      });
      return;
    }

    if (isTrainCorridorActive) {
      const bounds = L.latLngBounds(
        MITRE_FULL_ROUTE_STATIONS.map((s) => [s.lat, s.lng] as [number, number])
      );
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 11 });
      return;
    }

    if (currentCorridor === 'zarate-lujan') {
      const bounds = L.latLngBounds(ZARATE_LUJAN_COORDINATES);
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
      return;
    }

    if (currentCorridor === 'zarate-escobar') {
      const bounds = L.latLngBounds(ZARATE_ESCOBAR_COORDINATES);
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
      return;
    }

    if (currentCorridor === 'linea-194') {
      const bounds = L.latLngBounds(LINEA_194_COORDINATES);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
      return;
    }

    if (currentCorridor === 'linea-204') {
      const bounds = L.latLngBounds(LINEA_204_COORDINATES);
      map.fitBounds(bounds, { padding: [38, 38], maxZoom: 12 });
      return;
    }

    if (currentCorridor === 'lima-zarate') {
      const bounds = L.latLngBounds(LIMA_ZARATE_COORDINATES);
      map.fitBounds(bounds, { padding: [38, 38], maxZoom: 12 });
      return;
    }

    if (activeRoute && activeRoute.coordinates.length > 0) {
      const bounds = L.latLngBounds(activeRoute.coordinates);
      map.fitBounds(bounds, { padding: [40, 40] });
    }
  };

  const handleLocateMe = async () => {
    const existing = userLocationRef.current;
    if (mapInstanceRef.current && existing && !existing.isSimulated) {
      mapInstanceRef.current.flyTo([existing.lat, existing.lng], 16, { duration: 0.9 });
    }

    try {
      const fresh = await captureMostPreciseGpsReading({
        fallbackLat: existing?.lat ?? 0,
        fallbackLng: existing?.lng ?? 0,
        fallbackAccuracy: existing?.accuracy ?? 9999,
        fallbackSpeedMps: existing?.speed ?? null,
        fallbackHeadingDeg: existing?.heading ?? null,
        maxDurationMs: 6500,
        targetSamples: 4,
      });

      if (fresh.usedRealGps && !(fresh.lat === 0 && fresh.lng === 0)) {
        onUpdateUserLocation?.({
          lat: fresh.lat,
          lng: fresh.lng,
          accuracy: fresh.accuracyMeters,
          speed: fresh.rawSpeedMps,
          heading: fresh.headingDeg,
          address: existing?.address,
          timestamp: Date.now(),
          isSimulated: false,
        });
        if (mapInstanceRef.current) {
          mapInstanceRef.current.flyTo([fresh.lat, fresh.lng], 16, { duration: 1.0 });
        }
        return;
      }
    } catch {
      // Continuar al fallback de permiso si falló
    }

    if (!existing || existing.isSimulated) {
      onRequestActivateGps?.();
    } else if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([existing.lat, existing.lng], 15, { duration: 1.0 });
    }
  };

  const registerBusEventRef = useRef<(direction: BusDirection, corridor?: CorridorId) => void>(() => {});
  registerBusEventRef.current = (direction: BusDirection, corridor?: CorridorId) => {
    handleRegisterEventFromDropdown(TRANSIT_EVENT_TYPES[0], direction, corridor);
  };

  // External trigger listeners for bottom bar buttons ("Mi ubicacion", "Enfocar" y Joystick de colectivos)
  useEffect(() => {
    const handleLocateEvent = () => {
      handleLocateMe();
    };
    const handleFitRouteEvent = () => {
      handleFitEntireRoute();
    };
    const handleReportBusDirection = (e: Event) => {
      const custom = e as CustomEvent<{ direction?: BusDirection; corridor?: CorridorId }>;
      const dir = custom.detail?.direction;
      const corridor = custom.detail?.corridor;
      if (
        dir === 'hacia_zarate' ||
        dir === 'hacia_malvinas' ||
        dir === 'hacia_lujan' ||
        dir === 'hacia_escobar' ||
        dir === 'hacia_once' ||
        dir === 'hacia_escobar_204' ||
        dir === 'hacia_lima'
      ) {
        registerBusEventRef.current(dir, corridor);
      }
    };
    window.addEventListener('uppa-map-locate-me', handleLocateEvent);
    window.addEventListener('uppa-map-fit-route', handleFitRouteEvent);
    window.addEventListener('uppa-report-bus-direction', handleReportBusDirection);
    return () => {
      window.removeEventListener('uppa-map-locate-me', handleLocateEvent);
      window.removeEventListener('uppa-map-fit-route', handleFitRouteEvent);
      window.removeEventListener('uppa-report-bus-direction', handleReportBusDirection);
    };
  }, [userLocation, stopTrajectoryInfo, activeTrackingTaxi, activeRoute, currentCorridor, isTrainCorridorActive]);

  return (
    <div
      onMouseMove={resetHideTimer}
      onTouchStart={resetHideTimer}
      onTouchMove={resetHideTimer}
      onPointerDown={resetHideTimer}
      onClick={resetHideTimer}
      className="relative w-full h-full overflow-hidden bg-[#101114]"
    >
      {/* Map Container Element */}
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      {/* HUD flotante de calibración GPS y telemetría en vivo (visible también al usar joysticks inferiores) */}
      {gpsCalibrationStatus && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[68] pointer-events-none w-[calc(100vw-2rem)] max-w-sm animate-in fade-in slide-in-from-top-3 duration-150">
          <div className="px-3.5 py-2.5 rounded-2xl bg-[#101114]/95 backdrop-blur-md border-2 border-[#B7F36B] shadow-[0_6px_22px_rgba(0,0,0,0.7)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-[#FFF19A] flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] animate-ping shrink-0" />
                <span>Calibrando GPS del teléfono ({gpsCalibrationStatus.samples}/6)</span>
              </span>
              <span className="text-[10px] font-mono font-black bg-[#B7F36B] text-[#101114] px-1.5 py-0.5 rounded">
                ±{gpsCalibrationStatus.bestAccuracy}m
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-300 border-t border-white/10 pt-1">
              <span>
                Velocidad:{' '}
                <strong className="text-[#B7F36B]">{gpsCalibrationStatus.speedKmH ?? 0} km/h</strong>
              </span>
              <span>
                Rumbo:{' '}
                <strong className="text-sky-300">
                  {gpsCalibrationStatus.headingCardinal || '—'}
                </strong>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Toast de confirmación de evento registrado en el mapa */}
      {eventRegisteredToast && !gpsCalibrationStatus && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[65] pointer-events-none max-w-[calc(100vw-2rem)] animate-in fade-in slide-in-from-top-3 duration-200">
          <div className="px-4 py-2.5 rounded-xl bg-[#202329] border-2 border-[#FFF19A] shadow-[3px_3px_0px_#101114] flex items-center gap-2.5 text-xs font-extrabold text-white">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] animate-ping shrink-0" />
            <span>{eventRegisteredToast}</span>
          </div>
        </div>
      )}

      {/* Aviso compacto a simple vista SOLO cuando el Río Paraná de las Palmas alcanza niveles altos (Alto / Alerta / Evacuación) */}
      {riverAlertInfo?.isHighAlert &&
        zarateRiverLevel &&
        riverAlertInfo.severityRank > dismissedRiverAlertRank &&
        !shouldHideMapCornerButtons &&
        !gpsCalibrationStatus &&
        !eventRegisteredToast &&
        !isStopsPanelOpen &&
        !passengerTrajectoryInfo && (
          <div
            role="alert"
            aria-live="assertive"
            className="absolute top-3 left-3 z-[46] max-w-[calc(100%-4.75rem)] sm:max-w-sm animate-in fade-in slide-in-from-top-2 duration-200"
          >
            <div
              className="flex items-center gap-2 rounded-2xl bg-[#101114]/94 backdrop-blur-md border-2 px-3 py-2 shadow-[0_6px_20px_rgba(0,0,0,0.65)]"
              style={{ borderColor: riverAlertInfo.accentHex }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleFocusRiverAlert();
                }}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer active:opacity-85"
                title="Centrar mapa en el Río Paraná de las Palmas"
              >
                <span
                  className="uppa-river-alert-banner-dot w-7 h-7 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: riverAlertInfo.badgeBg,
                    border: `1px solid ${riverAlertInfo.badgeBorder}`,
                    color: riverAlertInfo.accentHex,
                  }}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="text-[10px] font-black uppercase tracking-wider leading-none"
                      style={{ color: riverAlertInfo.accentHex }}
                    >
                      {riverAlertInfo.shortBadge}
                    </span>
                    <span className="text-[11px] font-black text-white font-mono tabular-nums leading-none">
                      {zarateRiverLevel.heightLabel} {zarateRiverLevel.trendSymbol}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10.5px] font-bold text-slate-200 leading-tight truncate">
                    {riverAlertInfo.headline}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playMicroSound('ui_tap');
                  setDismissedRiverAlertRank(riverAlertInfo.severityRank);
                }}
                aria-label="Cerrar alerta de río"
                className="w-6 h-6 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* El indicador compacto sin texto de Modo Mapa Libre ahora se ubica junto al botón Opciones de transporte */}

      {/* Botones superiores removidos: Reportar eventos ahora vive junto a Mi Ubicación y Enfocar Recorrido, con Filtros del mapa integrado */}

      {/* Contenedor Independiente de Paradas del Recorrido Activo (activado desde el panel inferior o Filtros) */}
      {isStopsPanelOpen && (
        <div className="fixed inset-0 z-[64] flex flex-col items-center justify-stretch p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-5 sm:justify-center pointer-events-none">
          <div
            onClick={() => setIsStopsPanelOpen(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm pointer-events-auto transition-opacity"
          />
          <div
            onMouseEnter={handleCardMouseEnter}
            onMouseLeave={handleCardMouseLeave}
            className="relative pointer-events-auto w-full max-w-md flex-1 min-h-0 h-full sm:flex-none sm:h-[88dvh] max-h-full sm:max-h-[900px] rounded-3xl bg-[#202329] border-2 border-[#FFF19A]/45 shadow-[6px_6px_0px_#101114] p-4 z-50 flex flex-col animate-in fade-in slide-in-from-top-3 duration-200"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-lg shrink-0">{isTrainCorridorActive ? '🚆' : '🚏'}</span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-black text-white">
                      {isTrainCorridorActive
                        ? 'Estaciones Línea Mitre'
                        : currentCorridor === 'linea-194'
                        ? 'Paradas Línea 194'
                        : currentCorridor === 'linea-204'
                        ? 'Paradas Línea 204'
                        : currentCorridor === 'lima-zarate'
                        ? 'Paradas Lima ↔ Zárate'
                        : 'Paradas Línea 228'}
                    </h3>
                    <span className="px-1.5 py-0.5 rounded-md bg-[#101114] border border-white/15 text-[#FFF19A] text-[10px] font-mono font-bold tabular-nums">
                      {corridorStopsList.length}
                    </span>
                  </div>
                  <p className="text-[11px] font-bold text-[#9299A5] truncate">
                    Recorrido:{' '}
                    <span className="text-[#FFF19A]">
                      {isTrainCorridorActive
                        ? 'Estaciones de Trenes (V. Ballester – Zárate)'
                        : currentCorridor === 'zarate-lujan'
                        ? 'Zárate ↔ Luján'
                        : currentCorridor === 'zarate-escobar'
                        ? 'Zárate ↔ Escobar'
                        : currentCorridor === 'linea-194'
                        ? 'Línea 194 · Zárate ↔ Once'
                        : currentCorridor === 'linea-204'
                        ? 'Línea 204 · Zárate ↔ Escobar'
                        : currentCorridor === 'lima-zarate'
                        ? 'Lima ↔ Zárate'
                        : 'Zárate ↔ Campana'}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsStopsPanelOpen(false)}
                title="Cerrar lista de paradas"
                className="w-9 h-9 rounded-xl bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="pt-2.5 pb-2.5 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar por calle o barrio..."
                  value={stopSearchQuery}
                  onChange={(e) => setStopSearchQuery(e.target.value)}
                  className="w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-xl bg-[#101114] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                />
              </div>
            </div>

            <div className="overflow-y-auto space-y-2 pr-1 flex-1 min-h-0 overscroll-contain">
              {corridorStopsList
                .filter(
                  (s) =>
                    s.name.toLowerCase().includes(stopSearchQuery.toLowerCase()) ||
                    (s.zone || '').toLowerCase().includes(stopSearchQuery.toLowerCase()) ||
                    (s.description && s.description.toLowerCase().includes(stopSearchQuery.toLowerCase()))
                )
                .map((stop) => {
                  const isMcDonalds = stop.name.toLowerCase().includes('mcdonald');
                  return (
                    <div
                      key={stop.id}
                      className={`p-3 rounded-xl border transition-all text-xs ${
                        isMcDonalds
                          ? 'bg-[#101114] border-[#FFF19A]/50'
                          : 'bg-[#101114] hover:border-white/25 border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-[#202329] text-[#FFF19A] font-mono text-[9.5px] font-black border border-white/10 tabular-nums">
                              #{stop.sequence}
                            </span>
                            <span className="text-[10px] text-[#9299A5] font-mono">
                              {stop.zone}
                            </span>
                          </div>
                          <h4 className="font-extrabold text-white text-[12px] mt-1 leading-snug">
                            {stop.name}
                          </h4>
                          {stop.description && (
                            <p className="text-[10px] text-[#9299A5] mt-0.5 line-clamp-1">
                              {stop.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (mapInstanceRef.current) {
                              mapInstanceRef.current.flyTo([stop.lat, stop.lng], 16, { animate: true });
                            }
                            handleCalculateStopTrajectory(stop, corridorStopRoute);
                            setIsStopsPanelOpen(false);
                          }}
                          className="flex-1 min-h-[40px] py-1.5 px-2.5 rounded-xl bg-[#B7F36B] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-[11px] flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                          title="Guía GPS"
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#101114]" />
                          <span>Llevarme a esta ubicación</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (mapInstanceRef.current) {
                              mapInstanceRef.current.flyTo([stop.lat, stop.lng], 16, { animate: true });
                            }
                            setSelectedStop({ stop, route: corridorStopRoute });
                            setIsStopsPanelOpen(false);
                          }}
                          className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-[#202329] border border-white/15 hover:border-[#FFF19A] text-[#FFF19A] flex items-center justify-center cursor-pointer"
                          title="Centrar parada"
                        >
                          <MapPin className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Botones Fijos en Mitad del Margen Izquierdo del Mapa: solo visibles cuando la ficha de la Línea de Colectivo no está desplegada */}
      {!isTrainCorridorActive && !isLiveCardShowing && !effectiveLiveCardExpanded && (() => {
        const nowCheck = Date.now();
        const matchesCorridor = (ev: MapEvent) => {
          const evCorridor: CorridorId = isZarateLujanEvent(ev)
            ? 'zarate-lujan'
            : isZarateEscobarEvent(ev)
            ? 'zarate-escobar'
            : isLinea194Event(ev)
            ? 'linea-194'
            : isLinea204Event(ev)
            ? 'linea-204'
            : isLimaZarateEvent(ev)
            ? 'lima-zarate'
            : 'zarate-campana';
          return evCorridor === currentCorridor;
        };

        const corridorMetaLeft =
          currentCorridor === 'zarate-lujan'
            ? {
                returnDirection: 'hacia_lujan' as BusDirection,
                toZarateTag: 'L→Z',
                toReturnTag: 'Z→L',
                toZarateTitle: 'Publicar ubicación Ida: Luján hacia Zárate',
                toReturnTitle: 'Publicar ubicación Vuelta: Zárate hacia Luján',
                zarateCls:
                  'bg-gradient-to-br from-fuchsia-500 to-fuchsia-600 text-white border-fuchsia-300/85 hover:brightness-110',
                returnCls:
                  'bg-gradient-to-br from-purple-500 to-purple-600 text-white border-purple-300/85 hover:brightness-110',
              }
            : currentCorridor === 'zarate-escobar'
            ? {
                returnDirection: 'hacia_escobar' as BusDirection,
                toZarateTag: 'E→Z',
                toReturnTag: 'Z→E',
                toZarateTitle: 'Publicar ubicación Ida: Escobar hacia Zárate',
                toReturnTitle: 'Publicar ubicación Vuelta: Zárate hacia Escobar',
                zarateCls:
                  'bg-gradient-to-br from-emerald-400 to-emerald-500 text-[#101114] border-emerald-200/90 hover:brightness-105',
                returnCls:
                  'bg-gradient-to-br from-teal-400 to-teal-500 text-[#101114] border-teal-200/90 hover:brightness-105',
              }
            : currentCorridor === 'linea-194'
            ? {
                returnDirection: 'hacia_once' as BusDirection,
                toZarateTag: 'O→Z',
                toReturnTag: 'Z→O',
                toZarateTitle: 'Publicar ubicación Ida: Línea 194 Once hacia Zárate',
                toReturnTitle: 'Publicar ubicación Vuelta: Línea 194 Zárate hacia Once',
                zarateCls:
                  'bg-gradient-to-br from-orange-400 to-orange-500 text-[#101114] border-orange-200/90 hover:brightness-105',
                returnCls:
                  'bg-gradient-to-br from-amber-400 to-amber-500 text-[#101114] border-amber-200/90 hover:brightness-105',
              }
            : currentCorridor === 'linea-204'
            ? {
                returnDirection: 'hacia_escobar_204' as BusDirection,
                toZarateTag: '204→Z',
                toReturnTag: 'Z→204',
                toZarateTitle: 'Publicar ubicación Ida: Línea 204 Escobar hacia Zárate',
                toReturnTitle: 'Publicar ubicación Vuelta: Línea 204 Zárate hacia Escobar',
                zarateCls:
                  'bg-gradient-to-br from-indigo-500 to-indigo-600 text-white border-indigo-300/85 hover:brightness-110',
                returnCls:
                  'bg-gradient-to-br from-violet-500 to-violet-600 text-white border-violet-300/85 hover:brightness-110',
              }
            : currentCorridor === 'lima-zarate'
            ? {
                returnDirection: 'hacia_lima' as BusDirection,
                toZarateTag: 'Lm→Z',
                toReturnTag: 'Z→Lm',
                toZarateTitle: 'Publicar ubicación Ida: Lima hacia Zárate',
                toReturnTitle: 'Publicar ubicación Vuelta: Zárate hacia Lima',
                zarateCls:
                  'bg-gradient-to-br from-rose-500 to-rose-600 text-white border-rose-300/85 hover:brightness-110',
                returnCls:
                  'bg-gradient-to-br from-pink-500 to-pink-600 text-white border-pink-300/85 hover:brightness-110',
              }
            : {
                returnDirection: 'hacia_malvinas' as BusDirection,
                toZarateTag: 'C→Z',
                toReturnTag: 'Z→C',
                toZarateTitle: 'Publicar ubicación Ida: Campana hacia Zárate',
                toReturnTitle: 'Publicar ubicación Vuelta: Zárate hacia Campana (B° Malvinas)',
                zarateCls:
                  'bg-[#FFF19A] text-[#101114] border-[#101114] hover:brightness-95',
                returnCls:
                  'bg-[#B7F36B] text-[#101114] border-[#101114] hover:brightness-95',
              };

        const corridorEvents = events.filter(
          (ev) => ev.type === 'bus_location' && matchesCorridor(ev) && nowCheck - (ev.createdAtMs || 0) < 60000
        );
        const zarateCount = corridorEvents.filter((ev) => ev.direction === 'hacia_zarate').length;
        const returnCount = corridorEvents.filter((ev) => ev.direction === corridorMetaLeft.returnDirection).length;

        return (
          <div
            className="absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 z-[44] flex flex-col gap-2 pointer-events-auto"
            aria-label="Reportar ubicación del colectivo en vivo"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playMicroSound('ui_tap');
                registerBusEventRef.current('hacia_zarate', currentCorridor);
              }}
              title={corridorMetaLeft.toZarateTitle}
              aria-label={corridorMetaLeft.toZarateTitle}
              className={`relative min-w-[54px] min-h-[48px] px-2.5 py-1.5 rounded-2xl border-2 shadow-[0_6px_18px_rgba(0,0,0,0.55)] font-black flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all cursor-pointer ${corridorMetaLeft.zarateCls}`}
            >
              <span className="flex items-center gap-0.5 leading-none">
                <Bus className="w-4 h-4 shrink-0" />
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </span>
              <span className="text-[9.5px] font-mono font-black tracking-tight leading-none">
                {corridorMetaLeft.toZarateTag}
              </span>
              {zarateCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#101114] text-[#FFF19A] border border-white/60 font-mono text-[9.5px] font-black flex items-center justify-center tabular-nums">
                  {zarateCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playMicroSound('ui_tap');
                registerBusEventRef.current(corridorMetaLeft.returnDirection, currentCorridor);
              }}
              title={corridorMetaLeft.toReturnTitle}
              aria-label={corridorMetaLeft.toReturnTitle}
              className={`relative min-w-[54px] min-h-[48px] px-2.5 py-1.5 rounded-2xl border-2 shadow-[0_6px_18px_rgba(0,0,0,0.55)] font-black flex flex-col items-center justify-center gap-0.5 active:scale-95 transition-all cursor-pointer ${corridorMetaLeft.returnCls}`}
            >
              <span className="flex items-center gap-0.5 leading-none">
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <Bus className="w-4 h-4 shrink-0" />
              </span>
              <span className="text-[9.5px] font-mono font-black tracking-tight leading-none">
                {corridorMetaLeft.toReturnTag}
              </span>
              {returnCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#101114] text-[#B7F36B] border border-white/60 font-mono text-[9.5px] font-black flex items-center justify-center tabular-nums">
                  {returnCount}
                </span>
              )}
            </button>
          </div>
        );
      })()}

      {/* Botones Fijos del Mapa en Esquina Superior Derecha: desaparecen al desplegarse la tarjeta informativa, el menú de perfil o con publicidad + tarjeta activas */}
      {!shouldHideMapCornerButtons && (
        <div className="absolute top-3 right-3 z-[44] flex flex-col gap-1.5 transition-all duration-200">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playMicroSound('ui_tap');
              handleLocateMe();
            }}
            title="Mi Ubicación GPS"
            aria-label="Mi Ubicación GPS"
            className="w-10 h-10 rounded-xl bg-[#101114]/92 backdrop-blur-md hover:bg-[#202329] border-2 border-[#B7F36B]/75 hover:border-[#B7F36B] text-[#B7F36B] shadow-[2px_2px_0px_#101114] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          >
            <Navigation className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playMicroSound('ui_tap');
              handleFitEntireRoute();
            }}
            title="Enfocar Recorrido"
            aria-label="Enfocar Recorrido"
            className="w-10 h-10 rounded-xl bg-[#101114]/92 backdrop-blur-md hover:bg-[#202329] border-2 border-[#FFF19A]/75 hover:border-[#FFF19A] text-[#FFF19A] shadow-[2px_2px_0px_#101114] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          >
            <Maximize2 className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playMicroSound('ui_tap');
              resetHideTimer();
              const next = !isEventsPanelOpen;
              setIsEventsPanelOpen(next);
              if (next) {
                setIsStopsPanelOpen(false);
                setIsEventFilterPanelOpen(false);
              }
            }}
            title="Reportar eventos y filtros del mapa"
            aria-label="Reportar eventos y filtros del mapa"
            className={`w-10 h-10 rounded-xl backdrop-blur-md border-2 shadow-[2px_2px_0px_#101114] flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
              isEventsPanelOpen
                ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                : 'bg-[#101114]/92 hover:bg-[#202329] border-[#FFF19A]/75 hover:border-[#FFF19A] text-[#FFF19A]'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
          </button>
        </div>
      )}

      {/* Contenedor Superior Centrado: Reportar Eventos + Filtros del Mapa integrados */}
      {isEventsPanelOpen && (
        <div className="fixed inset-0 z-[65] flex items-start justify-center pt-4 sm:pt-6 px-3 pointer-events-none">
          <div
            onClick={() => {
              setIsEventFilterPanelOpen(false);
              setIsEventsPanelOpen(false);
            }}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm pointer-events-auto transition-opacity"
          />

          <div
            onMouseEnter={handleCardMouseEnter}
            onMouseLeave={handleCardMouseLeave}
            className="relative pointer-events-auto w-full max-w-lg sm:max-w-xl max-h-[82vh] rounded-3xl bg-[#202329] border-2 border-[#FFF19A]/50 shadow-[6px_6px_0px_#101114] p-4 sm:p-5 z-50 flex flex-col animate-in fade-in slide-in-from-top-4 zoom-in-95 duration-200"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0 gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FFF19A] text-[#101114] border border-[#101114] flex items-center justify-center text-lg font-black shrink-0">
                  {isEventFilterPanelOpen ? (
                    <SlidersHorizontal className="w-4 h-4" />
                  ) : (
                    <span>⚠️</span>
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-white flex items-center gap-2 flex-wrap">
                    <span>
                      {isEventFilterPanelOpen ? 'Filtros del Mapa' : 'Eventos e Inconvenientes'}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-black px-2 py-0.5 rounded-md ${
                        currentCorridor === 'zarate-lujan'
                          ? 'bg-fuchsia-500 text-white'
                          : currentCorridor === 'zarate-escobar'
                          ? 'bg-emerald-500 text-[#101114]'
                          : currentCorridor === 'linea-194'
                          ? 'bg-orange-500 text-[#101114]'
                          : currentCorridor === 'linea-204'
                          ? 'bg-indigo-500 text-white'
                          : currentCorridor === 'lima-zarate'
                          ? 'bg-rose-500 text-white'
                          : 'bg-[#B7F36B] text-[#101114]'
                      }`}
                    >
                      {currentCorridor === 'zarate-lujan'
                        ? 'Zárate ↔ Luján'
                        : currentCorridor === 'zarate-escobar'
                        ? 'Zárate ↔ Escobar'
                        : currentCorridor === 'linea-194'
                        ? 'Línea 194 · Zárate ↔ Once'
                        : currentCorridor === 'linea-204'
                        ? 'Línea 204 · Zárate ↔ Escobar'
                        : currentCorridor === 'lima-zarate'
                        ? 'Lima ↔ Zárate'
                        : 'Zárate ↔ Campana'}
                    </span>
                  </h3>
                  <p className="text-xs text-[#9299A5] leading-tight mt-0.5 truncate">
                    {isEventFilterPanelOpen ? (
                      'Activá capas, eventos en el mapa, paradas y recorridos'
                    ) : (
                      <>
                        Los reportes aparecen en el Mapa para todos y actualizan{' '}
                        <strong className="text-white">
                          {currentCorridor === 'zarate-lujan'
                            ? 'Zárate – Luján'
                            : currentCorridor === 'zarate-escobar'
                            ? 'Zárate – Escobar'
                            : currentCorridor === 'linea-194'
                            ? 'Línea 194 (Zárate – Once)'
                            : currentCorridor === 'linea-204'
                            ? 'Línea 204 (Zárate – Escobar)'
                            : currentCorridor === 'lima-zarate'
                            ? 'Lima – Zárate'
                            : 'Línea 228 · 194 · 204'}
                        </strong>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    resetHideTimer();
                    setIsEventFilterPanelOpen((prev) => !prev);
                  }}
                  className={`relative w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-all active:scale-95 ${
                    isEventFilterPanelOpen
                      ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                      : 'bg-[#101114] hover:border-[#FFF19A] border-white/15 text-[#FFF19A] hover:text-white'
                  }`}
                  title={isEventFilterPanelOpen ? 'Volver a Reportar eventos' : 'Filtros del mapa'}
                  aria-label="Filtros del mapa"
                  aria-pressed={isEventFilterPanelOpen}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  {(!showEvents ||
                    !showTaxis ||
                    showGasStations ||
                    showSchools ||
                    showHospitals ||
                    Object.values(activeEventCategories).some((v) => v === false)) && (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#B7F36B] ring-1 ring-[#101114]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEventFilterPanelOpen(false);
                    setIsEventsPanelOpen(false);
                  }}
                  className="w-10 h-10 rounded-xl bg-[#101114] hover:border-[#FFF19A] border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  title="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {isEventFilterPanelOpen ? (
              <div className="pt-3 flex flex-col gap-3 overflow-y-auto pr-1 max-h-[62vh]">
                {/* Controles rápidos de filtros */}
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                  <span className="text-[11px] font-bold text-[#9299A5] uppercase tracking-wider">
                    Capas y visibilidad del mapa
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        resetHideTimer();
                        setShowEvents(!showEvents);
                      }}
                      className={`h-8 px-2.5 rounded-lg flex items-center justify-center gap-1.5 text-[11px] font-bold border transition-all cursor-pointer ${
                        showEvents
                          ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                          : 'bg-[#101114] text-[#9299A5] border-white/10'
                      }`}
                      title={showEvents ? 'Ocultar eventos y colectivos en el mapa' : 'Mostrar eventos y colectivos en el mapa'}
                    >
                      {showEvents ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{showEvents ? 'Eventos 📍 ON' : 'Eventos 📍 OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        resetHideTimer();
                        setShowStops(currentCorridor === 'zarate-campana');
                        setShowZarateLujanRoute(currentCorridor === 'zarate-lujan');
                        setShowZarateEscobarRoute(currentCorridor === 'zarate-escobar');
                        setShowLinea194Route(currentCorridor === 'linea-194');
                        setShowLinea204Route(currentCorridor === 'linea-204');
                        setShowLimaZarateRoute(currentCorridor === 'lima-zarate');
                        setShowGasStations(true);
                        setShowSchools(true);
                        setShowHospitals(true);
                        setShowTrainStations(true);
                        setShowEvents(true);
                        setShowTaxis(true);
                        setActiveEventCategories({
                          bus_location: true,
                          accident: true,
                          late: true,
                          traffic: true,
                          corte: true,
                          control: true,
                          breakdown: true,
                          missed: true,
                          inundacion: true,
                          moving: true,
                          colectora: true,
                          other: true,
                        });
                      }}
                      className="w-8 h-8 rounded-lg bg-[#101114] hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center text-xs border border-white/10 transition-all cursor-pointer"
                      title="Restablecer filtros"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Fila 1: Alternancia de Capas Principales (incluye Mostrar prestadores) */}
                <div className="pb-2.5 border-b border-white/10 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      if (isTrainCorridorActive || currentCorridor !== 'zarate-campana') {
                        onSetTrainCorridorActive?.(false);
                        onChangeCorridor?.('zarate-campana');
                        onSelectRouteId('route-zarate-malvinas');
                        setShowStops(true);
                        setShowZarateLujanRoute(false);
                        setShowZarateEscobarRoute(false);
                        setShowLinea194Route(false);
                        setShowLinea204Route(false);
                        setShowLimaZarateRoute(false);
                      } else {
                        setShowStops(!showStops);
                      }
                    }}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      !isTrainCorridorActive && currentCorridor === 'zarate-campana' && showStops
                        ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-[#9299A5] border-white/10 opacity-50 grayscale'
                    }`}
                    title={
                      !isTrainCorridorActive && currentCorridor === 'zarate-campana' && showStops
                        ? 'Ocultar paradas Zárate-Campana'
                        : 'Mostrar paradas Zárate-Campana'
                    }
                  >
                    <span className="leading-none select-none">🚏</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      if (isTrainCorridorActive || currentCorridor !== 'zarate-lujan') {
                        onSetTrainCorridorActive?.(false);
                        onChangeCorridor?.('zarate-lujan');
                        onSelectRouteId(ZARATE_LUJAN_ROUTE_ID);
                        setShowZarateLujanRoute(true);
                        setShowZarateEscobarRoute(false);
                        setShowLinea194Route(false);
                        setShowLinea204Route(false);
                        setShowLimaZarateRoute(false);
                        setShowStops(false);
                        if (mapInstanceRef.current) {
                          const bounds = L.latLngBounds(ZARATE_LUJAN_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      } else {
                        const next = !showZarateLujanRoute;
                        setShowZarateLujanRoute(next);
                        if (next && mapInstanceRef.current) {
                          const bounds = L.latLngBounds(ZARATE_LUJAN_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      }
                    }}
                    className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      !isTrainCorridorActive && currentCorridor === 'zarate-lujan' && showZarateLujanRoute
                        ? 'bg-fuchsia-500 text-white border-[#101114]'
                        : 'bg-[#101114] text-fuchsia-300 border-fuchsia-400/40 opacity-60'
                    }`}
                    title={
                      !isTrainCorridorActive && currentCorridor === 'zarate-lujan' && showZarateLujanRoute
                        ? 'Ocultar paradas Zárate – Luján'
                        : 'Mostrar paradas Zárate – Luján'
                    }
                  >
                    <span className="leading-none select-none">🚌</span>
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-fuchsia-300 border border-[#101114]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      if (isTrainCorridorActive || currentCorridor !== 'zarate-escobar') {
                        onSetTrainCorridorActive?.(false);
                        onChangeCorridor?.('zarate-escobar');
                        onSelectRouteId(ZARATE_ESCOBAR_ROUTE_ID);
                        setShowZarateEscobarRoute(true);
                        setShowZarateLujanRoute(false);
                        setShowLinea194Route(false);
                        setShowLinea204Route(false);
                        setShowLimaZarateRoute(false);
                        setShowStops(false);
                        if (mapInstanceRef.current) {
                          const bounds = L.latLngBounds(ZARATE_ESCOBAR_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      } else {
                        const next = !showZarateEscobarRoute;
                        setShowZarateEscobarRoute(next);
                        if (next && mapInstanceRef.current) {
                          const bounds = L.latLngBounds(ZARATE_ESCOBAR_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      }
                    }}
                    className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      !isTrainCorridorActive && currentCorridor === 'zarate-escobar' && showZarateEscobarRoute
                        ? 'bg-emerald-500 text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-emerald-300 border-emerald-400/40 opacity-60'
                    }`}
                    title={
                      !isTrainCorridorActive && currentCorridor === 'zarate-escobar' && showZarateEscobarRoute
                        ? 'Ocultar paradas Zárate – Escobar'
                        : 'Mostrar paradas Zárate – Escobar'
                    }
                  >
                    <span className="leading-none select-none">🚐</span>
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-300 border border-[#101114]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      if (isTrainCorridorActive || currentCorridor !== 'linea-194') {
                        onSetTrainCorridorActive?.(false);
                        onChangeCorridor?.('linea-194');
                        onSelectRouteId(LINEA_194_ROUTE_ID);
                        setShowLinea194Route(true);
                        setShowLinea204Route(false);
                        setShowLimaZarateRoute(false);
                        setShowZarateLujanRoute(false);
                        setShowZarateEscobarRoute(false);
                        setShowStops(false);
                        if (mapInstanceRef.current) {
                          const bounds = L.latLngBounds(LINEA_194_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      } else {
                        const next = !showLinea194Route;
                        setShowLinea194Route(next);
                        if (next && mapInstanceRef.current) {
                          const bounds = L.latLngBounds(LINEA_194_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      }
                    }}
                    className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-black border transition-all cursor-pointer active:scale-95 ${
                      !isTrainCorridorActive && currentCorridor === 'linea-194' && showLinea194Route
                        ? 'bg-orange-500 text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-orange-300 border-orange-400/40 opacity-60'
                    }`}
                    title={
                      !isTrainCorridorActive && currentCorridor === 'linea-194' && showLinea194Route
                        ? 'Ocultar recorrido Línea 194 (Zárate – Once)'
                        : 'Mostrar recorrido Línea 194 (Zárate – Once)'
                    }
                  >
                    <span className="leading-none select-none font-mono">194</span>
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-orange-400 border border-[#101114]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      if (isTrainCorridorActive || currentCorridor !== 'linea-204') {
                        onSetTrainCorridorActive?.(false);
                        onChangeCorridor?.('linea-204');
                        onSelectRouteId(LINEA_204_ROUTE_ID);
                        setShowLinea204Route(true);
                        setShowLinea194Route(false);
                        setShowLimaZarateRoute(false);
                        setShowZarateLujanRoute(false);
                        setShowZarateEscobarRoute(false);
                        setShowStops(false);
                        if (mapInstanceRef.current) {
                          const bounds = L.latLngBounds(LINEA_204_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      } else {
                        const next = !showLinea204Route;
                        setShowLinea204Route(next);
                        if (next && mapInstanceRef.current) {
                          const bounds = L.latLngBounds(LINEA_204_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                        }
                      }
                    }}
                    className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-black border transition-all cursor-pointer active:scale-95 ${
                      !isTrainCorridorActive && currentCorridor === 'linea-204' && showLinea204Route
                        ? 'bg-indigo-500 text-white border-[#101114]'
                        : 'bg-[#101114] text-indigo-300 border-indigo-400/40 opacity-60'
                    }`}
                    title={
                      !isTrainCorridorActive && currentCorridor === 'linea-204' && showLinea204Route
                        ? 'Ocultar recorrido Línea 204 (Zárate – Escobar)'
                        : 'Mostrar recorrido Línea 204 (Zárate – Escobar)'
                    }
                  >
                    <span className="leading-none select-none font-mono">204</span>
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-indigo-400 border border-[#101114]" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      if (isTrainCorridorActive || currentCorridor !== 'lima-zarate') {
                        onSetTrainCorridorActive?.(false);
                        onChangeCorridor?.('lima-zarate');
                        onSelectRouteId(LIMA_ZARATE_ROUTE_ID);
                        setShowLimaZarateRoute(true);
                        setShowLinea204Route(false);
                        setShowLinea194Route(false);
                        setShowZarateLujanRoute(false);
                        setShowZarateEscobarRoute(false);
                        setShowStops(false);
                        if (mapInstanceRef.current) {
                          const bounds = L.latLngBounds(LIMA_ZARATE_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
                        }
                      } else {
                        const next = !showLimaZarateRoute;
                        setShowLimaZarateRoute(next);
                        if (next && mapInstanceRef.current) {
                          const bounds = L.latLngBounds(LIMA_ZARATE_COORDINATES);
                          mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
                        }
                      }
                    }}
                    className={`relative w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-black border transition-all cursor-pointer active:scale-95 ${
                      !isTrainCorridorActive && currentCorridor === 'lima-zarate' && showLimaZarateRoute
                        ? 'bg-rose-500 text-white border-[#101114]'
                        : 'bg-[#101114] text-rose-300 border-rose-400/40 opacity-60'
                    }`}
                    title={
                      !isTrainCorridorActive && currentCorridor === 'lima-zarate' && showLimaZarateRoute
                        ? 'Ocultar recorrido Lima – Zárate'
                        : 'Mostrar recorrido Lima – Zárate'
                    }
                  >
                    <span className="leading-none select-none font-mono">L-Z</span>
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-400 border border-[#101114]" />
                  </button>

                  {!isDriverMode && (
                    <button
                      type="button"
                      onClick={() => {
                        resetHideTimer();
                        setShowTaxis(!showTaxis);
                      }}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                        showTaxis
                          ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                          : 'bg-[#101114] text-[#9299A5] border-white/10 opacity-50 grayscale'
                      }`}
                      title={showTaxis ? 'Ocultar prestadores' : 'Mostrar prestadores'}
                      aria-label={showTaxis ? 'Ocultar prestadores' : 'Mostrar prestadores'}
                      aria-pressed={showTaxis}
                    >
                      <span className="leading-none select-none">🚕</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      setShowGasStations(!showGasStations);
                    }}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      showGasStations
                        ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-[#9299A5] border-white/10 opacity-50 grayscale'
                    }`}
                    title={showGasStations ? 'Ocultar estaciones' : 'Mostrar estaciones'}
                  >
                    <span className="leading-none select-none">⛽</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      setShowSchools(!showSchools);
                    }}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      showSchools
                        ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-[#9299A5] border-white/10 opacity-50 grayscale'
                    }`}
                    title={showSchools ? 'Ocultar colegios' : 'Mostrar colegios'}
                  >
                    <span className="leading-none select-none">🏫</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      setShowHospitals(!showHospitals);
                    }}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      showHospitals
                        ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-[#9299A5] border-white/10 opacity-50 grayscale'
                    }`}
                    title={showHospitals ? 'Ocultar hospitales' : 'Mostrar hospitales'}
                  >
                    <span className="leading-none select-none">🏥</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      const next = !showTrainStations;
                      setShowTrainStations(next);
                      onSetTrainCorridorActive?.(next);
                      if (next) {
                        setTimeout(() => {
                          window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                        }, 40);
                      }
                      if (next && mapInstanceRef.current) {
                        const bounds = L.latLngBounds(
                          MITRE_FULL_ROUTE_STATIONS.map((s) => [s.lat, s.lng] as [number, number])
                        );
                        mapInstanceRef.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
                      }
                    }}
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 ${
                      showTrainStations
                        ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                        : 'bg-[#101114] text-[#9299A5] border-white/10 opacity-50 grayscale'
                    }`}
                    title={showTrainStations ? 'Ocultar estaciones de trenes' : 'Mostrar estaciones de trenes'}
                  >
                    <span className="leading-none select-none">🚆</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      handleFocusColectoraCircuit();
                      setIsEventFilterPanelOpen(false);
                      setIsEventsPanelOpen(false);
                    }}
                    className="relative w-10 h-10 rounded-xl flex items-center justify-center text-base border transition-all cursor-pointer active:scale-95 bg-[#101114] text-white border-white/25 hover:border-[#FFF19A]"
                    title={`Circuito Colectora (Siempre activo) · ${colectoraTraffic.label} · Tocar para enfocar`}
                    aria-label="Enfocar Circuito Colectora en el mapa"
                  >
                    <span className="leading-none select-none">🛣️</span>
                    <span
                      className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[#101114] ${colectoraTraffic.tailwindDotClass}`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      setIsStopsPanelOpen(true);
                      setIsEventFilterPanelOpen(false);
                      setIsEventsPanelOpen(false);
                    }}
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-[#FFF19A] bg-[#101114] hover:border-[#FFF19A] border border-white/15 transition-all cursor-pointer active:scale-95"
                    title="Buscar paradas"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                </div>

                {/* Circuito Colectora (Siempre Activo) — Estado de Tránsito en Vivo */}
                <div className="p-2.5 rounded-2xl bg-[#101114] border border-white/15 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 animate-pulse ${colectoraTraffic.tailwindDotClass}`}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-black text-white flex items-center gap-1.5 flex-wrap">
                          <span>🛣️ Circuito Colectora</span>
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/10 text-slate-200">
                            Siempre activo
                          </span>
                        </div>
                        <div className="text-[10px] text-[#9299A5] truncate">
                          {colectoraTraffic.summary}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        resetHideTimer();
                        handleFocusColectoraCircuit();
                        setIsEventFilterPanelOpen(false);
                        setIsEventsPanelOpen(false);
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[10px] font-black shrink-0 cursor-pointer active:scale-95 transition-all ${colectoraTraffic.tailwindPillClass}`}
                    >
                      {colectoraTraffic.shortLabel} · Ver
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[9.5px] font-bold text-slate-300 border-t border-white/10 pt-1.5">
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500 inline-block" />Fluido</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" />Moderado</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500 inline-block" />Denso</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500 inline-block" />Severa</span>
                  </div>
                </div>

                {/* Filtros por tipo de evento incrustado en el mapa */}
                <div className="p-2.5 rounded-2xl bg-[#101114] border border-white/15 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-white">
                      Eventos visibles en el mapa
                    </span>
                    <span className="text-[10px] text-[#B7F36B] font-bold">
                      Visibles para todos
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {EVENT_FILTER_CATEGORIES.map((cat) => {
                      const isActive = activeEventCategories[cat.key] !== false;
                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => {
                            resetHideTimer();
                            setActiveEventCategories((prev) => ({
                              ...prev,
                              [cat.key]: prev[cat.key] === false,
                            }));
                          }}
                          className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                            isActive
                              ? cat.bg
                              : 'bg-[#181B20] text-[#9299A5] border-white/10 opacity-45 grayscale'
                          }`}
                          title={cat.tooltip}
                          aria-pressed={isActive}
                        >
                          <span>{cat.icon}</span>
                          <span>{cat.tooltip}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Acceso Rápido Inferior: Volver a Publicar Evento */}
                <div className="pt-2.5 border-t border-white/10 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      resetHideTimer();
                      setIsEventFilterPanelOpen(false);
                    }}
                    className="w-full min-h-[44px] py-2 rounded-xl bg-[#FFF19A] hover:brightness-95 border border-[#101114] text-[#101114] flex items-center justify-center gap-2 text-xs font-black transition-all cursor-pointer"
                    title="Publicar evento"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Publicar Evento</span>
                  </button>
                </div>
              </div>
            ) : (
              <>

            {/* Nota o Detalle opcional */}
            <div className="pt-3 pb-2.5 shrink-0">
              <input
                type="text"
                placeholder="Nota o detalle opcional (ej: Pasó recién frente a Tenaris...)"
                value={eventCustomNote}
                onChange={(e) => setEventCustomNote(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#101114] border border-white/15 text-xs sm:text-sm text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-all"
              />
            </div>

            {/* Indicador de ubicación de registro + Telemetría continua de velocidad, rumbo y calibración */}
            <div className="mb-3 px-3 py-2 rounded-xl bg-[#101114] border border-white/10 text-xs text-[#9299A5] space-y-1.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 truncate">
                  <MapPin className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                  <span className="truncate">
                    {!userLocation || userLocation.isSimulated
                      ? 'GPS real del teléfono pendiente de activar'
                      : userLocation.address
                      ? `Ubicación: ${userLocation.address}`
                      : 'GPS del teléfono conectado'}
                  </span>
                </span>
                {(!userLocation || userLocation.isSimulated) && !gpsCalibrationStatus && onRequestActivateGps ? (
                  <button
                    type="button"
                    onClick={() => onRequestActivateGps()}
                    className="text-[10px] font-mono font-black text-[#101114] bg-[#FFF19A] hover:brightness-95 px-2 py-0.5 rounded-md shrink-0 cursor-pointer"
                  >
                    Activar GPS
                  </button>
                ) : (
                  <span className="text-[10px] font-mono font-black text-[#101114] bg-[#B7F36B] px-2 py-0.5 rounded-md shrink-0">
                    {gpsCalibrationStatus
                      ? `Calibrando (${gpsCalibrationStatus.samples}/8)`
                      : isWithinTacticalGpsMargin(userLocation?.accuracy)
                      ? `🎯 ±${Math.round(userLocation?.accuracy || 15)}m (≤50m)`
                      : `GPS ±${Math.round(userLocation?.accuracy || 15)}m / ±50m`}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-slate-300 border-t border-white/10 pt-1.5">
                {gpsCalibrationStatus ? (
                  <span className="text-[#FFF19A] font-black animate-pulse">
                    📡 Evaluando 8 lecturas ±50m ({gpsCalibrationStatus.samples}/8) · ±{gpsCalibrationStatus.bestAccuracy}m · {gpsCalibrationStatus.speedKmH ?? 0} km/h · Rumbo {gpsCalibrationStatus.headingCardinal || '—'}
                  </span>
                ) : (
                  <>
                    <span>
                      Velocidad: <strong className="text-[#B7F36B]">{calculateRealBusSpeed(userLocation?.lat, userLocation?.lng).speedKmH} km/h</strong>
                    </span>
                    <span>
                      Rumbo:{' '}
                      <strong className="text-sky-300">
                        {calculateRealBusHeading().cardinalLabel !== '—'
                          ? calculateRealBusHeading().cardinalLabel
                          : formatHeadingCardinal(userLocation?.heading)}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Lista scrollable de eventos */}
            <div className="overflow-y-auto space-y-2.5 pr-1 flex-1 max-h-[50vh]">
              {TRANSIT_EVENT_TYPES.map((evOpt) => {
                if (evOpt.isPrimary) {
                  return (
                    <div
                      key={evOpt.id}
                      className="w-full p-3.5 rounded-2xl border-2 border-[#FFF19A] bg-[#101114] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-xl bg-[#FFF19A] text-[#101114] border border-[#101114] flex items-center justify-center text-xl shrink-0">
                            📍
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-black text-white text-sm font-display">
                                {evOpt.label}
                              </h4>
                              <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-[#B7F36B] text-[#101114] flex items-center gap-1">
                                <span>Más Usado</span>
                              </span>
                            </div>
                            <p className="text-[11px] text-[#9299A5] mt-0.5 leading-snug">
                              {evOpt.subtitle}. Permanece 1 minuto en el mapa y se publica en el chat.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-[#202329] border border-white/10 space-y-2">
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="font-bold text-[#FFF19A] uppercase tracking-wider">
                            Elegí la dirección del colectivo:
                          </span>
                          <span className="text-[10px] font-mono text-[#9299A5]">
                            1 toque
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleRegisterEventFromDropdown(evOpt, 'hacia_zarate', currentCorridor)
                            }
                            className={`min-h-[44px] px-2.5 rounded-xl text-white border font-black text-[11px] flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer ${
                              currentCorridor === 'zarate-lujan'
                                ? 'bg-fuchsia-600 hover:bg-fuchsia-500 border-fuchsia-300/75'
                                : currentCorridor === 'zarate-escobar'
                                ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-300/75'
                                : currentCorridor === 'linea-194'
                                ? 'bg-orange-600 hover:bg-orange-500 border-orange-300/75'
                                : currentCorridor === 'linea-204'
                                ? 'bg-indigo-600 hover:bg-indigo-500 border-indigo-300/75'
                                : currentCorridor === 'lima-zarate'
                                ? 'bg-rose-600 hover:bg-rose-500 border-rose-300/75'
                                : 'bg-red-600 hover:bg-red-500 border-red-300/70'
                            }`}
                            title={
                              currentCorridor === 'zarate-lujan'
                                ? 'Colectivo de Luján hacia Zárate'
                                : currentCorridor === 'zarate-escobar'
                                ? 'Colectivo de Escobar hacia Zárate'
                                : currentCorridor === 'linea-194'
                                ? 'Colectivo Línea 194 de Once hacia Zárate'
                                : currentCorridor === 'linea-204'
                                ? 'Colectivo Línea 204 de Escobar hacia Zárate'
                                : currentCorridor === 'lima-zarate'
                                ? 'Colectivo de Lima hacia Zárate'
                                : 'Colectivo de Campana hacia Zárate'
                            }
                          >
                            <span className="text-sm">➡️</span>
                            <span>
                              {currentCorridor === 'zarate-lujan'
                                ? 'Luján-Zárate 📍'
                                : currentCorridor === 'zarate-escobar'
                                ? 'Escobar-Zárate 📍'
                                : currentCorridor === 'linea-194'
                                ? 'Once-Zárate 📍'
                                : currentCorridor === 'linea-204'
                                ? 'Escobar-Zárate 📍'
                                : currentCorridor === 'lima-zarate'
                                ? 'Lima-Zárate 📍'
                                : 'Campana-Zárate 📍'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleRegisterEventFromDropdown(
                                evOpt,
                                currentCorridor === 'zarate-lujan'
                                  ? 'hacia_lujan'
                                  : currentCorridor === 'zarate-escobar'
                                  ? 'hacia_escobar'
                                  : currentCorridor === 'linea-194'
                                  ? 'hacia_once'
                                  : currentCorridor === 'linea-204'
                                  ? 'hacia_escobar_204'
                                  : currentCorridor === 'lima-zarate'
                                  ? 'hacia_lima'
                                  : 'hacia_malvinas',
                                currentCorridor
                              )
                            }
                            className={`min-h-[44px] px-2.5 rounded-xl text-white border font-black text-[11px] flex items-center justify-center gap-1 active:scale-95 transition-all cursor-pointer ${
                              currentCorridor === 'zarate-lujan'
                                ? 'bg-purple-600 hover:bg-purple-500 border-purple-300/75'
                                : currentCorridor === 'zarate-escobar'
                                ? 'bg-teal-600 hover:bg-teal-500 border-teal-300/75'
                                : currentCorridor === 'linea-194'
                                ? 'bg-amber-600 hover:bg-amber-500 border-amber-300/75'
                                : currentCorridor === 'linea-204'
                                ? 'bg-violet-600 hover:bg-violet-500 border-violet-300/75'
                                : currentCorridor === 'lima-zarate'
                                ? 'bg-pink-600 hover:bg-pink-500 border-pink-300/75'
                                : 'bg-blue-600 hover:bg-blue-500 border-blue-300/70'
                            }`}
                            title={
                              currentCorridor === 'zarate-lujan'
                                ? 'Colectivo de Zárate hacia Luján'
                                : currentCorridor === 'zarate-escobar'
                                ? 'Colectivo de Zárate hacia Escobar'
                                : currentCorridor === 'linea-194'
                                ? 'Colectivo Línea 194 de Zárate hacia Once'
                                : currentCorridor === 'linea-204'
                                ? 'Colectivo Línea 204 de Zárate hacia Escobar'
                                : currentCorridor === 'lima-zarate'
                                ? 'Colectivo de Zárate hacia Lima'
                                : 'Colectivo de Zárate hacia Malvinas'
                            }
                          >
                            <span className="text-sm">⬅️</span>
                            <span>
                              {currentCorridor === 'zarate-lujan'
                                ? 'Zárate-Luján 📍'
                                : currentCorridor === 'zarate-escobar'
                                ? 'Zárate-Escobar 📍'
                                : currentCorridor === 'linea-194'
                                ? 'Zárate-Once 📍'
                                : currentCorridor === 'linea-204'
                                ? 'Zárate-Escobar 📍'
                                : currentCorridor === 'lima-zarate'
                                ? 'Zárate-Lima 📍'
                                : 'Zárate-Campana 📍'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Bloque integrado: Reportar estado de tránsito del Circuito Rotonda Macdonald */}
                      <div
                        ref={rotondaReportCardRef}
                        className={`p-2.5 rounded-xl bg-[#181B20] space-y-2 transition-all ${
                          highlightRotondaReportCard
                            ? 'border-2 border-[#FFF19A] ring-2 ring-[#FFF19A]/40 shadow-[0_0_18px_rgba(255,241,154,0.3)]'
                            : 'border border-white/15'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm">🛣️</span>
                            <span className="text-[11px] font-black text-white truncate">
                              Circuito Rotonda Macdonald · Reportar tránsito
                            </span>
                          </div>
                          <span
                            className={`text-[9.5px] font-black px-2 py-0.5 rounded-md border shrink-0 ${colectoraTraffic.tailwindPillClass}`}
                          >
                            Rotonda · {colectoraTraffic.shortLabel}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {(
                            [
                              {
                                stage: 'fluido' as ColectoraTrafficStage,
                                type: 'moving' as EventType,
                                icon: '🟢',
                                btnLabel: 'Fluido',
                                title: 'Circuito Rotonda Macdonald: Tránsito Fluido',
                                subtitle: 'Circulación ágil en Circuito Colectora · Rotonda Macdonald · Verde',
                                cls: 'bg-green-500/20 hover:bg-green-500/30 border-green-400/60 text-green-200',
                              },
                              {
                                stage: 'moderado' as ColectoraTrafficStage,
                                type: 'late' as EventType,
                                icon: '🟡',
                                btnLabel: 'Moderado',
                                title: 'Circuito Rotonda Macdonald: Tránsito Moderado',
                                subtitle: 'Tránsito moderado con flujo cargado en Colectora · Rotonda Macdonald · Amarillo',
                                cls: 'bg-yellow-500/20 hover:bg-yellow-500/30 border-yellow-400/60 text-yellow-200',
                              },
                              {
                                stage: 'denso' as ColectoraTrafficStage,
                                type: 'traffic' as EventType,
                                icon: '🟠',
                                btnLabel: 'Denso',
                                title: 'Circuito Rotonda Macdonald: Tránsito Denso',
                                subtitle: 'Tránsito denso y marcha lenta en Colectora · Rotonda Macdonald · Naranja',
                                cls: 'bg-orange-500/20 hover:bg-orange-500/30 border-orange-400/60 text-orange-200',
                              },
                              {
                                stage: 'severa' as ColectoraTrafficStage,
                                type: 'corte' as EventType,
                                icon: '🔴',
                                btnLabel: 'Severo',
                                title: 'Circuito Rotonda Macdonald: Tránsito Severo',
                                subtitle: 'Congestión severa o bloqueo en Colectora · Rotonda Macdonald · Rojo',
                                cls: 'bg-red-500/20 hover:bg-red-500/30 border-red-400/60 text-red-200',
                              },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.stage}
                              type="button"
                              onClick={() =>
                                handleRegisterEventFromDropdown({
                                  id: `colectora-${item.stage}`,
                                  type: item.type,
                                  icon: item.icon,
                                  label: item.title,
                                  subtitle: item.subtitle,
                                  defaultTitle: item.title,
                                  colorClass: item.cls,
                                  isColectoraReport: true,
                                })
                              }
                              className={`min-h-[38px] px-2 rounded-lg border font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all ${item.cls}`}
                              title={item.title}
                            >
                              <span>{item.icon}</span>
                              <span>{item.btnLabel}</span>
                            </button>
                          ))}
                        </div>

                        {/* Barra de equilibrio real de opiniones comunitarias */}
                        <div className="pt-1.5 border-t border-white/10 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-300">
                            <span>
                              {colectoraTraffic.totalSignalsCount > 0
                                ? `Equilibrio · ${colectoraTraffic.consensusLabel}`
                                : 'Sin reportes activos · Circulación fluida'}
                            </span>
                            <span className="font-mono font-bold text-slate-200 shrink-0">
                              🚗{colectoraTraffic.vehicleMix.cars} 🚌{colectoraTraffic.vehicleMix.buses} 🏍️{colectoraTraffic.vehicleMix.motos}
                            </span>
                          </div>
                          {colectoraTraffic.totalSignalsCount > 0 && (
                            <div className="flex w-full h-1.5 rounded-full overflow-hidden bg-white/10 gap-px">
                              {colectoraTraffic.stageCounts.fluido > 0 && (
                                <span
                                  className="bg-green-500 h-full transition-all duration-300"
                                  style={{
                                    width: `${(colectoraTraffic.stageCounts.fluido / colectoraTraffic.totalSignalsCount) * 100}%`,
                                  }}
                                />
                              )}
                              {colectoraTraffic.stageCounts.moderado > 0 && (
                                <span
                                  className="bg-yellow-400 h-full transition-all duration-300"
                                  style={{
                                    width: `${(colectoraTraffic.stageCounts.moderado / colectoraTraffic.totalSignalsCount) * 100}%`,
                                  }}
                                />
                              )}
                              {colectoraTraffic.stageCounts.denso > 0 && (
                                <span
                                  className="bg-orange-500 h-full transition-all duration-300"
                                  style={{
                                    width: `${(colectoraTraffic.stageCounts.denso / colectoraTraffic.totalSignalsCount) * 100}%`,
                                  }}
                                />
                              )}
                              {colectoraTraffic.stageCounts.severa > 0 && (
                                <span
                                  className="bg-red-500 h-full transition-all duration-300"
                                  style={{
                                    width: `${(colectoraTraffic.stageCounts.severa / colectoraTraffic.totalSignalsCount) * 100}%`,
                                  }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={evOpt.id}
                    onClick={() => handleRegisterEventFromDropdown(evOpt)}
                    className="w-full min-h-[56px] p-3 rounded-xl border border-white/15 bg-[#101114] hover:border-[#FFF19A] text-left transition-all cursor-pointer group active:scale-98 flex items-center gap-3.5"
                    title={evOpt.label}
                  >
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 bg-[#202329] border border-white/10">
                      {evOpt.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <h4 className="font-bold text-white text-xs sm:text-sm group-hover:text-[#FFF19A] transition-colors">
                          {evOpt.label}
                        </h4>
                        <span className="text-[10px] font-mono font-bold text-[#101114] bg-[#FFF19A] px-2 py-0.5 rounded-md shrink-0">
                          Publicar ➔
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9299A5] mt-0.5 leading-snug line-clamp-1">
                        {evOpt.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          ACTIVE DRIVER TRAYECTORY HUD (When a taxi is selected in Taxis & Motos)
         ========================================================================= */}
      {activeTrackingTaxi && trajectoryInfo && (
        <div
          onMouseEnter={handleCardMouseEnter}
          onMouseLeave={handleCardMouseLeave}
          className={`absolute top-16 sm:top-18 left-3 right-3 sm:left-4 sm:right-auto sm:w-[380px] z-[45] transition-all duration-500 ease-in-out ${
            areCardsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-3 pointer-events-none'
          }`}
        >
          <div className="uppa-glass-ios uppa-card-enter p-4 rounded-2xl border-[#B7F36B]/70 relative overflow-hidden">
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] animate-ping shrink-0" />
                <span className="text-xs font-black text-[#B7F36B] uppercase tracking-wider font-mono">
                  Trayectoria en Vivo
                </span>
              </div>
              {onClearTrackingTaxi && (
                <button
                  onClick={onClearTrackingTaxi}
                  className="w-8 h-8 rounded-lg bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  title="Cerrar seguimiento de conductor"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="pt-3 space-y-3">
              <div className="p-3.5 rounded-xl bg-[#101114] border border-white/10 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-[#9299A5] font-mono uppercase tracking-wider font-bold">
                    Tiempo estimado de llegada
                  </div>
                  <div className="text-2xl font-black text-white font-display flex items-baseline gap-1.5 mt-0.5">
                    <span>{trajectoryInfo.etaMinutes} min</span>
                    <span className="text-xs font-mono text-[#B7F36B] font-bold">
                      ({trajectoryInfo.distKm} km)
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-md bg-[#B7F36B] text-[#101114] text-[10px] font-mono font-black">
                    ~35 km/h
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-[#101114]/65 border border-white/15 px-3 py-1.5 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold">
                  <span className="text-[#B7F36B]">Vehículo acercándose</span>
                  <span className="text-[#FFF19A] font-mono">~{trajectoryInfo.etaMinutes} min</span>
                </div>
                <div className="relative h-5 flex items-center justify-between overflow-hidden px-1">
                  <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-[#FFF19A]/45" />
                  <div className="relative z-10 flex-1 pr-6 overflow-hidden">
                    <div className="w-full uppa-vehicle-approach-track">
                      <span className="text-sm leading-none inline-block" aria-hidden="true">
                        {activeTrackingTaxi.esFlete || activeTrackingTaxi.serviceType === 'flete'
                          ? '🚚'
                          : activeTrackingTaxi.bolsoDelivery || activeTrackingTaxi.serviceType === 'delivery'
                          ? '🛵'
                          : activeTrackingTaxi.vehicleType === 'moto'
                          ? '🛵'
                          : '🚗'}
                      </span>
                    </div>
                  </div>
                  <span className="relative z-10 text-sm leading-none shrink-0" aria-hidden="true">
                    📍
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 text-xs bg-[#101114]/70 p-3 rounded-xl border border-white/10">
                <div className="flex items-center gap-2 text-white">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] shrink-0" />
                  <span className="font-bold text-[#9299A5]">Punto A:</span>
                  <span className="text-white truncate font-bold">
                    {activeTrackingTaxi.driverName} ({activeTrackingTaxi.zone})
                  </span>
                </div>
                <div className="flex items-center gap-2 text-white">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FFF19A] shrink-0" />
                  <span className="font-bold text-[#9299A5]">Punto B:</span>
                  <span className="text-white truncate">
                    {userLocation?.address || 'Tu Ubicación'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <a
                  href={`https://wa.me/${activeTrackingTaxi.whatsapp}?text=${encodeURIComponent(
                    `Hola ${activeTrackingTaxi.driverName}! Te vi en el mapa de UPPA a ${trajectoryInfo.etaMinutes} min de mi ubicación (${trajectoryInfo.distKm} km). ¿Podés realizar el viaje?`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Contactar por WhatsApp"
                  className="flex-1 min-h-[44px] rounded-xl bg-[#B7F36B] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                >
                  <MessageCircle className="w-4 h-4 text-[#101114]" />
                  <span>Pedir por WhatsApp</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>

                {onClearTrackingTaxi && (
                  <button
                    onClick={onClearTrackingTaxi}
                    title="Cerrar ruta"
                    className="px-3.5 min-h-[44px] rounded-xl bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-xs font-bold text-white cursor-pointer"
                  >
                    Cerrar
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ACTIVE STOP TRAJECTORY HUD (Guía GPS Activa a Parada)
         ========================================================================= */}
      {stopTrajectoryInfo && (
        <div
          onMouseEnter={handleCardMouseEnter}
          onMouseLeave={handleCardMouseLeave}
          className={`absolute top-16 sm:top-18 left-3 right-3 sm:left-4 sm:right-auto sm:w-[390px] z-[45] transition-all duration-500 ease-in-out ${
            areCardsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-3 pointer-events-none'
          }`}
        >
          <div className="uppa-glass-ios uppa-card-enter p-4 rounded-2xl border-[#FFF19A]/70 relative overflow-hidden">
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#B7F36B] opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-[#B7F36B]"></span>
                </span>
                <span className="text-xs font-black text-[#FFF19A] uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-[#FFF19A]" />
                  <span>Guía GPS Activa · Hacia Parada</span>
                </span>
              </div>
              <button
                onClick={handleClearStopTrajectory}
                className="w-8 h-8 rounded-lg bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title="Finalizar guía GPS"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="pt-3 space-y-3">
              <div className="p-3.5 rounded-xl bg-[#101114] border border-white/10 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-[#9299A5] font-mono uppercase tracking-wider font-bold">
                    Distancia Restante
                  </div>
                  <div className="text-2xl font-black text-white font-display flex items-baseline gap-1.5 mt-0.5">
                    <span>
                      {stopTrajectoryInfo.distKm < 1
                        ? `${Math.round(stopTrajectoryInfo.distKm * 1000)} m`
                        : `${stopTrajectoryInfo.distKm} km`}
                    </span>
                  </div>
                </div>

                <div className="text-right space-y-1">
                  <div className="text-xs font-mono text-[#101114] font-black flex items-center justify-end gap-1.5 bg-[#B7F36B] px-2.5 py-0.5 rounded-md">
                    <span>🚶 ~{stopTrajectoryInfo.etaWalkMin} min</span>
                  </div>
                  <div className="text-[10.5px] font-mono text-[#FFF19A] flex items-center justify-end gap-1">
                    <span>🚌 En micro: ~{stopTrajectoryInfo.etaTransitMin} min</span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-xs bg-[#101114] p-3 rounded-xl border border-white/10">
                <div className="flex items-center gap-2 text-white">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FFF19A] shrink-0" />
                  <span className="font-bold text-[#9299A5] text-[11px]">Origen:</span>
                  <span className="text-white truncate font-medium">
                    {userLocation?.address || 'Tu Ubicación GPS Actual'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-white">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] shrink-0" />
                  <span className="font-bold text-[#B7F36B] text-[11px]">Destino:</span>
                  <span className="text-white font-bold truncate">
                    {stopTrajectoryInfo.stop.name} (Parada #{stopTrajectoryInfo.stop.sequence})
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => {
                    if (mapInstanceRef.current) {
                      mapInstanceRef.current.fitBounds(
                        [
                          [stopTrajectoryInfo.userLat, stopTrajectoryInfo.userLng],
                          [stopTrajectoryInfo.stop.lat, stopTrajectoryInfo.stop.lng],
                        ],
                        { padding: [70, 70], maxZoom: 16 }
                      );
                    }
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#FFF19A] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                  title="Centrar ruta"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Centrar</span>
                </button>

                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${stopTrajectoryInfo.stop.lat},${stopTrajectoryInfo.stop.lng}&travelmode=walking`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 rounded-xl bg-[#B7F36B] hover:brightness-95 border border-[#101114] text-xs font-black text-[#101114] flex items-center justify-center gap-1.5 shrink-0"
                  title="Abrir Google Maps"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#101114]" />
                  <span>GPS Externo</span>
                </a>

                <button
                  onClick={handleClearStopTrajectory}
                  className="px-3 min-h-[44px] rounded-xl bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-xs font-bold text-white cursor-pointer"
                  title="Finalizar guía"
                >
                  Finalizar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ACTIVE PASSENGER TRACKING HUD (Guía GPS Activa hacia el Pasajero)
         ========================================================================= */}
      {passengerTrajectoryInfo && (
        <div
          onMouseEnter={handleCardMouseEnter}
          onMouseLeave={handleCardMouseLeave}
          className={`absolute top-2 left-2 right-2 sm:top-2.5 sm:left-12 sm:right-auto sm:w-[315px] md:w-[370px] lg:w-[395px] z-[56] max-h-[calc(100%-78px)] overflow-y-auto overscroll-contain rounded-2xl transition-all duration-500 ease-in-out ${
            areCardsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-3 pointer-events-none'
          }`}
        >
          <div
            className={`uppa-glass-ios uppa-card-enter rounded-2xl border-[#B7F36B]/75 relative overflow-hidden ${
              isPassengerHudMinimized ? 'p-2.5' : 'p-2.5 sm:p-3.5'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 ${
                isPassengerHudMinimized ? '' : 'pb-2 border-b border-white/10'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#B7F36B] opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#B7F36B]"></span>
                </span>
                <div className="min-w-0">
                  <span className="text-[11px] sm:text-xs font-black text-[#B7F36B] uppercase tracking-wider font-mono flex items-center gap-1.5 truncate">
                    <Navigation className="w-3.5 h-3.5 text-[#B7F36B] shrink-0" />
                    <span className="truncate">Ubicación GPS del Pasajero Habilitada</span>
                  </span>
                  {isPassengerHudMinimized && (
                    <div className="text-[11px] font-bold text-white/90 truncate mt-0.5">
                      {passengerTrajectoryInfo.solicitud.nombrePasajero} ·{' '}
                      <span className="text-[#FFF19A] font-mono">
                        {passengerTrajectoryInfo.distKm < 1
                          ? `${Math.round(passengerTrajectoryInfo.distKm * 1000)} m`
                          : `${passengerTrajectoryInfo.distKm} km`}{' '}
                        (~{passengerTrajectoryInfo.etaDriveMin} min)
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPassengerHudMinimized((prev) => !prev)}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#101114] border border-white/15 hover:border-[#B7F36B] text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  title={isPassengerHudMinimized ? 'Expandir tarjeta GPS' : 'Minimizar tarjeta GPS'}
                  aria-label={isPassengerHudMinimized ? 'Expandir tarjeta GPS' : 'Minimizar tarjeta GPS'}
                >
                  {isPassengerHudMinimized ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronUp className="w-4 h-4" />
                  )}
                </button>
                {onClearTrackingPassenger && (
                  <button
                    type="button"
                    onClick={onClearTrackingPassenger}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    title="Cerrar"
                    aria-label="Cerrar seguimiento GPS"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {!isPassengerHudMinimized && (
              <div className="pt-2 sm:pt-2.5 space-y-2 sm:space-y-2.5">
                <div className="p-2.5 sm:p-3 rounded-xl bg-[#101114] border border-white/10 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[9.5px] sm:text-[10px] text-[#9299A5] font-mono uppercase tracking-wider font-bold">
                      Distancia al Pasajero
                    </div>
                    <div className="text-xl sm:text-2xl font-black text-white font-display flex items-baseline gap-1.5 mt-0.5 leading-none">
                      <span>
                        {passengerTrajectoryInfo.distKm < 1
                          ? `${Math.round(passengerTrajectoryInfo.distKm * 1000)} m`
                          : `${passengerTrajectoryInfo.distKm} km`}
                      </span>
                    </div>
                  </div>

                  <div className="text-right space-y-1 shrink-0">
                    <div className="text-[11px] sm:text-xs font-mono text-[#101114] font-black flex items-center justify-end gap-1.5 bg-[#FFF19A] px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-md">
                      <span>🚗 ~{passengerTrajectoryInfo.etaDriveMin} min</span>
                    </div>
                    <div className="text-[10px] font-mono text-[#B7F36B] flex items-center justify-end gap-1">
                      <span>Ruta óptima trazada</span>
                    </div>
                  </div>
                </div>

                {(() => {
                  const isHudViajanteTarget = Boolean(
                    passengerTrajectoryInfo.solicitud.viajeCompartido &&
                      passengerTrajectoryInfo.solicitud.viajanteId &&
                      passengerTrajectoryInfo.solicitud.pasajeroSubioVehiculo
                  );
                  const targetWaPhone = isHudViajanteTarget && passengerTrajectoryInfo.solicitud.viajanteTelefono
                    ? passengerTrajectoryInfo.solicitud.viajanteTelefono
                    : passengerTrajectoryInfo.solicitud.telefonoPasajero;
                  const targetWaText = isHudViajanteTarget
                    ? `¡Hola ${passengerTrajectoryInfo.solicitud.viajanteNombre || 'Viajante'}! Soy tu chofer de UPPA. El pasajero ya subió y voy en camino hacia ${passengerTrajectoryInfo.solicitud.viajanteOrigen || 'tu punto de espera'}.`
                    : `¡Hola ${passengerTrajectoryInfo.solicitud.nombrePasajero}! Soy tu chofer de UPPA. Voy en camino hacia ${passengerTrajectoryInfo.solicitud.origen}.`;

                  return (
                    <>
                      <div className="rounded-xl bg-[#101114]/65 border border-white/15 px-2.5 py-1 space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] font-bold">
                          <span className="text-[#B7F36B]">
                            {isHudViajanteTarget ? 'Acercándose al viajante' : 'Acercándose al pasajero'}
                          </span>
                          <span className="text-[#FFF19A] font-mono">~{passengerTrajectoryInfo.etaDriveMin} min</span>
                        </div>
                        <div className="relative h-4 sm:h-5 flex items-center justify-between overflow-hidden px-1">
                          <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-[#FFF19A]/45" />
                          <div className="relative z-10 flex-1 pr-6 overflow-hidden">
                            <div className="w-full uppa-vehicle-approach-track">
                              <span className="text-sm leading-none inline-block" aria-hidden="true">
                                {passengerTrajectoryInfo.solicitud.tipoVehiculoRequerido === 'moto' ? '🛵' : '🚗'}
                              </span>
                            </div>
                          </div>
                          <span className="relative z-10 text-sm leading-none shrink-0" aria-hidden="true">
                            📍
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs bg-[#101114]/70 p-2.5 rounded-xl border border-white/10">
                        <div className="flex items-center justify-between pb-1 mb-0.5 border-b border-white/10">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-[#202329] border border-white/15 text-white flex items-center justify-center font-bold text-xs shrink-0">
                              {isHudViajanteTarget ? '🤝' : '🧑'}
                            </span>
                            <span className="font-extrabold text-white text-xs truncate">
                              {isHudViajanteTarget
                                ? `Viajante: ${passengerTrajectoryInfo.solicitud.viajanteNombre || 'Viajante'}`
                                : passengerTrajectoryInfo.solicitud.nombrePasajero}
                            </span>
                          </div>
                          <span className="text-[9.5px] uppercase font-black text-[#101114] bg-[#B7F36B] px-2 py-0.5 rounded-md shrink-0">
                            {passengerTrajectoryInfo.solicitud.tipoVehiculoRequerido === 'moto' ? 'Moto Taxi' : 'Auto Taxi'}
                          </span>
                        </div>

                        {(() => {
                          const hudDniFlags = getVisibleDnisForSolicitud(passengerTrajectoryInfo.solicitud, {
                            isPasajero: false,
                            isAcceptedChofer: true,
                            isLinkedViajante: false,
                          });
                          if (!hudDniFlags.canShowAnyDni) return null;
                          return (
                            <div className="flex items-center gap-1.5 flex-wrap pb-1 border-b border-white/10">
                              {hudDniFlags.showPasajeroDni && passengerTrajectoryInfo.solicitud.pasajeroDni && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#202329] border border-[#B7F36B]/40 text-[10px] font-mono font-bold text-white">
                                  <ShieldCheck className="w-3 h-3 text-[#B7F36B] shrink-0" />
                                  <span>Pasajero DNI {formatDniDisplay(passengerTrajectoryInfo.solicitud.pasajeroDni)}</span>
                                </span>
                              )}
                              {hudDniFlags.showViajanteDni && passengerTrajectoryInfo.solicitud.viajanteDni && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#202329] border border-sky-400/40 text-[10px] font-mono font-bold text-sky-200">
                                  <ShieldCheck className="w-3 h-3 text-sky-300 shrink-0" />
                                  <span>Viajante DNI {formatDniDisplay(passengerTrajectoryInfo.solicitud.viajanteDni)}</span>
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        <div className="flex items-start gap-2 text-white">
                          <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#B7F36B] shrink-0 mt-1" />
                          <div className="min-w-0 flex-1">
                            <span className="text-[9.5px] sm:text-[10px] font-bold text-[#B7F36B] uppercase tracking-wider block">
                              {isHudViajanteTarget ? 'Punto de Espera Viajante:' : 'Punto de Encuentro:'}
                            </span>
                            <span className="text-white font-medium text-[11.5px] sm:text-xs block leading-tight">
                              {isHudViajanteTarget
                                ? passengerTrajectoryInfo.solicitud.viajanteOrigen || 'Ubicación del Viajante'
                                : passengerTrajectoryInfo.solicitud.origen}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-start gap-2 text-white pt-0.5">
                          <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#FFF19A] shrink-0 mt-1" />
                          <div className="min-w-0 flex-1">
                            <span className="text-[9.5px] sm:text-[10px] font-bold text-[#FFF19A] uppercase tracking-wider block">
                              Destino Final:
                            </span>
                            <span className="text-white font-medium text-[11.5px] sm:text-xs block leading-tight">
                              {passengerTrajectoryInfo.solicitud.destino}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 sm:gap-2 pt-0.5 flex-wrap">
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${passengerTrajectoryInfo.passengerLat},${passengerTrajectoryInfo.passengerLng}&travelmode=driving`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-xl bg-[#B7F36B] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-[11px] sm:text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                          title="Abrir Google Maps"
                        >
                          <Navigation className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#101114]" />
                          <span>Google Maps GPS</span>
                        </a>

                        {targetWaPhone && (
                          <a
                            href={`https://wa.me/${targetWaPhone}?text=${encodeURIComponent(targetWaText)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3 rounded-xl bg-[#FFF19A] hover:brightness-95 border border-[#101114] text-[#101114] font-black text-[11px] sm:text-xs flex items-center justify-center gap-1.5 transition-all"
                            title={isHudViajanteTarget ? 'WhatsApp viajante' : 'WhatsApp pasajero'}
                          >
                            <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            <span>WhatsApp</span>
                          </a>
                        )}

                  {Boolean(passengerTrajectoryInfo.solicitud.codigoValidado) &&
                    (onFinalizePassengerRide || onClearTrackingPassenger) && (() => {
                      const awaitingViajante = Boolean(
                        passengerTrajectoryInfo.solicitud.viajeCompartido &&
                          passengerTrajectoryInfo.solicitud.viajanteId &&
                          (!passengerTrajectoryInfo.solicitud.viajanteSubioVehiculo ||
                            (passengerTrajectoryInfo.solicitud.esEntreViajantes &&
                              !passengerTrajectoryInfo.solicitud.pasajeroSubioVehiculo))
                      );
                      return (
                        <button
                          type="button"
                          disabled={awaitingViajante}
                          onClick={() => {
                            if (awaitingViajante) return;
                            if (onFinalizePassengerRide) {
                              onFinalizePassengerRide(passengerTrajectoryInfo.solicitud.id);
                            } else {
                              onClearTrackingPassenger?.();
                            }
                          }}
                          className="px-3 sm:px-3.5 min-h-[38px] sm:min-h-[42px] rounded-xl uppa-cta-green disabled:opacity-50 disabled:cursor-not-allowed text-[11px] sm:text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                          title={
                            awaitingViajante
                              ? 'Programado: esperando que el Viajante presione SUBIR AL VEHICULO'
                              : 'Finalizar viaje y pasar automáticamente a DISPONIBLE'
                          }
                        >
                          <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{awaitingViajante ? 'Programado' : 'Finalizar'}</span>
                        </button>
                      );
                    })()}
                </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stop Inspector Bottom Drawer */}
      {!stopTrajectoryInfo && selectedStop && (
        <div
          onMouseEnter={handleCardMouseEnter}
          onMouseLeave={handleCardMouseLeave}
          className={`absolute bottom-36 lg:bottom-24 left-3 right-3 sm:right-auto sm:left-4 sm:w-92 z-[55] transition-all duration-500 ease-in-out ${
            areCardsVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 translate-y-4 pointer-events-none'
          }`}
        >
          <div className="p-4 rounded-2xl shadow-[5px_5px_0px_#101114] space-y-3 border-2 border-white/15 bg-[#202329]">
            <div className="h-1 rounded-full w-full bg-[#FFF19A]" />

            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#101114] border border-[#FFF19A]/60 flex items-center justify-center shrink-0 text-white font-bold text-sm mt-0.5">
                  🚏
                </div>
                <div>
                  <h4 className="text-xs font-black text-white leading-tight">
                    {selectedStop.stop.name}
                  </h4>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <span className="w-2 h-2 rounded-full shrink-0 bg-[#B7F36B]" />
                    <span className="text-[10px] text-[#9299A5] font-semibold">
                      {selectedStop.route.name}
                    </span>
                    <span className="text-[9.5px] font-mono text-[#101114] font-black bg-[#FFF19A] px-1.5 py-0.5 rounded">
                      Parada #{selectedStop.stop.sequence}
                    </span>
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedStop(null)}
                className="w-8 h-8 rounded-lg bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                title="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const uLat = userLocation?.lat || -34.195;
              const uLng = userLocation?.lng || -58.972;
              const dKm = getExactDistanceKm(uLat, uLng, selectedStop.stop.lat, selectedStop.stop.lng);
              const walkMin = Math.max(1, Math.round((dKm / 4.5) * 60));
              const distText = dKm < 1 ? `${Math.round(dKm * 1000)} m` : `${dKm.toFixed(1)} km`;

              return (
                <div className="grid grid-cols-3 gap-1.5 text-center bg-[#101114] p-2.5 rounded-xl border border-white/10">
                  <div className="space-y-0.5">
                    <div className="text-[9px] font-mono text-[#9299A5] uppercase">Distancia</div>
                    <div className="text-xs font-black text-white font-mono">{distText}</div>
                  </div>
                  <div className="space-y-0.5 border-x border-white/10">
                    <div className="text-[9px] font-mono text-[#9299A5] uppercase">Caminando</div>
                    <div className="text-xs font-black text-[#B7F36B] font-mono">~{walkMin} min</div>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[9px] font-mono text-[#9299A5] uppercase">Frecuencia</div>
                    <div className="text-xs font-black text-[#FFF19A] font-mono">c/{selectedStop.route.frequencyMinutes}m</div>
                  </div>
                </div>
              );
            })()}

            <div className="pt-0.5">
              <a
                href={`https://www.google.com/maps/dir/?api=1&${
                  userLocation ? `origin=${userLocation.lat},${userLocation.lng}&` : ''
                }destination=${selectedStop.stop.lat},${selectedStop.stop.lng}&travelmode=walking`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  handleCalculateStopTrajectory(selectedStop.stop, selectedStop.route);
                  setSelectedStop(null);
                }}
                className="w-full min-h-[44px] rounded-xl bg-[#B7F36B] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-xs flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                title="Abrir Google Maps"
              >
                <Navigation className="w-4 h-4 text-[#101114]" />
                <span className="tracking-tight text-xs uppercase font-black">IR · Iniciar Guía GPS</span>
                <ExternalLink className="w-3.5 h-3.5 text-[#101114]" />
              </a>
            </div>

            {onOpenPedirTransporte && (
              <button
                onClick={() => {
                  onOpenPedirTransporte();
                  setSelectedStop(null);
                }}
                title="Pedir Auto o Moto"
                className="w-full min-h-[44px] rounded-xl bg-[#FFF19A] hover:brightness-95 border border-[#101114] text-[#101114] font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Zap className="w-4 h-4 fill-[#101114] text-[#101114]" />
                <span>Pedir Transporte Alternativo en esta parada</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

