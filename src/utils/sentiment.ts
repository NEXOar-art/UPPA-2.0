import {
  ChatMessage,
  CorridorId,
  MapEvent,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
  PrestadorServiceType,
  resolveListingServiceType,
  formatProvidersBreakdown,
} from '../types';
import { LINEA_228_STOPS } from '../data/linea228Stops';
import {
  getMessageTimestampMs,
  isRealChatMessage,
  isSolicitudExpired,
  isViajeProgramadoExpired,
} from '../services/realtimeFirebaseService';
import { isMapEventExpired } from './eventExpiration';
import {
  extractAnalyzableChatText,
  FORCE_MAJEURE_AND_DISRUPTION_REGEX,
  isRelevantMobilityChatText,
} from './chatTextAnalysisGuard';

export interface SentimentAnalysis {
  status: 'normal' | 'delayed' | 'critical';
  label: string;
  subtext: string;
  score: number; // 0 (catastrophic) to 100 (smooth)
  delayMinutesEstimated: number;
  positiveRatio: number;
  negativeRatio: number;
  urgentAlertsCount: number;
  confidenceScore: number;
}

export type LiveSentimentTone = 'sin_datos' | 'positivo' | 'neutro' | 'alerta' | 'critico';

export type DisruptionCategory =
  | 'vehicle_damaged'
  | 'very_late'
  | 'cannot_complete_route'
  | 'delay_or_issue'
  | 'normal';

export interface MobilityContextInput {
  availableTaxis?: TaxiListing[];
  viajesProgramados?: ViajeProgramadoFirestore[];
  activeRequests?: SolicitudTransporteFirestore[];
  corridorTitle?: string;
}

export interface AiMobilityAdvisory {
  hasDisruption: boolean;
  disruptionType: DisruptionCategory;
  disruptionTitle: string;
  safetyMessage: string;
  alternativeSuggestion: string;
  sharedRideSuggestion: string;
  combinedRidePlanText: string;
  totalRegisteredProviders: number;
  availableProvidersCount: number;
  availableAutoCount: number;
  availableMotoCount: number;
  availableDeliveryCount: number;
  availableFleteCount: number;
  featuredProvider: {
    id: string;
    name: string;
    vehicleType: 'auto' | 'moto';
    serviceType: PrestadorServiceType;
    vehicleModel: string;
    seats: number;
    safetyIndex: number | null;
    zone: string;
  } | null;
  activeViajantesCount: number;
  openSharedRequestsCount: number;
  canCreateCombinedSharedRide: boolean;
}

export type ChatInsightCategory =
  | 'delay_direction'
  | 'passing_location'
  | 'fare_price'
  | 'sube_status'
  | 'transport_news'
  | 'transport_issue'
  | 'service_ok';

export interface ExtractedChatInsight {
  id: string;
  category: ChatInsightCategory;
  badge: string;
  title: string;
  excerpt: string;
  author: string;
  timestampMs: number;
  ageLabel: string;
  direction?:
    | 'hacia_zarate'
    | 'hacia_malvinas'
    | 'hacia_lujan'
    | 'hacia_escobar'
    | 'hacia_once'
    | 'hacia_escobar_204'
    | 'hacia_lima'
    | 'general';
  severity: 'positive' | 'info' | 'warning' | 'critical';
  source: 'chat' | 'event';
}

export interface LiveCommunitySentimentReport {
  hasRealData: boolean;
  tone: LiveSentimentTone;
  statusBadge: string;
  statusShortLabel: string;
  score: number | null;
  evaluatedChatCount: number;
  userChatCount: number;
  activeEventsCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  estimatedDelayMinutes: number | null;
  delaysByDirection: {
    haciaZarate: ExtractedChatInsight | null;
    haciaMalvinas: ExtractedChatInsight | null;
    general: ExtractedChatInsight | null;
  };
  latestPassingLocation: ExtractedChatInsight | null;
  latestFareInfo: {
    insight: ExtractedChatInsight;
    detectedAmount: string | null;
  } | null;
  subeStatus: {
    state: 'none' | 'working' | 'failing' | 'info';
    label: string;
    insight: ExtractedChatInsight | null;
  };
  latestTransportNews: ExtractedChatInsight | null;
  latestTransportIssue: ExtractedChatInsight | null;
  aiMobilityAdvisory: AiMobilityAdvisory;
  bannerHeadline: string;
  detailedInsights: ExtractedChatInsight[];
}

function normalizeForMatch(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatRelativeAgeLabel(timestampMs: number, nowTs: number): string {
  const diffSec = Math.max(0, Math.floor((nowTs - timestampMs) / 1000));
  if (diffSec < 45) return 'ahora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin}m`;
  const diffHrs = Math.floor(diffMin / 60);
  return `hace ${diffHrs}h`;
}

function makeConciseExcerpt(raw: string, maxLen = 96): string {
  const cleaned = (raw || '')
    .replace(/^📍\s*\[UBICACIÓN COLECTIVO AHORA\]\s*/i, '')
    .replace(/^📢\s*\[EVENTO EN VIVO\]\s*/i, '')
    .replace(/^🚨\s*\[ALERTA OFICIAL UPPA\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

// Palabras clave de paradas reales de Línea 228 para reconocer dónde pasa el colectivo en el chat
const KNOWN_CORRIDOR_LANDMARKS = Array.from(
  new Set([
    ...LINEA_228_STOPS.flatMap((s) =>
      `${s.name} ${s.description || ''}`
        .split(/[\s,/()-]+/)
        .map((w) => normalizeForMatch(w))
        .filter((w) => w.length >= 5 && !['calle', 'parada', 'barrio', 'sector', 'frente', 'entre', 'avda', 'avenida', 'camino', 'cruce'].includes(w))
    ),
    'zarate',
    'campana',
    'malvinas',
    'tenaris',
    'siderca',
    'mcdonald',
    'colectora',
    'panamericana',
    'rotonda',
    'terminal',
    'plaza',
    'hospital',
    'estacion',
    'viaducto',
    'puente',
    'arco',
    'vigalondo',
    'ameghino',
    'rocca',
    'mitre',
    'sarmiento',
    'rivadavia',
    'belgrano',
    'lavalle',
    'moreno',
    'san martin',
    'villa fox',
    'dalmine',
    'otamendi',
    'rio lujan',
    '6 de julio',
    'ruta 9',
    'ruta 6',
    'ruta 193',
    'justo lima',
    'antigua',
    'las acacias',
    'las campanas',
    'lubo',
    'la josefa',
    'petrolero',
    'bajada',
    'lujan',
    'cardales',
    'open door',
    'pioneros',
    'escobar',
    'bingo',
    'tapia de cruz',
    'demarco',
    'alsina',
    'laprida',
    'perito moreno',
    'varela',
    'peron',
    '194',
    'once',
    'miserere',
    'carmela',
    'salmini',
    'jean jaures',
    'belen de escobar',
    'pacheco',
    'garin',
    'maschwitz',
    '204',
    'dorrego',
    'ochoa',
    'bidegain',
    'badegain',
    'jacob',
    'chiclana',
    'sivori',
    'bertolini',
    'falucho',
    'del pino',
    'uruguay',
    'fremi',
    'harrichabalet',
    'country el bosque',
    'sofitel',
    'los laureles',
    'los cerros',
    'los inmigrantes',
    'corrientes',
    '25 de mayo',
  ])
);

function detectChatDirection(
  normText: string,
  salaId?: string,
  corridor?: CorridorId
):
  | 'hacia_zarate'
  | 'hacia_malvinas'
  | 'hacia_lujan'
  | 'hacia_escobar'
  | 'hacia_once'
  | 'hacia_escobar_204'
  | 'hacia_lima'
  | undefined {
  const zaratePatterns = [
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+(?:la\s+)?(?:ciudad\s+de\s+)?(?:terminal\s+de\s+)?zarate/,
    /(?:campana|malvinas|lujan|escobar|once|lima)\s*(?:->|a|hacia)\s*zarate/,
    /\bhacia zarate\b/,
    /\ba zarate\b/,
    /\bpara zarate\b/,
  ];
  const limaPatterns = [
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+(?:la\s+)?(?:estacion\s+(?:de\s+)?)?lima/,
    /zarate\s*(?:->|a|hacia)\s*lima/,
    /\bhacia lima\b/,
    /\ba lima\b/,
    /\bpara lima\b/,
  ];
  const lujanPatterns = [
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+(?:la\s+)?(?:terminal\s+de\s+)?lujan/,
    /zarate\s*(?:->|a|hacia)\s*lujan/,
    /\bhacia lujan\b/,
    /\ba lujan\b/,
    /\bpara lujan\b/,
  ];
  const escobarPatterns = [
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+(?:la\s+)?(?:terminal\s+de\s+)?escobar/,
    /zarate\s*(?:->|a|hacia)\s*escobar/,
    /\bhacia escobar\b/,
    /\ba escobar\b/,
    /\bpara escobar\b/,
  ];
  const oncePatterns = [
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+(?:la\s+)?(?:terminal\s+(?:de\s+)?)?once/,
    /zarate\s*(?:->|a|hacia)\s*once/,
    /\bhacia once\b/,
    /\ba once\b/,
    /\bpara once\b/,
    /\bplaza miserere\b/,
  ];
  const malvinasPatterns = [
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+(?:b[°º]?\s*|barrio\s+)?malvinas/,
    /(?:hacia|para|rumbo a|sentido|yendo a|va a|a|hasta)\s+campana/,
    /zarate\s*(?:->|a|hacia)\s*(?:b[°º]?\s*malvinas|campana)/,
    /\bhacia malvinas\b/,
    /\ba malvinas\b/,
    /\bpara malvinas\b/,
    /\bhacia campana\b/,
    /\ba campana\b/,
    /\bpara campana\b/,
  ];

  const hitsZarate = zaratePatterns.some((re) => re.test(normText));
  const hitsLima = limaPatterns.some((re) => re.test(normText));
  const hitsLujan = lujanPatterns.some((re) => re.test(normText));
  const hitsEscobar = escobarPatterns.some((re) => re.test(normText));
  const hitsOnce = oncePatterns.some((re) => re.test(normText));
  const hitsMalvinas = malvinasPatterns.some((re) => re.test(normText));

  if (hitsZarate && !hitsLima && !hitsLujan && !hitsEscobar && !hitsOnce && !hitsMalvinas) return 'hacia_zarate';
  if (hitsLima && !hitsZarate) return 'hacia_lima';
  if (hitsLujan && !hitsZarate) return 'hacia_lujan';
  if (hitsOnce && !hitsZarate) return 'hacia_once';
  if (hitsEscobar && !hitsZarate) {
    return corridor === 'linea-204' || salaId === 'linea-204' ? 'hacia_escobar_204' : 'hacia_escobar';
  }
  if (hitsMalvinas && !hitsZarate) return 'hacia_malvinas';
  if (salaId === 'campana-zarate') return 'hacia_zarate';
  if (salaId === 'zarate-campana') return 'hacia_malvinas';
  if (corridor === 'lima-zarate' && hitsLima) return 'hacia_lima';
  if (corridor === 'zarate-lujan' && hitsLujan) return 'hacia_lujan';
  if (corridor === 'zarate-escobar' && hitsEscobar) return 'hacia_escobar';
  if (corridor === 'linea-204' && hitsEscobar) return 'hacia_escobar_204';
  if (corridor === 'linea-194' && hitsOnce) return 'hacia_once';
  return undefined;
}

function formatDirectionLabel(
  dir:
    | 'hacia_zarate'
    | 'hacia_malvinas'
    | 'hacia_lujan'
    | 'hacia_escobar'
    | 'hacia_once'
    | 'hacia_escobar_204'
    | 'hacia_lima'
    | undefined,
  corridor?: CorridorId
): string {
  if (dir === 'hacia_zarate') return 'Hacia Zárate';
  if (dir === 'hacia_lima') return 'Hacia Lima';
  if (dir === 'hacia_lujan') return 'Hacia Luján';
  if (dir === 'hacia_escobar') return 'Hacia Escobar';
  if (dir === 'hacia_once') return 'Hacia Once';
  if (dir === 'hacia_escobar_204') return 'Hacia Escobar (204)';
  if (dir === 'hacia_malvinas') return 'Hacia Malvinas / Campana';
  if (corridor === 'lima-zarate') return 'Lima ↔ Zárate';
  if (corridor === 'zarate-lujan') return 'Zárate ↔ Luján';
  if (corridor === 'zarate-escobar') return 'Zárate ↔ Escobar';
  if (corridor === 'linea-194') return 'Línea 194 · Zárate ↔ Once';
  if (corridor === 'linea-204') return 'Línea 204 · Zárate ↔ Escobar';
  return 'Corredor 228';
}

function formatShortDestArrow(
  dir:
    | 'hacia_zarate'
    | 'hacia_malvinas'
    | 'hacia_lujan'
    | 'hacia_escobar'
    | 'hacia_once'
    | 'hacia_escobar_204'
    | 'hacia_lima'
    | undefined
): string {
  if (dir === 'hacia_zarate') return ' (→ Zárate)';
  if (dir === 'hacia_lima') return ' (→ Lima)';
  if (dir === 'hacia_lujan') return ' (→ Luján)';
  if (dir === 'hacia_escobar' || dir === 'hacia_escobar_204') return ' (→ Escobar)';
  if (dir === 'hacia_once') return ' (→ Once)';
  if (dir === 'hacia_malvinas') return ' (→ Malvinas)';
  return '';
}

function extractDelayMinutesFromText(normText: string): number | null {
  const minMatch = normText.match(/(\d{1,3})\s*(?:min|mins|minuto|minutos)\b/);
  if (minMatch) {
    const val = Number(minMatch[1]);
    if (val >= 2 && val <= 180) return val;
  }
  const hrMatch = normText.match(/(\d{1,2})\s*(?:h|hs|hora|horas)\b/);
  if (hrMatch) {
    const val = Number(hrMatch[1]) * 60;
    if (val >= 30 && val <= 240) return val;
  }
  if (normText.includes('media hora')) return 30;
  if (normText.includes('cuarto de hora')) return 15;
  return null;
}

function detectFareAmount(rawText: string): string | null {
  const pesoSignMatch = rawText.match(/\$\s*(\d[\d.,]*)/);
  if (pesoSignMatch) {
    return `$${pesoSignMatch[1]}`;
  }
  const pesosWordMatch = rawText.match(/(\d{3,5}(?:[.,]\d{1,2})?)\s*pesos\b/i);
  if (pesosWordMatch) {
    return `$${pesosWordMatch[1]}`;
  }
  return null;
}

function isAutoSystemChat(rawText: string): boolean {
  const t = (rawText || '').trim();
  return (
    t.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]') ||
    t.startsWith('📢 [EVENTO EN VIVO]') ||
    t.startsWith('🚨 [ALERTA OFICIAL UPPA]')
  );
}

/**
 * Análisis de Sentimiento EN VIVO estrictamente sobre mensajes REALES del chat comunitario
 * y eventos activos reales en el mapa. Cero simulación: si no hay reportes, lo informa honestamente.
 */
export function analyzeLiveCommunityChat(
  chatMessages: MensajeChatFirestore[] = [],
  events: MapEvent[] = [],
  nowTs: number = Date.now(),
  corridor?: CorridorId,
  mobilityContext?: MobilityContextInput
): LiveCommunitySentimentReport {
  const CHAT_WINDOW_MS = 45 * 60 * 1000; // Últimos 45 minutos (Firestore TTL activo = 20m)

  // 1. Filtrar exclusivamente mensajes 100% reales con TEXTO escrito válido (nunca fotos/imágenes ni placeholders)
  //    y relevantes para movilidad, eventos, accidentes, retrasos o fuerza mayor.
  const realChatMessages = (chatMessages || [])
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
      ({ ts, analyzableText, msg }) =>
        Boolean(analyzableText) &&
        nowTs - ts <= CHAT_WINDOW_MS &&
        (isAutoSystemChat(analyzableText) || isRelevantMobilityChatText(msg))
    )
    .sort((a, b) => b.ts - a.ts);

  // Eventos activos reales dentro de su TTL vigente según tipo (5 min a 24 hs)
  const activeEvents = (events || [])
    .filter((ev) => !isMapEventExpired(ev, nowTs))
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  let positiveCount = 0;
  let negativeCount = 0;
  let neutralCount = 0;
  let userChatCount = 0;
  let maxDelayMinFromChat = 0;

  let delayZarate: ExtractedChatInsight | null = null;
  let delayMalvinas: ExtractedChatInsight | null = null;
  let delayGeneral: ExtractedChatInsight | null = null;
  let latestPassingLocation: ExtractedChatInsight | null = null;
  let latestFareInfo: { insight: ExtractedChatInsight; detectedAmount: string | null } | null = null;
  let subeStatus: LiveCommunitySentimentReport['subeStatus'] = {
    state: 'none',
    label: '',
    insight: null,
  };
  let latestTransportNews: ExtractedChatInsight | null = null;
  let latestTransportIssue: ExtractedChatInsight | null = null;

  const detailedInsights: ExtractedChatInsight[] = [];
  const seenInsightKeys = new Set<string>();

  const pushDetailed = (insight: ExtractedChatInsight) => {
    const key = `${insight.category}_${insight.id}`;
    if (seenInsightKeys.has(key)) return;
    seenInsightKeys.add(key);
    detailedInsights.push(insight);
  };

  let detectedVehicleDamaged = false;
  let detectedVeryLate = false;
  let detectedCannotCompleteRoute = false;
  let detectedNotPassing = false;
  let detectedRouteDisruption = false;

  // Patrones lingüísticos en español rioplatense para el corredor Campana - Zárate y líneas asociadas
  const VEHICLE_DAMAGED_PATTERNS = [
    /\b(?:vehiculo|colectivo|micro|bondi|unidad|interno|coche)?\s*(?:esta\s+|muy\s+|re\s+)?(?:danado|dano|averiado|roto|descompuesto|varado|tirado)\b/,
    /\b(?:desperfectos?|fallas?\s+mecanicas?|problemas?\s+mecanicos?|se\s+quedo\s+(?:el\s+)?(?:colectivo|micro|bondi|unidad)|se\s+(?:rompio|descompuso|recalento|quedo|pincho)|pincho|no\s+arranca|quedo\s+(?:tirado|varado|parado)|sin\s+frenos|tuvo\s+una\s+falla|perdida\s+de|humo|fuego)\b/,
  ];

  const VERY_LATE_PATTERNS = [
    /\b(?:va\s+a\s+llegar|llega|viene|esta)\s+(?:muy\s+|re\s+)?tarde\b/,
    /\b(?:tarda|tardando|demora|demorando)\s+(?:mucho|muchisimo|un\s+monton|bastante)\b/,
    /\b(?:atrasadisimo|demoradisimo|no\s+llega\s+mas|demora\s+en\s+la\s+parada|retrasos?\s+(?:grande|largo|fuerte|importante)|atrasos?\s+(?:grande|largo|fuerte|importante))\b/,
  ];

  const CANNOT_COMPLETE_ROUTE_PATTERNS = [
    /\bno\s+(?:puede|va\s+a|hace|termina|completa|sigue|cubre|llega\s+a)\s+(?:hacer|completar|terminar|seguir|cubrir)?\s*(?:el\s+)?recorrido\b/,
    /\b(?:no\s+hace\s+el\s+recorrido|corto\s+(?:el\s+)?(?:servicio|recorrido)|suspendi(?:o|eron)\s+(?:el\s+)?(?:servicio|recorrido)|fuera\s+de\s+servicio|volvio\s+a\s+(?:la\s+)?terminal|dejo\s+de\s+pasar)\b/,
    /\b(?:inconvenientes?|imprevistos?)\s+(?:en\s+el\s+recorrido|con\s+el\s+(?:colectivo|micro|recorrido|servicio)|para\s+(?:hacer|seguir|completar)|y\s+no\s+(?:sale|pasa|llega))\b/,
    /\b(?:tuvo|hay|con)\s+(?:un\s+|varios\s+)?(?:inconvenientes?|problemas?|percances?)\s+(?:en\s+el\s+recorrido|con\s+el\s+(?:colectivo|micro|bondi|servicio))\b/,
    /\btuvo\s+un\s+(?:inconveniente|problema|percance)\b/,
  ];

  const NEGATIVE_DELAY_PATTERNS = [
    /\b(?:demoras?|demorado|demorando|se\s+demoro|retrasos?|retrasado|retrasando|se\s+retraso|atrasos?|atrasado|atrasando|se\s+atraso|tarde|tardando)\b/,
    /\b(?:no|nunca|todavia\s+no)\s+(?:paso|pasa|ha\s+pasado|va\s+a\s+pasar|viene|llego|llega|freno|frena|paro|para)\b/,
    /\b(?:hace\s+rato\s+esperando|sigo\s+esperando|estoy\s+esperando|esperando\s+(?:el\s+)?(?:228|194|204|colectivo|micro|bondi))\b/,
    /\b(?:no\s+hay\s+(?:colectivo|micro|bondi|228|194|204)|sin\s+frecuencia|corto\s+servicio|paso\s+de\s+largo)\b/,
    /\b(?:lento|trancado|embottellamiento|embotellamiento|congestion|muy\s+lento)\b/,
    ...VERY_LATE_PATTERNS,
  ];

  const POSITIVE_SERVICE_PATTERNS = [
    /\b(?:a\s+horario|en\s+hora|puntual|buen\s+ritmo|circula\s+normal|todo\s+normal|servicio\s+normal|sin\s+demora|sin\s+demoras)\b/,
    /(?<!no\s)\b(?:paso\s+(?:recien|puntual|normal|rapido|bien)|llego\s+(?:bien|a\s+tiempo)|saliendo\s+(?:a\s+hora|puntual))\b/,
    /\b(?:libre|tranquilo|con\s+asientos|hay\s+lugar|vacio)\b/,
    /\b(?:gracias|excelente|perfecto|todo\s+ok|todo\s+bien)\b/,
  ];

  const PASSING_LOCATION_TRIGGERS = [
    /\b(?:pasando\s+por|pasa\s+por|recien\s+por|va\s+por|viene\s+por|llegando\s+a|saliendo\s+de|doblando\s+(?:en|por)|frente\s+a|altura\s+|cerca\s+de)\b/,
    /\b(?:en\s+la\s+(?:rotonda|colectora|plaza|terminal|estacion|bajada|esquina|parada))\b/,
    /\b(?:por\s+(?:colectora|panamericana|rotonda|plaza|tenaris|siderca|mcdonald|rocca|mitre|ameghino|vigalondo|ruta\s*\d+))\b/,
  ];

  const FARE_PATTERNS = [
    /\b(?:pasaje|boleto|tarifa|aument(?:o|aron)|subi(?:o|eron)\s+(?:el\s+)?(?:boleto|pasaje|tarifa)|cuanto\s+(?:sale|esta|cuesta|cobran)|precio\s+del\s+(?:pasaje|boleto)|sale\s+\$|cuesta\s+\$|cobran\s+\$)\b/,
    /\$\s*\d{2,5}/,
    /\b\d{3,5}\s*pesos\b/,
  ];

  const SUBE_TRIGGER_PATTERNS = [
    /\bsube\b/,
    /\b(?:maquinita|lector\s+de\s+tarjeta|lector\s+sube|posnet|maquina\s+(?:de\s+cobro|para\s+pagar)|sin\s+sistema(?:\s+para\s+pagar)?|para\s+pagar\s+el\s+pasaje)\b/,
  ];

  const SUBE_FAILING_PATTERNS = [
    /\bno\s+(?:anda|funciona|cobra|toma|lee|sirve|pasa)\b/,
    /\b(?:sin\s+sistema|sistema\s+caido|caido|roto|rota|apagado|apagada|descompuesto|falla|fallando|error|problema|solo\s+efectivo|unicamente\s+efectivo|no\s+hay\s+sistema|sin\s+sube)\b/,
  ];

  const SUBE_WORKING_PATTERNS = [
    /(?<!no\s)\b(?:anda\s+(?:bien|normal|perfecto|la\s+sube)|funciona\s+(?:bien|normal|perfecto|la\s+sube)|ya\s+(?:anda|funciona|volvio)|volvio\s+(?:el\s+sistema|la\s+sube)|cobra\s+(?:con\s+sube|normal)|toma\s+(?:la\s+)?sube|se\s+puede\s+pagar\s+con\s+sube)\b/,
  ];

  const TRANSPORT_NEWS_PATTERNS = [
    /\b(?:paro\s+de\s+(?:transporte|colectivos|micros|uta|choferes)|paro\s+general|de\s+paro|hay\s+paro|anunciaron\s+paro|huelga|medida\s+de\s+fuerza|asamblea|gremio|uta)\b/,
    /\b(?:sin\s+servicio|servicio\s+suspendido|suspendieron\s+el\s+servicio|servicio\s+reducido|no\s+circulan|no\s+salen\s+los\s+colectivos)\b/,
    /\b(?:corte\s+de\s+(?:ruta|calle|transito|colectora|puente)|ruta\s+cortada|calle\s+cortada|piquete|manifestacion|protesta|desvio|desvian|desviando|inundado|inundacion|accidente|choque)\b/,
    /\b(?:fuerza\s+mayor|caso\s+fortuito|corte\s+de\s+luz|apagon|incendio|arbol(?:es)?\s+caid\w*|poste(?:s)?\s+caid\w*|cable(?:s)?\s+caid\w*|derrumbe|socavon|temporal|tormenta\s+electrica|granizo|viento(?:s)?\s+fuerte(?:s)?|barrera\s+(?:baja|rota|trabada)|paso\s+a\s+nivel|interrupcion|interrumpido)\b/,
    /\b(?:noticia|comunicado|alerta\s+oficial|atencion\s+usuarios|aviso\s+importante)\b/,
    ...CANNOT_COMPLETE_ROUTE_PATTERNS,
  ];

  const GENERAL_PROBLEM_PATTERNS = [
    /\b(?:lleno|hasta\s+las\s+manos|repleto|no\s+para|averiado|tirado|se\s+rompio|rompio|pincho|humo|fuego|inseguridad|robo|bronca|desastre|malisimo|pesimo|mugre|sin\s+aire|sin\s+calefaccion|caro|carisimo|danado|descompuesto|inconveniente)\b/,
    ...VEHICLE_DAMAGED_PATTERNS,
  ];

  for (const { msg, ts } of realChatMessages) {
    const rawText = (msg.texto || '').trim();
    const norm = normalizeForMatch(rawText);
    const isAuto = isAutoSystemChat(rawText);
    const isAdminAlert = rawText.startsWith('🚨 [ALERTA OFICIAL UPPA]');
    const ageLabel = formatRelativeAgeLabel(ts, nowTs);
    const author = msg.nombreUsuario || 'Vecino';
    const excerpt = makeConciseExcerpt(rawText);
    const direction = detectChatDirection(norm, msg.salaId, corridor);

    if (!isAuto) {
      userChatCount++;
    }

    const isNegativeNotPassing =
      /\b(?:no|nunca|todavia\s+no)\s+(?:paso|pasa|ha\s+pasado|va\s+a\s+pasar|viene|llego|llega)\b|\b(?:paso\s+de\s+largo|no\s+hay\s+(?:colectivo|micro|bondi|228|194|204)|sin\s+frecuencia)\b/.test(
        norm
      );
    const isVehicleDamaged = VEHICLE_DAMAGED_PATTERNS.some((re) => re.test(norm));
    const isVeryLate = VERY_LATE_PATTERNS.some((re) => re.test(norm));
    const isCannotComplete = CANNOT_COMPLETE_ROUTE_PATTERNS.some((re) => re.test(norm));
    if (isVehicleDamaged) detectedVehicleDamaged = true;
    if (isVeryLate) detectedVeryLate = true;
    if (isCannotComplete) detectedCannotCompleteRoute = true;
    if (isNegativeNotPassing) detectedNotPassing = true;

    const hasDelay = NEGATIVE_DELAY_PATTERNS.some((re) => re.test(norm));
    const hasNews =
      isAdminAlert ||
      TRANSPORT_NEWS_PATTERNS.some((re) => re.test(norm)) ||
      FORCE_MAJEURE_AND_DISRUPTION_REGEX.test(norm);
    const hasFare = !isAuto && FARE_PATTERNS.some((re) => re.test(norm));
    const hasProblem = GENERAL_PROBLEM_PATTERNS.some((re) => re.test(norm));
    if (
      isVehicleDamaged ||
      isVeryLate ||
      isCannotComplete ||
      isNegativeNotPassing ||
      hasDelay ||
      (hasProblem && !/\b(?:caro|carisimo)\b/.test(norm)) ||
      (hasNews && !/\b(?:normalizado|levantaron\s+el\s+paro|ya\s+circula)\b/.test(norm))
    ) {
      detectedRouteDisruption = true;
    }
    const hasPositive =
      !hasDelay &&
      !isNegativeNotPassing &&
      !isVehicleDamaged &&
      !isCannotComplete &&
      POSITIVE_SERVICE_PATTERNS.some((re) => re.test(norm));

    // Evaluar SUBE (evitando confundir "sube el pasaje/boleto" con tarjeta SUBE si no habla de pago/sistema)
    const mentionsSubeWord = SUBE_TRIGGER_PATTERNS.some((re) => re.test(norm));
    const isPriceRiseVerb = /\bsube\s+(?:el\s+|la\s+)?(?:pasaje|boleto|tarifa|precio)\b/.test(norm);
    const hasSube =
      !isAuto &&
      mentionsSubeWord &&
      (!isPriceRiseVerb || /\b(?:tarjeta|sistema|lector|pagar|maquina|maquinita|funciona|anda)\b/.test(norm));

    let subeMessageState: 'working' | 'failing' | 'info' | null = null;
    if (hasSube) {
      if (SUBE_FAILING_PATTERNS.some((re) => re.test(norm))) {
        subeMessageState = 'failing';
      } else if (SUBE_WORKING_PATTERNS.some((re) => re.test(norm))) {
        subeMessageState = 'working';
      } else {
        subeMessageState = 'info';
      }
    }

    // Evaluar ubicación por donde pasa el colectivo
    const isBusLocationTelemetry = rawText.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]');
    const mentionsLandmark = KNOWN_CORRIDOR_LANDMARKS.some((lm) => norm.includes(lm));
    const hasPassingTrigger = PASSING_LOCATION_TRIGGERS.some((re) => re.test(norm));
    const mentionsBusContext =
      isBusLocationTelemetry ||
      /\b(?:228|colectivo|micro|bondi|unidad|interno|coche|viene|pasando|pasa|doblando|saliendo|llegando)\b/.test(norm);

    const isPassingLocation =
      !isNegativeNotPassing &&
      !hasNews &&
      (isBusLocationTelemetry || (hasPassingTrigger && (mentionsBusContext || mentionsLandmark)));

    // Clasificar sentimiento del mensaje real de usuario
    if (!isAuto) {
      const msgIsNegative =
        hasDelay ||
        subeMessageState === 'failing' ||
        hasProblem ||
        (hasNews && !/\b(?:normalizado|levantaron\s+el\s+paro|ya\s+circula)\b/.test(norm)) ||
        (hasFare && /\b(?:aument|caro|carisimo|subi|bronca|robo)\b/.test(norm));

      const msgIsPositive = !msgIsNegative && (hasPositive || subeMessageState === 'working');

      if (msgIsNegative) negativeCount++;
      else if (msgIsPositive) positiveCount++;
      else neutralCount++;
    }

    // 1) Retrasos por dirección
    if (hasDelay) {
      const parsedMin = extractDelayMinutesFromText(norm);
      if (parsedMin) {
        maxDelayMinFromChat = Math.max(maxDelayMinFromChat, parsedMin);
      } else {
        maxDelayMinFromChat = Math.max(maxDelayMinFromChat, 12);
      }

      const dirLabel = formatDirectionLabel(direction, corridor);

      const insight: ExtractedChatInsight = {
        id: msg.id,
        category: 'delay_direction',
        badge: `⏱️ Demora ${dirLabel}`,
        title: `Retraso reportado ${dirLabel.toLowerCase()}`,
        excerpt,
        author,
        timestampMs: ts,
        ageLabel,
        direction: direction || 'general',
        severity: parsedMin && parsedMin >= 25 ? 'critical' : 'warning',
        source: 'chat',
      };

      if (direction === 'hacia_zarate' && !delayZarate) {
        delayZarate = insight;
      } else if (
        (direction === 'hacia_malvinas' ||
          direction === 'hacia_lujan' ||
          direction === 'hacia_escobar' ||
          direction === 'hacia_once' ||
          direction === 'hacia_escobar_204' ||
          direction === 'hacia_lima') &&
        !delayMalvinas
      ) {
        delayMalvinas = insight;
      } else if (!direction && !delayGeneral) {
        delayGeneral = insight;
      }
      pushDetailed(insight);
    }

    // 2) Por dónde está pasando el colectivo
    if (isPassingLocation && !latestPassingLocation) {
      const dirLabel = formatShortDestArrow(direction);
      const insight: ExtractedChatInsight = {
        id: msg.id,
        category: 'passing_location',
        badge: `📍 Pasando${dirLabel}`,
        title: `Avistamiento en vivo${dirLabel}`,
        excerpt,
        author,
        timestampMs: ts,
        ageLabel,
        direction: direction || 'general',
        severity: 'positive',
        source: 'chat',
      };
      latestPassingLocation = insight;
      pushDetailed(insight);
    }

    // 3) Precios del pasaje
    if (hasFare) {
      const amount = detectFareAmount(rawText);
      const insight: ExtractedChatInsight = {
        id: msg.id,
        category: 'fare_price',
        badge: amount ? `💵 Pasaje ${amount}` : '💵 Tarifa / Pasaje',
        title: amount ? `Precio del pasaje mencionado (${amount})` : 'Comentario sobre precio del pasaje',
        excerpt,
        author,
        timestampMs: ts,
        ageLabel,
        severity: /\b(?:aument|subi|caro)\b/.test(norm) ? 'warning' : 'info',
        source: 'chat',
      };
      if (!latestFareInfo) {
        latestFareInfo = { insight, detectedAmount: amount };
      }
      pushDetailed(insight);
    }

    // 4) Sistema de pago con SUBE
    if (hasSube && subeMessageState) {
      const insight: ExtractedChatInsight = {
        id: msg.id,
        category: 'sube_status',
        badge:
          subeMessageState === 'failing'
            ? '💳 SUBE sin sistema'
            : subeMessageState === 'working'
            ? '💳 SUBE funcionando'
            : '💳 SUBE (consulta/aviso)',
        title:
          subeMessageState === 'failing'
            ? 'Falla reportada para pagar con SUBE'
            : subeMessageState === 'working'
            ? 'Pago con SUBE funcionando'
            : 'Mención sobre sistema SUBE',
        excerpt,
        author,
        timestampMs: ts,
        ageLabel,
        severity:
          subeMessageState === 'failing'
            ? 'critical'
            : subeMessageState === 'working'
            ? 'positive'
            : 'info',
        source: 'chat',
      };
      if (subeStatus.state === 'none') {
        subeStatus = {
          state: subeMessageState,
          label:
            subeMessageState === 'failing'
              ? 'Sin sistema / Falla'
              : subeMessageState === 'working'
              ? 'Funciona normal'
              : 'Mencionada en chat',
          insight,
        };
      }
      pushDetailed(insight);
    }

    // 5) Noticias / Paros / Cortes / Alertas de transporte / No puede completar recorrido
    if (hasNews) {
      const isStrikeOrNoService =
        isCannotComplete ||
        /\b(?:paro|huelga|medida\s+de\s+fuerza|sin\s+servicio|suspendid|no\s+circulan|corte|ruta\s+cortada|accidente|choque)\b/.test(
          norm
        );
      const insight: ExtractedChatInsight = {
        id: msg.id,
        category: 'transport_news',
        badge: isCannotComplete
          ? '🛑 Recorrido interrumpido'
          : isStrikeOrNoService
          ? '🚨 Paro / Corte / Alerta'
          : '📰 Noticia Transporte',
        title: isAdminAlert
          ? 'Comunicado oficial publicado en chat'
          : isCannotComplete
          ? 'Colectivo con inconveniente para completar recorrido'
          : isStrikeOrNoService
          ? 'Alerta de paro, corte o interrupción'
          : 'Novedad sobre el servicio',
        excerpt,
        author,
        timestampMs: ts,
        ageLabel,
        direction: direction || 'general',
        severity: isStrikeOrNoService ? 'critical' : 'warning',
        source: 'chat',
      };
      if (!latestTransportNews) {
        latestTransportNews = insight;
      }
      pushDetailed(insight);
    }

    // 6) Otros comentarios de problemas en el transporte (incluyendo unidad dañada/averiada)
    if (!hasDelay && !hasNews && subeMessageState !== 'failing' && hasProblem) {
      const insight: ExtractedChatInsight = {
        id: msg.id,
        category: 'transport_issue',
        badge: isVehicleDamaged ? '🔧 Vehículo dañado / averiado' : '⚠️ Reporte servicio',
        title: isVehicleDamaged ? 'Unidad dañada o con falla mecánica' : 'Comentario sobre el estado del viaje',
        excerpt,
        author,
        timestampMs: ts,
        ageLabel,
        direction: direction || 'general',
        severity: isVehicleDamaged ? 'critical' : 'warning',
        source: 'chat',
      };
      if (!latestTransportIssue || isVehicleDamaged) {
        latestTransportIssue = insight;
      }
      pushDetailed(insight);
    }
  }

  // Enriquecer con eventos reales activos del mapa cuando complementan dirección o ubicación
  for (const ev of activeEvents) {
    const ts = ev.createdAtMs || nowTs;
    const ageLabel = formatRelativeAgeLabel(ts, nowTs);
    const evDir:
      | 'hacia_zarate'
      | 'hacia_malvinas'
      | 'hacia_lujan'
      | 'hacia_escobar'
      | 'hacia_once'
      | 'hacia_escobar_204'
      | 'hacia_lima'
      | 'general' =
      ev.direction === 'hacia_zarate' ||
      ev.direction === 'hacia_malvinas' ||
      ev.direction === 'hacia_lujan' ||
      ev.direction === 'hacia_escobar' ||
      ev.direction === 'hacia_once' ||
      ev.direction === 'hacia_escobar_204' ||
      ev.direction === 'hacia_lima'
        ? ev.direction
        : 'general';
    const dirLabel = formatDirectionLabel(evDir === 'general' ? undefined : evDir, corridor);

    if (
      (ev.type === 'late' || ev.type === 'missed' || ev.type === 'traffic') &&
      (!delayZarate || !delayMalvinas || !delayGeneral)
    ) {
      const place = ev.streetAddress ? ` en ${ev.streetAddress}` : '';
      const rawExtra =
        ev.description && ev.description.trim() !== (ev.title || '').trim()
          ? ` · ${ev.description.trim()}`
          : '';
      const summaryText = `${ev.title}${place}${rawExtra}`;
      const insight: ExtractedChatInsight = {
        id: `ev_${ev.id}`,
        category: 'delay_direction',
        badge: `⏱️ Demora ${dirLabel}`,
        title: `${ev.title}${place}`,
        excerpt: makeConciseExcerpt(summaryText),
        author: ev.reportedBy || 'Comunidad',
        timestampMs: ts,
        ageLabel,
        direction: evDir,
        severity: ev.type === 'missed' ? 'critical' : 'warning',
        source: 'event',
      };
      if (evDir === 'hacia_zarate' && !delayZarate) delayZarate = insight;
      else if (
        (evDir === 'hacia_malvinas' ||
          evDir === 'hacia_lujan' ||
          evDir === 'hacia_escobar' ||
          evDir === 'hacia_once' ||
          evDir === 'hacia_escobar_204' ||
          evDir === 'hacia_lima') &&
        !delayMalvinas
      ) {
        delayMalvinas = insight;
      } else if (evDir === 'general' && !delayGeneral) delayGeneral = insight;
      pushDetailed(insight);
    } else if (ev.type === 'bus_location' && !latestPassingLocation) {
      const place = ev.streetAddress || ev.description || 'en recorrido en vivo';
      const arrowTag = formatShortDestArrow(evDir === 'general' ? undefined : evDir);
      const insight: ExtractedChatInsight = {
        id: `ev_${ev.id}`,
        category: 'passing_location',
        badge: `📍 Pasando${arrowTag}`,
        title: `GPS activo ${dirLabel}`,
        excerpt: makeConciseExcerpt(place),
        author: ev.reportedBy || 'Pasajero/Chofer',
        timestampMs: ts,
        ageLabel,
        direction: evDir,
        severity: 'positive',
        source: 'event',
      };
      latestPassingLocation = insight;
      pushDetailed(insight);
    } else if (
      (ev.type === 'breakdown' ||
        ev.type === 'accident' ||
        ev.type === 'danger' ||
        ev.type === 'inundacion' ||
        ev.type === 'corte') &&
      !latestTransportNews
    ) {
      const place = ev.streetAddress ? ` (${ev.streetAddress})` : '';
      const rawExtra =
        ev.description && ev.description.trim() !== (ev.title || '').trim()
          ? ` · ${ev.description.trim()}`
          : '';
      const insight: ExtractedChatInsight = {
        id: `ev_${ev.id}`,
        category: 'transport_news',
        badge: '🚨 Alerta en corredor',
        title: `${ev.title}${place}`,
        excerpt: makeConciseExcerpt(`${ev.title}${place}${rawExtra}`),
        author: ev.reportedBy || 'Comunidad',
        timestampMs: ts,
        ageLabel,
        direction: evDir,
        severity: 'critical',
        source: 'event',
      };
      latestTransportNews = insight;
      pushDetailed(insight);
    } else if (ev.type === 'control') {
      const place = ev.streetAddress ? ` (${ev.streetAddress})` : '';
      const insight: ExtractedChatInsight = {
        id: `ev_${ev.id}`,
        category: 'transport_issue',
        badge: '👮 Control vehicular',
        title: `${ev.title}${place}`,
        excerpt: makeConciseExcerpt(`${ev.title}${place}`),
        author: ev.reportedBy || 'Comunidad',
        timestampMs: ts,
        ageLabel,
        direction: evDir,
        severity: 'warning',
        source: 'event',
      };
      if (!latestTransportIssue) latestTransportIssue = insight;
      pushDetailed(insight);
    } else if (ev.type === 'moving') {
      positiveCount++;
      const place = ev.streetAddress ? ` (${ev.streetAddress})` : '';
      const insight: ExtractedChatInsight = {
        id: `ev_${ev.id}`,
        category: 'passing_location',
        badge: '⚡ Servicio fluido',
        title: `${ev.title}${place}`,
        excerpt: makeConciseExcerpt(`${ev.title}${place}`),
        author: ev.reportedBy || 'Comunidad',
        timestampMs: ts,
        ageLabel,
        direction: evDir,
        severity: 'positive',
        source: 'event',
      };
      if (!latestPassingLocation) latestPassingLocation = insight;
      pushDetailed(insight);
    }
  }

  // Ordenar hallazgos reales por relevancia/recencia
  detailedInsights.sort((a, b) => b.timestampMs - a.timestampMs);

  const hasRealData = realChatMessages.length > 0 || activeEvents.length > 0;

  let tone: LiveSentimentTone = 'sin_datos';
  let statusBadge = '⚪ Sin reportes';
  let statusShortLabel = 'Sin mensajes recientes';
  let score: number | null = null;
  let estimatedDelayMinutes: number | null = null;

  if (hasRealData) {
    let rawScore = 68;
    rawScore += positiveCount * 9;
    rawScore -= negativeCount * 14;
    if (latestTransportNews?.severity === 'critical') rawScore -= 28;
    else if (latestTransportNews) rawScore -= 14;
    if (subeStatus.state === 'failing') rawScore -= 12;
    if (delayZarate || delayMalvinas || delayGeneral) rawScore -= 10;

    for (const ev of activeEvents.slice(0, 8)) {
      if (
        ev.type === 'breakdown' ||
        ev.type === 'accident' ||
        ev.type === 'danger' ||
        ev.type === 'inundacion' ||
        ev.type === 'corte'
      ) {
        rawScore -= 20;
      } else if (ev.type === 'late' || ev.type === 'missed' || ev.type === 'traffic' || ev.type === 'control') {
        rawScore -= 12;
      } else if (ev.type === 'moving' || ev.type === 'bus_location') {
        rawScore += 6;
      }
    }

    score = Math.max(5, Math.min(98, Math.round(rawScore)));

    if (maxDelayMinFromChat > 0) {
      estimatedDelayMinutes = maxDelayMinFromChat;
    } else if (
      activeEvents.some(
        (e) =>
          e.type === 'late' ||
          e.type === 'missed' ||
          e.type === 'breakdown' ||
          e.type === 'accident' ||
          e.type === 'corte' ||
          e.type === 'inundacion'
      )
    ) {
      estimatedDelayMinutes = 15;
    } else if (activeEvents.some((e) => e.type === 'traffic' || e.type === 'control')) {
      estimatedDelayMinutes = 8;
    } else if (negativeCount > 0 || positiveCount > 0) {
      estimatedDelayMinutes = 0;
    }

    const hasCriticalNews = latestTransportNews?.severity === 'critical';
    const hasAlerts =
      Boolean(delayZarate || delayMalvinas || delayGeneral) ||
      subeStatus.state === 'failing' ||
      Boolean(latestTransportIssue) ||
      Boolean(latestTransportNews) ||
      negativeCount > positiveCount;

    if (hasCriticalNews || score < 40) {
      tone = 'critico';
      statusBadge = '🔴 Crítico';
      statusShortLabel = 'Alerta crítica en vivo';
    } else if (hasAlerts || score < 65) {
      tone = 'alerta';
      statusBadge = '🟡 Alertas';
      statusShortLabel = 'Demoras o novedades';
    } else if (positiveCount > 0 || latestPassingLocation || subeStatus.state === 'working') {
      tone = 'positivo';
      statusBadge = '🟢 Fluido';
      statusShortLabel = 'Sentimiento positivo';
    } else {
      tone = 'neutro';
      statusBadge = '💬 En vivo';
      statusShortLabel = 'Actividad comunitaria';
    }
  }

  // Enriquecer detección con eventos activos de mapa
  if (activeEvents.some((ev) => ev.type === 'breakdown' || ev.type === 'accident')) {
    detectedVehicleDamaged = true;
  }
  if (activeEvents.some((ev) => ev.type === 'missed' || ev.type === 'danger' || ev.type === 'corte' || ev.type === 'inundacion')) {
    detectedCannotCompleteRoute = true;
  }
  if ((estimatedDelayMinutes ?? 0) >= 15 || activeEvents.some((ev) => ev.type === 'late')) {
    detectedVeryLate = true;
  }

  // Evaluar disponibilidad real de prestadores registrados y ecosistema Viaje Compartido
  const activeProviders = (mobilityContext?.availableTaxis || []).filter(
    (t) =>
      t.status === 'active' &&
      (!t.endsAt || t.endsAt > nowTs) &&
      t.disponibilidad !== 'en_pausa' &&
      t.isOnline !== false
  );
  const activeAutos = activeProviders.filter((t) => resolveListingServiceType(t) === 'auto');
  const availableProviders = activeProviders.filter((t) => t.disponibilidad !== 'ocupado');
  const availableAutos = availableProviders.filter((t) => resolveListingServiceType(t) === 'auto');
  const availableMotos = availableProviders.filter((t) => resolveListingServiceType(t) === 'moto');
  const availableDeliveries = availableProviders.filter(
    (t) => resolveListingServiceType(t) === 'delivery'
  );
  const availableFletes = availableProviders.filter(
    (t) => resolveListingServiceType(t) === 'flete'
  );

  const svcRank = (t: TaxiListing): number => {
    const svc = resolveListingServiceType(t);
    if (svc === 'auto') return 4;
    if (svc === 'moto') return 3;
    if (svc === 'delivery') return 2;
    return 1;
  };
  const sortedProviders = [...availableProviders].sort((a, b) => {
    const rDiff = svcRank(b) - svcRank(a);
    if (rDiff !== 0) return rDiff;
    return (b.indiceSeguridad ?? 90) - (a.indiceSeguridad ?? 90);
  });
  const topProvider = sortedProviders[0] || null;

  const activeViajantesCount = (mobilityContext?.viajesProgramados || []).filter(
    (v) =>
      v.estado === 'activo' &&
      !v.solicitudVinculadaId &&
      !isViajeProgramadoExpired(v, nowTs)
  ).length;
  const openSharedRequestsCount = (mobilityContext?.activeRequests || []).filter(
    (s) =>
      s.estado === 'pendiente' &&
      s.tipoVehiculoRequerido === 'auto' &&
      Boolean(s.viajeCompartido) &&
      !s.viajanteId &&
      !isSolicitudExpired(s, nowTs)
  ).length;

  const hasAutoTaxiForSharing = activeAutos.length > 0;

  const hasDisruption =
    detectedVehicleDamaged ||
    detectedVeryLate ||
    detectedCannotCompleteRoute ||
    detectedNotPassing ||
    detectedRouteDisruption ||
    tone === 'critico' ||
    tone === 'alerta';

  const disruptionType: DisruptionCategory = detectedVehicleDamaged
    ? 'vehicle_damaged'
    : detectedCannotCompleteRoute
    ? 'cannot_complete_route'
    : detectedVeryLate
    ? 'very_late'
    : hasDisruption
    ? 'delay_or_issue'
    : 'normal';

  const disruptionTitle =
    disruptionType === 'vehicle_damaged'
      ? 'Desperfecto o falla reportada en la unidad'
      : disruptionType === 'cannot_complete_route'
      ? 'Inconveniente en el recorrido del colectivo'
      : detectedNotPassing && !detectedVeryLate
      ? 'El colectivo no pasó o presenta demoras en la parada'
      : disruptionType === 'very_late'
      ? 'Atrasos o demoras importantes hacia la parada'
      : disruptionType === 'delay_or_issue'
      ? 'Demora o inconveniente detectado en el recorrido'
      : 'Acompañamiento preventivo IA activo';

  const availableBreakdownText = formatProvidersBreakdown({
    auto: availableAutos.length,
    moto: availableMotos.length,
    delivery: availableDeliveries.length,
    flete: availableFletes.length,
  });

  const providersSummaryText =
    availableProviders.length > 0
      ? `Hay ${availableProviders.length} prestador${availableProviders.length === 1 ? '' : 'es'} habilitado${availableProviders.length === 1 ? '' : 's'} disponible${availableProviders.length === 1 ? '' : 's'} ahora (${availableBreakdownText}).`
      : activeProviders.length > 0
      ? `Hay ${activeProviders.length} prestador(es) en servicio activo en la zona; podés emitir tu solicitud prioritaria en Taxis & Motos.`
      : 'Podés emitir tu solicitud de Transporte Alternativo para alertar al instante a los prestadores habilitados.';

  const safetyMessage = hasDisruption
    ? 'No estás solo en la parada: UPPA IA monitorea tu recorrido y te ofrece traslado verificado para que viajes seguro en todo momento.'
    : 'UPPA IA analiza el chat en tiempo real y mantiene lista tu red de respaldo verificada para que viajes con total tranquilidad.';

  const sharedRideSuggestion = hasAutoTaxiForSharing
    ? `Pedí un Auto Taxi y activá "Viaje Compartido" como Pasajero para sumar a un Viajante${
        activeViajantesCount > 0 ? ` (${activeViajantesCount} viaje(s) programado(s) en la red)` : ''
      } y reducir la tarifa.`
    : 'El Viaje Compartido se habilita cuando hay al menos un prestador de Auto Taxi activo; mientras tanto podés pedir transporte individual o viajar en Moto Taxi.';

  const combinedRidePlanText =
    hasAutoTaxiForSharing && availableAutos.length > 0
      ? `Con ${activeAutos.length} Auto Taxi habilitado(s) (${
          topProvider && resolveListingServiceType(topProvider) === 'auto'
            ? `${topProvider.driverName} · ${topProvider.vehicleModel}`
            : 'unidades verificadas'
        }), generás el pedido de Auto Taxi como Pasajero con Viaje Compartido para sumar a un Viajante y reducir la tarifa.`
      : hasAutoTaxiForSharing
      ? `Hay ${activeAutos.length} Auto Taxi activo(s): al pedir Auto Taxi con Viaje Compartido habilitás el emparejamiento con Viajantes.`
      : 'Cuando haya prestadores con Auto Taxi activos, podrás pedir Auto Taxi y sumar un Viaje Compartido con Viajante para dividir gastos.';

  const aiMobilityAdvisory: AiMobilityAdvisory = {
    hasDisruption,
    disruptionType,
    disruptionTitle,
    safetyMessage,
    alternativeSuggestion: providersSummaryText,
    sharedRideSuggestion,
    combinedRidePlanText,
    totalRegisteredProviders: activeProviders.length,
    availableProvidersCount: availableProviders.length,
    availableAutoCount: availableAutos.length,
    availableMotoCount: availableMotos.length,
    availableDeliveryCount: availableDeliveries.length,
    availableFleteCount: availableFletes.length,
    featuredProvider: topProvider
      ? {
          id: topProvider.id,
          name: topProvider.driverName,
          vehicleType: topProvider.vehicleType,
          serviceType: resolveListingServiceType(topProvider),
          vehicleModel: topProvider.vehicleModel,
          seats: topProvider.asientos || (topProvider.vehicleType === 'moto' ? 1 : 4),
          safetyIndex: typeof topProvider.indiceSeguridad === 'number' ? topProvider.indiceSeguridad : null,
          zone: topProvider.zone,
        }
      : null,
    activeViajantesCount,
    openSharedRequestsCount,
    canCreateCombinedSharedRide: hasAutoTaxiForSharing,
  };

  // Titular 100% real para Lectura IA (sin inventar datos)
  let bannerHeadline =
    availableProviders.length > 0
      ? `Monitoreo IA activo · ${availableProviders.length} prestador(es) habilitado(s) disponibles y Viaje Compartido listo para reducir tarifas.`
      : 'Sin reportes recientes en el chat comunitario ni alertas activas.';
  if (hasRealData) {
    const parts: string[] = [];
    if (detectedVehicleDamaged) {
      parts.push('🔧 IA detecta unidad dañada/averiada en el chat');
    } else if (detectedCannotCompleteRoute) {
      parts.push('🛑 IA detecta inconveniente para completar el recorrido');
    } else if (detectedVeryLate) {
      parts.push('⏱️ IA detecta demora importante hacia la parada');
    }

    if (latestTransportNews) {
      parts.push(`${latestTransportNews.badge}: "${latestTransportNews.excerpt}" (${latestTransportNews.ageLabel})`);
    }
    if (delayZarate) {
      parts.push(`Retraso a Zárate: "${delayZarate.excerpt}" (${delayZarate.ageLabel})`);
    }
    if (delayMalvinas) {
      const returnDestName =
        corridor === 'zarate-lujan'
          ? 'Luján'
          : corridor === 'zarate-escobar' || corridor === 'linea-204'
          ? 'Escobar'
          : corridor === 'linea-194'
          ? 'Once'
          : corridor === 'lima-zarate'
          ? 'Lima'
          : 'Malvinas';
      parts.push(`Retraso a ${returnDestName}: "${delayMalvinas.excerpt}" (${delayMalvinas.ageLabel})`);
    }
    if (!delayZarate && !delayMalvinas && delayGeneral) {
      parts.push(`Demora reportada: "${delayGeneral.excerpt}" (${delayGeneral.ageLabel})`);
    }
    if (latestPassingLocation) {
      parts.push(`Pasando por: "${latestPassingLocation.excerpt}" (${latestPassingLocation.ageLabel})`);
    }
    if (subeStatus.state !== 'none' && subeStatus.insight) {
      parts.push(`SUBE (${subeStatus.label}): "${subeStatus.insight.excerpt}" (${subeStatus.insight.ageLabel})`);
    }
    if (latestFareInfo) {
      parts.push(
        `Pasaje${latestFareInfo.detectedAmount ? ` ${latestFareInfo.detectedAmount}` : ''}: "${latestFareInfo.insight.excerpt}" (${latestFareInfo.insight.ageLabel})`
      );
    }
    if (parts.length === 0 && latestTransportIssue) {
      parts.push(`Reporte: "${latestTransportIssue.excerpt}" (${latestTransportIssue.ageLabel})`);
    }
    if (parts.length === 0 && activeEvents.length > 0) {
      parts.push(`${activeEvents.length} reporte(s) activo(s) en el corredor`);
    }

    if (hasDisruption) {
      if (availableProviders.length > 0) {
        parts.push(
          `🚕 Sugerencia IA: ${availableProviders.length} prestador(es) disponible(s) (${availableBreakdownText})`
        );
      } else {
        parts.push('🚕 Sugerencia IA: Pedí Transporte Alternativo seguro');
      }
      parts.push('🤝 Usá Viaje Compartido (Pasajero + Viajante) para reducir la tarifa');
    }

    bannerHeadline = parts.join(' · ');
  }

  return {
    hasRealData,
    tone,
    statusBadge,
    statusShortLabel,
    score,
    evaluatedChatCount: realChatMessages.length,
    userChatCount,
    activeEventsCount: activeEvents.length,
    positiveCount,
    negativeCount,
    neutralCount,
    estimatedDelayMinutes,
    delaysByDirection: {
      haciaZarate: delayZarate,
      haciaMalvinas: delayMalvinas,
      general: delayGeneral,
    },
    latestPassingLocation,
    latestFareInfo,
    subeStatus,
    latestTransportNews,
    latestTransportIssue,
    aiMobilityAdvisory,
    bannerHeadline,
    detailedInsights: detailedInsights.slice(0, 8),
  };
}

export function computeLineSentiment(messages: ChatMessage[], events: MapEvent[]): SentimentAnalysis {
  const mappedChats: MensajeChatFirestore[] = (messages || []).map((m) => ({
    id: m.id,
    salaId: m.channel || 'general',
    usuarioId: m.userId,
    nombreUsuario: m.userName,
    texto: m.content,
    rol: m.userRole || 'pasajero',
    enviadoEn: Date.now(),
  }));

  const live = analyzeLiveCommunityChat(mappedChats, events);

  let status: 'normal' | 'delayed' | 'critical' = 'normal';
  let label = live.hasRealData ? live.statusBadge : '⚪ Sin reportes recientes';
  let subtext = live.bannerHeadline;

  if (live.tone === 'critico') {
    status = 'critical';
  } else if (live.tone === 'alerta') {
    status = 'delayed';
  }

  const totalEvaluated = Math.max(1, live.positiveCount + live.negativeCount);
  return {
    status,
    label,
    subtext,
    score: live.score ?? 50,
    delayMinutesEstimated: live.estimatedDelayMinutes ?? 0,
    positiveRatio: live.hasRealData ? Math.round((live.positiveCount / totalEvaluated) * 100) : 0,
    negativeRatio: live.hasRealData ? Math.round((live.negativeCount / totalEvaluated) * 100) : 0,
    urgentAlertsCount: live.activeEventsCount,
    confidenceScore: live.hasRealData ? Math.min(99, 60 + live.evaluatedChatCount * 5 + live.activeEventsCount * 6) : 0,
  };
}
