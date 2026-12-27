import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { SolicitudTransporteFirestore, TaxiListing } from '../../types';
import { getExactDistanceKm } from '../../utils/geolocation';
import { getVisibleDnisForSolicitud, formatDniDisplay } from '../../utils/dniPrivacy';
import { playMicroSound } from '../../utils/soundEffects';
import {
  anularBusquedaViajeCompartido,
  enviarCodigoSeguridadAlChofer,
} from '../../services/realtimeFirebaseService';
import { LottieMicroIcon } from './LottieMicroIcon';
import {
  Check,
  Star,
  Car,
  Bike,
  MapPin,
  Navigation,
  Sparkles,
  X,
  KeyRound,
  CheckCircle2,
  MessageCircle,
  Flag,
  Clock,
  Radio,
  Users,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Send,
} from 'lucide-react';

export interface ActiveRideGlassWidgetProps {
  solicitud: SolicitudTransporteFirestore;
  matchedDriver?: TaxiListing | null;
  userLocation?: { lat: number; lng: number; address?: string } | null;
  isDriverViewer?: boolean;
  isViajanteViewer?: boolean;
  nowTimestamp?: number;
  onLocateOnMap?: () => void;
  onOpenTaxiTab?: () => void;
  onClose?: () => void;
  compact?: boolean;
  currentUserName?: string;
}

const PROGRESS_STEPS = [
  { id: 'searching', label: 'Pedido' },
  { id: 'found', label: 'Chofer' },
  { id: 'en_route', label: 'Código' },
  { id: 'arriving', label: 'Subida' },
  { id: 'started', label: 'En viaje' },
  { id: 'finished', label: 'Fin' },
] as const;

const SHARED_PROGRESS_STEPS = [
  { id: 'searching', label: 'Pedido' },
  { id: 'found', label: 'Equipo' },
  { id: 'en_route', label: 'Código' },
  { id: 'shared_boarding', label: 'Viaje Comp.' },
  { id: 'arriving', label: 'Pasajero' },
  { id: 'started', label: 'En viaje' },
  { id: 'finished', label: 'Fin' },
] as const;

function resolveTimestampMs(ts: unknown): number {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return ts;
  if (ts && typeof ts === 'object') {
    const maybeSeconds = (ts as { seconds?: unknown }).seconds;
    if (typeof maybeSeconds === 'number' && Number.isFinite(maybeSeconds)) {
      return maybeSeconds * 1000;
    }
    const maybeToMillis = (ts as { toMillis?: () => number }).toMillis;
    if (typeof maybeToMillis === 'function') {
      try {
        return maybeToMillis();
      } catch {}
    }
  }
  return Date.now();
}

function formatElapsedMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export const ActiveRideGlassWidget: React.FC<ActiveRideGlassWidgetProps> = ({
  solicitud,
  matchedDriver,
  userLocation,
  isDriverViewer = false,
  isViajanteViewer = false,
  nowTimestamp,
  onLocateOnMap,
  onOpenTaxiTab,
  onClose,
  compact = false,
  currentUserName,
}) => {
  const [internalNow, setInternalNow] = useState<number>(() => Date.now());
  const [isDniExpanded, setIsDniExpanded] = useState<boolean>(false);

  useEffect(() => {
    if (typeof nowTimestamp === 'number') return;
    const id = setInterval(() => setInternalNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [nowTimestamp]);

  const effectiveNow = typeof nowTimestamp === 'number' ? nowTimestamp : internalNow;

  const isMoto =
    solicitud.tipoVehiculoRequerido === 'moto' ||
    matchedDriver?.vehicleType === 'moto';

  // Distancia GPS real del prestador hacia el objetivo actual (pasajero o viajante)
  const { distKm, etaMin, isNear } = useMemo(() => {
    const useViajanteAsTarget = Boolean(
      solicitud.viajeCompartido &&
        solicitud.viajanteId &&
        solicitud.pasajeroSubioVehiculo &&
        !solicitud.viajanteSubioVehiculo &&
        solicitud.viajanteCoords
    );
    const pLat = useViajanteAsTarget
      ? solicitud.viajanteCoords?.lat
      : solicitud.origenCoords?.lat ?? userLocation?.lat;
    const pLng = useViajanteAsTarget
      ? solicitud.viajanteCoords?.lng
      : solicitud.origenCoords?.lng ?? userLocation?.lng;
    const dLat = matchedDriver?.lat;
    const dLng = matchedDriver?.lng;

    if (
      typeof pLat === 'number' &&
      typeof pLng === 'number' &&
      typeof dLat === 'number' &&
      typeof dLng === 'number'
    ) {
      const km = getExactDistanceKm(dLat, dLng, pLat, pLng);
      const speedKmh = isMoto ? 34 : 30;
      const mins = Math.max(1, Math.round((km / speedKmh) * 60));
      return {
        distKm: Number(km.toFixed(2)),
        etaMin: mins,
        isNear: km <= 0.05 || mins <= 1,
      };
    }

    return {
      distKm: null as number | null,
      etaMin: null as number | null,
      isNear: false,
    };
  }, [
    solicitud.origenCoords,
    solicitud.viajanteCoords,
    solicitud.viajeCompartido,
    solicitud.viajanteId,
    solicitud.pasajeroSubioVehiculo,
    solicitud.viajanteSubioVehiculo,
    userLocation,
    matchedDriver,
    isMoto,
  ]);

  const [isCancelingSharedSearch, setIsCancelingSharedSearch] = useState(false);
  const isSharedRide = Boolean(solicitud.viajeCompartido);
  const isEntreViajantes = Boolean(solicitud.esEntreViajantes);
  const isSharedRideWithViajante = Boolean(solicitud.viajeCompartido && solicitud.viajanteId);
  const isWaitingForViajanteOnly = Boolean(
    solicitud.estado === 'pendiente' &&
      isSharedRide &&
      !solicitud.viajanteId &&
      !isEntreViajantes
  );
  const isViajanteBoarded = Boolean(solicitud.viajanteSubioVehiculo);
  const isPassengerBoarded = Boolean(solicitud.pasajeroSubioVehiculo);
  const activeSteps = isSharedRideWithViajante ? SHARED_PROGRESS_STEPS : PROGRESS_STEPS;

  const titularLabel = isEntreViajantes ? 'Viajante 1' : 'Pasajero';
  const companionLabel = isEntreViajantes ? 'Viajante 2' : 'Viajante';

  const isTripInTransit =
    Boolean(solicitud.codigoValidado) &&
    solicitud.estado !== 'completado' &&
    (!isSharedRideWithViajante || (isPassengerBoarded && isViajanteBoarded));

  const isWaitingForPickupOrBoarding =
    (solicitud.estado === 'aceptado' || solicitud.estado === 'en_camino') &&
    !isTripInTransit;

  const elapsedSeconds = useMemo(() => {
    const anchorMs =
      solicitud.estado === 'pendiente'
        ? resolveTimestampMs(solicitud.fechaSolicitud)
        : resolveTimestampMs(solicitud.fechaAceptado || solicitud.fechaSolicitud);
    return Math.max(0, Math.floor((effectiveNow - anchorMs) / 1000));
  }, [effectiveNow, solicitud.estado, solicitud.fechaAceptado, solicitud.fechaSolicitud]);

  const currentStepIndex = useMemo(() => {
    if (isSharedRideWithViajante) {
      if (solicitud.estado === 'completado') return 6;
      if (solicitud.estado === 'pendiente') return 1;
      if (!solicitud.codigoValidado) return 2;
      if (!isPassengerBoarded) return 4;
      if (!isViajanteBoarded) return 3;
      return 5;
    }

    if (solicitud.estado === 'completado') return 5;
    if (solicitud.estado === 'pendiente') return 0;
    if (!solicitud.codigoValidado) return 2;
    if (!isPassengerBoarded) return 3;
    return 4;
  }, [
    isSharedRideWithViajante,
    isViajanteBoarded,
    isPassengerBoarded,
    solicitud.estado,
    solicitud.codigoValidado,
  ]);

  const prevStepRef = useRef<number>(currentStepIndex);
  const prevEstadoRef = useRef<string>(solicitud.estado);
  const [showMatchBanner, setShowMatchBanner] = useState<boolean>(false);

  useEffect(() => {
    const prevEstado = prevEstadoRef.current;
    const currEstado = solicitud.estado;
    prevEstadoRef.current = currEstado;

    if (
      prevEstado === 'pendiente' &&
      (currEstado === 'aceptado' || currEstado === 'en_camino')
    ) {
      setShowMatchBanner(true);
      playMicroSound('ride_accepted');
      const t = setTimeout(() => setShowMatchBanner(false), 5500);
      return () => clearTimeout(t);
    }
  }, [solicitud.estado]);

  useEffect(() => {
    const prev = prevStepRef.current;
    if (currentStepIndex > prev) {
      prevStepRef.current = currentStepIndex;
      if (currentStepIndex === 3) {
        playMicroSound('driver_near');
      } else if (currentStepIndex === 1) {
        setShowMatchBanner(true);
        playMicroSound('ride_accepted');
        const t = setTimeout(() => setShowMatchBanner(false), 5500);
        return () => clearTimeout(t);
      } else {
        playMicroSound('step_progress');
      }
    } else {
      prevStepRef.current = currentStepIndex;
    }
  }, [currentStepIndex]);

  const driverName =
    solicitud.choferNombre || matchedDriver?.driverName || 'Buscando chofer...';
  const hasDriverAssigned =
    solicitud.estado !== 'pendiente' &&
    Boolean(solicitud.choferNombre || matchedDriver);

  // Mensaje ultra simple ("¿Qué toca ahora?") entendible a primera vista
  const nextTurnGuide = useMemo(() => {
    if (solicitud.estado === 'completado') {
      return {
        tone: 'green' as const,
        title: '¡Viaje completado!',
        detail: 'Todos llegaron a destino.',
      };
    }
    if (solicitud.estado === 'pendiente') {
      if (isSharedRide && !solicitud.viajanteId && !isEntreViajantes) {
        const hasCandidate = Boolean(solicitud.matchedViajeProgramadoId);
        return {
          tone: 'yellow' as const,
          title: hasCandidate
            ? 'Viajante detectado · Sin confirmar'
            : 'Buscando Viajante para compartir',
          detail: hasCandidate
            ? 'Si no acepta, anulá la búsqueda y pedí Auto Taxi directo.'
            : 'Si no aparece ninguno, anulá la búsqueda y pedí Auto Taxi directo.',
        };
      }
      return {
        tone: 'yellow' as const,
        title: 'Buscando un móvil libre',
        detail: 'En cuanto acepte un chofer verás su ubicación.',
      };
    }
    if (!solicitud.codigoValidado) {
      const codeWasSent = Boolean(solicitud.codigoEnviadoPasajero);
      return {
        tone: 'yellow' as const,
        title: isDriverViewer
          ? codeWasSent
            ? `⚡ ¡${solicitud.codigoEnviadoPor || (isSharedRideWithViajante ? 'Un Viajante' : titularLabel)} envió el código! Validalo ya`
            : isSharedRideWithViajante
            ? 'Pedile el código a un Viajante'
            : `Pedile el código a ${titularLabel}`
          : isSharedRideWithViajante
          ? codeWasSent
            ? 'Código enviado · Chofer validando'
            : 'Pasale este código al chofer'
          : codeWasSent
          ? 'Código enviado · Chofer validando'
          : 'Enviá o mostrá tu código al chofer',
        detail: isDriverViewer
          ? codeWasSent
            ? 'Ingresalo para continuar con el proceso del viaje y activar el GPS.'
            : isSharedRideWithViajante
            ? 'Solo continúa el proceso del viaje cuando alguno de los Viajantes te pase el código y lo valides.'
            : 'Ingresalo abajo para activar el GPS y arrancar al instante.'
          : isSharedRideWithViajante
          ? 'El viaje solo continúa cuando alguno de los usuarios Viajante le pase el código al chofer y lo valide.'
          : codeWasSent
          ? 'En cuanto el chofer valide el código arranca el viaje al instante.'
          : 'Con el código validado arranca el viaje sin demoras.',
      };
    }
    if (!isPassengerBoarded) {
      return {
        tone: 'green' as const,
        title: isDriverViewer
          ? `Buscando a ${solicitud.nombrePasajero}`
          : isViajanteViewer
          ? `Chofer buscando a ${solicitud.nombrePasajero}`
          : '¡Tocá SUBIR AL VEHICULO!',
        detail: isDriverViewer
          ? `Cuando suba ${solicitud.nombrePasajero} confirmará en su pantalla.`
          : isViajanteViewer
          ? 'Luego el chofer irá a tu punto de espera.'
          : isSharedRideWithViajante
          ? `Al subir, guiamos al chofer hacia ${solicitud.viajanteNombre}.`
          : 'Confirmá apenas subas para iniciar el traslado.',
      };
    }
    if (isSharedRideWithViajante && !isViajanteBoarded) {
      return {
        tone: 'sky' as const,
        title: isViajanteViewer
          ? '¡Tu turno! Tocá SUBIR AL VEHICULO'
          : isDriverViewer
          ? `Ir a buscar a ${solicitud.viajanteNombre || companionLabel}`
          : `${solicitud.nombrePasajero} arriba · Yendo por ${solicitud.viajanteNombre || companionLabel}`,
        detail: isViajanteViewer
          ? 'Confirmá tu subida para viajar rumbo a destino.'
          : 'El viaje sigue en curso apenas suba el otro participante.',
      };
    }
    return {
      tone: 'green' as const,
      title: `Todos a bordo · Rumbo a ${solicitud.destino}`,
      detail: isDriverViewer
        ? 'Al llegar a destino tocá FINALIZAR VIAJE (pasás automáticamente a DISPONIBLE).'
        : 'El chofer finalizará el viaje al llegar.',
    };
  }, [
    solicitud.estado,
    solicitud.codigoValidado,
    solicitud.codigoEnviadoPasajero,
    solicitud.nombrePasajero,
    solicitud.viajanteNombre,
    solicitud.viajanteId,
    solicitud.destino,
    isSharedRide,
    isSharedRideWithViajante,
    isPassengerBoarded,
    isViajanteBoarded,
    isDriverViewer,
    isViajanteViewer,
  ]);

  const realRatingText =
    typeof matchedDriver?.rating === 'number' && matchedDriver.rating > 0
      ? matchedDriver.rating.toFixed(1)
      : '0';
  const realRatingCount =
    typeof matchedDriver?.ratingCount === 'number' && matchedDriver.ratingCount > 0
      ? matchedDriver.ratingCount
      : 0;

  const realVehicleModel =
    matchedDriver?.vehicleModel ||
    (isMoto ? 'Moto Taxi' : 'Auto Taxi');

  const realLocationText =
    matchedDriver?.zone || solicitud.origen || 'Zárate ↔ Campana';

  const progressPercent = useMemo(() => {
    if (solicitud.estado === 'completado') return 100;
    if (solicitud.estado === 'pendiente') return isSharedRideWithViajante ? 28 : 16;
    if (!solicitud.codigoValidado) return 42;
    if (!isPassengerBoarded) return 60;
    if (isSharedRideWithViajante && !isViajanteBoarded) return 76;
    return 90;
  }, [
    solicitud.estado,
    solicitud.codigoValidado,
    isPassengerBoarded,
    isSharedRideWithViajante,
    isViajanteBoarded,
  ]);

  const dniFlags = useMemo(
    () =>
      getVisibleDnisForSolicitud(solicitud, {
        isPasajero: !isDriverViewer && !isViajanteViewer,
        isAcceptedChofer: Boolean(isDriverViewer),
        isLinkedViajante: Boolean(isViajanteViewer),
      }),
    [solicitud, isDriverViewer, isViajanteViewer]
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
      className="uppa-glass-ios rounded-3xl p-3.5 sm:p-4 text-white space-y-3 relative overflow-hidden"
    >
      {/* Top shimmer hairline */}
      <div className="absolute inset-x-6 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/45 to-transparent pointer-events-none" />

      {/* Cabecera simple + reloj + Mapa/Cerrar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <LottieMicroIcon
            variant={solicitud.estado === 'pendiente' ? 'radar' : 'spark'}
            className="w-5 h-5"
          />
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-wider text-[#9299A5] leading-none flex items-center gap-1.5 flex-wrap">
              <span>
                {isEntreViajantes
                  ? 'Viaje Compartido · Viajantes'
                  : isSharedRide
                  ? 'Viaje Compartido'
                  : 'Tu Viaje'}
              </span>
              {isSharedRideWithViajante && solicitud.estado !== 'completado' && (
                <span className="px-1.5 py-0.2 rounded bg-sky-400/20 border border-sky-300/60 text-sky-300 text-[9px] font-black">
                  PROGRAMADO
                </span>
              )}
              {solicitud.viajeLaboral && solicitud.empresaDestino && (
                <span className="px-1.5 py-0.2 rounded bg-amber-400/20 border border-amber-300/60 text-amber-200 text-[9px] font-black">
                  LABORAL · {solicitud.empresaDestino}
                </span>
              )}
              {solicitud.estado !== 'completado' && (
                <span className="inline-flex items-center gap-0.5 text-[#FFF19A] font-mono tabular-nums">
                  <Clock className="w-2.5 h-2.5" />
                  <span>{formatElapsedMMSS(elapsedSeconds)}</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span className="text-sm font-black text-white truncate max-w-[180px]">
                {isDriverViewer ? solicitud.nombrePasajero : driverName}
              </span>
              <span className="text-[#9299A5] text-xs">·</span>
              <span className="text-xs font-black text-[#B7F36B] truncate">
                {nextTurnGuide.title}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onLocateOnMap && (
            <button
              type="button"
              onClick={onLocateOnMap}
              title="Ver ubicación y ruta en el mapa"
              className="min-h-[36px] px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-bold text-[#FFF19A] flex items-center gap-1 cursor-pointer uppa-micro-lift"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Mapa</span>
            </button>
          )}
          {onOpenTaxiTab && (
            <button
              type="button"
              onClick={onOpenTaxiTab}
              title="Ver detalle completo en Taxis & Motos"
              className="min-h-[36px] px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer uppa-micro-lift"
            >
              <span>Ver Pasos</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Ocultar tarjeta de viaje activo"
              aria-label="Ocultar"
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Match banner */}
      {(showMatchBanner || (hasDriverAssigned && currentStepIndex === 1)) && (
        <div className="rounded-2xl bg-[#B7F36B]/12 border border-[#B7F36B]/50 px-3 py-2 flex items-center justify-between gap-2 uppa-card-enter">
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-[#101114]/75 border border-white/15 rounded-xl px-2.5 py-1 overflow-hidden">
              <span className="text-sm inline-block uppa-match-left" aria-hidden="true">
                👤
              </span>
              <span className="text-[10px] font-black text-[#B7F36B] mx-1 uppa-match-pop">
                +
              </span>
              <span className="text-sm inline-block uppa-match-right" aria-hidden="true">
                {isMoto ? '🛵' : '🚗'}
              </span>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-black text-[#B7F36B] flex items-center gap-1">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>¡Conectados!</span>
              </div>
              <div className="text-[10px] text-white/85 truncate">
                {isDriverViewer
                  ? `Viaje con ${solicitud.nombrePasajero}`
                  : `${driverName} va en camino`}
              </div>
            </div>
          </div>
          <span className="text-[10px] font-black text-[#101114] bg-[#B7F36B] px-2 py-0.5 rounded-lg shrink-0">
            Unidos
          </span>
        </div>
      )}

      {/* RADAR DE PARTICIPANTES Y UBICACIÓN EN VIVO (Quiénes participan + Dónde está cada uno) */}
      <div
        className={`grid gap-2 ${
          isSharedRideWithViajante ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        {/* 1. Pasajero */}
        <div
          className={`p-2.5 rounded-2xl border transition-colors flex flex-col justify-between gap-1.5 ${
            isPassengerBoarded
              ? 'bg-[#B7F36B]/12 border-[#B7F36B]/55'
              : 'bg-[#101114]/75 border-white/15'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#FFF19A] flex items-center gap-1">
              <span>{isEntreViajantes ? '👥' : '🧑'}</span>
              <span>{titularLabel}</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                isPassengerBoarded
                  ? 'bg-[#B7F36B] text-[#101114]'
                  : solicitud.codigoValidado
                  ? 'bg-[#FFF19A] text-[#101114]'
                  : 'bg-white/10 text-white/80'
              }`}
            >
              {isPassengerBoarded
                ? 'A bordo ✓'
                : solicitud.codigoValidado
                ? 'Por subir'
                : 'En espera'}
            </span>
          </div>
          <div className="min-w-0">
            <div className="text-xs font-black text-white truncate">{solicitud.nombrePasajero}</div>
            <div className="text-[10.5px] text-[#9299A5] flex items-center gap-1 truncate mt-0.5">
              <MapPin className="w-3 h-3 text-[#B7F36B] shrink-0" />
              <span className="truncate">{solicitud.origen}</span>
            </div>
          </div>
        </div>

        {/* 2. Viajante (si es Viaje Compartido vinculado) */}
        {isSharedRideWithViajante && (
          <div
            className={`p-2.5 rounded-2xl border transition-colors flex flex-col justify-between gap-1.5 ${
              isViajanteBoarded
                ? 'bg-[#B7F36B]/12 border-[#B7F36B]/55'
                : isPassengerBoarded
                ? 'bg-sky-500/15 border-sky-300/70'
                : 'bg-[#101114]/75 border-sky-400/35'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-sky-300 flex items-center gap-1">
                <span>👥</span>
                <span>{companionLabel}</span>
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                  isViajanteBoarded
                    ? 'bg-[#B7F36B] text-[#101114]'
                    : isPassengerBoarded
                    ? 'bg-sky-300 text-[#101114]'
                    : 'bg-sky-400/20 text-sky-200 border border-sky-300/40'
                }`}
              >
                {isViajanteBoarded
                  ? 'A bordo ✓'
                  : isPassengerBoarded
                  ? 'Por subir'
                  : 'Esperando'}
              </span>
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black text-white truncate">
                {solicitud.viajanteNombre || 'Viajante'}
              </div>
              <div className="text-[10.5px] text-sky-200/85 flex items-center gap-1 truncate mt-0.5">
                <MapPin className="w-3 h-3 text-sky-300 shrink-0" />
                <span className="truncate">{solicitud.viajanteOrigen || 'En ruta'}</span>
              </div>
            </div>
          </div>
        )}

        {/* 3. Prestador / Chofer */}
        <div
          className={`p-2.5 rounded-2xl border transition-colors flex flex-col justify-between gap-1.5 ${
            hasDriverAssigned
              ? 'bg-[#101114]/85 border-[#B7F36B]/55'
              : 'bg-[#101114]/65 border-[#FFF19A]/35'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#B7F36B] flex items-center gap-1">
              <span>{isMoto ? '🛵' : '🚕'}</span>
              <span>Prestador</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                isTripInTransit
                  ? 'bg-[#B7F36B] text-[#101114]'
                  : hasDriverAssigned
                  ? 'bg-[#FFF19A] text-[#101114]'
                  : 'bg-white/10 text-[#9299A5]'
              }`}
            >
              {isTripInTransit
                ? 'En viaje'
                : hasDriverAssigned
                ? etaMin !== null
                  ? `~${etaMin} min`
                  : 'Asignado'
                : 'Buscando'}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-white truncate">{driverName}</span>
              {hasDriverAssigned && !isDriverViewer && (
                <span
                  className="inline-flex items-center gap-0.5 text-[10px] font-mono font-black text-[#FFF19A] shrink-0"
                  title={
                    realRatingCount > 0
                      ? `Promedio de ${realRatingCount} calificación(es) de pasajeros y viajantes`
                      : 'Sin calificaciones aún'
                  }
                >
                  <Star className="w-2.5 h-2.5 fill-[#FFF19A]" />
                  <span>{realRatingText}</span>
                  {realRatingCount > 0 && (
                    <span className="text-[9px] text-[#9299A5] font-semibold">
                      ({realRatingCount})
                    </span>
                  )}
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-[#9299A5] flex items-center gap-1 truncate mt-0.5">
              {isMoto ? (
                <Bike className="w-3 h-3 text-[#FFF19A] shrink-0" />
              ) : (
                <Car className="w-3 h-3 text-[#B7F36B] shrink-0" />
              )}
              <span className="truncate">
                {hasDriverAssigned
                  ? `${realVehicleModel}${matchedDriver?.patente ? ` · ${matchedDriver.patente}` : ''}${
                      distKm !== null
                        ? ` · ${distKm < 1 ? `${Math.round(distKm * 1000)} m` : `${distKm} km`}`
                        : ''
                    }`
                  : realLocationText}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Orden óptimo visual en 1 línea si es Viaje Compartido */}
      {isSharedRideWithViajante && solicitud.ordenRecogidaSugerido && (
        <div className="px-3 py-2 rounded-2xl bg-sky-500/10 border border-sky-400/40 flex items-center justify-between gap-2 flex-wrap text-[11px]">
          <div className="flex items-center gap-1.5 font-black flex-wrap">
            <Users className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="text-sky-200">Orden:</span>
            <span className="px-2 py-0.5 rounded-lg bg-[#B7F36B] text-[#101114]">
              1° {solicitud.ordenRecogidaSugerido === 'viajante_primero'
                ? solicitud.viajanteNombre || 'Viajante'
                : solicitud.nombrePasajero}
            </span>
            <span className="text-[#FFF19A]">➔</span>
            <span className="px-2 py-0.5 rounded-lg bg-[#101114] border border-sky-300/40 text-sky-200">
              2° {solicitud.ordenRecogidaSugerido === 'viajante_primero'
                ? solicitud.nombrePasajero
                : solicitud.viajanteNombre || 'Viajante'}
            </span>
          </div>
          {typeof solicitud.ahorroEstimadoKm === 'number' && solicitud.ahorroEstimadoKm > 0 && (
            <span className="text-[10px] font-mono font-black text-[#B7F36B] shrink-0">
              Ahorro -{solicitud.ahorroEstimadoKm} km
            </span>
          )}
        </div>
      )}

      {/* Acción rápida para el Pasajero: Anular búsqueda de Viaje Compartido y pedir Auto Taxi directo */}
      {!isDriverViewer && !isViajanteViewer && isWaitingForViajanteOnly && (
        <div className="rounded-2xl border-2 border-amber-400/70 bg-amber-500/10 p-2.5 space-y-2 uppa-card-enter">
          <div className="flex items-start gap-2 text-[10.5px] text-amber-100 leading-snug">
            <Users className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>
              {solicitud.matchedViajeProgramadoId
                ? 'Se detectó un Viajante compatible, pero todavía no aceptó el viaje compartido.'
                : 'Aún no hay un Viajante confirmado para compartir gastos.'}{' '}
              Podés anular esta búsqueda y habilitar la llamada directa a <strong className="text-white">Auto Taxi</strong>.
            </span>
          </div>
          <button
            type="button"
            disabled={isCancelingSharedSearch}
            onClick={async () => {
              if (isCancelingSharedSearch) return;
              playMicroSound('ui_tap');
              setIsCancelingSharedSearch(true);
              try {
                await anularBusquedaViajeCompartido(solicitud.id);
              } finally {
                setIsCancelingSharedSearch(false);
              }
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl uppa-cta-yellow font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Car className="w-4 h-4 shrink-0" />
            <span>
              {isCancelingSharedSearch
                ? 'Habilitando llamada a Auto Taxi...'
                : 'Anular búsqueda · Pedir Auto Taxi'}
            </span>
          </button>
        </div>
      )}

      {/* Código de Viaje para Pasajero o cualquiera de los Viajantes cuando aún no se valida */}
      {!isDriverViewer &&
        (solicitud.estado === 'aceptado' || solicitud.estado === 'en_camino') &&
        solicitud.codigoSeguridad &&
        !solicitud.codigoValidado && (
          <div className="rounded-2xl border-2 p-2.5 bg-[#101114]/90 border-[#FFF19A] space-y-2 uppa-card-enter">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[10.5px] font-black uppercase tracking-wider text-[#FFF19A] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Código Secreto</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${
                  solicitud.codigoEnviadoPasajero
                    ? 'bg-[#B7F36B] text-[#101114]'
                    : 'bg-[#FFF19A] text-[#101114]'
                }`}
              >
                {solicitud.codigoEnviadoPasajero ? 'Código enviado ✓' : 'Solo usuarios'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="px-3.5 py-1.5 rounded-xl bg-[#202329] border-2 border-[#FFF19A] font-mono text-xl font-black tracking-widest text-[#FFF19A] select-all shrink-0">
                {solicitud.codigoSeguridad}
              </div>
              <p className="text-[11px] text-white/90 leading-snug">
                Enviáselo a <strong className="text-[#B7F36B]">{driverName}</strong> para validar y continuar el proceso del viaje.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  void enviarCodigoSeguridadAlChofer(
                    solicitud.id,
                    currentUserName || (isViajanteViewer ? solicitud.viajanteNombre || undefined : solicitud.nombrePasajero)
                  );
                }}
                title="Avisar al instante en la app que ya enviaste tu código"
                className={`flex-1 min-w-[140px] min-h-[38px] px-3 py-1.5 rounded-xl font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  solicitud.codigoEnviadoPasajero
                    ? 'bg-[#B7F36B]/20 border border-[#B7F36B] text-[#B7F36B]'
                    : 'bg-[#FFF19A] hover:bg-[#fff6b8] text-[#101114]'
                }`}
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {solicitud.codigoEnviadoPasajero ? 'Código enviado ✓' : 'Enviar en UPPA'}
                </span>
              </button>
              {solicitud.choferTelefono && (
                <a
                  href={`https://wa.me/${solicitud.choferTelefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Hola ${driverName}! Soy ${
                      currentUserName || (isViajanteViewer ? solicitud.viajanteNombre || 'Viajante' : solicitud.nombrePasajero)
                    }. El código de viaje en UPPA es: ${solicitud.codigoSeguridad}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void enviarCodigoSeguridadAlChofer(
                      solicitud.id,
                      currentUserName || (isViajanteViewer ? solicitud.viajanteNombre || undefined : solicitud.nombrePasajero)
                    );
                  }}
                  className="flex-1 min-w-[160px] min-h-[38px] px-3 py-1.5 rounded-xl uppa-cta-green font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>WhatsApp ({solicitud.codigoSeguridad})</span>
                </a>
              )}
            </div>
          </div>
        )}

      {/* ANIMACIÓN INTELIGENTE DEL TRANSCURSO DEL VIAJE */}
      {solicitud.estado !== 'completado' && (
        <div
          className={`rounded-2xl border px-3 py-2 space-y-2 transition-colors ${
            nextTurnGuide.tone === 'sky'
              ? 'bg-sky-500/10 border-sky-400/55'
              : isTripInTransit
              ? 'bg-[#B7F36B]/10 border-[#B7F36B]/55'
              : solicitud.gpsActivadoChofer
              ? 'bg-[#FFF19A]/10 border-[#FFF19A]/50'
              : 'bg-[#101114]/70 border-white/15'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-bold">
            <span className="flex items-center gap-1.5 text-white min-w-0 truncate">
              <Radio className="w-3.5 h-3.5 text-[#B7F36B] animate-pulse shrink-0" />
              <span className="truncate">{nextTurnGuide.detail}</span>
            </span>
            <span className="px-2 py-0.5 rounded-md bg-[#101114] border border-white/15 text-[#FFF19A] font-mono text-[10px] shrink-0">
              {isNear && isWaitingForPickupOrBoarding
                ? 'Muy cerca'
                : formatElapsedMMSS(elapsedSeconds)}
            </span>
          </div>

          {solicitud.estado === 'pendiente' && (
            <div className="relative h-8 flex items-center justify-between px-2 rounded-xl bg-[#101114]/75 border border-white/10 overflow-hidden">
              <div className="relative flex items-center justify-center w-6 h-6 shrink-0">
                <span className="absolute inset-0 rounded-full bg-[#FFF19A]/40 uppa-beacon-ring" />
                <span className="relative z-10 text-xs">📍</span>
              </div>
              <div className="flex-1 mx-2 h-1 rounded-full bg-white/10 overflow-hidden relative">
                <motion.div
                  className="h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#FFF19A] to-[#B7F36B]"
                  animate={{ x: ['-100%', '300%'] }}
                  transition={{ repeat: Infinity, duration: 1.8, ease: 'easeInOut' }}
                />
              </div>
              <div className="flex items-center gap-1 text-[10px] font-black text-[#FFF19A] shrink-0">
                <span>{isMoto ? '🛵' : '🚗'}</span>
                <span>?</span>
              </div>
            </div>
          )}

          {isWaitingForPickupOrBoarding && (
            <div className="relative h-8 flex items-center justify-between overflow-hidden px-2 rounded-xl bg-[#101114]/80 border border-white/10">
              <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-[#FFF19A]/50" />
              <div className="relative z-10 flex-1 pr-7 overflow-hidden">
                <div className="w-full uppa-vehicle-approach-track">
                  <span className="text-base leading-none inline-block" aria-hidden="true">
                    {isMoto ? '🛵' : '🚗'}
                  </span>
                </div>
              </div>
              <div className="relative z-10 w-6 h-6 flex items-center justify-center shrink-0">
                <span className="absolute inset-0 rounded-full bg-[#B7F36B]/45 uppa-beacon-ring" />
                <span className="relative text-sm leading-none" aria-hidden="true">
                  📍
                </span>
              </div>
            </div>
          )}

          {isTripInTransit && (
            <div className="space-y-1.5">
              <div className="relative h-9 flex items-center justify-between px-2.5 rounded-xl bg-[#101114]/90 border border-[#B7F36B]/45 overflow-hidden">
                <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-[3px] uppa-road-scroll opacity-90" />
                <div className="relative z-10 flex items-center gap-1 bg-[#202329] px-1.5 py-0.5 rounded-md border border-white/15 shrink-0">
                  <span className="text-[11px]" aria-hidden="true">📍</span>
                  <span className="text-[9px] font-black text-[#9299A5] uppercase">Salida</span>
                </div>
                <div className="relative z-10 flex-1 flex items-center justify-center">
                  <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#202329]/90 border border-[#B7F36B]/50 shadow-[0_0_12px_rgba(183,243,107,0.3)]">
                    <span className="uppa-vehicle-cruise text-base leading-none" aria-hidden="true">
                      {isMoto ? '🛵' : '🚗'}
                    </span>
                    <span className="text-[9.5px] font-black uppercase tracking-wider text-[#B7F36B]">
                      Rumbo a destino
                    </span>
                  </div>
                </div>
                <div className="relative z-10 flex items-center justify-center w-7 h-7 shrink-0">
                  <span className="absolute inset-0 rounded-full bg-[#B7F36B]/45 uppa-beacon-ring" />
                  <span className="relative z-10 w-6 h-6 rounded-lg bg-[#B7F36B] text-[#101114] flex items-center justify-center">
                    <Flag className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-[#9299A5] px-0.5">
                <span className="truncate">
                  <strong className="text-white">Desde:</strong> {solicitud.origen}
                </span>
                <span className="truncate text-right text-[#FFF19A]">
                  <strong>Hasta:</strong> {solicitud.destino}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Barra de Progreso Rápido (compacta y visual) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-bold">
          <span className="text-[#FFF19A]">
            {activeSteps[currentStepIndex]?.label || 'En curso'}
          </span>
          <span className="font-mono text-[#9299A5] tabular-nums">
            Paso {currentStepIndex + 1} de {activeSteps.length} · {progressPercent}%
          </span>
        </div>

        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#FFF19A] to-[#B7F36B]"
            animate={{ width: `${progressPercent}%` }}
            transition={{ type: 'spring', stiffness: 160, damping: 20 }}
          />
        </div>

        <div className={`grid ${compact ? 'grid-cols-3' : 'grid-cols-3 sm:grid-cols-6'} gap-1 pt-0.5`}>
          {activeSteps.slice(0, compact ? 6 : activeSteps.length).map((step, idx) => {
            const isCompleted = solicitud.estado === 'completado' || idx < currentStepIndex;
            const isCurrent = solicitud.estado !== 'completado' && idx === currentStepIndex;
            return (
              <div
                key={step.id}
                className={`px-1.5 py-1 rounded-lg border text-[9.5px] flex items-center gap-1 transition-all duration-300 ${
                  isCompleted
                    ? 'bg-[#B7F36B]/15 border-[#B7F36B]/45 text-[#B7F36B] font-bold'
                    : isCurrent
                    ? step.id === 'shared_boarding'
                      ? 'bg-sky-400/20 border-sky-300 text-white font-black'
                      : 'bg-[#FFF19A]/15 border-[#FFF19A]/70 text-white font-black'
                    : 'bg-white/[0.02] border-white/10 text-[#9299A5]/70'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                    isCompleted
                      ? 'bg-[#B7F36B] text-[#101114]'
                      : isCurrent
                      ? step.id === 'shared_boarding'
                        ? 'bg-sky-300 text-[#101114]'
                        : 'bg-[#FFF19A] text-[#101114]'
                      : 'bg-white/10 text-[#9299A5]'
                  }`}
                >
                  {isCompleted ? (
                    <Check className="w-2 h-2 stroke-[3]" />
                  ) : (
                    <span className="text-[8px] font-mono font-black">{idx + 1}</span>
                  )}
                </span>
                <span className="truncate leading-tight">{step.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Identidades Verificadas por DNI en segundo plano desplegable con titileo en blanco fuerte en todo momento */}
      {dniFlags.canShowAnyDni && (
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => {
              playMicroSound('ui_tap');
              setIsDniExpanded((prev) => !prev);
            }}
            title="Ver identidades verificadas por DNI de los participantes"
            className="w-full px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border-2 border-white text-[11px] font-black text-white flex items-center justify-between gap-2 cursor-pointer transition-colors uppa-dni-identidades-titilando"
          >
            <span className="flex items-center gap-1.5 text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.65)]">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-95" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-white" />
              </span>
              <ShieldCheck className="w-4 h-4 text-white shrink-0" />
              <span>Ver identidades verificadas (DNI)</span>
            </span>
            {isDniExpanded ? (
              <ChevronUp className="w-4 h-4 text-white shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-white shrink-0" />
            )}
          </button>
          {isDniExpanded && (
            <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[10.5px] uppa-blur-pop">
              {dniFlags.showPasajeroDni && solicitud.pasajeroDni && (
                <div className="px-2 py-1 rounded-lg bg-[#101114]/80 border border-white/10">
                  <span className="text-[9px] text-[#9299A5] block">{titularLabel}</span>
                  <span className="font-mono font-black text-white">
                    DNI {formatDniDisplay(solicitud.pasajeroDni)}
                  </span>
                </div>
              )}
              {dniFlags.showChoferDni && solicitud.choferDni && (
                <div className="px-2 py-1 rounded-lg bg-[#101114]/80 border border-white/10">
                  <span className="text-[9px] text-[#9299A5] block">Prestador</span>
                  <span className="font-mono font-black text-[#FFF19A]">
                    DNI {formatDniDisplay(solicitud.choferDni)}
                  </span>
                </div>
              )}
              {dniFlags.showViajanteDni && solicitud.viajanteDni && (
                <div className="px-2 py-1 rounded-lg bg-[#101114]/80 border border-sky-400/35">
                  <span className="text-[9px] text-sky-300 block">{companionLabel}</span>
                  <span className="font-mono font-black text-white">
                    DNI {formatDniDisplay(solicitud.viajanteDni)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
};
