import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Mic,
  Square,
  X,
} from 'lucide-react';
import { AssistantSuggestionGraph3D } from './AssistantSuggestionGraph3D';
import {
  AdListing,
  CalificacionChoferFirestore,
  CorridorId,
  GpsWeatherData,
  MapEvent,
  MensajeChatFirestore,
  MitreOfficialLiveState,
  PaymentProof,
  PrestadorServiceType,
  SolicitudTransporteFirestore,
  TaxiListing,
  User,
  ViajeProgramadoFirestore,
} from '../../types';
import { UserLocation } from '../../utils/geolocation';
import { buildCcvPlatformContext } from '../../utils/ccvContextBuilder';
import {
  ensureFreshTrafficNewsAlerts,
  fetchTrafficNewsAlerts,
  getCachedTrafficNewsPayload,
  TRAFFIC_NEWS_POLL_INTERVAL_MS,
  TrafficNewsAlertItem,
  TrafficNewsHeadlineItem,
  TrafficNewsSourceId,
} from '../../services/trafficNewsService';
import {
  evaluateMitreServiceInterruption,
  fetchMitreOfficialNotice,
} from '../../services/mitreOfficialService';
import {
  generateUppaStartupAnalysis,
  INITIAL_UPPA_MEMORY,
  normalizeUppaText,
  processUppaDeterministicQuery,
  resolveUserFirstName,
  UppaAssistantResponse,
  UppaConversationMemory,
} from '../../utils/uppaSmartAssistant';
import {
  activarHabilitacionInmediataChofer,
  crearSolicitudTransporte,
  solicitarHabilitacionChofer,
} from '../../services/realtimeFirebaseService';
import {
  ActiveDriverSession,
  generateActivationCode,
} from '../../services/driverActivationService';
import { calculateDriverSafetyIndex } from '../../utils/driverSafety';
import { isValidDni, normalizeDni } from '../../utils/dniPrivacy';
import {
  normalizeSosPhone,
  parseSosVoiceAction,
  SosVoiceAction,
} from '../../utils/sosWhatsapp';
import { normalizeCityName, resolvePassengerCity } from '../../utils/cityResolver';
import { playMicroSound } from '../../utils/soundEffects';
import {
  buildServerTtsWavUrl,
  buildWavBlobFromPcmChunks,
  bumpSharedAudioOpToken,
  claimPrewarmedSpeechRecognition,
  discardPrewarmedSpeechRecognition,
  getInFlightMicPrime,
  getMobileMicPermissionState,
  getSharedAudioOpToken,
  getSharedVoiceAudioElement,
  getSpeechRecognitionCtor,
  isGlobalAssistantVoiceMuted,
  isIosDevice,
  isMobileBrowser,
  parseVoiceMuteCommand,
  primeMobileMicrophoneOnUserGesture,
  resumeSharedAudioBundle,
  setGlobalAssistantVoiceMuted,
  setPreferredAudioSession,
  subscribeMobileMicPermissionChange,
  unlockMobileVoiceOnUserGesture,
} from '../../utils/mobileVoiceAudio';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface PedirDraftState {
  origen: string;
  destino: string;
  tipoVehiculo: 'auto' | 'moto';
  nombre: string;
  dni: string;
  telefono: string;
  sosTelefono: string;
  viajeCompartido: boolean;
  aceptaPoliticas: boolean;
}

interface PrestarDraftState {
  serviceMode: PrestadorServiceType;
  selectedHours: 2 | 6 | 12 | 24 | 48 | 72;
  driverName: string;
  driverDni: string;
  whatsapp: string;
  sosWhatsapp: string;
  ciudad: string;
  zone: string;
  vehicleModel: string;
  patente: string;
  empresaAseguradora: string;
  numeroPoliza: string;
  tipoVehiculoFlete: string;
  tiposCargaFlete: string;
  serviciosAdicionalesFlete: string;
  aceptaPoliticas: boolean;
  proofDataUrl: string | null;
  proofFileName: string;
  proofSizeBytes: number | null;
}

const PRESTADOR_PRICING: Record<number, number> = {
  2: 1000,
  6: 2000,
  12: 3000,
  24: 4500,
  48: 6500,
  72: 8500,
};

function formatTextForLocalSpeech(raw: string): string {
  return String(raw || '')
    .replace(/↔/g, ' hacia ')
    .replace(/\s*·\s*/g, ', ')
    .replace(/(\d+)\s*°C/gi, '$1 grados')
    .replace(/km\/h/gi, 'kilómetros por hora')
    .replace(/\bhPa\b/gi, 'hectopascales')
    .replace(/(\d+(?:[.,]\d+)?)\s*mm\b/gi, '$1 milímetros')
    .replace(/\b(\d+)\s*hs?\b/gi, '$1 horas')
    .replace(/\b(\d+)\s*km\b/gi, '$1 kilómetros')
    .replace(/\b(\d+)\s*m\b/gi, '$1 metros')
    .replace(/B°/gi, 'Barrio')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitNaturalSentences(text: string): string[] {
  const clean = formatTextForLocalSpeech(text);
  if (!clean) return [];
  const rawParts = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Evitar el corte automático de ~15s en iOS Safari / Android fragmentando oraciones muy largas por comas/punto y coma
  const safeChunks: string[] = [];
  for (const part of rawParts.length > 0 ? rawParts : [clean]) {
    if (part.length <= 165) {
      safeChunks.push(part);
      continue;
    }
    const subParts = part.split(/(?<=[,;:])\s+/);
    let current = '';
    for (const sub of subParts) {
      const candidate = current ? `${current} ${sub}` : sub;
      if (candidate.length <= 165) {
        current = candidate;
      } else {
        if (current) safeChunks.push(current);
        if (sub.length <= 165) {
          current = sub;
        } else {
          // Corte por palabras si una cláusula única supera 165 caracteres
          const words = sub.split(/\s+/);
          let wBuf = '';
          for (const w of words) {
            const wCand = wBuf ? `${wBuf} ${w}` : w;
            if (wCand.length <= 165) {
              wBuf = wCand;
            } else {
              if (wBuf) safeChunks.push(wBuf);
              wBuf = w;
            }
          }
          current = wBuf;
        }
      }
    }
    if (current) safeChunks.push(current);
  }
  return safeChunks.length > 0 ? safeChunks : [clean];
}

function groupSentencesForMobileWavQueue(
  raw: string,
  firstMaxLen = 115,
  restMaxLen = 210
): string[] {
  const sentences = splitNaturalSentences(raw);
  if (sentences.length <= 1) return sentences;
  const groups: string[] = [];
  let buf = '';
  for (const s of sentences) {
    const targetLimit = groups.length === 0 ? firstMaxLen : restMaxLen;
    const candidate = buf ? `${buf} ${s}` : s;
    if (candidate.length <= targetLimit) {
      buf = candidate;
    } else {
      if (buf) groups.push(buf);
      buf = s;
    }
  }
  if (buf) groups.push(buf);
  return groups;
}

function pickMostNaturalSpanishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const esVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('es'));
  if (!esVoices.length) return null;
  const isMobile = isMobileBrowser();

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    let score = 0;
    // En Chrome Android / iOS las voces locales responden instantáneo y no se cuelgan esperando red
    if (isMobile) {
      if (v.localService) score += 40;
    } else {
      if (!v.localService) score += 45;
    }
    if (/natural|neural|online|google|wavenet|studio|premium|enhanced/.test(name)) score += 28;
    if (/helena|elena|tomas|paulina|sabina|dalia|laura|monica|camila|sofia/.test(name)) score += 15;
    if (lang.startsWith('es-ar')) score += 32;
    else if (lang.startsWith('es-419') || lang.startsWith('es-uy')) score += 24;
    else if (lang.startsWith('es-us') || lang.startsWith('es-mx')) score += 18;
    else if (lang.startsWith('es-es')) score += 12;
    return score;
  };

  return [...esVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
}

const BARGE_IN_SHORT_CUES = new Set([
  'hola',
  'uppa',
  'upa',
  'para',
  'espera',
  'disculpa',
  'che',
  'escuchame',
  'momento',
  'frena',
  'basta',
  'silencio',
  'callate',
  'asistente',
  'asitente',
  'mapa',
  'sos',
  'chat',
  'ticket',
  'viajante',
  'publicidad',
  'si',
]);

const BARGE_IN_ONLY_ACK_CUES = new Set([
  'hola',
  'buenas',
  'ey',
  'oye',
  'uppa',
  'upa',
  'para',
  'espera',
  'disculpa',
  'disculpame',
  'che',
  'escuchame',
  'momento',
  'frena',
  'eh',
  'em',
  'ah',
  'oiga',
  'perdon',
]);

const SINGLE_WORD_TOPICS = new Set([
  'lluvia',
  'clima',
  'temperatura',
  'tren',
  'trenes',
  'mitre',
  'grilla',
  'formacion',
  'formaciones',
  'colectivo',
  'colectivos',
  '228',
  '194',
  '204',
  'hora',
  'fecha',
  'taxi',
  'taxis',
  'moto',
  'motos',
  'delivery',
  'flete',
  'fletes',
  'paradas',
  'parada',
  'rotonda',
  'transito',
  'trafico',
  'ubicacion',
  'comercios',
  'rotiseria',
  'casero',
  'malvinas',
  'nexo',
  'whatsapp',
  'wsp',
  'publicitan',
  'anunciantes',
  'ayuda',
  'resumen',
  'mapa',
  'taxis',
  'motos',
  'sos',
  'viajante',
  'chat',
  'ticket',
  'publicidad',
  'volver',
  'politicas',
  'politica',
  'descargo',
  'ranking',
  'calificacion',
  'requisitos',
  'informacion',
  'responsabilidad',
  'presion',
  'humedad',
  'viento',
  'visibilidad',
  'sensacion',
  'pronostico',
  'precipitacion',
  'seguridad',
  'diario',
  'diarios',
  'noticias',
  'noticia',
  'infobae',
  'campana',
  'zarate',
  'escobar',
  'lujan',
  '360noticia',
  'campana360',
  'medios',
  'prensa',
  'cortes',
  'accidentes',
  'desvios',
  'obras',
  'paro',
]);

// Palabras conectoras/incompletas que indican que el usuario todavía está armando la pregunta
const TRAILING_CONNECTOR_WORDS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'al',
  'para',
  'por',
  'con',
  'hacia',
  'hasta',
  'desde',
  'en',
  'a',
  'si',
  'y',
  'o',
  'u',
  'que',
  'como',
  'cuando',
  'donde',
  'cual',
  'cuanto',
  'mi',
  'tu',
  'su',
  'me',
  'te',
  'se',
  'hay',
  'quiero',
  'necesito',
  'puedo',
  'decime',
  'contame',
  'explicame',
  'sobre',
]);

const GENERIC_DISPLAY_NAMES = new Set([
  'usuario uppa',
  'comunidad uppa',
  'vecino uppa',
  'pasajero',
  'viajante',
  'chofer',
  'conductor',
  'prestador',
  'anonimo',
  'invitado',
]);

function resolveBestProfileName(user: User): string {
  const candidates = [user.nombre, user.name]
    .map((val) => String(val || '').trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    const norm = normalizeUppaText(candidate);
    if (norm && !GENERIC_DISPLAY_NAMES.has(norm)) {
      return candidate;
    }
  }
  return candidates[0] || 'Usuario UPPA';
}

function buildListeningAck(firstName: string | null): string {
  return firstName ? `¡Sí, ${firstName}, decime!` : '¡Sí, decime!';
}

const UPPA_VOICE_SESSION_PREFIX = 'uppa_voice_session_v1_';

interface UppaVoiceSessionRecord {
  activated: boolean;
  interacted: boolean;
  memory?: UppaConversationMemory;
}

function getUppaVoiceSessionKey(userId?: string | null): string {
  return `${UPPA_VOICE_SESSION_PREFIX}${userId ? String(userId).trim() : 'anon'}`;
}

function readUppaVoiceSession(userId?: string | null): UppaVoiceSessionRecord {
  if (typeof window === 'undefined') return { activated: false, interacted: false };
  try {
    const raw = window.sessionStorage.getItem(getUppaVoiceSessionKey(userId));
    if (!raw) return { activated: false, interacted: false };
    const parsed = JSON.parse(raw) as Partial<UppaVoiceSessionRecord>;
    return {
      activated: Boolean(parsed.activated),
      interacted: Boolean(parsed.interacted),
      memory: parsed.memory,
    };
  } catch {
    return { activated: false, interacted: false };
  }
}

function writeUppaVoiceSession(userId: string | undefined | null, next: UppaVoiceSessionRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(getUppaVoiceSessionKey(userId), JSON.stringify(next));
  } catch {}
}

function computeInterruptionLevel(timestamps: number[], now: number): {
  pruned: number[];
  level: number;
} {
  const windowMs = 90_000;
  const pruned = timestamps.filter((ts) => now - ts <= windowMs);
  const level = pruned.length >= 2 ? 2 : pruned.length === 1 ? 1 : 0;
  return { pruned, level };
}

function getAdaptiveAudioRate(level: number): number {
  if (level >= 2) return 1.16;
  if (level === 1) return 1.08;
  return 1.0;
}

function getAdaptiveWebSpeechRate(level: number): number {
  if (level >= 2) return 1.2;
  if (level === 1) return 1.12;
  return 1.04;
}

function getAdaptiveTtsDeadlineMs(level: number): number {
  // Margen realista para que /api/ccv/tts entregue audio neuronal en redes móviles (cache ~2ms, stream nuevo ~0.5-3s)
  if (level >= 2) return 5500;
  if (level === 1) return 6800;
  return 8000;
}

function resolveInstantVoiceNavShortcut(raw: string): UppaAssistantResponse['uiAction'] {
  const norm = normalizeUppaText(raw).replace(/&/g, ' y ').replace(/\s+/g, ' ').trim();
  if (!norm) return 'none';
  if (
    /^(que |como |donde |cual |cuanto |cuando |por que |hay |explicame |contame |decime )/.test(norm) &&
    !/\b(ir|volver|abrir|llevame|pasame|entrar|mostrar|ver)\b/.test(norm)
  ) {
    return 'none';
  }
  const prefix =
    '^(?:ir a |ir al |volver a |volver al |abrir |abrir el |abrir la |mostrar |mostrar el |mostrar la |ver |ver el |ver la |llevame a |llevame al |pasame a |pasame al |entrar a |entrar al |activar |modo |seccion )?';
  if (new RegExp(`${prefix}(?:mapa|el mapa|mapa principal)$`).test(norm)) return 'open_map';
  if (new RegExp(`${prefix}(?:taxis y motos|taxi y moto|taxis motos)$`).test(norm)) return 'open_taxis';
  if (parseSosVoiceAction(raw, { isFinal: true })) {
    return 'open_sos';
  }
  if (new RegExp(`${prefix}(?:viajante|modo viajante|seccion viajante)$`).test(norm)) return 'open_viajante';
  if (new RegExp(`${prefix}(?:chat|chat comunitario|chat zonal|el chat)$`).test(norm)) return 'open_chat';
  if (new RegExp(`${prefix}(?:ticket|tickets|abrir ticket|mis tickets)$`).test(norm)) return 'open_ticket';
  if (new RegExp(`${prefix}(?:publicidad|la publicidad|banner publicitario)$`).test(norm)) return 'open_publicidad';
  return 'none';
}

function isInstantVoiceMuteShortcut(raw: string, isFinal = true): boolean {
  return parseVoiceMuteCommand(raw, { isFinal }) === 'mute';
}

function isUltraFastQueryShortcut(
  normInterim: string,
  comercios: Array<{ businessName: string }>
): boolean {
  if (!normInterim) return false;
  if (
    /^(que hora es|la hora|hora actual|decime la hora|hora|que dia es|que fecha es|fecha|va a llover|esta lloviendo|llueve|que clima hace|clima|que temperatura hace|temperatura|presion atmosferica|humedad|viento|visibilidad|proximo tren|cuando sale el tren|donde esta el (228|194|204)|ya paso el (228|194|204)|mejor ranking|como esta la rotonda|hay transito)$/.test(
      normInterim
    )
  ) {
    return true;
  }
  if (
    /\b(que hora es|decime la hora|que fecha es|que dia es|va a llover|esta lloviendo|proximo tren|cuando sale el tren|horario del tren|linea (228|194|204)|colectivo (228|194|204)|donde esta el (228|194|204)|por donde viene|cuanto falta|mejor ranking|parada mas cercana|donde tomo el|como pido un|rotonda mcdonald|politicas|descargo|rotiseria|ferreteria|farmacia|panaderia|carniceria|verduleria|heladeria|cafeteria|kiosco|supermercado)\b/.test(
      normInterim
    )
  ) {
    return true;
  }
  return comercios.some((c) => {
    const cleanName = normalizeUppaText(c.businessName).replace(/[-_/&+]/g, ' ').trim();
    return cleanName.length >= 4 && normInterim.replace(/[-_/&+]/g, ' ').includes(cleanName);
  });
}

function isLikelyAssistantEcho(
  heardRaw: string,
  spokenNorm: string,
  elapsedMs: number,
  activeSentenceNorm?: string,
  rateMultiplier = 1
): boolean {
  if (!spokenNorm && !activeSentenceNorm) return false;
  const heardNorm = normalizeUppaText(heardRaw);
  if (!heardNorm || heardNorm.length < 2) return true;

  // Ventana activa alrededor de lo que UPPA está pronunciando en este instante
  // (evita que la introducción larga bloquee preguntas reales del usuario sobre tren, lluvia, taxis, etc.)
  let activeWindowNorm = '';
  if (activeSentenceNorm) {
    activeWindowNorm = activeSentenceNorm;
  } else if (spokenNorm) {
    const approxChar = Math.max(0, Math.round(elapsedMs * 0.0155 * rateMultiplier));
    const start = Math.max(0, approxChar - 90);
    const end = Math.min(spokenNorm.length, approxChar + 130);
    activeWindowNorm = spokenNorm.slice(start, end);
  }

  const heardWords = heardNorm.split(/\s+/).filter(Boolean);

  // Preguntas directas o comandos explícitos corresponden al usuario (solo se filtran si repiten 5+ palabras idénticas de la ventana activa)
  if (
    /^(que |cual |cuando |donde |como |cuanto |hay |puedo |quiero |necesito |decime |contame |explicame |tengo |me decis |sabes |dame |pasame |mandame |pedir |prestar |pausar |activar |silenciar |ir al |volver |mapa\b|taxis\b|sos\b|viajante\b|chat\b|ticket\b|publicidad\b)/.test(
      heardNorm
    )
  ) {
    return (
      heardWords.length >= 5 &&
      Boolean(activeWindowNorm) &&
      activeWindowNorm.includes(heardNorm)
    );
  }

  if (heardWords.length === 1 && BARGE_IN_SHORT_CUES.has(heardWords[0])) {
    if (
      elapsedMs < 1100 &&
      (heardWords[0] === 'hola' || heardWords[0] === 'uppa') &&
      spokenNorm.startsWith('hola')
    ) {
      return true;
    }
    return false;
  }

  if (
    heardWords.length >= 4 &&
    heardNorm.length >= 14 &&
    activeWindowNorm &&
    activeWindowNorm.includes(heardNorm)
  ) {
    return true;
  }

  const significantHeard = heardWords.filter((w) => w.length >= 3);
  if (significantHeard.length >= 4 && activeWindowNorm) {
    const windowSet = new Set(activeWindowNorm.split(/\s+/).filter((w) => w.length >= 3));
    let overlap = 0;
    for (const tok of significantHeard) {
      if (windowSet.has(tok)) overlap += 1;
    }
    let bigramMatch = false;
    for (let i = 0; i < heardWords.length - 1; i++) {
      const bg = `${heardWords[i]} ${heardWords[i + 1]}`;
      if (bg.length >= 7 && activeWindowNorm.includes(bg)) {
        bigramMatch = true;
        break;
      }
    }
    if (overlap / significantHeard.length >= 0.72 && bigramMatch) {
      return true;
    }
  }

  return false;
}

export interface ControlVozSectionProps {
  currentUser: User;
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
  calificaciones?: CalificacionChoferFirestore[];
  connectedUsersCount?: number;
  roleLabel: string;
  isPasajeroProfile: boolean;
  isViajanteProfile: boolean;
  isDriverProfile: boolean;
  hasActiveRideLock: boolean;
  activeRideLockMessage?: string;
  onBackToMap: () => void;
  onOpenTaxis: () => void;
  onOpenTren: () => void;
  onOpenChat: () => void;
  onOpenStops: () => void;
  onOpenSos?: (mode?: SosVoiceAction) => void;
  onOpenViajante?: () => void;
  onOpenTicket?: () => void;
  onOpenPublicidad?: () => void;
  onHandsFreeNavigateAway?: () => void;
  onSwitchToPasajero?: () => Promise<boolean>;
  onTransportRequestCreated?: () => void;
  onPublishDriverSubmission?: (
    listing: Omit<TaxiListing, 'id' | 'startsAt' | 'endsAt' | 'status' | 'rating' | 'completedRides'>,
    payment: Omit<PaymentProof, 'id' | 'createdAt' | 'status'>
  ) => void;
  onActivateDriverSession?: (session: ActiveDriverSession) => void;
  showToast?: (msg: string) => void;
}

export const ControlVozSection: React.FC<ControlVozSectionProps> = ({
  currentUser,
  userLocation,
  activeCorridor,
  gpsWeather,
  events,
  recentChatMessages,
  availableTaxis,
  viajesProgramados,
  activeRequests,
  mitreOfficialState,
  ads = [],
  calificaciones = [],
  connectedUsersCount = 1,
  roleLabel,
  isPasajeroProfile,
  isViajanteProfile,
  isDriverProfile,
  hasActiveRideLock,
  activeRideLockMessage,
  onBackToMap,
  onOpenTaxis,
  onOpenTren,
  onOpenChat,
  onOpenStops,
  onOpenSos,
  onOpenViajante,
  onOpenTicket,
  onOpenPublicidad,
  onHandsFreeNavigateAway,
  onSwitchToPasajero,
  onTransportRequestCreated,
  onPublishDriverSubmission,
  onActivateDriverSession,
  showToast,
}) => {
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMicPausedStandby, setIsMicPausedStandby] = useState(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState<boolean>(() => isGlobalAssistantVoiceMuted());
  const [isUserVoiceDetected, setIsUserVoiceDetected] = useState(false);
  const [orbImageFailed, setOrbImageFailed] = useState(false);
  const [assistantReplyText, setAssistantReplyText] = useState('');
  const [showReplyCard, setShowReplyCard] = useState(false);

  const [activeWorkflow, setActiveWorkflow] = useState<
    'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio'
  >('general');
  const [memoryState, setMemoryState] = useState<UppaConversationMemory>(() => {
    const saved = readUppaVoiceSession(currentUser.id);
    return saved.activated && saved.interacted && saved.memory
      ? { ...INITIAL_UPPA_MEMORY, ...saved.memory }
      : INITIAL_UPPA_MEMORY;
  });

  const defaultCity = resolvePassengerCity(userLocation) || 'Campana';
  const defaultOrigin = userLocation?.address || `${defaultCity} Centro`;

  const resolvedProfileName = useMemo(
    () => resolveBestProfileName(currentUser),
    [currentUser]
  );

  const [pedirDraft, setPedirDraft] = useState<PedirDraftState>(() => {
    const initialName = resolveBestProfileName(currentUser);
    const isGeneric = GENERIC_DISPLAY_NAMES.has(normalizeUppaText(initialName));
    return {
      origen: defaultOrigin,
      destino: '',
      tipoVehiculo: 'auto',
      nombre: isGeneric ? '' : initialName,
      dni: '',
      telefono: currentUser.phone || currentUser.telefono || '',
      sosTelefono: currentUser.sosTelefono || '',
      viajeCompartido: false,
      aceptaPoliticas: false,
    };
  });

  const [prestarDraft, setPrestarDraft] = useState<PrestarDraftState>(() => {
    const initialName = resolveBestProfileName(currentUser);
    const isGeneric = GENERIC_DISPLAY_NAMES.has(normalizeUppaText(initialName));
    return {
      serviceMode: 'auto',
      selectedHours: 12,
      driverName: isGeneric ? '' : initialName,
      driverDni: '',
      whatsapp: currentUser.phone || currentUser.telefono || '',
      sosWhatsapp: currentUser.sosTelefono || '',
      ciudad: defaultCity,
      zone: defaultCity,
      vehicleModel: '',
      patente: '',
      empresaAseguradora: '',
      numeroPoliza: '',
      tipoVehiculoFlete: 'Camioneta',
      tiposCargaFlete: 'Muebles y electrodomésticos',
      serviciosAdicionalesFlete: 'Carga y descarga',
      aceptaPoliticas: false,
      proofDataUrl: null,
      proofFileName: '',
      proofSizeBytes: null,
    };
  });

  const isMountedRef = useRef<boolean>(true);
  const hasStartedInitialAnalysisRef = useRef<boolean>(false);
  const hasUserInteractedRef = useRef<boolean>(
    (() => {
      const saved = readUppaVoiceSession(currentUser.id);
      return saved.activated && saved.interacted;
    })()
  );
  const memoryStateRef = useRef<UppaConversationMemory>(memoryState);
  const userIdRef = useRef<string | undefined>(currentUser.id);
  memoryStateRef.current = memoryState;
  userIdRef.current = currentUser.id;
  const orbStageRef = useRef<HTMLDivElement | null>(null);

  const isSpeakingRef = useRef<boolean>(false);
  const isListeningRef = useRef<boolean>(false);
  // Solo escuchar cuando el usuario toca explícitamente el botón de micrófono
  const micEnabledRef = useRef<boolean>(false);
  const isMicPausedStandbyRef = useRef<boolean>(false);
  const voiceMutedRef = useRef<boolean>(isGlobalAssistantVoiceMuted());
  const micDeniedRef = useRef<boolean>(false);
  const needsGestureMicUnlockRef = useRef<boolean>(false);
  const useContinuousModeRef = useRef<boolean>(false);
  const recStartWatchdogRef = useRef<number | null>(null);
  const spokenMicDeniedOnceRef = useRef<boolean>(false);
  const isPrimingMicRef = useRef<boolean>(false);

  const currentSpokenTextNormRef = useRef<string>('');
  const currentActiveSentenceNormRef = useRef<string>('');
  const currentSpeechRateRef = useRef<number>(1);
  const speechStartedAtRef = useRef<number>(0);
  const bargeInSilencedRef = useRef<boolean>(false);
  const bargeInPromptTimerRef = useRef<number | null>(null);
  const interimCommitTimerRef = useRef<number | null>(null);
  const pushToTalkActiveRef = useRef<boolean>(false);
  const accumulatedFinalRef = useRef<string>('');
  const lastTranscriptChangeAtRef = useRef<number>(0);
  const lastInterimSnapshotRef = useRef<string>('');
  const speechGapAvgMsRef = useRef<number>(320);
  const speechSamplesRef = useRef<number>(0);
  const [isSmartResponding, setIsSmartResponding] = useState(false);
  const lastDispatchedNormRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const ttsBufferCacheRef = useRef<Map<string, AudioBuffer[]>>(new Map());
  const ttsWavCacheRef = useRef<Map<string, Blob>>(new Map());
  const activeHtmlAudioUrlRef = useRef<string | null>(null);
  const pausedForMobileSpeechRef = useRef<boolean>(false);
  const interruptionTimestampsRef = useRef<number[]>([]);
  const interruptionLevelRef = useRef<number>(0);
  const profileFirstNameRef = useRef<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const restartMicTimerRef = useRef<number | null>(null);
  const voiceActivityDecayRef = useRef<number | null>(null);
  const consecutiveRecErrorsRef = useRef<number>(0);
  const latestInterimRef = useRef<string>('');
  const webSpeechCancelTimerRef = useRef<number | null>(null);
  const webSpeechWatchdogTimerRef = useRef<number | null>(null);
  const webSpeechKeepAliveTimerRef = useRef<number | null>(null);
  const audioPlaybackWatchdogRef = useRef<number | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const lastSpeechCancelAtRef = useRef<number>(0);
  const pendingFirstGestureSpeakRef = useRef<string | null>(null);
  const preferredSpanishVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const ttsCircuitOpenUntilRef = useRef<number>(0);
  const ttsConsecutiveFailuresRef = useRef<number>(0);

  const speechGenRef = useRef<number>(0);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const scheduledEndRef = useRef<number>(0);
  const meterRafRef = useRef<number | null>(null);
  const streamDoneRef = useRef<boolean>(false);

  const pendingUiActionRef = useRef<UppaAssistantResponse['uiAction']>('none');
  const sendMessageRef = useRef<(rawText: string) => void>(() => {});
  const startContinuousListeningRef = useRef<() => void>(() => {});
  const activeComerciosRef = useRef<Array<{ businessName: string }>>([]);
  const activeWorkflowRef = useRef(activeWorkflow);
  const pedirDraftRef = useRef(pedirDraft);
  const prestarDraftRef = useRef(prestarDraft);
  activeWorkflowRef.current = activeWorkflow;
  pedirDraftRef.current = pedirDraft;
  prestarDraftRef.current = prestarDraft;
  const speakTextRef = useRef<
    (
      text: string,
      queuedAction?: UppaAssistantResponse['uiAction'],
      priority?: 'instant_shortcut' | 'standard'
    ) => Promise<void>
  >(async () => {});

  useEffect(() => {
    voiceMutedRef.current = isVoiceMuted;
    setGlobalAssistantVoiceMuted(isVoiceMuted);
  }, [isVoiceMuted]);

  useEffect(() => {
    isMicPausedStandbyRef.current = isMicPausedStandby;
  }, [isMicPausedStandby]);

  useEffect(() => {
    isMountedRef.current = true;
    const timer = window.setInterval(() => setNowClock(new Date()), 20000);
    return () => {
      isMountedRef.current = false;
      window.clearInterval(timer);
    };
  }, []);

  const initialCachedNews = useMemo(() => getCachedTrafficNewsPayload(), []);
  const [externalTrafficAlerts, setExternalTrafficAlerts] = useState<TrafficNewsAlertItem[]>(
    () => (Array.isArray(initialCachedNews?.items) ? initialCachedNews.items : [])
  );
  const [externalNewsHeadlines, setExternalNewsHeadlines] = useState<
    Partial<Record<TrafficNewsSourceId, TrafficNewsHeadlineItem[]>>
  >(() =>
    initialCachedNews?.sourceHeadlines && typeof initialCachedNews.sourceHeadlines === 'object'
      ? initialCachedNews.sourceHeadlines
      : {}
  );
  const externalNewsFetchedAtRef = useRef<number>(initialCachedNews?.fetchedAt || 0);

  useEffect(() => {
    let active = true;
    const syncNews = () => {
      void fetchTrafficNewsAlerts().then((payload) => {
        if (!active || !payload) return;
        externalNewsFetchedAtRef.current = payload.fetchedAt || Date.now();
        if (Array.isArray(payload.items)) {
          setExternalTrafficAlerts(payload.items);
        }
        if (payload.sourceHeadlines && typeof payload.sourceHeadlines === 'object') {
          setExternalNewsHeadlines(payload.sourceHeadlines);
        }
      });
    };
    syncNews();
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        syncNews();
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    const timer = window.setInterval(syncNews, TRAFFIC_NEWS_POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, []);

  const contextData = useMemo(
    () =>
      buildCcvPlatformContext({
        now: nowClock,
        userLocation,
        activeCorridor,
        gpsWeather,
        events,
        recentChatMessages,
        availableTaxis,
        viajesProgramados,
        activeRequests,
        mitreOfficialState,
        externalTrafficAlerts,
        externalNewsHeadlines,
        ads,
        calificaciones,
        connectedUsersCount,
        userSummary: {
          name: resolvedProfileName,
          phone: currentUser.phone || currentUser.telefono,
          roleLabel,
          isPasajero: isPasajeroProfile,
          isViajante: isViajanteProfile,
          isDriver: isDriverProfile,
          hasActiveRideLock,
          activeRideLockMessage,
        },
      }),
    [
      nowClock,
      userLocation,
      activeCorridor,
      gpsWeather,
      events,
      recentChatMessages,
      availableTaxis,
      viajesProgramados,
      activeRequests,
      mitreOfficialState,
      externalTrafficAlerts,
      externalNewsHeadlines,
      ads,
      calificaciones,
      connectedUsersCount,
      resolvedProfileName,
      currentUser.phone,
      currentUser.telefono,
      roleLabel,
      isPasajeroProfile,
      isViajanteProfile,
      isDriverProfile,
      hasActiveRideLock,
      activeRideLockMessage,
    ]
  );

  const contextDataRef = useRef(contextData);
  contextDataRef.current = contextData;
  const mitreFetchedAtRef = useRef<number>(mitreOfficialState?.notice?.fetchedAt || 0);
  useEffect(() => {
    if (mitreOfficialState?.notice?.fetchedAt) {
      mitreFetchedAtRef.current = Math.max(
        mitreFetchedAtRef.current,
        mitreOfficialState.notice.fetchedAt
      );
    }
  }, [mitreOfficialState?.notice?.fetchedAt]);

  const dispatchQueryWithFreshness = useCallback((query: string) => {
    const clean = query.trim();
    if (!clean) return;
    const now = Date.now();
    const isNewsQuery =
      /\b(infobae|campana\s*360|360noticia|diario|zarate|escobar|lujan|noticias|transito|corte|paro|tren\s*mitre|mitre)\b/i.test(
        clean
      );
    const isMitreQuery = /\b(tren\s*mitre|mitre|tren|trenes|villa\s*ballester)\b/i.test(clean);
    const isNewsStale =
      externalNewsFetchedAtRef.current === 0 ||
      now - externalNewsFetchedAtRef.current >= TRAFFIC_NEWS_POLL_INTERVAL_MS;
    const isMitreStale =
      mitreFetchedAtRef.current === 0 ||
      now - mitreFetchedAtRef.current >= TRAFFIC_NEWS_POLL_INTERVAL_MS;

    const currentSnapshot = contextDataRef.current.snapshot;
    const hasNewsSnapshot = Boolean(
      (currentSnapshot.allExternalTrafficNews &&
        currentSnapshot.allExternalTrafficNews.length > 0) ||
        (currentSnapshot.externalNewsHeadlines &&
          Object.keys(currentSnapshot.externalNewsHeadlines).length > 0)
    );
    const hasMitreSnapshot = Boolean(
      currentSnapshot.trainMitre?.officialNotice || mitreFetchedAtRef.current > 0
    );

    const applyNewsPayload = (payload: Awaited<ReturnType<typeof ensureFreshTrafficNewsAlerts>>) => {
      if (!isMountedRef.current || !payload) return;
      externalNewsFetchedAtRef.current = payload.fetchedAt || Date.now();
      const nextItems = Array.isArray(payload.items) ? payload.items : [];
      const nextHeadlines =
        payload.sourceHeadlines && typeof payload.sourceHeadlines === 'object'
          ? payload.sourceHeadlines
          : {};
      setExternalTrafficAlerts(nextItems);
      setExternalNewsHeadlines(nextHeadlines);
      contextDataRef.current = {
        ...contextDataRef.current,
        snapshot: {
          ...contextDataRef.current.snapshot,
          allExternalTrafficNews: nextItems
            .filter((item) => item.isStillActive !== false)
            .slice(0, 28),
          externalNewsHeadlines: nextHeadlines,
        },
      };
    };

    const applyMitreNotice = (notice: Awaited<ReturnType<typeof fetchMitreOfficialNotice>>) => {
      if (!isMountedRef.current || !notice) return;
      mitreFetchedAtRef.current = notice.fetchedAt || Date.now();
      const evalRes = evaluateMitreServiceInterruption(notice, new Date());
      contextDataRef.current = {
        ...contextDataRef.current,
        snapshot: {
          ...contextDataRef.current.snapshot,
          trainMitre: {
            ...contextDataRef.current.snapshot.trainMitre,
            officialNotice: notice.hasNotice
              ? {
                  title: notice.primaryTitle,
                  body: notice.primaryBody,
                  isInterruptedNow: evalRes.isInterruptedNow,
                  pauseReasonLabel: evalRes.reasonLabel || null,
                }
              : null,
            isServiceInterruptedNow: evalRes.isInterruptedNow,
            pauseReasonLabel: evalRes.reasonLabel || null,
          },
        },
      };
    };

    const blockingTasks: Array<Promise<void>> = [];

    if (isNewsQuery && isNewsStale) {
      const cachedNow = getCachedTrafficNewsPayload();
      if (cachedNow) {
        applyNewsPayload(cachedNow);
      }
      const newsPromise = ensureFreshTrafficNewsAlerts(
        TRAFFIC_NEWS_POLL_INTERVAL_MS,
        false
      ).then(applyNewsPayload);
      // Si ya tenemos titulares/alertas en caché, responder de inmediato dentro del gesto del usuario
      // (mantiene desbloqueado el audio en mobile) y refrescar en segundo plano.
      if (!hasNewsSnapshot && !cachedNow) {
        blockingTasks.push(newsPromise);
      } else {
        void newsPromise;
      }
    }

    if (isMitreQuery && isMitreStale) {
      const mitrePromise = fetchMitreOfficialNotice(false).then(applyMitreNotice);
      if (!hasMitreSnapshot) {
        blockingTasks.push(mitrePromise);
      } else {
        void mitrePromise;
      }
    }

    if (blockingTasks.length > 0) {
      setIsSmartResponding(true);
      let dispatched = false;
      const runDispatch = () => {
        if (dispatched || !isMountedRef.current) return;
        dispatched = true;
        sendMessageRef.current(clean);
      };
      const timeoutId = window.setTimeout(runDispatch, 2400);
      void Promise.allSettled(blockingTasks).then(() => {
        window.clearTimeout(timeoutId);
        runDispatch();
      });
      return;
    }

    sendMessageRef.current(clean);
  }, []);
  const dispatchQueryWithFreshnessRef = useRef(dispatchQueryWithFreshness);
  dispatchQueryWithFreshnessRef.current = dispatchQueryWithFreshness;

  useEffect(() => {
    profileFirstNameRef.current = resolveUserFirstName(contextData);
    activeComerciosRef.current = contextData.activeComercios;
  }, [contextData]);

  const setVoiceEnergyVar = useCallback((value: number) => {
    if (orbStageRef.current) {
      const clamped = Math.max(0, Math.min(1, value));
      orbStageRef.current.style.setProperty('--uppa-voice-energy', clamped.toFixed(3));
    }
  }, []);

  const stopMeterLoop = useCallback(() => {
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    setVoiceEnergyVar(0);
  }, [setVoiceEnergyVar]);

  const startAnalyserMeterLoop = useCallback(() => {
    stopMeterLoop();
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    let smoothed = 0;

    const tick = () => {
      if (!isMountedRef.current || !isSpeakingRef.current) {
        setVoiceEnergyVar(0);
        return;
      }
      analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i++) {
        const sample = (data[i] - 128) / 128;
        sumSq += sample * sample;
      }
      const rms = Math.sqrt(sumSq / data.length);
      const normalized = Math.min(1, rms * 3.8);
      smoothed = smoothed * 0.62 + normalized * 0.38;
      setVoiceEnergyVar(smoothed);
      meterRafRef.current = window.requestAnimationFrame(tick);
    };

    meterRafRef.current = window.requestAnimationFrame(tick);
  }, [setVoiceEnergyVar, stopMeterLoop]);

  const startFallbackEnergyLoop = useCallback(() => {
    stopMeterLoop();
    let phase = 0;
    const tick = () => {
      if (!isMountedRef.current || !isSpeakingRef.current) {
        setVoiceEnergyVar(0);
        return;
      }
      phase += 0.14;
      const organic = 0.28 + Math.abs(Math.sin(phase) * 0.42) + Math.abs(Math.cos(phase * 1.7) * 0.22);
      setVoiceEnergyVar(organic);
      meterRafRef.current = window.requestAnimationFrame(tick);
    };
    meterRafRef.current = window.requestAnimationFrame(tick);
  }, [setVoiceEnergyVar, stopMeterLoop]);

  const clearRestartMicTimer = useCallback(() => {
    if (restartMicTimerRef.current !== null) {
      window.clearTimeout(restartMicTimerRef.current);
      restartMicTimerRef.current = null;
    }
  }, []);

  const clearBargeInPromptTimer = useCallback(() => {
    if (bargeInPromptTimerRef.current !== null) {
      window.clearTimeout(bargeInPromptTimerRef.current);
      bargeInPromptTimerRef.current = null;
    }
  }, []);

  const clearInterimCommitTimer = useCallback(() => {
    if (interimCommitTimerRef.current !== null) {
      window.clearTimeout(interimCommitTimerRef.current);
      interimCommitTimerRef.current = null;
    }
  }, []);

  const clearRecStartWatchdog = useCallback(() => {
    if (recStartWatchdogRef.current !== null) {
      window.clearTimeout(recStartWatchdogRef.current);
      recStartWatchdogRef.current = null;
    }
  }, []);

  const pauseRecognitionNow = useCallback(
    (forceAbort = false) => {
      clearRestartMicTimer();
      clearBargeInPromptTimer();
      clearInterimCommitTimer();
      clearRecStartWatchdog();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onstart = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.onresult = null;
          recognitionRef.current.onerror = null;
          if (forceAbort && typeof recognitionRef.current.abort === 'function') {
            recognitionRef.current.abort();
          } else {
            recognitionRef.current.stop();
          }
        } catch {}
        recognitionRef.current = null;
      }
      isListeningRef.current = false;
      if (isMountedRef.current) {
        setIsListening(false);
        setIsUserVoiceDetected(false);
      }
    },
    [
      clearBargeInPromptTimer,
      clearInterimCommitTimer,
      clearRecStartWatchdog,
      clearRestartMicTimer,
    ]
  );

  const commitCapturedSpeechAndReply = useCallback(() => {
    const combinedSpeech = [
      accumulatedFinalRef.current.trim(),
      latestInterimRef.current.trim(),
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    pushToTalkActiveRef.current = false;
    micEnabledRef.current = false;
    accumulatedFinalRef.current = '';
    latestInterimRef.current = '';
    lastInterimSnapshotRef.current = '';
    lastTranscriptChangeAtRef.current = 0;

    pauseRecognitionNow(false);

    if (combinedSpeech && isMountedRef.current) {
      setIsSmartResponding(true);
      dispatchQueryWithFreshnessRef.current(combinedSpeech);
    }
  }, [pauseRecognitionNow]);

  const clearWebSpeechTimers = useCallback(() => {
    if (webSpeechCancelTimerRef.current !== null) {
      window.clearTimeout(webSpeechCancelTimerRef.current);
      webSpeechCancelTimerRef.current = null;
    }
    if (webSpeechWatchdogTimerRef.current !== null) {
      window.clearTimeout(webSpeechWatchdogTimerRef.current);
      webSpeechWatchdogTimerRef.current = null;
    }
    if (webSpeechKeepAliveTimerRef.current !== null) {
      window.clearInterval(webSpeechKeepAliveTimerRef.current);
      webSpeechKeepAliveTimerRef.current = null;
    }
    if (audioPlaybackWatchdogRef.current !== null) {
      window.clearTimeout(audioPlaybackWatchdogRef.current);
      audioPlaybackWatchdogRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speechGenRef.current += 1;
    pendingUiActionRef.current = 'none';
    currentSpokenTextNormRef.current = '';
    currentActiveSentenceNormRef.current = '';
    clearWebSpeechTimers();

    if (ttsAbortRef.current) {
      try {
        ttsAbortRef.current.abort();
      } catch {}
      ttsAbortRef.current = null;
    }

    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    activeSourcesRef.current.clear();
    scheduledEndRef.current = 0;
    streamDoneRef.current = true;

    bumpSharedAudioOpToken();
    const sharedAudioEl = getSharedVoiceAudioElement();
    if (sharedAudioEl) {
      try {
        sharedAudioEl.onended = null;
        sharedAudioEl.onerror = null;
        sharedAudioEl.onplay = null;
        sharedAudioEl.pause();
        sharedAudioEl.currentTime = 0;
      } catch {}
    }
    if (activeHtmlAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(activeHtmlAudioUrlRef.current);
      } catch {}
      activeHtmlAudioUrlRef.current = null;
    }

    if (activeUtteranceRef.current) {
      try {
        activeUtteranceRef.current.onstart = null;
        activeUtteranceRef.current.onend = null;
        activeUtteranceRef.current.onerror = null;
      } catch {}
      activeUtteranceRef.current = null;
    }

    try {
      if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        (window.speechSynthesis.speaking || window.speechSynthesis.pending)
      ) {
        lastSpeechCancelAtRef.current = Date.now();
        window.speechSynthesis.cancel();
      }
    } catch {}

    pausedForMobileSpeechRef.current = false;
    isSpeakingRef.current = false;
    stopMeterLoop();
    if (isMountedRef.current) setIsSpeaking(false);
  }, [clearWebSpeechTimers, stopMeterLoop]);

  const executeUiAction = useCallback(
    (action: UppaAssistantResponse['uiAction']) => {
      if (!action || action === 'none') return;
      pauseRecognitionNow(true);
      stopSpeaking();
      onHandsFreeNavigateAway?.();
      if (action === 'open_sos') {
        const mode = parseSosVoiceAction(lastDispatchedNormRef.current.text) || 'open_panel';
        if (onOpenSos) onOpenSos(mode);
        else onBackToMap();
      } else if (action === 'open_map') onBackToMap();
      else if (action === 'open_taxis') onOpenTaxis();
      else if (action === 'open_chat') onOpenChat();
      else if (action === 'open_viajante') (onOpenViajante ? onOpenViajante() : onOpenTaxis());
      else if (action === 'open_ticket') (onOpenTicket ? onOpenTicket() : onBackToMap());
      else if (action === 'open_publicidad') (onOpenPublicidad ? onOpenPublicidad() : onBackToMap());
      // open_tren y open_stops ya no redirigen automáticamente: el asistente responde en la misma pantalla.
    },
    [
      onBackToMap,
      onHandsFreeNavigateAway,
      onOpenChat,
      onOpenPublicidad,
      onOpenSos,
      onOpenStops,
      onOpenTaxis,
      onOpenTicket,
      onOpenTren,
      onOpenViajante,
      pauseRecognitionNow,
      stopSpeaking,
    ]
  );

  const finishSpeakingSession = useCallback(
    (expectedGen: number) => {
      if (expectedGen !== speechGenRef.current) return;
      clearWebSpeechTimers();
      isSpeakingRef.current = false;
      pausedForMobileSpeechRef.current = false;
      currentSpokenTextNormRef.current = '';
      currentActiveSentenceNormRef.current = '';

      if (activeHtmlAudioUrlRef.current) {
        try {
          URL.revokeObjectURL(activeHtmlAudioUrlRef.current);
        } catch {}
        activeHtmlAudioUrlRef.current = null;
      }

      // Si el turno terminó sin interrupciones, suavizar gradualmente la velocidad de respuesta
      if (interruptionTimestampsRef.current.length > 0) {
        const nextArr = interruptionTimestampsRef.current.slice(1);
        const { pruned, level } = computeInterruptionLevel(nextArr, Date.now());
        interruptionTimestampsRef.current = pruned;
        interruptionLevelRef.current = level;
      }

      stopMeterLoop();
      if (isMountedRef.current) {
        setIsSpeaking(false);
      }

      const pendingAction = pendingUiActionRef.current;
      if (pendingAction && pendingAction !== 'none') {
        pendingUiActionRef.current = 'none';
        executeUiAction(pendingAction);
        return;
      }

      // Modo botón de micrófono: al terminar de hablar NO reactivar escucha automática.
      micEnabledRef.current = false;
    },
    [clearWebSpeechTimers, executeUiAction, stopMeterLoop]
  );

  const startContinuousListening = useCallback(() => {
    clearRestartMicTimer();
    clearRecStartWatchdog();
    if (!isMountedRef.current) return;
    if (!micEnabledRef.current || micDeniedRef.current || isPrimingMicRef.current) return;
    if (isListeningRef.current || recognitionRef.current) return;

    const prewarmed = claimPrewarmedSpeechRecognition();
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!prewarmed && !SpeechRecognitionCtor) return;

    setPreferredAudioSession('play-and-record');

    try {
      const rec = (
        prewarmed ? prewarmed.rec : new SpeechRecognitionCtor!()
      ) as SpeechRecognitionInstanceLike;

      if (!prewarmed) {
        rec.lang = 'es-AR';
        rec.interimResults = true;
        // Turno único activado por el botón de micrófono
        rec.continuous = false;
        rec.maxAlternatives = 1;
      }

      const processedIdx = new Set<number>();

      const handlePermissionError = (errorCode: string) => {
        const permState = getMobileMicPermissionState();
        if (permState === 'denied') {
          micDeniedRef.current = true;
          needsGestureMicUnlockRef.current = false;
        } else {
          // Error por falta de gesto táctil o colisión temporal de sesión de audio en móviles: NO deshabilitar de por vida
          needsGestureMicUnlockRef.current = true;
          if (isMobileBrowser() && useContinuousModeRef.current) {
            useContinuousModeRef.current = false;
          }
        }
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        isListeningRef.current = false;
        clearRecStartWatchdog();
        if (isMountedRef.current) {
          setIsListening(false);
          setIsUserVoiceDetected(false);
        }
        if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
          if (permState === 'denied' && !spokenMicDeniedOnceRef.current && isMountedRef.current) {
            spokenMicDeniedOnceRef.current = true;
          }
        }
      };

      const dispatchVoiceQuery = (phrase: string) => {
        const clean = phrase.trim();
        if (!clean) return;
        const norm = normalizeUppaText(clean);
        if (!norm) return;

        latestInterimRef.current = '';
        lastInterimSnapshotRef.current = '';
        lastTranscriptChangeAtRef.current = 0;
        speechGapAvgMsRef.current = 320;
        speechSamplesRef.current = 0;
        const now = Date.now();
        const prev = lastDispatchedNormRef.current;
        if (now - prev.at < 1100 && prev.text === norm) {
          return;
        }
        lastDispatchedNormRef.current = { text: norm, at: now };

        clearBargeInPromptTimer();
        clearInterimCommitTimer();
        const wasInterruptedByShortCue = bargeInSilencedRef.current;
        bargeInSilencedRef.current = false;
        setIsUserVoiceDetected(false);

        // Detener el micrófono inmediatamente al detectar fin de frase / pausa inteligente
        micEnabledRef.current = false;
        if (recognitionRef.current === rec) {
          try {
            rec.onstart = null;
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            rec.stop();
          } catch {
            try {
              rec.abort();
            } catch {}
          }
          recognitionRef.current = null;
        }
        isListeningRef.current = false;
        clearRecStartWatchdog();
        if (isMountedRef.current) {
          setIsListening(false);
          setIsSmartResponding(true);
        }

        const words = norm.split(/\s+/).filter(Boolean);
        if (
          wasInterruptedByShortCue &&
          words.length <= 2 &&
          words.every((w) => BARGE_IN_ONLY_ACK_CUES.has(w))
        ) {
          hasUserInteractedRef.current = true;
          writeUppaVoiceSession(userIdRef.current, {
            activated: true,
            interacted: true,
            memory: memoryStateRef.current,
          });
          void speakTextRef.current(
            buildListeningAck(profileFirstNameRef.current),
            'none',
            'instant_shortcut'
          );
          if (isMountedRef.current) setIsSmartResponding(false);
          return;
        }

        dispatchQueryWithFreshnessRef.current(clean);
      };

      const handleStart = () => {
        clearRecStartWatchdog();
        if (!isMountedRef.current) return;
        consecutiveRecErrorsRef.current = 0;
        needsGestureMicUnlockRef.current = false;
        micDeniedRef.current = false;
        isListeningRef.current = true;
        lastTranscriptChangeAtRef.current = 0;
        lastInterimSnapshotRef.current = '';
        speechGapAvgMsRef.current = 320;
        speechSamplesRef.current = 0;
        setIsSmartResponding(false);
        if (!voiceMutedRef.current) {
          setIsListening(true);
        }
      };

      const handleResult = (e: SpeechRecognitionEventLike) => {
        clearRecStartWatchdog();
        if (!isMountedRef.current) return;
        consecutiveRecErrorsRef.current = 0;
        needsGestureMicUnlockRef.current = false;
        if (!isListeningRef.current) {
          isListeningRef.current = true;
          if (!voiceMutedRef.current) {
            setIsListening(true);
          }
        }
        let interimPhrase = '';
        let finalizedPhrase = '';

        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const txt = String(res?.[0]?.transcript || '').trim();
          if (!txt) continue;

          if (res.isFinal) {
            if (!processedIdx.has(i)) {
              processedIdx.add(i);
              finalizedPhrase = finalizedPhrase ? `${finalizedPhrase} ${txt}` : txt;
            }
          } else {
            interimPhrase = interimPhrase ? `${interimPhrase} ${txt}` : txt;
          }
        }

        const candidateText = finalizedPhrase || interimPhrase;
        if (!candidateText) return;

        // 0. Navegación ultra rápida por voz ("auxilio", "sos", "emergencia", "mapa", "taxis & motos", "viajante", "chat", "ticket", "publicidad") en <100ms sin esperar TTS ni isFinal
        const matchedSosNow = parseSosVoiceAction(candidateText, {
          isFinal: Boolean(finalizedPhrase),
        });
        const instantNavAction = matchedSosNow
          ? 'open_sos'
          : resolveInstantVoiceNavShortcut(candidateText);
        if (instantNavAction !== 'none') {
          latestInterimRef.current = '';
          hasUserInteractedRef.current = true;
          writeUppaVoiceSession(userIdRef.current, {
            activated: true,
            interacted: true,
            memory: memoryStateRef.current,
          });
          clearBargeInPromptTimer();
          clearInterimCommitTimer();
          lastDispatchedNormRef.current = {
            text: normalizeUppaText(candidateText),
            at: Date.now(),
          };
          playMicroSound('ui_tap');
          executeUiAction(instantNavAction);
          return;
        }

        // Si el micrófono está en pausa por voz ("pausar micrófono"), solo escucha reactivación o mapa
        if (isMicPausedStandbyRef.current) {
          if (!finalizedPhrase) return;
          const normWake = normalizeUppaText(finalizedPhrase);
          const wantsWake =
            /\b(activar microfono|reanudar microfono|abrir microfono|prender microfono|encender microfono|volve a escuchar|mapa|ir al mapa)\b/.test(
              normWake
            );
          if (!wantsWake) return;
        }

        // Silencio / mutear / interrumpir por voz (protegido contra eco del propio reporte al explicar comandos)
        if (isInstantVoiceMuteShortcut(candidateText, Boolean(finalizedPhrase))) {
          if (isSpeakingRef.current) {
            const elapsedMs = Date.now() - speechStartedAtRef.current;
            const normCand = normalizeUppaText(candidateText);
            const candWords = normCand.split(/\s+/).filter(Boolean);
            const approxChar = Math.max(
              0,
              Math.round(elapsedMs * 0.0155 * currentSpeechRateRef.current)
            );
            const activeWin =
              currentActiveSentenceNormRef.current ||
              currentSpokenTextNormRef.current.slice(
                Math.max(0, approxChar - 90),
                Math.max(0, approxChar + 130)
              );
            const isEchoMulti =
              candWords.length >= 2 &&
              isLikelyAssistantEcho(
                candidateText,
                currentSpokenTextNormRef.current,
                elapsedMs,
                currentActiveSentenceNormRef.current,
                currentSpeechRateRef.current
              );
            const isEchoSingle =
              candWords.length === 1 &&
              Boolean(activeWin) &&
              activeWin.includes(normCand);
            if (isEchoMulti || isEchoSingle) {
              return;
            }
          }
          latestInterimRef.current = '';
          clearBargeInPromptTimer();
          clearInterimCommitTimer();
          lastDispatchedNormRef.current = {
            text: normalizeUppaText(candidateText),
            at: Date.now(),
          };
          voiceMutedRef.current = true;
          setGlobalAssistantVoiceMuted(true);
          setIsVoiceMuted(true);
          stopSpeaking();
          setAssistantReplyText(
            'Asistente en silencio. Decí "Asistente" (o tocá el micrófono) para que vuelva a hablar.'
          );
          // Mantener escucha pasiva encendida para que el comando "Asistente" lo reactive por voz
          pushToTalkActiveRef.current = false;
          micEnabledRef.current = true;
          setIsListening(false);
          playMicroSound('ui_tap');
          return;
        }

        // Reactivación / desmuteo instantáneo de voz si está silenciada (ej: "asistente")
        if (voiceMutedRef.current) {
          if (
            parseVoiceMuteCommand(candidateText, { isFinal: Boolean(finalizedPhrase) }) === 'unmute'
          ) {
            latestInterimRef.current = '';
            accumulatedFinalRef.current = '';
            clearBargeInPromptTimer();
            clearInterimCommitTimer();
            lastDispatchedNormRef.current = {
              text: normalizeUppaText(candidateText),
              at: Date.now(),
            };
            voiceMutedRef.current = false;
            setGlobalAssistantVoiceMuted(false);
            setIsVoiceMuted(false);
            pushToTalkActiveRef.current = false;
            micEnabledRef.current = false;
            setIsListening(false);
            try {
              rec.onstart = null;
              rec.onresult = null;
              rec.onerror = null;
              rec.onend = null;
              rec.stop();
            } catch {
              try {
                rec.abort();
              } catch {}
            }
            if (recognitionRef.current === rec) recognitionRef.current = null;
            isListeningRef.current = false;
            playMicroSound('ui_tap');
            void speakText(
              '¡Listo! Ya estoy habilitado de nuevo y te escucho. Decime qué necesitás.',
              'none',
              'instant_shortcut'
            );
          }
          // En modo silencio ignorar cualquier otro audio para no interrumpir ni responder
          return;
        }

        // Barge-In en tiempo real mientras UPPA está hablando (incluyendo la introducción inicial)
        if (isSpeakingRef.current) {
          const elapsed = Date.now() - speechStartedAtRef.current;
          if (
            isLikelyAssistantEcho(
              candidateText,
              currentSpokenTextNormRef.current,
              elapsed,
              currentActiveSentenceNormRef.current,
              currentSpeechRateRef.current
            )
          ) {
            return;
          }

          // ¡El usuario habló! Registrar interrupción para adaptar velocidad y pausar voz de UPPA inmediatamente (<50ms)
          const nowTs = Date.now();
          const { pruned, level } = computeInterruptionLevel(
            [...interruptionTimestampsRef.current, nowTs],
            nowTs
          );
          interruptionTimestampsRef.current = pruned;
          interruptionLevelRef.current = level;

          stopSpeaking();
          bargeInSilencedRef.current = true;
          setIsUserVoiceDetected(true);
          setVoiceEnergyVar(0.55);
        }

        // Acumular fragmentos finalizados y parciales con detección automática de silencio para responder rápido
        let hasNewFinal = false;
        if (finalizedPhrase.trim()) {
          const prevFinal = accumulatedFinalRef.current.trim();
          const cleanFinal = finalizedPhrase.trim();
          accumulatedFinalRef.current = prevFinal
            ? `${prevFinal} ${cleanFinal}`
            : cleanFinal;
          latestInterimRef.current = '';
          hasNewFinal = true;
        } else if (interimPhrase) {
          latestInterimRef.current = interimPhrase;
        }

        const currentCombined = [
          accumulatedFinalRef.current.trim(),
          latestInterimRef.current.trim(),
        ]
          .filter(Boolean)
          .join(' ')
          .trim();

        const nowMs = Date.now();
        if (currentCombined && currentCombined !== lastInterimSnapshotRef.current) {
          lastInterimSnapshotRef.current = currentCombined;
          lastTranscriptChangeAtRef.current = nowMs;
        }

        clearInterimCommitTimer();
        clearBargeInPromptTimer();

        if (pushToTalkActiveRef.current && currentCombined) {
          const endsWithPunctuation = /[.!?…]$/.test(currentCombined);
          const autoCutoffMs = hasNewFinal
            ? endsWithPunctuation
              ? 780
              : 980
            : 1350;

          interimCommitTimerRef.current = window.setTimeout(() => {
            interimCommitTimerRef.current = null;
            if (!isMountedRef.current || !pushToTalkActiveRef.current) return;
            const latestNow = [
              accumulatedFinalRef.current.trim(),
              latestInterimRef.current.trim(),
            ]
              .filter(Boolean)
              .join(' ')
              .trim();
            if (!latestNow) return;
            if (latestNow === lastInterimSnapshotRef.current) {
              commitCapturedSpeechAndReply();
            }
          }, autoCutoffMs);
        }

        setIsUserVoiceDetected(true);
        setVoiceEnergyVar(0.48);
        if (voiceActivityDecayRef.current !== null) {
          window.clearTimeout(voiceActivityDecayRef.current);
        }
        voiceActivityDecayRef.current = window.setTimeout(() => {
          if (isMountedRef.current && !isSpeakingRef.current) {
            setIsUserVoiceDetected(false);
            setVoiceEnergyVar(0.08);
          }
        }, 520);
        return;
      };

      rec.onstart = handleStart;
      rec.onresult = handleResult;

      rec.onerror = (e: { error?: string }) => {
        clearRecStartWatchdog();
        if (!isMountedRef.current) return;
        isListeningRef.current = false;
        setIsListening(false);
        setIsUserVoiceDetected(false);

        const errCode = e?.error || '';
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          handlePermissionError(errCode);
          return;
        }

        if (errCode === 'aborted' && isSpeakingRef.current) {
          return;
        }

        if (errCode !== 'no-speech') {
          consecutiveRecErrorsRef.current = Math.min(6, consecutiveRecErrorsRef.current + 1);
          if ((errCode === 'audio-capture' || errCode === 'aborted') && isMobileBrowser() && useContinuousModeRef.current) {
            useContinuousModeRef.current = false;
          }
        }
      };

      rec.onend = () => {
        clearRecStartWatchdog();
        isListeningRef.current = false;
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        if (!isMountedRef.current) return;

        // Rescatar cualquier fragmento parcial emitido antes de que el navegador corte la sesión
        const pendingInterim = latestInterimRef.current.trim();
        if (pendingInterim) {
          const prevFinal = accumulatedFinalRef.current.trim();
          accumulatedFinalRef.current = prevFinal
            ? `${prevFinal} ${pendingInterim}`
            : pendingInterim;
          latestInterimRef.current = '';
        }

        // Si está en modo silencio, NO procesar frases acumuladas: solo reanudar escucha pasiva del comando "Asistente"
        if (voiceMutedRef.current) {
          accumulatedFinalRef.current = '';
          latestInterimRef.current = '';
          setIsListening(false);
          setIsUserVoiceDetected(false);
          if (micEnabledRef.current && !micDeniedRef.current && document.visibilityState === 'visible') {
            clearRestartMicTimer();
            restartMicTimerRef.current = window.setTimeout(() => {
              restartMicTimerRef.current = null;
              if (
                isMountedRef.current &&
                voiceMutedRef.current &&
                micEnabledRef.current &&
                !micDeniedRef.current &&
                !recognitionRef.current
              ) {
                startContinuousListening();
              }
            }, 260);
          }
          return;
        }

        // Si ya capturamos una pregunta y el navegador detectó silencio cerrando la sesión, cortar y responder rápido
        if (pushToTalkActiveRef.current && accumulatedFinalRef.current.trim()) {
          commitCapturedSpeechAndReply();
          return;
        }

        // Si todavía no dijo nada, mantener la escucha activa hasta que hable o vuelva a tocar
        if (pushToTalkActiveRef.current && micEnabledRef.current && !micDeniedRef.current && document.visibilityState === 'visible') {
          clearRestartMicTimer();
          restartMicTimerRef.current = window.setTimeout(() => {
            restartMicTimerRef.current = null;
            if (isMountedRef.current && pushToTalkActiveRef.current && micEnabledRef.current && !recognitionRef.current) {
              startContinuousListening();
            }
          }, 120);
          return;
        }

        setIsListening(false);
        setIsUserVoiceDetected(false);
        micEnabledRef.current = false;
      };

      recognitionRef.current = rec;

      // Si adoptamos una instancia precalentada desde el click de "Control Voz", reproducir estado y resultados acumulados
      if (prewarmed) {
        if (prewarmed.errorCode === 'not-allowed' || prewarmed.errorCode === 'service-not-allowed') {
          handlePermissionError(prewarmed.errorCode);
          return;
        }
        if (prewarmed.started) {
          handleStart();
        }
        if (prewarmed.bufferedResults.length > 0) {
          for (const bufferedEvent of prewarmed.bufferedResults) {
            handleResult(bufferedEvent as SpeechRecognitionEventLike);
          }
        }
      } else {
        rec.start();
      }

      // Watchdog de arranque para móviles: si SpeechRecognition queda colgado sin disparar onstart ni onresult, abortar y reintentar
      if (!isListeningRef.current) {
        recStartWatchdogRef.current = window.setTimeout(() => {
          recStartWatchdogRef.current = null;
          if (!isMountedRef.current || isListeningRef.current || recognitionRef.current !== rec) {
            return;
          }
          if (document.visibilityState !== 'visible' || !micEnabledRef.current || micDeniedRef.current || isMicPausedStandbyRef.current) {
            return;
          }
          try {
            rec.onstart = null;
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            rec.abort();
          } catch {}
          recognitionRef.current = null;
          if (isMobileBrowser() && useContinuousModeRef.current) {
            useContinuousModeRef.current = false;
          }
          consecutiveRecErrorsRef.current = Math.min(6, consecutiveRecErrorsRef.current + 1);
          micEnabledRef.current = false;
          if (isMountedRef.current) setIsListening(false);
        }, 2600);
      }
    } catch {
      clearRecStartWatchdog();
      recognitionRef.current = null;
      isListeningRef.current = false;
      consecutiveRecErrorsRef.current = Math.min(6, consecutiveRecErrorsRef.current + 1);
      if (isMountedRef.current) setIsListening(false);
    }
  }, [
    clearBargeInPromptTimer,
    clearInterimCommitTimer,
    clearRecStartWatchdog,
    clearRestartMicTimer,
    commitCapturedSpeechAndReply,
    executeUiAction,
    setVoiceEnergyVar,
    stopSpeaking,
  ]);

  useEffect(() => {
    startContinuousListeningRef.current = startContinuousListening;
  }, [startContinuousListening]);

  const ensureAudioAnalyser = useCallback(async (): Promise<{
    ctx: AudioContext;
    analyser: AnalyserNode;
  } | null> => {
    const bundle = await resumeSharedAudioBundle();
    if (!bundle) return null;
    audioCtxRef.current = bundle.ctx;
    analyserRef.current = bundle.analyser;
    return { ctx: bundle.ctx, analyser: bundle.analyser };
  }, []);

  const speakWithNaturalWebSpeech = useCallback(
    (text: string, myGen: number, speechLevel = interruptionLevelRef.current) => {
      if (myGen !== speechGenRef.current) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        finishSpeakingSession(myGen);
        return;
      }

      const sentences = splitNaturalSentences(text);
      if (sentences.length === 0) {
        finishSpeakingSession(myGen);
        return;
      }

      clearWebSpeechTimers();

      try {
        const synth = window.speechSynthesis;
        const hadActiveQueue = synth.speaking || synth.pending;
        if (hadActiveQueue) {
          lastSpeechCancelAtRef.current = Date.now();
          synth.cancel();
        }
        try {
          if (synth.paused) synth.resume();
        } catch {}

        const preferredVoice =
          preferredSpanishVoiceRef.current || pickMostNaturalSpanishVoice(synth.getVoices());
        if (preferredVoice && !preferredSpanishVoiceRef.current) {
          preferredSpanishVoiceRef.current = preferredVoice;
        }
        const targetRate = getAdaptiveWebSpeechRate(speechLevel);
        currentSpeechRateRef.current = targetRate;
        let idx = 0;
        let retriedWithoutCustomVoice = false;

        // Keep-alive contra el congelamiento silencioso de Chrome Android e iOS Safari en locuciones extensas
        webSpeechKeepAliveTimerRef.current = window.setInterval(() => {
          if (myGen !== speechGenRef.current || !isMountedRef.current) {
            clearWebSpeechTimers();
            return;
          }
          try {
            if (synth.paused) synth.resume();
          } catch {}
        }, 4000);

        const speakSentenceItem = (sentence: string, forceDefaultVoice: boolean) => {
          if (!isMountedRef.current || myGen !== speechGenRef.current || voiceMutedRef.current) {
            finishSpeakingSession(myGen);
            return;
          }

          const utterance = new SpeechSynthesisUtterance(sentence);
          utterance.lang = (!forceDefaultVoice && preferredVoice?.lang) || 'es-AR';
          utterance.rate = targetRate;
          utterance.pitch = 1.02;
          if (!forceDefaultVoice && preferredVoice) {
            utterance.voice = preferredVoice;
          }

          // Retener referencia fuerte en ref para evitar recolección de basura en Chrome Android (bug clásico de onend perdido)
          activeUtteranceRef.current = utterance;

          let started = false;
          const startGuardMs = isMobileBrowser() ? 2800 : 2400;
          if (webSpeechWatchdogTimerRef.current !== null) {
            window.clearTimeout(webSpeechWatchdogTimerRef.current);
          }
          webSpeechWatchdogTimerRef.current = window.setTimeout(() => {
            if (myGen !== speechGenRef.current || started) return;
            if (!forceDefaultVoice && preferredVoice && !retriedWithoutCustomVoice) {
              retriedWithoutCustomVoice = true;
              try {
                lastSpeechCancelAtRef.current = Date.now();
                synth.cancel();
              } catch {}
              webSpeechCancelTimerRef.current = window.setTimeout(() => {
                webSpeechCancelTimerRef.current = null;
                if (myGen === speechGenRef.current) {
                  speakSentenceItem(sentence, true);
                }
              }, 120);
              return;
            }
            pendingFirstGestureSpeakRef.current = text;
            try {
              if (synth.speaking || synth.pending) {
                lastSpeechCancelAtRef.current = Date.now();
                synth.cancel();
              }
            } catch {}
            finishSpeakingSession(myGen);
          }, startGuardMs);

          utterance.onstart = () => {
            if (myGen !== speechGenRef.current) return;
            started = true;
            if (webSpeechWatchdogTimerRef.current !== null) {
              window.clearTimeout(webSpeechWatchdogTimerRef.current);
              webSpeechWatchdogTimerRef.current = null;
            }
            pendingFirstGestureSpeakRef.current = null;
            currentActiveSentenceNormRef.current = normalizeUppaText(sentence);
            isSpeakingRef.current = true;
            if (isMountedRef.current) setIsSpeaking(true);
            startFallbackEnergyLoop();

            const maxSentenceMs = Math.max(5000, Math.min(20000, sentence.length * 125 + 3000));
            webSpeechWatchdogTimerRef.current = window.setTimeout(() => {
              if (myGen === speechGenRef.current) {
                speakNextSentence();
              }
            }, maxSentenceMs);
          };
          utterance.onend = () => {
            if (myGen !== speechGenRef.current) return;
            if (activeUtteranceRef.current === utterance) activeUtteranceRef.current = null;
            if (webSpeechWatchdogTimerRef.current !== null) {
              window.clearTimeout(webSpeechWatchdogTimerRef.current);
              webSpeechWatchdogTimerRef.current = null;
            }
            speakNextSentence();
          };
          utterance.onerror = (ev: any) => {
            if (myGen !== speechGenRef.current) return;
            if (activeUtteranceRef.current === utterance) activeUtteranceRef.current = null;
            const errName = String(ev?.error || '');
            if (errName === 'canceled' || errName === 'interrupted') {
              finishSpeakingSession(myGen);
              return;
            }
            if (!forceDefaultVoice && preferredVoice && !retriedWithoutCustomVoice) {
              retriedWithoutCustomVoice = true;
              webSpeechCancelTimerRef.current = window.setTimeout(() => {
                webSpeechCancelTimerRef.current = null;
                if (myGen === speechGenRef.current) {
                  speakSentenceItem(sentence, true);
                }
              }, 110);
              return;
            }
            finishSpeakingSession(myGen);
          };

          try {
            if (synth.paused) synth.resume();
          } catch {}
          synth.speak(utterance);
        };

        const speakNextSentence = () => {
          if (webSpeechWatchdogTimerRef.current !== null) {
            window.clearTimeout(webSpeechWatchdogTimerRef.current);
            webSpeechWatchdogTimerRef.current = null;
          }
          if (!isMountedRef.current || myGen !== speechGenRef.current || voiceMutedRef.current) {
            finishSpeakingSession(myGen);
            return;
          }
          if (idx >= sentences.length) {
            finishSpeakingSession(myGen);
            return;
          }
          const nextSentence = sentences[idx++];
          speakSentenceItem(nextSentence, retriedWithoutCustomVoice);
        };

        // Chrome Android descarta synth.speak() si se invoca menos de ~120ms después de synth.cancel() (incluso el cancel de stopSpeaking)
        const elapsedSinceCancel = Date.now() - lastSpeechCancelAtRef.current;
        const requiredDelayMs = hadActiveQueue || elapsedSinceCancel < 140
          ? Math.max(95, 140 - elapsedSinceCancel)
          : 0;

        if (requiredDelayMs > 0) {
          webSpeechCancelTimerRef.current = window.setTimeout(() => {
            webSpeechCancelTimerRef.current = null;
            if (myGen === speechGenRef.current) {
              speakNextSentence();
            }
          }, requiredDelayMs);
        } else {
          speakNextSentence();
        }
      } catch {
        finishSpeakingSession(myGen);
      }
    },
    [clearWebSpeechTimers, finishSpeakingSession, startFallbackEnergyLoop]
  );

  const speakText = useCallback(
    async (
      text: string,
      queuedAction: UppaAssistantResponse['uiAction'] = 'none',
      priority: 'instant_shortcut' | 'standard' = 'standard',
      writtenTextOverride?: string
    ) => {
      const clean = text.trim();
      if (!clean) {
        if (queuedAction && queuedAction !== 'none') {
          executeUiAction(queuedAction);
        }
        return;
      }

      // Si es salida a pantalla principal o emergencia SOS, ejecutamos de inmediato (0ms) sin esperar síntesis de voz
      if (queuedAction === 'open_map' || queuedAction === 'open_sos') {
        executeUiAction(queuedAction);
        return;
      }

      setAssistantReplyText((writtenTextOverride || clean).trim());

      stopSpeaking();
      pendingUiActionRef.current = queuedAction;

      if (voiceMutedRef.current) {
        const myGen = speechGenRef.current;
        finishSpeakingSession(myGen);
        return;
      }

      // En móviles Android/iOS, liberar brevemente el micrófono mientras UPPA habla evita que el sistema silencie el altavoz o desvíe al auricular
      const onMobile = isMobileBrowser();
      let didStopMobileMic = false;
      if (onMobile) {
        pausedForMobileSpeechRef.current = true;
        if (recognitionRef.current || isListeningRef.current) {
          didStopMobileMic = true;
          clearRestartMicTimer();
          clearRecStartWatchdog();
          const activeRec = recognitionRef.current;
          recognitionRef.current = null;
          isListeningRef.current = false;
          if (isMountedRef.current) setIsListening(false);
          if (activeRec) {
            try {
              activeRec.onstart = null;
              activeRec.onresult = null;
              activeRec.onerror = null;
              activeRec.onend = null;
              activeRec.stop();
            } catch {
              try {
                activeRec.abort();
              } catch {}
            }
          }
        }
        setPreferredAudioSession('playback');
      } else {
        // Solo escuchar cuando el usuario pulsa el botón de micrófono
        setPreferredAudioSession('playback');
      }

      const myGen = ++speechGenRef.current;
      const speechLevel = interruptionLevelRef.current;
      const audioRate = getAdaptiveAudioRate(speechLevel);
      const ttsDeadlineMs = getAdaptiveTtsDeadlineMs(speechLevel);
      const cacheKey = normalizeUppaText(formatTextForLocalSpeech(clean));
      currentSpokenTextNormRef.current = cacheKey;
      currentActiveSentenceNormRef.current = '';
      currentSpeechRateRef.current = audioRate;
      speechStartedAtRef.current = Date.now();
      isSpeakingRef.current = true;
      if (isMountedRef.current) setIsSpeaking(true);

      const playAudioSrcViaHtmlElement = async (
        srcUrl: string,
        isObjectUrl: boolean,
        startTimeoutMs = 4500
      ): Promise<boolean> => {
        const el = getSharedVoiceAudioElement();
        if (!el || myGen !== speechGenRef.current) return false;
        const myOp = bumpSharedAudioOpToken();
        if (activeHtmlAudioUrlRef.current && activeHtmlAudioUrlRef.current !== srcUrl) {
          try {
            URL.revokeObjectURL(activeHtmlAudioUrlRef.current);
          } catch {}
          activeHtmlAudioUrlRef.current = null;
        }
        if (isObjectUrl) {
          activeHtmlAudioUrlRef.current = srcUrl;
        }
        el.onended = null;
        el.onerror = null;
        el.onplay = null;
        el.muted = false;
        el.volume = 1;
        el.playbackRate = Math.max(0.85, Math.min(1.4, audioRate));
        el.src = srcUrl;
        try {
          el.load();
        } catch {}

        return new Promise<boolean>((resolve) => {
          let settled = false;
          let playStartGuard: number | null = window.setTimeout(() => {
            if (!settled) {
              finish(false);
            }
          }, startTimeoutMs);
          const clearStartGuard = () => {
            if (playStartGuard !== null) {
              window.clearTimeout(playStartGuard);
              playStartGuard = null;
            }
          };
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            clearStartGuard();
            resolve(ok);
          };
          el.onplay = () => {
            if (myGen !== speechGenRef.current || getSharedAudioOpToken() !== myOp) {
              finish(false);
              return;
            }
            pendingFirstGestureSpeakRef.current = null;
            startFallbackEnergyLoop();
            finish(true);
          };
          el.onended = () => {
            clearStartGuard();
            if (myGen !== speechGenRef.current || getSharedAudioOpToken() !== myOp) return;
            finishSpeakingSession(myGen);
            finish(true);
          };
          el.onerror = () => {
            if (getSharedAudioOpToken() !== myOp) return;
            finish(false);
          };
          try {
            const p = el.play();
            if (p && typeof p.then === 'function') {
              p.then(() => {
                if (myGen === speechGenRef.current && getSharedAudioOpToken() === myOp) {
                  pendingFirstGestureSpeakRef.current = null;
                  startFallbackEnergyLoop();
                  finish(true);
                }
              }).catch(() => finish(false));
            }
          } catch {
            finish(false);
            return;
          }
          // Watchdog de seguridad para <audio>
          if (audioPlaybackWatchdogRef.current !== null) {
            window.clearTimeout(audioPlaybackWatchdogRef.current);
          }
          audioPlaybackWatchdogRef.current = window.setTimeout(() => {
            if (
              myGen === speechGenRef.current &&
              getSharedAudioOpToken() === myOp &&
              isSpeakingRef.current
            ) {
              finishSpeakingSession(myGen);
            }
          }, Math.max(12000, Math.min(48000, clean.length * 145 + 7000)));
        });
      };

      const playWavBlobViaHtmlAudio = (wavBlob: Blob): Promise<boolean> =>
        playAudioSrcViaHtmlElement(URL.createObjectURL(wavBlob), true, 2400);

      // En móviles: AudioContext PRIMARIO (una vez desbloqueado en cualquier toque permanece 'running' siempre,
      // agenda cada oración sin pausas 0ms gap y evita bloqueos de <audio>.src en iOS/Android).
      // Fallback 1: <audio playsInline> por cola WAV. Fallback 2: speechSynthesis seguro para móvil.
      if (onMobile && Date.now() >= ttsCircuitOpenUntilRef.current) {
        const cachedWavEarly = ttsWavCacheRef.current.get(cacheKey);
        if (cachedWavEarly) {
          if (didStopMobileMic) {
            await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
            if (myGen !== speechGenRef.current) return;
          }
          try {
            const ctxBundle = await ensureAudioAnalyser();
            if (myGen !== speechGenRef.current) return;
            if (ctxBundle && ctxBundle.ctx.state === 'running') {
              const arr = await cachedWavEarly.arrayBuffer();
              if (myGen !== speechGenRef.current) return;
              const decoded = await ctxBundle.ctx.decodeAudioData(arr.slice(0));
              if (myGen !== speechGenRef.current) return;
              pendingFirstGestureSpeakRef.current = null;
              startAnalyserMeterLoop();
              const src = ctxBundle.ctx.createBufferSource();
              src.buffer = decoded;
              src.playbackRate.value = Math.max(0.85, Math.min(1.4, audioRate));
              src.connect(ctxBundle.analyser);
              activeSourcesRef.current.add(src);
              const startAt = Math.max(ctxBundle.ctx.currentTime + 0.01, scheduledEndRef.current);
              scheduledEndRef.current = startAt + decoded.duration / src.playbackRate.value;
              src.onended = () => {
                activeSourcesRef.current.delete(src);
                if (myGen === speechGenRef.current) finishSpeakingSession(myGen);
              };
              src.start(startAt);
              if (audioPlaybackWatchdogRef.current !== null) {
                window.clearTimeout(audioPlaybackWatchdogRef.current);
              }
              audioPlaybackWatchdogRef.current = window.setTimeout(() => {
                if (myGen === speechGenRef.current && isSpeakingRef.current) {
                  finishSpeakingSession(myGen);
                }
              }, Math.max(4000, Math.round((decoded.duration / src.playbackRate.value) * 1000) + 3000));
              return;
            }
          } catch {}
          const playedCached = await playWavBlobViaHtmlAudio(cachedWavEarly);
          if (playedCached || myGen !== speechGenRef.current) return;
        } else {
          // Oración 0 corta (≤115 chars) para arrancar ~2x más rápido; resto ≤210 chars.
          const mobileChunks = groupSentencesForMobileWavQueue(clean, 115, 210);
          if (mobileChunks.length > 0) {
            const prefetchedBlobs = new Map<number, Promise<Blob | null>>();
            const startPrefetch = (idx: number) => {
              if (idx >= mobileChunks.length || prefetchedBlobs.has(idx)) return;
              const chunkText = mobileChunks[idx];
              const chunkKey = normalizeUppaText(formatTextForLocalSpeech(chunkText));
              const cachedChunk = ttsWavCacheRef.current.get(chunkKey);
              if (cachedChunk) {
                prefetchedBlobs.set(idx, Promise.resolve(cachedChunk));
                return;
              }
              const p = fetch(buildServerTtsWavUrl(chunkText), { method: 'GET' })
                .then(async (resp) => {
                  if (!resp.ok) return null;
                  const blob = await resp.blob();
                  if (blob.size < 48) return null;
                  if (ttsWavCacheRef.current.size >= 48) {
                    const oldestKey = ttsWavCacheRef.current.keys().next().value;
                    if (oldestKey) ttsWavCacheRef.current.delete(oldestKey);
                  }
                  ttsWavCacheRef.current.set(chunkKey, blob);
                  return blob;
                })
                .catch(() => null);
              prefetchedBlobs.set(idx, p);
            };

            // Prefetch en paralelo de la oración 0 y la oración 1 para respuesta ultrarrápida y cero silencio entre frases
            startPrefetch(0);
            if (mobileChunks.length > 1) startPrefetch(1);

            const ctxBundle = await ensureAudioAnalyser().catch(() => null);
            if (myGen !== speechGenRef.current || !isMountedRef.current) return;

            if (ctxBundle && ctxBundle.ctx.state === 'running') {
              const ctx = ctxBundle.ctx;
              const rate = Math.max(0.85, Math.min(1.4, audioRate));
              let queuedAny = false;
              let loopCompleted = false;
              let lastEndTime = Math.max(ctx.currentTime + 0.015, scheduledEndRef.current);
              let failedChunkIdx = -1;

              for (let idx = 0; idx < mobileChunks.length; idx++) {
                if (myGen !== speechGenRef.current || !isMountedRef.current) return;
                if (idx + 1 < mobileChunks.length) startPrefetch(idx + 1);
                if (idx + 2 < mobileChunks.length) startPrefetch(idx + 2);
                const blob = await prefetchedBlobs.get(idx);
                if (myGen !== speechGenRef.current || !isMountedRef.current) return;
                if (!blob) {
                  if (!queuedAny) {
                    failedChunkIdx = idx;
                    break;
                  }
                  continue;
                }
                let decoded: AudioBuffer;
                try {
                  const arr = await blob.arrayBuffer();
                  if (myGen !== speechGenRef.current || !isMountedRef.current) return;
                  decoded = await ctx.decodeAudioData(arr.slice(0));
                } catch {
                  if (!queuedAny) {
                    failedChunkIdx = idx;
                    break;
                  }
                  continue;
                }
                if (ctx.state === 'suspended') {
                  try {
                    await ctx.resume();
                  } catch {}
                }
                const src = ctx.createBufferSource();
                src.buffer = decoded;
                src.playbackRate.value = rate;
                src.connect(ctxBundle.analyser);
                activeSourcesRef.current.add(src);
                const startAt = Math.max(ctx.currentTime + 0.012, lastEndTime);
                lastEndTime = startAt + decoded.duration / rate;
                scheduledEndRef.current = lastEndTime;
                src.onended = () => {
                  activeSourcesRef.current.delete(src);
                  if (myGen !== speechGenRef.current) return;
                  if (loopCompleted && activeSourcesRef.current.size === 0) {
                    finishSpeakingSession(myGen);
                  }
                };
                if (!queuedAny) {
                  queuedAny = true;
                  pendingFirstGestureSpeakRef.current = null;
                  startAnalyserMeterLoop();
                }
                src.start(startAt);
                if (audioPlaybackWatchdogRef.current !== null) {
                  window.clearTimeout(audioPlaybackWatchdogRef.current);
                }
                const remainingMs = Math.max(
                  4000,
                  Math.round((lastEndTime - ctx.currentTime) * 1000) + 3200
                );
                audioPlaybackWatchdogRef.current = window.setTimeout(() => {
                  if (myGen === speechGenRef.current && isSpeakingRef.current) {
                    finishSpeakingSession(myGen);
                  }
                }, remainingMs);
              }

              loopCompleted = true;
              if (queuedAny) {
                if (activeSourcesRef.current.size === 0 && myGen === speechGenRef.current) {
                  finishSpeakingSession(myGen);
                }
                return;
              }
              if (failedChunkIdx === 0) {
                // Red/TTS devolvió vacío: saltar directo a speechSynthesis
                pendingFirstGestureSpeakRef.current = clean;
                speakWithNaturalWebSpeech(clean, myGen, speechLevel);
                return;
              }
            }

            // Fallback 1: <audio playsInline> en cola (reutiliza blobs ya prefetcheados)
            const playOneMobileChunk = async (idx: number): Promise<boolean> => {
              if (myGen !== speechGenRef.current || !isMountedRef.current) return true;
              const chunkText = mobileChunks[idx];
              const chunkKey = normalizeUppaText(formatTextForLocalSpeech(chunkText));
              const el = getSharedVoiceAudioElement();
              if (!el) return false;

              let srcUrl = buildServerTtsWavUrl(chunkText);
              let isObjUrl = false;
              const cachedChunk = ttsWavCacheRef.current.get(chunkKey);
              if (cachedChunk) {
                srcUrl = URL.createObjectURL(cachedChunk);
                isObjUrl = true;
              } else if (prefetchedBlobs.has(idx)) {
                const waited = await prefetchedBlobs.get(idx);
                if (myGen !== speechGenRef.current) return true;
                if (waited) {
                  srcUrl = URL.createObjectURL(waited);
                  isObjUrl = true;
                }
              }

              if (idx + 1 < mobileChunks.length) {
                startPrefetch(idx + 1);
              }

              const myOp = bumpSharedAudioOpToken();
              if (activeHtmlAudioUrlRef.current && activeHtmlAudioUrlRef.current !== srcUrl) {
                try {
                  URL.revokeObjectURL(activeHtmlAudioUrlRef.current);
                } catch {}
                activeHtmlAudioUrlRef.current = null;
              }
              if (isObjUrl) activeHtmlAudioUrlRef.current = srcUrl;

              el.onended = null;
              el.onerror = null;
              el.onplay = null;
              el.muted = false;
              el.volume = 1;
              el.playbackRate = Math.max(0.85, Math.min(1.4, audioRate));
              el.src = srcUrl;
              try {
                el.load();
              } catch {}

              const startedOk = await new Promise<boolean>((resolve) => {
                let settled = false;
                let endedFired = false;
                const finish = (ok: boolean) => {
                  if (settled) return;
                  settled = true;
                  if (guardTimer !== null) window.clearTimeout(guardTimer);
                  resolve(ok);
                };
                const guardTimer: number | null = window.setTimeout(() => {
                  if (!settled) finish(false);
                }, idx === 0 ? 8500 : 7000);

                el.onplay = () => {
                  if (myGen !== speechGenRef.current || getSharedAudioOpToken() !== myOp) {
                    finish(false);
                    return;
                  }
                  pendingFirstGestureSpeakRef.current = null;
                  startFallbackEnergyLoop();
                  finish(true);
                };
                el.onerror = () => {
                  if (getSharedAudioOpToken() !== myOp) return;
                  finish(false);
                };
                el.onended = () => {
                  if (endedFired) return;
                  endedFired = true;
                  if (guardTimer !== null) window.clearTimeout(guardTimer);
                  if (myGen !== speechGenRef.current || getSharedAudioOpToken() !== myOp) return;
                  if (idx + 1 < mobileChunks.length) {
                    void playOneMobileChunk(idx + 1).then((okNext) => {
                      if (!okNext && myGen === speechGenRef.current) {
                        finishSpeakingSession(myGen);
                      }
                    });
                  } else {
                    finishSpeakingSession(myGen);
                  }
                  finish(true);
                };

                try {
                  const p = el.play();
                  if (p && typeof p.then === 'function') {
                    p.then(() => {
                      if (myGen === speechGenRef.current && getSharedAudioOpToken() === myOp) {
                        pendingFirstGestureSpeakRef.current = null;
                        startFallbackEnergyLoop();
                        finish(true);
                      }
                    }).catch(() => finish(false));
                  }
                } catch {
                  finish(false);
                }

                if (audioPlaybackWatchdogRef.current !== null) {
                  window.clearTimeout(audioPlaybackWatchdogRef.current);
                }
                audioPlaybackWatchdogRef.current = window.setTimeout(() => {
                  if (
                    myGen === speechGenRef.current &&
                    getSharedAudioOpToken() === myOp &&
                    isSpeakingRef.current
                  ) {
                    if (idx + 1 < mobileChunks.length) {
                      void playOneMobileChunk(idx + 1);
                    } else {
                      finishSpeakingSession(myGen);
                    }
                  }
                }, Math.max(9500, Math.min(32000, chunkText.length * 135 + 6000)));
              });

              return startedOk;
            };

            const queueStarted = await playOneMobileChunk(0);
            if (queueStarted || myGen !== speechGenRef.current) return;
            // Fallback 2: speechSynthesis seguro para móvil
            pendingFirstGestureSpeakRef.current = clean;
            speakWithNaturalWebSpeech(clean, myGen, speechLevel);
            return;
          }
        }
      }

      // Reproducción instantánea 0ms si el AudioBuffer está cacheado y AudioContext está running
      const cachedBuffers = ttsBufferCacheRef.current.get(cacheKey);
      if (cachedBuffers && cachedBuffers.length > 0 && !onMobile) {
        try {
          const audioSetup = await ensureAudioAnalyser();
          if (myGen !== speechGenRef.current) return;
          if (!audioSetup || audioSetup.ctx.state !== 'running') {
            const cachedWavDesktop = ttsWavCacheRef.current.get(cacheKey);
            if (cachedWavDesktop) {
              const played = await playWavBlobViaHtmlAudio(cachedWavDesktop);
              if (played || myGen !== speechGenRef.current) return;
            }
            speakWithNaturalWebSpeech(clean, myGen, speechLevel);
            return;
          }
          const { ctx, analyser } = audioSetup;
          startAnalyserMeterLoop();
          let nextStart = ctx.currentTime + 0.01;
          let totalMs = 0;
          streamDoneRef.current = true;
          for (const buf of cachedBuffers) {
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.playbackRate.value = audioRate;
            src.connect(analyser);
            activeSourcesRef.current.add(src);
            src.onended = () => {
              activeSourcesRef.current.delete(src);
              if (myGen === speechGenRef.current && activeSourcesRef.current.size === 0) {
                finishSpeakingSession(myGen);
              }
            };
            src.start(nextStart);
            const sliceSec = buf.duration / audioRate;
            nextStart += sliceSec;
            totalMs += sliceSec * 1000;
          }
          scheduledEndRef.current = nextStart;
          audioPlaybackWatchdogRef.current = window.setTimeout(() => {
            if (myGen === speechGenRef.current && isSpeakingRef.current) {
              finishSpeakingSession(myGen);
            }
          }, Math.max(4000, Math.round(totalMs) + 3500));
          return;
        } catch {}
      }

      // En móviles NUNCA omitir el audio real del servidor por 'instant_shortcut' (la síntesis local del navegador suele estar muda en Android/iOS)
      if ((!onMobile && priority === 'instant_shortcut') || Date.now() < ttsCircuitOpenUntilRef.current) {
        speakWithNaturalWebSpeech(clean, myGen, Math.max(1, speechLevel));
        return;
      }

      const abortCtrl = new AbortController();
      ttsAbortRef.current = abortCtrl;
      streamDoneRef.current = false;

      let playedNeuralAudio = false;
      let firstChunkDeadlineTimer: number | null = null;
      let deadlineTriggered = false;

      const clearFirstChunkDeadline = () => {
        if (firstChunkDeadlineTimer !== null) {
          window.clearTimeout(firstChunkDeadlineTimer);
          firstChunkDeadlineTimer = null;
        }
      };

      try {
        // Límite dinámico para el primer chunk neuronal; si realmente no responde, caer a voz local
        firstChunkDeadlineTimer = window.setTimeout(() => {
          firstChunkDeadlineTimer = null;
          if (!playedNeuralAudio && myGen === speechGenRef.current) {
            deadlineTriggered = true;
            ttsConsecutiveFailuresRef.current += 1;
            if (ttsConsecutiveFailuresRef.current >= 3) {
              ttsCircuitOpenUntilRef.current = Date.now() + 45_000;
            }
            try {
              abortCtrl.abort();
            } catch {}
            speakWithNaturalWebSpeech(clean, myGen, speechLevel);
          }
        }, ttsDeadlineMs);

        const audioSetup = onMobile ? null : await ensureAudioAnalyser();
        const canUseWebAudioStreaming = Boolean(
          !onMobile && audioSetup && audioSetup.ctx.state === 'running'
        );
        if (deadlineTriggered || myGen !== speechGenRef.current) {
          clearFirstChunkDeadline();
          return;
        }

        const response = await fetch('/api/ccv/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean }),
          signal: abortCtrl.signal,
        });

        if (deadlineTriggered || myGen !== speechGenRef.current) {
          clearFirstChunkDeadline();
          return;
        }

        const contentType = response.headers.get('content-type') || '';
        if (!response.ok || !response.body || !contentType.includes('text/event-stream')) {
          if (response.status >= 500 || response.status === 429) {
            ttsCircuitOpenUntilRef.current = Date.now() + 45_000;
          } else {
            ttsCircuitOpenUntilRef.current = Date.now() + 180_000;
          }
          throw new Error(`Neural TTS HTTP ${response.status}`);
        }

        const rawPcmChunks: Uint8Array[] = [];
        const bufferedChunks: AudioBuffer[] = [];
        if (canUseWebAudioStreaming && audioSetup) {
          scheduledEndRef.current = Math.max(audioSetup.ctx.currentTime + 0.015, scheduledEndRef.current);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let oddByte: number | null = null;
        let sseIdleWatchdog: number | null = null;

        const bumpSseIdleWatchdog = () => {
          if (sseIdleWatchdog !== null) window.clearTimeout(sseIdleWatchdog);
          sseIdleWatchdog = window.setTimeout(() => {
            if (myGen === speechGenRef.current && !streamDoneRef.current) {
              try {
                abortCtrl.abort();
              } catch {}
              streamDoneRef.current = true;
              if (activeSourcesRef.current.size === 0 && rawPcmChunks.length === 0) {
                finishSpeakingSession(myGen);
              }
            }
          }, 9000);
        };
        const clearSseIdleWatchdog = () => {
          if (sseIdleWatchdog !== null) {
            window.clearTimeout(sseIdleWatchdog);
            sseIdleWatchdog = null;
          }
        };

        const handlePcmBase64 = (b64: string) => {
          if (myGen !== speechGenRef.current || deadlineTriggered) return;
          const binary = window.atob(b64);
          const rawLen = binary.length;
          if (rawLen === 0) return;

          const totalBytes = (oddByte !== null ? 1 : 0) + rawLen;
          const combined = new Uint8Array(totalBytes);
          let offset = 0;
          if (oddByte !== null) {
            combined[0] = oddByte;
            offset = 1;
            oddByte = null;
          }
          for (let i = 0; i < rawLen; i++) {
            combined[offset + i] = binary.charCodeAt(i);
          }

          const evenLen = combined.length - (combined.length % 2);
          if (combined.length % 2 === 1) {
            oddByte = combined[combined.length - 1];
          }
          if (evenLen < 2) return;

          const cleanBytes = combined.subarray(0, evenLen);
          rawPcmChunks.push(cleanBytes);

          if (!canUseWebAudioStreaming || !audioSetup) {
            // En modo WAV (<audio>), cancelar el watchdog de primer chunk ni bien llegan datos reales
            if (rawPcmChunks.length === 1) {
              clearFirstChunkDeadline();
              ttsConsecutiveFailuresRef.current = 0;
            }
            return;
          }

          const { ctx, analyser } = audioSetup;
          if (ctx.state !== 'running') return;

          const samplesCount = evenLen / 2;
          const audioBuffer = ctx.createBuffer(1, samplesCount, 24000);
          const channel = audioBuffer.getChannelData(0);
          const view = new DataView(cleanBytes.buffer, cleanBytes.byteOffset, evenLen);

          for (let i = 0; i < samplesCount; i++) {
            channel[i] = view.getInt16(i * 2, true) / 32768;
          }

          if (!playedNeuralAudio) {
            clearFirstChunkDeadline();
            ttsConsecutiveFailuresRef.current = 0;
            startAnalyserMeterLoop();
          }

          bufferedChunks.push(audioBuffer);
          const src = ctx.createBufferSource();
          src.buffer = audioBuffer;
          src.playbackRate.value = audioRate;
          src.connect(analyser);

          const startAt = Math.max(ctx.currentTime + 0.012, scheduledEndRef.current);
          scheduledEndRef.current = startAt + audioBuffer.duration / audioRate;
          playedNeuralAudio = true;

          activeSourcesRef.current.add(src);
          src.onended = () => {
            activeSourcesRef.current.delete(src);
            if (
              myGen === speechGenRef.current &&
              streamDoneRef.current &&
              activeSourcesRef.current.size === 0
            ) {
              finishSpeakingSession(myGen);
            }
          };
          src.start(startAt);
        };

        bumpSseIdleWatchdog();
        while (true) {
          const { done, value } = await reader.read();
          if (deadlineTriggered || myGen !== speechGenRef.current) {
            clearSseIdleWatchdog();
            clearFirstChunkDeadline();
            return;
          }
          if (done) break;
          bumpSseIdleWatchdog();

          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split('\n\n');
          sseBuffer = frames.pop() || '';

          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;
            try {
              const evt = JSON.parse(jsonStr) as { audio?: string; done?: boolean; error?: string };
              if (evt.audio) {
                handlePcmBase64(evt.audio);
              } else if (evt.error && !playedNeuralAudio && rawPcmChunks.length === 0) {
                throw new Error(evt.error);
              }
            } catch (parseErr) {
              if (!playedNeuralAudio && rawPcmChunks.length === 0) throw parseErr;
            }
          }
        }

        clearSseIdleWatchdog();
        clearFirstChunkDeadline();
        streamDoneRef.current = true;
        if (myGen !== speechGenRef.current || deadlineTriggered) return;

        if (rawPcmChunks.length === 0) {
          throw new Error('Empty neural TTS stream');
        }

        const wavBlob = buildWavBlobFromPcmChunks(rawPcmChunks, 24000);
        if (clean.length <= 420) {
          if (ttsWavCacheRef.current.size >= 30) {
            const oldestKey = ttsWavCacheRef.current.keys().next().value;
            if (oldestKey) ttsWavCacheRef.current.delete(oldestKey);
          }
          ttsWavCacheRef.current.set(cacheKey, wavBlob);
        }

        if (bufferedChunks.length > 0 && clean.length <= 360) {
          if (ttsBufferCacheRef.current.size >= 30) {
            const oldestKey = ttsBufferCacheRef.current.keys().next().value;
            if (oldestKey) ttsBufferCacheRef.current.delete(oldestKey);
          }
          ttsBufferCacheRef.current.set(cacheKey, bufferedChunks);
        }

        // En móviles (o si WebAudio no reprodujo): reproducir el WAV real por el elemento <audio playsInline> desbloqueado
        if (!playedNeuralAudio) {
          const playedViaEl = await playWavBlobViaHtmlAudio(wavBlob);
          if (playedViaEl) {
            playedNeuralAudio = true;
            return;
          }
          // Último intento: decodificar en AudioContext si existe
          const fallbackBundle = await ensureAudioAnalyser();
          if (fallbackBundle && fallbackBundle.ctx.state === 'running' && myGen === speechGenRef.current) {
            try {
              const arrayBuf = await wavBlob.arrayBuffer();
              const decoded = await fallbackBundle.ctx.decodeAudioData(arrayBuf.slice(0));
              if (myGen !== speechGenRef.current) return;
              startAnalyserMeterLoop();
              const src = fallbackBundle.ctx.createBufferSource();
              src.buffer = decoded;
              src.playbackRate.value = audioRate;
              src.connect(fallbackBundle.analyser);
              activeSourcesRef.current.add(src);
              src.onended = () => {
                activeSourcesRef.current.delete(src);
                if (myGen === speechGenRef.current) finishSpeakingSession(myGen);
              };
              src.start(0);
              playedNeuralAudio = true;
              audioPlaybackWatchdogRef.current = window.setTimeout(() => {
                if (myGen === speechGenRef.current && isSpeakingRef.current) {
                  finishSpeakingSession(myGen);
                }
              }, Math.max(4000, Math.round((decoded.duration / audioRate) * 1000) + 3500));
              return;
            } catch {}
          }
          // Si el navegador todavía bloqueó reproducción automática antes del primer toque, guardar para reproducir en el toque + respaldo WebSpeech
          pendingFirstGestureSpeakRef.current = clean;
          speakWithNaturalWebSpeech(clean, myGen, speechLevel);
          return;
        }

        if (audioSetup) {
          const remainingMs = Math.max(2500, Math.round((scheduledEndRef.current - audioSetup.ctx.currentTime) * 1000) + 3000);
          audioPlaybackWatchdogRef.current = window.setTimeout(() => {
            if (myGen === speechGenRef.current && isSpeakingRef.current) {
              finishSpeakingSession(myGen);
            }
          }, remainingMs);
        }

        if (activeSourcesRef.current.size === 0) {
          finishSpeakingSession(myGen);
        }
      } catch (err: any) {
        clearFirstChunkDeadline();
        if (deadlineTriggered) return;
        if (err?.name === 'AbortError' || myGen !== speechGenRef.current) return;
        ttsConsecutiveFailuresRef.current += 1;
        if (ttsConsecutiveFailuresRef.current >= 3) {
          ttsCircuitOpenUntilRef.current = Date.now() + 45_000;
        }
        if (!playedNeuralAudio) {
          speakWithNaturalWebSpeech(clean, myGen, speechLevel);
        } else {
          streamDoneRef.current = true;
          if (activeSourcesRef.current.size === 0) {
            finishSpeakingSession(myGen);
          }
        }
      }
    },
    [
      ensureAudioAnalyser,
      executeUiAction,
      finishSpeakingSession,
      speakWithNaturalWebSpeech,
      startAnalyserMeterLoop,
      startContinuousListening,
      stopSpeaking,
    ]
  );

  useEffect(() => {
    speakTextRef.current = speakText;
  }, [speakText]);

  const submitPedirTransporte = useCallback(
    async (draft: PedirDraftState) => {
      if (hasActiveRideLock) {
        void speakText(activeRideLockMessage || 'Ya tenés un viaje activo en curso.');
        return false;
      }
      if (!isPasajeroProfile && onSwitchToPasajero) {
        const switched = await onSwitchToPasajero();
        if (!switched) {
          void speakText('Cambiá tu perfil a Pasajero desde el mapa para emitir el pedido.');
          return false;
        }
      }
      if (!draft.origen.trim() || !draft.destino.trim() || draft.nombre.trim().length < 2 || !isValidDni(draft.dni)) {
        return false;
      }

      try {
        const allowShared =
          draft.tipoVehiculo === 'auto' &&
          draft.viajeCompartido &&
          contextData.snapshot.providers.counts.auto > 0;
        await crearSolicitudTransporte({
          pasajeroId: currentUser.id || `usr-${Date.now()}`,
          nombrePasajero: draft.nombre.trim(),
          pasajeroDni: normalizeDni(draft.dni),
          telefonoPasajero: draft.telefono.trim(),
          pasajeroSosTelefono: draft.sosTelefono.trim() || undefined,
          origen: draft.origen.trim(),
          destino: draft.destino.trim(),
          origenCoords:
            userLocation && !userLocation.isSimulated
              ? { lat: userLocation.lat, lng: userLocation.lng }
              : undefined,
          tipoVehiculoRequerido: draft.tipoVehiculo,
          precioEstimado: draft.tipoVehiculo === 'moto' ? 2200 : 3800,
          distanciaKm: 4.8,
          viajeCompartido: allowShared,
        });
        playMicroSound('payment_done');
        showToast?.('Solicitud de Transporte Alternativo enviada desde UPPA');
        onTransportRequestCreated?.();
        void speakText(
          `Listo, tu pedido de ${
            draft.tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
          } desde ${draft.origen} hasta ${draft.destino} ya fue enviado a los choferes disponibles.`
        );
        return true;
      } catch {
        void speakText('No pude enviar la solicitud en este momento. Intentá de nuevo o revisalo en el mapa.');
        return false;
      }
    },
    [
      activeRideLockMessage,
      contextData.snapshot.providers.counts.auto,
      currentUser.id,
      hasActiveRideLock,
      isPasajeroProfile,
      onSwitchToPasajero,
      onTransportRequestCreated,
      showToast,
      speakText,
      userLocation,
    ]
  );

  const submitPrestarServicio = useCallback(
    async (draft: PrestarDraftState) => {
      const cleanWa = draft.whatsapp.replace(/\D/g, '');
      const isFlete = draft.serviceMode === 'flete';
      const isMoto = draft.serviceMode === 'moto';
      const isDelivery = draft.serviceMode === 'delivery';
      const vehicleType: 'auto' | 'moto' = isMoto || isDelivery ? 'moto' : 'auto';
      const resolvedModel = isFlete
        ? draft.tipoVehiculoFlete.trim() || 'Camioneta'
        : draft.vehicleModel.trim();

      if (
        !draft.driverName.trim() ||
        !isValidDni(draft.driverDni) ||
        cleanWa.length < 8 ||
        !resolvedModel ||
        !draft.patente.trim() ||
        !draft.empresaAseguradora.trim() ||
        !draft.numeroPoliza.trim() ||
        !draft.proofDataUrl
      ) {
        return false;
      }

      try {
        const formattedWa = cleanWa.startsWith('54') ? cleanWa : `549${cleanWa}`;
        const cleanCiudad = normalizeCityName(draft.ciudad) || draft.ciudad.trim() || 'Campana';
        const cleanZone = draft.zone.trim() || cleanCiudad;
        const cleanPatente = draft.patente.trim().toUpperCase();
        const cleanPoliza = draft.numeroPoliza.trim().toUpperCase();
        const normalizedSos = normalizeSosPhone(draft.sosWhatsapp);
        const safetyIndex = calculateDriverSafetyIndex({
          vehicleType,
          serviceType: draft.serviceMode,
          esFlete: isFlete,
          tipoVehiculoFlete: draft.tipoVehiculoFlete,
          tiposCargaFlete: draft.tiposCargaFlete,
          serviciosAdicionalesFlete: draft.serviciosAdicionalesFlete,
          patente: cleanPatente,
          empresaAseguradora: draft.empresaAseguradora,
          numeroPoliza: cleanPoliza,
          whatsapp: formattedWa,
          bolsoDelivery: isDelivery,
          cascoExtra: isMoto,
        }).percentage;

        const codeObj = generateActivationCode({
          driverName: draft.driverName.trim(),
          vehicleType,
          vehicleModel: resolvedModel,
          whatsapp: cleanWa,
          hours: draft.selectedHours,
        });

        const hab = await solicitarHabilitacionChofer({
          driverId: currentUser.id || `usr-driver-${Date.now()}`,
          driverName: draft.driverName.trim(),
          dni: normalizeDni(draft.driverDni),
          vehicleType,
          serviceType: draft.serviceMode,
          esFlete: isFlete,
          ...(isFlete
            ? {
                tipoVehiculoFlete: draft.tipoVehiculoFlete.trim(),
                tiposCargaFlete: draft.tiposCargaFlete.trim(),
                serviciosAdicionalesFlete: draft.serviciosAdicionalesFlete.trim(),
              }
            : {}),
          vehicleModel: resolvedModel,
          patente: cleanPatente,
          empresaAseguradora: draft.empresaAseguradora.trim(),
          numeroPoliza: cleanPoliza,
          whatsapp: formattedWa,
          sosTelefono: normalizedSos || undefined,
          ciudad: cleanCiudad,
          zone: cleanZone,
          horas: draft.selectedHours,
          comprobanteUrl: draft.proofDataUrl,
          comprobanteFileName: draft.proofFileName || 'comprobante_transferencia.jpg',
          comprobanteSizeBytes: draft.proofSizeBytes || undefined,
          asientos: draft.serviceMode === 'auto' ? 4 : isFlete ? 0 : 1,
          aireAcondicionado: draft.serviceMode === 'auto',
          baul: !isFlete,
          cascoExtra: isMoto,
          bolsoDelivery: isDelivery,
          indiceSeguridad: safetyIndex,
        });

        const amount = PRESTADOR_PRICING[draft.selectedHours] || 3000;
        const activated = await activarHabilitacionInmediataChofer({
          habilitacionId: hab?.id,
          driverId: currentUser.id || `usr-driver-${Date.now()}`,
          driverName: draft.driverName.trim(),
          dni: normalizeDni(draft.driverDni),
          vehicleType,
          serviceType: draft.serviceMode,
          esFlete: isFlete,
          ...(isFlete
            ? {
                tipoVehiculoFlete: draft.tipoVehiculoFlete.trim(),
                tiposCargaFlete: draft.tiposCargaFlete.trim(),
                serviciosAdicionalesFlete: draft.serviciosAdicionalesFlete.trim(),
              }
            : {}),
          vehicleModel: resolvedModel,
          patente: cleanPatente,
          empresaAseguradora: draft.empresaAseguradora.trim(),
          numeroPoliza: cleanPoliza,
          whatsapp: formattedWa,
          sosTelefono: normalizedSos || undefined,
          ciudad: cleanCiudad,
          zone: cleanZone,
          horas: draft.selectedHours,
          activationCode: codeObj.code,
          comprobanteUrl: draft.proofDataUrl,
          comprobanteFileName: draft.proofFileName || 'comprobante_transferencia.jpg',
          comprobanteSizeBytes: draft.proofSizeBytes || undefined,
          asientos: draft.serviceMode === 'auto' ? 4 : isFlete ? 0 : 1,
          aireAcondicionado: draft.serviceMode === 'auto',
          baul: !isFlete,
          cascoExtra: isMoto,
          bolsoDelivery: isDelivery,
          indiceSeguridad: safetyIndex,
        });

        onPublishDriverSubmission?.(
          {
            userId: currentUser.id,
            driverName: draft.driverName.trim(),
            vehicleType,
            serviceType: draft.serviceMode,
            ...(isFlete
              ? {
                  esFlete: true,
                  tipoVehiculoFlete: draft.tipoVehiculoFlete.trim(),
                  tiposCargaFlete: draft.tiposCargaFlete.trim(),
                  serviciosAdicionalesFlete: draft.serviciosAdicionalesFlete.trim(),
                }
              : {}),
            vehicleModel: resolvedModel,
            patente: cleanPatente,
            empresaAseguradora: draft.empresaAseguradora.trim(),
            numeroPoliza: cleanPoliza,
            whatsapp: formattedWa,
            sosTelefono: normalizedSos || undefined,
            ciudad: cleanCiudad,
            zone: cleanZone,
            lat: userLocation?.lat || -34.175,
            lng: userLocation?.lng || -58.965,
            hoursPaid: draft.selectedHours,
            activationCode: codeObj.code,
            asientos: draft.serviceMode === 'auto' ? 4 : isFlete ? 0 : 1,
            aireAcondicionado: draft.serviceMode === 'auto',
            baul: !isFlete,
            cascoExtra: isMoto,
            bolsoDelivery: isDelivery,
            indiceSeguridad: safetyIndex,
          },
          {
            userId: currentUser.id,
            userName: draft.driverName.trim(),
            whatsapp: cleanWa,
            vehicleType,
            vehicleModel: resolvedModel,
            zone: cleanZone,
            amount,
            hours: draft.selectedHours,
            proofUrl: draft.proofDataUrl,
            proofFileName: draft.proofFileName || 'comprobante_transferencia.jpg',
            alias: 'luciaveronicag',
            activationCode: codeObj.code,
          }
        );

        onActivateDriverSession?.(activated.session);
        playMicroSound('payment_done');
        showToast?.(`¡Prestador habilitado desde UPPA! Código ${codeObj.code}`);
        void speakText(
          `Excelente, ${draft.driverName}. Tu servicio ya quedó habilitado en la plataforma por ${draft.selectedHours} horas.`
        );
        return true;
      } catch {
        void speakText('No pude completar el alta de prestador por ahora. Podés revisarlo desde el mapa.');
        return false;
      }
    },
    [
      currentUser.id,
      onActivateDriverSession,
      onPublishDriverSubmission,
      showToast,
      speakText,
      userLocation,
    ]
  );

  const sendMessageToUppa = useCallback(
    (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) return;

      const curContext = contextDataRef.current;
      const curMemory = memoryStateRef.current;
      const curWorkflow = activeWorkflowRef.current;
      const curPedirDraft = pedirDraftRef.current;
      const curPrestarDraft = prestarDraftRef.current;

      const wasAlreadyGreeted = hasUserInteractedRef.current;
      const result = processUppaDeterministicQuery({
        userMessage: clean,
        context: curContext,
        memory: curMemory,
        activeWorkflow: curWorkflow,
        pedirDraft: curPedirDraft,
        prestarDraft: {
          ...curPrestarDraft,
          hasReceiptProof: Boolean(curPrestarDraft.proofDataUrl),
        },
        interruptionLevel: interruptionLevelRef.current,
        alreadyGreeted: wasAlreadyGreeted,
      });
      if (isMountedRef.current) setIsSmartResponding(false);

      hasUserInteractedRef.current = true;
      writeUppaVoiceSession(userIdRef.current, {
        activated: true,
        interacted: true,
        memory: result.updatedMemory,
      });
      memoryStateRef.current = result.updatedMemory;
      setMemoryState(result.updatedMemory);

      let nextPedirDraft = curPedirDraft;
      if (result.pedirTransportePatch?.applyPatch) {
        const p = result.pedirTransportePatch;
        nextPedirDraft = {
          origen: p.origen !== undefined ? p.origen : curPedirDraft.origen,
          destino: p.destino !== undefined ? p.destino : curPedirDraft.destino,
          tipoVehiculo:
            p.tipoVehiculo === 'auto' || p.tipoVehiculo === 'moto'
              ? p.tipoVehiculo
              : curPedirDraft.tipoVehiculo,
          nombre: p.nombre !== undefined ? p.nombre : curPedirDraft.nombre,
          dni: p.dni !== undefined ? p.dni : curPedirDraft.dni,
          telefono: p.telefono !== undefined ? p.telefono : curPedirDraft.telefono,
          sosTelefono: p.sosTelefono !== undefined ? p.sosTelefono : curPedirDraft.sosTelefono,
          viajeCompartido:
            typeof p.viajeCompartido === 'boolean'
              ? p.viajeCompartido
              : curPedirDraft.viajeCompartido,
          aceptaPoliticas:
            typeof p.aceptaPoliticas === 'boolean'
              ? p.aceptaPoliticas
              : curPedirDraft.aceptaPoliticas,
        };
        pedirDraftRef.current = nextPedirDraft;
        setPedirDraft(nextPedirDraft);
      }

      let nextPrestarDraft = curPrestarDraft;
      if (result.prestarServicioPatch?.applyPatch) {
        const d = result.prestarServicioPatch;
        const validHours =
          d.selectedHours === 2 ||
          d.selectedHours === 6 ||
          d.selectedHours === 12 ||
          d.selectedHours === 24 ||
          d.selectedHours === 48 ||
          d.selectedHours === 72
            ? d.selectedHours
            : curPrestarDraft.selectedHours;
        nextPrestarDraft = {
          ...curPrestarDraft,
          serviceMode: d.serviceMode || curPrestarDraft.serviceMode,
          selectedHours: validHours,
          driverName: d.driverName !== undefined ? d.driverName : curPrestarDraft.driverName,
          driverDni: d.driverDni !== undefined ? d.driverDni : curPrestarDraft.driverDni,
          whatsapp: d.whatsapp !== undefined ? d.whatsapp : curPrestarDraft.whatsapp,
          sosWhatsapp: d.sosWhatsapp !== undefined ? d.sosWhatsapp : curPrestarDraft.sosWhatsapp,
          ciudad: d.ciudad !== undefined ? d.ciudad : curPrestarDraft.ciudad,
          zone: d.zone !== undefined ? d.zone : curPrestarDraft.zone,
          vehicleModel: d.vehicleModel !== undefined ? d.vehicleModel : curPrestarDraft.vehicleModel,
          patente: d.patente !== undefined ? d.patente : curPrestarDraft.patente,
          empresaAseguradora:
            d.empresaAseguradora !== undefined
              ? d.empresaAseguradora
              : curPrestarDraft.empresaAseguradora,
          numeroPoliza: d.numeroPoliza !== undefined ? d.numeroPoliza : curPrestarDraft.numeroPoliza,
          tipoVehiculoFlete:
            d.tipoVehiculoFlete !== undefined
              ? d.tipoVehiculoFlete
              : curPrestarDraft.tipoVehiculoFlete,
          tiposCargaFlete:
            d.tiposCargaFlete !== undefined ? d.tiposCargaFlete : curPrestarDraft.tiposCargaFlete,
          serviciosAdicionalesFlete:
            d.serviciosAdicionalesFlete !== undefined
              ? d.serviciosAdicionalesFlete
              : curPrestarDraft.serviciosAdicionalesFlete,
          aceptaPoliticas:
            typeof d.aceptaPoliticas === 'boolean'
              ? d.aceptaPoliticas
              : curPrestarDraft.aceptaPoliticas,
        };
        prestarDraftRef.current = nextPrestarDraft;
        setPrestarDraft(nextPrestarDraft);
      }

      if (result.voiceControlAction && result.voiceControlAction !== 'none') {
        if (result.voiceControlAction === 'pause_mic') {
          isMicPausedStandbyRef.current = true;
          setIsMicPausedStandby(true);
          if (result.spokenReply) void speakText(result.spokenReply, 'none', 'instant_shortcut');
          return;
        }
        if (result.voiceControlAction === 'resume_mic') {
          isMicPausedStandbyRef.current = false;
          setIsMicPausedStandby(false);
          if (result.spokenReply) void speakText(result.spokenReply, 'none', 'instant_shortcut');
          return;
        }
        if (result.voiceControlAction === 'mute_voice') {
          voiceMutedRef.current = true;
          setGlobalAssistantVoiceMuted(true);
          setIsVoiceMuted(true);
          stopSpeaking();
          setAssistantReplyText(
            'Asistente en silencio. Decí "Asistente" (o tocá el micrófono) para que vuelva a hablar.'
          );
          pushToTalkActiveRef.current = false;
          micEnabledRef.current = true;
          setIsListening(false);
          playMicroSound('ui_tap');
          clearRestartMicTimer();
          restartMicTimerRef.current = window.setTimeout(() => {
            restartMicTimerRef.current = null;
            if (
              isMountedRef.current &&
              voiceMutedRef.current &&
              micEnabledRef.current &&
              !micDeniedRef.current &&
              !recognitionRef.current
            ) {
              startContinuousListeningRef.current();
            }
          }, 240);
          return;
        }
        if (result.voiceControlAction === 'unmute_voice') {
          voiceMutedRef.current = false;
          setGlobalAssistantVoiceMuted(false);
          setIsVoiceMuted(false);
          if (result.spokenReply) void speakText(result.spokenReply, 'none', 'instant_shortcut');
          return;
        }
      }

      if (result.workflowMode) {
        activeWorkflowRef.current = result.workflowMode;
        setActiveWorkflow(result.workflowMode);
      }

      if (result.workflowMode === 'pedir_transporte' && result.pedirTransportePatch?.userConfirmedSubmit) {
        void submitPedirTransporte({
          ...nextPedirDraft,
          aceptaPoliticas: true,
        });
        return;
      }

      if (
        result.workflowMode === 'prestar_servicio' &&
        result.prestarServicioPatch?.userConfirmedSubmit &&
        nextPrestarDraft.proofDataUrl
      ) {
        void submitPrestarServicio({
          ...nextPrestarDraft,
          aceptaPoliticas: true,
        });
        return;
      }

      if (isMountedRef.current) {
        setShowReplyCard(true);
      }

      void speakText(
        result.spokenReply,
        result.uiAction,
        result.responsePriority || 'standard',
        result.writtenReply
      );
    },
    [speakText, stopSpeaking, submitPedirTransporte, submitPrestarServicio]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessageToUppa;
  }, [sendMessageToUppa]);

  // Pre-cachear la voz española más natural apenas el navegador cargue la lista de voces
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const syncVoices = () => {
      try {
        const picked = pickMostNaturalSpanishVoice(synth.getVoices());
        if (picked) preferredSpanishVoiceRef.current = picked;
      } catch {}
    };
    syncVoices();
    synth.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      synth.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  // Al abrirse Control Voz: abrir micrófono continuo automático en móviles/desktop (respetando permiso en vuelo)
  // y disparar análisis determinístico automático + lectura humana solo si todavía no tuvo interacción previa tras activarse.
  useEffect(() => {
    if (hasStartedInitialAnalysisRef.current) return;
    hasStartedInitialAnalysisRef.current = true;

    const onMobile = isMobileBrowser();
    setPreferredAudioSession(onMobile ? 'playback' : 'play-and-record');

    const startInitialSpeech = (delayMs = 0) => {
      if (!isMountedRef.current) return;
      const run = () => {
        if (!isMountedRef.current || isSpeakingRef.current) return;
        const curContext = contextDataRef.current;
        writeUppaVoiceSession(userIdRef.current, {
          activated: true,
          interacted: false,
          memory: memoryStateRef.current,
        });
        const startup = generateUppaStartupAnalysis(curContext);
        setAssistantReplyText(startup.spokenReply);
        if (voiceMutedRef.current) return;
        void speakText(startup.spokenReply, 'none');
      };
      if (delayMs > 0) {
        window.setTimeout(run, delayMs);
      } else {
        run();
      }
    };

    // Solo reproducir el reporte inicial automático; el micrófono se activa únicamente al tocar el botón de micrófono.
    startInitialSpeech(onMobile ? 40 : 0);
  }, [speakText]);

  // Supervisión de audio y recuperación de locución trabada (sin reactivar escucha automática)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const unsubscribePerm = subscribeMobileMicPermissionChange((nextState) => {
      if (!isMountedRef.current) return;
      if (nextState === 'granted') {
        micDeniedRef.current = false;
        needsGestureMicUnlockRef.current = false;
        spokenMicDeniedOnceRef.current = false;
      } else if (nextState === 'denied') {
        micDeniedRef.current = true;
      }
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isMountedRef.current) {
        void resumeSharedAudioBundle();
      }
    };

    const handleFirstGestureUnlock = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('button')) {
        return;
      }

      unlockMobileVoiceOnUserGesture();
      const pendingSpeech = pendingFirstGestureSpeakRef.current;
      if (pendingSpeech && isMountedRef.current && !isSpeakingRef.current && !voiceMutedRef.current) {
        pendingFirstGestureSpeakRef.current = null;
        void speakText(pendingSpeech, 'none', 'instant_shortcut');
      }
    };

    const livenessTimer = window.setInterval(() => {
      if (!isMountedRef.current || document.visibilityState !== 'visible') return;
      if (isSpeakingRef.current && Date.now() - speechStartedAtRef.current > 45_000) {
        finishSpeakingSession(speechGenRef.current);
      }
    }, 4000);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handleVisibilityChange);
    window.addEventListener('pointerdown', handleFirstGestureUnlock, { passive: true });
    window.addEventListener('pointerup', handleFirstGestureUnlock, { passive: true });
    window.addEventListener('touchstart', handleFirstGestureUnlock, { passive: true });
    window.addEventListener('touchend', handleFirstGestureUnlock, { passive: true });
    window.addEventListener('click', handleFirstGestureUnlock, { passive: true });

    return () => {
      unsubscribePerm();
      window.clearInterval(livenessTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handleVisibilityChange);
      window.removeEventListener('pointerdown', handleFirstGestureUnlock);
      window.removeEventListener('pointerup', handleFirstGestureUnlock);
      window.removeEventListener('touchstart', handleFirstGestureUnlock);
      window.removeEventListener('touchend', handleFirstGestureUnlock);
      window.removeEventListener('click', handleFirstGestureUnlock);
    };
  }, [finishSpeakingSession, speakText]);

  useEffect(() => {
    return () => {
      clearRestartMicTimer();
      clearBargeInPromptTimer();
      clearInterimCommitTimer();
      clearRecStartWatchdog();
      clearWebSpeechTimers();
      discardPrewarmedSpeechRecognition();
      if (voiceActivityDecayRef.current !== null) {
        window.clearTimeout(voiceActivityDecayRef.current);
      }
      pauseRecognitionNow(true);
      stopSpeaking();
      // No cerrar el AudioContext compartido (mobileVoiceAudio.ts) al salir de Control Voz para que siga desbloqueado al volver en móviles
    };
  }, [
    clearBargeInPromptTimer,
    clearInterimCommitTimer,
    clearRecStartWatchdog,
    clearRestartMicTimer,
    clearWebSpeechTimers,
    pauseRecognitionNow,
    stopSpeaking,
  ]);

  const handleOrbInteraction = useCallback(() => {
    unlockMobileVoiceOnUserGesture();
    playMicroSound('ui_tap');
    void ensureAudioAnalyser();
    hasUserInteractedRef.current = true;
    writeUppaVoiceSession(userIdRef.current, {
      activated: true,
      interacted: true,
      memory: memoryStateRef.current,
    });

    if (isMicPausedStandbyRef.current) {
      isMicPausedStandbyRef.current = false;
      setIsMicPausedStandby(false);
    }
    if (voiceMutedRef.current) {
      voiceMutedRef.current = false;
      setGlobalAssistantVoiceMuted(false);
      setIsVoiceMuted(false);
    }

    // Si falta permiso o el navegador móvil pidió gesto explícito, primero resolver el permiso antes de lanzar SpeechRecognition (evita colisión de hardware)
    if (micDeniedRef.current || needsGestureMicUnlockRef.current) {
      if (isSpeakingRef.current) {
        stopSpeaking();
      }
      if (!isPrimingMicRef.current) {
        isPrimingMicRef.current = true;
        void primeMobileMicrophoneOnUserGesture({ forceRetry: true }).then((status) => {
          isPrimingMicRef.current = false;
          if (!isMountedRef.current) return;
          if (status === 'granted') {
            micDeniedRef.current = false;
            needsGestureMicUnlockRef.current = false;
            micEnabledRef.current = true;
            spokenMicDeniedOnceRef.current = false;
            startContinuousListening();
            void speakText(
              buildListeningAck(profileFirstNameRef.current),
              'none',
              'instant_shortcut'
            );
          } else if (status === 'denied') {
            micDeniedRef.current = true;
            void speakText(
              'El micrófono está bloqueado en tu navegador. Habilitalo desde el candado de la barra superior y volvé a tocar el círculo.',
              'none',
              'instant_shortcut'
            );
          } else {
            micDeniedRef.current = false;
            needsGestureMicUnlockRef.current = false;
            micEnabledRef.current = true;
            startContinuousListening();
          }
        });
      }
      return;
    }

    if (isSpeakingRef.current) {
      const nowTs = Date.now();
      const { pruned, level } = computeInterruptionLevel(
        [...interruptionTimestampsRef.current, nowTs],
        nowTs
      );
      interruptionTimestampsRef.current = pruned;
      interruptionLevelRef.current = level;
      stopSpeaking();
      bargeInSilencedRef.current = false;
      clearBargeInPromptTimer();
      accumulatedFinalRef.current = '';
      latestInterimRef.current = '';
      pushToTalkActiveRef.current = true;
      micEnabledRef.current = true;
      setAssistantReplyText('Escuchando…');
      if (!isPrimingMicRef.current && !micDeniedRef.current) {
        startContinuousListening();
      }
      return;
    }

    // Segundo toque en el botón del micrófono: detener captura manualmente y responder ya mismo
    if (pushToTalkActiveRef.current || isListeningRef.current) {
      commitCapturedSpeechAndReply();
      return;
    }

    // Primer toque: empezar a escuchar y responder automáticamente al detectar silencio
    accumulatedFinalRef.current = '';
    latestInterimRef.current = '';
    lastInterimSnapshotRef.current = '';
    lastTranscriptChangeAtRef.current = 0;
    pushToTalkActiveRef.current = true;
    micEnabledRef.current = true;
    setIsSmartResponding(false);
    if (!isPrimingMicRef.current) {
      setIsListening(true);
      startContinuousListening();
    }
  }, [
    clearBargeInPromptTimer,
    commitCapturedSpeechAndReply,
    ensureAudioAnalyser,
    startContinuousListening,
    stopSpeaking,
  ]);

  const isWaveActive = !isMicPausedStandby && (isListening || isSpeaking);

  return (
    <div className="flex-1 w-full h-full bg-white text-slate-900 flex flex-col justify-between overflow-hidden relative select-none touch-manipulation pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Barra superior limpia solo con volver al mapa */}
      <header className="relative z-20 shrink-0 px-3 sm:px-6 pt-3 sm:pt-4 flex items-center justify-start">
        <button
          type="button"
          onClick={() => {
            playMicroSound('ui_tap');
            discardPrewarmedSpeechRecognition();
            pauseRecognitionNow(true);
            stopSpeaking();
            onBackToMap();
          }}
          title="Volver al mapa"
          aria-label="Volver al mapa"
          className="min-h-[44px] min-w-[44px] rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100/80 flex items-center justify-center cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      </header>

      {/* Escenario Central Vivo — Logo perfectamente circular sin recorte ni superposición */}
      <main
        ref={orbStageRef}
        style={{ ['--uppa-voice-energy' as any]: '0' }}
        className="relative z-10 flex-1 min-h-[168px] w-full flex items-center justify-center px-4 py-2 overflow-visible"
      >
        {/* Cinta armónica sinusoidal de fondo que fluye según energía vocal */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 220"
          preserveAspectRatio="none"
          className="uppa-ribbon-drift pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 w-full h-44 sm:h-56 will-change-transform"
        >
          <defs>
            <linearGradient id="uppaWaveGradA" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop
                offset="0%"
                stopColor={isSpeaking ? '#38bdf8' : isListening ? '#10b981' : '#94a3b8'}
                stopOpacity="0"
              />
              <stop
                offset="28%"
                stopColor={isSpeaking ? '#38bdf8' : isListening ? '#10b981' : '#64748b'}
                stopOpacity={isWaveActive ? '0.68' : '0.28'}
              />
              <stop
                offset="50%"
                stopColor={isSpeaking ? '#6366f1' : isListening ? '#06b6d4' : '#38bdf8'}
                stopOpacity={isWaveActive ? '0.88' : '0.42'}
              />
              <stop
                offset="72%"
                stopColor={isSpeaking ? '#38bdf8' : isListening ? '#10b981' : '#64748b'}
                stopOpacity={isWaveActive ? '0.68' : '0.28'}
              />
              <stop
                offset="100%"
                stopColor={isSpeaking ? '#38bdf8' : isListening ? '#10b981' : '#94a3b8'}
                stopOpacity="0"
              />
            </linearGradient>
          </defs>
          <path
            d="M0,110 C90,45 160,175 250,110 C340,45 460,175 550,110 C640,45 710,175 800,110"
            fill="none"
            stroke="url(#uppaWaveGradA)"
            strokeWidth={isSpeaking ? 3.2 : isUserVoiceDetected ? 3 : 2}
          />
          <path
            d="M0,110 C110,165 190,55 290,110 C390,165 450,55 550,110 C650,165 720,55 800,110"
            fill="none"
            stroke="url(#uppaWaveGradA)"
            strokeWidth={isSpeaking ? 2.2 : 1.5}
            strokeOpacity="0.65"
          />
        </svg>

        <svg
          aria-hidden="true"
          viewBox="0 0 800 220"
          preserveAspectRatio="none"
          className="uppa-ribbon-drift-alt pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 w-full h-44 sm:h-56 will-change-transform"
        >
          <path
            d="M0,110 C75,155 170,60 270,110 C370,160 440,60 530,110 C620,160 725,60 800,110"
            fill="none"
            stroke={isSpeaking ? '#818cf8' : isListening ? '#34d399' : '#cbd5e1'}
            strokeWidth={isWaveActive ? 2 : 1.2}
            strokeOpacity={isWaveActive ? 0.55 : 0.3}
          />
        </svg>

        {/* Contenedor central de la figura viva — siempre cuadrado/circular sin recorte ni deformación */}
        <div className="relative aspect-square h-[min(100%,212px)] sm:h-[min(100%,264px)] max-w-[72vw] shrink-0 flex items-center justify-center">
          {/* Triple onda radial expansiva */}
          {isWaveActive && (
            <>
              <span
                aria-hidden="true"
                className={`uppa-wave-ring absolute inset-0 rounded-full border-2 pointer-events-none ${
                  isSpeaking
                    ? 'border-sky-400/80'
                    : isUserVoiceDetected
                    ? 'border-emerald-400/85'
                    : 'border-emerald-400/50'
                }`}
              />
              <span
                aria-hidden="true"
                style={{ animationDelay: '0.55s' }}
                className={`uppa-wave-ring absolute inset-0 rounded-full border-2 pointer-events-none ${
                  isSpeaking
                    ? 'border-indigo-400/70'
                    : isUserVoiceDetected
                    ? 'border-teal-400/75'
                    : 'border-emerald-300/40'
                }`}
              />
              <span
                aria-hidden="true"
                style={{ animationDelay: '1.1s' }}
                className={`uppa-wave-ring absolute inset-0 rounded-full border pointer-events-none ${
                  isSpeaking ? 'border-cyan-300/65' : 'border-emerald-200/45'
                }`}
              />
            </>
          )}

          {/* Aura bioluminiscente rotativa alrededor de la figura */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-2 rounded-full blur-xl transition-opacity duration-500 ${
              isSpeaking
                ? 'uppa-orb-halo-speaking bg-[conic-gradient(from_0deg,rgba(56,189,248,0.58),rgba(99,102,241,0.48),rgba(14,165,233,0.18),rgba(56,189,248,0.58))] opacity-100'
                : isListening
                ? 'uppa-orb-halo-speaking bg-[conic-gradient(from_0deg,rgba(16,185,129,0.42),rgba(6,182,212,0.34),rgba(16,185,129,0.12),rgba(16,185,129,0.42))] opacity-90'
                : 'bg-sky-400/15 opacity-60'
            }`}
          />

          {/* Barras vocales simétricas izquierda */}
          <div
            aria-hidden="true"
            className="absolute -left-7 sm:-left-11 flex items-center gap-1 sm:gap-1.5 h-14 pointer-events-none"
          >
            {[0.32, 0.68, 1, 0.54].map((h, i) => (
              <span
                key={i}
                style={{
                  height: `${Math.round(h * 46)}px`,
                  animationDelay: `${i * 0.11}s`,
                }}
                className={`w-1 sm:w-1.5 rounded-full transition-colors duration-200 ${
                  isSpeaking
                    ? 'uppa-wave-bar bg-sky-500'
                    : isUserVoiceDetected
                    ? 'uppa-wave-bar bg-emerald-500'
                    : isListening
                    ? 'uppa-wave-bar bg-emerald-400/75'
                    : 'bg-slate-300/60'
                }`}
              />
            ))}
          </div>

          {/* Barras vocales simétricas derecha */}
          <div
            aria-hidden="true"
            className="absolute -right-7 sm:-right-11 flex items-center gap-1 sm:gap-1.5 h-14 pointer-events-none"
          >
            {[0.54, 1, 0.68, 0.32].map((h, i) => (
              <span
                key={i}
                style={{
                  height: `${Math.round(h * 46)}px`,
                  animationDelay: `${(3 - i) * 0.11}s`,
                }}
                className={`w-1 sm:w-1.5 rounded-full transition-colors duration-200 ${
                  isSpeaking
                    ? 'uppa-wave-bar bg-indigo-500'
                    : isUserVoiceDetected
                    ? 'uppa-wave-bar bg-emerald-500'
                    : isListening
                    ? 'uppa-wave-bar bg-teal-400/75'
                    : 'bg-slate-300/60'
                }`}
              />
            ))}
          </div>

          {/* Figura Viva Central de UPPA — 100% circular en todo tamaño de pantalla */}
          <button
            type="button"
            onClick={handleOrbInteraction}
            aria-label={
              isSpeaking
                ? 'UPPA está hablando. Tocá para interrumpir y hablar'
                : isListening
                ? 'UPPA te está escuchando'
                : 'Tocar para hablar con el asistente UPPA'
            }
            className={`relative z-10 aspect-square w-[82%] h-[82%] shrink-0 rounded-full overflow-hidden border-2 bg-slate-950 flex items-center justify-center cursor-pointer will-change-transform transition-shadow duration-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-400 ${
              isSpeaking
                ? 'border-sky-400 ring-4 ring-sky-400/35 uppa-orb-speaking shadow-[0_22px_60px_rgba(14,165,233,0.42)]'
                : isListening
                ? 'border-emerald-400 ring-4 ring-emerald-400/30 uppa-orb-listening shadow-[0_20px_54px_rgba(16,185,129,0.32)]'
                : 'border-slate-300 uppa-orb-idle shadow-[0_18px_46px_rgba(37,99,235,0.22)]'
            }`}
          >
            {!orbImageFailed ? (
              <img
                src="/assets/aistudio/ASISTENTE_UPPA_b44184a9.jpeg"
                alt="Asistente de Voz UPPA"
                referrerPolicy="no-referrer"
                onError={() => setOrbImageFailed(true)}
                className="w-full h-full object-cover object-[50%_38%] scale-[1.68] select-none pointer-events-none"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-950 via-sky-900 to-indigo-950 flex items-center justify-center text-sky-300">
                <Mic className="w-16 h-16" />
              </div>
            )}

            {/* Brillo especular vivo sobre el orbe */}
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset transition-opacity duration-300 ${
                isSpeaking
                  ? 'ring-sky-300/60 bg-gradient-to-tr from-sky-500/15 via-transparent to-indigo-400/20 opacity-100'
                  : isListening
                  ? 'ring-emerald-300/50 bg-gradient-to-tr from-emerald-500/10 via-transparent to-cyan-400/15 opacity-90'
                  : 'ring-white/20 opacity-60'
              }`}
            />
          </button>
        </div>
      </main>

      {/* Control profesional de micrófono directo (sin campo de texto) */}
      <div className="relative z-20 shrink-0 w-full px-4 sm:px-6 pb-4 sm:pb-6 flex flex-col items-center gap-2 sm:gap-3">
        {showReplyCard && assistantReplyText && assistantReplyText !== 'Escuchando…' && (
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-2xl max-h-[88px] sm:max-h-[104px] overflow-y-auto overscroll-contain rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_8px_24px_rgba(15,23,42,0.08)] px-3.5 py-2.5 flex items-start gap-2.5 select-text"
          >
            <p className="flex-1 min-w-0 text-[11.5px] sm:text-xs leading-relaxed font-medium text-slate-700 whitespace-pre-line">
              {assistantReplyText}
            </p>
            <button
              type="button"
              onClick={() => setShowReplyCard(false)}
              aria-label="Cerrar resumen"
              className="shrink-0 w-6 h-6 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Árbol 3D giratorio 360° libre (sin contenedor ni título) */}
        <AssistantSuggestionGraph3D
          dimmed={isListening || isSpeaking}
          onOpenStops={() => {
            unlockMobileVoiceOnUserGesture();
            playMicroSound('ui_tap');
            if (isSpeakingRef.current) {
              stopSpeaking();
            }
            if (pushToTalkActiveRef.current || isListeningRef.current) {
              pushToTalkActiveRef.current = false;
              micEnabledRef.current = false;
              accumulatedFinalRef.current = '';
              latestInterimRef.current = '';
              pauseRecognitionNow(false);
              setIsListening(false);
            }
            onOpenStops();
          }}
          onSelectQuery={(query) => {
            unlockMobileVoiceOnUserGesture();
            playMicroSound('ui_tap');
            void ensureAudioAnalyser();
            if (voiceMutedRef.current) {
              voiceMutedRef.current = false;
              setGlobalAssistantVoiceMuted(false);
              setIsVoiceMuted(false);
            }
            if (isSpeakingRef.current) {
              stopSpeaking();
            }
            if (pushToTalkActiveRef.current || isListeningRef.current) {
              pushToTalkActiveRef.current = false;
              micEnabledRef.current = false;
              accumulatedFinalRef.current = '';
              latestInterimRef.current = '';
              pauseRecognitionNow(false);
              setIsListening(false);
            }
            dispatchQueryWithFreshnessRef.current(query);
          }}
        />

        <div className="relative flex items-center justify-center">
          {isListening && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-3 rounded-full bg-emerald-400/20 animate-ping"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-1.5 rounded-full border-2 border-emerald-400/70"
              />
            </>
          )}
          <button
            type="button"
            onClick={handleOrbInteraction}
            aria-label={
              isListening
                ? 'Detener y responder ahora'
                : isSpeaking
                ? 'Interrumpir y hablar por micrófono'
                : 'Hablar con el asistente UPPA'
            }
            className={`relative w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full flex items-center justify-center cursor-pointer transition-all duration-200 active:scale-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300/60 ${
              isListening
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-[0_10px_28px_rgba(5,150,105,0.42)]'
                : isSpeaking
                ? 'bg-sky-600 hover:bg-sky-700 text-white shadow-[0_10px_28px_rgba(2,132,199,0.38)]'
                : isVoiceMuted
                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-[0_10px_24px_rgba(217,119,6,0.32)]'
                : 'bg-slate-900 hover:bg-slate-800 text-white shadow-[0_12px_30px_rgba(15,23,42,0.28)]'
            }`}
          >
            {isListening ? (
              <Square className="w-6 h-6 fill-current" />
            ) : (
              <Mic className="w-7 h-7 sm:w-8 sm:h-8" />
            )}
          </button>
        </div>
        <p className="text-center text-xs sm:text-[13px] font-semibold tracking-tight text-slate-600">
          {isListening
            ? 'Escuchando… te respondo apenas termines de hablar'
            : isSmartResponding
            ? 'Respondiendo…'
            : isSpeaking
            ? 'Tocá el micrófono o decí "Silencio" para pausar la voz'
            : isVoiceMuted
            ? 'En silencio · Decí "Asistente" o tocá el micrófono para que hable'
            : 'Tocá el micrófono y hacé tu pregunta'}
        </p>
      </div>
    </div>
  );
};
