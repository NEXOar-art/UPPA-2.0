import { PrestadorServiceType } from '../types';

export interface CcvPedirTransportePatch {
  applyPatch?: boolean;
  origen?: string;
  destino?: string;
  tipoVehiculo?: 'auto' | 'moto';
  nombre?: string;
  dni?: string;
  telefono?: string;
  sosTelefono?: string;
  viajeCompartido?: boolean;
  aceptaPoliticas?: boolean;
  readyForConfirmation?: boolean;
  userConfirmedSubmit?: boolean;
}

export interface CcvPrestarServicioPatch {
  applyPatch?: boolean;
  serviceMode?: PrestadorServiceType;
  selectedHours?: number;
  driverName?: string;
  driverDni?: string;
  whatsapp?: string;
  sosWhatsapp?: string;
  ciudad?: string;
  zone?: string;
  vehicleModel?: string;
  patente?: string;
  empresaAseguradora?: string;
  numeroPoliza?: string;
  tipoVehiculoFlete?: string;
  tiposCargaFlete?: string;
  serviciosAdicionalesFlete?: string;
  aceptaPoliticas?: boolean;
  requestReceiptUpload?: boolean;
  readyForConfirmation?: boolean;
  userConfirmedSubmit?: boolean;
}

export interface CcvAssistResponse {
  spokenReply: string;
  displaySummary: string[];
  workflowMode: 'general' | 'whatsapp_servicio' | 'pedir_transporte' | 'prestar_servicio';
  matchedProviderIds: string[];
  uiAction: 'none' | 'open_stops' | 'open_taxis' | 'open_tren' | 'open_chat';
  pedirTransportePatch?: CcvPedirTransportePatch;
  prestarServicioPatch?: CcvPrestarServicioPatch;
}

export async function queryCcvAssistant(params: {
  userMessage: string;
  isInitialGreeting?: boolean;
  conversationHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
  platformContext: Record<string, any>;
  draftStates: {
    activeWorkflow: string;
    pedirTransporte: Record<string, any>;
    prestarServicio: Record<string, any>;
  };
}): Promise<CcvAssistResponse> {
  const res = await fetch('/api/ccv/assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.ok || !payload?.data) {
    throw new Error(
      payload?.message || 'El asistente CCV no pudo procesar la consulta en este momento.'
    );
  }

  return payload.data as CcvAssistResponse;
}

const MAX_RECEIPT_BYTES = 80 * 1024;

export async function compressReceiptImageUnderLimit(file: File): Promise<{
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Seleccioná una imagen válida (JPG, PNG o WebP) del comprobante.');
  }

  const readDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      reader.readAsDataURL(blob);
    });

  if (file.size <= MAX_RECEIPT_BYTES) {
    return {
      dataUrl: await readDataUrl(file),
      fileName: file.name,
      sizeBytes: file.size,
    };
  }

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo procesar la imagen del comprobante.'));
      el.src = objUrl;
    });

    const attempts = [
      { maxDim: 1080, quality: 0.8 },
      { maxDim: 920, quality: 0.7 },
      { maxDim: 760, quality: 0.6 },
      { maxDim: 620, quality: 0.5 },
      { maxDim: 480, quality: 0.38 },
    ];

    for (const { maxDim, quality } of attempts) {
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 1) * scale));
      const h = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, w, h);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );

      if (blob && blob.size <= MAX_RECEIPT_BYTES) {
        return {
          dataUrl: await readDataUrl(blob),
          fileName: `${file.name.replace(/\.[^.]+$/, '') || 'comprobante'}.jpg`,
          sizeBytes: blob.size,
        };
      }
    }

    throw new Error('La imagen supera los 80 KB permitidos incluso optimizada. Probá con otra más liviana.');
  } finally {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {}
  }
}
