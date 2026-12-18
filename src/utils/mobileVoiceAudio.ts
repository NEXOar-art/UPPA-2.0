// Desbloqueo y reutilización segura de Web Audio + SpeechSynthesis en dispositivos móviles (iOS Safari / Android Chrome)

interface SharedVoiceAudioBundle {
  ctx: AudioContext;
  analyser: AnalyserNode;
}

let sharedBundle: SharedVoiceAudioBundle | null = null;
let mobileAudioUnlocked = false;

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
 * reproducción de audio y síntesis de voz en iOS Safari y Android Chrome.
 */
export function unlockMobileVoiceOnUserGesture(): void {
  if (typeof window === 'undefined') return;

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
    try {
      await bundle.ctx.resume();
    } catch {}
  }
  return bundle;
}
