import { SolicitudTransporteFirestore } from '../types';

/**
 * Normaliza un número de teléfono SOS ingresado manualmente para abrir WhatsApp (wa.me).
 * Devuelve '' si no se ingresó un número válido (mínimo 6 dígitos), dejando el botón SOS sin funcionalidad.
 */
export function normalizeSosPhone(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const hasExplicitPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return '';

  digits = digits.replace(/^0+/, '');
  if (digits.length < 6) return '';

  if (digits.startsWith('54')) {
    return digits;
  }

  // Si el usuario escribió un prefijo internacional con "+", respetar dígitos internacionales
  if (hasExplicitPlus) {
    return digits;
  }

  // Formato estándar Argentina (ej: 3489 123456 -> 5493489123456)
  return `549${digits}`;
}

export interface SosWhatsAppContext {
  userName?: string;
  roleLabel?: string;
  userLocation?: { lat: number; lng: number; address?: string } | null;
  solicitud?: SolicitudTransporteFirestore | null;
  origen?: string | null;
  destino?: string | null;
}

export function buildSosMessageText(ctx?: SosWhatsAppContext): string {
  const lines: string[] = [
    '🆘 *ALERTA SOS · UPPA*',
    'Hola, estoy pidiendo auxilio desde UPPA y necesito ayuda.',
  ];

  if (ctx?.userName?.trim()) {
    lines.push(`👤 *Usuario:* ${ctx.userName.trim()}${ctx.roleLabel ? ` (${ctx.roleLabel})` : ''}`);
  }

  const sol = ctx?.solicitud;
  const isPrestador = Boolean(
    ctx?.roleLabel &&
      (ctx.roleLabel.toLowerCase().includes('prestador') ||
        ctx.roleLabel.toLowerCase().includes('chofer'))
  );
  const origen = (sol?.viajanteOrigen && ctx?.roleLabel === 'Viajante' ? sol.viajanteOrigen : sol?.origen) || ctx?.origen;
  const destino = sol?.destino || ctx?.destino;

  if (origen || destino) {
    lines.push(`📍 *Trayecto:* ${origen || 'Ubicación actual'} ➔ ${destino || 'Destino'}`);
  }

  if (isPrestador && sol?.nombrePasajero) {
    const sharedText = sol.viajanteNombre ? ` + Viajante ${sol.viajanteNombre}` : '';
    lines.push(`🚕 *Servicio en curso:* Pasajero ${sol.nombrePasajero}${sharedText}`);
  } else if (sol?.choferNombre) {
    lines.push(
      `🚖 *Prestador asignado:* ${sol.choferNombre}${
        sol.tipoVehiculoRequerido === 'moto' ? ' (Moto)' : ' (Auto)'
      }`
    );
  }

  if (ctx?.userLocation && Number.isFinite(ctx.userLocation.lat) && Number.isFinite(ctx.userLocation.lng)) {
    const mapsUrl = `https://maps.google.com/?q=${ctx.userLocation.lat},${ctx.userLocation.lng}`;
    if (ctx.userLocation.address) {
      lines.push(`📌 *Ubicación:* ${ctx.userLocation.address}`);
    }
    lines.push(`🗺️ *Ver en Mapa:* ${mapsUrl}`);
  }

  return lines.join('\n');
}

export function buildSosTelUrl(rawPhone?: string | null): string {
  const digits = normalizeSosPhone(rawPhone);
  return digits ? `tel:+${digits}` : 'tel:911';
}

export type SosVoiceAction = 'open_panel' | 'auxilio' | 'call_911';

export type SosDispatchStrategy =
  | 'anchor_blank'
  | 'same_tab_assign'
  | 'iframe_blank_with_hint';

/**
 * Decide cómo abrir WhatsApp / tel: según si existe gesto activo del usuario
 * y si la app corre en pestaña principal o dentro de un iframe.
 * - Con gesto (toque manual): <a target="_blank">.
 * - Por voz en pestaña principal (sin gesto): navegación directa same-tab para evitar bloqueo de popups.
 * - Por voz dentro de un iframe (sin gesto): intenta <a target="_blank"> y avisa si el navegador bloquea la ventana.
 */
export function resolveSosDispatchStrategy(params: {
  hasUserActivation: boolean;
  isInIframe: boolean;
}): SosDispatchStrategy {
  if (params.hasUserActivation) return 'anchor_blank';
  if (!params.isInIframe) return 'same_tab_assign';
  return 'iframe_blank_with_hint';
}

export const SOS_NO_WHATSAPP_MAX_NOTICES = 2;
export const SOS_NO_WHATSAPP_NOTICE_1_TEXT =
  'SOS activado. No tenés un WhatsApp de emergencia registrado. Aviso uno de dos: voy a pasar al 911.';
export const SOS_NO_WHATSAPP_NOTICE_2_TEXT =
  'Aviso dos de dos. No hay WhatsApp registrado. Haciendo silencio y pasando al 911.';
export const SOS_NO_WHATSAPP_SECOND_NOTICE_DELAY_MS = 5200;
export const SOS_NO_WHATSAPP_SILENCE_DELAY_MS = 9800;
export const SOS_NO_WHATSAPP_CALL_911_DELAY_MS = 10800;

export function isSosTtsEchoTranscript(rawText: string): boolean {
  const norm = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:()[\]"-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return false;
  return /\b(sos activado deci auxilio|deci auxilio o llamar|auxilio activado abriendo whatsapp|no tenes contacto sos cargado|no tenes un whatsapp de emergencia|no hay whatsapp registrado|aviso uno de dos|aviso dos de dos|haciendo silencio y pasando al 911|voy a pasar al 911|abriendo llamada de emergencia al 911|abriendo whatsapp con tu ubicacion y alerta)\b/.test(
    norm
  );
}

export function parseSosVoiceAction(
  rawText: string,
  options?: { isFinal?: boolean; sosPanelOpen?: boolean; mapSosMode?: boolean }
): SosVoiceAction | null {
  const isFinal = options?.isFinal ?? true;
  const sosPanelOpen = options?.sosPanelOpen ?? false;
  const mapSosMode = options?.mapSosMode ?? false;
  const norm = String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:()[\]"-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;

  // Ignorar eco del propio mensaje de voz del sistema
  if (isSosTtsEchoTranscript(norm)) {
    return null;
  }

  // No disparar SOS si el usuario solo está preguntando cómo funciona
  if (
    /^(que |como |donde |cual |cuanto |cuando |por que |quien |hay |explicame |contame )/.test(norm) &&
    !/\b(activar|enviar|mandar|llamar|abrir|auxilio|auxilios|socorro|marcar|ambulancia|policia|bomberos)\b/.test(
      norm
    )
  ) {
    return null;
  }

  const words = norm.split(' ');
  const tailClause = words.length > 6 ? words.slice(-6).join(' ') : norm;

  // 1. Acción directa: Llamar 911 / policía / ambulancia / bomberos
  if (
    /^(?:(?:llamar|marcar|comunicar|comunicarme|pedir)(?:\s+a|\s+al|\s+la|\s+una|\s+un)?\s+)?(?:el\s+|la\s+linea\s+|la\s+)?(?:911|nueve\s+once)$/.test(
      norm
    ) ||
    /^(?:(?:llamar|marcar|comunicar|comunicarme|pedir|necesito|manden|enviar)(?:\s+a|\s+al|\s+la|\s+una|\s+un)?\s+)+(?:policia|ambulancia|bomberos|same)(?:\s+(?:urgente|ahora|ya|por\s+favor|rapido))*$/.test(
      norm
    ) ||
    (isFinal &&
      words.length <= 8 &&
      /\b(llamar(?: a| al| a la)? (?:911|policia|ambulancia|bomberos)|marcar 911|nueve once|policia 911|necesito (?:una )?ambulancia|necesito (?:a la )?policia)\b/.test(
        norm
      )) ||
    (sosPanelOpen &&
      /\b(llamar(?: a| al)? 911|marcar 911|nueve once|911)\b/.test(tailClause) &&
      (isFinal || tailClause.split(' ').length <= 4))
  ) {
    return 'call_911';
  }

  // 2. Acción directa: Auxilio (abre WhatsApp inmediatamente con toda la información y ubicación)
  const auxilioPrefix =
    '^(?:(?:pedir|enviar|mandar|activar|abrir|lanzar|tocar|apretar|presionar|pulsar|elegir|usar|necesito|ayuda|socorro|dame|quiero|el|la|un|una|opcion|boton(?:\\s+de)?|alerta(?:\\s+de)?)\\s+)*';
  const auxilioSuffix = '(?:\\s+(?:por\\s+favor|ahora|ya|urgente|rapido))*$';
  if (
    new RegExp(
      `${auxilioPrefix}(?:auxilios?|ausilio|aucsilio|auxiliame|whatsapp\\s+auxilios?|whatsapp\\s+sos|enviar\\s+whatsapp\\s+sos|abrir\\s+whatsapp\\s+sos)${auxilioSuffix}`
    ).test(norm) ||
    (words.length <= 8 &&
      /\b(auxilios?|ausilio|aucsilio|auxiliame|pedir auxilio|enviar auxilio|mandar auxilio|whatsapp sos)\b/.test(
        norm
      ) &&
      (isFinal || words.length <= 4))
  ) {
    return 'auxilio';
  }

  // 2b. Cuando la tarjeta "SOS ACTIVADO" ya está abierta, aceptar también variantes en frases largas/continuous
  if (sosPanelOpen) {
    if (
      new RegExp(
        `${auxilioPrefix}(?:auxilios?|ausilio|aucsilio|whatsapp|wasap|guatsap|wsp|mensaje(?:\\s+(?:de\\s+)?(?:whatsapp|sos|auxilio|emergencia))?|alerta(?:\\s+(?:por\\s+)?whatsapp)?|ubicacion(?:\\s+(?:por\\s+)?whatsapp)?)${auxilioSuffix}`
      ).test(tailClause) ||
      (/\b(auxilios?|ausilio|aucsilio|abrir whatsapp|enviar whatsapp|mandar whatsapp|whatsapp|wasap|guatsap|wsp|enviar mensaje|mandar mensaje|enviar alerta|mandar alerta|enviar ubicacion|mandar ubicacion)\b/.test(
        tailClause
      ) &&
        (isFinal || words.length <= 5))
    ) {
      return 'auxilio';
    }
  }

  // 3. SOS o Emergencia (abre WhatsApp de inmediato con toda la información y ubicación + panel Auxilio / Llamar 911)
  const exactCore =
    '^(?:(?:activar|abrir|enviar|mandar|lanzar|disparar|pedir|tengo|es|hay|usar|tocar|apretar|presionar|pulsar|llamar(?:\\s+a|\\s+al)?|ir\\s+a|ir\\s+al|el|la|un|una|boton(?:\\s+rojo)?(?:\\s+de)?|alerta(?:\\s+de)?|modo)\\s+)*';
  const target =
    '(?:sos|s\\s+o\\s+s|ese\\s+o\\s+ese|es\\s+o\\s+es|esoes|emergencia|emergencias|socorro)(?:\\s+(?:por\\s+favor|ahora|ya|urgente|rapido))*$';
  if (new RegExp(`${exactCore}${target}`).test(norm)) {
    return 'open_panel';
  }

  if (
    words.length <= 8 &&
    /\b(sos|s o s|ese o ese|es o es|esoes|emergencia|emergencias|socorro)\b/.test(norm) &&
    (isFinal || words.length <= 4)
  ) {
    return 'open_panel';
  }

  // 4. Frases explícitas de peligro / urgencia (nunca disparan con "ayuda con el mapa" o "ayudame a pedir un taxi")
  const isCasualHelpPhrase = /\b(ayuda|ayudame|ayudenme)\s+(con|a|para|en|sobre|de\s+la\s+app|del\s+mapa|de\s+uppa|a\s+buscar|a\s+pedir|a\s+usar|a\s+llegar|por\s+el\s+mapa)\b/.test(
    norm
  );
  if (!isCasualHelpPhrase) {
    const highUrgencyMatch =
      /\b(estoy en peligro|corro peligro|me estan robando|me robaron|me asaltaron|me estan siguiendo|me siguen|tuve un accidente|me chocaron|me choque|me descompuse|necesito ayuda urgente|ayuda urgente)\b/.test(
        norm
      );
    if (highUrgencyMatch && (isFinal || words.length <= 5)) {
      return 'open_panel';
    }
    if (
      (mapSosMode || sosPanelOpen) &&
      /\b(ayudame|ayudenme|alguien ayudeme|ayuda ya|ayuda por favor|necesito ayuda|peligro)\b/.test(
        norm
      ) &&
      words.length <= 6 &&
      (isFinal || words.length <= 3)
    ) {
      return 'open_panel';
    }
  }

  return null;
}

export function parseSosVoiceCommand(
  rawText: string,
  options?: { isFinal?: boolean; sosPanelOpen?: boolean; mapSosMode?: boolean }
): boolean {
  return parseSosVoiceAction(rawText, options) !== null;
}

/**
 * Construye el enlace directo https://wa.me/... con mensaje de auxilio SOS prearmado.
 * Devuelve null si no hay un número SOS válido asignado.
 */
export function buildSosWhatsAppUrl(
  rawPhone?: string | null,
  ctx?: SosWhatsAppContext
): string | null {
  const digits = normalizeSosPhone(rawPhone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(buildSosMessageText(ctx))}`;
}
