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

  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}
