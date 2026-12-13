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
  clearSignalsCount: number;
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

function classifyMapEventStage(ev: MapEvent): ColectoraTrafficStage | null {
  const normText = normalizeForMatch(`${ev.title || ''} ${ev.description || ''}`);

  if (containsAny(normText, SEVERE_KEYWORDS)) return 'severa';
  if (containsAny(normText, DENSE_KEYWORDS)) return 'denso';
  if (containsAny(normText, FLUID_KEYWORDS) || ev.type === 'moving') return 'fluido';
  if (containsAny(normText, MODERATE_KEYWORDS)) return 'moderado';

  switch (ev.type) {
    case 'accident':
    case 'corte':
    case 'inundacion':
      return 'severa';
    case 'traffic':
    case 'breakdown':
      return 'denso';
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

  // 1. Reportes activos vigentes en el mapa
  const activeEvents = (events || [])
    .filter((ev) => isRealCommunityReport(ev) && !isMapEventExpired(ev, nowMs))
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  for (const ev of activeEvents) {
    if (!isColectoraTaggedEvent(ev)) continue;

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

  // 2. Mensajes reales del chat comunitario (últimos 35 min)
  const recentChats = (chatMessages || [])
    .filter((m) => isRealChatMessage(m))
    .map((m) => ({
      msg: m,
      ts: getMessageTimestampMs(m.enviadoEn),
    }))
    .filter(({ msg, ts }) => Boolean((msg.texto || '').trim()) && nowMs - ts <= CHAT_WINDOW_MS)
    .sort((a, b) => b.ts - a.ts);

  for (const { msg, ts } of recentChats) {
    const rawText = (msg.texto || '').trim();
    if (
      rawText.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]') ||
      rawText.startsWith('📢 [EVENTO EN VIVO]')
    ) {
      continue;
    }

    const norm = normalizeForMatch(rawText);
    const mentionsZone = containsAny(norm, COLECTORA_LOCATION_KEYWORDS);

    let chatStage: ColectoraTrafficStage | null = null;
    if (containsAny(norm, SEVERE_KEYWORDS)) chatStage = 'severa';
    else if (containsAny(norm, DENSE_KEYWORDS)) chatStage = 'denso';
    else if (containsAny(norm, FLUID_KEYWORDS)) chatStage = 'fluido';
    else if (containsAny(norm, MODERATE_KEYWORDS)) chatStage = 'moderado';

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

  // Verificar si un reporte positivo reciente ("tránsito fluido y constante") desplaza urgencias anteriores
  const fluidSignals = signals.filter((s) => s.stage === 'fluido').sort((a, b) => b.ts - a.ts);
  const alertSignals = signals.filter((s) => s.stage !== 'fluido').sort((a, b) => b.ts - a.ts);
  const latestFluid = fluidSignals[0];
  const latestAlert = alertSignals[0];

  const hasNewerPositiveOverride = Boolean(
    latestFluid && (!latestAlert || latestFluid.ts > latestAlert.ts)
  );
  const displacedAlertReasons = hasNewerPositiveOverride
    ? alertSignals.map((s) => s.reason).slice(0, 4)
    : [];

  let finalStage: ColectoraTrafficStage = 'fluido';
  let finalScore = 0;
  let isSentimentConsensus = false;

  if (signals.length === 0) {
    finalStage = 'fluido';
    finalScore = 0;
  } else if (hasNewerPositiveOverride) {
    finalStage = 'fluido';
    finalScore = 0;
    isSentimentConsensus = signals.length > 1;
  } else if (signals.length === 1) {
    // Un solo reporte: se respeta y publica exactamente ese estadio sin distorsión
    finalStage = signals[0].stage;
    finalScore = STAGE_SEVERITY[finalStage];
    isSentimentConsensus = false;
  } else {
    // Múltiples reportes / mensajes: análisis de sentimiento ponderado (solo alertas posteriores al último fluido si existió)
    const relevantSignals = latestFluid
      ? signals.filter((s) => s.ts >= latestFluid.ts)
      : signals;
    isSentimentConsensus = true;
    let weightedSum = 0;
    let totalWeight = 0;
    for (const s of relevantSignals) {
      weightedSum += s.severity * s.weight;
      totalWeight += s.weight;
    }
    finalScore = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) / 100 : 0;

    if (finalScore >= 2.4) {
      finalStage = 'severa';
    } else if (finalScore >= 1.5) {
      finalStage = 'denso';
    } else if (finalScore >= 0.55) {
      finalStage = 'moderado';
    } else {
      finalStage = 'fluido';
    }
  }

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
    const parts: string[] = [];
    if (reportsCount > 0) {
      parts.push(`${reportsCount} reporte${reportsCount > 1 ? 's' : ''}`);
    }
    if (chatSignalsCount > 0) {
      parts.push(`${chatSignalsCount} chat`);
    }
    summary = `Análisis de sentimiento (${parts.join(' + ')}) · ${theme.label}`;
  }

  return {
    ...theme,
    score: finalScore,
    reportsCount,
    chatSignalsCount,
    clearSignalsCount,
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
