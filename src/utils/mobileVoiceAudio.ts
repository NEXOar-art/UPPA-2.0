// Desbloqueo automático y gestión segura de micrófono, Web Audio y SpeechRecognition en móviles (iOS Safari / Android Chrome / Samsung Internet / WebViews)

export type MobileMicPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied';

export interface MobileSpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: any) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface PrewarmedRecognitionHandle {
  rec: MobileSpeechRecognitionLike;
  started: boolean;
  ended: boolean;
  errorCode: string | null;
  bufferedResults: any[];
}

interface SharedVoiceAudioBundle {
  ctx: AudioContext;
  analyser: AnalyserNode;
}

let sharedBundle: SharedVoiceAudioBundle | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let sharedAudioElUnlocked = false;
let sharedAudioOpToken = 0;
let mobileAudioUnlocked = false;
let micPermissionState: MobileMicPermissionState = 'unknown';
let micPermissionStatusRef: PermissionStatus | null = null;
let inFlightMicPrime: Promise<'granted' | 'denied' | 'unsupported' | 'error'> | null = null;
let prewarmedHandle: PrewarmedRecognitionHandle | null = null;
let announcementActiveUtterance: SpeechSynthesisUtterance | null = null;
let announcementActiveBufferSource: AudioBufferSourceNode | null = null;
let announcementCancelTimer: number | null = null;
let announcementKeepAliveTimer: number | null = null;
const VOICE_MUTED_STORAGE_KEY = 'uppa_assistant_voice_muted';
let globalAssistantVoiceMuted: boolean = (() => {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(VOICE_MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
})();

export function isGlobalAssistantVoiceMuted(): boolean {
  return globalAssistantVoiceMuted;
}

export function stopAllAnnouncementsNow(): void {
  sharedAudioOpToken += 1;
  if (announcementCancelTimer !== null) {
    window.clearTimeout(announcementCancelTimer);
    announcementCancelTimer = null;
  }
  if (announcementKeepAliveTimer !== null) {
    window.clearInterval(announcementKeepAliveTimer);
    announcementKeepAliveTimer = null;
  }
  if (announcementActiveBufferSource) {
    try {
      announcementActiveBufferSource.stop();
      announcementActiveBufferSource.disconnect();
    } catch {}
    announcementActiveBufferSource = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.onplay = null;
      sharedAudioEl.onerror = null;
      sharedAudioEl.onended = null;
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
    } catch {}
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
  announcementActiveUtterance = null;
}

export function setGlobalAssistantVoiceMuted(muted: boolean): void {
  const next = Boolean(muted);
  globalAssistantVoiceMuted = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(VOICE_MUTED_STORAGE_KEY, next ? '1' : '0');
    } catch {}
  }
  if (next) {
    stopAllAnnouncementsNow();
  }
}

export function parseVoiceMuteCommand(
  rawText: string,
  options?: { isFinal?: boolean }
): 'mute' | 'unmute' | null {
  const isFinal = options?.isFinal ?? true;
  const norm = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:()[\]"-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;

  // Ignorar preguntas informativas
  if (
    /^(que |como |donde |cual |cuanto |cuando |por que |quien |hay |explicame |contame que |contame como |decime que |decime como )/.test(
      norm
    )
  ) {
    return null;
  }

  const words = norm.split(' ');

  // Reactivar / habilitar / desmutear / volver a hablar (incluye decir solo "asistente")
  if (
    /^(?:(?:hola|oye|ey|che|buenas|vamos|dale|eh)\s+)?(?:asis?tente(?:\s+uppa|\s+de\s+voz|\s+por\s+voz)?)(?:\s+(?:por\s+favor|ahora|ya|de\s+nuevo|otra\s+vez|habla|hablame|volve|volver|activar|activa|habilitar|habilita))?$/.test(
      norm
    ) ||
    /^(?:(?:por\s+favor\s+)?(?:quitar|quita|sacar|saca|desactivar|desactiva|apagar|apaga|salir\s+del?)\s+(?:el\s+)?(?:modo\s+)?silencio|(?:activar|activa|reactivar|reactiva|reanudar|reanuda|encender|encende|prender|prende|habilitar|habilita|volver\s+a\s+activar)\s+(?:la\s+|el\s+)?(?:voz(?:\s+(?:del\s+asis?tente|uppa|de\s+uppa))?|asis?tente(?:\s+uppa|\s+de\s+voz|\s+por\s+voz)?)|(?:desmutear|desmutea|desmuteate|desilenciar|desilencia)(?:\s+(?:la\s+)?voz|\s+(?:el\s+)?asis?tente|\s+uppa)?|(?:habilitar|habilita|reanudar|reanuda|habla|hablame|hablar|segui|continua|continuar|escuchame|te\s+escucho|con\s+voz|podes\s+hablar|ya\s+podes\s+hablar|volve\s+a\s+hablar|volver\s+a\s+hablar|habla\s+de\s+nuevo|segui\s+hablando))(?:\s+(?:por\s+favor|ahora|ya|de\s+nuevo|otra\s+vez))*$/.test(
      norm
    ) ||
    (words.length <= 6 &&
      /\b(habilitar (?:el )?asis?tente|habilita (?:el )?asis?tente|activar (?:el )?asis?tente|activa (?:el )?asis?tente|reactivar (?:el )?asis?tente|encender (?:el )?asis?tente|prender (?:el )?asis?tente|desmutear(?: (?:el )?asis?tente| (?:la )?voz)?|desmuteate|desilenciar|habilitar voz(?: del asis?tente)?|activar voz(?: del asis?tente)?)\b/.test(
        norm
      ) &&
      (isFinal || words.length <= 4)) ||
    (isFinal &&
      words.length <= 6 &&
      /\b(quitar silencio|quita silencio|sacar silencio|saca silencio|salir del silencio|reanudar voz|reanudar asistente|encender voz|prender voz|volve a hablar|volver a hablar|habla de nuevo|segui hablando|podes hablar)\b/.test(
        norm
      ))
  ) {
    return 'unmute';
  }

  // Silenciar / mutear / callar / interrumpir (evita falsos positivos con "para Zárate")
  if (
    /^(?:(?:poner|pone|pon|activar|activa|modo|en|hacer|hace|guarda|guardar)\s+)?(?:el\s+)?(?:silencio|mutear|mute|mutea|muteate|silenciar|silencia|silenciate)(?:\s+(?:la\s+|el\s+)?(?:voz|asis?tente|uppa|del\s+asis?tente|por\s+favor|ahora|ya))*$/.test(
      norm
    ) ||
    /^(?:pausar|pausa|apagar|apaga|desactivar|desactiva)\s+(?:la\s+|el\s+)?(?:voz(?:\s+(?:del\s+asis?tente|de\s+uppa|uppa))?|asis?tente(?:\s+uppa|\s+de\s+voz)?)(?:\s+(?:por\s+favor|ahora|ya))*$/.test(
      norm
    ) ||
    /^(?:no\s+hables(?:\s+mas)?|deja\s+de\s+hablar|dejame\s+de\s+hablar|sin\s+voz|callate|calla|basta|basta\s+ya|sh+h*|quieto|quieta|calma|calmate|stop|para|para\s+ya|para\s+un\s+poco|frena|frenate|detenete|detente|corta|cortala|interrumpir)(?:\s+(?:por\s+favor|ahora|ya|un\s+momento|un\s+segundo|asis?tente|uppa))*$/.test(
      norm
    ) ||
    (words.length <= 6 &&
      /\b(silencio|modo silencio|en silencio|guarda silencio|silenciar voz|silenciar asis?tente|pausar voz|pausar asis?tente|apagar voz|apagar asis?tente|desactivar voz|desactivar asis?tente|deja de hablar|no hables|callate|mutear|muteate|mutea|sin voz|basta ya)\b/.test(
        norm
      ) &&
      (isFinal || words.length <= 3))
  ) {
    return 'mute';
  }

  return null;
}

// WAV silencioso válido (204 bytes: header RIFF/WAVE exacto + 80 muestras PCM 16-bit mono 8kHz en cero = 10ms silencio real)
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const permissionListeners = new Set<(state: MobileMicPermissionState) => void>();

function notifyPermissionListeners(next: MobileMicPermissionState): void {
  if (micPermissionState === next) return;
  micPermissionState = next;
  for (const listener of permissionListeners) {
    try {
      listener(next);
    } catch {}
  }
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const platform = (navigator as any).platform || '';
  const maxTouchPoints = Number(navigator.maxTouchPoints || 0);
  return /iP(hone|ad|od)/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return isIosDevice() || isAndroidDevice() || /Mobile|Silk|Opera Mini|IEMobile/i.test(navigator.userAgent || '');
}

export function getSpeechRecognitionCtor(): (new () => MobileSpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

export function getMobileMicPermissionState(): MobileMicPermissionState {
  return micPermissionState;
}

export function hasActiveMobileMicGrant(): boolean {
  return micPermissionState === 'granted';
}

export function setPreferredAudioSession(mode: 'play-and-record' | 'playback' | 'auto'): void {
  if (typeof navigator === 'undefined') return;
  try {
    const audioSession = (navigator as any).audioSession;
    if (audioSession && typeof audioSession.type === 'string' && audioSession.type !== mode) {
      audioSession.type = mode;
    }
  } catch {}
}

/**
 * Consulta silenciosamente el estado del permiso de micrófono (sin mostrar cartel)
 * y se suscribe a cambios para activar el micrófono automáticamente apenas el usuario lo habilite.
 */
export async function syncMobileMicPermissionState(): Promise<MobileMicPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return micPermissionState;
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (micPermissionStatusRef !== status) {
      if (micPermissionStatusRef) {
        try {
          micPermissionStatusRef.onchange = null;
        } catch {}
      }
      micPermissionStatusRef = status;
      status.onchange = () => {
        const next: MobileMicPermissionState =
          status.state === 'granted'
            ? 'granted'
            : status.state === 'denied'
            ? 'denied'
            : 'prompt';
        notifyPermissionListeners(next);
      };
    }
    const mapped: MobileMicPermissionState =
      status.state === 'granted'
        ? 'granted'
        : status.state === 'denied'
        ? 'denied'
        : 'prompt';
    notifyPermissionListeners(mapped);
    return mapped;
  } catch {
    // Safari iOS antiguos no implementan permissions.query({ name: 'microphone' })
    return micPermissionState;
  }
}

export function subscribeMobileMicPermissionChange(
  listener: (state: MobileMicPermissionState) => void
): () => void {
  permissionListeners.add(listener);
  void syncMobileMicPermissionState();
  return () => {
    permissionListeners.delete(listener);
  };
}

export function bumpSharedAudioOpToken(): number {
  sharedAudioOpToken += 1;
  return sharedAudioOpToken;
}

export function getSharedAudioOpToken(): number {
  return sharedAudioOpToken;
}

export function isSharedAudioElementUnlocked(): boolean {
  return sharedAudioElUnlocked;
}

export function buildServerTtsWavUrl(text: string): string {
  const clean = String(text || '').trim().slice(0, 1000);
  return `/api/ccv/tts.wav?text=${encodeURIComponent(clean)}`;
}

export function getSharedVoiceAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (!sharedAudioEl) {
    try {
      const el = document.createElement('audio');
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.setAttribute('aria-hidden', 'true');
      (el as any).playsInline = true;
      el.volume = 1;
      el.muted = false;
      el.className = 'fixed bottom-0 left-0 w-px h-px opacity-0 pointer-events-none';
      if (document.body && !document.body.contains(el)) {
        document.body.appendChild(el);
      }
      sharedAudioEl = el;
    } catch {
      return null;
    }
  } else if (document.body && !document.body.contains(sharedAudioEl)) {
    try {
      document.body.appendChild(sharedAudioEl);
    } catch {}
  }
  return sharedAudioEl;
}

export function buildWavBlobFromPcmChunks(
  pcmChunks: Uint8Array[],
  sampleRate = 24000
): Blob {
  let totalBytes = 0;
  for (const chunk of pcmChunks) totalBytes += chunk.byteLength;
  const evenBytes = totalBytes - (totalBytes % 2);
  const buffer = new ArrayBuffer(44 + evenBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + evenBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // audio format = PCM
  view.setUint16(22, 1, true); // channels = 1 (mono)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, evenBytes, true);

  const out = new Uint8Array(buffer, 44, evenBytes);
  let writeOffset = 0;
  for (const chunk of pcmChunks) {
    const remaining = evenBytes - writeOffset;
    if (remaining <= 0) break;
    const toCopy = Math.min(chunk.byteLength, remaining);
    out.set(chunk.subarray(0, toCopy), writeOffset);
    writeOffset += toCopy;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export function getSharedVoiceAudioBundle(): SharedVoiceAudioBundle | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedBundle || sharedBundle.ctx.state === 'closed') {
    try {
      // En móviles Android/iOS usar frecuencia nativa del hardware evita AudioContext silenciosos o mal ruteados
      const ctx = isMobileBrowser() ? new AudioCtx() : new AudioCtx({ sampleRate: 24000 });
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      analyser.connect(ctx.destination);
      sharedBundle = { ctx, analyser };
    } catch {
      try {
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        analyser.connect(ctx.destination);
        sharedBundle = { ctx, analyser };
      } catch {
        return null;
      }
    }
  }

  return sharedBundle;
}

/**
 * Debe invocarse sincrónicamente dentro de un gesto táctil/click del usuario
 * (por ejemplo, al tocar el botón "Control Voz" o tocar el orbe) para desbloquear
 * reproducción de audio, sesión play-and-record y síntesis de voz en iOS Safari y Android Chrome.
 */
export function unlockMobileVoiceOnUserGesture(options?: {
  skipAudioElement?: boolean;
}): void {
  if (typeof window === 'undefined') return;

  // Mantener playback por defecto fuera de la captura activa del micrófono:
  // en iOS Safari 16.4+/17+/18+, play-and-record desvía los anuncios al auricular interno o los silencia.
  setPreferredAudioSession('playback');

  const bundle = getSharedVoiceAudioBundle();
  if (bundle) {
    const { ctx } = bundle;
    if (ctx.state === 'suspended') {
      try {
        void ctx.resume();
      } catch {}
    }
    if (!mobileAudioUnlocked) {
      try {
        const silentBuffer = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silentBuffer;
        src.connect(ctx.destination);
        src.start(0);
        mobileAudioUnlocked = true;
      } catch {}
    }
  }

  // Desbloquear también el elemento <audio playsInline> compartido montado en DOM
  // usando opToken para que el .then() del silencio NUNCA pause un audio real iniciado justo después.
  if (!options?.skipAudioElement) {
    const el = getSharedVoiceAudioElement();
    if (el && !sharedAudioElUnlocked && el.paused && el.readyState === 0) {
      const myUnlockToken = ++sharedAudioOpToken;
      try {
        el.muted = false;
        el.volume = 1;
        el.src = SILENT_WAV_DATA_URI;
        const playRes = el.play();
        if (playRes && typeof playRes.then === 'function') {
          playRes
            .then(() => {
              sharedAudioElUnlocked = true;
              if (sharedAudioOpToken === myUnlockToken) {
                try {
                  el.pause();
                  el.currentTime = 0;
                } catch {}
              }
            })
            .catch(() => {});
        } else {
          sharedAudioElUnlocked = true;
        }
      } catch {}
    }
  }

  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }
  } catch {}
}

export async function resumeSharedAudioBundle(
  audioSessionMode: 'play-and-record' | 'playback' = 'play-and-record'
): Promise<SharedVoiceAudioBundle | null> {
  const bundle = getSharedVoiceAudioBundle();
  if (!bundle) return null;
  if (bundle.ctx.state === 'suspended') {
    setPreferredAudioSession(audioSessionMode);
    try {
      await Promise.race([
        bundle.ctx.resume(),
        new Promise<void>((resolve) => {
          if (typeof window !== 'undefined') {
            window.setTimeout(resolve, 350);
          } else {
            resolve();
          }
        }),
      ]);
    } catch {}
  }
  return bundle;
}

function stopMediaStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {}
    });
  } catch {}
}

/**
 * Solicita y desbloquea el micrófono del navegador móvil sincrónicamente dentro del gesto táctil.
 * Libera el track temporal inmediatamente tras confirmar el permiso para que SpeechRecognition
 * tenga acceso exclusivo al hardware de audio en Android Chrome e iOS Safari.
 */
export function primeMobileMicrophoneOnUserGesture(options?: {
  forceRetry?: boolean;
}): Promise<'granted' | 'denied' | 'unsupported' | 'error'> {
  if (typeof navigator === 'undefined') {
    return Promise.resolve('unsupported');
  }

  unlockMobileVoiceOnUserGesture();

  if (inFlightMicPrime) {
    return inFlightMicPrime;
  }

  if (micPermissionState === 'granted' && !options?.forceRetry) {
    return Promise.resolve('granted');
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    // Navegadores antiguos o contextos no seguros donde solo existe SpeechRecognition
    return Promise.resolve(isSpeechRecognitionSupported() ? 'granted' : 'unsupported');
  }

  const acquire = async (): Promise<'granted' | 'denied' | 'unsupported' | 'error'> => {
    let stream: MediaStream | null = null;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (constraintErr: any) {
        if (
          constraintErr?.name === 'OverconstrainedError' ||
          constraintErr?.name === 'ConstraintNotSatisfiedError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }

      notifyPermissionListeners('granted');
      // Pequeña espera mínima para que Android WebView/Chrome asiente el permiso antes de liberar
      await new Promise<void>((resolve) => window.setTimeout(resolve, 20));
      return 'granted';
    } catch (err: any) {
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        notifyPermissionListeners('denied');
        return 'denied';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return 'unsupported';
      }
      // Errores transitorios como NotReadableError / AbortError / TrackStartError permiten reintento automático
      return 'error';
    } finally {
      stopMediaStreamTracks(stream);
      inFlightMicPrime = null;
    }
  };

  inFlightMicPrime = acquire();
  return inFlightMicPrime;
}

export function getInFlightMicPrime(): Promise<'granted' | 'denied' | 'unsupported' | 'error'> | null {
  return inFlightMicPrime;
}

export function discardPrewarmedSpeechRecognition(): void {
  if (!prewarmedHandle) return;
  const handle = prewarmedHandle;
  prewarmedHandle = null;
  try {
    handle.rec.onstart = null;
    handle.rec.onresult = null;
    handle.rec.onerror = null;
    handle.rec.onend = null;
    handle.rec.abort();
  } catch {}
}

/**
 * En iOS Safari y Chrome móvil, invocar SpeechRecognition.start() sincrónicamente dentro del click
 * del botón "Control Voz" preserva el token de gesto de usuario para habilitar el micrófono al instante.
 */
export function prewarmSpeechRecognitionOnUserGesture(options?: {
  lang?: string;
  continuous?: boolean;
}): PrewarmedRecognitionHandle | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;

  discardPrewarmedSpeechRecognition();

  try {
    const rec = new Ctor();
    rec.lang = options?.lang || 'es-AR';
    rec.interimResults = true;
    rec.continuous =
      typeof options?.continuous === 'boolean' ? options.continuous : !isIosDevice();
    rec.maxAlternatives = 1;

    const handle: PrewarmedRecognitionHandle = {
      rec,
      started: false,
      ended: false,
      errorCode: null,
      bufferedResults: [],
    };

    rec.onstart = () => {
      handle.started = true;
      notifyPermissionListeners('granted');
    };
    rec.onresult = (e: any) => {
      handle.started = true;
      handle.bufferedResults.push(e);
    };
    rec.onerror = (e: { error?: string }) => {
      handle.errorCode = e?.error || 'unknown';
    };
    rec.onend = () => {
      handle.ended = true;
    };

    prewarmedHandle = handle;
    rec.start();
    return handle;
  } catch {
    discardPrewarmedSpeechRecognition();
    return null;
  }
}

export function claimPrewarmedSpeechRecognition(): PrewarmedRecognitionHandle | null {
  const handle = prewarmedHandle;
  prewarmedHandle = null;
  if (!handle) return null;
  if (handle.ended) return null;
  return handle;
}

/**
 * Punto único de entrada para el gesto táctil del botón "Control Voz" o del retorno por voz.
 * Desbloquea audio y habilita el micrófono en automático sin perder la activación del usuario móvil.
 */
export function activateVoiceExperienceOnUserGesture(): void {
  unlockMobileVoiceOnUserGesture();

  if (micPermissionState === 'granted') {
    // En móviles NO precalentar SpeechRecognition antes del saludo de UPPA para evitar
    // que Android/iOS bloqueen el foco de audio en modo llamada/auricular silencioso.
    if (!isMobileBrowser()) {
      prewarmSpeechRecognitionOnUserGesture();
    }
    return;
  }

  // Si todavía no se otorgó el permiso (o se desconoce en iOS Safari), pedir permiso nativo sincrónicamente dentro del toque
  // sin lanzar rec.start() en paralelo para evitar colisiones de hardware en móviles.
  void primeMobileMicrophoneOnUserGesture();
}

function speakAnnouncementWebSpeechFallback(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    if (announcementCancelTimer !== null) {
      window.clearTimeout(announcementCancelTimer);
      announcementCancelTimer = null;
    }
    if (announcementKeepAliveTimer !== null) {
      window.clearInterval(announcementKeepAliveTimer);
      announcementKeepAliveTimer = null;
    }
    const hadActive = synth.speaking || synth.pending;
    if (hadActive) {
      try {
        synth.cancel();
      } catch {}
    }

    const run = () => {
      try {
        if (synth.paused) synth.resume();
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices();
        const esLocal = voices.find((v) => v.lang.toLowerCase().startsWith('es') && v.localService);
        const esAr = voices.find((v) => v.lang.toLowerCase().startsWith('es-ar'));
        const esAny = voices.find((v) => v.lang.toLowerCase().startsWith('es'));
        const picked = (isMobileBrowser() ? esLocal || esAr : esAr || esLocal) || esAny;
        utterance.lang = picked?.lang || 'es-AR';
        utterance.rate = 1.04;
        if (picked) utterance.voice = picked;

        // Referencia fuerte global contra recolección de basura en Chrome Android
        announcementActiveUtterance = utterance;
        utterance.onend = () => {
          if (announcementActiveUtterance === utterance) announcementActiveUtterance = null;
          if (announcementKeepAliveTimer !== null) {
            window.clearInterval(announcementKeepAliveTimer);
            announcementKeepAliveTimer = null;
          }
        };
        utterance.onerror = () => {
          if (announcementActiveUtterance === utterance) announcementActiveUtterance = null;
          if (announcementKeepAliveTimer !== null) {
            window.clearInterval(announcementKeepAliveTimer);
            announcementKeepAliveTimer = null;
          }
        };

        announcementKeepAliveTimer = window.setInterval(() => {
          try {
            if (synth.paused) synth.resume();
          } catch {}
        }, 3500);
        window.setTimeout(() => {
          if (announcementKeepAliveTimer !== null && !synth.speaking) {
            window.clearInterval(announcementKeepAliveTimer);
            announcementKeepAliveTimer = null;
          }
        }, 12000);

        synth.speak(utterance);
      } catch {}
    };

    if (hadActive) {
      announcementCancelTimer = window.setTimeout(() => {
        announcementCancelTimer = null;
        run();
      }, 150);
    } else {
      run();
    }
  } catch {}
}

async function tryPlayWavViaSharedAudioContext(
  wavUrl: string,
  myOp: number
): Promise<'played' | 'ctx_unavailable' | 'server_failed' | 'cancelled'> {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 4500)
      : null;
  try {
    const bundle = await resumeSharedAudioBundle('playback');
    if (sharedAudioOpToken !== myOp) return 'cancelled';
    if (!bundle || bundle.ctx.state !== 'running') {
      return 'ctx_unavailable';
    }
    const resp = await fetch(wavUrl, {
      method: 'GET',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (sharedAudioOpToken !== myOp) return 'cancelled';
    if (!resp.ok) return 'server_failed';
    const arr = await resp.arrayBuffer();
    if (sharedAudioOpToken !== myOp) return 'cancelled';
    const decoded = await bundle.ctx.decodeAudioData(arr.slice(0));
    if (sharedAudioOpToken !== myOp) return 'cancelled';
    const src = bundle.ctx.createBufferSource();
    src.buffer = decoded;
    src.connect(bundle.analyser);
    announcementActiveBufferSource = src;
    src.onended = () => {
      if (announcementActiveBufferSource === src) {
        announcementActiveBufferSource = null;
      }
    };
    src.start(0);
    return 'played';
  } catch (err: any) {
    if (sharedAudioOpToken !== myOp) return 'cancelled';
    if (err?.name === 'AbortError') return 'server_failed';
    return 'ctx_unavailable';
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }
}

function tryPlayWavViaSharedHtmlElement(
  wavUrl: string,
  myOp: number,
  onFail: () => void
): void {
  const el = getSharedVoiceAudioElement();
  if (!el) {
    onFail();
    return;
  }
  try {
    el.onended = null;
    el.onerror = null;
    el.onplay = null;
    el.muted = false;
    el.volume = 1;
    el.playbackRate = 1;
    el.src = wavUrl;
    el.load();

    let fellBack = false;
    const triggerFail = () => {
      if (fellBack || sharedAudioOpToken !== myOp) return;
      fellBack = true;
      onFail();
    };

    const startTimer = window.setTimeout(() => {
      if (el.paused && el.currentTime === 0) {
        triggerFail();
      }
    }, 5500);

    el.onplay = () => {
      window.clearTimeout(startTimer);
      sharedAudioElUnlocked = true;
    };
    el.onerror = () => {
      window.clearTimeout(startTimer);
      triggerFail();
    };
    el.onended = () => {
      window.clearTimeout(startTimer);
    };

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        window.clearTimeout(startTimer);
        triggerFail();
      });
    }
  } catch {
    onFail();
  }
}

/**
 * Reproduce anuncios cortos (eventos de ubicación, bus_location, paradas) de forma fiable
 * en celulares iOS Safari / Android Chrome / Samsung Internet y desktop:
 * 1. AudioContext compartido (una vez desbloqueado en un toque, NUNCA vuelve a bloquearse aunque haya esperas async como GPS).
 * 2. <audio playsInline> montado en DOM apuntando a /api/ccv/tts.wav.
 * 3. Respaldo final SpeechSynthesis con retraso post-cancel y referencia fuerte anti-GC.
 */
export function speakAnnouncementReliable(rawText: string): void {
  const clean = String(rawText || '').trim().slice(0, 320);
  if (!clean || typeof window === 'undefined' || globalAssistantVoiceMuted) return;

  setPreferredAudioSession('playback');
  unlockMobileVoiceOnUserGesture({ skipAudioElement: true });

  const wavUrl = buildServerTtsWavUrl(clean);
  const myOp = ++sharedAudioOpToken;

  const fallbackChain = () => {
    if (sharedAudioOpToken !== myOp) return;
    tryPlayWavViaSharedHtmlElement(wavUrl, myOp, () => {
      if (sharedAudioOpToken === myOp) {
        speakAnnouncementWebSpeechFallback(clean);
      }
    });
  };

  void tryPlayWavViaSharedAudioContext(wavUrl, myOp).then((outcome) => {
    if (outcome === 'played' || outcome === 'cancelled' || sharedAudioOpToken !== myOp) {
      return;
    }
    if (outcome === 'server_failed') {
      // Evitar re-pedir el mismo WAV fallido/lento: hablar de inmediato con SpeechSynthesis
      speakAnnouncementWebSpeechFallback(clean);
      return;
    }
    fallbackChain();
  });
}
