import { SolicitudTransporteFirestore } from '../types';

export function normalizeDni(raw?: string | null): string {
  return (raw || '').replace(/\D/g, '').slice(0, 9);
}

export function isValidDni(raw?: string | null): boolean {
  const digits = normalizeDni(raw);
  return digits.length >= 7 && digits.length <= 9;
}

export function formatDniDisplay(raw?: string | null): string {
  const digits = normalizeDni(raw);
  if (!digits) return '';
  if (digits.length === 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  }
  if (digits.length === 7) {
    return `${digits.slice(0, 1)}.${digits.slice(1, 4)}.${digits.slice(4)}`;
  }
  return digits;
}

export interface SolicitudDniViewer {
  isPasajero: boolean;
  isAcceptedChofer: boolean;
  isLinkedViajante: boolean;
}

export interface VisibleDniFlags {
  showPasajeroDni: boolean;
  showViajanteDni: boolean;
  showChoferDni: boolean;
  canShowAnyDni: boolean;
}

/**
 * Regla estricta de privacidad para DNI en UPPA:
 * - Ningún usuario externo o no involucrado en ese viaje puede ver jamás un DNI.
 * - Mientras la solicitud esté pendiente o finalizada/anulada/cancelada, NO se expone ningún DNI.
 * - Viaje normal (Pasajero <-> Prestador): Pasajero y Chofer ven ambos DNI únicamente cuando el viaje fue aceptado por el prestador.
 * - Viaje compartido (Pasajero <-> Viajante <-> Prestador): todos los DNI (Pasajero, Viajante y Prestador) quedan expuestos
 *   únicamente cuando tanto el Viajante como el Prestador aceptaron compartir el viaje (y solo para ellos 3).
 */
export function getVisibleDnisForSolicitud(
  sol: SolicitudTransporteFirestore,
  viewer: SolicitudDniViewer
): VisibleDniFlags {
  const isInvolvedParticipant =
    viewer.isPasajero || viewer.isAcceptedChofer || viewer.isLinkedViajante;

  const isRideAccepted =
    (sol.estado === 'aceptado' || sol.estado === 'en_camino') &&
    Boolean(sol.choferId || sol.choferNombre);

  if (!isInvolvedParticipant || !isRideAccepted) {
    return {
      showPasajeroDni: false,
      showViajanteDni: false,
      showChoferDni: false,
      canShowAnyDni: false,
    };
  }

  const hasSharedViajanteAccepted = Boolean(sol.viajeCompartido && sol.viajanteId);

  if (hasSharedViajanteAccepted) {
    const showPasajeroDni = Boolean(normalizeDni(sol.pasajeroDni));
    const showViajanteDni = Boolean(normalizeDni(sol.viajanteDni));
    const showChoferDni = Boolean(normalizeDni(sol.choferDni));
    return {
      showPasajeroDni,
      showViajanteDni,
      showChoferDni,
      canShowAnyDni: showPasajeroDni || showViajanteDni || showChoferDni,
    };
  }

  if (!viewer.isPasajero && !viewer.isAcceptedChofer) {
    return {
      showPasajeroDni: false,
      showViajanteDni: false,
      showChoferDni: false,
      canShowAnyDni: false,
    };
  }

  const showPasajeroDni = Boolean(normalizeDni(sol.pasajeroDni));
  const showChoferDni = Boolean(normalizeDni(sol.choferDni));
  return {
    showPasajeroDni,
    showViajanteDni: false,
    showChoferDni,
    canShowAnyDni: showPasajeroDni || showChoferDni,
  };
}
