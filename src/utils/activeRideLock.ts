import { SolicitudTransporteFirestore } from '../types';
import { isSolicitudExpired } from '../services/realtimeFirebaseService';

export type ActiveRideParticipantRole = 'chofer' | 'pasajero' | 'viajante';

export interface ActiveRideLockInfo {
  isLocked: boolean;
  roleInRide: ActiveRideParticipantRole | null;
  roleLabel: string;
  solicitud: SolicitudTransporteFirestore | null;
  isSharedRide: boolean;
  message: string;
}

const UNLOCKED_STATE: ActiveRideLockInfo = {
  isLocked: false,
  roleInRide: null,
  roleLabel: '',
  solicitud: null,
  isSharedRide: false,
  message: '',
};

export function mapAppRoleToRideRole(
  rol: string | null | undefined
): ActiveRideParticipantRole | 'admin' {
  if (
    rol === 'chofer_auto' ||
    rol === 'chofer_moto' ||
    rol === 'chofer_delivery' ||
    rol === 'chofer_flete' ||
    rol === 'driver'
  ) {
    return 'chofer';
  }
  if (rol === 'viajante') {
    return 'viajante';
  }
  if (rol === 'admin' || rol === 'administrador') {
    return 'admin';
  }
  return 'pasajero';
}

/**
 * Determina si el usuario actual está involucrado en un proceso de viaje activo:
 * - Prestador de Servicio + Pasajero (viaje aceptado / en curso, o solicitud pendiente activa)
 * - Prestador de Servicio + Pasajero + Viajante (Viaje Compartido vinculado o en curso)
 *
 * Mientras el proceso del viaje no finalice (`completado`, `cancelado`, `expirada`, `anulado` o expirado),
 * ninguno de los usuarios involucrados puede cambiar de rol en la plataforma.
 */
export function getActiveRideRoleLock(params: {
  solicitudes: SolicitudTransporteFirestore[];
  userIds: Array<string | null | undefined>;
  userNames: Array<string | null | undefined>;
  now?: number;
}): ActiveRideLockInfo {
  const { solicitudes, userIds, userNames, now = Date.now() } = params;
  if (!solicitudes || solicitudes.length === 0) {
    return UNLOCKED_STATE;
  }

  const myIds = new Set(
    userIds
      .filter((v): v is string => Boolean(v && String(v).trim()))
      .map((v) => String(v).trim())
  );
  const myRealIds = new Set(
    Array.from(myIds).filter((id) => id !== 'usr-anon' && id !== 'usr-comunidad')
  );
  const myNames = new Set(
    userNames
      .filter((v): v is string => Boolean(v && String(v).trim()))
      .map((v) => String(v).trim().toLowerCase())
  );

  const activeSolicitudes = solicitudes.filter((sol) => {
    if (
      sol.estado === 'completado' ||
      sol.estado === 'cancelado' ||
      sol.estado === 'expirada' ||
      sol.estado === 'anulado'
    ) {
      return false;
    }
    if (isSolicitudExpired(sol, now)) {
      return false;
    }
    return true;
  });

  if (activeSolicitudes.length === 0) {
    return UNLOCKED_STATE;
  }

  // 1. Prestador de Servicio en viaje aceptado o en curso
  const driverRide = activeSolicitudes.find((sol) => {
    if (sol.estado !== 'aceptado' && sol.estado !== 'en_camino') return false;
    const matchId = Boolean(sol.choferId && myIds.has(sol.choferId));
    const matchName = Boolean(
      sol.choferNombre && myNames.has(sol.choferNombre.trim().toLowerCase())
    );
    return matchId || matchName;
  });

  if (driverRide) {
    const isShared = Boolean(driverRide.viajeCompartido && driverRide.viajanteId);
    return {
      isLocked: true,
      roleInRide: 'chofer',
      roleLabel: 'Prestador de Servicio',
      solicitud: driverRide,
      isSharedRide: isShared,
      message: isShared
        ? 'Viaje Compartido en curso como Prestador de Servicio. No podés cambiar de rol hasta que finalice el proceso del viaje.'
        : 'Tenés un viaje en curso como Prestador de Servicio. No podés cambiar de rol hasta que finalice el proceso del viaje.',
    };
  }

  // 2. Viajante vinculado a un Viaje Compartido activo (pendiente de chofer, aceptado o en curso)
  const viajanteRide = activeSolicitudes.find((sol) => {
    if (!sol.viajeCompartido) return false;
    if (
      sol.estado !== 'pendiente' &&
      sol.estado !== 'aceptado' &&
      sol.estado !== 'en_camino'
    ) {
      return false;
    }
    const matchId = Boolean(sol.viajanteId && myIds.has(sol.viajanteId));
    const matchName = Boolean(
      (!sol.viajanteId || sol.viajanteId === 'usr-anon' || sol.viajanteId === 'usr-comunidad') &&
        sol.viajanteNombre &&
        myNames.has(sol.viajanteNombre.trim().toLowerCase())
    );
    return matchId || matchName;
  });

  if (viajanteRide) {
    return {
      isLocked: true,
      roleInRide: 'viajante',
      roleLabel: 'Viajante',
      solicitud: viajanteRide,
      isSharedRide: true,
      message:
        'Estás involucrado en un Viaje Compartido activo como Viajante. No podés cambiar de rol hasta que finalice el proceso del viaje.',
    };
  }

  // 3. Pasajero con viaje en curso, compartido vinculado o solicitud activa
  const passengerRide = activeSolicitudes.find((sol) => {
    if (
      sol.estado !== 'pendiente' &&
      sol.estado !== 'aceptado' &&
      sol.estado !== 'en_camino'
    ) {
      return false;
    }
    if (sol.pasajeroId && sol.pasajeroId !== 'usr-anon' && sol.pasajeroId !== 'usr-comunidad') {
      return myIds.has(sol.pasajeroId);
    }
    if (myRealIds.size === 0 && sol.pasajeroId && myIds.has(sol.pasajeroId)) {
      return true;
    }
    return Boolean(
      sol.nombrePasajero && myNames.has(sol.nombrePasajero.trim().toLowerCase())
    );
  });

  if (passengerRide) {
    const isShared = Boolean(passengerRide.viajeCompartido && passengerRide.viajanteId);
    const hasStartedWithDriver =
      passengerRide.estado === 'aceptado' || passengerRide.estado === 'en_camino';

    if (passengerRide.esEntreViajantes) {
      return {
        isLocked: true,
        roleInRide: 'viajante',
        roleLabel: 'Viajante',
        solicitud: passengerRide,
        isSharedRide: true,
        message:
          'Estás involucrado en un Viaje Compartido entre Viajantes activo. No podés cambiar de rol hasta que finalice el proceso del viaje.',
      };
    }

    return {
      isLocked: true,
      roleInRide: 'pasajero',
      roleLabel: 'Pasajero',
      solicitud: passengerRide,
      isSharedRide: isShared,
      message: isShared
        ? 'Tenés un Viaje Compartido en curso como Pasajero. No podés cambiar de rol hasta que finalice el proceso del viaje.'
        : hasStartedWithDriver
        ? 'Tenés un viaje en curso como Pasajero. No podés cambiar de rol hasta que finalice el proceso del viaje.'
        : 'Tenés una solicitud de viaje activa como Pasajero. No podés cambiar de rol hasta que finalice o expire el proceso del viaje.',
    };
  }

  return UNLOCKED_STATE;
}
