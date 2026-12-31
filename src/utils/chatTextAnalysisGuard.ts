import { MensajeChatFirestore } from '../types';

export const CHAT_PHOTO_PLACEHOLDER_TEXT = '📷 Foto compartida';

const PHOTO_PLACEHOLDER_PATTERNS = [
  /^foto\s+compartida$/i,
  /^imagen\s+compartida$/i,
  /^foto\s+adjunta(?:da)?$/i,
  /^imagen\s+adjunta(?:da)?$/i,
  /^archivo\s+adjunto$/i,
  /^foto$/i,
  /^imagen$/i,
  /^adjunto$/i,
  /^photo$/i,
  /^image$/i,
  /^sent\s+(?:a\s+)?photo$/i,
  /^sin\s+texto$/i,
];

function stripNonTextArtifacts(raw: string): string {
  return String(raw || '')
    // Eliminar cualquier URI de imagen embebida / base64 que pueda aparecer pegada en texto
    .replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=\s]+/gi, ' ')
    // Eliminar URLs directas (enlaces externos, enlaces de imágenes, etc.)
    .replace(/https?:\/\/\S+/gi, ' ')
    // Eliminar emojis/símbolos pictográficos decorativos al chequear contenido real
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeChatAnalysisText(raw: string): string {
  return stripNonTextArtifacts(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9°º$\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extrae EXCLUSIVAMENTE el texto real escrito por el usuario en el chat.
 * Ignora por completo `imagenUrl`, fotos, imágenes adjuntas y textos marcador
 * automáticos como "📷 Foto compartida".
 */
export function extractAnalyzableChatText(
  msgOrText?: Pick<MensajeChatFirestore, 'texto'> | string | null
): string {
  const raw = typeof msgOrText === 'string' ? msgOrText : msgOrText?.texto;
  if (typeof raw !== 'string') return '';

  const cleaned = stripNonTextArtifacts(raw);
  if (!cleaned) return '';

  const norm = normalizeChatAnalysisText(cleaned);
  if (!norm || norm.length < 3) return '';

  if (PHOTO_PLACEHOLDER_PATTERNS.some((re) => re.test(norm))) {
    return '';
  }

  return cleaned;
}

export function isPhotoOnlyOrEmptyChatMessage(
  msgOrText?: Pick<MensajeChatFirestore, 'texto'> | string | null
): boolean {
  return extractAnalyzableChatText(msgOrText) === '';
}

// ── Patrones estrictos: eventos, accidentes, retrasos, interrupciones y fuerza mayor ──

export const FORCE_MAJEURE_AND_DISRUPTION_REGEX =
  /\b(?:fuerza mayor|caso fortuito|corte de luz|sin luz|apagon|incendio|fuego|humo|explosion|escape de gas|arbol(?:es)? caid\w*|rama(?:s)? caid\w*|poste(?:s)? caid\w*|cable(?:s)? caid\w*|derrumbe\w*|socavon\w*|desmoron\w*|temporal(?:es)?|tormenta(?:s)?|tormenta electrica|diluvio|lluvia fuerte|llueve fuerte|granizo|viento(?:s)? fuerte(?:s)?|rafagas|alerta meteorologic\w*|niebla|neblina|baja visibilidad|inund\w*|aneg\w*|obra(?:s)?|calzada reducida|semaforo(?:s)? (?:roto|sin andar|apagado|no anda)|manifestacion\w*|piquete(?:s)?|protesta(?:s)?|paro(?:s)?|huelga|asamblea|uta|medida de fuerza|corte(?:s)?|cortad\w*|bloque\w*|interrup\w*|interrump\w*|suspend\w*|sin servicio|fuera de servicio|servicio reducido|no circul\w*|no salen los colectivos|barrera(?:s)? (?:baja|rota|trabada)|paso a nivel)\b/;

export const ACCIDENT_AND_SAFETY_EVENT_REGEX =
  /\b(?:accidente(?:s)?|choque(?:s)?|choco|chocaron|siniestro(?:s)?|vuelco(?:s)?|volco|atropell\w*|incrust\w*|despiste|emergencia|auxilio|ambulancia|bombero(?:s)?|patrullero|policia|reten(?:es)?|operativo policial|control policial|gendarmeria|prefectura|alcoholemia|peligro|robo|inseguridad)\b/;

export const DELAY_AND_UNIT_FAILURE_REGEX =
  /\b(?:retraso(?:s)?|retrasad\w*|retrasando|demora(?:s)?|demorad\w*|demorando|atraso(?:s)?|atrasad\w*|atrasando|tardando|muy tarde|re tarde|llega tarde|viene tarde|no paso|no pasa|no ha pasado|no viene|no llega|no llego|todavia no paso|nunca paso|no freno|no frena|no paro|no para|paso de largo|sin frecuencia|hace rato esperando|sigo esperando|estoy esperando|no hay (?:colectivo|micro|bondi|tren|228|194|204)|desvi\w*|no (?:puede|va a|hace|termina|completa|sigue|cubre)\s+(?:hacer|completar|terminar|seguir|cubrir)?\s*(?:el\s+)?recorrido|corto (?:el )?(?:servicio|recorrido)|volvio a (?:la )?terminal|dejo de pasar|averiad\w*|danad\w*|dano|descompuest\w*|roto|rota|se rompio|varad\w*|tirad\w*|se quedo|pinch\w*|falla(?:s)? mecanica(?:s)?|problema(?:s)? mecanico(?:s)?|desperfecto(?:s)?|no arranca|sin frenos|recalento|perdida de|congestion\w*|embotellamiento|trancad\w*|trabad\w*|atascad\w*|cola larga|mucha cola|muy lento|re lento|super lento|a paso de hombre|transito detenido|parado total|colaps\w*|imposible pasar|no avanza|lleno|repleto|hasta las manos|sin lugar|inconveniente(?:s)?|imprevisto(?:s)?|percance(?:s)?)\b/;

export const SERVICE_NORMALIZATION_REGEX =
  /\b(?:transito fluido|fluido y constante|circulacion constante|buena circulacion|circula constante|circula bien|circula normal|todo normal|servicio normal|sin demoras?|sin inconvenientes|ya circula|normalizad\w*|despejad\w*|a horario|en hora|puntual|avanza bien|levantaron el corte|levantaron el paro|ya paso el (?:corte|paro|accidente|choque|reten))\b/;

const TRANSIT_CONTEXT_REGEX =
  /\b(?:colectivo|micro|bondi|unidad|interno|coche|228|194|204|tren|mitre|ramal|estacion|ballester|retiro|sube|maquinita|lector sube|boleto|pasaje|tarifa|rotonda|colectora|panamericana|ruta\s*\d+|parada|terminal|malvinas|zarate|campana|escobar|lujan|lima|once)\b/;

/**
 * Segmentación precisa para alertas, banners de colectivo/tren, clustering y análisis de IA:
 * Devuelve `true` SOLO si el texto escrito reporta un evento, accidente, retraso,
 * interrupción del recorrido, inconveniente de fuerza mayor o normalización del servicio.
 * Descarta automáticamente fotos sin texto y comentarios fuera de tema.
 */
export function isStrictTransitDisruptionOrEventText(
  msgOrText?: Pick<MensajeChatFirestore, 'texto'> | string | null
): boolean {
  const clean = extractAnalyzableChatText(msgOrText);
  if (!clean) return false;

  // Los ecos automáticos de ubicación GPS o alertas oficiales se filtran aparte según el consumidor
  if (clean.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]')) return false;
  if (clean.startsWith('📢 [EVENTO EN VIVO]') || clean.startsWith('🚨 [ALERTA OFICIAL UPPA]')) {
    return true;
  }

  const norm = normalizeChatAnalysisText(clean);
  if (!norm) return false;

  return (
    FORCE_MAJEURE_AND_DISRUPTION_REGEX.test(norm) ||
    ACCIDENT_AND_SAFETY_EVENT_REGEX.test(norm) ||
    DELAY_AND_UNIT_FAILURE_REGEX.test(norm) ||
    SERVICE_NORMALIZATION_REGEX.test(norm)
  );
}

/**
 * Permite identificar mensajes de chat relevantes para el análisis de sentimiento operativo
 * (incidentes, retrasos, fuerza mayor, eventos, normalización, SUBE, tarifas o avistamientos).
 * Excluye fotos sin texto y charla casual sin relación con la movilidad.
 */
export function isRelevantMobilityChatText(
  msgOrText?: Pick<MensajeChatFirestore, 'texto'> | string | null
): boolean {
  const clean = extractAnalyzableChatText(msgOrText);
  if (!clean) return false;

  const norm = normalizeChatAnalysisText(clean);
  if (!norm) return false;

  if (isStrictTransitDisruptionOrEventText(clean)) return true;

  // Avistamiento / estado operativo / SUBE / pasaje únicamente si tiene contexto de transporte
  const hasServiceInfo =
    /\b(?:sube|maquinita|lector de tarjeta|pasaje|boleto|tarifa|pasando por|pasa por|recien por|saliendo de|llegando a|doblando en|con asientos|hay lugar|vacio|buen ritmo|todo bien|a tiempo)\b/.test(
      norm
    ) || /\$\s*\d{2,5}/.test(clean);

  return hasServiceInfo && TRANSIT_CONTEXT_REGEX.test(norm);
}

/**
 * Segmentación precisa EXCLUSIVA para el banner del Tren Mitre (Villa Ballester ↔ Zárate).
 * Analiza solo el texto escrito e ignora fotos/imágenes y comentarios fuera de tema.
 */
export function isTrainRelevantChatText(
  msgOrText?: Pick<MensajeChatFirestore, 'texto'> | string | null
): boolean {
  const clean = extractAnalyzableChatText(msgOrText);
  if (!clean) return false;
  if (clean.startsWith('📍 [UBICACIÓN COLECTIVO AHORA]')) return false;

  const norm = normalizeChatAnalysisText(clean);
  if (!norm) return false;

  // Si habla exclusivamente de líneas de colectivo sin mencionar tren/estación/fuerza mayor, no mezclar
  const mentionsTrain =
    /\b(?:tren|mitre|ramal|formacion|estacion|ballester|retiro|barrera|paso a nivel|vias|via\s+\d|anden|maquinista|coche motor)\b/.test(
      norm
    );
  const mentionsOnlyBusLine =
    !mentionsTrain && /\b(?:228|194|204|colectivo|micro|bondi|sube|chofer)\b/.test(norm);
  if (mentionsOnlyBusLine) return false;

  if (mentionsTrain) {
    return (
      FORCE_MAJEURE_AND_DISRUPTION_REGEX.test(norm) ||
      ACCIDENT_AND_SAFETY_EVENT_REGEX.test(norm) ||
      DELAY_AND_UNIT_FAILURE_REGEX.test(norm) ||
      SERVICE_NORMALIZATION_REGEX.test(norm) ||
      /\b(?:sale|salio|llega|llego|paso|pasa|demora|retraso|atraso|cancelad\w*|horario|andenes)\b/.test(
        norm
      )
    );
  }

  // Eventos severos o de fuerza mayor regionales (paro, corte, inundación, temporal, retén, accidente) sí alertan a pasajeros del tren
  return (
    FORCE_MAJEURE_AND_DISRUPTION_REGEX.test(norm) ||
    /\b(?:accidente|choque|siniestro|reten|control policial|operativo policial)\b/.test(norm)
  );
}
