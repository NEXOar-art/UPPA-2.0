import {
  CorridorId,
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
} from '../types';
import { ColectoraTrafficStatus } from './colectoraTraffic';
import { isMapEventExpired } from './eventExpiration';
import {
  getMessageTimestampMs,
  isRealChatMessage,
  isRealCommunityReport,
  isSolicitudExpired,
  isViajeProgramadoExpired,
} from '../services/realtimeFirebaseService';

export type ClusterSourceType =
  | 'chat'
  | 'event'
  | 'note'
  | 'weather'
  | 'provider'
  | 'shared'
  | 'work';

export type HiddenPatternSeverity = 'critical' | 'alert' | 'guide' | 'opportunity';

export interface SignalClusterGroup {
  id: string;
  zoneLabel: string;
  topicLabel: string;
  signalCount: number;
  sources: ClusterSourceType[];
  excerpts: string[];
  severity: HiddenPatternSeverity;
}

export interface DetectedHiddenPattern {
  id: string;
  kind:
    | 'rain_shelter_pattern'
    | 'obstruction_cluster_pattern'
    | 'shared_work_cluster_pattern'
    | 'user_notes_pattern';
  severity: HiddenPatternSeverity;
  tag: string;
  headline: string;
  guidanceText: string;
  sources: ClusterSourceType[];
  clusterSize: number;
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
  totalAccumulatedSignals: number;
  realChatSignalsCount: number;
  realEventSignalsCount: number;
  realUserNotesCount: number;
  activeProvidersCount: number;
  activeAutoCount: number;
  activeMotoCount: number;
  availableAutoCount: number;
  availableMotoCount: number;
  sharedDestinationClusters: RealSharedDestinationCluster[];
  workDestinationClusters: RealWorkDestinationCluster[];
  realUserNotes: string[];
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
  isCritical: boolean;
  timestampMs: number;
}

const ZONE_DEFINITIONS: Array<{ key: string; label: string; keywords: string[] }> = [
  {
    key: 'rotonda_colectora',
    label: "Rotonda McDonald's / Colectora",
    keywords: ['rotonda', 'mcdonald', 'macdonald', 'colectora', 'panamericana', 'km 74', 'km 75'],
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

function detectZone(rawText: string, fallbackZoneLabel: string): { zoneKey: string; zoneLabel: string } {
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

function classifyTopic(
  normText: string,
  eventType?: MapEvent['type']
): {
  topicKey: MobilitySignalAtom['topicKey'];
  topicLabel: string;
  isCritical: boolean;
} {
  if (
    eventType === 'corte' ||
    eventType === 'inundacion' ||
    eventType === 'accident' ||
    eventType === 'danger' ||
    /\b(?:corte|cortad|bloquead|inundad|anegad|choque|accidente|siniestro|piquete)\b/.test(normText)
  ) {
    return {
      topicKey: 'obstruction',
      topicLabel: 'Corte / Accidente / Obstrucción vial',
      isCritical: true,
    };
  }
  if (
    eventType === 'breakdown' ||
    /\b(?:averiad|danad|descompuest|roto|tirado|varado|pincho|falla mecanica)\b/.test(normText)
  ) {
    return {
      topicKey: 'unit_issue',
      topicLabel: 'Falla o avería reportada',
      isCritical: true,
    };
  }
  if (/\b(?:lluvia|llueve|tormenta|chaparron|agua|llovizna|temporal|granizo|paraguas)\b/.test(normText)) {
    return {
      topicKey: 'weather_rain',
      topicLabel: 'Condición de lluvia / resguardo',
      isCritical: false,
    };
  }
  if (
    eventType === 'traffic' ||
    eventType === 'late' ||
    eventType === 'missed' ||
    eventType === 'control' ||
    /\b(?:demora|atraso|retraso|lento|trancado|congestion|cola larga|tardando|no pasa)\b/.test(normText)
  ) {
    return {
      topicKey: 'delay',
      topicLabel: 'Congestión / Demoras de circulación',
      isCritical: /\b(?:severa|severo|colaps|no avanza|suspendid|sin servicio)\b/.test(normText),
    };
  }
  if (eventType === 'moving' || /\b(?:fluido|a horario|puntual|normalizado|despejado)\b/.test(normText)) {
    return {
      topicKey: 'service_ok',
      topicLabel: 'Circulación normal / fluida',
      isCritical: false,
    };
  }
  return {
    topicKey: 'user_note',
    topicLabel: 'Observación comunitaria',
    isCritical: false,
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

function sanitizeNoteOrExcerpt(raw?: string | null, maxLen = 96): string {
  const cleaned = String(raw || '')
    .replace(/^📍\s*\[UBICACIÓN COLECTIVO AHORA\]\s*/i, '')
    .replace(/^📢\s*\[EVENTO EN VIVO\]\s*/i, '')
    .replace(/^🚨\s*\[ALERTA OFICIAL UPPA\]\s*/i, '')
    // Redactar posibles teléfonos o DNI si un usuario los escribió en una nota
    .replace(/\b(?:\+?54\s*9?\s*)?\d{8,13}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length <= maxLen ? cleaned : `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Motor de Clustering Multi-Fuente (100% Datos Fidedignos de Plataforma):
 * Acumula registros reales de Chat, Eventos en Mapa, Notas de Usuarios, Prestadores Activos,
 * Viajes Compartidos/Laborales vigentes y Clima GPS; los agrupa por similitud semántica/espacial
 * para detectar patrones ocultos sin simular ni inventar ningún dato.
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
  const CHAT_WINDOW_MS = 45 * 60 * 1000;

  // 1. Filtrado estricto de datos fidedignos y vigentes (cero simulados, cero expirados)
  const validChats = (params.chatMessages || [])
    .filter((m) => isRealChatMessage(m) && !isLikelySimulatedOrDummyText(m.texto))
    .map((m) => ({ msg: m, ts: getMessageTimestampMs(m.enviadoEn) }))
    .filter(({ ts }) => nowTs - ts <= CHAT_WINDOW_MS);

  const validEvents = (params.activeEvents || []).filter(
    (ev) =>
      isRealCommunityReport(ev) &&
      !isMapEventExpired(ev, nowTs) &&
      !isLikelySimulatedOrDummyText(ev.title)
  );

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
    (t) => !String(t.vehicleType || '').toLowerCase().includes('moto')
  ).length;
  const activeMotoCount = activeProviders.filter((t) =>
    String(t.vehicleType || '').toLowerCase().includes('moto')
  ).length;
  const availableAutoCount = availableProviders.filter(
    (t) => !String(t.vehicleType || '').toLowerCase().includes('moto')
  ).length;
  const availableMotoCount = availableProviders.filter((t) =>
    String(t.vehicleType || '').toLowerCase().includes('moto')
  ).length;

  // 2. Construir átomos de señal para clustering
  const atoms: MobilitySignalAtom[] = [];

  for (const { msg, ts } of validChats) {
    const cleanText = sanitizeNoteOrExcerpt(msg.texto, 110);
    if (!cleanText) continue;
    const zone = detectZone(cleanText, params.corridorTitle);
    const topic = classifyTopic(normalizeText(cleanText));
    atoms.push({
      id: `chat_${msg.id}`,
      source: 'chat',
      zoneKey: zone.zoneKey,
      zoneLabel: zone.zoneLabel,
      topicKey: topic.topicKey,
      topicLabel: topic.topicLabel,
      text: cleanText,
      tokens: tokenizeMeaningful(cleanText),
      isCritical: topic.isCritical,
      timestampMs: ts,
    });
  }

  for (const ev of validEvents) {
    const combinedText = [ev.title, ev.streetAddress, ev.description]
      .filter(Boolean)
      .join(' · ');
    const cleanText = sanitizeNoteOrExcerpt(combinedText, 110);
    if (!cleanText) continue;
    const zone = detectZone(cleanText, ev.streetAddress || params.corridorTitle);
    const topic = classifyTopic(normalizeText(cleanText), ev.type);
    atoms.push({
      id: `ev_${ev.id}`,
      source: 'event',
      zoneKey: zone.zoneKey,
      zoneLabel: zone.zoneLabel,
      topicKey: topic.topicKey,
      topicLabel: topic.topicLabel,
      text: cleanText,
      tokens: tokenizeMeaningful(cleanText),
      isCritical: topic.isCritical,
      timestampMs: ev.createdAtMs || nowTs,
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
    const zone = detectZone(`${vp.destino} ${cleanNota}`, vp.destino || params.corridorTitle);
    const topic = classifyTopic(normalizeText(cleanNota));
    atoms.push({
      id: `note_vp_${vp.id}`,
      source: 'note',
      zoneKey: zone.zoneKey,
      zoneLabel: zone.zoneLabel,
      topicKey: topic.topicKey === 'service_ok' ? 'user_note' : topic.topicKey,
      topicLabel: topic.topicLabel,
      text: cleanNota,
      tokens: tokenizeMeaningful(cleanNota),
      isCritical: topic.isCritical,
      timestampMs:
        typeof vp.actualizadoEn === 'number'
          ? vp.actualizadoEn
          : typeof vp.creadoEn === 'number'
          ? vp.creadoEn
          : nowTs,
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

  // 3. Clustering de átomos por (zona + tópico) y similitud de tokens (Jaccard >= 0.24)
  const clusterBuckets: Array<{
    zoneKey: string;
    zoneLabel: string;
    topicKey: MobilitySignalAtom['topicKey'];
    topicLabel: string;
    atoms: MobilitySignalAtom[];
    tokenUnion: Set<string>;
  }> = [];

  for (const atom of atoms) {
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
      const hasCritical = b.atoms.some((a) => a.isCritical);
      const isObstructionOrDelay =
        b.topicKey === 'obstruction' || b.topicKey === 'delay' || b.topicKey === 'unit_issue';
      const severity: HiddenPatternSeverity = hasCritical
        ? 'critical'
        : isObstructionOrDelay
        ? 'alert'
        : 'guide';
      const excerpts = Array.from(new Set(b.atoms.map((a) => a.text))).slice(0, 2);

      return {
        id: `cluster_${b.zoneKey}_${b.topicKey}_${idx}`,
        zoneLabel: b.zoneLabel,
        topicLabel: b.topicLabel,
        signalCount: b.atoms.length,
        sources,
        excerpts,
        severity,
      };
    })
    .sort((a, b) => {
      const sevWeight = (s: HiddenPatternSeverity) =>
        s === 'critical' ? 3 : s === 'alert' ? 2 : 1;
      return (
        sevWeight(b.severity) * 10 +
        b.signalCount -
        (sevWeight(a.severity) * 10 + a.signalCount)
      );
    });

  // 4. Clustering de Destinos Reales (Viaje Compartido y Viajes Laborales, estrictamente sin PII)
  const sharedBucketMap = new Map<
    string,
    { destination: string; count: number; sources: Set<'viajante' | 'pasajero'> }
  >();
  const workBucketMap = new Map<
    string,
    { empresaDestino: string; destino: string; count: number }
  >();

  for (const vp of validActiveViajes) {
    if (vp.viajeCompartido !== false && vp.destino?.trim()) {
      const destClean = vp.destino.replace(/\s+/g, ' ').trim().slice(0, 72);
      const key = normalizeText(destClean);
      if (key) {
        const entry = sharedBucketMap.get(key) || {
          destination: destClean,
          count: 0,
          sources: new Set<'viajante' | 'pasajero'>(),
        };
        entry.count++;
        entry.sources.add('viajante');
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
        };
        entry.count++;
        workBucketMap.set(key, entry);
      }
    }
  }

  for (const sol of validPendingRequests) {
    if (sol.viajeCompartido && !sol.viajanteId && sol.destino?.trim()) {
      const destClean = sol.destino.replace(/\s+/g, ' ').trim().slice(0, 72);
      const key = normalizeText(destClean);
      if (key) {
        const entry = sharedBucketMap.get(key) || {
          destination: destClean,
          count: 0,
          sources: new Set<'viajante' | 'pasajero'>(),
        };
        entry.count++;
        entry.sources.add('pasajero');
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
        };
        entry.count++;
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

  const workDestinationClusters: RealWorkDestinationCluster[] = Array.from(
    workBucketMap.values()
  )
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  // 5. Detección de Patrones Ocultos entre fuentes reales acumuladas
  const hiddenPatterns: DetectedHiddenPattern[] = [];

  // Patrón 1: Obstrucción / Riesgo convergente que puede entorpecer o retrasar al usuario
  const isRotondaImpacted =
    params.rotondaStatus.stage === 'severa' || params.rotondaStatus.stage === 'denso';
  const blockingCluster = clusters.find(
    (c) =>
      c.severity === 'critical' ||
      (c.severity === 'alert' && (c.signalCount >= 2 || c.sources.length >= 2))
  );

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
        ? ` Si necesitás evitar esperas, hay ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi activos.`
        : '';

    hiddenPatterns.push({
      id: 'pattern-obstruction',
      kind: 'obstruction_cluster_pattern',
      severity:
        params.rotondaStatus.stage === 'severa' || blockingCluster?.severity === 'critical'
          ? 'critical'
          : 'alert',
      tag:
        params.rotondaStatus.stage === 'severa' || blockingCluster?.severity === 'critical'
          ? 'ALERTA RUTA'
          : 'DEMORA DETECTADA',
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
    });
  }

  // Patrón 2: Alta probabilidad de lluvia / lloviendo + Resguardo + Auto Taxi / Moto Taxi
  const rainClusterSignals = clusters.filter((c) =>
    atoms.some((a) => a.topicKey === 'weather_rain' && c.excerpts.includes(a.text))
  ).length;
  const highRainRisk = Boolean(
    params.weather &&
      (params.weather.isRaining ||
        params.weather.isHighRainRisk ||
        params.weather.rainProbability >= 50)
  );

  if (highRainRisk || rainClusterSignals > 0) {
    const probText = params.weather
      ? `${params.weather.rainProbability}% de prob. de lluvia (${params.weather.temperatureC}°C)`
      : 'reportes comunitarios de lluvia';
    const rainSources: ClusterSourceType[] = ['weather'];
    if (activeAutoCount + activeMotoCount > 0) rainSources.push('provider');
    if (rainClusterSignals > 0) rainSources.push('chat');

    const serviceGuidance =
      activeAutoCount + activeMotoCount > 0
        ? `Quedate tranquilo: tenés ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi en servicio activo para trasladarte bajo resguardo.`
        : 'Por ahora no hay prestadores libres visibles; buscá resguardo y emití una solicitud prioritaria en Taxis & Motos.';

    hiddenPatterns.push({
      id: 'pattern-rain-shelter',
      kind: 'rain_shelter_pattern',
      severity:
        params.weather?.isRaining || activeAutoCount + activeMotoCount === 0
          ? 'critical'
          : 'alert',
      tag: params.weather?.isRaining ? 'LLUVIA · RESGUARDO' : 'CLIMA · RESGUARDO',
      headline: `Cuidado y resguardo por ${probText}`,
      guidanceText: `Evitá exponerte esperando de más en la vía pública. ${serviceGuidance}`,
      sources: rainSources,
      clusterSize: 1 + rainClusterSignals + (activeAutoCount + activeMotoCount > 0 ? 1 : 0),
    });
  }

  // Patrón 3: Cluster real de Destinos Laborales / Viajes Compartidos (solo si existen publicaciones reales vigentes)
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
      tag: workParts.length > 0 ? 'LABORAL / COMPARTIDO' : 'VIAJE COMPARTIDO',
      headline:
        workParts.length > 0
          ? `Coincidencia real laboral/compartida hacia ${workParts[0]}`
          : `Destino real publicado para compartir viaje: ${sharedParts[0]}`,
      guidanceText: `${fragments.join(' | ')}. Explorá Viaje Compartido para sumarte y ahorrar en tu traslado.`,
      sources: clusterSources,
      clusterSize: sharedDestinationClusters.length + workDestinationClusters.length,
    });
  }

  // Patrón 4: Notas reales dejadas por los usuarios en viajes programados / eventos
  if (realUserNotes.length > 0) {
    hiddenPatterns.push({
      id: 'pattern-user-notes',
      kind: 'user_notes_pattern',
      severity: 'guide',
      tag: 'NOTAS USUARIOS',
      headline: `${realUserNotes.length} nota(s) real(es) de usuarios en la red`,
      guidanceText: realUserNotes.slice(0, 2).map((n) => `"${n}"`).join(' · '),
      sources: ['note'],
      clusterSize: realUserNotes.length,
    });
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
      ? `Red activa y resguardada · ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi disponibles para acompañarte`
      : `Guía 24/7 conectada a ${totalAccumulatedSignals} fuente(s) reales del corredor`;

  return {
    analyzedAtMs: nowTs,
    totalAccumulatedSignals,
    realChatSignalsCount: validChats.length,
    realEventSignalsCount: validEvents.length,
    realUserNotesCount: realUserNotes.length,
    activeProvidersCount: activeProviders.length,
    activeAutoCount,
    activeMotoCount,
    availableAutoCount,
    availableMotoCount,
    sharedDestinationClusters,
    workDestinationClusters,
    realUserNotes: realUserNotes.slice(0, 4),
    clusters: clusters.slice(0, 6),
    hiddenPatterns,
    reassuranceHeadline,
  };
}
