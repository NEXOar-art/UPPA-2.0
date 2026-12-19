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
let mobileAudioUnlocked = false;
let micPermissionState: MobileMicPermissionState = 'unknown';
let micPermissionStatusRef: PermissionStatus | null = null;
let inFlightMicPrime: Promise<'granted' | 'denied' | 'unsupported' | 'error'> | null = null;
let prewarmedHandle: PrewarmedRecognitionHandle | null = null;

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

export function getSharedVoiceAudioBundle(): SharedVoiceAudioBundle | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedBundle || sharedBundle.ctx.state === 'closed') {
    try {
      const ctx = new AudioCtx({ sampleRate: 24000 });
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
export function unlockMobileVoiceOnUserGesture(): void {
  if (typeof window === 'undefined') return;

  // En iOS 16.4+ / 17+ / 18+, play-and-record evita que speechSynthesis o WebAudio corten el micrófono
  setPreferredAudioSession('play-and-record');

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

  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }
  } catch {}
}

export async function resumeSharedAudioBundle(): Promise<SharedVoiceAudioBundle | null> {
  const bundle = getSharedVoiceAudioBundle();
  if (!bundle) return null;
  if (bundle.ctx.state === 'suspended') {
    setPreferredAudioSession('play-and-record');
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
    prewarmSpeechRecognitionOnUserGesture();
    return;
  }

  // Si todavía no se otorgó el permiso (o se desconoce en iOS Safari), pedir permiso nativo sincrónicamente dentro del toque
  // sin lanzar rec.start() en paralelo para evitar colisiones de hardware en móviles.
  void primeMobileMicrophoneOnUserGesture();
}
