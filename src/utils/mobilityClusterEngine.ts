import {
  CorridorId,
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
  resolveListingServiceType,
  formatProvidersBreakdown,
} from '../types';
import { ColectoraTrafficStatus } from './colectoraTraffic';
import {
  getMessageTimestampMs,
  isRealChatMessage,
  isRealCommunityReport,
  isSolicitudExpired,
  isViajeProgramadoExpired,
} from '../services/realtimeFirebaseService';
import {
  formatWeatherClockHHMM,
  getLiveWeatherFlags,
  isLingeringRoadHazardText,
  isWeatherSnapshotFresh,
} from './weatherConsistency';
import {
  extractAnalyzableChatText,
  isStrictTransitDisruptionOrEventText,
} from './chatTextAnalysisGuard';

export const BANNER_EVENT_EXPOSURE_MS = 10 * 60 * 1000; // 10 minutos base para reportes de chat en Banner INFO 24/7
export const BANNER_VERIFIED_EVENT_RETENTION_MS = 60 * 60 * 1000; // 60 minutos para eventos publicados verificados o incidentes viales activos (hasta ser resueltos o desplazados)
export const GUIDE_ARCHIVE_RETENTION_MS = 2 * 60 * 60 * 1000; // 2 horas en Patrones Detectados · Guía 24/7

export type ClusterSourceType =
  | 'chat'
  | 'event'
  | 'note'
  | 'weather'
  | 'provider'
  | 'shared'
  | 'work';

export type TrafficLightColor = 'rojo' | 'amarillo' | 'verde';

export type HiddenPatternSeverity = 'critical' | 'alert' | 'guide' | 'opportunity';

export function getTrafficLightRank(color: TrafficLightColor): number {
  if (color === 'rojo') return 3;
  if (color === 'amarillo') return 2;
  return 1;
}

export interface SignalClusterGroup {
  id: string;
  zoneKey: string;
  zoneLabel: string;
  topicLabel: string;
  signalCount: number;
  sources: ClusterSourceType[];
  excerpts: string[];
  severity: HiddenPatternSeverity;
  semaforo: TrafficLightColor;
  latestTimestampMs: number;
}

export interface DetectedHiddenPattern {
  id: string;
  kind:
    | 'rain_shelter_pattern'
    | 'obstruction_cluster_pattern'
    | 'positive_recovery_pattern'
    | 'shared_work_cluster_pattern'
    | 'user_notes_pattern';
  severity: HiddenPatternSeverity;
  semaforo: TrafficLightColor;
  tag: string;
  headline: string;
  guidanceText: string;
  sources: ClusterSourceType[];
  clusterSize: number;
  timestampMs: number;
}

export interface PrioritizedBannerSignal {
  id: string;
  semaforo: TrafficLightColor;
  tag: string;
  text: string;
  zoneKey: string;
  zoneLabel: string;
  source: ClusterSourceType;
  timestampMs: number;
  isUserEvent: boolean;
  confirmations?: number;
  isVerified?: boolean;
  badgeText?: string;
  remainingBannerMinutes?: number;
  displacedEarlierCount?: number;
}

export interface ArchivedUrgencyItem {
  id: string;
  corridorId: CorridorId;
  semaforo: 'rojo' | 'amarillo';
  zoneKey: string;
  zoneLabel: string;
  source: ClusterSourceType;
  tag: string;
  text: string;
  originalTimestampMs: number;
  archiveReason: 'displaced_by_positive' | 'banner_exposure_ended';
  displacedByText?: string;
  displacedAtMs?: number;
  remainingGuideMinutes: number;
}

export interface RealSharedDestinationCluster {
  destination: string;
  count: number;
  sources: Array<'viajante' | 'pasajero'>;
}

export interface RealWorkDestinationCluster {
  empresaDestino: string;
  destino: string;
  count: number;
}

export interface MobilityClusterAnalysis {
  analyzedAtMs: number;
  topSemaforo: TrafficLightColor;
  totalAccumulatedSignals: number;
  realChatSignalsCount: number;
  realEventSignalsCount: number;
  activeUserEventsInBannerCount: number;
  realUserNotesCount: number;
  activeProvidersCount: number;
  activeAutoCount: number;
  activeMotoCount: number;
  activeDeliveryCount: number;
  activeFleteCount: number;
  availableAutoCount: number;
  availableMotoCount: number;
  availableDeliveryCount: number;
  availableFleteCount: number;
  sharedDestinationClusters: RealSharedDestinationCluster[];
  workDestinationClusters: RealWorkDestinationCluster[];
  realUserNotes: string[];
  displacedZones: string[];
  activeBannerSignals: PrioritizedBannerSignal[];
  archivedUrgencies2h: ArchivedUrgencyItem[];
  clusters: SignalClusterGroup[];
  hiddenPatterns: DetectedHiddenPattern[];
  reassuranceHeadline: string;
}

interface MobilitySignalAtom {
  id: string;
  source: ClusterSourceType;
  zoneKey: string;
  zoneLabel: string;
  topicKey:
    | 'obstruction'
    | 'delay'
    | 'weather_rain'
    | 'unit_issue'
    | 'shared_work'
    | 'user_note'
    | 'service_ok';
  topicLabel: string;
  text: string;
  tokens: Set<string>;
  semaforo: TrafficLightColor;
  isCritical: boolean;
  isPositive: boolean;
  isUserEvent: boolean;
  confirmations?: number;
  isVerified?: boolean;
  retainExtendedBanner?: boolean;
  timestampMs: number;
  eventTag?: string;
  displacedByPositive?: boolean;
  displacedByText?: string;
  displacedAtMs?: number;
}

interface StoredUrgencyRecord {
  id: string;
  corridorId: CorridorId;
  semaforo: 'rojo' | 'amarillo';
  zoneKey: string;
  zoneLabel: string;
  source: ClusterSourceType;
  tag: string;
  text: string;
  originalTimestampMs: number;
  displacedByPositive?: boolean;
  displacedByText?: string;
  displacedAtMs?: number;
}

const URGENCY_ARCHIVE_STORAGE_PREFIX = 'uppa_info247_urgency_archive_2h_v1_';

const ZONE_DEFINITIONS: Array<{ key: string; label: string; keywords: string[] }> = [
  {
    key: 'rotonda_colectora',
    label: "Rotonda McDonald's / Colectora",
    keywords: [
      'rotonda',
      'mcdonald',
      'macdonald',
      'colectora',
      'panamericana',
      'km 74',
      'km 75',
    ],
  },
  {
    key: 'campana_centro',
    label: 'Campana Centro / Plaza',
    keywords: ['campana', 'plaza', 'eduardo costa', 'rocca', 'mitre', 'municip', 'estacion campana'],
  },
  {
    key: 'tenaris_siderca',
    label: 'Zona Industrial / Tenaris',
    keywords: ['tenaris', 'siderca', 'dalmine', 'parque industrial', 'axion', 'pampa'],
  },
  {
    key: 'barrio_malvinas',
    label: 'B° Malvinas / Ruta 6',
    keywords: ['malvinas', 'ruta 6', 'las acacias', 'las campanas', 'lubo', 'otamendi'],
  },
  {
    key: 'zarate_centro',
    label: 'Zárate / Terminal / Lavalle',
    keywords: ['zarate', 'terminal', 'justo lima', 'lavalle', 'villa fox', 'antigua', '193'],
  },
  {
    key: 'escobar_corredor',
    label: 'Corredor Escobar / Ruta 9',
    keywords: ['escobar', 'maschwitz', 'garin', 'pacheco', 'tapia de cruz', 'bingo'],
  },
  {
    key: 'lujan_corredor',
    label: 'Corredor Luján / Cardales',
    keywords: ['lujan', 'cardales', 'open door'],
  },
  {
    key: 'once_caba',
    label: 'Corredor Once / 194',
    keywords: ['once', 'miserere', 'capital'],
  },
  {
    key: 'lima_corredor',
    label: 'Corredor Lima / Antártida Arg.',
    keywords: ['lima', 'las palmas', 'peaje lima', 'quilmes', 'isenbeck', 'tres arroyos', 'antartida argentina', 'favaloro', 'suipacha', 'marcos sastre'],
  },
];

const STOP_WORDS = new Set([
  'para',
  'como',
  'esta',
  'estan',
  'desde',
  'hasta',
  'hacia',
  'donde',
  'entre',
  'sobre',
  'pero',
  'porque',
  'tiene',
  'tengo',
  'vamos',
  'pueden',
  'puede',
  'ahora',
  'recien',
  'hace',
  'paso',
  'pasa',
  'todo',
  'toda',
  'todos',
  'muy',
  'con',
  'sin',
  'por',
  'una',
  'uno',
  'unos',
  'las',
  'los',
  'del',
  'que',
]);

function normalizeText(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeMeaningful(raw: string): Set<string> {
  const words = normalizeText(raw).split(' ');
  const set = new Set<string>();
  for (const w of words) {
    if (w.length >= 4 && !STOP_WORDS.has(w)) {
      set.add(w);
    }
  }
  return set;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  a.forEach((tok) => {
    if (b.has(tok)) intersection++;
  });
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function detectMobilityZone(
  rawText: string,
  fallbackZoneLabel: string
): { zoneKey: string; zoneLabel: string } {
  const norm = normalizeText(rawText);
  for (const z of ZONE_DEFINITIONS) {
    if (z.keywords.some((kw) => norm.includes(kw))) {
      return { zoneKey: z.key, zoneLabel: z.label };
    }
  }
  return {
    zoneKey: 'corredor_general',
    zoneLabel: fallbackZoneLabel,
  };
}

function getEventTimestampMs(ev: Partial<MapEvent>, fallbackNow: number): number {
  if (typeof ev.createdAtMs === 'number' && Number.isFinite(ev.createdAtMs)) {
    return ev.createdAtMs;
  }
  if (typeof ev.reportedAt === 'number' && Number.isFinite(ev.reportedAt)) {
    return ev.reportedAt;
  }
  return fallbackNow;
}

function getEventBadgeTag(ev: MapEvent, semaforo: TrafficLightColor): string {
  if (semaforo === 'verde') return 'BUENA CIRCULACIÓN';
  const norm = normalizeText([ev.title, ev.description].filter(Boolean).join(' '));
  if (/\b(?:reten|retenes|operativo policial|control policial|gendarmeria|prefectura|alcoholemia)\b/.test(norm)) {
    return semaforo === 'rojo' ? 'URGENTE · RETÉN' : 'ATENCIÓN · RETÉN POLICIAL';
  }
  switch (ev.type) {
    case 'corte':
      return 'URGENTE · CORTE';
    case 'accident':
      return 'URGENTE · ACCIDENTE';
    case 'inundacion':
      return 'URGENTE · INUNDACIÓN';
    case 'breakdown':
      return 'URGENTE · AVERÍA';
    case 'danger':
      return 'URGENTE · PELIGRO';
    case 'traffic':
      return semaforo === 'rojo' ? 'URGENTE · CONGESTIÓN' : 'ATENCIÓN · TRÁNSITO';
    case 'late':
      return 'ATENCIÓN · RETRASO';
    case 'control':
      return 'ATENCIÓN · RETÉN / CONTROL';
    case 'missed':
      return 'ATENCIÓN · NO PARÓ';
    default:
      return semaforo === 'rojo' ? 'URGENTE · EVENTO' : 'ATENCIÓN · EVENTO';
  }
}

export function classifyTopicAndSemiotics(
  normText: string,
  eventType?: MapEvent['type']
): {
  topicKey: MobilitySignalAtom['topicKey'];
  topicLabel: string;
  semaforo: TrafficLightColor;
  isCritical: boolean;
  isPositive: boolean;
} {
  // 1. Señales explícitas positivas / normalización / buena circulación (VERDE)
  const hasExplicitPositive =
    eventType === 'moving' ||
    /\b(?:transito fluido|fluido y constante|circulacion constante|buena circulacion|circula constante|circula bien|circula normal|todo normal|servicio normal|sin demoras?|sin inconvenientes|ya circula|ya paso|normalizado|despejado|despejada|a horario|puntual|avanza bien|libre|anda bien la sube|funciona la sube|ya anda la sube|levantaron el corte|levantaron el paro)\b/.test(
      normText
    );

  // Evitar falsos positivos si el mensaje dice "no circula" o "todavia cortado"
  const hasBlockingNegation =
    /\b(?:no circula|sin servicio|sigue cortad|todavia cortad|no avanza|no paso|no pasa|imposible pasar)\b/.test(
      normText
    );

  if (hasExplicitPositive && !hasBlockingNegation) {
    return {
      topicKey: 'service_ok',
      topicLabel: 'Normalidad / Circulación fluida',
      semaforo: 'verde',
      isCritical: false,
      isPositive: true,
    };
  }

  // 2. Crisis / Peligro / Crítico (ROJO)
  if (
    eventType === 'corte' ||
    eventType === 'inundacion' ||
    eventType === 'accident' ||
    eventType === 'danger' ||
    /\b(?:corte|cortad|bloquead|inundad|anegad|choque|accidente|siniestro|piquete|paro general|hay paro|sin servicio|suspendid|interrup|interrumpid|fuerza mayor|incendio|arbol(?:es)? caid\w*|poste(?:s)? caid\w*|cable(?:s)? caid\w*|derrumbe|socavon|corte de luz|apagon|emergencia|peligro|auxilio|imposible pasar|colaps|transito detenido)\b/.test(
      normText
    )
  ) {
    return {
      topicKey: 'obstruction',
      topicLabel: 'Corte / Peligro / Obstrucción crítica',
      semaforo: 'rojo',
      isCritical: true,
      isPositive: false,
    };
  }

  if (
    eventType === 'breakdown' ||
    /\b(?:averiad|danad|descompuest|roto|tirado|varado|pincho|falla mecanica|humo|fuego|no arranca|sube no anda|sin sistema)\b/.test(
      normText
    )
  ) {
    return {
      topicKey: 'unit_issue',
      topicLabel: 'Avería o falla crítica',
      semaforo: 'rojo',
      isCritical: true,
      isPositive: false,
    };
  }

  // Pedidos/frases críticas del chat indicando que no pasa o está severamente afectado
  if (
    /\b(?:no paso|no pasa|paso de largo|no frena|congestion severa|transito severo|muy congestionada|super trabad|totalmente trabad)\b/.test(
      normText
    )
  ) {
    return {
      topicKey: 'delay',
      topicLabel: 'Interrupción o congestión crítica',
      semaforo: 'rojo',
      isCritical: true,
      isPositive: false,
    };
  }

  // Lluvia / tormenta reportada por usuarios
  if (
    /\b(?:tormenta electrica|diluvio|temporal|granizo|inundando|llueve fuerte|lluvia fuerte)\b/.test(
      normText
    )
  ) {
    return {
      topicKey: 'weather_rain',
      topicLabel: 'Tormenta o lluvia intensa reportada',
      semaforo: 'rojo',
      isCritical: true,
      isPositive: false,
    };
  }

  if (/\b(?:lluvia|llueve|tormenta|chaparron|agua|llovizna|paraguas)\b/.test(normText)) {
    return {
      topicKey: 'weather_rain',
      topicLabel: 'Condición de lluvia / resguardo',
      semaforo: 'amarillo',
      isCritical: false,
      isPositive: false,
    };
  }

  // 3. Precaución / Atención (AMARILLO)
  if (
    eventType === 'traffic' ||
    eventType === 'late' ||
    eventType === 'missed' ||
    eventType === 'control' ||
    /\b(?:demora|atraso|retraso|lento|trancado|congestion|cola larga|tardando|hace rato esperando|sigo esperando|reten|retenes|control policial|operativo policial|gendarmeria|prefectura|alcoholemia|desvio|barrera|paso a nivel|obra|calzada reducida|semaforo roto|manifestacion|protesta|viento fuerte|niebla|neblina|inconveniente|percance)\b/.test(
      normText
    )
  ) {
    const isSevereDelay = /\b(?:severa|severo|colaps|atrasadisimo|demoradisimo)\b/.test(normText);
    const isPoliceCheckpoint = /\b(?:reten|retenes|control policial|operativo policial|gendarmeria|prefectura|alcoholemia)\b/.test(
      normText
    );
    return {
      topicKey: 'delay',
      topicLabel: isSevereDelay
        ? 'Congestión crítica de circulación'
        : isPoliceCheckpoint
        ? 'Retén o control policial reportado'
        : 'Precaución: tránsito denso o retraso',
      semaforo: isSevereDelay ? 'rojo' : 'amarillo',
      isCritical: isSevereDelay,
      isPositive: false,
    };
  }

  return {
    topicKey: 'user_note',
    topicLabel: 'Observación comunitaria',
    semaforo: 'amarillo',
    isCritical: false,
    isPositive: false,
  };
}

function isLikelySimulatedOrDummyText(raw?: string | null): boolean {
  const norm = normalizeText(raw);
  if (!norm) return true;
  if (
    norm.includes('mock') ||
    norm.includes('demo') ||
    norm.includes('simulado') ||
    norm.includes('prueba test') ||
    norm === 'test' ||
    norm === 'asdf'
  ) {
    return true;
  }
  return false;
}

function sanitizeNoteOrExcerpt(raw?: string | null, maxLen = 104): string {
  const cleaned = String(raw || '')
    .replace(/^📍\s*\[UBICACIÓN COLECTIVO AHORA\]\s*/i, '')
    .replace(/^📢\s*\[EVENTO EN VIVO\]\s*/i, '')
    .replace(/^🚨\s*\[ALERTA OFICIAL UPPA\]\s*/i, '')
    .replace(/\b(?:\+?54\s*9?\s*)?\d{8,13}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length <= maxLen ? cleaned : `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function readStoredArchiveRecords(corridorId: CorridorId, nowTs: number): StoredUrgencyRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(`${URGENCY_ARCHIVE_STORAGE_PREFIX}${corridorId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredUrgencyRecord =>
        Boolean(item && typeof item.id === 'string' && typeof item.originalTimestampMs === 'number') &&
        nowTs - item.originalTimestampMs <= GUIDE_ARCHIVE_RETENTION_MS &&
        item.originalTimestampMs <= nowTs + 60000
    );
  } catch {
    return [];
  }
}

function writeStoredArchiveRecords(corridorId: CorridorId, records: StoredUrgencyRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      `${URGENCY_ARCHIVE_STORAGE_PREFIX}${corridorId}`,
      JSON.stringify(records.slice(0, 30))
    );
  } catch {
    // Ignore storage quota errors safely
  }
}

/**
 * Motor Semiótico y de Prioridades Multi-Fuente (100% Datos Fidedignos de Plataforma):
 * 1. Ventana de exposición de eventos en Banner INFO 24/7 = 10 minutos exactos.
 * 2. Retención de urgencias pasadas o desplazadas en "Patrones Detectados · Guía 24/7" = 2 horas.
 * 3. Desplazamiento por noticia positiva: si en la misma zona surge una novedad positiva posterior
 *    (ej. Rotonda McDonald's con tránsito fluido y constante), desplaza la urgencia previa fuera del
 *    banner principal, eleva la noticia verde y conserva la urgencia previa 2 horas en la guía.
 * 4. Semáforo de información: Rojo (Crítico/Peligro/Crisis), Amarillo (Precaución/Atención), Verde (Normalidad/Buenas noticias).
 */
export function analyzeMobilityClusters(params: {
  corridorId: CorridorId;
  corridorTitle: string;
  chatMessages: MensajeChatFirestore[];
  activeEvents: MapEvent[];
  viajesProgramados: ViajeProgramadoFirestore[];
  activeRequests: SolicitudTransporteFirestore[];
  availableTaxis: TaxiListing[];
  rotondaStatus: ColectoraTrafficStatus;
  weather: GpsWeatherData | null;
  nowTs?: number;
}): MobilityClusterAnalysis {
  const nowTs = params.nowTs || Date.now();

  // 1. Filtrado estricto de datos fidedignos dentro de la ventana histórica de 2 horas (Guía 24/7)
  //    SOLO texto escrito real (nunca fotos/imágenes ni placeholders) relacionado a eventos, accidentes, retrasos o fuerza mayor.
  const validChats = (params.chatMessages || [])
    .filter((m) => isRealChatMessage(m))
    .map((m) => {
      const analyzableText = extractAnalyzableChatText(m);
      return {
        msg: analyzableText ? { ...m, texto: analyzableText } : m,
        analyzableText,
        ts: getMessageTimestampMs(m.enviadoEn),
      };
    })
    .filter(
      ({ analyzableText, ts }) =>
        Boolean(analyzableText) &&
        !isLikelySimulatedOrDummyText(analyzableText) &&
        nowTs - ts <= GUIDE_ARCHIVE_RETENTION_MS &&
        isStrictTransitDisruptionOrEventText(analyzableText)
    );

  // Todos los eventos comunitarios reales de las últimas 2 hs (excluye puntos GPS 'bus_location' y resueltos/ocultos)
  const validEvents = (params.activeEvents || []).filter((ev) => {
    if (!isRealCommunityReport(ev)) return false;
    if (ev.type === 'bus_location') return false;
    if (ev.estado === 'resuelto' || ev.estado === 'oculto') return false;
    if (isLikelySimulatedOrDummyText(ev.title)) return false;
    const evTs = getEventTimestampMs(ev, nowTs);
    return nowTs - evTs <= GUIDE_ARCHIVE_RETENTION_MS;
  });

  const validActiveViajes = (params.viajesProgramados || []).filter(
    (vp) =>
      vp.estado === 'activo' &&
      !vp.solicitudVinculadaId &&
      !isViajeProgramadoExpired(vp, nowTs) &&
      !isLikelySimulatedOrDummyText(vp.destino)
  );

  const validPendingRequests = (params.activeRequests || []).filter(
    (sol) =>
      sol.estado === 'pendiente' &&
      !isSolicitudExpired(sol, nowTs) &&
      !isLikelySimulatedOrDummyText(sol.destino)
  );

  const activeProviders = (params.availableTaxis || []).filter(
    (t) =>
      t.status === 'active' &&
      (!t.endsAt || t.endsAt > nowTs) &&
      t.disponibilidad !== 'en_pausa' &&
      t.isOnline !== false
  );
  const availableProviders = activeProviders.filter((t) => t.disponibilidad !== 'ocupado');

  const activeAutoCount = activeProviders.filter(
    (t) => resolveListingServiceType(t) === 'auto'
  ).length;
  const activeMotoCount = activeProviders.filter(
    (t) => resolveListingServiceType(t) === 'moto'
  ).length;
  const activeDeliveryCount = activeProviders.filter(
    (t) => resolveListingServiceType(t) === 'delivery'
  ).length;
  const activeFleteCount = activeProviders.filter(
    (t) => resolveListingServiceType(t) === 'flete'
  ).length;
  const availableAutoCount = availableProviders.filter(
    (t) => resolveListingServiceType(t) === 'auto'
  ).length;
  const availableMotoCount = availableProviders.filter(
    (t) => resolveListingServiceType(t) === 'moto'
  ).length;
  const availableDeliveryCount = availableProviders.filter(
    (t) => resolveListingServiceType(t) === 'delivery'
  ).length;
  const availableFleteCount = availableProviders.filter(
    (t) => resolveListingServiceType(t) === 'flete'
  ).length;

  // 2. Construir átomos de señal con clasificación semiótica + zona
  const atoms: MobilitySignalAtom[] = [];

  for (const { msg, ts } of validChats) {
    const rawStr = extractAnalyzableChatText(msg);
    if (!rawStr || rawStr.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]')) continue;
    const isPublishedEventEcho = rawStr.startsWith('📢 [EVENTO EN VIVO]');
    const cleanText = sanitizeNoteOrExcerpt(rawStr, 110);
    if (!cleanText) continue;
    const zone = detectMobilityZone(cleanText, params.corridorTitle);
    const topic = classifyTopicAndSemiotics(normalizeText(cleanText));
    // Excluir cualquier nota genérica que no corresponda a incidente, retraso, fuerza mayor, clima severo o normalización
    if (!isPublishedEventEcho && topic.topicKey === 'user_note') continue;
    const isRetenChat = /\b(?:reten|retenes|operativo policial|control policial|gendarmeria|prefectura|alcoholemia)\b/.test(
      normalizeText(cleanText)
    );
    const isDelayChat = /\b(?:retraso|atraso|demora)\b/.test(normalizeText(cleanText));
    atoms.push({
      id: `chat_${msg.id}`,
      source: isPublishedEventEcho ? 'event' : 'chat',
      zoneKey: zone.zoneKey,
      zoneLabel: zone.zoneLabel,
      topicKey: topic.topicKey,
      topicLabel: topic.topicLabel,
      text: cleanText,
      tokens: tokenizeMeaningful(cleanText),
      semaforo: topic.semaforo,
      isCritical: topic.isCritical,
      isPositive: topic.isPositive,
      isUserEvent: isPublishedEventEcho,
      timestampMs: ts,
      eventTag: isPublishedEventEcho
        ? topic.semaforo === 'rojo'
          ? 'URGENTE · EVENTO'
          : topic.semaforo === 'verde'
          ? 'BUENA CIRCULACIÓN'
          : isRetenChat
          ? 'ATENCIÓN · RETÉN POLICIAL'
          : isDelayChat
          ? 'ATENCIÓN · RETRASO'
          : 'ATENCIÓN · EVENTO'
        : topic.semaforo === 'rojo'
        ? 'URGENTE · CHAT'
        : topic.semaforo === 'verde'
        ? 'BUENAS NOTICIAS · CHAT'
        : isRetenChat
        ? 'ATENCIÓN · RETÉN (CHAT)'
        : isDelayChat
        ? 'ATENCIÓN · RETRASO (CHAT)'
        : 'ATENCIÓN · CHAT',
    });
  }

  for (const ev of validEvents) {
    const combinedText = [ev.title, ev.streetAddress, ev.description].filter(Boolean).join(' · ');
    const cleanText = sanitizeNoteOrExcerpt(combinedText, 110);
    if (!cleanText) continue;
    const zone = detectMobilityZone(cleanText, ev.streetAddress || params.corridorTitle);
    const topic = classifyTopicAndSemiotics(normalizeText(cleanText), ev.type);
    const evTs = getEventTimestampMs(ev, nowTs);
    const confirmationsCount = typeof ev.confirmations === 'number' ? ev.confirmations : 0;
    const isVerifiedEvent = Boolean(ev.isVerified || confirmationsCount >= 1);
    const isExtendedIncidentType =
      ev.type === 'control' ||
      ev.type === 'late' ||
      ev.type === 'corte' ||
      ev.type === 'accident' ||
      ev.type === 'inundacion' ||
      ev.type === 'breakdown' ||
      ev.type === 'danger';
    atoms.push({
      id: `ev_${ev.id}`,
      source: 'event',
      zoneKey: zone.zoneKey,
      zoneLabel: zone.zoneLabel,
      topicKey: topic.topicKey,
      topicLabel: topic.topicLabel,
      text: cleanText,
      tokens: tokenizeMeaningful(cleanText),
      semaforo: topic.semaforo,
      isCritical: topic.isCritical,
      isPositive: topic.isPositive,
      isUserEvent: true,
      confirmations: confirmationsCount,
      isVerified: isVerifiedEvent,
      retainExtendedBanner: Boolean(isVerifiedEvent || isExtendedIncidentType),
      timestampMs: evTs,
      eventTag: getEventBadgeTag(ev, topic.semaforo),
    });
  }

  // Notas reales de usuarios (sin datos personales) desde Viajes Programados y descripciones detalladas de Eventos
  const realUserNotesSet = new Set<string>();
  const realUserNotes: string[] = [];

  for (const vp of validActiveViajes) {
    const rawNota = (vp.notas || '').trim();
    if (!rawNota || isLikelySimulatedOrDummyText(rawNota)) continue;
    const cleanNota = sanitizeNoteOrExcerpt(rawNota, 96);
    if (!cleanNota) continue;
    const key = cleanNota.toLowerCase();
    if (!realUserNotesSet.has(key)) {
      realUserNotesSet.add(key);
      realUserNotes.push(cleanNota);
    }
    const zone = detectMobilityZone(`${vp.destino} ${cleanNota}`, vp.destino || params.corridorTitle);
    const topic = classifyTopicAndSemiotics(normalizeText(cleanNota));
    atoms.push({
      id: `note_vp_${vp.id}`,
      source: 'note',
      zoneKey: zone.zoneKey,
      zoneLabel: zone.zoneLabel,
      topicKey: topic.topicKey === 'service_ok' ? 'user_note' : topic.topicKey,
      topicLabel: topic.topicLabel,
      text: cleanNota,
      tokens: tokenizeMeaningful(cleanNota),
      semaforo: topic.semaforo === 'rojo' ? 'rojo' : 'amarillo',
      isCritical: topic.isCritical,
      isPositive: false,
      isUserEvent: false,
      timestampMs:
        typeof vp.actualizadoEn === 'number'
          ? vp.actualizadoEn
          : typeof vp.creadoEn === 'number'
          ? vp.creadoEn
          : nowTs,
      eventTag: 'NOTA USUARIO',
    });
  }

  for (const ev of validEvents) {
    const desc = (ev.description || '').trim();
    if (
      desc &&
      desc.toLowerCase() !== (ev.title || '').trim().toLowerCase() &&
      !isLikelySimulatedOrDummyText(desc)
    ) {
      const cleanDesc = sanitizeNoteOrExcerpt(desc, 96);
      if (cleanDesc && !realUserNotesSet.has(cleanDesc.toLowerCase())) {
        realUserNotesSet.add(cleanDesc.toLowerCase());
        realUserNotes.push(cleanDesc);
      }
    }
  }

  // 3. Regla de Desplazamiento por Noticia Positiva en la misma zona
  //    Si surge un reporte positivo posterior en el mismo lugar (ej. Rotonda McDonald's tránsito fluido),
  //    desplaza las urgencias anteriores de esa zona fuera del banner activo y las manda al historial de 2 hs.
  const latestPositiveByZone = new Map<string, MobilitySignalAtom>();
  for (const atom of atoms) {
    if (atom.isPositive && (atom.source === 'chat' || atom.source === 'event')) {
      const prev = latestPositiveByZone.get(atom.zoneKey);
      if (!prev || atom.timestampMs > prev.timestampMs) {
        latestPositiveByZone.set(atom.zoneKey, atom);
      }
    }
  }

  const displacedZonesSet = new Set<string>();
  const displacedCountByZone = new Map<string, number>();

  for (const atom of atoms) {
    if (atom.isPositive) continue;
    if (atom.semaforo === 'rojo' || atom.semaforo === 'amarillo') {
      const posAtom = latestPositiveByZone.get(atom.zoneKey);
      if (posAtom && posAtom.timestampMs > atom.timestampMs) {
        atom.displacedByPositive = true;
        atom.displacedByText = posAtom.text;
        atom.displacedAtMs = posAtom.timestampMs;
        displacedZonesSet.add(atom.zoneKey);
        displacedCountByZone.set(atom.zoneKey, (displacedCountByZone.get(atom.zoneKey) || 0) + 1);
      }
    }
  }

  // También sincronizar archivo persistente de 2 horas para que urgencias del chat (TTL 20m) desplazadas
  // no se pierdan y permanezcan visibles durante las 2 horas completas en "Patrones Detectados · Guía 24/7"
  const storedRecords = readStoredArchiveRecords(params.corridorId, nowTs);
  const recordMap = new Map<string, StoredUrgencyRecord>();
  for (const r of storedRecords) {
    recordMap.set(r.id, r);
  }

  for (const atom of atoms) {
    if (atom.semaforo === 'rojo' || atom.semaforo === 'amarillo') {
      if (atom.source === 'chat' || atom.source === 'event') {
        const existing = recordMap.get(atom.id);
        recordMap.set(atom.id, {
          id: atom.id,
          corridorId: params.corridorId,
          semaforo: atom.semaforo,
          zoneKey: atom.zoneKey,
          zoneLabel: atom.zoneLabel,
          source: atom.source,
          tag: atom.eventTag || (atom.semaforo === 'rojo' ? 'URGENTE' : 'ATENCIÓN'),
          text: atom.text,
          originalTimestampMs: atom.timestampMs,
          displacedByPositive: atom.displacedByPositive || existing?.displacedByPositive,
          displacedByText: atom.displacedByText || existing?.displacedByText,
          displacedAtMs: atom.displacedAtMs || existing?.displacedAtMs,
        });
      }
    }
  }

  // Aplicar también desplazamiento positivo a registros ya guardados en el archivo 2h
  const archivedUrgencies2h: ArchivedUrgencyItem[] = [];
  const nextStoredRecords: StoredUrgencyRecord[] = [];

  for (const rec of recordMap.values()) {
    const ageMs = Math.max(0, nowTs - rec.originalTimestampMs);
    if (ageMs > GUIDE_ARCHIVE_RETENTION_MS) continue;

    const posAtom = latestPositiveByZone.get(rec.zoneKey);
    if (posAtom && posAtom.timestampMs > rec.originalTimestampMs) {
      rec.displacedByPositive = true;
      rec.displacedByText = posAtom.text;
      rec.displacedAtMs = posAtom.timestampMs;
      displacedZonesSet.add(rec.zoneKey);
    }

    nextStoredRecords.push(rec);

    const isExposureEnded = ageMs > BANNER_EVENT_EXPOSURE_MS;
    if (rec.displacedByPositive || isExposureEnded) {
      const remainingGuideMinutes = Math.max(
        1,
        Math.ceil((GUIDE_ARCHIVE_RETENTION_MS - ageMs) / 60000)
      );
      archivedUrgencies2h.push({
        id: rec.id,
        corridorId: rec.corridorId,
        semaforo: rec.semaforo,
        zoneKey: rec.zoneKey,
        zoneLabel: rec.zoneLabel,
        source: rec.source,
        tag: rec.tag,
        text: rec.text,
        originalTimestampMs: rec.originalTimestampMs,
        archiveReason: rec.displacedByPositive
          ? 'displaced_by_positive'
          : 'banner_exposure_ended',
        displacedByText: rec.displacedByText,
        displacedAtMs: rec.displacedAtMs,
        remainingGuideMinutes,
      });
    }
  }

  nextStoredRecords.sort((a, b) => b.originalTimestampMs - a.originalTimestampMs);
  writeStoredArchiveRecords(params.corridorId, nextStoredRecords);
  archivedUrgencies2h.sort((a, b) => b.originalTimestampMs - a.originalTimestampMs);

  // 4. Clustering sobre señales NO desplazadas para Patrones Activos
  const activeAtoms = atoms.filter((a) => !a.displacedByPositive);

  const clusterBuckets: Array<{
    zoneKey: string;
    zoneLabel: string;
    topicKey: MobilitySignalAtom['topicKey'];
    topicLabel: string;
    atoms: MobilitySignalAtom[];
    tokenUnion: Set<string>;
  }> = [];

  for (const atom of activeAtoms) {
    let matchedBucket = clusterBuckets.find(
      (b) =>
        b.zoneKey === atom.zoneKey &&
        (b.topicKey === atom.topicKey ||
          ((b.topicKey === 'obstruction' || b.topicKey === 'delay') &&
            (atom.topicKey === 'obstruction' || atom.topicKey === 'delay')) ||
          jaccardSimilarity(b.tokenUnion, atom.tokens) >= 0.24)
    );

    if (!matchedBucket) {
      matchedBucket = {
        zoneKey: atom.zoneKey,
        zoneLabel: atom.zoneLabel,
        topicKey: atom.topicKey,
        topicLabel: atom.topicLabel,
        atoms: [],
        tokenUnion: new Set<string>(),
      };
      clusterBuckets.push(matchedBucket);
    }

    matchedBucket.atoms.push(atom);
    atom.tokens.forEach((t) => matchedBucket!.tokenUnion.add(t));
  }

  const clusters: SignalClusterGroup[] = clusterBuckets
    .map((b, idx) => {
      const sources = Array.from(new Set(b.atoms.map((a) => a.source)));
      const hasRojo = b.atoms.some((a) => a.semaforo === 'rojo');
      const hasAmarillo = b.atoms.some((a) => a.semaforo === 'amarillo');
      const semaforo: TrafficLightColor = hasRojo ? 'rojo' : hasAmarillo ? 'amarillo' : 'verde';
      const severity: HiddenPatternSeverity =
        semaforo === 'rojo' ? 'critical' : semaforo === 'amarillo' ? 'alert' : 'guide';
      const excerpts = Array.from(new Set(b.atoms.map((a) => a.text))).slice(0, 2);
      const latestTimestampMs = Math.max(...b.atoms.map((a) => a.timestampMs));

      return {
        id: `cluster_${b.zoneKey}_${b.topicKey}_${idx}`,
        zoneKey: b.zoneKey,
        zoneLabel: b.zoneLabel,
        topicLabel: b.topicLabel,
        signalCount: b.atoms.length,
        sources,
        excerpts,
        severity,
        semaforo,
        latestTimestampMs,
      };
    })
    .sort((a, b) => {
      const rankDiff = getTrafficLightRank(b.semaforo) - getTrafficLightRank(a.semaforo);
      if (rankDiff !== 0) return rankDiff;
      return b.latestTimestampMs - a.latestTimestampMs;
    });

  // 5. Clustering de Destinos Reales (Viaje Compartido y Viajes Laborales, estrictamente sin PII)
  const sharedBucketMap = new Map<
    string,
    { destination: string; count: number; sources: Set<'viajante' | 'pasajero'>; latestTs: number }
  >();
  const workBucketMap = new Map<
    string,
    { empresaDestino: string; destino: string; count: number; latestTs: number }
  >();

  for (const vp of validActiveViajes) {
    const vpTs =
      typeof vp.actualizadoEn === 'number'
        ? vp.actualizadoEn
        : typeof vp.creadoEn === 'number'
        ? vp.creadoEn
        : nowTs;
    if (vp.viajeCompartido !== false && vp.destino?.trim()) {
      const destClean = vp.destino.replace(/\s+/g, ' ').trim().slice(0, 72);
      const key = normalizeText(destClean);
      if (key) {
        const entry = sharedBucketMap.get(key) || {
          destination: destClean,
          count: 0,
          sources: new Set<'viajante' | 'pasajero'>(),
          latestTs: vpTs,
        };
        entry.count++;
        entry.sources.add('viajante');
        entry.latestTs = Math.max(entry.latestTs, vpTs);
        sharedBucketMap.set(key, entry);
      }
    }
    if (vp.viajeLaboral || vp.empresaDestino) {
      const emp = (vp.empresaDestino || '').replace(/\s+/g, ' ').trim().slice(0, 64);
      const dest = (vp.destino || '').replace(/\s+/g, ' ').trim().slice(0, 64);
      if (emp || dest) {
        const key = `${normalizeText(emp)}::${normalizeText(dest)}`;
        const entry = workBucketMap.get(key) || {
          empresaDestino: emp || dest,
          destino: dest || emp,
          count: 0,
          latestTs: vpTs,
        };
        entry.count++;
        entry.latestTs = Math.max(entry.latestTs, vpTs);
        workBucketMap.set(key, entry);
      }
    }
  }

  for (const sol of validPendingRequests) {
    const solTs =
      typeof sol.fechaSolicitud === 'number'
        ? sol.fechaSolicitud
        : typeof sol.actualizadoEn === 'number'
        ? sol.actualizadoEn
        : nowTs;
    if (sol.viajeCompartido && !sol.viajanteId && sol.destino?.trim()) {
      const destClean = sol.destino.replace(/\s+/g, ' ').trim().slice(0, 72);
      const key = normalizeText(destClean);
      if (key) {
        const entry = sharedBucketMap.get(key) || {
          destination: destClean,
          count: 0,
          sources: new Set<'viajante' | 'pasajero'>(),
          latestTs: solTs,
        };
        entry.count++;
        entry.sources.add('pasajero');
        entry.latestTs = Math.max(entry.latestTs, solTs);
        sharedBucketMap.set(key, entry);
      }
    }
    if (sol.viajeLaboral || sol.empresaDestino) {
      const emp = (sol.empresaDestino || '').replace(/\s+/g, ' ').trim().slice(0, 64);
      const dest = (sol.destino || '').replace(/\s+/g, ' ').trim().slice(0, 64);
      if (emp || dest) {
        const key = `${normalizeText(emp)}::${normalizeText(dest)}`;
        const entry = workBucketMap.get(key) || {
          empresaDestino: emp || dest,
          destino: dest || emp,
          count: 0,
          latestTs: solTs,
        };
        entry.count++;
        entry.latestTs = Math.max(entry.latestTs, solTs);
        workBucketMap.set(key, entry);
      }
    }
  }

  const sharedDestinationClusters: RealSharedDestinationCluster[] = Array.from(
    sharedBucketMap.values()
  )
    .map((v) => ({
      destination: v.destination,
      count: v.count,
      sources: Array.from(v.sources),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const workDestinationClusters: RealWorkDestinationCluster[] = Array.from(workBucketMap.values())
    .map((w) => ({
      empresaDestino: w.empresaDestino,
      destino: w.destino,
      count: w.count,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  // 6. Señales activas priorizadas para el Banner INFO 24/7
  //    Regla estricta: eventos publicados y reportes de chat sólo permanecen 10 minutos en el banner (BANNER_EVENT_EXPOSURE_MS).
  const activeBannerSignals: PrioritizedBannerSignal[] = [];

  // 6A. Eventos publicados (10 min base; hasta 60 min si son verificados o incidentes viales activos) y reportes de chat (10 min) no desplazados
  const freshWeatherFlags =
    params.weather && isWeatherSnapshotFresh(params.weather, nowTs)
      ? getLiveWeatherFlags(params.weather)
      : null;
  const bannerWindowAtoms = activeAtoms
    .filter((a) => {
      if (a.source !== 'event' && a.source !== 'chat') return false;
      const ageMs = Math.max(0, nowTs - a.timestampMs);
      if (
        a.topicKey === 'weather_rain' &&
        ageMs > BANNER_EVENT_EXPOSURE_MS &&
        freshWeatherFlags &&
        !freshWeatherFlags.hasAnyHazard &&
        !isLingeringRoadHazardText(a.text)
      ) {
        return false;
      }
      if (ageMs <= BANNER_EVENT_EXPOSURE_MS) return true;
      return Boolean(
        a.source === 'event' &&
          a.retainExtendedBanner &&
          ageMs <= BANNER_VERIFIED_EVENT_RETENTION_MS
      );
    })
    .sort((a, b) => {
      const r = getTrafficLightRank(b.semaforo) - getTrafficLightRank(a.semaforo);
      if (r !== 0) return r;
      const vDiff = Number(Boolean(b.isVerified)) - Number(Boolean(a.isVerified));
      if (vDiff !== 0) return vDiff;
      return b.timestampMs - a.timestampMs;
    });

  let activeUserEventsInBannerCount = 0;
  const seenBannerTexts = new Set<string>();

  for (const atom of bannerWindowAtoms) {
    const normKey = normalizeText(atom.text);
    if (seenBannerTexts.has(normKey)) continue;
    seenBannerTexts.add(normKey);

    if (atom.isUserEvent) activeUserEventsInBannerCount++;

    const ageMs = Math.max(0, nowTs - atom.timestampMs);
    const ageMins = Math.max(1, Math.floor(ageMs / 60000));
    const retentionMs =
      atom.source === 'event' && atom.retainExtendedBanner
        ? BANNER_VERIFIED_EVENT_RETENTION_MS
        : BANNER_EVENT_EXPOSURE_MS;
    const remainingBannerMinutes = Math.max(
      1,
      Math.ceil((retentionMs - ageMs) / 60000)
    );
    const conf = atom.confirmations || 0;
    const badgeText = atom.isVerified
      ? conf > 0
        ? `✓ ${conf} conf. · ${ageMins}m`
        : `✓ VERIF. · ${ageMins}m`
      : ageMs <= BANNER_EVENT_EXPOSURE_MS
      ? `NUEVO · ${ageMins}m`
      : `ACTIVO · ${ageMins}m`;

    activeBannerSignals.push({
      id: `banner_${atom.id}`,
      semaforo: atom.semaforo,
      tag: atom.eventTag || (atom.semaforo === 'rojo' ? 'URGENTE' : atom.semaforo === 'verde' ? 'BUENA CIRCULACIÓN' : 'ATENCIÓN'),
      text: atom.text,
      zoneKey: atom.zoneKey,
      zoneLabel: atom.zoneLabel,
      source: atom.source,
      timestampMs: atom.timestampMs,
      isUserEvent: atom.isUserEvent,
      confirmations: conf,
      isVerified: atom.isVerified,
      badgeText,
      remainingBannerMinutes,
      displacedEarlierCount: atom.isPositive ? displacedCountByZone.get(atom.zoneKey) || 0 : 0,
    });
  }

  // 6B. Clima GPS como señal independiente regida por el último request de /api/weather (actualizado 24/7 cada 10 min)
  if (params.weather) {
    const w = params.weather;
    const weatherTs = w.fetchedAt || nowTs;
    const weatherClock = formatWeatherClockHHMM(weatherTs);
    const isFreshWeather = isWeatherSnapshotFresh(w, nowTs);
    const isStorm = w.conditionKey === 'storm';
    const isStrongWindOrFog =
      (typeof w.windSpeedKmh === 'number' && w.windSpeedKmh >= 50) ||
      (typeof w.visibilityKm === 'number' && w.visibilityKm <= 2);
    const isCriticalWeather = Boolean(
      isStorm || w.isRaining || w.rainProbability >= 75 || isStrongWindOrFog
    );
    const isCautionWeather = Boolean(
      !isCriticalWeather && (w.willRainSoon || w.isHighRainRisk || w.rainProbability >= 45)
    );
    const weatherBadge = isFreshWeather
      ? `✓ CLIMA · Act. ${weatherClock}`
      : `CLIMA · ${weatherClock}`;

    if (isCriticalWeather) {
      const passengerRideBreakdown = formatProvidersBreakdown({
        auto: activeAutoCount,
        moto: activeMotoCount,
        delivery: 0,
        flete: 0,
      });
      const directSvcBreakdown = formatProvidersBreakdown({
        auto: 0,
        moto: 0,
        delivery: activeDeliveryCount,
        flete: activeFleteCount,
      });
      const backupMsg =
        activeAutoCount + activeMotoCount > 0
          ? `Resguardate bajo techo: hay ${passengerRideBreakdown} reales activos.`
          : activeDeliveryCount + activeFleteCount > 0
          ? `Buscá resguardo bajo techo; sin Auto/Moto Taxi libres para traslado (activos por WhatsApp: ${directSvcBreakdown}).`
          : 'Buscá resguardo bajo techo y consultá disponibilidad prioritaria en Taxis & Motos.';
      activeBannerSignals.push({
        id: 'banner_weather_rojo',
        semaforo: 'rojo',
        tag: isStorm
          ? 'TORMENTA ELÉCTRICA · PELIGRO'
          : w.isRaining
          ? 'LLUVIA EN CURSO · URGENTE'
          : 'ALERTA CLIMA · URGENTE',
        text: `${w.conditionLabel} (${w.rainProbability}% prob. · ${w.temperatureC}°C) — ${backupMsg}`,
        zoneKey: 'clima_corredor',
        zoneLabel: params.corridorTitle,
        source: 'weather',
        timestampMs: weatherTs,
        isUserEvent: false,
        badgeText: weatherBadge,
      });
    } else if (isCautionWeather) {
      const passengerRideBreakdown = formatProvidersBreakdown({
        auto: activeAutoCount,
        moto: activeMotoCount,
        delivery: 0,
        flete: 0,
      });
      const directSvcBreakdown = formatProvidersBreakdown({
        auto: 0,
        moto: 0,
        delivery: activeDeliveryCount,
        flete: activeFleteCount,
      });
      const backupMsg =
        activeAutoCount + activeMotoCount > 0
          ? `Para tu tranquilidad, hay ${passengerRideBreakdown} reales listos.`
          : activeDeliveryCount + activeFleteCount > 0
          ? `Prevé resguardo ante posible lluvia (activos por WhatsApp: ${directSvcBreakdown}).`
          : 'Prevé resguardo o traslado alternativo ante posible lluvia.';
      activeBannerSignals.push({
        id: 'banner_weather_amarillo',
        semaforo: 'amarillo',
        tag: `LLUVIA ${w.rainProbability}% · PRECAUCIÓN`,
        text: `Probabilidad alta de lluvia (${w.temperatureC}°C) — ${backupMsg}`,
        zoneKey: 'clima_corredor',
        zoneLabel: params.corridorTitle,
        source: 'weather',
        timestampMs: weatherTs,
        isUserEvent: false,
        badgeText: weatherBadge,
      });
    } else {
      const extraBits: string[] = [];
      if (typeof w.windSpeedKmh === 'number') {
        extraBits.push(`viento ${w.windSpeedKmh} km/h`);
      }
      if (typeof w.humidityPercent === 'number') {
        extraBits.push(`hum. ${w.humidityPercent}%`);
      }
      const extraSuffix = extraBits.length > 0 ? ` · ${extraBits.join(' · ')}` : '';
      activeBannerSignals.push({
        id: 'banner_weather_verde',
        semaforo: 'verde',
        tag: `CLIMA ACTUAL · ${w.conditionLabel.toUpperCase()}`,
        text: `${w.temperatureC}°C · ${w.rainProbability}% lluvia${extraSuffix} · Act. ${weatherClock} hs (c/10m)`,
        zoneKey: 'clima_corredor',
        zoneLabel: params.corridorTitle,
        source: 'weather',
        timestampMs: weatherTs,
        isUserEvent: false,
        badgeText: 'c/10m',
      });
    }
  }

  // 7. Detección de Patrones Ocultos entre fuentes reales acumuladas
  const hiddenPatterns: DetectedHiddenPattern[] = [];

  const isRotondaImpacted =
    params.rotondaStatus.stage === 'severa' || params.rotondaStatus.stage === 'denso';
  const blockingCluster = clusters.find(
    (c) =>
      c.semaforo === 'rojo' ||
      (c.semaforo === 'amarillo' && (c.signalCount >= 2 || c.sources.length >= 2))
  );

  // Patrón Positivo de Desplazamiento en zona (ej. Rotonda McDonald's fluida desplazando alerta previa)
  if (params.rotondaStatus.hasNewerPositiveOverride) {
    hiddenPatterns.push({
      id: 'pattern-rotonda-recovery',
      kind: 'positive_recovery_pattern',
      severity: 'guide',
      semaforo: 'verde',
      tag: 'ROTONDA FLUIDA · DESPLAZÓ URGENCIA',
      headline: "Rotonda McDonald's con tránsito fluido y constante",
      guidanceText: `${
        params.rotondaStatus.latestPositiveReason || 'Buena circulación reportada en el sector'
      }. Las alertas anteriores pasaron al historial de 2 hs.`,
      sources: ['chat', 'event'],
      clusterSize: Math.max(1, params.rotondaStatus.clearSignalsCount),
      timestampMs: params.rotondaStatus.latestPositiveTs || nowTs,
    });
  } else {
    // Otras zonas donde una noticia positiva desplazó alertas
    for (const [zKey, posAtom] of latestPositiveByZone.entries()) {
      const displacedCount = displacedCountByZone.get(zKey) || 0;
      if (displacedCount > 0) {
        hiddenPatterns.push({
          id: `pattern-recovery-${zKey}`,
          kind: 'positive_recovery_pattern',
          severity: 'guide',
          semaforo: 'verde',
          tag: 'BUENA CIRCULACIÓN · DESPLAZÓ ALERTA',
          headline: `${posAtom.zoneLabel}: circulación normalizada`,
          guidanceText: `Reporte positivo reciente ("${posAtom.text}") desplazó ${displacedCount} urgencia(s) previa(s) al historial de 2 hs.`,
          sources: [posAtom.source],
          clusterSize: displacedCount + 1,
          timestampMs: posAtom.timestampMs,
        });
      }
    }
  }

  // Patrón de Obstrucción / Riesgo Activo (no desplazado)
  if (isRotondaImpacted || blockingCluster) {
    const affectedZone = isRotondaImpacted
      ? "Rotonda McDonald's / Colectora"
      : blockingCluster!.zoneLabel;
    const sourcesUsed: ClusterSourceType[] = Array.from(
      new Set<ClusterSourceType>([
        ...(isRotondaImpacted && params.rotondaStatus.reportsCount > 0 ? ['event' as const] : []),
        ...(isRotondaImpacted && params.rotondaStatus.chatSignalsCount > 0 ? ['chat' as const] : []),
        ...(blockingCluster?.sources || []),
      ])
    );
    const totalEvidence =
      (isRotondaImpacted
        ? params.rotondaStatus.reportsCount + params.rotondaStatus.chatSignalsCount
        : 0) + (blockingCluster?.signalCount || 0);

    const backupNote =
      activeAutoCount + activeMotoCount > 0
        ? ` Si necesitás evitar esperas, hay ${formatProvidersBreakdown({
            auto: activeAutoCount,
            moto: activeMotoCount,
            delivery: 0,
            flete: 0,
          })} activos.`
        : '';

    const isRed =
      params.rotondaStatus.stage === 'severa' || blockingCluster?.semaforo === 'rojo';

    hiddenPatterns.push({
      id: 'pattern-obstruction',
      kind: 'obstruction_cluster_pattern',
      severity: isRed ? 'critical' : 'alert',
      semaforo: isRed ? 'rojo' : 'amarillo',
      tag: isRed ? 'CRÍTICO · RUTA' : 'PRECAUCIÓN · DEMORA',
      headline: `Patrón en ${affectedZone}: puede retrasar o entorpecer el recorrido`,
      guidanceText: `${
        isRotondaImpacted
          ? `${params.rotondaStatus.label} detectada por ${Math.max(1, totalEvidence)} señal(es) reales`
          : `${blockingCluster!.topicLabel} agrupado por ${blockingCluster!.signalCount} reporte(s)`
      }.${
        blockingCluster?.excerpts[0] ? ` Reporte real: "${blockingCluster.excerpts[0]}".` : ''
      } Evaluá ruta alternativa.${backupNote}`,
      sources: sourcesUsed.length > 0 ? sourcesUsed : ['event'],
      clusterSize: Math.max(1, totalEvidence),
      timestampMs: blockingCluster?.latestTimestampMs || nowTs,
    });
  }

  // Patrón Clima / Tormenta / Lluvia + Resguardo + Auto Taxi / Moto Taxi
  const rainClusterSignals = clusters.filter((c) =>
    activeAtoms.some((a) => a.topicKey === 'weather_rain' && c.excerpts.includes(a.text))
  ).length;
  const isWeatherCritical = Boolean(
    params.weather &&
      (params.weather.conditionKey === 'storm' ||
        params.weather.isRaining ||
        params.weather.rainProbability >= 75)
  );
  const highRainRisk = Boolean(
    params.weather &&
      (isWeatherCritical || params.weather.isHighRainRisk || params.weather.rainProbability >= 45)
  );

  const hasLingeringFloodSignal = activeAtoms.some(
    (a) => a.topicKey === 'weather_rain' && isLingeringRoadHazardText(a.text)
  );
  const effectiveRainCluster =
    freshWeatherFlags && !freshWeatherFlags.isWetOrStorm
      ? hasLingeringFloodSignal
      : rainClusterSignals > 0;

  if (highRainRisk || effectiveRainCluster) {
    const probText = params.weather
      ? `${params.weather.conditionLabel} (${params.weather.rainProbability}% prob. · ${params.weather.temperatureC}°C)`
      : 'reportes comunitarios de lluvia';
    const rainSources: ClusterSourceType[] = ['weather'];
    if (activeAutoCount + activeMotoCount > 0) rainSources.push('provider');
    if (rainClusterSignals > 0) rainSources.push('chat');

    const serviceGuidance =
      activeAutoCount + activeMotoCount > 0
        ? `Quedate tranquilo: tenés ${formatProvidersBreakdown({
            auto: activeAutoCount,
            moto: activeMotoCount,
            delivery: 0,
            flete: 0,
          })} en servicio activo para trasladarte bajo resguardo.`
        : activeDeliveryCount + activeFleteCount > 0
        ? `No hay Auto Taxi ni Moto Taxi libres visibles para traslado de pasajeros (activos por WhatsApp: ${formatProvidersBreakdown({
            auto: 0,
            moto: 0,
            delivery: activeDeliveryCount,
            flete: activeFleteCount,
          })}); buscá resguardo o emití una solicitud en Taxis & Motos.`
        : 'Por ahora no hay prestadores libres visibles; buscá resguardo y emití una solicitud prioritaria en Taxis & Motos.';

    hiddenPatterns.push({
      id: 'pattern-rain-shelter',
      kind: 'rain_shelter_pattern',
      severity: isWeatherCritical || activeAutoCount + activeMotoCount === 0 ? 'critical' : 'alert',
      semaforo: isWeatherCritical ? 'rojo' : 'amarillo',
      tag: isWeatherCritical ? 'CRÍTICO · TORMENTA / LLUVIA' : 'PRECAUCIÓN · LLUVIA',
      headline: `Cuidado y resguardo por ${probText}`,
      guidanceText: `Evitá exponerte esperando de más en la vía pública. ${serviceGuidance}`,
      sources: rainSources,
      clusterSize: 1 + rainClusterSignals + (activeAutoCount + activeMotoCount > 0 ? 1 : 0),
      timestampMs: params.weather?.fetchedAt || nowTs,
    });
  }

  // Patrón Destinos Reales Compartidos / Laborales (solo si existen publicaciones reales vigentes)
  if (sharedDestinationClusters.length > 0 || workDestinationClusters.length > 0) {
    const sharedParts = sharedDestinationClusters
      .slice(0, 3)
      .map((d) => (d.count > 1 ? `${d.destination} (${d.count} coincidencias)` : d.destination));
    const workParts = workDestinationClusters
      .slice(0, 2)
      .map((w) =>
        w.empresaDestino && w.destino && w.empresaDestino !== w.destino
          ? `${w.empresaDestino} → ${w.destino}`
          : w.empresaDestino || w.destino
      );

    const clusterSources: ClusterSourceType[] = [];
    if (sharedDestinationClusters.length > 0) clusterSources.push('shared');
    if (workDestinationClusters.length > 0) clusterSources.push('work');
    if (realUserNotes.length > 0) clusterSources.push('note');

    const fragments: string[] = [];
    if (sharedParts.length > 0) {
      fragments.push(`Destinos reales compartidos: ${sharedParts.join(' · ')}`);
    }
    if (workParts.length > 0) {
      fragments.push(`Destinos laborales reales: ${workParts.join(' · ')}`);
    }

    hiddenPatterns.push({
      id: 'pattern-shared-work',
      kind: 'shared_work_cluster_pattern',
      severity: 'opportunity',
      semaforo: 'amarillo',
      tag: workParts.length > 0 ? 'ATENCIÓN · LABORAL / COMPARTIDO' : 'ATENCIÓN · VIAJE COMPARTIDO',
      headline:
        workParts.length > 0
          ? `Coincidencia real laboral/compartida hacia ${workParts[0]}`
          : `Destino real publicado para compartir viaje: ${sharedParts[0]}`,
      guidanceText: `${fragments.join(' | ')}. Explorá Viaje Compartido para sumarte y ahorrar en tu traslado.`,
      sources: clusterSources,
      clusterSize: sharedDestinationClusters.length + workDestinationClusters.length,
      timestampMs: nowTs,
    });
  }

  // Patrón Notas reales dejadas por los usuarios
  if (realUserNotes.length > 0) {
    hiddenPatterns.push({
      id: 'pattern-user-notes',
      kind: 'user_notes_pattern',
      severity: 'guide',
      semaforo: 'amarillo',
      tag: 'ATENCIÓN · NOTAS USUARIOS',
      headline: `${realUserNotes.length} nota(s) real(es) de usuarios en la red`,
      guidanceText: realUserNotes.slice(0, 2).map((n) => `"${n}"`).join(' · '),
      sources: ['note'],
      clusterSize: realUserNotes.length,
      timestampMs: nowTs,
    });
  }

  hiddenPatterns.sort((a, b) => {
    const rankDiff = getTrafficLightRank(b.semaforo) - getTrafficLightRank(a.semaforo);
    if (rankDiff !== 0) return rankDiff;
    return b.timestampMs - a.timestampMs;
  });

  // Ordenar activeBannerSignals por prioridad semáforo (Rojo -> Amarillo -> Verde) y luego más reciente
  activeBannerSignals.sort((a, b) => {
    const rankDiff = getTrafficLightRank(b.semaforo) - getTrafficLightRank(a.semaforo);
    if (rankDiff !== 0) return rankDiff;
    return b.timestampMs - a.timestampMs;
  });

  // Semáforo dominante en tiempo real del banner INFO 24/7
  let topSemaforo: TrafficLightColor = 'verde';
  if (activeBannerSignals.some((s) => s.semaforo === 'rojo')) {
    topSemaforo = 'rojo';
  } else if (
    activeBannerSignals.some((s) => s.semaforo === 'amarillo') ||
    params.rotondaStatus.stage === 'moderado' ||
    sharedDestinationClusters.length > 0 ||
    workDestinationClusters.length > 0
  ) {
    topSemaforo = 'amarillo';
  }

  const totalAccumulatedSignals =
    validChats.length +
    validEvents.length +
    realUserNotes.length +
    activeProviders.length +
    validActiveViajes.length +
    validPendingRequests.length +
    (params.weather ? 1 : 0);

  const reassuranceHeadline =
    hiddenPatterns.length > 0
      ? hiddenPatterns[0].headline
      : activeProviders.length > 0
      ? `Corredor normal · ${formatProvidersBreakdown({
          auto: activeAutoCount,
          moto: activeMotoCount,
          delivery: activeDeliveryCount,
          flete: activeFleteCount,
        })} en servicio activo`
      : `Guía 24/7 conectada a ${totalAccumulatedSignals} fuente(s) reales del corredor`;

  return {
    analyzedAtMs: nowTs,
    topSemaforo,
    totalAccumulatedSignals,
    realChatSignalsCount: validChats.length,
    realEventSignalsCount: validEvents.length,
    activeUserEventsInBannerCount,
    realUserNotesCount: realUserNotes.length,
    activeProvidersCount: activeProviders.length,
    activeAutoCount,
    activeMotoCount,
    activeDeliveryCount,
    activeFleteCount,
    availableAutoCount,
    availableMotoCount,
    availableDeliveryCount,
    availableFleteCount,
    sharedDestinationClusters,
    workDestinationClusters,
    realUserNotes: realUserNotes.slice(0, 4),
    displacedZones: Array.from(displacedZonesSet),
    activeBannerSignals,
    archivedUrgencies2h,
    clusters: clusters.slice(0, 6),
    hiddenPatterns,
    reassuranceHeadline,
  };
}
