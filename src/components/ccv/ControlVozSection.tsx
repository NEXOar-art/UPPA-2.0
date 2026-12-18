import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Mic } from 'lucide-react';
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
  generateUppaReentryPrompt,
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
import { normalizeSosPhone } from '../../utils/sosWhatsapp';
import { normalizeCityName, resolvePassengerCity } from '../../utils/cityResolver';
import { playMicroSound } from '../../utils/soundEffects';
import {
  resumeSharedAudioBundle,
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

function pickMostNaturalSpanishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const esVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('es'));
  if (!esVoices.length) return null;

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    let score = 0;
    if (!v.localService) score += 45;
    if (/natural|neural|online|google|wavenet|studio|premium|enhanced/.test(name)) score += 35;
    if (/helena|elena|tomas|paulina|sabina|dalia|laura|monica|camila|sofia/.test(name)) score += 15;
    if (lang.startsWith('es-ar')) score += 30;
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
  'pantalla',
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
  'ayuda',
  'resumen',
  'pantalla',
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
  if (level >= 2) return 150;
  if (level === 1) return 200;
  return 260;
}

function isInstantScreenShortcut(raw: string): boolean {
  const norm = normalizeUppaText(raw);
  if (!norm) return false;
  return (
    norm === 'pantalla' ||
    /^(ir a |volver a |abrir )?(la )?pantalla( principal)?$/.test(norm) ||
    /^(ir al|volver al|abrir el) mapa$/.test(norm)
  );
}

function isInstantVoiceMuteShortcut(raw: string): boolean {
  const norm = normalizeUppaText(raw);
  if (!norm) return false;
  return /\b(pausar voz del asistente|pausar la voz del asistente|pausar voz|silenciar voz del asistente|silenciar voz uppa|silenciar voz)\b/.test(
    norm
  );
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
    /^(que |cual |cuando |donde |como |cuanto |hay |puedo |quiero |necesito |decime |contame |explicame |tengo |me decis |sabes |dame |pasame |mandame |pedir |prestar |pausar |activar |silenciar |ir al |volver |pantalla\b)/.test(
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
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);
  const [isUserVoiceDetected, setIsUserVoiceDetected] = useState(false);
  const [orbImageFailed, setOrbImageFailed] = useState(false);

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
  const micEnabledRef = useRef<boolean>(true);
  const isMicPausedStandbyRef = useRef<boolean>(false);
  const voiceMutedRef = useRef<boolean>(false);
  const micDeniedRef = useRef<boolean>(false);

  const currentSpokenTextNormRef = useRef<string>('');
  const currentActiveSentenceNormRef = useRef<string>('');
  const currentSpeechRateRef = useRef<number>(1);
  const speechStartedAtRef = useRef<number>(0);
  const bargeInSilencedRef = useRef<boolean>(false);
  const bargeInPromptTimerRef = useRef<number | null>(null);
  const interimCommitTimerRef = useRef<number | null>(null);
  const lastDispatchedNormRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const ttsBufferCacheRef = useRef<Map<string, AudioBuffer[]>>(new Map());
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
  const audioPlaybackWatchdogRef = useRef<number | null>(null);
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
        ads,
        calificaciones,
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
      ads,
      calificaciones,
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

  const pauseRecognitionNow = useCallback(() => {
    clearRestartMicTimer();
    clearBargeInPromptTimer();
    clearInterimCommitTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    isListeningRef.current = false;
    if (isMountedRef.current) {
      setIsListening(false);
      setIsUserVoiceDetected(false);
    }
  }, [clearBargeInPromptTimer, clearInterimCommitTimer, clearRestartMicTimer]);

  const clearWebSpeechTimers = useCallback(() => {
    if (webSpeechCancelTimerRef.current !== null) {
      window.clearTimeout(webSpeechCancelTimerRef.current);
      webSpeechCancelTimerRef.current = null;
    }
    if (webSpeechWatchdogTimerRef.current !== null) {
      window.clearTimeout(webSpeechWatchdogTimerRef.current);
      webSpeechWatchdogTimerRef.current = null;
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

    try {
      if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        (window.speechSynthesis.speaking || window.speechSynthesis.pending)
      ) {
        window.speechSynthesis.cancel();
      }
    } catch {}

    isSpeakingRef.current = false;
    stopMeterLoop();
    if (isMountedRef.current) setIsSpeaking(false);
  }, [clearWebSpeechTimers, stopMeterLoop]);

  const executeUiAction = useCallback(
    (action: UppaAssistantResponse['uiAction']) => {
      if (!action || action === 'none') return;
      pauseRecognitionNow();
      stopSpeaking();
      onHandsFreeNavigateAway?.();
      if (action === 'open_map') onBackToMap();
      else if (action === 'open_tren') onOpenTren();
      else if (action === 'open_stops') onOpenStops();
      else if (action === 'open_taxis') onOpenTaxis();
      else if (action === 'open_chat') onOpenChat();
    },
    [
      onBackToMap,
      onHandsFreeNavigateAway,
      onOpenChat,
      onOpenStops,
      onOpenTaxis,
      onOpenTren,
      pauseRecognitionNow,
      stopSpeaking,
    ]
  );

  const finishSpeakingSession = useCallback(
    (expectedGen: number) => {
      if (expectedGen !== speechGenRef.current) return;
      clearWebSpeechTimers();
      isSpeakingRef.current = false;
      currentSpokenTextNormRef.current = '';
      currentActiveSentenceNormRef.current = '';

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

      // En móviles iOS/Android, SpeechRecognition suele suspenderse mientras habla el dispositivo; reactivar automáticamente al terminar
      if (
        isMountedRef.current &&
        micEnabledRef.current &&
        !micDeniedRef.current &&
        !isMicPausedStandbyRef.current &&
        !isListeningRef.current
      ) {
        window.setTimeout(() => {
          if (
            isMountedRef.current &&
            micEnabledRef.current &&
            !micDeniedRef.current &&
            !isMicPausedStandbyRef.current &&
            !isListeningRef.current
          ) {
            startContinuousListeningRef.current();
          }
        }, 70);
      }
    },
    [clearWebSpeechTimers, executeUiAction, stopMeterLoop]
  );

  const startContinuousListening = useCallback(() => {
    clearRestartMicTimer();
    if (!isMountedRef.current) return;
    if (!micEnabledRef.current || micDeniedRef.current) return;
    if (isListeningRef.current || recognitionRef.current) return;

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    try {
      const rec = new SpeechRecognitionCtor() as SpeechRecognitionInstanceLike;
      rec.lang = 'es-AR';
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;

      const processedIdx = new Set<number>();

      const dispatchVoiceQuery = (phrase: string) => {
        const clean = phrase.trim();
        if (!clean) return;
        const norm = normalizeUppaText(clean);
        if (!norm) return;

        latestInterimRef.current = '';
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
          return;
        }

        sendMessageRef.current(clean);
      };

      rec.onstart = () => {
        if (!isMountedRef.current) return;
        consecutiveRecErrorsRef.current = 0;
        isListeningRef.current = true;
        setIsListening(true);
      };

      rec.onresult = (e: SpeechRecognitionEventLike) => {
        if (!isMountedRef.current) return;
        consecutiveRecErrorsRef.current = 0;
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

        // 0. Salida ultra rápida por voz ("pantalla" / "pantalla principal") en <100ms sin esperar TTS ni isFinal
        if (isInstantScreenShortcut(candidateText)) {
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
          executeUiAction('open_map');
          return;
        }

        // Si el micrófono está en pausa por voz ("pausar micrófono"), solo escucha reactivación o pantalla
        if (isMicPausedStandbyRef.current) {
          if (!finalizedPhrase) return;
          const normWake = normalizeUppaText(finalizedPhrase);
          const wantsWake =
            /\b(activar microfono|reanudar microfono|abrir microfono|prender microfono|encender microfono|volve a escuchar|pantalla|ir al mapa)\b/.test(
              normWake
            );
          if (!wantsWake) return;
        }

        // Silencio instantáneo de voz si dice "pausar voz" incluso en interim
        if (isInstantVoiceMuteShortcut(candidateText)) {
          latestInterimRef.current = '';
          clearBargeInPromptTimer();
          clearInterimCommitTimer();
          lastDispatchedNormRef.current = {
            text: normalizeUppaText(candidateText),
            at: Date.now(),
          };
          voiceMutedRef.current = true;
          setIsVoiceMuted(true);
          stopSpeaking();
          playMicroSound('ui_tap');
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

        if (interimPhrase && !finalizedPhrase) {
          latestInterimRef.current = interimPhrase;
          const normInterim = normalizeUppaText(interimPhrase);
          const interimWords = normInterim.split(/\s+/).filter(Boolean);
          const lastWord = interimWords[interimWords.length - 1] || '';
          const endsWithConnector = TRAILING_CONNECTOR_WORDS.has(lastWord);
          const isPureAttentionCue =
            interimWords.length > 0 &&
            interimWords.length <= 2 &&
            interimWords.every((w) => BARGE_IN_ONLY_ACK_CUES.has(w));
          const looksCompleteEnough =
            !isPureAttentionCue &&
            (interimWords.length >= 2 ||
              (interimWords.length === 1 && SINGLE_WORD_TOPICS.has(interimWords[0])));

          clearInterimCommitTimer();
          if (looksCompleteEnough) {
            // Atajo ultrarrápido (~160ms) para consultas directas ("qué hora es", clima rápido, comercio puntual)
            clearBargeInPromptTimer();
            const level = interruptionLevelRef.current;
            const isFastShortcutCue =
              !endsWithConnector &&
              isUltraFastQueryShortcut(normInterim, activeComerciosRef.current);
            const pauseCommitMs = endsWithConnector
              ? level >= 2
                ? 720
                : 860
              : isFastShortcutCue
              ? 110
              : level >= 2
              ? 200
              : level === 1
              ? 260
              : 340;
            interimCommitTimerRef.current = window.setTimeout(() => {
              interimCommitTimerRef.current = null;
              if (isMountedRef.current) {
                dispatchVoiceQuery(interimPhrase);
              }
            }, pauseCommitMs);
          } else if (bargeInSilencedRef.current) {
            // El usuario interrumpió con un saludo o cue corto ("hola", "uppa", "espera") o una palabra incompleta: darle margen por si sigue hablando antes de decir "¡Sí, [Nombre], decime!"
            clearBargeInPromptTimer();
            const promptWaitMs = isPureAttentionCue ? 780 : 1150;
            bargeInPromptTimerRef.current = window.setTimeout(() => {
              bargeInPromptTimerRef.current = null;
              if (
                isMountedRef.current &&
                bargeInSilencedRef.current &&
                !isSpeakingRef.current
              ) {
                bargeInSilencedRef.current = false;
                setIsUserVoiceDetected(false);
                void speakTextRef.current(
                  buildListeningAck(profileFirstNameRef.current),
                  'none',
                  'instant_shortcut'
                );
              }
            }, promptWaitMs);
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
        }

        if (finalizedPhrase.trim()) {
          latestInterimRef.current = '';
          dispatchVoiceQuery(finalizedPhrase);
        }
      };

      rec.onerror = (e: { error?: string }) => {
        if (!isMountedRef.current) return;
        isListeningRef.current = false;
        setIsListening(false);
        setIsUserVoiceDetected(false);

        if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
          micDeniedRef.current = true;
          micEnabledRef.current = false;
          recognitionRef.current = null;
          return;
        }

        if (e?.error !== 'no-speech') {
          consecutiveRecErrorsRef.current = Math.min(6, consecutiveRecErrorsRef.current + 1);
        }
      };

      rec.onend = () => {
        isListeningRef.current = false;
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        if (!isMountedRef.current) return;
        setIsListening(false);
        setIsUserVoiceDetected(false);

        // En Android/iOS, el navegador suele cortar `SpeechRecognition` antes de emitir `isFinal`: rescatar el último interim completo
        const rescued = latestInterimRef.current.trim();
        if (rescued && !isMicPausedStandbyRef.current) {
          latestInterimRef.current = '';
          const normRescued = normalizeUppaText(rescued);
          const rescuedWords = normRescued.split(/\s+/).filter(Boolean);
          const isPureCue =
            rescuedWords.length > 0 &&
            rescuedWords.length <= 2 &&
            rescuedWords.every((w) => BARGE_IN_ONLY_ACK_CUES.has(w));
          const isOnlyConnectors =
            rescuedWords.length > 0 &&
            rescuedWords.every((w) => TRAILING_CONNECTOR_WORDS.has(w));
          const isRescuable =
            !isPureCue &&
            !isOnlyConnectors &&
            (rescuedWords.length >= 2 ||
              (rescuedWords.length === 1 && SINGLE_WORD_TOPICS.has(rescuedWords[0])));
          if (isRescuable) {
            dispatchVoiceQuery(rescued);
          }
        }

        if (micEnabledRef.current && !micDeniedRef.current) {
          const backoffSchedule = [120, 350, 750, 1400];
          const idx = Math.min(consecutiveRecErrorsRef.current, backoffSchedule.length - 1);
          const delayMs = backoffSchedule[idx];
          restartMicTimerRef.current = window.setTimeout(() => {
            startContinuousListening();
          }, delayMs);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      recognitionRef.current = null;
      isListeningRef.current = false;
      consecutiveRecErrorsRef.current = Math.min(6, consecutiveRecErrorsRef.current + 1);
      if (isMountedRef.current) setIsListening(false);
    }
  }, [
    clearBargeInPromptTimer,
    clearInterimCommitTimer,
    clearRestartMicTimer,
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
        const needsCancelDelay = synth.speaking || synth.pending;
        if (needsCancelDelay) {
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

        const speakNextSentence = () => {
          clearWebSpeechTimers();
          if (!isMountedRef.current || myGen !== speechGenRef.current || voiceMutedRef.current) {
            finishSpeakingSession(myGen);
            return;
          }
          if (idx >= sentences.length) {
            finishSpeakingSession(myGen);
            return;
          }

          const sentence = sentences[idx++];
          const utterance = new SpeechSynthesisUtterance(sentence);
          utterance.lang = preferredVoice?.lang || 'es-AR';
          utterance.rate = targetRate;
          utterance.pitch = 1.02;
          if (preferredVoice) utterance.voice = preferredVoice;

          let started = false;
          // Watchdog de arranque para móviles que bloquean speechSynthesis sin gesto previo
          const startGuardMs = 2400;
          webSpeechWatchdogTimerRef.current = window.setTimeout(() => {
            if (myGen !== speechGenRef.current || started) return;
            pendingFirstGestureSpeakRef.current = text;
            try {
              if (synth.speaking || synth.pending) synth.cancel();
            } catch {}
            finishSpeakingSession(myGen);
          }, startGuardMs);

          utterance.onstart = () => {
            if (myGen !== speechGenRef.current) return;
            started = true;
            clearWebSpeechTimers();
            pendingFirstGestureSpeakRef.current = null;
            currentActiveSentenceNormRef.current = normalizeUppaText(sentence);
            isSpeakingRef.current = true;
            if (isMountedRef.current) setIsSpeaking(true);
            startFallbackEnergyLoop();

            // Watchdog de finalización por si iOS/Android omite onend
            const maxSentenceMs = Math.max(5000, Math.min(20000, sentence.length * 120 + 2800));
            webSpeechWatchdogTimerRef.current = window.setTimeout(() => {
              if (myGen === speechGenRef.current) {
                speakNextSentence();
              }
            }, maxSentenceMs);
          };
          utterance.onend = () => {
            if (myGen !== speechGenRef.current) return;
            clearWebSpeechTimers();
            speakNextSentence();
          };
          utterance.onerror = () => {
            if (myGen !== speechGenRef.current) return;
            clearWebSpeechTimers();
            finishSpeakingSession(myGen);
          };

          synth.speak(utterance);
        };

        if (needsCancelDelay) {
          // Android Chrome descarta .speak() si se invoca en el mismo tick que .cancel()
          webSpeechCancelTimerRef.current = window.setTimeout(() => {
            webSpeechCancelTimerRef.current = null;
            if (myGen === speechGenRef.current) {
              speakNextSentence();
            }
          }, 50);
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
      priority: 'instant_shortcut' | 'standard' = 'standard'
    ) => {
      const clean = text.trim();
      if (!clean) {
        if (queuedAction && queuedAction !== 'none') {
          executeUiAction(queuedAction);
        }
        return;
      }

      // Si es salida a pantalla principal, ejecutamos sin bloquear por síntesis de audio
      if (queuedAction === 'open_map') {
        executeUiAction('open_map');
        return;
      }

      stopSpeaking();
      pendingUiActionRef.current = queuedAction;

      if (voiceMutedRef.current) {
        const myGen = speechGenRef.current;
        finishSpeakingSession(myGen);
        return;
      }

      // Mantener micrófono SIEMPRE abierto durante el habla para permitir interrupción instantánea
      if (
        micEnabledRef.current &&
        !micDeniedRef.current &&
        !isMicPausedStandbyRef.current &&
        !isListeningRef.current
      ) {
        startContinuousListening();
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

      // Reproducción instantánea 0ms si el audio ya está cacheado en memoria del cliente
      const cachedBuffers = ttsBufferCacheRef.current.get(cacheKey);
      if (cachedBuffers && cachedBuffers.length > 0) {
        try {
          const audioSetup = await ensureAudioAnalyser();
          if (audioSetup && audioSetup.ctx.state === 'running' && myGen === speechGenRef.current) {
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
          }
        } catch {}
      }

      // Atajo instantáneo o circuit breaker abierto: hablar de forma inmediata (<30ms) por síntesis local fluida sin espera de red
      if (priority === 'instant_shortcut' || Date.now() < ttsCircuitOpenUntilRef.current) {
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
        // Límite dinámico para el primer chunk neuronal (incluye setup de AudioContext); si excede, arranca voz local instantánea
        firstChunkDeadlineTimer = window.setTimeout(() => {
          firstChunkDeadlineTimer = null;
          if (!playedNeuralAudio && myGen === speechGenRef.current) {
            deadlineTriggered = true;
            ttsConsecutiveFailuresRef.current += 1;
            if (ttsConsecutiveFailuresRef.current >= 2) {
              ttsCircuitOpenUntilRef.current = Date.now() + 60_000;
            }
            try {
              abortCtrl.abort();
            } catch {}
            speakWithNaturalWebSpeech(clean, myGen, speechLevel);
          }
        }, ttsDeadlineMs);

        const audioSetup = await ensureAudioAnalyser();
        if (deadlineTriggered || myGen !== speechGenRef.current) {
          clearFirstChunkDeadline();
          return;
        }
        if (!audioSetup || audioSetup.ctx.state !== 'running') {
          clearFirstChunkDeadline();
          speakWithNaturalWebSpeech(clean, myGen, speechLevel);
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
          ttsCircuitOpenUntilRef.current = Date.now() + 180_000;
          throw new Error('Neural TTS unavailable, using local prosody fallback');
        }

        const { ctx, analyser } = audioSetup;
        const bufferedChunks: AudioBuffer[] = [];
        scheduledEndRef.current = Math.max(ctx.currentTime + 0.015, scheduledEndRef.current);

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
              if (activeSourcesRef.current.size === 0) {
                finishSpeakingSession(myGen);
              }
            }
          }, 8000);
        };
        const clearSseIdleWatchdog = () => {
          if (sseIdleWatchdog !== null) {
            window.clearTimeout(sseIdleWatchdog);
            sseIdleWatchdog = null;
          }
        };

        const schedulePcmBase64 = (b64: string) => {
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

          const samplesCount = evenLen / 2;
          const audioBuffer = ctx.createBuffer(1, samplesCount, 24000);
          const channel = audioBuffer.getChannelData(0);
          const view = new DataView(combined.buffer, combined.byteOffset, evenLen);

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
                schedulePcmBase64(evt.audio);
              } else if (evt.error && !playedNeuralAudio) {
                throw new Error(evt.error);
              }
            } catch (parseErr) {
              if (!playedNeuralAudio) throw parseErr;
            }
          }
        }

        clearSseIdleWatchdog();
        clearFirstChunkDeadline();
        streamDoneRef.current = true;
        if (myGen !== speechGenRef.current || deadlineTriggered) return;

        if (!playedNeuralAudio) {
          throw new Error('Empty neural TTS stream');
        }

        const remainingMs = Math.max(2500, Math.round((scheduledEndRef.current - ctx.currentTime) * 1000) + 3000);
        audioPlaybackWatchdogRef.current = window.setTimeout(() => {
          if (myGen === speechGenRef.current && isSpeakingRef.current) {
            finishSpeakingSession(myGen);
          }
        }, remainingMs);

        if (bufferedChunks.length > 0 && clean.length <= 360) {
          if (ttsBufferCacheRef.current.size >= 30) {
            const oldestKey = ttsBufferCacheRef.current.keys().next().value;
            if (oldestKey) ttsBufferCacheRef.current.delete(oldestKey);
          }
          ttsBufferCacheRef.current.set(cacheKey, bufferedChunks);
        }

        if (activeSourcesRef.current.size === 0) {
          finishSpeakingSession(myGen);
        }
      } catch (err: any) {
        clearFirstChunkDeadline();
        if (deadlineTriggered) return;
        if (err?.name === 'AbortError' || myGen !== speechGenRef.current) return;
        ttsConsecutiveFailuresRef.current += 1;
        if (ttsConsecutiveFailuresRef.current >= 2) {
          ttsCircuitOpenUntilRef.current = Date.now() + 60_000;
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
          setIsVoiceMuted(true);
          stopSpeaking();
          playMicroSound('ui_tap');
          return;
        }
        if (result.voiceControlAction === 'unmute_voice') {
          voiceMutedRef.current = false;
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

      void speakText(
        result.spokenReply,
        result.uiAction,
        result.responsePriority || 'standard'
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

  // Al abrirse Control Voz: abrir micrófono continuo desde el primer instante (para interrupción durante la introducción)
  // y disparar análisis determinístico automático + lectura humana solo si todavía no tuvo interacción previa tras activarse.
  useEffect(() => {
    if (hasStartedInitialAnalysisRef.current) return;
    hasStartedInitialAnalysisRef.current = true;

    const curContext = contextDataRef.current;

    if (micEnabledRef.current && !micDeniedRef.current && !isMicPausedStandbyRef.current) {
      startContinuousListening();
    }

    const priorSession = readUppaVoiceSession(userIdRef.current);
    if (priorSession.activated && priorSession.interacted) {
      hasUserInteractedRef.current = true;
      void speakText(generateUppaReentryPrompt(curContext), 'none', 'instant_shortcut');
      return;
    }

    writeUppaVoiceSession(userIdRef.current, {
      activated: true,
      interacted: false,
      memory: memoryStateRef.current,
    });
    const startup = generateUppaStartupAnalysis(curContext);
    void speakText(startup.spokenReply, 'none');
  }, [speakText, startContinuousListening]);

  // Resiliencia 24/7: reanudar audio y escucha continua al volver del bloqueo o segundo plano, desbloquear en primer toque y supervisar sesiones colgadas
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isMountedRef.current) {
        void resumeSharedAudioBundle();
        if (
          micEnabledRef.current &&
          !micDeniedRef.current &&
          !isMicPausedStandbyRef.current &&
          !isListeningRef.current
        ) {
          startContinuousListening();
        }
      }
    };

    const handleFirstGestureUnlock = () => {
      unlockMobileVoiceOnUserGesture();
      const pendingSpeech = pendingFirstGestureSpeakRef.current;
      if (pendingSpeech && isMountedRef.current && !isSpeakingRef.current && !voiceMutedRef.current) {
        pendingFirstGestureSpeakRef.current = null;
        void speakText(pendingSpeech, 'none', 'instant_shortcut');
      }
      if (
        micEnabledRef.current &&
        !micDeniedRef.current &&
        !isMicPausedStandbyRef.current &&
        !isListeningRef.current
      ) {
        startContinuousListening();
      }
    };

    // Watchdog 24/7 cada 4 segundos: recupera micrófono detenido silenciosamente o locución trabada
    const livenessTimer = window.setInterval(() => {
      if (!isMountedRef.current || document.visibilityState !== 'visible') return;
      if (
        micEnabledRef.current &&
        !micDeniedRef.current &&
        !isMicPausedStandbyRef.current &&
        !isListeningRef.current &&
        !recognitionRef.current &&
        restartMicTimerRef.current === null
      ) {
        startContinuousListening();
      }
      if (isSpeakingRef.current && Date.now() - speechStartedAtRef.current > 45_000) {
        finishSpeakingSession(speechGenRef.current);
      }
    }, 4000);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handleVisibilityChange);
    window.addEventListener('pointerdown', handleFirstGestureUnlock, { passive: true });
    window.addEventListener('touchstart', handleFirstGestureUnlock, { passive: true });

    return () => {
      window.clearInterval(livenessTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handleVisibilityChange);
      window.removeEventListener('pointerdown', handleFirstGestureUnlock);
      window.removeEventListener('touchstart', handleFirstGestureUnlock);
    };
  }, [finishSpeakingSession, speakText, startContinuousListening]);

  useEffect(() => {
    return () => {
      clearRestartMicTimer();
      clearBargeInPromptTimer();
      clearInterimCommitTimer();
      clearWebSpeechTimers();
      if (voiceActivityDecayRef.current !== null) {
        window.clearTimeout(voiceActivityDecayRef.current);
      }
      pauseRecognitionNow();
      stopSpeaking();
      // No cerrar el AudioContext compartido (mobileVoiceAudio.ts) al salir de Control Voz para que siga desbloqueado al volver en móviles
    };
  }, [
    clearBargeInPromptTimer,
    clearInterimCommitTimer,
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
      setIsVoiceMuted(false);
    }

    if (micDeniedRef.current && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      micDeniedRef.current = false;
      micEnabledRef.current = true;
      void navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          stream.getTracks().forEach((t) => t.stop());
          if (isMountedRef.current) {
            startContinuousListening();
          }
        })
        .catch(() => {
          micDeniedRef.current = true;
        });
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
      micDeniedRef.current = false;
      micEnabledRef.current = true;
      startContinuousListening();
      void speakText(buildListeningAck(profileFirstNameRef.current), 'none', 'instant_shortcut');
      return;
    }

    if (!micEnabledRef.current || micDeniedRef.current || !isListeningRef.current) {
      micDeniedRef.current = false;
      micEnabledRef.current = true;
      startContinuousListening();
      return;
    }

    void speakText(buildListeningAck(profileFirstNameRef.current), 'none', 'instant_shortcut');
  }, [ensureAudioAnalyser, speakText, startContinuousListening, stopSpeaking]);

  const isWaveActive = !isMicPausedStandby && (isListening || isSpeaking);

  return (
    <div className="flex-1 w-full h-full bg-white text-slate-900 flex flex-col justify-between overflow-hidden relative select-none touch-manipulation pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Barra superior minimalista únicamente para escape táctil opcional sin botones de silencio ni pausa */}
      <header className="relative z-20 shrink-0 px-4 sm:px-6 pt-3 sm:pt-4 flex items-center justify-start">
        <button
          type="button"
          onClick={() => {
            playMicroSound('ui_tap');
            pauseRecognitionNow();
            stopSpeaking();
            onBackToMap();
          }}
          title="Volver a la pantalla principal"
          aria-label="Volver a la pantalla principal"
          className="min-h-[44px] min-w-[44px] rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100/80 flex items-center justify-center cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      </header>

      {/* Escenario Central Vivo — Únicamente la imagen interactiva de UPPA sin texto ni tarjetas */}
      <main
        ref={orbStageRef}
        style={{ ['--uppa-voice-energy' as any]: '0' }}
        className="relative flex-1 w-full flex items-center justify-center px-4 overflow-hidden"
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

        {/* Contenedor central de la figura viva */}
        <div className="relative flex items-center justify-center w-72 h-72 sm:w-[420px] sm:h-[420px]">
          {/* Triple onda radial expansiva */}
          {isWaveActive && (
            <>
              <span
                aria-hidden="true"
                className={`uppa-wave-ring absolute w-48 h-48 sm:w-64 sm:h-64 rounded-full border-2 pointer-events-none ${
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
                className={`uppa-wave-ring absolute w-48 h-48 sm:w-64 sm:h-64 rounded-full border-2 pointer-events-none ${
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
                className={`uppa-wave-ring absolute w-48 h-48 sm:w-64 sm:h-64 rounded-full border pointer-events-none ${
                  isSpeaking ? 'border-cyan-300/65' : 'border-emerald-200/45'
                }`}
              />
            </>
          )}

          {/* Aura bioluminiscente rotativa alrededor de la figura */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute w-52 h-52 sm:w-72 sm:h-72 rounded-full blur-xl transition-opacity duration-500 ${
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
            className="absolute left-0 sm:left-4 flex items-center gap-1 sm:gap-1.5 h-16 pointer-events-none"
          >
            {[0.32, 0.68, 1, 0.54].map((h, i) => (
              <span
                key={i}
                style={{
                  height: `${Math.round(h * 52)}px`,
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
            className="absolute right-0 sm:right-4 flex items-center gap-1 sm:gap-1.5 h-16 pointer-events-none"
          >
            {[0.54, 1, 0.68, 0.32].map((h, i) => (
              <span
                key={i}
                style={{
                  height: `${Math.round(h * 52)}px`,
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

          {/* Figura Viva Central de UPPA — Tocar interrumpe lectura o reactiva escucha */}
          <button
            type="button"
            onClick={handleOrbInteraction}
            aria-label={
              isSpeaking
                ? 'UPPA está hablando. Tocá para interrumpir y hablar'
                : isListening
                ? 'UPPA te está escuchando continuamente'
                : 'Tocar para activar la voz y el micrófono continuo de UPPA'
            }
            className={`relative z-10 w-44 h-44 sm:w-64 sm:h-64 rounded-full overflow-hidden border-2 bg-slate-950 flex items-center justify-center cursor-pointer will-change-transform transition-shadow duration-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-400 ${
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

      {/* Pie vacío para centrar verticalmente la figura viva de UPPA sin botones de control */}
      <div className="shrink-0 h-11" aria-hidden="true" />
    </div>
  );
};
