import { MapEvent, MensajeChatFirestore } from '../types';
import {
  ColectoraTrafficStage,
  ColectoraTrafficTheme,
  COLECTORA_TRAFFIC_THEMES,
  getMinDistanceMetersToColectora,
} from '../data/colectoraCircuitRoute';
import { isMapEventExpired } from './eventExpiration';
import {
  getMessageTimestampMs,
  isRealChatMessage,
  isRealCommunityReport,
} from '../services/realtimeFirebaseService';
import { extractAnalyzableChatText } from './chatTextAnalysisGuard';

function normalizeForMatch(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9°º\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ColectoraTrafficStatus extends ColectoraTrafficTheme {
  score: number;
  reportsCount: number;
  chatSignalsCount: number;
  totalSignalsCount: number;
  clearSignalsCount: number;
  stageCounts: Record<ColectoraTrafficStage, number>;
  densityFactor: number;
  vehiclesCount: number;
  vehicleMix: { cars: number; buses: number; motos: number };
  speedCycleSec: number;
  consensusLabel: string;
  isSentimentConsensus: boolean;
  hasNewerPositiveOverride: boolean;
  latestPositiveReason?: string;
  latestPositiveTs?: number;
  displacedAlertReasons: string[];
  summary: string;
  reasons: string[];
  updatedAtMs: number;
}

const COLECTORA_LOCATION_KEYWORDS = [
  'colectora',
  'circuito colectora',
  'rotonda macdonald',
  'rotonda mcdonald',
  'macdonald',
  'mcdonald',
  'panamericana',
  'ramal campana',
  'acceso campana',
  'rotonda',
  'bajada',
  'km 74',
  'km 75',
  'ruta 9',
];

const SEVERE_KEYWORDS = [
  'congestion severa',
  'transito severo',
  'severo',
  'severa',
  'colapsad',
  'totalmente trabad',
  'transito detenido',
  'parado total',
  'corte total',
  'cortad',
  'bloquead',
  'no avanza',
  'choque',
  'accidente',
  'siniestro',
  'inundad',
  'anegad',
  'imposible pasar',
  'fuerza mayor',
  'arbol caido',
  'poste caido',
  'cable caido',
  'incendio',
  'derrumbe',
  'interrumpid',
  'corte de luz',
  'granizo',
  'viento fuerte',
];

const DENSE_KEYWORDS = [
  'transito denso',
  'denso',
  'embotellamiento',
  'mucha cola',
  'cola larga',
  'muy lento',
  'a paso de hombre',
  'trabad',
  'atascad',
  'super lento',
  're lento',
  'demora larga',
  'pesado',
  'congestion',
];

const MODERATE_KEYWORDS = [
  'transito moderado',
  'moderado',
  'cargado',
  'un poco lento',
  'algo lento',
  'algo de cola',
  'demora leve',
  'demorado',
  'con demora',
  'lento pero avanza',
  'trafico',
  'transito',
];

const FLUID_KEYWORDS = [
  'transito fluido',
  'fluido y constante',
  'circulacion constante',
  'buena circulacion',
  'circula constante',
  'despejad',
  'libre',
  'sin demoras',
  'sin inconvenientes',
  'circula bien',
  'circula normal',
  'todo normal',
  'fluido',
  'fluida',
  'constante',
  'normalizad',
  'avanza bien',
  'agil',
  'rapido',
  'limpio',
];

const STAGE_SEVERITY: Record<ColectoraTrafficStage, number> = {
  fluido: 0,
  moderado: 1,
  denso: 2,
  severa: 3,
};

function containsAny(normText: string, phrases: string[]): boolean {
  return phrases.some((p) => normText.includes(p));
}

function isColectoraTaggedEvent(ev: MapEvent): boolean {
  const combined = normalizeForMatch(
    `${ev.title || ''} ${ev.description || ''} ${ev.streetAddress || ''}`
  );
  if (
    combined.includes('colectora') ||
    combined.includes('circuito colectora') ||
    combined.includes('macdonald') ||
    combined.includes('mcdonald') ||
    combined.includes('rotonda macdonald')
  ) {
    return true;
  }
  if (Number.isFinite(ev.lat) && Number.isFinite(ev.lng)) {
    return getMinDistanceMetersToColectora(ev.lat, ev.lng) <= 900;
  }
  return false;
}

export function isColectoraMapEvent(ev: MapEvent): boolean {
  return isColectoraTaggedEvent(ev);
}

const NEGATED_FLUID_PATTERN =
  /\b(no esta fluido|no fluido|no fluida|nada fluido|nada fluida|poco fluido|poco fluida|sin fluidez|dejo de estar fluido)\b/;
const CLEAR_ROAD_PATTERN =
  /\b(sin transito|sin trafico|sin demoras|sin demora|sin cola|sin congestion|nada de transito|nada de trafico|ya no hay transito|ya no hay trafico)\b/;
const NEGATED_INCIDENT_PATTERN =
  /\b(?:sin|ya no hay|no hay|no hubo|ningun|ninguna)\s+(?:(?:ningun|ninguna|mas|otro|otra|un|una)\s+)?(?:choque\w*|accidente\w*|siniestro\w*|corte\w*|cortad\w*|bloque\w*|embotellamiento\w*|congestion\w*|atasc\w*|demora\w*|cola\w*|trafico|transito|inconveniente\w*|problema\w*|incidente\w*|peligro\w*)(?:\s+(?:ni|o)\s+(?:choque\w*|accidente\w*|siniestro\w*|corte\w*|embotellamiento\w*|congestion\w*|demora\w*|cola\w*|trafico|transito|inconveniente\w*|problema\w*))*/g;

function classifyTextStage(normText: string): ColectoraTrafficStage | null {
  if (!normText) return null;
  if (NEGATED_FLUID_PATTERN.test(normText)) return 'moderado';

  const hasClearRoadPhrase = CLEAR_ROAD_PATTERN.test(normText);
  const sanitizedForHazards = normText.replace(NEGATED_INCIDENT_PATTERN, ' ').replace(/\s+/g, ' ').trim();

  if (containsAny(sanitizedForHazards, SEVERE_KEYWORDS)) return 'severa';
  if (containsAny(sanitizedForHazards, DENSE_KEYWORDS)) return 'denso';
  if (hasClearRoadPhrase || containsAny(normText, FLUID_KEYWORDS)) return 'fluido';
  if (containsAny(sanitizedForHazards, MODERATE_KEYWORDS)) return 'moderado';
  return null;
}

function classifyMapEventStage(ev: MapEvent): ColectoraTrafficStage | null {
  const normText = normalizeForMatch(`${ev.title || ''} ${ev.description || ''}`);
  const textStage = classifyTextStage(normText);
  if (textStage) return textStage;

  switch (ev.type) {
    case 'accident':
    case 'corte':
    case 'inundacion':
      return 'severa';
    case 'traffic':
    case 'breakdown':
      return 'denso';
    case 'moving':
      return 'fluido';
    case 'late':
    case 'control':
    case 'danger':
    case 'missed':
      return 'moderado';
    case 'bus_location':
      if (typeof ev.velocidadKmH === 'number' && ev.velocidadKmH > 0) {
        if (ev.velocidadKmH <= 12) return 'denso';
        if (ev.velocidadKmH <= 24) return 'moderado';
        if (ev.velocidadKmH >= 40) return 'fluido';
      }
      return null;
    default:
      return 'moderado';
  }
}

interface TrafficSignalSample {
  stage: ColectoraTrafficStage;
  severity: number;
  weight: number;
  source: 'map' | 'chat';
  reason: string;
  ts: number;
}

/**
 * Calcula en vivo el estadio de tránsito del Circuito Colectora / Rotonda Macdonald:
 * - Si hay un reporte positivo (tránsito fluido y constante) posterior a alertas previas en el mismo lugar,
 *   desplaza la urgencia activa a normalidad (Verde) conservando las alertas previas en displacedAlertReasons.
 * - Si hay múltiples reportes y/o mensajes vigentes sin desplazamiento posterior, ejecuta análisis de sentimiento
 *   ponderado por recencia, confirmaciones y coincidencia temática.
 */
export function computeColectoraTrafficStatus(
  events: MapEvent[] = [],
  chatMessages: MensajeChatFirestore[] = [],
  nowMs: number = Date.now()
): ColectoraTrafficStatus {
  const CHAT_WINDOW_MS = 35 * 60 * 1000;

  const signals: TrafficSignalSample[] = [];
  let reportsCount = 0;
  let chatSignalsCount = 0;
  let clearSignalsCount = 0;

  // 1. Reportes activos vigentes en el mapa (1 voto vigente por usuario en Rotonda Macdonald)
  const activeEvents = (events || [])
    .filter((ev) => isRealCommunityReport(ev) && !isMapEventExpired(ev, nowMs))
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  const seenRotondaUsers = new Set<string>();
  for (const ev of activeEvents) {
    if (!isColectoraTaggedEvent(ev)) continue;

    const isDedicatedRotondaReport = /rotonda|macdonald|mcdonald|colectora/i.test(
      `${ev.title || ''} ${ev.description || ''}`
    );
    if (isDedicatedRotondaReport) {
      const userKey = String(ev.reportedByUserId || ev.reportedBy || ev.id).toLowerCase().trim();
      if (seenRotondaUsers.has(userKey)) continue;
      seenRotondaUsers.add(userKey);
    }

    const stage = classifyMapEventStage(ev);
    if (!stage) continue;

    const evMs = ev.createdAtMs || (typeof ev.reportedAt === 'number' ? ev.reportedAt : nowMs);
    const ageMin = Math.max(0, (nowMs - evMs) / 60000);
    const recencyWeight = Math.max(0.45, 1 - ageMin / 150);
    const confirmationsBoost = 1 + Math.min(ev.confirmations || 0, 5) * 0.15;

    reportsCount++;
    if (stage === 'fluido') clearSignalsCount++;

    signals.push({
      stage,
      severity: STAGE_SEVERITY[stage],
      weight: recencyWeight * confirmationsBoost,
      source: 'map',
      reason: `Mapa: ${ev.title || COLECTORA_TRAFFIC_THEMES[stage].label}`,
      ts: evMs,
    });
  }

  // 2. Mensajes reales del chat comunitario (últimos 35 min · SOLO texto escrito, ignora fotos/imágenes)
  const recentChats = (chatMessages || [])
    .filter((m) => isRealChatMessage(m))
    .map((m) => ({
      msg: m,
      rawText: extractAnalyzableChatText(m),
      ts: getMessageTimestampMs(m.enviadoEn),
    }))
    .filter(({ rawText, ts }) => Boolean(rawText) && nowMs - ts <= CHAT_WINDOW_MS)
    .sort((a, b) => b.ts - a.ts);

  for (const { rawText, ts } of recentChats) {
    if (
      rawText.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]') ||
      rawText.startsWith('📢 [EVENTO EN VIVO]')
    ) {
      continue;
    }

    const norm = normalizeForMatch(rawText);
    const mentionsZone = containsAny(norm, COLECTORA_LOCATION_KEYWORDS);

    const chatStage = classifyTextStage(norm);

    if (!chatStage) continue;
    if (!mentionsZone && chatStage !== 'severa' && chatStage !== 'denso') continue;

    const ageMin = Math.max(0, (nowMs - ts) / 60000);
    const recencyWeight = Math.max(0.4, 1 - ageMin / 42);
    const zoneMultiplier =
      norm.includes('colectora') ||
      norm.includes('rotonda') ||
      norm.includes('macdonald') ||
      norm.includes('mcdonald')
        ? 1.3
        : mentionsZone
        ? 0.95
        : 0.55;

    chatSignalsCount++;
    if (chatStage === 'fluido') clearSignalsCount++;

    const snippet = rawText.length > 52 ? `${rawText.slice(0, 49)}...` : rawText;
    signals.push({
      stage: chatStage,
      severity: STAGE_SEVERITY[chatStage],
      weight: recencyWeight * zoneMultiplier,
      source: 'chat',
      reason: `Chat: "${snippet}"`,
      ts,
    });
  }

  // Conteo real de opiniones por estadio (reportes de mapa + señales recientes del chat)
  const stageCounts: Record<ColectoraTrafficStage, number> = {
    fluido: 0,
    moderado: 0,
    denso: 0,
    severa: 0,
  };
  for (const s of signals) {
    stageCounts[s.stage]++;
  }
  const totalSignalsCount = signals.length;

  // Análisis equilibrado entre múltiples reportes:
  // - Si hay 1 solo reporte vigente, se respeta y muestra exactamente ese estadio y color.
  // - Si hay un reporte "fluido" más reciente que alertas viejas (> 45 min) o el peso fluido supera claramente al de alertas,
  //   se normaliza a Fluido (Verde) conservando la trazabilidad en displacedAlertReasons.
  // - En el resto de los casos con varios reportes, se pondera cada opinión por recencia, confirmaciones y zona
  //   para obtener el mejor resultado representativo y su color correspondiente.
  const fluidSignals = signals.filter((s) => s.stage === 'fluido').sort((a, b) => b.ts - a.ts);
  const alertSignals = signals.filter((s) => s.stage !== 'fluido').sort((a, b) => b.ts - a.ts);
  const latestFluid = fluidSignals[0];
  const latestAlert = alertSignals[0];

  const fluidWeightSum = fluidSignals.reduce((acc, s) => acc + s.weight, 0);
  const alertWeightSum = alertSignals.reduce((acc, s) => acc + s.weight, 0);
  const alertOlderThan45Min = Boolean(
    latestFluid && latestAlert && latestFluid.ts - latestAlert.ts >= 45 * 60 * 1000
  );

  const hasNewerPositiveOverride = Boolean(
    latestFluid &&
      (!latestAlert ||
        (latestFluid.ts > latestAlert.ts &&
          (alertOlderThan45Min || fluidWeightSum >= alertWeightSum * 1.15)))
  );
  const displacedAlertReasons = hasNewerPositiveOverride
    ? alertSignals.map((s) => s.reason).slice(0, 4)
    : [];

  let finalStage: ColectoraTrafficStage = 'fluido';
  let finalScore = 0;
  let densityFactor = 0.08;
  let isSentimentConsensus = false;

  if (signals.length === 0) {
    finalStage = 'fluido';
    finalScore = 0;
    densityFactor = 0.08;
  } else if (signals.length === 1) {
    // Un solo reporte de un usuario: cambia el color del recorrido exactamente al estado reportado
    finalStage = signals[0].stage;
    finalScore = STAGE_SEVERITY[finalStage];
    densityFactor =
      finalStage === 'fluido'
        ? 0.08
        : finalStage === 'moderado'
        ? 0.42
        : finalStage === 'denso'
        ? 0.72
        : 0.94;
    isSentimentConsensus = false;
  } else if (hasNewerPositiveOverride) {
    finalStage = 'fluido';
    finalScore = 0;
    densityFactor = alertSignals.length > 0 ? 0.16 : 0.08;
    isSentimentConsensus = true;
  } else {
    // Múltiples reportes / mensajes: análisis ponderado por recencia, confirmaciones y coincidencia de zona
    isSentimentConsensus = true;
    let weightedSum = 0;
    let totalWeight = 0;
    for (const s of signals) {
      weightedSum += s.severity * s.weight;
      totalWeight += s.weight;
    }
    finalScore = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) / 100 : 0;
    densityFactor = Math.max(0.08, Math.min(1, finalScore / 3));

    if (finalScore >= 2.25) {
      finalStage = 'severa';
    } else if (finalScore >= 1.35) {
      finalStage = 'denso';
    } else if (finalScore >= 0.55) {
      finalStage = 'moderado';
    } else {
      finalStage = 'fluido';
    }
  }

  // Cantidad y velocidad de vehículos animados en la rotonda según el equilibrio real de opiniones
  const consensusBoost =
    finalStage === 'severa' && stageCounts.severa >= 3
      ? 2
      : finalStage === 'denso' && stageCounts.denso + stageCounts.severa >= 3
      ? 1
      : 0;
  const rawVehicles = Math.round(4 + densityFactor * 14) + consensusBoost;
  const vehiclesCount = Math.max(4, Math.min(20, rawVehicles));

  // Mezcla realista de autitos, colectivos y motos
  const buses = vehiclesCount >= 14 ? 3 : vehiclesCount >= 8 ? 2 : 1;
  const motos = vehiclesCount >= 15 ? 4 : vehiclesCount >= 10 ? 3 : vehiclesCount >= 6 ? 2 : 1;
  const cars = Math.max(2, vehiclesCount - buses - motos);

  // Duración de 1 vuelta completa (segundos): rápido en fluido, casi detenido en severo
  const speedCycleSec = Math.round(18 + Math.pow(densityFactor, 1.8) * 102);

  // Resumen legible de opiniones para mostrar transparencia a los usuarios
  const opinionParts: string[] = [];
  if (stageCounts.severa > 0) opinionParts.push(`${stageCounts.severa} Severo`);
  if (stageCounts.denso > 0) opinionParts.push(`${stageCounts.denso} Denso`);
  if (stageCounts.moderado > 0) opinionParts.push(`${stageCounts.moderado} Moderado`);
  if (stageCounts.fluido > 0) opinionParts.push(`${stageCounts.fluido} Fluido`);
  const consensusLabel =
    opinionParts.length === 0
      ? 'Sin reportes · Fluido'
      : opinionParts.length === 1
      ? opinionParts[0]
      : opinionParts.join(' · ');

  const theme = COLECTORA_TRAFFIC_THEMES[finalStage];
  const reasons = signals
    .slice()
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 3)
    .map((s) => s.reason);

  let summary = theme.description;
  if (signals.length === 0) {
    summary = 'Sin incidentes reportados · Circulación fluida en Colectora';
  } else if (hasNewerPositiveOverride) {
    summary =
      displacedAlertReasons.length > 0
        ? `Tránsito fluido y constante · Desplazó alerta previa en Rotonda`
        : `Tránsito fluido y constante confirmado en Rotonda`;
  } else if (signals.length === 1) {
    summary =
      signals[0].source === 'map'
        ? `1 reporte activo · ${theme.label}`
        : `1 reporte en chat · ${theme.label}`;
  } else {
    summary = `Equilibrio (${consensusLabel}) · ${theme.label}`;
  }

  return {
    ...theme,
    score: finalScore,
    reportsCount,
    chatSignalsCount,
    totalSignalsCount,
    clearSignalsCount,
    stageCounts,
    densityFactor,
    vehiclesCount,
    vehicleMix: { cars, buses, motos },
    speedCycleSec,
    consensusLabel,
    isSentimentConsensus,
    hasNewerPositiveOverride,
    latestPositiveReason: latestFluid?.reason,
    latestPositiveTs: latestFluid?.ts,
    displacedAlertReasons,
    summary,
    reasons,
    updatedAtMs: nowMs,
  };
}
