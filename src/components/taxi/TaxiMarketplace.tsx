import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  TaxiListing,
  SolicitudTransporteFirestore,
  CalificacionChoferFirestore,
  ViajeProgramadoFirestore,
  PrestadorServiceType,
} from '../../types';
import {
  subscribeToSolicitudesTransporte,
  crearSolicitudTransporte,
  aceptarSolicitudTransporte,
  isSolicitudExpired,
  getSolicitudRemainingSeconds,
  subscribeToRankingChoferes,
  subscribeToCalificacionesChofer,
  computeDriverAverageRating,
  getCalificacionInfo,
  getDriversDisponibilidadMap,
  subscribeToDriversDisponibilidad,
  setDriverDisponibilidad,
  syncDriverDisponibilidadToFirestore,
  validarCodigoSeguridadViaje,
  enviarCodigoSeguridadAlChofer,
  anularViajePorCodigo,
  anularBusquedaViajeCompartido,
  activarGpsHaciaPasajero,
  finalizarViajeDeChofer,
  anunciarVehiculoDesocupado,
  subscribeToViajesProgramados,
  crearViajeProgramado,
  cancelarViajeProgramado,
  vincularViajeCompartido,
  proponerViajeEntreViajantes,
  rechazarPropuestaViajeEntreViajantes,
  aceptarYPublicarViajeEntreViajantes,
  registrarViajanteSubioVehiculo,
  registrarPasajeroSubioVehiculo,
  isViajeProgramadoExpired,
  getViajeProgramadoRemainingSeconds,
  RANKING_WINDOW_MS,
  DriverDisponibilidadEstado,
} from '../../services/realtimeFirebaseService';
import {
  getExactDistanceKm,
  isWithinTacticalGpsMargin,
  UserLocation,
} from '../../utils/geolocation';
import { captureMostPreciseGpsReading } from '../../utils/busSpeedEstimator';
import { calculateDriverSafetyIndex } from '../../utils/driverSafety';
import {
  resolveServiceCity,
  resolvePassengerCity,
  isSameCity,
} from '../../utils/cityResolver';
import {
  playMicroSound,
  startBoardingReminderAlarm,
  stopBoardingReminderAlarm,
  stopViajanteMatchAlarm,
} from '../../utils/soundEffects';
import { ActiveRideGlassWidget } from '../common/ActiveRideGlassWidget';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from '../common/SmartThemeSwitch';
import {
  computeSharedRideMatch,
  computeViajanteToViajanteMatch,
  analyzeOptimalPickupOrder,
  evaluateViajanteScheduledCompatibility,
  inferCoordsFromLocationText,
  getSpanishDayOfWeek,
  getTodayIsoDate,
  getCurrentHHmm,
} from '../../utils/sharedRideMatcher';
import {
  isValidDni,
  normalizeDni,
  getVisibleDnisForSolicitud,
  formatDniDisplay,
} from '../../utils/dniPrivacy';
import {
  Car,
  Bike,
  Truck,
  Package,
  MessageCircle,
  Star,
  Clock,
  MapPin,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Navigation,
  KeyRound,
  ArrowRight,
  Send,
  Zap,
  Check,
  X,
  AlertCircle,
  AlertTriangle,
  Trophy,
  ExternalLink,
  Info,
  Phone,
  Lock,
  Flag,
  Users,
  Calendar,
  Sparkles,
  Trash2,
  Route,
  ChevronDown,
  ChevronUp,
  BellRing,
  Volume2,
  VolumeX,
  Power,
  Building2,
  EyeOff,
} from 'lucide-react';
import { PoliticasTransporteModal } from './PoliticasTransporteModal';
import { CalificarChoferModal } from './CalificarChoferModal';
import deliveryVehicleImg from '../../assets/images/delivery_vehicle_1797386413506.jpg';
import fleteVehicleImg from '../../assets/images/flete_vehicle_1797386413243.jpg';

interface TaxiMarketplaceProps {
  taxis: TaxiListing[];
  onOpenPublishModal: (tab?: 'transfer' | 'enter-code', vehicleType?: PrestadorServiceType) => void;
  onSelectTaxiOnMap?: (taxi: TaxiListing) => void;
  onLocatePassengerOnMap?: (solicitud: SolicitudTransporteFirestore) => void;
  currentUserId?: string;
  currentUserName?: string;
  currentUserPhone?: string;
  currentUserRole?: string;
  isDriverHabilitado?: boolean;
  isPasajeroProfile?: boolean;
  isViajanteProfile?: boolean;
  onRequirePasajeroRole?: () => void;
  userLocation?: UserLocation | null;
  onOpenInfo?: () => void;
  viajanteCompatAlarmRinging?: boolean;
  viajanteCompatAlarmMuted?: boolean;
  onToggleViajanteCompatAlarm?: () => void;
  isDriverOnline?: boolean;
  onToggleDriverOnline?: () => void;
  isAdBannerShowing?: boolean;
}

export const TaxiMarketplace: React.FC<TaxiMarketplaceProps> = ({
  taxis,
  onOpenPublishModal,
  onSelectTaxiOnMap,
  onLocatePassengerOnMap,
  currentUserId = 'usr-anon',
  currentUserName = 'Pasajero',
  currentUserPhone = '',
  currentUserRole = 'passenger',
  isDriverHabilitado = false,
  isPasajeroProfile = true,
  isViajanteProfile = false,
  onRequirePasajeroRole,
  userLocation,
  onOpenInfo,
  viajanteCompatAlarmRinging = false,
  viajanteCompatAlarmMuted = false,
  onToggleViajanteCompatAlarm,
  isDriverOnline = true,
  onToggleDriverOnline,
  isAdBannerShowing = false,
}) => {
  const { theme: formTheme, isLight: isFormLight, toggleTheme: toggleFormTheme } = useSurfaceTheme('forms');
  const [featuredIndex, setFeaturedIndex] = useState<number>(0);
  const [selectedCityFilter, setSelectedCityFilter] = useState<string>('all');
  const [solicitudes, setSolicitudes] = useState<SolicitudTransporteFirestore[]>([]);
  const [viajesProgramados, setViajesProgramados] = useState<ViajeProgramadoFirestore[]>([]);

  // Rol del usuario: ¿Es prestador de servicio habilitado?
  const isPrestadorLogueado = useMemo(() => {
    if (
      currentUserRole === 'admin' ||
      currentUserRole === 'administrador' ||
      currentUserRole === 'viajante' ||
      isViajanteProfile
    ) {
      return false;
    }
    const r = String(currentUserRole || '').toLowerCase().trim();
    return Boolean(
      isDriverHabilitado &&
        (r === 'driver' ||
          r === 'chofer' ||
          r === 'chofer_auto' ||
          r === 'chofer_moto' ||
          r === 'chofer_delivery' ||
          r === 'chofer_flete' ||
          r === 'prestador' ||
          r === 'prestador_servicio')
    );
  }, [isDriverHabilitado, currentUserRole, isViajanteProfile]);

  const isViajanteLogueado = useMemo(() => {
    if (currentUserRole === 'admin' || currentUserRole === 'administrador' || isPrestadorLogueado) {
      return false;
    }
    return Boolean(isViajanteProfile || currentUserRole === 'viajante');
  }, [isViajanteProfile, currentUserRole, isPrestadorLogueado]);

  const isPrestadorRole = useMemo(() => {
    if (
      currentUserRole === 'admin' ||
      currentUserRole === 'administrador' ||
      currentUserRole === 'viajante' ||
      isViajanteProfile
    ) {
      return false;
    }
    const r = String(currentUserRole || '').toLowerCase().trim();
    return Boolean(
      isPrestadorLogueado ||
        r === 'driver' ||
        r === 'chofer' ||
        r === 'chofer_auto' ||
        r === 'chofer_moto' ||
        r === 'chofer_delivery' ||
        r === 'chofer_flete' ||
        r === 'prestador' ||
        r === 'prestador_servicio'
    );
  }, [isPrestadorLogueado, currentUserRole, isViajanteProfile]);

  const isPasajeroViewer = !isPrestadorRole && !isViajanteLogueado;

  // Modal de pedido de transporte alternativo (solo para pasajeros)
  const [isRequestRideOpen, setIsRequestRideOpen] = useState(false);
  const [reqNombre, setReqNombre] = useState(() =>
    currentUserName && currentUserName !== 'Pasajero' && currentUserName !== 'Comunidad UPPA'
      ? currentUserName
      : ''
  );
  const [reqDni, setReqDni] = useState('');
  const [reqOrigin, setReqOrigin] = useState('');
  const [reqDestination, setReqDestination] = useState('');
  const [reqType, setReqType] = useState<'moto' | 'auto'>('auto');
  const [reqViajeCompartido, setReqViajeCompartido] = useState(false);
  const [aceptaPoliticasRide, setAceptaPoliticasRide] = useState(false);
  const [reqPhone, setReqPhone] = useState(currentUserPhone || '');
  const [reqSosPhone, setReqSosPhone] = useState('');
  const [isSubmittingRide, setIsSubmittingRide] = useState(false);
  const [rideSuccessNotice, setRideSuccessNotice] = useState<string | null>(null);
  const [rideActionError, setRideActionError] = useState<string | null>(null);
  const [confirmingAnularId, setConfirmingAnularId] = useState<string | null>(null);
  const [isPoliticasOpen, setIsPoliticasOpen] = useState(false);

  // Estado para Viajante: formulario de viaje programado en 2° plano + vinculación
  const [isScheduleFormOpen, setIsScheduleFormOpen] = useState(true);
  const [vpNombre, setVpNombre] = useState<string>(() =>
    currentUserName && currentUserName !== 'Pasajero' && currentUserName !== 'Comunidad UPPA'
      ? currentUserName
      : ''
  );
  const [vpDni, setVpDni] = useState<string>('');
  const [vpFecha, setVpFecha] = useState<string>(() => getTodayIsoDate());
  const [vpHora, setVpHora] = useState<string>(() => getCurrentHHmm());
  const [vpOrigen, setVpOrigen] = useState<string>('');
  const [vpDestino, setVpDestino] = useState<string>('');
  const [vpPhone, setVpPhone] = useState<string>(currentUserPhone || '');
  const [vpSosPhone, setVpSosPhone] = useState<string>('');
  const [vpNotas, setVpNotas] = useState<string>('');
  const [vpViajeCompartido, setVpViajeCompartido] = useState<boolean>(true);
  const [vpViajeLaboral, setVpViajeLaboral] = useState<boolean>(false);
  const [vpEmpresaDestino, setVpEmpresaDestino] = useState<string>('');
  const [vpPublicarSegundoPlano, setVpPublicarSegundoPlano] = useState<boolean>(true);
  const [isSavingViajeProg, setIsSavingViajeProg] = useState<boolean>(false);
  const [linkingSolicitudId, setLinkingSolicitudId] = useState<string | null>(null);
  const [proposingVpId, setProposingVpId] = useState<string | null>(null);
  const [acceptingProposalVpId, setAcceptingProposalVpId] = useState<string | null>(null);
  const [boardingSolicitudId, setBoardingSolicitudId] = useState<string | null>(null);
  const [passengerBoardingSolicitudId, setPassengerBoardingSolicitudId] = useState<string | null>(null);
  const [viajanteOrigenOverride, setViajanteOrigenOverride] = useState<Record<string, string>>({});
  const [viajanteLinkNombreMap, setViajanteLinkNombreMap] = useState<Record<string, string>>({});
  const [viajanteLinkDniMap, setViajanteLinkDniMap] = useState<Record<string, string>>({});
  const [viajanteLinkSosMap, setViajanteLinkSosMap] = useState<Record<string, string>>({});
  const [peerLinkNombreMap, setPeerLinkNombreMap] = useState<Record<string, string>>({});
  const [peerLinkDniMap, setPeerLinkDniMap] = useState<Record<string, string>>({});
  const [peerLinkOrigenMap, setPeerLinkOrigenMap] = useState<Record<string, string>>({});
  const [peerLinkSosMap, setPeerLinkSosMap] = useState<Record<string, string>>({});
  const [peerLinkAceptaMap, setPeerLinkAceptaMap] = useState<Record<string, boolean>>({});
  const [proposalAceptaPoliticasMap, setProposalAceptaPoliticasMap] = useState<Record<string, boolean>>({});
  const [vpAceptaPoliticas, setVpAceptaPoliticas] = useState<boolean>(false);
  const [viajanteLinkAceptaMap, setViajanteLinkAceptaMap] = useState<Record<string, boolean>>({});
  const [isMyDriverCardOpen, setIsMyDriverCardOpen] = useState<boolean>(false);
  const [isPassengerConsoleOpen, setIsPassengerConsoleOpen] = useState<boolean>(true);
  const [isPrestadorConsoleOpen, setIsPrestadorConsoleOpen] = useState<boolean>(false);
  const [isViajanteConsoleOpen, setIsViajanteConsoleOpen] = useState<boolean>(false);
  const prevViajesProgCountRef = useRef<number>(0);
  const prevHasPassengerRideRef = useRef<boolean>(false);
  const compatFeedRef = useRef<HTMLDivElement | null>(null);
  const viajanteScheduleFormRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const openViajanteForm = () => {
      try {
        (window as any).__uppaOpenViajanteForm = false;
      } catch {}
      if (!isViajanteLogueado) return;
      setIsScheduleFormOpen(true);
      setTimeout(() => {
        viajanteScheduleFormRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 120);
    };

    if ((window as any).__uppaOpenViajanteForm && isViajanteLogueado) {
      openViajanteForm();
    }

    window.addEventListener('uppa-open-viajante-form', openViajanteForm);
    return () => window.removeEventListener('uppa-open-viajante-form', openViajanteForm);
  }, [isViajanteLogueado]);

  useEffect(() => {
    const handleTripFinishedReset = (ev: Event) => {
      stopBoardingReminderAlarm();
      const finishedIds = (ev as CustomEvent<{ finishedIds?: string[] }>).detail?.finishedIds || [];
      if (finishedIds.length > 0) {
        const finishedSet = new Set(finishedIds);
        setSolicitudes((prev) =>
          prev.map((s) =>
            finishedSet.has(s.id) && s.estado !== 'completado'
              ? { ...s, estado: 'completado', fechaCompletado: Date.now() }
              : s
          )
        );
      }
      setViajanteOrigenOverride({});
      setViajanteLinkAceptaMap({});
      setLinkingSolicitudId(null);
      setBoardingSolicitudId(null);
      setPassengerBoardingSolicitudId(null);
    };
    window.addEventListener('uppa-viaje-finalizado', handleTripFinishedReset);
    return () => window.removeEventListener('uppa-viaje-finalizado', handleTripFinishedReset);
  }, []);

  // Consola Interactiva Central: selector de Auto Taxi, Moto Taxi, Delivery y Flete
  const [consoleVehicleType, setConsoleVehicleType] = useState<PrestadorServiceType>(() => {
    if (currentUserRole === 'chofer_delivery') return 'delivery';
    if (currentUserRole === 'chofer_flete') return 'flete';
    if (currentUserRole === 'chofer_moto') return 'moto';
    return 'auto';
  });

  useEffect(() => {
    if (currentUserRole === 'chofer_delivery') {
      setConsoleVehicleType('delivery');
    } else if (currentUserRole === 'chofer_flete') {
      setConsoleVehicleType('flete');
    } else if (currentUserRole === 'chofer_moto') {
      setConsoleVehicleType('moto');
    } else if (currentUserRole === 'chofer_auto') {
      setConsoleVehicleType('auto');
    }
  }, [currentUserRole]);

  const showActionError = (msg: string) => {
    setRideActionError(msg);
    setTimeout(() => setRideActionError(null), 5000);
  };

  useEffect(() => {
    if (!reqOrigin && userLocation?.address) {
      setReqOrigin(userLocation.address);
    }
    if (!vpOrigen && userLocation?.address) {
      setVpOrigen(userLocation.address);
    }
  }, [userLocation, reqOrigin, vpOrigen]);

  useEffect(() => {
    if (currentUserPhone && !reqPhone) {
      setReqPhone(currentUserPhone);
    }
    if (currentUserPhone && !vpPhone) {
      setVpPhone(currentUserPhone);
    }
    if (
      currentUserName &&
      currentUserName !== 'Pasajero' &&
      currentUserName !== 'Comunidad UPPA'
    ) {
      if (!reqNombre) setReqNombre(currentUserName);
      if (!vpNombre) setVpNombre(currentUserName);
    }
  }, [currentUserPhone, reqPhone, vpPhone, currentUserName, reqNombre, vpNombre]);

  // Ticker adaptativo: 1s solo cuando hay solicitudes/viajes activos con cuenta regresiva; 15s en reposo
  const [nowTimestamp, setNowTimestamp] = useState<number>(Date.now());
  const hasLiveCountdownItems = useMemo(
    () =>
      solicitudes.some(
        (s) =>
          s.estado === 'pendiente' ||
          s.estado === 'aceptado' ||
          s.estado === 'en_camino'
      ) ||
      viajesProgramados.some(
        (vp) => vp.estado !== 'cancelado' && vp.estado !== 'completado'
      ),
    [solicitudes, viajesProgramados]
  );

  useEffect(() => {
    const intervalMs = hasLiveCountdownItems ? 1000 : 15000;
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        setNowTimestamp(Date.now());
      }
    }, intervalMs);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowTimestamp(Date.now());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hasLiveCountdownItems]);

  // Suscripción en tiempo real a solicitudes de transporte alternativo y viajes programados
  useEffect(() => {
    const unsub = subscribeToSolicitudesTransporte((list) => {
      setSolicitudes(list);
    });
    const unsubProg = subscribeToViajesProgramados((list) => {
      setViajesProgramados(list);
    });
    return () => {
      unsub();
      unsubProg();
    };
  }, []);

  // Ranking en vivo de prestadores (últimas 3 horas) + todas las calificaciones para promedios reales
  const [rankingList, setRankingList] = useState<CalificacionChoferFirestore[]>([]);
  const [allCalificacionesList, setAllCalificacionesList] = useState<CalificacionChoferFirestore[]>([]);
  const [isRankingDropdownOpen, setIsRankingDropdownOpen] = useState(false);

  const [calificarTarget, setCalificarTarget] = useState<{
    driverId: string;
    driverName: string;
    solicitudId: string;
    origen?: string;
    destino?: string;
  } | null>(null);

  const [ratedSolicitudIds, setRatedSolicitudIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`uppa_rated_solicitudes_${currentUserId || 'anon'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [ratedDriverKeys, setRatedDriverKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`uppa_rated_drivers_${currentUserId || 'anon'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const rawSol = localStorage.getItem(`uppa_rated_solicitudes_${currentUserId || 'anon'}`);
      setRatedSolicitudIds(rawSol ? JSON.parse(rawSol) : []);
      const rawDrv = localStorage.getItem(`uppa_rated_drivers_${currentUserId || 'anon'}`);
      setRatedDriverKeys(rawDrv ? JSON.parse(rawDrv) : []);
    } catch {
      setRatedSolicitudIds([]);
      setRatedDriverKeys([]);
    }
  }, [currentUserId]);

  const buildDriverKeys = (driverId?: string | null, driverName?: string | null): string[] => {
    const keys: string[] = [];
    const cleanId = (driverId || '').trim();
    const cleanName = (driverName || '').trim().toLowerCase();
    if (cleanId && cleanId !== 'chofer') keys.push(`id:${cleanId}`);
    if (cleanName && cleanName !== 'prestador uppa') keys.push(`name:${cleanName}`);
    return keys;
  };

  useEffect(() => {
    const handleExternalRated = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ solicitudId?: string; driverId?: string; driverName?: string }>
      ).detail;
      if (!detail) return;
      if (detail.solicitudId) {
        setRatedSolicitudIds((prev) =>
          prev.includes(detail.solicitudId!) ? prev : [...prev, detail.solicitudId!]
        );
      }
      const dKeys = buildDriverKeys(detail.driverId, detail.driverName);
      if (dKeys.length > 0) {
        setRatedDriverKeys((prev) => {
          const merged = Array.from(new Set([...prev, ...dKeys]));
          return merged.length === prev.length ? prev : merged;
        });
      }
    };
    window.addEventListener('uppa-solicitud-calificada', handleExternalRated);
    return () => window.removeEventListener('uppa-solicitud-calificada', handleExternalRated);
  }, []);

  const isDriverAlreadyRatedByMe = (driverId?: string | null, driverName?: string | null): boolean => {
    const dKeys = buildDriverKeys(driverId, driverName);
    if (dKeys.some((k) => ratedDriverKeys.includes(k))) return true;

    const cleanId = (driverId || '').trim();
    const cleanName = (driverName || '').trim().toLowerCase();
    const myCleanName = (currentUserName || '').trim().toLowerCase();

    return allCalificacionesList.some((cal) => {
      const isFromMe =
        (currentUserId && currentUserId !== 'usr-anon' && cal.pasajeroId === currentUserId) ||
        Boolean(myCleanName && cal.pasajeroNombre?.trim().toLowerCase() === myCleanName);
      if (!isFromMe) return false;
      const matchId = Boolean(cleanId && cleanId !== 'chofer' && cal.driverId === cleanId);
      const matchName = Boolean(
        cleanName && cal.driverName?.trim().toLowerCase() === cleanName
      );
      return matchId || matchName;
    });
  };

  const markSolicitudAsRated = (solId: string, driverId?: string | null, driverName?: string | null) => {
    setRatedSolicitudIds((prev) => {
      if (prev.includes(solId)) return prev;
      const next = [...prev, solId];
      try {
        localStorage.setItem(`uppa_rated_solicitudes_${currentUserId || 'anon'}`, JSON.stringify(next));
      } catch {}
      return next;
    });
    const dKeys = buildDriverKeys(driverId, driverName);
    if (dKeys.length > 0) {
      setRatedDriverKeys((prev) => {
        const next = Array.from(new Set([...prev, ...dKeys]));
        try {
          localStorage.setItem(`uppa_rated_drivers_${currentUserId || 'anon'}`, JSON.stringify(next));
        } catch {}
        return next;
      });
    }
    window.dispatchEvent(
      new CustomEvent('uppa-solicitud-calificada', {
        detail: { solicitudId: solId, driverId, driverName },
      })
    );
  };

  useEffect(() => {
    const unsubRank = subscribeToRankingChoferes((list) => {
      setRankingList(list);
    });
    const unsubAll = subscribeToCalificacionesChofer((list) => {
      setAllCalificacionesList(list);
    });
    return () => {
      unsubRank();
      unsubAll();
    };
  }, []);

  // Estado de ocupado / desocupado / en_pausa en tiempo real
  const [disponibilidadMap, setDisponibilidadMap] = useState<Record<string, DriverDisponibilidadEstado>>(() =>
    getDriversDisponibilidadMap()
  );

  useEffect(() => {
    const unsub = subscribeToDriversDisponibilidad((map) => {
      setDisponibilidadMap(map);
    });
    return () => unsub();
  }, []);

  const getTaxiDisponibilidad = (taxi: TaxiListing): DriverDisponibilidadEstado => {
    const cleanDriverName = (taxi.driverName || '').trim().toLowerCase();
    const hasActiveRide = solicitudes.some((s) => {
      if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
      const cleanSolChofer = (s.choferNombre || '').trim().toLowerCase();
      return Boolean(
        (s.choferId && (s.choferId === taxi.userId || s.choferId === taxi.id)) ||
          (cleanDriverName && cleanSolChofer && cleanSolChofer === cleanDriverName)
      );
    });
    if (hasActiveRide) return 'ocupado';

    const keys = [
      taxi.id,
      taxi.userId,
      taxi.driverName,
      taxi.driverName?.toLowerCase()?.trim(),
      taxi.whatsapp,
    ].filter(Boolean) as string[];

    for (const key of keys) {
      if (disponibilidadMap[key]) {
        return disponibilidadMap[key];
      }
    }
    if (taxi.isOnline === false || taxi.disponibilidad === 'en_pausa') {
      return 'en_pausa';
    }
    return taxi.disponibilidad || 'desocupado';
  };

  const normalizeVehicleType = (vt?: string): 'auto' | 'moto' => {
    const v = String(vt || '').toLowerCase().trim();
    return v.includes('moto') ? 'moto' : 'auto';
  };

  const resolveTaxiServiceType = (t: Partial<TaxiListing>): PrestadorServiceType => {
    if (t.esFlete || t.serviceType === 'flete') return 'flete';
    if (
      t.serviceType === 'delivery' ||
      (normalizeVehicleType(t.vehicleType) === 'moto' && Boolean(t.bolsoDelivery))
    ) {
      return 'delivery';
    }
    if (normalizeVehicleType(t.vehicleType) === 'moto') return 'moto';
    return 'auto';
  };

  const activeAutoCountForShare = useMemo(() => {
    return taxis.filter(
      (t) =>
        t.endsAt > nowTimestamp &&
        resolveTaxiServiceType(t) === 'auto' &&
        getTaxiDisponibilidad(t) !== 'en_pausa'
    ).length;
  }, [taxis, nowTimestamp, disponibilidadMap, solicitudes]);

  useEffect(() => {
    if (reqType !== 'auto' || activeAutoCountForShare === 0) {
      setReqViajeCompartido(false);
    }
  }, [reqType, activeAutoCountForShare]);

  const refCoords = useMemo(() => {
    return {
      lat: userLocation?.lat ?? -34.1683,
      lng: userLocation?.lng ?? -58.9592,
    };
  }, [userLocation]);

  const isDriverCardOwnedByMe = (taxi: TaxiListing): boolean => {
    if (!isPrestadorLogueado) return false;
    const cleanMyPhone = (currentUserPhone || '').replace(/\D/g, '');
    const cleanTaxiPhone = (taxi.whatsapp || '').replace(/\D/g, '');
    const matchPhone =
      cleanMyPhone.length >= 6 &&
      cleanTaxiPhone.length >= 6 &&
      (cleanTaxiPhone.endsWith(cleanMyPhone.slice(-8)) ||
        cleanMyPhone.endsWith(cleanTaxiPhone.slice(-8)));
    const matchId = Boolean(
      currentUserId &&
        (taxi.userId === currentUserId ||
          taxi.id === currentUserId ||
          taxi.userId === `tx-driver-${currentUserId}`)
    );
    const matchName = Boolean(
      currentUserName &&
        taxi.driverName &&
        taxi.driverName.trim().toLowerCase() === currentUserName.trim().toLowerCase()
    );
    return matchId || matchPhone || matchName;
  };

  const myActiveDriverCards = useMemo(() => {
    if (!isPrestadorLogueado) return [];
    return taxis
      .filter((t) => t.endsAt > nowTimestamp && isDriverCardOwnedByMe(t))
      .map((t) => {
        const distKm = getExactDistanceKm(refCoords.lat, refCoords.lng, t.lat, t.lng);
        const isDesocupado = getTaxiDisponibilidad(t) === 'desocupado';
        const formattedDistance =
          distKm < 1 ? `${Math.round(distKm * 1000)} m` : `${distKm.toFixed(1)} km`;
        const avgStats = computeDriverAverageRating(allCalificacionesList, {
          id: t.id,
          userId: t.userId,
          driverId: t.userId,
          driverName: t.driverName,
        });
        return {
          ...t,
          rating: avgStats.count > 0 ? avgStats.average : typeof t.rating === 'number' ? t.rating : 0,
          ratingCount: avgStats.count > 0 ? avgStats.count : t.ratingCount || 0,
          distanceKm: distKm,
          formattedDistance,
          isDesocupado,
          isClosest: false,
        };
      });
  }, [
    isPrestadorLogueado,
    taxis,
    solicitudes,
    nowTimestamp,
    refCoords,
    disponibilidadMap,
    allCalificacionesList,
    currentUserId,
    currentUserName,
    currentUserPhone,
  ]);

  const doesSolicitudMatchMeAsDriver = (sol: SolicitudTransporteFirestore): boolean => {
    if (!isPrestadorLogueado) return false;
    if (sol.choferId && currentUserId && sol.choferId === currentUserId) return true;
    const cleanMyName = (currentUserName || '').trim().toLowerCase();
    const cleanSolDriver = (sol.choferNombre || '').trim().toLowerCase();
    return Boolean(cleanMyName && cleanSolDriver && cleanSolDriver === cleanMyName);
  };

  const doesSolicitudBelongToMeAsPassenger = (sol: SolicitudTransporteFirestore): boolean => {
    if (currentUserId && currentUserId !== 'usr-anon' && sol.pasajeroId) {
      if (sol.pasajeroId === currentUserId) return true;
    }
    const cleanUser = (currentUserName || '').trim().toLowerCase();
    const cleanPass = (sol.nombrePasajero || '').trim().toLowerCase();
    return Boolean(cleanUser && cleanPass && cleanPass === cleanUser);
  };

  const doesSolicitudBelongToMeAsViajante = (sol: SolicitudTransporteFirestore): boolean => {
    if (!isViajanteLogueado) return false;
    if (sol.viajanteId && currentUserId && sol.viajanteId === currentUserId) return true;
    const cleanMyName = (currentUserName || '').trim().toLowerCase();
    const cleanVName = (sol.viajanteNombre || '').trim().toLowerCase();
    return Boolean(cleanMyName && cleanVName && cleanVName === cleanMyName);
  };

  // Solicitudes activas (pendientes o aceptadas/en curso no expiradas)
  const visibleSolicitudes = useMemo(() => {
    return solicitudes.filter((sol) => {
      if (
        sol.estado === 'cancelado' ||
        sol.estado === 'expirada' ||
        sol.estado === 'anulado' ||
        sol.estado === 'completado'
      ) {
        return false;
      }
      if (sol.estado === 'pendiente') {
        if (isSolicitudExpired(sol, nowTimestamp)) return false;
        // El Viajante SOLO puede ver pedidos de Auto Taxi donde el pasajero/viajante optó por Viaje Compartido y hay Auto Taxi activo
        if (isViajanteLogueado) {
          if (sol.esEntreViajantes && (doesSolicitudBelongToMeAsPassenger(sol) || doesSolicitudBelongToMeAsViajante(sol))) {
            return true;
          }
          return (
            Boolean(sol.viajeCompartido) &&
            sol.tipoVehiculoRequerido === 'auto' &&
            !sol.esEntreViajantes &&
            activeAutoCountForShare > 0
          );
        }
        return true;
      }
      if (sol.estado === 'aceptado' || sol.estado === 'en_camino') {
        if (isViajanteLogueado) {
          return Boolean(
            sol.viajeCompartido &&
              (doesSolicitudBelongToMeAsViajante(sol) ||
                (Boolean(sol.esEntreViajantes) && doesSolicitudBelongToMeAsPassenger(sol)) ||
                (!sol.viajanteId &&
                  !sol.esEntreViajantes &&
                  sol.tipoVehiculoRequerido === 'auto' &&
                  activeAutoCountForShare > 0))
          );
        }
        return doesSolicitudBelongToMeAsPassenger(sol) || doesSolicitudMatchMeAsDriver(sol);
      }
      return false;
    });
  }, [
    solicitudes,
    nowTimestamp,
    currentUserId,
    currentUserName,
    isPrestadorLogueado,
    isViajanteLogueado,
    activeAutoCountForShare,
  ]);

  // Solicitud aceptada activa del prestador logueado
  const myAcceptedSolicitud = useMemo(() => {
    if (!isPrestadorLogueado) return null;
    return (
      visibleSolicitudes.find(
        (sol) =>
          (sol.estado === 'aceptado' || sol.estado === 'en_camino') &&
          doesSolicitudMatchMeAsDriver(sol)
      ) || null
    );
  }, [isPrestadorLogueado, visibleSolicitudes, currentUserId, currentUserName]);

  const loggedDriverServiceType: PrestadorServiceType = useMemo(() => {
    if (currentUserRole === 'chofer_delivery') return 'delivery';
    if (currentUserRole === 'chofer_flete') return 'flete';
    if (myActiveDriverCards.length > 0) {
      return resolveTaxiServiceType(myActiveDriverCards[0]);
    }
    if (currentUserRole === 'chofer_moto') return 'moto';
    if (currentUserRole === 'chofer_auto') return 'auto';
    return 'auto';
  }, [currentUserRole, myActiveDriverCards]);

  const loggedDriverVehicleType: 'auto' | 'moto' =
    loggedDriverServiceType === 'moto' || loggedDriverServiceType === 'delivery' ? 'moto' : 'auto';

  const isLoggedDriverDirectWhatsappOnly =
    loggedDriverServiceType === 'delivery' || loggedDriverServiceType === 'flete';

  // Disponibilidad real del chofer logueado (DESOCUPADO / OCUPADO / EN PAUSA)
  const loggedDriverDisponibilidad = useMemo<DriverDisponibilidadEstado>(() => {
    if (!isPrestadorLogueado) return 'desocupado';
    if (myAcceptedSolicitud) return 'ocupado';

    const keys = [
      currentUserId,
      currentUserName,
      currentUserName?.toLowerCase()?.trim(),
      currentUserPhone,
      ...myActiveDriverCards.flatMap((t) => [t.id, t.userId, t.driverName, t.whatsapp]),
    ].filter(Boolean) as string[];

    for (const k of keys) {
      if (disponibilidadMap[k]) return disponibilidadMap[k];
    }
    if (!isDriverOnline) return 'en_pausa';
    if (myActiveDriverCards.some((t) => getTaxiDisponibilidad(t) === 'en_pausa')) return 'en_pausa';
    if (myActiveDriverCards.some((t) => getTaxiDisponibilidad(t) === 'ocupado')) return 'ocupado';
    return 'desocupado';
  }, [
    isPrestadorLogueado,
    myAcceptedSolicitud,
    currentUserId,
    currentUserName,
    currentUserPhone,
    myActiveDriverCards,
    disponibilidadMap,
    isDriverOnline,
    solicitudes,
  ]);

  const isLoggedDriverOcupado = loggedDriverDisponibilidad === 'ocupado';
  const isLoggedDriverEnPausa = loggedDriverDisponibilidad === 'en_pausa';

  // Solicitudes pendientes: SOLO visibles para choferes habilitados disponibles de Auto Taxi / Moto Taxi
  // Delivery y Flete funcionan por WhatsApp directo sin proceso de viaje.
  // El Viaje Compartido (incluyendo Viajante <-> Viajante) es EXCLUSIVO para Auto Taxi, NUNCA Moto Taxi.
  const driverPendingSolicitudes = useMemo(() => {
    if (
      !isPrestadorLogueado ||
      isLoggedDriverOcupado ||
      isLoggedDriverEnPausa ||
      isLoggedDriverDirectWhatsappOnly
    ) {
      return [];
    }
    return visibleSolicitudes.filter((sol) => {
      if (sol.estado !== 'pendiente') return false;
      // Mientras el Pasajero busca Viajante (sin confirmar aún), la llamada al prestador queda en espera
      // hasta que un Viajante acepte o el Pasajero anule la búsqueda de Viaje Compartido.
      if (sol.viajeCompartido && !sol.viajanteId && !sol.esEntreViajantes) {
        return false;
      }
      if (
        loggedDriverVehicleType === 'moto' &&
        (sol.viajeCompartido || sol.esEntreViajantes || sol.tipoVehiculoRequerido === 'auto')
      ) {
        return false;
      }
      return true;
    });
  }, [
    isPrestadorLogueado,
    isLoggedDriverOcupado,
    isLoggedDriverEnPausa,
    isLoggedDriverDirectWhatsappOnly,
    visibleSolicitudes,
    loggedDriverVehicleType,
  ]);

  // Solicitudes propias del pasajero
  const myPassengerSolicitudes = useMemo(() => {
    if (isViajanteLogueado || isPrestadorRole) return [];
    return visibleSolicitudes.filter((sol) => doesSolicitudBelongToMeAsPassenger(sol));
  }, [visibleSolicitudes, currentUserId, currentUserName, isViajanteLogueado, isPrestadorRole]);

  const hasPassengerActiveRide = isPasajeroViewer && myPassengerSolicitudes.length > 0;
  const hasDriverActiveRide = isPrestadorLogueado && Boolean(myAcceptedSolicitud);

  // Viajes programados propios del Viajante (desaparecen al completarse, cancelarse o tras 20 min desde que los guardó)
  const myViajesProgramados = useMemo(() => {
    if (!isViajanteLogueado) return [];
    const cleanName = (currentUserName || '').trim().toLowerCase();
    return viajesProgramados.filter((vp) => {
      if (isViajeProgramadoExpired(vp, nowTimestamp)) return false;
      if (vp.solicitudVinculadaId) {
        const linkedSol = solicitudes.find((s) => s.id === vp.solicitudVinculadaId);
        if (
          linkedSol &&
          (linkedSol.estado === 'completado' ||
            linkedSol.estado === 'cancelado' ||
            linkedSol.estado === 'anulado' ||
            linkedSol.estado === 'expirada')
        ) {
          return false;
        }
      }
      return (
        (currentUserId && vp.viajanteId === currentUserId) ||
        Boolean(cleanName && vp.viajanteNombre.trim().toLowerCase() === cleanName)
      );
    });
  }, [isViajanteLogueado, viajesProgramados, solicitudes, currentUserId, currentUserName, nowTimestamp]);

  // Coincidencia previa para el pasajero dentro del modal "Pedir Transporte"
  const reqBackgroundMatch = useMemo(() => {
    if (
      reqType !== 'auto' ||
      activeAutoCountForShare === 0 ||
      !reqViajeCompartido ||
      !reqDestination.trim()
    ) {
      return null;
    }
    const activeBg = viajesProgramados.filter(
      (v) =>
        v.estado === 'activo' &&
        v.publicadoSegundoPlano !== false &&
        !isViajeProgramadoExpired(v, nowTimestamp)
    );
    if (activeBg.length === 0) return null;
    const syntheticSol: SolicitudTransporteFirestore = {
      id: 'preview-req',
      pasajeroId: currentUserId,
      nombrePasajero: currentUserName,
      origen: reqOrigin.trim(),
      destino: reqDestination.trim(),
      origenCoords: userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : undefined,
      estado: 'pendiente',
      tipoVehiculoRequerido: 'auto',
      choferId: null,
      fechaSolicitud: Date.now(),
      viajeCompartido: true,
      viajeCompartidoFecha: getTodayIsoDate(),
      viajeCompartidoHora: getCurrentHHmm(),
    };
    const scored = activeBg
      .map((vp) => ({ vp, match: computeSharedRideMatch(syntheticSol, vp) }))
      .filter((x) => x.match.score >= 30)
      .sort((a, b) => b.match.score - a.match.score);
    return scored.length > 0 ? scored[0] : null;
  }, [
    reqViajeCompartido,
    reqDestination,
    reqOrigin,
    reqType,
    activeAutoCountForShare,
    viajesProgramados,
    nowTimestamp,
    currentUserId,
    currentUserName,
    userLocation,
  ]);

  const lastPasajeroCompatMatchIdRef = useRef<string>('');
  useEffect(() => {
    if (!isRequestRideOpen || !reqViajeCompartido || activeAutoCountForShare === 0 || !reqBackgroundMatch) {
      lastPasajeroCompatMatchIdRef.current = '';
      return;
    }
    if (lastPasajeroCompatMatchIdRef.current !== reqBackgroundMatch.vp.id) {
      lastPasajeroCompatMatchIdRef.current = reqBackgroundMatch.vp.id;
      playMicroSound('viajante_match_alarm');
    }
  }, [isRequestRideOpen, reqViajeCompartido, activeAutoCountForShare, reqBackgroundMatch]);

  // Publicaciones de Viaje Compartido disponibles para Viajantes (solo Auto Taxi y con Auto Taxi activos)
  const viajeCompartidoDisponibles = useMemo(() => {
    if (!isViajanteLogueado || activeAutoCountForShare === 0) return [];
    const activeBg = myViajesProgramados.filter((v) => v.estado === 'activo');
    return visibleSolicitudes
      .filter(
        (sol) =>
          Boolean(sol.viajeCompartido) &&
          sol.tipoVehiculoRequerido === 'auto' &&
          !sol.viajanteId
      )
      .map((sol) => {
        let bestMatch: { vp: ViajeProgramadoFirestore; match: ReturnType<typeof computeSharedRideMatch> } | null = null;
        for (const vp of activeBg) {
          const baseMatch = computeSharedRideMatch(sol, vp);
          const isDirectTag = Boolean(sol.matchedViajeProgramadoId && sol.matchedViajeProgramadoId === vp.id);
          const effectiveScore = isDirectTag
            ? Math.max(baseMatch.score, sol.matchedViajeProgramadoScore || 78)
            : baseMatch.score;
          const m =
            effectiveScore !== baseMatch.score
              ? {
                  ...baseMatch,
                  score: effectiveScore,
                  nivel: (effectiveScore >= 65 ? 'alta' : effectiveScore >= 38 ? 'media' : 'baja') as 'alta' | 'media' | 'baja',
                  razones: ['Pasajero aceptó Viaje Compartido compatible', ...baseMatch.razones],
                }
              : baseMatch;
          if (!bestMatch || m.score > bestMatch.match.score) {
            bestMatch = { vp, match: m };
          }
        }
        const matchedDriverObj =
          taxis.find(
            (t) =>
              (sol.choferId && (t.userId === sol.choferId || t.id === sol.choferId)) ||
              (sol.choferNombre &&
                t.driverName.trim().toLowerCase() === sol.choferNombre.trim().toLowerCase())
          ) || null;
        const vOriginText =
          (viajanteOrigenOverride[sol.id] ?? bestMatch?.vp.origen ?? userLocation?.address ?? vpOrigen) ||
          'Campana Centro';
        const vCoords = userLocation
          ? { lat: userLocation.lat, lng: userLocation.lng }
          : bestMatch?.vp.origenCoords || null;
        const pickupPreview = analyzeOptimalPickupOrder({
          pasajeroNombre: sol.nombrePasajero,
          pasajeroOrigen: sol.origen,
          pasajeroCoords: sol.origenCoords || null,
          viajanteNombre: currentUserName,
          viajanteOrigen: vOriginText,
          viajanteCoords: vCoords,
          destino: sol.destino,
          driverCoords: matchedDriverObj
            ? { lat: matchedDriverObj.lat, lng: matchedDriverObj.lng }
            : null,
        });
        return {
          sol,
          bestMatch: bestMatch && bestMatch.match.score >= 30 ? bestMatch : null,
          pickupPreview,
          vOriginText,
          vCoords,
        };
      })
      .sort((a, b) => (b.bestMatch?.match.score || 0) - (a.bestMatch?.match.score || 0));
  }, [
    isViajanteLogueado,
    activeAutoCountForShare,
    visibleSolicitudes,
    myViajesProgramados,
    taxis,
    viajanteOrigenOverride,
    userLocation,
    vpOrigen,
    currentUserName,
  ]);

  // Viajes compartidos ya vinculados por este Viajante (como co-viajante B)
  const myLinkedSharedRides = useMemo(() => {
    if (!isViajanteLogueado) return [];
    return visibleSolicitudes.filter(
      (sol) =>
        Boolean(sol.viajeCompartido) &&
        doesSolicitudBelongToMeAsViajante(sol) &&
        !(sol.esEntreViajantes && doesSolicitudBelongToMeAsPassenger(sol))
    );
  }, [isViajanteLogueado, visibleSolicitudes, currentUserId, currentUserName]);

  // Viajes compartidos Viajante <-> Viajante donde el usuario actual es el Viajante titular (pasajeroId)
  const myViajanteTitularSolicitudes = useMemo(() => {
    if (!isViajanteLogueado) return [];
    return visibleSolicitudes.filter(
      (sol) =>
        Boolean(sol.viajeCompartido) &&
        Boolean(sol.esEntreViajantes) &&
        doesSolicitudBelongToMeAsPassenger(sol)
    );
  }, [isViajanteLogueado, visibleSolicitudes, currentUserId, currentUserName]);

  // Propuestas entrantes de otros Viajantes pendientes de aceptación mutua
  const incomingViajanteProposals = useMemo(() => {
    if (!isViajanteLogueado) return [];
    return myViajesProgramados.filter(
      (vp) =>
        vp.estado === 'activo' &&
        vp.propuestaEstado === 'pendiente' &&
        Boolean(vp.propuestaViajanteNombre)
    );
  }, [isViajanteLogueado, myViajesProgramados]);

  // Viajes programados activos de OTROS Viajantes compatibles por destino GPS / empresa laboral
  const peerViajanteCompatibles = useMemo(() => {
    if (!isViajanteLogueado) return [];
    const cleanMyName = (currentUserName || '').trim().toLowerCase();
    const myActiveVps = myViajesProgramados.filter(
      (v) => v.estado === 'activo' && v.viajeCompartido !== false
    );

    const formSyntheticVp: ViajeProgramadoFirestore | null =
      vpViajeCompartido && vpDestino.trim().length >= 3
        ? {
            id: 'form-preview-vp',
            viajanteId: currentUserId || 'usr-preview',
            viajanteNombre: vpNombre.trim() || currentUserName || 'Viajante',
            origen: vpOrigen.trim() || userLocation?.address || 'Campana Centro',
            destino: vpDestino.trim(),
            origenCoords: userLocation
              ? { lat: userLocation.lat, lng: userLocation.lng }
              : inferCoordsFromLocationText(vpOrigen),
            destinoCoords: inferCoordsFromLocationText(vpDestino),
            fecha: vpFecha,
            hora: vpHora,
            diaSemana: getSpanishDayOfWeek(vpFecha),
            publicadoSegundoPlano: true,
            viajeCompartido: true,
            viajeLaboral: vpViajeLaboral || Boolean(vpEmpresaDestino.trim()),
            empresaDestino: vpEmpresaDestino.trim() || null,
            estado: 'activo',
            creadoEn: nowTimestamp,
          }
        : null;

    const myRefs = [...myActiveVps, ...(formSyntheticVp ? [formSyntheticVp] : [])];
    if (myRefs.length === 0) return [];

    return viajesProgramados
      .filter((peer) => {
        if (peer.estado !== 'activo') return false;
        if (peer.viajeCompartido === false || peer.publicadoSegundoPlano === false) return false;
        if (isViajeProgramadoExpired(peer, nowTimestamp)) return false;
        if (currentUserId && peer.viajanteId === currentUserId) return false;
        if (cleanMyName && peer.viajanteNombre.trim().toLowerCase() === cleanMyName) return false;
        if (myViajesProgramados.some((m) => m.id === peer.id)) return false;
        if (
          peer.propuestaEstado === 'pendiente' &&
          peer.propuestaViajanteId &&
          peer.propuestaViajanteId === currentUserId
        ) {
          return true;
        }
        return !peer.propuestaEstado;
      })
      .map((peer) => {
        let bestRef: {
          myVp: ViajeProgramadoFirestore;
          match: ReturnType<typeof computeViajanteToViajanteMatch>;
        } | null = null;
        for (const refVp of myRefs) {
          const match = computeViajanteToViajanteMatch(refVp, peer);
          if (!bestRef || match.score > bestRef.match.score) {
            bestRef = { myVp: refVp, match };
          }
        }
        return {
          peer,
          bestRef,
        };
      })
      .filter(({ bestRef }) => {
        if (!bestRef) return false;
        const { match } = bestRef;
        return (
          match.score >= 42 ||
          (match.distanciaEntreDestinosKm !== null && match.distanciaEntreDestinosKm <= 3.0) ||
          match.mismaEmpresa
        );
      })
      .sort((a, b) => (b.bestRef?.match.score || 0) - (a.bestRef?.match.score || 0));
  }, [
    isViajanteLogueado,
    viajesProgramados,
    myViajesProgramados,
    nowTimestamp,
    currentUserId,
    currentUserName,
    vpViajeCompartido,
    vpDestino,
    vpOrigen,
    vpNombre,
    vpFecha,
    vpHora,
    vpViajeLaboral,
    vpEmpresaDestino,
    userLocation,
  ]);

  // Evaluación del Indicador Testigo de Compatibilidad para Viajes Programados
  const viajanteCompatInfo = useMemo(() => {
    if (!isViajanteLogueado) {
      return evaluateViajanteScheduledCompatibility({
        myViajesProgramados: [],
        allViajesProgramados: [],
        solicitudes: [],
        myLinkedSharedRides: [],
        hasActiveAutoProviders: false,
      });
    }
    return evaluateViajanteScheduledCompatibility({
      myViajesProgramados,
      allViajesProgramados: viajesProgramados.filter(
        (v) => !isViajeProgramadoExpired(v, nowTimestamp)
      ),
      currentUserId,
      currentUserName,
      solicitudes: visibleSolicitudes,
      myLinkedSharedRides: [...myLinkedSharedRides, ...myViajanteTitularSolicitudes],
      hasActiveAutoProviders: activeAutoCountForShare > 0,
      minScore: 30,
    });
  }, [
    isViajanteLogueado,
    myViajesProgramados,
    viajesProgramados,
    nowTimestamp,
    currentUserId,
    currentUserName,
    visibleSolicitudes,
    myLinkedSharedRides,
    myViajanteTitularSolicitudes,
    activeAutoCountForShare,
  ]);

  // Ocultar agenda automáticamente al haber viaje programado para destacar "Tus Viajes Programados"
  useEffect(() => {
    const count = myViajesProgramados.length;
    if (count > 0 && prevViajesProgCountRef.current === 0) {
      setIsScheduleFormOpen(false);
    } else if (count === 0 && prevViajesProgCountRef.current > 0) {
      setIsScheduleFormOpen(true);
    }
    prevViajesProgCountRef.current = count;
  }, [myViajesProgramados.length]);

  // Ocultar consola de Taxis & Motos al iniciar un viaje del pasajero (con desplegable para reabrir)
  useEffect(() => {
    const hasRide = !isPrestadorRole && !isViajanteLogueado && myPassengerSolicitudes.length > 0;
    if (hasRide && !prevHasPassengerRideRef.current) {
      setIsPassengerConsoleOpen(false);
      setIsRequestRideOpen(false);
    } else if (!hasRide && prevHasPassengerRideRef.current) {
      setIsPassengerConsoleOpen(true);
    }
    prevHasPassengerRideRef.current = hasRide;
  }, [isPrestadorRole, isViajanteLogueado, myPassengerSolicitudes.length]);

  // Alarma sonora cada 60s (duración 5s) para "SUBIR AL VEHICULO" (Pasajero o Viajante titular tras validar código, y Co-Viajante al asignarse chofer)
  const shouldRingPassengerBoardingAlarm = useMemo(() => {
    if (isPrestadorRole) return false;
    if (isViajanteLogueado) {
      return myViajanteTitularSolicitudes.some(
        (sol) =>
          (sol.estado === 'aceptado' || sol.estado === 'en_camino') &&
          Boolean(sol.codigoValidado) &&
          !sol.pasajeroSubioVehiculo
      );
    }
    return myPassengerSolicitudes.some(
      (sol) =>
        (sol.estado === 'aceptado' || sol.estado === 'en_camino') &&
        Boolean(sol.codigoValidado) &&
        !sol.pasajeroSubioVehiculo
    );
  }, [
    isPrestadorRole,
    isViajanteLogueado,
    myPassengerSolicitudes,
    myViajanteTitularSolicitudes,
  ]);

  const shouldRingViajanteBoardingAlarm = useMemo(() => {
    if (!isViajanteLogueado) return false;
    return myLinkedSharedRides.some(
      (sol) =>
        (sol.estado === 'aceptado' || sol.estado === 'en_camino') &&
        !sol.viajanteSubioVehiculo
    );
  }, [isViajanteLogueado, myLinkedSharedRides]);

  useEffect(() => {
    if (shouldRingPassengerBoardingAlarm || shouldRingViajanteBoardingAlarm) {
      stopViajanteMatchAlarm();
      startBoardingReminderAlarm(5000, 60000);
    } else {
      stopBoardingReminderAlarm();
    }
    return () => {
      stopBoardingReminderAlarm();
    };
  }, [shouldRingPassengerBoardingAlarm, shouldRingViajanteBoardingAlarm]);

  // Viajes completados elegibles para calificar (del pasajero o Viajante en Viaje Compartido, últimas 3 horas)
  const eligibleCompletedRides = useMemo(() => {
    if (isPrestadorRole) return [];
    const cutoff = nowTimestamp - RANKING_WINDOW_MS;
    return solicitudes
      .filter((s) => {
        if (s.estado !== 'completado') return false;
        if (isViajanteLogueado) {
          if (!s.esEntreViajantes && !doesSolicitudBelongToMeAsViajante(s)) {
            return false;
          }
          if (!doesSolicitudBelongToMeAsPassenger(s) && !doesSolicitudBelongToMeAsViajante(s)) {
            return false;
          }
        } else if (!doesSolicitudBelongToMeAsPassenger(s)) {
          return false;
        }
        if (ratedSolicitudIds.includes(s.id)) return false;
        const ts = Number(s.fechaCompletado || s.fechaAceptado || s.fechaSolicitud || 0);
        return !ts || ts >= cutoff;
      })
      .sort(
        (a, b) =>
          Number(b.fechaCompletado || b.fechaAceptado || 0) -
          Number(a.fechaCompletado || a.fechaAceptado || 0)
      );
  }, [
    isPrestadorRole,
    isViajanteLogueado,
    solicitudes,
    ratedSolicitudIds,
    nowTimestamp,
    currentUserId,
    currentUserName,
  ]);

  const formatRemainingTime = (endsAt: number) => {
    const diff = endsAt - Date.now();
    if (diff <= 0) return '0h 0m (Expirado)';
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${mins}m`;
  };

  const getWhatsAppLink = (taxi: TaxiListing) => {
    const svc = resolveTaxiServiceType(taxi);
    const vehicleText =
      svc === 'flete'
        ? `Flete (${taxi.tipoVehiculoFlete || taxi.vehicleModel || 'Flete'})`
        : svc === 'delivery'
        ? 'Delivery'
        : svc === 'moto'
        ? 'Moto Taxi'
        : 'Auto Taxi';
    const text = encodeURIComponent(
      svc === 'flete'
        ? `Hola ${taxi.driverName}! Te contacto por UPPA (${vehicleText}). ¿Tenés disponibilidad para coordinar un flete?`
        : svc === 'delivery'
        ? `Hola ${taxi.driverName}! Te contacto por UPPA (${vehicleText}). ¿Tenés disponibilidad para hacer un delivery / envío?`
        : `Hola ${taxi.driverName}! Te contacto por UPPA (${vehicleText}). ¿Tenés disponibilidad para un viaje?`
    );
    return `https://wa.me/${taxi.whatsapp}?text=${text}`;
  };

  const passengerDetectedCity = useMemo(
    () => resolvePassengerCity(userLocation),
    [userLocation]
  );

  // Todos los prestadores activos del tipo de servicio seleccionado en la Consola Interactiva (con ciudad resuelta)
  const consoleVehicleAllTaxis = useMemo(() => {
    const list = taxis
      .filter((t) => t.endsAt > nowTimestamp && resolveTaxiServiceType(t) === consoleVehicleType)
      .map((t) => {
        const distKm = getExactDistanceKm(refCoords.lat, refCoords.lng, t.lat, t.lng);
        const disp = getTaxiDisponibilidad(t);
        const isDesocupado = disp === 'desocupado';
        const isEnPausa = disp === 'en_pausa';
        const formattedDistance =
          distKm < 1 ? `${Math.round(distKm * 1000)} m` : `${distKm.toFixed(1)} km`;
        const resolvedCiudad = resolveServiceCity({
          ciudad: t.ciudad,
          zone: t.zone,
          lat: t.lat,
          lng: t.lng,
        });
        const isSameCityAsPassenger = Boolean(
          passengerDetectedCity && isSameCity(resolvedCiudad, passengerDetectedCity)
        );
        const avgStats = computeDriverAverageRating(allCalificacionesList, {
          id: t.id,
          userId: t.userId,
          driverId: t.userId,
          driverName: t.driverName,
        });
        return {
          ...t,
          rating: avgStats.count > 0 ? avgStats.average : typeof t.rating === 'number' ? t.rating : 0,
          ratingCount: avgStats.count > 0 ? avgStats.count : t.ratingCount || 0,
          resolvedCiudad,
          isSameCityAsPassenger,
          disponibilidad: disp,
          distanceKm: distKm,
          formattedDistance,
          isDesocupado,
          isEnPausa,
          isClosest: false,
        };
      })
      .sort((a, b) => {
        const rank = (item: { isDesocupado: boolean; isEnPausa: boolean }) =>
          item.isDesocupado ? 0 : item.isEnPausa ? 2 : 1;
        const diff = rank(a) - rank(b);
        if (diff !== 0) return diff;
        if (a.isSameCityAsPassenger !== b.isSameCityAsPassenger) {
          return a.isSameCityAsPassenger ? -1 : 1;
        }
        return a.distanceKm - b.distanceKm;
      });

    return list;
  }, [taxis, consoleVehicleType, nowTimestamp, refCoords, disponibilidadMap, solicitudes, passengerDetectedCity, allCalificacionesList]);

  const availableCitiesForConsole = useMemo(() => {
    const map = new Map<
      string,
      { city: string; count: number; availableCount: number; isMyCity: boolean }
    >();
    consoleVehicleAllTaxis.forEach((item) => {
      const key = item.resolvedCiudad.trim();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (item.isDesocupado) existing.availableCount += 1;
      } else {
        map.set(key, {
          city: key,
          count: 1,
          availableCount: item.isDesocupado ? 1 : 0,
          isMyCity: item.isSameCityAsPassenger,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => {
      if (a.isMyCity !== b.isMyCity) return a.isMyCity ? -1 : 1;
      if (b.count !== a.count) return b.count - a.count;
      return a.city.localeCompare(b.city, 'es');
    });
  }, [consoleVehicleAllTaxis]);

  useEffect(() => {
    if (
      selectedCityFilter !== 'all' &&
      !availableCitiesForConsole.some((c) => isSameCity(c.city, selectedCityFilter))
    ) {
      setSelectedCityFilter('all');
      setFeaturedIndex(0);
    }
  }, [selectedCityFilter, availableCitiesForConsole]);

  // Prestadores filtrados por ciudad seleccionada (si aplica)
  const consoleMatchingTaxis = useMemo(() => {
    const filtered =
      selectedCityFilter === 'all'
        ? consoleVehicleAllTaxis
        : consoleVehicleAllTaxis.filter((item) => isSameCity(item.resolvedCiudad, selectedCityFilter));

    const list = filtered.map((item) => ({ ...item, isClosest: false }));
    const firstDesocupado = list.find((item) => item.isDesocupado);
    if (firstDesocupado) {
      firstDesocupado.isClosest = true;
    }

    return list;
  }, [consoleVehicleAllTaxis, selectedCityFilter]);

  const safeFeaturedIndex =
    consoleMatchingTaxis.length > 0 ? featuredIndex % consoleMatchingTaxis.length : 0;

  // Ficha destacada del prestador en la Consola Interactiva (Auto Taxi / Moto Taxi / Delivery / Flete)
  const activeDriverFeatured = useMemo(() => {
    if (consoleMatchingTaxis.length > 0) {
      const match = consoleMatchingTaxis[safeFeaturedIndex] || consoleMatchingTaxis[0];
      const normalizedType = normalizeVehicleType(match.vehicleType);
      const resolvedService = resolveTaxiServiceType(match);
      const isFlete = resolvedService === 'flete';
      const isDelivery = resolvedService === 'delivery';
      const safetyIndex =
        typeof match.indiceSeguridad === 'number'
          ? match.indiceSeguridad
          : calculateDriverSafetyIndex({
              vehicleType: normalizedType,
              serviceType: resolvedService,
              esFlete: isFlete,
              tipoVehiculoFlete: match.tipoVehiculoFlete,
              tiposCargaFlete: match.tiposCargaFlete,
              serviciosAdicionalesFlete: match.serviciosAdicionalesFlete,
              patente: match.patente || match.plate,
              empresaAseguradora: match.empresaAseguradora,
              numeroPoliza: match.numeroPoliza,
              asientos: match.asientos,
              aireAcondicionado: match.aireAcondicionado,
              baul: match.baul,
              aceptaMascotas: match.aceptaMascotas,
              cascoExtra: match.cascoExtra,
              bolsoDelivery: match.bolsoDelivery,
              whatsapp: match.whatsapp,
            }).percentage;

      return {
        rawTaxi: match,
        id: match.id,
        userId: match.userId,
        driverName: match.driverName,
        vehicleType: normalizedType,
        serviceType: resolvedService,
        esFlete: isFlete,
        tipoVehiculoFlete: match.tipoVehiculoFlete || '',
        tiposCargaFlete: match.tiposCargaFlete || '',
        serviciosAdicionalesFlete: match.serviciosAdicionalesFlete || '',
        vehicleModel: isFlete
          ? match.tipoVehiculoFlete || match.vehicleModel || 'Flete Habilitado'
          : match.vehicleModel ||
            (isDelivery
              ? 'Delivery Habilitado'
              : normalizedType === 'moto'
              ? 'Moto Taxi Habilitada'
              : 'Auto Taxi Habilitado'),
        plateNumber: match.patente || match.plate || (match as any).plateNumber || 'No declarada',
        empresaAseguradora: match.empresaAseguradora || '',
        numeroPoliza: match.numeroPoliza || '',
        rating: typeof match.rating === 'number' ? match.rating : 0,
        ratingCount: typeof match.ratingCount === 'number' ? match.ratingCount : 0,
        completedRides: match.completedRides || 0,
        whatsapp: match.whatsapp || '',
        avatarUrl: match.avatarUrl,
        ciudad: match.resolvedCiudad,
        isSameCityAsPassenger: match.isSameCityAsPassenger,
        zone: match.zone || match.resolvedCiudad || 'Zárate ↔ Campana',
        endsAt: match.endsAt,
        distanceKm: match.distanceKm,
        formattedDistance: match.formattedDistance,
        isClosest: match.isClosest,
        isDesocupado: match.isDesocupado,
        isEnPausa: match.isEnPausa,
        asientos: match.asientos || (normalizedType === 'auto' && !isFlete ? 4 : 1),
        aireAcondicionado: match.aireAcondicionado !== false,
        baul: match.baul !== false,
        aceptaMascotas: Boolean(match.aceptaMascotas),
        cascoExtra: match.cascoExtra !== false,
        bolsoDelivery: Boolean(match.bolsoDelivery || isDelivery),
        safetyIndex,
        disponibilidad: match.disponibilidad,
      };
    }
    return null;
  }, [consoleMatchingTaxis, safeFeaturedIndex]);

  const isLoggedDriverMotoDelivery = useMemo(
    () =>
      Boolean(
        isPrestadorLogueado &&
          myActiveDriverCards.some((t) => resolveTaxiServiceType(t) === 'delivery')
      ),
    [isPrestadorLogueado, myActiveDriverCards]
  );

  const myMatchingFeaturedIdx = useMemo(() => {
    if (!isPrestadorLogueado) return -1;
    return consoleMatchingTaxis.findIndex((t) => isDriverCardOwnedByMe(t));
  }, [isPrestadorLogueado, consoleMatchingTaxis, currentUserId, currentUserName, currentUserPhone]);

  const myActiveDriverSignature = myActiveDriverCards[0]
    ? `${myActiveDriverCards[0].id}:${resolveTaxiServiceType(myActiveDriverCards[0])}`
    : '';

  useEffect(() => {
    if (isPrestadorLogueado && myMatchingFeaturedIdx >= 0) {
      setFeaturedIndex(myMatchingFeaturedIdx);
    }
  }, [isPrestadorLogueado, consoleVehicleType, myActiveDriverSignature]);

  useEffect(() => {
    if (isPrestadorLogueado && myActiveDriverCards.length > 0) {
      setConsoleVehicleType(resolveTaxiServiceType(myActiveDriverCards[0]));
    }
  }, [isPrestadorLogueado, myActiveDriverSignature]);

  const doesSolicitudMatchDriver = (
    sol: SolicitudTransporteFirestore,
    driverId?: string,
    driverName?: string
  ) => {
    const cleanDriverName = (driverName || '').trim().toLowerCase();
    const cleanSolChoferName = (sol.choferNombre || '').trim().toLowerCase();
    return Boolean(
      (driverId && sol.choferId && sol.choferId === driverId) ||
        (cleanDriverName && cleanSolChoferName && cleanSolChoferName === cleanDriverName)
    );
  };

  const getDriverTripAccess = (
    driverId: string | undefined,
    driverName: string | undefined,
    dispState: DriverDisponibilidadEstado,
    isDirectService: boolean = false
  ) => {
    const activeRide = solicitudes.find(
      (s) =>
        (s.estado === 'aceptado' || s.estado === 'en_camino') &&
        doesSolicitudMatchDriver(s, driverId, driverName)
    );
    const isBusy = dispState === 'ocupado' || Boolean(activeRide);
    const isPaused = !isBusy && dispState === 'en_pausa';
    const isViewerActivePassenger = Boolean(
      activeRide &&
        (doesSolicitudBelongToMeAsPassenger(activeRide) || doesSolicitudBelongToMeAsViajante(activeRide))
    );
    const isViewerOwnCard = Boolean(
      (driverId && currentUserId && driverId === currentUserId) ||
        (driverName &&
          currentUserName &&
          driverName.trim().toLowerCase() === currentUserName.trim().toLowerCase())
    );

    const cutoff = nowTimestamp - RANKING_WINDOW_MS;
    const eligibleCompletedRide =
      solicitudes
        .filter((s) => {
          if (s.estado !== 'completado') return false;
          if (!doesSolicitudMatchDriver(s, driverId, driverName)) return false;
          if (!doesSolicitudBelongToMeAsPassenger(s) && !doesSolicitudBelongToMeAsViajante(s)) {
            return false;
          }
          if (ratedSolicitudIds.includes(s.id)) return false;
          const ts = Number(s.fechaCompletado || s.fechaAceptado || s.fechaSolicitud || 0);
          return !ts || ts >= cutoff;
        })
        .sort(
          (a, b) =>
            Number(b.fechaCompletado || b.fechaAceptado || b.fechaSolicitud || 0) -
            Number(a.fechaCompletado || a.fechaAceptado || a.fechaSolicitud || 0)
        )[0] || null;

    const canRateDelivery = Boolean(
      isDirectService && !isViewerOwnCard && !isDriverAlreadyRatedByMe(driverId, driverName)
    );
    const canRate = Boolean((eligibleCompletedRide && !isBusy && !isViewerOwnCard) || canRateDelivery);
    const isWhatsAppLocked = Boolean(
      (isBusy && !isViewerActivePassenger && !isViewerOwnCard) ||
        (isPaused && !isViewerOwnCard)
    );

    return {
      isBusy,
      isPaused,
      activeRide,
      isViewerActivePassenger,
      isViewerOwnCard,
      eligibleCompletedRide,
      canRateDelivery,
      canRate,
      isWhatsAppLocked,
    };
  };

  const dynamicEtaMin = useMemo(() => {
    if (consoleMatchingTaxis.length > 0) {
      const target = consoleMatchingTaxis[safeFeaturedIndex] || consoleMatchingTaxis[0];
      return Math.max(2, Math.round((target.distanceKm || 1.2) * 2.5));
    }
    return 3;
  }, [consoleMatchingTaxis, safeFeaturedIndex]);

  const chatWhatsAppUrl = useMemo(() => {
    if (!activeDriverFeatured?.whatsapp) {
      return null;
    }
    const clean = activeDriverFeatured.whatsapp.replace(/\D/g, '');
    const phone = clean.startsWith('54') ? clean : `549${clean}`;
    const svc = activeDriverFeatured.serviceType;
    const text = encodeURIComponent(
      svc === 'flete'
        ? `Hola ${activeDriverFeatured.driverName}! Te contacto por UPPA (Flete - ${activeDriverFeatured.tipoVehiculoFlete || activeDriverFeatured.vehicleModel}). ¿Tenés disponibilidad para coordinar un flete?`
        : svc === 'delivery'
        ? `Hola ${activeDriverFeatured.driverName}! Te contacto por UPPA (Delivery). ¿Tenés disponibilidad para hacer un delivery / envío?`
        : svc === 'moto'
        ? `Hola ${activeDriverFeatured.driverName}! Te contacto por UPPA (Moto Taxi). ¿Tenés disponibilidad para realizar un viaje?`
        : `Hola ${activeDriverFeatured.driverName}! Te contacto por UPPA (Auto Taxi). ¿Tenés disponibilidad para realizar un viaje?`
    );
    return `https://wa.me/${phone}?text=${text}`;
  }, [activeDriverFeatured]);

  const buildStatsForService = (svc: PrestadorServiceType) => {
    const active = taxis.filter(
      (t) => t.endsAt > nowTimestamp && resolveTaxiServiceType(t) === svc
    );
    const dispList = active.map((t) => getTaxiDisponibilidad(t));
    const available = dispList.filter((d) => d === 'desocupado').length;
    const paused = dispList.filter((d) => d === 'en_pausa').length;
    const busy = dispList.filter((d) => d === 'ocupado').length;
    return { total: active.length, available, busy, paused };
  };

  const autoTaxisStats = useMemo(
    () => buildStatsForService('auto'),
    [taxis, nowTimestamp, disponibilidadMap, solicitudes]
  );

  const motoTaxisStats = useMemo(
    () => buildStatsForService('moto'),
    [taxis, nowTimestamp, disponibilidadMap, solicitudes]
  );

  const deliveryStats = useMemo(
    () => buildStatsForService('delivery'),
    [taxis, nowTimestamp, disponibilidadMap, solicitudes]
  );

  const fleteStats = useMemo(
    () => buildStatsForService('flete'),
    [taxis, nowTimestamp, disponibilidadMap, solicitudes]
  );

  const autoCount = autoTaxisStats.total;
  const motoCount = motoTaxisStats.total;
  const motoDeliveryCount = deliveryStats.total;
  const fleteCount = fleteStats.total;

  const handleToggleMyDisponibilidad = async (
    forceNext?: DriverDisponibilidadEstado,
    targetSolicitudId?: string,
    isAnnulment: boolean = false
  ) => {
    const nextDisp: DriverDisponibilidadEstado =
      forceNext || (isLoggedDriverOcupado || isLoggedDriverEnPausa ? 'desocupado' : 'ocupado');

    const targetSol =
      (targetSolicitudId ? solicitudes.find((s) => s.id === targetSolicitudId) : null) ||
      myAcceptedSolicitud;

    if (nextDisp === 'en_pausa' && myAcceptedSolicitud) {
      showActionError(
        'Tenés un viaje activo en curso. Finalizalo primero para poder ponerte EN PAUSA.'
      );
      return;
    }

    if (nextDisp === 'desocupado' && !targetSolicitudId && myAcceptedSolicitud) {
      showActionError(
        'Estás OCUPADO con un viaje activo. Usá el botón "FINALIZAR VIAJE" al concluir y pasarás automáticamente a DISPONIBLE.'
      );
      return;
    }

    if (
      nextDisp === 'desocupado' &&
      !isAnnulment &&
      targetSol &&
      !targetSol.codigoValidado
    ) {
      showActionError(
        'Primero ingresá y validá el código del pasajero antes de finalizar y pasar a disponible (o anulá el viaje si no coincide).'
      );
      return;
    }

    if (
      nextDisp === 'desocupado' &&
      !isAnnulment &&
      targetSol &&
      targetSol.viajeCompartido &&
      targetSol.viajanteId &&
      (!targetSol.viajanteSubioVehiculo ||
        (targetSol.esEntreViajantes && !targetSol.pasajeroSubioVehiculo))
    ) {
      showActionError(
        targetSol.esEntreViajantes
          ? 'Viaje Compartido Programado: ambos Viajantes deben presionar "SUBIR AL VEHICULO" para finalizar el viaje.'
          : 'Viaje Compartido Programado: primero el Viajante debe presionar "SUBIR AL VEHICULO" para cumplir el ítem "Viaje Compartido" y avanzar.'
      );
      return;
    }

    const keys = Array.from(
      new Set(
        [
          currentUserId,
          currentUserName,
          currentUserName?.toLowerCase()?.trim(),
          currentUserPhone,
          targetSol?.choferId,
          targetSol?.choferNombre,
          targetSol?.choferTelefono,
          ...myActiveDriverCards.flatMap((t) => [t.id, t.userId, t.driverName, t.whatsapp]),
        ].filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      )
    );

    const driverVehicleType: 'auto' | 'moto' = loggedDriverVehicleType;

    let didFinalizeActiveRide = false;

    if (nextDisp === 'desocupado') {
      const finishedSolId = targetSolicitudId || myAcceptedSolicitud?.id;
      if (finishedSolId) {
        didFinalizeActiveRide = true;
        setSolicitudes((prev) =>
          prev.map((s) => {
            if (
              (s.estado === 'aceptado' || s.estado === 'en_camino') &&
              ((finishedSolId && s.id === finishedSolId) || (!finishedSolId && doesSolicitudMatchMeAsDriver(s)))
            ) {
              return { ...s, estado: 'completado', fechaCompletado: Date.now() };
            }
            return s;
          })
        );
        try {
          await finalizarViajeDeChofer(
            currentUserId,
            currentUserName,
            finishedSolId,
            keys
          );
        } catch {}
      }
      await anunciarVehiculoDesocupado(currentUserId, currentUserName, driverVehicleType);
      if (targetSol?.id) {
        setCodeInputs((prev) => {
          const next = { ...prev };
          delete next[targetSol.id];
          return next;
        });
        setCodeErrors((prev) => {
          const next = { ...prev };
          delete next[targetSol.id];
          return next;
        });
        setCodeSuccesses((prev) => {
          const next = { ...prev };
          delete next[targetSol.id];
          return next;
        });
      }
    }

    keys.forEach((k) => setDriverDisponibilidad(k, nextDisp));
    await syncDriverDisponibilidadToFirestore(keys, nextDisp).catch(() => {});
    setDisponibilidadMap((prev) => {
      const next = { ...prev };
      keys.forEach((k) => {
        next[k] = nextDisp;
      });
      return next;
    });

    setRideSuccessNotice(
      nextDisp === 'en_pausa'
        ? 'Estado: EN PAUSA (visible en Mapa y Taxis & Motos para toda la comunidad). Tocá CONDUCTOR EN LÍNEA cuando quieras volver a DISPONIBLE.'
        : nextDisp === 'desocupado'
        ? didFinalizeActiveRide
          ? '¡Viaje finalizado! Pasaste automáticamente a DISPONIBLE en todas las secciones.'
          : 'CONDUCTOR EN LÍNEA activado: Estado DISPONIBLE en todas las secciones.'
        : 'Estado cambiado a OCUPADO (sincronizado en todas las secciones).'
    );
    setTimeout(() => setRideSuccessNotice(null), 5000);
  };

  const handleCreateRideRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasajeroProfile) {
      showActionError(
        'Para pedir transporte alternativo tu perfil debe estar en "Pasajero". Cambiá tu rol desde tu perfil.'
      );
      onRequirePasajeroRole?.();
      return;
    }
    if (!reqOrigin.trim() || !reqDestination.trim() || isSubmittingRide) return;
    if (reqNombre.trim().length < 2) {
      showActionError('Ingresá tu nombre completo para mayor seguridad del viaje.');
      return;
    }
    if (!isValidDni(reqDni)) {
      showActionError('Ingresá un DNI válido (7 a 9 dígitos). Solo se mostrará al aceptar el viaje.');
      return;
    }
    if (!aceptaPoliticasRide) {
      showActionError('Debés aceptar la Política & Descargo para emitir el pedido.');
      return;
    }

    setIsSubmittingRide(true);
    const effectiveViajeCompartido =
      reqType === 'auto' && activeAutoCountForShare > 0 && reqViajeCompartido;
    try {
      let resolvedCoords =
        userLocation && !userLocation.isSimulated
          ? { lat: userLocation.lat, lng: userLocation.lng }
          : undefined;
      if (
        !resolvedCoords ||
        !isWithinTacticalGpsMargin(userLocation?.accuracy)
      ) {
        const fix = await captureMostPreciseGpsReading({
          fallbackLat: userLocation?.lat ?? 0,
          fallbackLng: userLocation?.lng ?? 0,
          fallbackAccuracy: userLocation?.accuracy ?? 999,
          maxDurationMs: 1800,
          targetSamples: 5,
        });
        if (fix.usedRealGps && fix.lat !== 0 && fix.lng !== 0) {
          resolvedCoords = { lat: fix.lat, lng: fix.lng };
        }
      }

      await crearSolicitudTransporte({
        pasajeroId: currentUserId,
        nombrePasajero: reqNombre.trim(),
        pasajeroDni: normalizeDni(reqDni),
        telefonoPasajero: reqPhone.trim() || currentUserPhone || '',
        pasajeroSosTelefono: reqSosPhone.trim() || undefined,
        origen: reqOrigin.trim(),
        destino: reqDestination.trim(),
        tipoVehiculoRequerido: reqType,
        origenCoords: resolvedCoords,
        viajeCompartido: effectiveViajeCompartido,
        viajeCompartidoFecha: getTodayIsoDate(),
        viajeCompartidoHora: getCurrentHHmm(),
        matchedViajeProgramadoId:
          effectiveViajeCompartido && reqBackgroundMatch ? reqBackgroundMatch.vp.id : null,
        matchedViajeProgramadoScore:
          effectiveViajeCompartido && reqBackgroundMatch ? reqBackgroundMatch.match.score : null,
      });
      setIsRequestRideOpen(false);
      setAceptaPoliticasRide(false);
      setReqDni('');
      setReqSosPhone('');
      setReqViajeCompartido(false);
      setRideSuccessNotice(
        effectiveViajeCompartido
          ? '¡Búsqueda de Viaje Compartido iniciada (12 min)! Esperando a un Viajante; si no acepta, podés anular la búsqueda y pedir Auto Taxi directo.'
          : '¡Pedido de transporte emitido! Solo los choferes disponibles reciben tu solicitud.'
      );
      setTimeout(() => setRideSuccessNotice(null), 5000);
    } catch (e: any) {
      showActionError('Error al solicitar transporte: ' + (e.message || 'Intentá nuevamente'));
    } finally {
      setIsSubmittingRide(false);
    }
  };

  const handleCreateViajeProgramado = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isViajanteLogueado) return;
    if (vpNombre.trim().length < 2) {
      showActionError('Ingresá tu nombre completo como Viajante.');
      return;
    }
    if (!isValidDni(vpDni)) {
      showActionError('Ingresá un DNI válido (7 a 9 dígitos). Solo será visible cuando el viaje compartido sea aceptado.');
      return;
    }
    if (!vpFecha || !vpHora || vpOrigen.trim().length < 3 || !vpDestino.trim()) {
      showActionError('Completá fecha, hora, dirección donde esperás el transporte y destino.');
      return;
    }
    if (!vpAceptaPoliticas) {
      showActionError('Debés leer y aceptar obligatoriamente la Política & Descargo para guardar tu viaje.');
      return;
    }
    setIsSavingViajeProg(true);
    try {
      let resolvedViajanteCoords =
        userLocation && !userLocation.isSimulated
          ? { lat: userLocation.lat, lng: userLocation.lng }
          : null;
      if (!resolvedViajanteCoords || !isWithinTacticalGpsMargin(userLocation?.accuracy)) {
        const fix = await captureMostPreciseGpsReading({
          fallbackLat: userLocation?.lat ?? 0,
          fallbackLng: userLocation?.lng ?? 0,
          fallbackAccuracy: userLocation?.accuracy ?? 999,
          maxDurationMs: 1800,
          targetSamples: 5,
        });
        if (fix.usedRealGps && fix.lat !== 0 && fix.lng !== 0) {
          resolvedViajanteCoords = { lat: fix.lat, lng: fix.lng };
        }
      }

      await crearViajeProgramado({
        viajanteId: currentUserId,
        viajanteNombre: vpNombre.trim(),
        viajanteDni: normalizeDni(vpDni),
        viajanteTelefono: vpPhone.trim() || currentUserPhone || '',
        viajanteSosTelefono: vpSosPhone.trim() || undefined,
        direccionEspera: vpOrigen.trim(),
        origen: vpOrigen.trim(),
        destino: vpDestino.trim(),
        origenCoords: resolvedViajanteCoords,
        fecha: vpFecha,
        hora: vpHora,
        publicadoSegundoPlano: vpViajeCompartido && vpPublicarSegundoPlano,
        viajeCompartido: vpViajeCompartido,
        viajeLaboral: vpViajeLaboral || Boolean(vpEmpresaDestino.trim()),
        empresaDestino: vpEmpresaDestino.trim() || undefined,
        notas: vpNotas.trim(),
      });
      setVpDestino('');
      setVpNotas('');
      setVpSosPhone('');
      setVpViajeLaboral(false);
      setVpEmpresaDestino('');
      setVpAceptaPoliticas(false);
      setIsScheduleFormOpen(false);
      playMicroSound('payment_done');
      setRideSuccessNotice(
        vpViajeCompartido
          ? '¡Viaje programado guardado con Viaje Compartido activo! Se detectará compatibilidad por destino GPS con otros Viajantes y Pasajeros.'
          : 'Viaje programado guardado en tu agenda privada.'
      );
      setTimeout(() => setRideSuccessNotice(null), 5500);
    } catch (err: any) {
      showActionError('Error al guardar viaje programado: ' + (err.message || 'Intentá nuevamente'));
    } finally {
      setIsSavingViajeProg(false);
    }
  };

  const handleProposePeerViaje = async (
    peerVp: ViajeProgramadoFirestore,
    myMatchingVp: ViajeProgramadoFirestore | null,
    matchScore: number,
    distDestKm: number | null
  ) => {
    if (!isViajanteLogueado || proposingVpId) return;
    const resolvedNombre = (
      peerLinkNombreMap[peerVp.id] ??
      myMatchingVp?.viajanteNombre ??
      vpNombre ??
      currentUserName
    ).trim();
    const resolvedDni = normalizeDni(
      peerLinkDniMap[peerVp.id] ??
        myMatchingVp?.viajanteDni ??
        vpDni ??
        myViajesProgramados.find((v) => Boolean(v.viajanteDni))?.viajanteDni
    );
    const resolvedOrigin = (
      peerLinkOrigenMap[peerVp.id] ??
      myMatchingVp?.direccionEspera ??
      myMatchingVp?.origen ??
      vpOrigen ??
      userLocation?.address ??
      'Campana Centro'
    ).trim();
    const resolvedSos = (
      peerLinkSosMap[peerVp.id] ??
      myMatchingVp?.viajanteSosTelefono ??
      vpSosPhone
    ).trim();

    if (resolvedNombre.length < 2) {
      showActionError('Ingresá tu nombre completo para proponer el Viaje Compartido.');
      return;
    }
    if (!isValidDni(resolvedDni)) {
      showActionError('Ingresá tu DNI válido (7 a 9 dígitos). Será privado hasta que ambos acepten.');
      return;
    }
    if (resolvedOrigin.length < 3) {
      showActionError('Indicá dónde esperás el Auto Taxi.');
      return;
    }
    if (!peerLinkAceptaMap[peerVp.id]) {
      showActionError('Debés aceptar obligatoriamente la Política & Descargo para enviar la propuesta.');
      return;
    }

    setProposingVpId(peerVp.id);
    try {
      await proponerViajeEntreViajantes({
        targetViajeProgramadoId: peerVp.id,
        proponenteId: currentUserId,
        proponenteNombre: resolvedNombre,
        proponenteDni: resolvedDni,
        proponenteTelefono: vpPhone.trim() || currentUserPhone || '',
        proponenteSosTelefono: resolvedSos || undefined,
        proponenteOrigen: resolvedOrigin,
        proponenteDestino: myMatchingVp?.destino || vpDestino.trim() || peerVp.destino,
        proponenteCoords: userLocation
          ? { lat: userLocation.lat, lng: userLocation.lng }
          : myMatchingVp?.origenCoords || inferCoordsFromLocationText(resolvedOrigin),
        proponenteDestCoords:
          myMatchingVp?.destinoCoords || inferCoordsFromLocationText(vpDestino || peerVp.destino),
        proponenteVpId:
          myMatchingVp && myMatchingVp.id !== 'form-preview-vp' ? myMatchingVp.id : null,
        proponenteViajeLaboral: Boolean(
          myMatchingVp?.viajeLaboral || vpViajeLaboral || vpEmpresaDestino.trim()
        ),
        proponenteEmpresaDestino:
          myMatchingVp?.empresaDestino || vpEmpresaDestino.trim() || null,
        matchScore,
        distanciaDestinoKm: distDestKm,
      });
      setPeerLinkAceptaMap((prev) => ({ ...prev, [peerVp.id]: false }));
      playMicroSound('ride_accepted');
      setRideSuccessNotice(
        `¡Propuesta enviada a ${peerVp.viajanteNombre}! Cuando acepte, el viaje se publicará automáticamente solo para Auto Taxi.`
      );
      setTimeout(() => setRideSuccessNotice(null), 6500);
    } catch (err: any) {
      showActionError('Error al proponer Viaje Compartido: ' + (err.message || ''));
    } finally {
      setProposingVpId(null);
    }
  };

  const handleAcceptPeerProposal = async (vp: ViajeProgramadoFirestore) => {
    if (!isViajanteLogueado || acceptingProposalVpId) return;
    if (!proposalAceptaPoliticasMap[vp.id]) {
      showActionError('Debés aceptar obligatoriamente la Política & Descargo para publicar el Auto Taxi.');
      return;
    }
    if (activeAutoCountForShare === 0) {
      showActionError(
        'Se requiere al menos 1 prestador de Auto Taxi activo para publicar el Viaje Compartido (Moto Taxi no habilitado).'
      );
      return;
    }
    setAcceptingProposalVpId(vp.id);
    try {
      await aceptarYPublicarViajeEntreViajantes({ viajeId: vp.id });
      setProposalAceptaPoliticasMap((prev) => ({ ...prev, [vp.id]: false }));
      playMicroSound('payment_done');
      setRideSuccessNotice(
        '🚕 ¡Acuerdo confirmado! El Viaje Compartido quedó publicado automáticamente solo para prestadores con Auto Taxi.'
      );
      setTimeout(() => setRideSuccessNotice(null), 6500);
    } catch (err: any) {
      showActionError('Error al publicar viaje compartido: ' + (err.message || ''));
    } finally {
      setAcceptingProposalVpId(null);
    }
  };

  const handleRejectPeerProposal = async (vpId: string) => {
    try {
      await rechazarPropuestaViajeEntreViajantes(vpId);
      setRideSuccessNotice('Propuesta descartada. Tu viaje sigue buscando compatibilidad.');
      setTimeout(() => setRideSuccessNotice(null), 4000);
    } catch (err: any) {
      showActionError('No se pudo rechazar la propuesta: ' + (err.message || ''));
    }
  };

  const handleLinkSharedRide = async (
    sol: SolicitudTransporteFirestore,
    viajanteOrigen: string,
    viajanteCoords: { lat: number; lng: number } | null,
    viajeProgramadoId?: string | null,
    overrideNombre?: string,
    overrideDni?: string,
    overrideSosPhone?: string
  ) => {
    if (!isViajanteLogueado || linkingSolicitudId) return;
    if (sol.tipoVehiculoRequerido !== 'auto') {
      showActionError('El Viaje Compartido solo está disponible para pedidos de Auto Taxi.');
      return;
    }
    if (activeAutoCountForShare === 0) {
      showActionError(
        'Para vincular un Viaje Compartido se requiere al menos 1 prestador de Auto Taxi activo.'
      );
      return;
    }
    const resolvedNombre = (overrideNombre || vpNombre || currentUserName || '').trim();
    const resolvedDni = normalizeDni(
      overrideDni ||
        vpDni ||
        myViajesProgramados.find((v) => v.id === viajeProgramadoId)?.viajanteDni ||
        myViajesProgramados.find((v) => Boolean(v.viajanteDni))?.viajanteDni
    );
    if (resolvedNombre.length < 2) {
      showActionError('Ingresá tu nombre completo para aceptar el Viaje Compartido.');
      return;
    }
    if (!isValidDni(resolvedDni)) {
      showActionError('Ingresá tu DNI (7 a 9 dígitos) para aceptar el Viaje Compartido. Solo los participantes lo verán al aceptarse el viaje.');
      return;
    }
    if (!viajanteLinkAceptaMap[sol.id]) {
      showActionError('Debés aceptar obligatoriamente la Política & Descargo antes de vincular el Viaje Compartido.');
      return;
    }
    setLinkingSolicitudId(sol.id);
    try {
      const matchedDriverObj =
        taxis.find(
          (t) =>
            (sol.choferId && (t.userId === sol.choferId || t.id === sol.choferId)) ||
            (sol.choferNombre &&
              t.driverName.trim().toLowerCase() === sol.choferNombre.trim().toLowerCase())
        ) || null;
      const updated = await vincularViajeCompartido({
        solicitudId: sol.id,
        viajanteId: currentUserId,
        viajanteNombre: resolvedNombre,
        viajanteDni: resolvedDni,
        viajanteTelefono: vpPhone.trim() || currentUserPhone || '',
        viajanteSosTelefono: (overrideSosPhone ?? vpSosPhone).trim(),
        viajanteOrigen: viajanteOrigen || vpOrigen || userLocation?.address || 'Campana Centro',
        viajanteDestino: sol.destino,
        viajanteCoords,
        viajeProgramadoId: viajeProgramadoId || null,
        driverCoords: matchedDriverObj
          ? { lat: matchedDriverObj.lat, lng: matchedDriverObj.lng }
          : null,
      });
      if (!updated) {
        showActionError('No se pudo vincular el Viaje Compartido (puede que ya haya sido tomado).');
        return;
      }
      setViajanteLinkAceptaMap((prev) => ({ ...prev, [sol.id]: false }));
      setViajanteLinkSosMap((prev) => {
        const next = { ...prev };
        delete next[sol.id];
        return next;
      });
      playMicroSound('ride_accepted');
      const firstPickupName =
        updated.ordenRecogidaSugerido === 'viajante_primero'
          ? updated.viajanteNombre || resolvedNombre
          : updated.nombrePasajero;
      setRideSuccessNotice(
        `¡Viaje Compartido vinculado! Orden eficiente sugerido: 1° Ir a buscar a ${firstPickupName}.`
      );
      setTimeout(() => setRideSuccessNotice(null), 6500);
    } catch (err: any) {
      showActionError('Error al vincular viaje compartido: ' + (err.message || ''));
    } finally {
      setLinkingSolicitudId(null);
    }
  };

  const handleViajanteBoardVehicle = async (sol: SolicitudTransporteFirestore) => {
    if (!isViajanteLogueado || boardingSolicitudId) return;
    stopBoardingReminderAlarm();
    setBoardingSolicitudId(sol.id);
    try {
      const updated = await registrarViajanteSubioVehiculo(sol.id, currentUserId);
      if (!updated) {
        showActionError('No se pudo confirmar tu subida al vehículo.');
        return;
      }
      playMicroSound('step_progress');
      setRideSuccessNotice(
        '¡Subida confirmada! Se cumplió el ítem "Viaje Compartido" y el viaje avanza al siguiente paso.'
      );
      setTimeout(() => setRideSuccessNotice(null), 5500);
    } catch (err: any) {
      showActionError('Error al confirmar subida al vehículo: ' + (err.message || ''));
    } finally {
      setBoardingSolicitudId(null);
    }
  };

  const handlePassengerBoardVehicle = async (sol: SolicitudTransporteFirestore) => {
    const isTitularViajante =
      isViajanteLogueado &&
      Boolean(sol.esEntreViajantes) &&
      doesSolicitudBelongToMeAsPassenger(sol);
    if (isPrestadorRole || (isViajanteLogueado && !isTitularViajante) || passengerBoardingSolicitudId) {
      return;
    }
    stopBoardingReminderAlarm();
    setPassengerBoardingSolicitudId(sol.id);
    try {
      const updated = await registrarPasajeroSubioVehiculo(sol.id, currentUserId);
      if (!updated) {
        showActionError('No se pudo confirmar tu subida al vehículo.');
        return;
      }
      setSolicitudes((prev) =>
        prev.map((item) =>
          item.id === sol.id
            ? {
                ...item,
                pasajeroSubioVehiculo: true,
                pasajeroSubioVehiculoEn: Date.now(),
              }
            : item
        )
      );
      playMicroSound('step_progress');
      setRideSuccessNotice(
        sol.viajeCompartido && sol.viajanteId
          ? '¡Subiste al vehículo! El prestador ya tiene habilitado el botón "Ir a buscar al viajante".'
          : '¡Subida al vehículo confirmada! Que tengas un excelente viaje.'
      );
      setTimeout(() => setRideSuccessNotice(null), 5500);
    } catch (err: any) {
      showActionError('Error al confirmar subida al vehículo: ' + (err.message || ''));
    } finally {
      setPassengerBoardingSolicitudId(null);
    }
  };

  const handleAcceptRide = async (solId: string) => {
    if (!isDriverHabilitado) {
      showActionError('Solo los prestadores habilitados por el Administrador pueden aceptar viajes.');
      return;
    }
    if (isLoggedDriverOcupado) {
      showActionError('Ya tenés un viaje activo o estás en estado OCUPADO.');
      return;
    }

    const target = solicitudes.find((s) => s.id === solId);
    if (
      target &&
      loggedDriverVehicleType === 'moto' &&
      (target.viajeCompartido || target.esEntreViajantes || target.tipoVehiculoRequerido === 'auto')
    ) {
      showActionError(
        'Este Viaje Compartido está habilitado exclusivamente para prestadores con Auto Taxi (no Moto).'
      );
      return;
    }
    if (target && isSolicitudExpired(target, Date.now())) {
      showActionError('Esta solicitud expiró tras 12 minutos sin chofer asignado.');
      return;
    }
    try {
      const driverSosTelefono = myActiveDriverCards.find((t) => Boolean(t.sosTelefono))?.sosTelefono || null;
      const acceptedSol = await aceptarSolicitudTransporte(
        solId,
        currentUserId,
        currentUserName,
        currentUserPhone || '',
        userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null,
        null,
        driverSosTelefono
      );

      if (!acceptedSol) {
        showActionError('Esta solicitud ya fue tomada por otro prestador o expiró.');
        return;
      }

      const keys = [
        currentUserId,
        currentUserName,
        currentUserName?.toLowerCase()?.trim(),
        currentUserPhone,
        ...myActiveDriverCards.flatMap((t) => [t.id, t.userId, t.driverName, t.whatsapp]),
      ].filter(Boolean) as string[];

      keys.forEach((k) => setDriverDisponibilidad(k, 'ocupado'));
      syncDriverDisponibilidadToFirestore(keys, 'ocupado').catch(() => {});
      setDisponibilidadMap((prev) => {
        const next = { ...prev };
        keys.forEach((k) => {
          next[k] = 'ocupado';
        });
        return next;
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('uppa-driver-accepted-ride', {
            detail: { driverId: currentUserId, driverName: currentUserName, solId, solicitud: acceptedSol },
          })
        );
      }

      playMicroSound('ride_accepted');
      setRideSuccessNotice(
        target?.viajeCompartido
          ? '¡Viaje Compartido aceptado! El proceso continuará recién cuando alguno de los usuarios Viajante te pase el código y lo valides.'
          : '¡Viaje aceptado! Pedile el código de viaje al pasajero e ingresalo para habilitar "Ir a buscar al pasajero" y finalizar el viaje.'
      );
      setTimeout(() => setRideSuccessNotice(null), 6000);
    } catch (e: any) {
      showActionError('Error al aceptar viaje: ' + (e.message || ''));
    }
  };

  // Validación de código de seguridad por parte del chofer
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [codeErrors, setCodeErrors] = useState<Record<string, string>>({});
  const [codeSuccesses, setCodeSuccesses] = useState<Record<string, string>>({});
  const [isValidatingCode, setIsValidatingCode] = useState<Record<string, boolean>>({});

  const handleVerifyCode = async (solId: string) => {
    const code = (codeInputs[solId] || '').trim().toUpperCase();
    if (!code) {
      setCodeErrors((prev) => ({
        ...prev,
        [solId]: 'Ingresá el código de viaje provisto por el pasajero.',
      }));
      return;
    }
    setIsValidatingCode((prev) => ({ ...prev, [solId]: true }));
    setCodeErrors((prev) => ({ ...prev, [solId]: '' }));
    try {
      const res = await validarCodigoSeguridadViaje(solId, code, currentUserId);
      if (!res.success) {
        setCodeErrors((prev) => ({
          ...prev,
          [solId]: res.error || 'Código de viaje incorrecto.',
        }));
      } else {
        const appliedPatch = res.patch || {
          estado: 'en_camino' as const,
          codigoValidado: true,
          codigoValidadoEn: Date.now(),
          gpsActivadoChofer: true,
          gpsActivadoEn: Date.now(),
        };
        setSolicitudes((prev) =>
          prev.map((s) => (s.id === solId ? { ...s, ...appliedPatch } : s))
        );
        playMicroSound('payment_done');
        setCodeSuccesses((prev) => ({
          ...prev,
          [solId]: '¡Código validado! Viaje iniciado y GPS activo al instante.',
        }));
        setRideSuccessNotice('🚀 ¡Código correcto! El proceso del viaje comenzó al instante.');
        setTimeout(() => setRideSuccessNotice(null), 5000);
      }
    } catch (err: any) {
      setCodeErrors((prev) => ({
        ...prev,
        [solId]: err.message || 'Error al validar código.',
      }));
    } finally {
      setIsValidatingCode((prev) => ({ ...prev, [solId]: false }));
    }
  };

  const handleAnularRide = async (
    solId: string,
    motivo: string = 'Código incorrecto o pasajero no abordó'
  ) => {
    if (confirmingAnularId !== solId) {
      setConfirmingAnularId(solId);
      return;
    }
    try {
      await anularViajePorCodigo(solId, motivo);
      setConfirmingAnularId(null);
      await handleToggleMyDisponibilidad('desocupado', solId, true);
      setRideSuccessNotice('Viaje anulado. Tu estado volvió a DISPONIBLE.');
      setTimeout(() => setRideSuccessNotice(null), 5000);
    } catch (err: any) {
      showActionError('Error al anular viaje: ' + (err.message || ''));
    }
  };

  const [cancelingSharedSolicitudId, setCancelingSharedSolicitudId] = useState<string | null>(null);

  const handleAnularBusquedaViajeCompartido = async (sol: SolicitudTransporteFirestore) => {
    if (cancelingSharedSolicitudId === sol.id) return;
    playMicroSound('ui_tap');
    setCancelingSharedSolicitudId(sol.id);
    try {
      await anularBusquedaViajeCompartido(sol.id);
      setRideSuccessNotice(
        '🚕 Búsqueda de Viaje Compartido anulada. Tu solicitud de Auto Taxi ya está visible para los choferes activos.'
      );
      setTimeout(() => setRideSuccessNotice(null), 5000);
    } catch (err: any) {
      showActionError('No se pudo anular la búsqueda compartida: ' + (err?.message || 'Intentá nuevamente'));
    } finally {
      setCancelingSharedSolicitudId(null);
    }
  };

  // Ficha propia del prestador activo
  const renderTaxiCard = (
    taxi: TaxiListing & {
      distanceKm: number;
      formattedDistance: string;
      isDesocupado: boolean;
      isClosest: boolean;
    },
    allowPassengerGps: boolean,
    hideWhatsApp: boolean = false
  ) => {
    const svc = resolveTaxiServiceType(taxi);
    const isMoto = svc === 'moto' || svc === 'delivery';
    const isFlete = svc === 'flete';
    const isDelivery = svc === 'delivery';
    const rawDisp = getTaxiDisponibilidad(taxi);
    const tripAccess = getDriverTripAccess(
      taxi.userId || taxi.id,
      taxi.driverName,
      rawDisp,
      isDelivery || isFlete
    );
    const isOcupado = tripAccess.isBusy;
    const isPaused = tripAccess.isPaused;
    const safetyIndex =
      typeof taxi.indiceSeguridad === 'number'
        ? taxi.indiceSeguridad
        : calculateDriverSafetyIndex({
            vehicleType: isMoto ? 'moto' : 'auto',
            serviceType: svc,
            esFlete: isFlete,
            tipoVehiculoFlete: taxi.tipoVehiculoFlete,
            tiposCargaFlete: taxi.tiposCargaFlete,
            serviciosAdicionalesFlete: taxi.serviciosAdicionalesFlete,
            patente: taxi.patente || taxi.plate,
            empresaAseguradora: taxi.empresaAseguradora,
            numeroPoliza: taxi.numeroPoliza,
            asientos: taxi.asientos,
            aireAcondicionado: taxi.aireAcondicionado,
            baul: taxi.baul,
            aceptaMascotas: taxi.aceptaMascotas,
            cascoExtra: taxi.cascoExtra,
            bolsoDelivery: taxi.bolsoDelivery,
            whatsapp: taxi.whatsapp,
          }).percentage;

    return (
      <div
        key={taxi.id}
        className={`rounded-2xl p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 border-2 bg-[#202329] shadow-[4px_4px_0px_rgba(0,0,0,0.5)] ${
          isOcupado
            ? 'border-[#FFF19A]/70'
            : isPaused
            ? 'border-white/20 opacity-85'
            : 'border-white/15 hover:border-[#B7F36B]/70'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="relative shrink-0">
            <div className="w-16 h-16 rounded-2xl bg-[#080A0D] border-2 border-white/15 flex items-center justify-center overflow-hidden p-1">
              <img
                src={
                  isFlete
                    ? fleteVehicleImg
                    : isDelivery
                    ? deliveryVehicleImg
                    : isMoto
                    ? '/assets/aistudio/moto_vehicle.png'
                    : '/assets/aistudio/auto_vehicle.png'
                }
                alt={isFlete ? 'Flete' : isDelivery ? 'Delivery' : isMoto ? 'Moto Taxi' : 'Auto Taxi'}
                referrerPolicy="no-referrer"
                className={`w-full h-full object-contain ${isDelivery ? 'rotate-180' : ''}`}
              />
            </div>
            {taxi.avatarUrl && (
              <img
                src={taxi.avatarUrl}
                alt={taxi.driverName}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-full object-cover border-2 border-[#101114] absolute -top-1.5 -left-1.5"
              />
            )}
            <span
              className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full ring-2 ring-[#202329] ${
                isOcupado ? 'bg-[#FFF19A]' : isPaused ? 'bg-[#9299A5]' : 'bg-[#B7F36B]'
              }`}
              title={isOcupado ? 'En viaje (Ocupado)' : isPaused ? 'En pausa' : 'Disponible'}
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-black text-white">{taxi.driverName}</h3>
              <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#101114] text-white border border-white/20 font-black uppercase tracking-wide flex items-center gap-1">
                {isFlete ? (
                  <Truck className="w-3 h-3 text-[#B7F36B]" />
                ) : isDelivery ? (
                  <Package className="w-3 h-3 text-[#B7F36B]" />
                ) : isMoto ? (
                  <Bike className="w-3 h-3 text-[#FFF19A]" />
                ) : (
                  <Car className="w-3 h-3 text-[#B7F36B]" />
                )}
                <span>
                  {isFlete ? 'Flete' : isDelivery ? 'Delivery' : isMoto ? 'Moto Taxi' : 'Auto Taxi'}
                </span>
              </span>
              {(() => {
                const cardAvg = computeDriverAverageRating(allCalificacionesList, {
                  id: taxi.id,
                  userId: taxi.userId,
                  driverId: taxi.userId,
                  driverName: taxi.driverName,
                });
                const cardRating =
                  cardAvg.count > 0
                    ? cardAvg.average
                    : typeof taxi.rating === 'number'
                    ? taxi.rating
                    : 0;
                const cardRatingCount = cardAvg.count > 0 ? cardAvg.count : taxi.ratingCount || 0;
                return (
                  <div
                    className="flex items-center gap-0.5 text-xs text-[#FFF19A] font-mono font-bold"
                    title={
                      cardRatingCount > 0
                        ? `Promedio real de ${cardRatingCount} calificación(es) de pasajeros y viajantes: ${cardRating.toFixed(1)}/5`
                        : 'Sin calificaciones de usuarios aún (0)'
                    }
                  >
                    <Star className="w-3.5 h-3.5 fill-[#FFF19A] text-[#FFF19A]" />
                    <span>{cardRating > 0 ? cardRating.toFixed(1) : '0'}</span>
                    {cardRatingCount > 0 && (
                      <span className="text-[10px] text-[#9299A5] font-semibold">
                        ({cardRatingCount})
                      </span>
                    )}
                  </div>
                );
              })()}

              {(taxi.patente || taxi.plate) && (
                <span className="px-2 py-0.5 rounded-md bg-white text-[#101114] font-mono font-black text-[10px] border border-[#9299A5] uppercase tracking-wider">
                  {taxi.patente || taxi.plate}
                </span>
              )}

              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-[#101114] border border-[#B7F36B]/40 text-[#B7F36B] font-mono">
                <ShieldCheck className="w-3 h-3" />
                <span>{safetyIndex}% seg.</span>
              </span>

              {!isFlete && !isDelivery && (
                <span className="text-[10px] text-[#9299A5] font-semibold">· {taxi.completedRides || 0} viajes</span>
              )}

              {isOcupado ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-[#FFF19A] text-[#101114]">
                  OCUPADO
                </span>
              ) : isPaused ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-[#2A2E37] text-white border border-white/25">
                  EN PAUSA
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-[#B7F36B] text-[#101114]">
                  DISPONIBLE
                </span>
              )}
            </div>

            <p className="text-xs text-white font-semibold">
              {isFlete ? taxi.tipoVehiculoFlete || taxi.vehicleModel : taxi.vehicleModel}
            </p>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {isFlete ? (
                <>
                  {taxi.tiposCargaFlete && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B]">
                      <span>📦</span>
                      <span>{taxi.tiposCargaFlete}</span>
                    </span>
                  )}
                  {taxi.serviciosAdicionalesFlete && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-[#FFF19A]/40 text-[#FFF19A]">
                      <span>🛠️</span>
                      <span>{taxi.serviciosAdicionalesFlete}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-[#101114] border border-[#B7F36B]/40 text-[#B7F36B]">
                    <MessageCircle className="w-3 h-3" />
                    <span>Directo WhatsApp</span>
                  </span>
                </>
              ) : isDelivery ? (
                <>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B]">
                    <span>🎒</span>
                    <span>Bolso/Mochila Delivery</span>
                  </span>
                  {taxi.baul && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-white/15 text-white">
                      <span>📦</span>
                      <span>Baúl / Portaequipaje</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-[#101114] border border-[#B7F36B]/40 text-[#B7F36B]">
                    <MessageCircle className="w-3 h-3" />
                    <span>Directo WhatsApp</span>
                  </span>
                </>
              ) : isMoto ? (
                <>
                  {(!taxi.bolsoDelivery || taxi.cascoExtra) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-[#FFF19A]/40 text-[#FFF19A]">
                      <span>🪖</span>
                      <span>{taxi.cascoExtra ? 'Casco extra para pasajero' : 'Sin casco extra'}</span>
                    </span>
                  )}
                  {taxi.baul && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-white/15 text-white">
                      <span>📦</span>
                      <span>Baúl / Portaequipaje</span>
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-white/15 text-white">
                    <span>👥</span>
                    <span>{taxi.asientos || 4} asientos</span>
                  </span>
                  {taxi.aireAcondicionado !== false && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-[#B7F36B]/40 text-[#B7F36B]">
                      <span>❄️</span>
                      <span>Aire Acondicionado</span>
                    </span>
                  )}
                  {taxi.baul !== false && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-white/15 text-white">
                      <span>🧳</span>
                      <span>Baúl</span>
                    </span>
                  )}
                  {taxi.aceptaMascotas && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-[#FFF19A]/40 text-[#FFF19A]">
                      <span>🐾</span>
                      <span>Mascotas OK</span>
                    </span>
                  )}
                </>
              )}
              {(taxi.empresaAseguradora || taxi.numeroPoliza) && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#101114] border border-[#B7F36B]/40 text-[#B7F36B]">
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span>
                    {taxi.empresaAseguradora || 'Seguro'}
                    {taxi.numeroPoliza ? ` · Pól. ${taxi.numeroPoliza}` : ''}
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9299A5]">
              <span
                className={`inline-flex items-center gap-1 font-mono font-bold px-2 py-0.5 rounded-md text-[10px] ${
                  taxi.isClosest && taxi.isDesocupado
                    ? 'bg-[#B7F36B] text-[#101114] font-black'
                    : 'bg-[#101114] text-white border border-white/10'
                }`}
                title="Distancia aproximada en línea recta según coordenadas GPS"
              >
                <Navigation className="w-3 h-3" />
                <span>a {taxi.formattedDistance}</span>
                {taxi.isClosest && taxi.isDesocupado && (
                  <span className="ml-0.5 font-black uppercase">(Más cercano)</span>
                )}
              </span>

              <span>·</span>

              <span className="flex items-center gap-1 min-w-0">
                <MapPin className="w-3 h-3 text-[#FFF19A] shrink-0" />
                <span className="font-bold text-[#FFF19A] truncate">
                  {resolveServiceCity({ ciudad: taxi.ciudad, zone: taxi.zone, lat: taxi.lat, lng: taxi.lng })}
                </span>
                {taxi.zone &&
                  !isSameCity(
                    taxi.zone,
                    resolveServiceCity({ ciudad: taxi.ciudad, zone: taxi.zone, lat: taxi.lat, lng: taxi.lng })
                  ) && (
                    <span className="truncate max-w-[140px] text-[#9299A5]">· {taxi.zone}</span>
                  )}
              </span>

              <span>·</span>

              <span className="flex items-center gap-1 font-mono font-bold px-2 py-0.5 rounded-md text-[10px] bg-[#101114] border border-white/15 text-[#B7F36B]">
                <Clock className="w-3 h-3" />
                <span>{formatRemainingTime(taxi.endsAt)}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/10 flex-wrap">
          {onSelectTaxiOnMap && (
            <button
              type="button"
              onClick={() => onSelectTaxiOnMap(taxi)}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101114] hover:border-white text-white border-2 border-white/20 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              title={`Ver a ${taxi.driverName} en el mapa y trazar ruta`}
            >
              <Navigation className="w-3.5 h-3.5 text-[#FFF19A]" />
              <span>Mapa</span>
            </button>
          )}

          {!hideWhatsApp &&
            (tripAccess.isWhatsAppLocked ? (
              <button
                type="button"
                disabled
                title={
                  isPaused
                    ? 'El prestador se puso EN PAUSA temporalmente. Se habilita al volver a DISPONIBLE.'
                    : 'Bloqueado mientras el prestador lleva un pasajero. Se habilita al pasar a DISPONIBLE.'
                }
                className="flex-1 sm:flex-none min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101114]/70 border-2 border-white/10 text-[#9299A5] font-black text-xs flex items-center justify-center gap-1.5 opacity-65 cursor-not-allowed"
              >
                <Lock className="w-3.5 h-3.5 text-[#FFF19A]" />
                <span>{isPaused ? 'En pausa' : 'En viaje'}</span>
              </button>
            ) : (
              <a
                href={getWhatsAppLink(taxi)}
                target="_blank"
                rel="noopener noreferrer"
                title={`Contactar por WhatsApp con ${taxi.driverName}`}
                className="flex-1 sm:flex-none min-h-[42px] px-4 py-2 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp</span>
              </a>
            ))}

          {allowPassengerGps && myAcceptedSolicitud && Boolean(myAcceptedSolicitud.codigoValidado) && (() => {
            const isToViajante = Boolean(
              myAcceptedSolicitud.viajeCompartido &&
                myAcceptedSolicitud.viajanteId &&
                myAcceptedSolicitud.pasajeroSubioVehiculo
            );
            return (
              <button
                type="button"
                onClick={() => {
                  activarGpsHaciaPasajero(myAcceptedSolicitud.id);
                  onLocatePassengerOnMap?.({ ...myAcceptedSolicitud, gpsActivadoChofer: true });
                }}
                className="flex-1 sm:flex-none min-h-[42px] px-3.5 py-2 rounded-xl uppa-cta-yellow font-black text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title={
                  isToViajante
                    ? `Ir con GPS directamente hasta la ubicación del viajante ${myAcceptedSolicitud.viajanteNombre || ''} (${myAcceptedSolicitud.viajanteOrigen || ''})`
                    : `Ir con GPS directamente hasta la ubicación del pasajero ${myAcceptedSolicitud.nombrePasajero} (${myAcceptedSolicitud.origen})`
                }
              >
                <Navigation className="w-3.5 h-3.5 text-[#101114]" />
                <span>{isToViajante ? 'Ir a buscar al viajante' : 'Ir a buscar al pasajero'}</span>
              </button>
            );
          })()}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full h-full flex flex-col uppa-aurora-canvas text-white overflow-hidden font-sans">
      {/* Top Header */}
      <div
        className={`border-b border-white/15 uppa-frosted-bar shrink-0 ${
          isViajanteLogueado || isPasajeroViewer || isPrestadorRole
            ? 'px-3 py-2 sm:px-4 sm:py-2.5'
            : 'p-3.5 sm:p-5'
        }`}
      >
        <div
          className={`flex items-center justify-between ${
            isViajanteLogueado || isPasajeroViewer || (isPrestadorRole && !isPrestadorLogueado)
              ? 'gap-2'
              : 'gap-2.5 flex-wrap'
          }`}
        >
          <div
            className={`flex items-center min-w-0 ${
              isViajanteLogueado || isPasajeroViewer || (isPrestadorRole && !isPrestadorLogueado)
                ? 'gap-2 flex-1'
                : 'gap-2.5'
            }`}
          >
            <div
              className={`rounded-xl bg-gradient-to-br backdrop-blur-md border-2 flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] uppa-micro-lift ${
                isViajanteLogueado || isPasajeroViewer || isPrestadorRole
                  ? 'w-8 h-8 sm:w-9 sm:h-9'
                  : 'w-10 h-10'
              } ${
                isViajanteLogueado
                  ? 'from-sky-400/20 to-[#101114]/90 border-sky-300 text-sky-300'
                  : 'from-[#FFF19A]/20 to-[#101114]/90 border-[#FFF19A] text-[#FFF19A]'
              }`}
            >
              {isViajanteLogueado ? (
                <Users className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              ) : consoleVehicleType === 'flete' ? (
                <Truck
                  className={
                    isPasajeroViewer || isPrestadorRole ? 'w-4 h-4 sm:w-4.5 sm:h-4.5' : 'w-5 h-5'
                  }
                />
              ) : consoleVehicleType === 'delivery' ? (
                <Package
                  className={
                    isPasajeroViewer || isPrestadorRole ? 'w-4 h-4 sm:w-4.5 sm:h-4.5' : 'w-5 h-5'
                  }
                />
              ) : consoleVehicleType === 'moto' ? (
                <Bike
                  className={
                    isPasajeroViewer || isPrestadorRole ? 'w-4 h-4 sm:w-4.5 sm:h-4.5' : 'w-5 h-5'
                  }
                />
              ) : (
                <Car
                  className={
                    isPasajeroViewer || isPrestadorRole ? 'w-4 h-4 sm:w-4.5 sm:h-4.5' : 'w-5 h-5'
                  }
                />
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <h2
                className={`font-black text-white font-display leading-tight tracking-tight truncate ${
                  isViajanteLogueado || isPasajeroViewer || isPrestadorRole
                    ? 'text-sm sm:text-base'
                    : 'text-base sm:text-lg'
                }`}
              >
                {isViajanteLogueado ? 'Viajante · Viaje Compartido' : 'Transporte, Delivery & Fletes'}
              </h2>
              {onOpenInfo && (
                <button
                  type="button"
                  onClick={onOpenInfo}
                  title={
                    isViajanteLogueado
                      ? 'Ver funcionalidades de Viajante · Viaje Compartido'
                      : 'Ver funcionalidades de Taxis & Motos'
                  }
                  aria-label={
                    isViajanteLogueado
                      ? 'Información de Viajante · Viaje Compartido'
                      : 'Información de Taxis & Motos'
                  }
                  className="w-6 h-6 rounded-full bg-white/[0.08] backdrop-blur-md border border-white/25 hover:border-[#FFF19A] text-[#FFF19A] flex items-center justify-center shrink-0 cursor-pointer uppa-micro-lift transition-all"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsRankingDropdownOpen(!isRankingDropdownOpen)}
                title={`Ranking de Prestadores (${rankingList.length} calificaciones recientes)`}
                aria-label="Ranking de Prestadores"
                className={`h-6 ${
                  rankingList.length > 0 ? 'px-2' : 'w-6'
                } rounded-full border flex items-center justify-center gap-1 shrink-0 transition-all cursor-pointer uppa-micro-lift ${
                  isRankingDropdownOpen
                    ? 'bg-gradient-to-r from-[#FFF19A] to-[#fde047] border-[#FFF19A] text-[#101114] shadow-[0_4px_14px_rgba(255,241,154,0.35)]'
                    : 'bg-white/[0.08] backdrop-blur-md border-[#FFF19A]/50 text-[#FFF19A] hover:border-[#FFF19A]'
                }`}
              >
                <Trophy className="w-3.5 h-3.5 shrink-0" />
                {rankingList.length > 0 && (
                  <span
                    className={`px-1 rounded text-[9.5px] font-mono font-black leading-none py-0.5 ${
                      isRankingDropdownOpen ? 'bg-[#101114] text-[#FFF19A]' : 'bg-[#202329] text-white'
                    }`}
                  >
                    {rankingList.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div
            className={
              isViajanteLogueado
                ? 'ml-auto flex items-center justify-end gap-1.5 shrink-0'
                : isPasajeroViewer || (isPrestadorRole && !isPrestadorLogueado)
                ? 'hidden'
                : 'w-full sm:w-auto sm:ml-auto flex items-center justify-center sm:justify-end gap-2 flex-wrap'
            }
          >
            {isPrestadorLogueado && (
              <>
                <button
                  type="button"
                  disabled={Boolean(myAcceptedSolicitud)}
                  onClick={() => {
                    if (onToggleDriverOnline) {
                      onToggleDriverOnline();
                    } else {
                      handleToggleMyDisponibilidad(isLoggedDriverEnPausa ? 'desocupado' : 'en_pausa');
                    }
                  }}
                  title={
                    myAcceptedSolicitud
                      ? 'Tenés un viaje activo en curso. Finalizalo primero (pasás automáticamente a DISPONIBLE) para poder pausar.'
                      : isLoggedDriverEnPausa
                      ? 'Estás EN PAUSA · Tocá para activar CONDUCTOR EN LÍNEA (DISPONIBLE)'
                      : 'Conductor en línea · Tocá para pasar a EN PAUSA si no querés estar disponible'
                  }
                  className={`relative min-h-[42px] px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-2 transition-all border-2 ${
                    myAcceptedSolicitud
                      ? 'bg-[#202329] border-[#FFF19A]/45 text-[#FFF19A] opacity-75 cursor-not-allowed'
                      : !isLoggedDriverEnPausa
                      ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114] uppa-driver-online-titilando active:scale-95 cursor-pointer'
                      : 'bg-[#2A2E37] hover:bg-white/10 text-white border-white/30 active:scale-95 cursor-pointer'
                  }`}
                >
                  {!isLoggedDriverEnPausa && !myAcceptedSolicitud && (
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#101114] opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-[#101114]" />
                    </span>
                  )}
                  <Power className="w-3.5 h-3.5 shrink-0" />
                  <span>{!isLoggedDriverEnPausa ? 'CONDUCTOR EN LÍNEA' : 'EN PAUSA · ACTIVAR'}</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(myAcceptedSolicitud)}
                  onClick={() => handleToggleMyDisponibilidad()}
                  className={`min-h-[42px] px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-2 transition-all border-2 ${
                    myAcceptedSolicitud
                      ? 'bg-[#FFF19A]/85 text-[#101114] border-[#FFF19A]/85 cursor-not-allowed opacity-90'
                      : isLoggedDriverOcupado
                      ? 'bg-[#FFF19A] text-[#101114] border-[#FFF19A] cursor-pointer'
                      : isLoggedDriverEnPausa
                      ? 'bg-[#2A2E37] text-white border-white/30 hover:border-[#B7F36B] cursor-pointer'
                      : 'bg-[#101114] hover:bg-white/5 text-[#B7F36B] border-[#B7F36B] cursor-pointer'
                  }`}
                  title={
                    myAcceptedSolicitud && !myAcceptedSolicitud.codigoValidado
                      ? 'Estás OCUPADO con un viaje asignado. Validá el código del pasajero y finalizá desde la tarjeta de viaje'
                      : myAcceptedSolicitud
                      ? 'Estás OCUPADO realizando este viaje. Al finalizarlo pasás automáticamente a DISPONIBLE'
                      : isLoggedDriverEnPausa
                      ? 'Estado EN PAUSA · Tocá para pasar a DISPONIBLE'
                      : 'Alternar estado (Disponible / Ocupado)'
                  }
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      myAcceptedSolicitud || isLoggedDriverOcupado
                        ? 'bg-[#101114]'
                        : isLoggedDriverEnPausa
                        ? 'bg-[#9299A5]'
                        : 'bg-[#B7F36B]'
                    }`}
                  />
                  <span>
                    {myAcceptedSolicitud && !myAcceptedSolicitud.codigoValidado
                      ? 'Estado: OCUPADO (Validar código)'
                      : myAcceptedSolicitud
                      ? 'Estado: OCUPADO (En viaje activo)'
                      : isLoggedDriverOcupado
                      ? 'Estado: OCUPADO'
                      : isLoggedDriverEnPausa
                      ? 'Estado: EN PAUSA'
                      : 'Estado: DISPONIBLE'}
                  </span>
                </button>
              </>
            )}

            {isViajanteLogueado && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setVpAceptaPoliticas(false);
                    setIsScheduleFormOpen((prev) => !prev);
                  }}
                  aria-label={isScheduleFormOpen ? 'Ocultar Agenda' : 'Agendar Viaje'}
                  title={
                    isScheduleFormOpen
                      ? 'Ocultar Agenda de viaje programado'
                      : 'Agendar un viaje programado en segundo plano para emparejamiento inteligente'
                  }
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all cursor-pointer uppa-micro-lift ${
                    isScheduleFormOpen
                      ? 'uppa-cta-green shadow-[0_2px_10px_rgba(183,243,107,0.3)]'
                      : 'border border-[#B7F36B]/60 bg-[#B7F36B]/15 hover:bg-[#B7F36B]/25 text-[#B7F36B]'
                  }`}
                >
                  {isScheduleFormOpen ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Calendar className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsPoliticasOpen(true)}
                  aria-label="Políticas & Descargo"
                  title="Ver Política y Descargo de Responsabilidad"
                  className="w-8 h-8 rounded-lg border border-[#FFF19A]/50 bg-white/[0.06] backdrop-blur-md hover:bg-white/[0.12] hover:border-[#FFF19A] text-[#FFF19A] flex items-center justify-center shrink-0 transition-all cursor-pointer uppa-micro-lift"
                >
                  <ShieldAlert className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {rideSuccessNotice && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-[#B7F36B]/15 border-2 border-[#B7F36B] text-[#B7F36B] text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <Check className="w-4 h-4 shrink-0" />
            <span>{rideSuccessNotice}</span>
          </div>
        )}
        {rideActionError && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-rose-500/15 border-2 border-rose-400 text-rose-200 text-xs font-bold flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{rideActionError}</span>
          </div>
        )}

        {/* Resumen de móviles disponibles (oculto en roles Pasajero y Prestador para evitar duplicidad con la ficha fija) */}
        {!isPasajeroViewer && !isPrestadorRole && (
          <div
            className={`border-t border-white/10 flex items-center justify-center sm:justify-end gap-2.5 ${
              isViajanteLogueado ? 'mt-2 pt-2' : 'mt-3 pt-3'
            }`}
          >
            <div
              className={`flex items-center flex-wrap gap-2 font-black text-[#9299A5] bg-white/[0.06] backdrop-blur-md border border-white/15 rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] ${
                isViajanteLogueado ? 'text-[10.5px] px-2.5 py-1' : 'text-[11px] px-3 py-2'
              }`}
            >
              <span className="text-white">
                Autos: <span className="text-[#B7F36B] font-mono">{autoCount}</span>
              </span>
              <span>·</span>
              <span className="text-white">
                Motos: <span className="text-[#FFF19A] font-mono">{motoCount}</span>
              </span>
              <span>·</span>
              <span className="text-white">
                Delivery: <span className="text-[#B7F36B] font-mono">{motoDeliveryCount}</span>
              </span>
              <span>·</span>
              <span className="text-white">
                Fletes: <span className="text-sky-300 font-mono">{fleteCount}</span>
              </span>
            </div>
          </div>
        )}

        {/* Ranking desplegable */}
        {isRankingDropdownOpen && (
          <div className="mt-2.5 rounded-2xl uppa-glass-ios border border-white/20 p-3 uppa-blur-pop">
            <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-white/10">
              <span className="text-xs font-black text-[#FFF19A] flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" />
                <span>Ranking de Prestadores (Últimas 3 horas)</span>
              </span>
              <button
                type="button"
                onClick={() => setIsRankingDropdownOpen(false)}
                title="Cerrar ranking de prestadores"
                className="w-7 h-7 rounded-lg bg-white/[0.08] text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer uppa-micro-lift"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {rankingList.length === 0 ? (
              <div className="py-3 text-center text-xs text-[#9299A5]">
                Sin calificaciones registradas en las últimas 3 horas
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-1">
                {rankingList.slice(0, 20).map((item, idx) => {
                  const info = getCalificacionInfo(item.puntuacion);
                  return (
                    <div
                      key={item.id}
                      className="px-2.5 py-2 rounded-xl bg-[#202329] border border-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-lg font-mono font-black text-[10px] flex items-center justify-center shrink-0 ${
                            idx === 0
                              ? 'bg-[#FFF19A] text-[#101114]'
                              : idx === 1
                              ? 'bg-white text-[#101114]'
                              : idx === 2
                              ? 'bg-[#B7F36B] text-[#101114]'
                              : 'bg-[#101114] text-[#9299A5]'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-white truncate text-xs">{item.driverName}</span>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase border flex items-center gap-1 shrink-0 ${info.badgeClass}`}
                      >
                        <span>
                          {item.puntuacion} - {info.label}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Area (en Pasajero sin viaje activo ocupa todo el alto mobile y se compacta si se activa la publicidad) */}
      <div
        className={`flex-1 min-h-0 ${
          isPasajeroViewer && !hasPassengerActiveRide
            ? `${
                isAdBannerShowing ? 'p-1.5 sm:p-2.5' : 'p-2 sm:p-3'
              } flex flex-col overflow-hidden md:justify-center`
            : isPrestadorRole && !isPrestadorLogueado
            ? 'p-2 sm:p-3 space-y-2 overflow-y-auto md:flex md:flex-col md:justify-center'
            : isPrestadorRole
            ? 'overflow-y-auto p-2 sm:p-3 space-y-2.5'
            : isViajanteLogueado
            ? 'overflow-y-auto p-3 sm:p-4 space-y-3'
            : 'overflow-y-auto p-3.5 sm:p-5 space-y-4'
        }`}
      >
        {/* ============================================================================
            1. SECCIÓN DE SOLICITUDES DE PASAJEROS
               - Si es PRESTADOR: Ve solicitudes con Destino (solo si está DESOCUPADO) + su viaje aceptado con WhatsApp & GPS. Nunca ve "Solicitar Transporte Alternativo".
               - Si es PASAJERO: Ve su propia solicitud en curso con su Código de Viaje y estado.
           ============================================================================ */}
        {isPrestadorLogueado ? (
          <div className="space-y-3">
            {/* Ficha del viaje aceptado por este prestador */}
            {myAcceptedSolicitud &&
              (() => {
                const sol = myAcceptedSolicitud;
                const rawStart = sol.fechaAceptado || sol.fechaSolicitud;
                const startMs =
                  typeof rawStart === 'number'
                    ? rawStart
                    : typeof (rawStart as { seconds?: number })?.seconds === 'number'
                    ? (rawStart as { seconds: number }).seconds * 1000
                    : nowTimestamp;
                const elapsedSec = Math.max(0, Math.floor((nowTimestamp - startMs) / 1000));
                const elapsedMins = Math.floor(elapsedSec / 60);
                const elapsedSecs = elapsedSec % 60;
                const pPhone = sol.telefonoPasajero || '';
                const cleanPhone = pPhone.replace(/\D/g, '');
                const hasPhone = cleanPhone.length >= 6;
                const fullPhone = cleanPhone.startsWith('54') ? cleanPhone : `549${cleanPhone}`;
                const isTargetViajante = Boolean(
                  sol.viajeCompartido && sol.viajanteId && sol.pasajeroSubioVehiculo
                );
                const gpsTargetParam = isTargetViajante
                  ? sol.viajanteCoords
                    ? `${sol.viajanteCoords.lat},${sol.viajanteCoords.lng}`
                    : encodeURIComponent(sol.viajanteOrigen || sol.origen)
                  : sol.origenCoords
                  ? `${sol.origenCoords.lat},${sol.origenCoords.lng}`
                  : encodeURIComponent(sol.origen);

                return (
                  <div className="p-4 rounded-3xl uppa-frosted-card border-2 border-[#B7F36B]/75 shadow-[0_14px_34px_rgba(0,0,0,0.6),0_0_24px_rgba(183,243,107,0.12)] space-y-3.5 uppa-blur-motion">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#B7F36B] text-[#101114] flex items-center justify-center shrink-0">
                          {sol.tipoVehiculoRequerido === 'moto' ? (
                            <Bike className="w-5 h-5" />
                          ) : (
                            <Car className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] font-black uppercase tracking-wider text-[#B7F36B]">
                            {sol.esEntreViajantes
                              ? 'Viaje Compartido · Viajante ↔ Viajante (Auto)'
                              : 'Viaje Aceptado · Pasajero Asignado'}
                          </div>
                          <h3 className="text-sm sm:text-base font-black text-white truncate">
                            {sol.esEntreViajantes
                              ? `${sol.nombrePasajero}${sol.viajanteNombre ? ` + ${sol.viajanteNombre}` : ''}`
                              : sol.nombrePasajero}
                          </h3>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        {sol.viajeCompartido && sol.viajanteId && (
                          <span
                            className="px-2.5 py-1 rounded-lg text-[10.5px] font-black uppercase bg-sky-300 text-[#101114] shrink-0"
                            title="Proceso compartido en estado Programado hasta finalizar el viaje"
                          >
                            {sol.esEntreViajantes ? 'Viajante ↔ Viajante' : 'Programado'}
                          </span>
                        )}
                        {sol.viajeLaboral && sol.empresaDestino && (
                          <span
                            className="px-2.5 py-1 rounded-lg text-[10.5px] font-black uppercase bg-amber-300 text-[#101114] shrink-0 flex items-center gap-1"
                            title="Viaje laboral hacia empresa de destino"
                          >
                            <Building2 className="w-3 h-3 shrink-0" />
                            <span>{sol.empresaDestino}</span>
                          </span>
                        )}
                        <span
                          className="px-2.5 py-1 rounded-lg text-[10.5px] font-black uppercase bg-[#B7F36B] text-[#101114] font-mono shrink-0"
                          title="Tiempo en curso del viaje activo"
                        >
                          ⏱ En curso · {elapsedMins}:{elapsedSecs.toString().padStart(2, '0')}
                        </span>
                      </div>
                    </div>

                    {/* Animación inteligente en vivo del transcurso del viaje para el Prestador */}
                    <ActiveRideGlassWidget
                      solicitud={sol}
                      matchedDriver={myActiveDriverCards[0] || null}
                      userLocation={userLocation}
                      isDriverViewer={true}
                      currentUserName={currentUserName}
                      nowTimestamp={nowTimestamp}
                      onLocateOnMap={
                        sol.codigoValidado
                          ? () => {
                              activarGpsHaciaPasajero(sol.id);
                              onLocatePassengerOnMap?.({ ...sol, gpsActivadoChofer: true });
                            }
                          : undefined
                      }
                    />

                    {/* Paso 1: Contacto rápido con los participantes */}
                    <div className="p-3 rounded-2xl bg-[#101114]/85 border border-[#B7F36B]/45 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-black text-[#B7F36B] flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-[#B7F36B] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                            1
                          </span>
                          <span>
                            {sol.esEntreViajantes
                              ? `Viajante 1: ${sol.nombrePasajero}`
                              : `Pasajero asignado: ${sol.nombrePasajero}`}
                          </span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#B7F36B]/15 text-[#B7F36B] text-[10px] font-black uppercase">
                          Conectados
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {hasPhone ? (
                          <a
                            href={`https://wa.me/${fullPhone}?text=${encodeURIComponent(
                              `Hola ${sol.nombrePasajero}! Soy tu chofer (${sol.choferNombre || currentUserName}) de UPPA. Ya acepté tu viaje hacia ${sol.destino} y voy en camino. Pasame tu código de viaje al abordar.`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Abrir WhatsApp con ${sol.nombrePasajero} +${cleanPhone}`}
                            className="flex-1 min-w-[180px] min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0" />
                            <span>
                              {sol.esEntreViajantes ? `WhatsApp ${sol.nombrePasajero}` : 'WhatsApp Pasajero'}
                            </span>
                          </a>
                        ) : (
                          <p className="text-[11px] text-[#FFF19A] leading-snug">
                            Sin WhatsApp cargado · Te mostrará el código en persona.
                          </p>
                        )}

                        {sol.viajeCompartido && sol.viajanteId && sol.viajanteTelefono && (
                          <a
                            href={`https://wa.me/${
                              sol.viajanteTelefono.replace(/\D/g, '').startsWith('54')
                                ? sol.viajanteTelefono.replace(/\D/g, '')
                                : `549${sol.viajanteTelefono.replace(/\D/g, '')}`
                            }?text=${encodeURIComponent(
                              `Hola ${sol.viajanteNombre}! Soy el chofer asignado (${sol.choferNombre || currentUserName}) al Viaje Compartido con ${sol.nombrePasajero} hacia ${sol.destino}. Pasame el código de viaje para validar y continuar.`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 min-w-[180px] min-h-[42px] py-2 px-3 rounded-xl bg-sky-400/15 hover:bg-sky-400/25 border border-sky-300/60 text-sky-200 font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0 text-sky-300" />
                            <span>WhatsApp Viajante ({sol.viajanteNombre})</span>
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Paso 2: Validar Código del Pasajero o Viajante */}
                    {!sol.codigoValidado ? (
                      <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A] uppa-validar-codigo-urgente-titilando space-y-2.5">
                        <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                          <span className="text-[#FFF19A] font-black flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                              2
                            </span>
                            <span>
                              {sol.viajeCompartido && sol.viajanteId
                                ? 'Pedile y validá el Código de Viaje'
                                : 'Pedile y validá el Código de Viaje'}
                            </span>
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-amber-300 font-black text-[10.5px] uppercase tracking-wide">
                              Urgente · Continuar viaje
                            </span>
                            {typeof sol.intentosFallidosCodigo === 'number' &&
                              sol.intentosFallidosCodigo > 0 && (
                                <span className="text-rose-300 font-mono font-bold text-[10.5px]">
                                  · {3 - sol.intentosFallidosCodigo} intentos
                                </span>
                              )}
                          </div>
                        </div>

                        <p className="text-[11px] text-white/80 leading-snug">
                          {sol.viajeCompartido && sol.viajanteId ? (
                            <>
                              El viaje solo continuará cuando alguno de los usuarios (
                              <strong className="text-white">{sol.nombrePasajero}</strong> o{' '}
                              <strong className="text-sky-300">{sol.viajanteNombre || 'Viajante'}</strong>) te pase el código y lo valides aquí.
                            </>
                          ) : (
                            <>
                              Ingresá el código de <strong className="text-white">{sol.nombrePasajero}</strong> para iniciar el viaje al instante y habilitar GPS.
                            </>
                          )}
                        </p>

                        {sol.codigoEnviadoPasajero && (
                          <div className="px-2.5 py-1.5 rounded-xl bg-[#B7F36B]/15 border border-[#B7F36B]/70 text-[#B7F36B] text-[11px] font-black flex items-center gap-1.5 animate-in fade-in">
                            <Zap className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              ¡{sol.codigoEnviadoPor ? `${sol.codigoEnviadoPor} envió` : sol.viajeCompartido ? 'Ya enviaron' : 'El pasajero ya envió'} el código! Validalo para continuar con el proceso del viaje.
                            </span>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            maxLength={6}
                            value={codeInputs[sol.id] || ''}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              setCodeInputs((prev) => ({ ...prev, [sol.id]: val }));
                              setCodeErrors((prev) => ({ ...prev, [sol.id]: '' }));
                            }}
                            onKeyDown={(e) => {
                              if (
                                e.key === 'Enter' &&
                                (codeInputs[sol.id] || '').trim() &&
                                !isValidatingCode[sol.id]
                              ) {
                                e.preventDefault();
                                handleVerifyCode(sol.id);
                              }
                            }}
                            placeholder="CÓDIGO"
                            className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#202329] border border-[#FFF19A]/50 font-mono text-sm font-black text-[#FFF19A] placeholder-[#9299A5] uppercase tracking-widest focus:outline-none focus:border-[#FFF19A]"
                          />
                          <button
                            type="button"
                            disabled={isValidatingCode[sol.id] || !(codeInputs[sol.id] || '').trim()}
                            onClick={() => handleVerifyCode(sol.id)}
                            title="Validar el código de viaje entregado por el pasajero e iniciar al instante"
                            className="min-h-[42px] px-4 rounded-xl bg-[#B7F36B] hover:bg-[#c5f784] disabled:opacity-40 text-[#101114] font-black text-xs flex items-center gap-1 transition-all cursor-pointer shrink-0"
                          >
                            {isValidatingCode[sol.id] ? '...' : 'Validar'}
                          </button>
                        </div>

                        {codeErrors[sol.id] && (
                          <p className="text-[11px] text-rose-300 font-semibold flex items-center gap-1.5 leading-tight">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                            <span>{codeErrors[sol.id]}</span>
                          </p>
                        )}

                        {codeSuccesses[sol.id] && (
                          <p className="text-[11px] text-[#B7F36B] font-bold flex items-center gap-1.5 leading-tight">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{codeSuccesses[sol.id]}</span>
                          </p>
                        )}

                        {confirmingAnularId === sol.id ? (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleAnularRide(sol.id, 'Código incorrecto o pasajero no abordó')}
                              title="Confirmar anulación del viaje y volver a estado disponible"
                              className="flex-1 min-h-[38px] py-1.5 px-2.5 text-[11px] font-black bg-rose-600 text-white rounded-xl cursor-pointer"
                            >
                              Confirmar Anulación
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingAnularId(null)}
                              title="Cancelar anulación"
                              className="min-h-[38px] py-1.5 px-3 text-[11px] font-bold bg-[#202329] text-white border border-white/20 rounded-xl cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAnularRide(sol.id, 'Código incorrecto o pasajero no abordó')}
                            title="Anular el viaje si el código no coincide o el pasajero no aborda"
                            className="w-full min-h-[38px] py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/15 rounded-xl border border-rose-500/30 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5 text-rose-400" />
                            <span>Anular viaje si el código no coincide</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="px-3 py-2 rounded-xl bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B] text-xs flex items-center justify-between gap-2 font-black">
                        <span className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Paso 2 · Código verificado</span>
                        </span>
                        <span className="text-[10px] uppercase">Listo</span>
                      </div>
                    )}

                    {/* Paso 3 y Paso 4: GPS de recogida y Cierre del viaje */}
                    {!sol.codigoValidado ? (
                      <div className="px-3 py-2.5 rounded-2xl bg-[#101114]/45 border border-white/10 text-[11px] text-[#9299A5] flex items-center gap-2 opacity-65">
                        <span className="w-5 h-5 rounded-full bg-white/10 text-[#9299A5] text-[10px] font-black flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span>GPS de recogida y botón Finalizar se habilitan al validar el código.</span>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {/* Paso 3: Buscar al pasajero o viajante con GPS */}
                        <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/65 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-black text-[#FFF19A] flex items-center gap-2">
                              <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                3
                              </span>
                              <span>
                                {isTargetViajante
                                  ? `Buscá a ${sol.viajanteNombre || 'Viajante'}`
                                  : `Buscá a ${sol.nombrePasajero}`}
                              </span>
                            </span>
                            {sol.viajeCompartido && sol.viajanteId && (
                              <span className="text-[10px] font-black text-sky-300">
                                {sol.pasajeroSubioVehiculo ? 'Pasajero arriba ✓' : '1° Pasajero'}
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] text-white/80 leading-snug">
                            {isTargetViajante
                              ? `El pasajero ya subió. Ahora el GPS apunta hacia ${sol.viajanteOrigen || 'el viajante'}.`
                              : `Punto de encuentro: ${sol.origen}`}
                          </p>

                          <button
                            type="button"
                            onClick={() => {
                              activarGpsHaciaPasajero(sol.id);
                              onLocatePassengerOnMap?.({ ...sol, gpsActivadoChofer: true });
                            }}
                            className="w-full min-h-[46px] py-2.5 px-4 rounded-2xl uppa-cta-yellow font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                            title={
                              isTargetViajante
                                ? 'Activar GPS y enviar al mapa directo hacia la ubicación del viajante'
                                : 'Activar GPS y enviar al mapa directo hacia la ubicación del pasajero'
                            }
                          >
                            <Navigation className="w-4 h-4" />
                            <span>
                              {isTargetViajante ? '📍 Ir a buscar al viajante' : '📍 Ir a buscar al pasajero'}
                            </span>
                          </button>

                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${gpsTargetParam}&travelmode=driving`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => activarGpsHaciaPasajero(sol.id)}
                            title={
                              isTargetViajante
                                ? 'Abrir navegación giro a giro en Google Maps hasta el viajante'
                                : 'Abrir navegación giro a giro en Google Maps hasta el pasajero'
                            }
                            className="w-full min-h-[40px] py-2 px-3 rounded-xl bg-[#202329] hover:border-[#FFF19A] border border-white/20 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-[#FFF19A]" />
                            <span>Abrir Google Maps GPS</span>
                          </a>
                        </div>

                        {/* Paso 4: Finalizar viaje y pasar a disponible */}
                        {(() => {
                          const isBlockedBySharedBoarding = Boolean(
                            sol.viajeCompartido &&
                              sol.viajanteId &&
                              (!sol.viajanteSubioVehiculo ||
                                (sol.esEntreViajantes && !sol.pasajeroSubioVehiculo))
                          );
                          const blockingBoardingLabel =
                            sol.esEntreViajantes && !sol.pasajeroSubioVehiculo && !sol.viajanteSubioVehiculo
                              ? 'Esperando que suban ambos Viajantes'
                              : sol.esEntreViajantes && !sol.pasajeroSubioVehiculo
                              ? `Esperando que suba ${sol.nombrePasajero}`
                              : `Esperando que suba ${sol.viajanteNombre || 'Viajante'}`;
                          return (
                            <div
                              className={`p-3.5 rounded-2xl border-2 space-y-2 ${
                                isBlockedBySharedBoarding
                                  ? 'bg-sky-500/10 border-sky-400/50'
                                  : 'bg-[#101114] border-[#B7F36B]/75'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span
                                  className={`text-xs font-black flex items-center gap-2 ${
                                    isBlockedBySharedBoarding ? 'text-sky-300' : 'text-[#B7F36B]'
                                  }`}
                                >
                                  <span
                                    className={`w-5 h-5 rounded-full text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0 ${
                                      isBlockedBySharedBoarding ? 'bg-sky-300' : 'bg-[#B7F36B]'
                                    }`}
                                  >
                                    4
                                  </span>
                                  <span>
                                    {isBlockedBySharedBoarding
                                      ? blockingBoardingLabel
                                      : `Al llegar a ${sol.destino}`}
                                  </span>
                                </span>
                              </div>

                              <button
                                type="button"
                                disabled={isBlockedBySharedBoarding}
                                onClick={() => handleToggleMyDisponibilidad('desocupado', sol.id)}
                                className="w-full min-h-[48px] py-2.5 px-4 rounded-2xl uppa-cta-green disabled:opacity-45 disabled:cursor-not-allowed font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                                title={
                                  isBlockedBySharedBoarding
                                    ? 'Esperando que ambos participantes presionen SUBIR AL VEHICULO para avanzar y finalizar'
                                    : 'Finalizar este viaje: pasás automáticamente a estado DISPONIBLE en toda la app'
                                }
                              >
                                <Flag className="w-4 h-4 shrink-0" />
                                <span>
                                  {isBlockedBySharedBoarding
                                    ? 'PROGRAMADO · ESPERANDO SUBIDA'
                                    : 'FINALIZAR VIAJE (Auto DISPONIBLE)'}
                                </span>
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Solicitudes pendientes de pasajeros y viajes compartidos (SOLO para Auto Taxi y Moto Taxi; Delivery y Flete operan directo por WhatsApp) */}
            {!isLoggedDriverOcupado && !isLoggedDriverEnPausa ? (
              isLoggedDriverDirectWhatsappOnly ? (
                <div className="p-3.5 sm:p-4 rounded-2xl uppa-frosted-card border border-[#B7F36B]/45 space-y-2 uppa-blur-motion">
                  <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                    <span className="font-black text-white flex items-center gap-2">
                      {loggedDriverServiceType === 'flete' ? (
                        <Truck className="w-4 h-4 text-[#B7F36B]" />
                      ) : (
                        <Package className="w-4 h-4 text-[#B7F36B]" />
                      )}
                      <span>
                        Servicio Directo por WhatsApp ·{' '}
                        {loggedDriverServiceType === 'flete' ? 'Flete' : 'Delivery'}
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-[#B7F36B]/20 border border-[#B7F36B]/50 text-[#B7F36B]">
                      Disponible
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9299A5] leading-relaxed">
                    Tu servicio de <strong className="text-white">{loggedDriverServiceType === 'flete' ? 'Flete' : 'Delivery'}</strong> no tiene proceso de viaje en la app: los usuarios ven tu ficha y te contactan directamente por <strong className="text-[#B7F36B]">WhatsApp</strong>.
                  </p>
                </div>
              ) : (
              <div className="p-3.5 sm:p-4 rounded-2xl uppa-frosted-card border border-[#FFF19A]/40 space-y-3 uppa-blur-motion">
                {(() => {
                  const hasEntreViajantesPending = driverPendingSolicitudes.some((s) =>
                    Boolean(s.esEntreViajantes)
                  );
                  const hasAnyViajanteSharedPending = driverPendingSolicitudes.some((s) =>
                    Boolean(s.esEntreViajantes || (s.viajeCompartido && s.viajanteId))
                  );
                  return (
                    <>
                      <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                        <span className="font-black text-white flex items-center gap-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${
                              driverPendingSolicitudes.length > 0
                                ? hasAnyViajanteSharedPending
                                  ? 'bg-sky-400 animate-pulse'
                                  : 'bg-[#B7F36B] animate-pulse'
                                : 'bg-[#9299A5]'
                            }`}
                          />
                          {hasEntreViajantesPending
                            ? `Solicitudes · Viaje Compartido rol "Viajante" (${driverPendingSolicitudes.length})`
                            : hasAnyViajanteSharedPending
                            ? `Solicitudes · Incluye Viaje Compartido "Viajante" (${driverPendingSolicitudes.length})`
                            : `Solicitudes de Pasajeros (${driverPendingSolicitudes.length} pendientes)`}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-[#B7F36B]/20 border border-[#B7F36B]/50 text-[#B7F36B]">
                          Disponible
                        </span>
                      </div>

                      {hasAnyViajanteSharedPending && (
                        <div
                          role="status"
                          className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-400/55 flex items-center gap-2 text-[11px] text-sky-100"
                        >
                          <Users className="w-4 h-4 text-[#B7F36B] shrink-0" />
                          <span>
                            <strong className="text-[#B7F36B]">
                              Ya hay una solicitud de Viaje Compartido de usuarios del rol &quot;Viajante&quot;
                            </strong>{' '}
                            lista para aceptar con Auto Taxi.
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}

                {driverPendingSolicitudes.length > 0 ? (
                  <div className="flex gap-3 overflow-x-auto pb-2 pt-0.5">
                    {driverPendingSolicitudes.map((sol) => {
                      const remainingSec = getSolicitudRemainingSeconds(sol, nowTimestamp);
                      const mins = Math.floor(remainingSec / 60);
                      const secs = remainingSec % 60;
                      const formattedTimer = `${mins}:${secs.toString().padStart(2, '0')}`;

                      return (
                        <div
                          key={sol.id}
                          className={`p-3.5 rounded-2xl border-2 bg-[#101114] text-xs min-w-[275px] max-w-[320px] shrink-0 space-y-2.5 flex flex-col justify-between ${
                            sol.esEntreViajantes || (sol.viajeCompartido && sol.viajanteId)
                              ? 'border-[#B7F36B]/80 shadow-[0_0_18px_rgba(183,243,107,0.16)]'
                              : 'border-[#FFF19A]/50'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 font-black text-white min-w-0">
                                {sol.tipoVehiculoRequerido === 'moto' ? (
                                  <Bike className="w-4 h-4 text-[#FFF19A] shrink-0" />
                                ) : (
                                  <Car className="w-4 h-4 text-[#B7F36B] shrink-0" />
                                )}
                                <span className="truncate">
                                  {sol.esEntreViajantes && sol.viajanteNombre
                                    ? `${sol.nombrePasajero} + ${sol.viajanteNombre}`
                                    : sol.nombrePasajero}
                                </span>
                              </div>

                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-black font-mono flex items-center gap-1 shrink-0 ${
                                  remainingSec <= 180
                                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/50'
                                    : 'bg-[#FFF19A] text-[#101114]'
                                }`}
                                title="Tiempo restante para aceptar viaje (límite 12 minutos)"
                              >
                                <Clock className="w-3 h-3" />
                                <span>{formattedTimer}</span>
                              </span>
                            </div>

                            <div className="text-[11px] space-y-1">
                              {sol.esEntreViajantes ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-400/20 border border-sky-300/60 text-sky-100 text-[10px] font-black uppercase">
                                  <Users className="w-3 h-3 text-[#B7F36B]" />
                                  <span>Viaje Compartido · Rol &quot;Viajante&quot; · Solo Auto</span>
                                </span>
                              ) : sol.viajeCompartido && sol.viajanteId ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-400/20 border border-sky-300/60 text-sky-100 text-[10px] font-black uppercase">
                                  <Users className="w-3 h-3 text-[#B7F36B]" />
                                  <span>Viaje Compartido · Pasajero + Rol &quot;Viajante&quot;</span>
                                </span>
                              ) : null}
                              {sol.viajeLaboral && sol.empresaDestino && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400/20 border border-amber-300/50 text-amber-200 text-[10px] font-black uppercase ml-1">
                                  <Building2 className="w-3 h-3" />
                                  <span>Laboral: {sol.empresaDestino}</span>
                                </span>
                              )}
                              <p className="truncate text-[#FFF19A] font-semibold">
                                🔒 DNI, GPS y WhatsApp visibles solo al aceptar
                              </p>
                              <p className="text-white font-bold">🏁 Destino: {sol.destino}</p>
                              {sol.viajeCompartido && (
                                <p className="text-[#B7F36B] font-bold flex items-center gap-1 pt-0.5">
                                  <Users className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {sol.esEntreViajantes
                                      ? `Usuarios Viajante: ${sol.nombrePasajero} + ${sol.viajanteNombre} (Solo Auto Taxi)`
                                      : sol.viajanteId
                                      ? `Viaje Compartido con Viajante ${sol.viajanteNombre}`
                                      : 'Abierto a Viaje Compartido'}
                                  </span>
                                </p>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAcceptRide(sol.id)}
                            title="Aceptar viaje y acceder al WhatsApp y GPS del pasajero"
                            className="w-full min-h-[44px] py-2 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-4 h-4 stroke-[3]" />
                            <span>Aceptar Viaje ({formattedTimer})</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-3 px-3 rounded-xl bg-[#101114] border border-white/10 text-center text-xs text-[#9299A5]">
                    No hay solicitudes de pasajeros pendientes en este momento.
                  </div>
                )}
              </div>
              )
            ) : !myAcceptedSolicitud && isLoggedDriverEnPausa ? (
              <div className="p-3.5 rounded-2xl bg-[#202329] border-2 border-white/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div className="space-y-0.5">
                  <div className="font-black text-white flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#9299A5]" />
                    <span>Estás EN PAUSA</span>
                  </div>
                  <p className="text-[11px] text-[#9299A5]">
                    Tu estado actual es <strong className="text-white">EN PAUSA</strong> en todas las secciones. Tocá <strong className="text-[#B7F36B]">CONDUCTOR EN LÍNEA</strong> cuando quieras volver a <strong className="text-[#B7F36B]">DISPONIBLE</strong> y recibir pedidos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onToggleDriverOnline
                      ? onToggleDriverOnline()
                      : handleToggleMyDisponibilidad('desocupado')
                  }
                  className="min-h-[40px] px-3.5 py-2 rounded-xl uppa-cta-green font-black text-xs shrink-0 cursor-pointer flex items-center gap-1.5"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Pasar a DISPONIBLE</span>
                </button>
              </div>
            ) : !myAcceptedSolicitud ? (
              <div className="p-3.5 rounded-2xl bg-[#202329] border-2 border-[#FFF19A]/45 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div className="space-y-0.5">
                  <div className="font-black text-[#FFF19A]">Estás en estado OCUPADO</div>
                  <p className="text-[11px] text-[#9299A5]">
                    Solo los choferes en estado <strong className="text-[#B7F36B]">DISPONIBLE</strong> reciben solicitudes de pasajeros.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleMyDisponibilidad('desocupado')}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl uppa-cta-green font-black text-xs shrink-0 cursor-pointer"
                >
                  Pasar a DISPONIBLE
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            {/* Panel exclusivo para el Rol VIAJANTE: Viajes Compartidos + Viajes Programados + Orden de Recogida */}
            {isViajanteLogueado && (
              <div className="space-y-3 uppa-blur-motion">
                {/* Banner principal del Modo Viajante + Indicador Testigo de Compatibilidad */}
                <div
                  className={`p-3 sm:p-3.5 rounded-2xl sm:rounded-3xl uppa-frosted-card border-2 space-y-2.5 transition-all ${
                    viajanteCompatInfo.mode === 'compatible'
                      ? 'border-amber-400 uppa-viajante-testigo-amber'
                      : viajanteCompatInfo.mode === 'emparejado'
                      ? 'border-[#B7F36B] uppa-viajante-testigo-green'
                      : 'border-[#B7F36B]/60 shadow-[0_12px_30px_rgba(0,0,0,0.55),0_0_24px_rgba(183,243,107,0.12)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <div className="relative w-10 h-10 rounded-xl bg-[#B7F36B] text-[#101114] flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                        {viajanteCompatInfo.mode === 'compatible' && (
                          <span
                            title="Testigo activo: compatibilidad detectada"
                            className="absolute -top-1.5 -right-1.5 flex h-4 w-4"
                          >
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-90" />
                            <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-400 border-2 border-[#101114]" />
                          </span>
                        )}
                        {viajanteCompatInfo.mode === 'emparejado' && (
                          <span
                            title="Testigo activo: viaje compartido emparejado"
                            className="absolute -top-1.5 -right-1.5 flex h-4 w-4"
                          >
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-4 w-4 bg-emerald-400 border-2 border-[#101114]" />
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-[#B7F36B]">
                          Panel Exclusivo · Viajante
                        </div>
                        <h3 className="text-sm sm:text-base font-black text-white">
                          Viajes Compartidos
                        </h3>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#101114] border border-[#B7F36B]/50 text-[#B7F36B] text-[10.5px] font-black">
                      {viajeCompartidoDisponibles.length + peerViajanteCompatibles.length + incomingViajanteProposals.length} disponibles
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#9299A5] leading-relaxed">
                    Activá <strong className="text-white">Viaje Compartido</strong> para unirte por destino GPS con otro <strong className="text-sky-300">Viajante</strong> o <strong className="text-white">Pasajero</strong>. Al confirmar todos, se publica automáticamente solo para <strong className="text-[#B7F36B]">Auto Taxi</strong>.
                  </p>

                  {/* Indicador Testigo Visual con Alarma y Color para Viajes Programados */}
                  {viajanteCompatInfo.mode !== 'none' && (
                    <div
                      role={viajanteCompatInfo.mode === 'compatible' ? 'alert' : 'status'}
                      className={`p-3 rounded-2xl border-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
                        viajanteCompatInfo.mode === 'compatible'
                          ? 'bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-[#B7F36B]/15 border-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.28)]'
                          : viajanteCompatInfo.mode === 'emparejado'
                          ? 'bg-gradient-to-r from-[#B7F36B]/20 to-emerald-500/15 border-[#B7F36B] shadow-[0_0_20px_rgba(183,243,107,0.24)]'
                          : 'bg-[#101114]/85 border-sky-400/35'
                      }`}
                    >
                      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                        {/* Luz Testigo LED */}
                        <div
                          className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border-2 ${
                            viajanteCompatInfo.mode === 'compatible'
                              ? 'bg-amber-400 text-[#101114] border-white shadow-[0_0_16px_rgba(251,191,36,0.9)]'
                              : viajanteCompatInfo.mode === 'emparejado'
                              ? 'bg-[#B7F36B] text-[#101114] border-white shadow-[0_0_14px_rgba(183,243,107,0.85)]'
                              : 'bg-sky-500/20 text-sky-300 border-sky-400/50'
                          }`}
                        >
                          {viajanteCompatInfo.mode === 'compatible' && (
                            <span className="animate-ping absolute inset-0 rounded-xl bg-amber-300 opacity-65" />
                          )}
                          {viajanteCompatInfo.mode === 'compatible' ? (
                            <BellRing className="w-4 h-4 relative z-10 animate-bounce" />
                          ) : viajanteCompatInfo.mode === 'emparejado' ? (
                            <CheckCircle2 className="w-4 h-4 relative z-10" />
                          ) : (
                            <span className="w-3 h-3 rounded-full bg-sky-300 animate-pulse" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                viajanteCompatInfo.mode === 'compatible'
                                  ? 'bg-amber-400 text-[#101114]'
                                  : viajanteCompatInfo.mode === 'emparejado'
                                  ? 'bg-[#B7F36B] text-[#101114]'
                                  : 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                              }`}
                            >
                              {viajanteCompatInfo.mode === 'compatible'
                                ? `Testigo · ¡Compatibilidad ${
                                    viajanteCompatInfo.bestIncomingProposal?.propuestaScore ||
                                    viajanteCompatInfo.bestCompatible?.score ||
                                    viajanteCompatInfo.bestPeerCompatible?.match.score ||
                                    ''
                                  }%!`
                                : viajanteCompatInfo.mode === 'emparejado'
                                ? 'Testigo Verde · Viaje Emparejado'
                                : 'Testigo Activo · Monitoreando'}
                            </span>
                            {viajanteCompatInfo.mode === 'compatible' && viajanteCompatAlarmRinging && !viajanteCompatAlarmMuted && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400/25 border border-amber-300/60 text-amber-100 text-[9px] font-bold uppercase animate-pulse">
                                <Volume2 className="w-2.5 h-2.5" />
                                Alarma sonora
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-white font-semibold mt-1 leading-snug">
                            {viajanteCompatInfo.mode === 'compatible' && viajanteCompatInfo.bestIncomingProposal ? (
                              <>
                                El Viajante{' '}
                                <strong className="text-amber-300">
                                  {viajanteCompatInfo.bestIncomingProposal.propuestaViajanteNombre}
                                </strong>{' '}
                                propone compartir Auto Taxi hacia{' '}
                                <strong className="text-[#B7F36B]">
                                  {viajanteCompatInfo.bestIncomingProposal.propuestaViajanteDestino ||
                                    viajanteCompatInfo.bestIncomingProposal.destino}
                                </strong>
                                . Confirmá abajo para publicarlo automáticamente.
                              </>
                            ) : viajanteCompatInfo.mode === 'compatible' && viajanteCompatInfo.bestCompatible ? (
                              <>
                                <strong className="text-amber-300">
                                  {viajanteCompatInfo.bestCompatible.sol.nombrePasajero}
                                </strong>{' '}
                                aceptó Viaje Compartido hacia{' '}
                                <strong className="text-[#B7F36B]">
                                  {viajanteCompatInfo.bestCompatible.sol.destino}
                                </strong>{' '}
                                (coincide con tu viaje de las {viajanteCompatInfo.bestCompatible.vp.hora} hs).
                              </>
                            ) : viajanteCompatInfo.mode === 'compatible' && viajanteCompatInfo.bestPeerCompatible ? (
                              <>
                                Viajante{' '}
                                <strong className="text-amber-300">
                                  {viajanteCompatInfo.bestPeerCompatible.peerVp.viajanteNombre}
                                </strong>{' '}
                                compatible por destino GPS:{' '}
                                <strong className="text-[#B7F36B]">
                                  {viajanteCompatInfo.bestPeerCompatible.peerVp.destino}
                                </strong>
                                {viajanteCompatInfo.bestPeerCompatible.peerVp.empresaDestino
                                  ? ` (${viajanteCompatInfo.bestPeerCompatible.peerVp.empresaDestino})`
                                  : ''}
                                .
                              </>
                            ) : viajanteCompatInfo.mode === 'emparejado' ? (
                              <>
                                Tu viaje programado ya está vinculado y aceptado en Viaje Compartido con{' '}
                                <strong className="text-[#B7F36B]">
                                  {viajanteCompatInfo.emparejadoTrips[0]?.sol?.esEntreViajantes
                                    ? viajanteCompatInfo.emparejadoTrips[0]?.sol?.viajanteNombre ||
                                      viajanteCompatInfo.emparejadoTrips[0]?.sol?.nombrePasajero
                                    : viajanteCompatInfo.emparejadoTrips[0]?.sol?.nombrePasajero ||
                                      viajanteCompatInfo.emparejadoTrips[0]?.vp.pasajeroVinculadoNombre ||
                                      'tu acompañante'}
                                </strong>
                                .
                              </>
                            ) : (
                              'El testigo cambiará de color y sonará la alarma apenas un Viajante o Pasajero sea compatible por GPS con tu programación.'
                            )}
                          </p>
                        </div>
                      </div>

                      {viajanteCompatInfo.mode === 'compatible' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onToggleViajanteCompatAlarm && (
                            <button
                              type="button"
                              onClick={onToggleViajanteCompatAlarm}
                              title={
                                viajanteCompatAlarmRinging && !viajanteCompatAlarmMuted
                                  ? 'Silenciar alarma de compatibilidad'
                                  : 'Probar / activar alarma sonora'
                              }
                              className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-black flex items-center gap-1 cursor-pointer transition-all ${
                                viajanteCompatAlarmRinging && !viajanteCompatAlarmMuted
                                  ? 'bg-amber-500/25 border-amber-300 text-amber-100 hover:bg-amber-500/40'
                                  : 'bg-[#101114] border-white/20 text-white/85 hover:border-amber-300'
                              }`}
                            >
                              {viajanteCompatAlarmRinging && !viajanteCompatAlarmMuted ? (
                                <>
                                  <Volume2 className="w-3.5 h-3.5 animate-pulse text-amber-300" />
                                  <span>Silenciar</span>
                                </>
                              ) : (
                                <>
                                  <VolumeX className="w-3.5 h-3.5 text-white/75" />
                                  <span>Alarma</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              compatFeedRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'center',
                              })
                            }
                            className="min-h-[34px] px-3 py-1 rounded-xl uppa-cta-green font-black text-[11px] cursor-pointer shrink-0"
                          >
                            Ver compatible
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 0B. Propuestas Mutuas de Otros Viajantes (Pendientes de Aceptación para Publicar en Auto Taxi) */}
                {incomingViajanteProposals.length > 0 && (
                  <div className="space-y-3">
                    {incomingViajanteProposals.map((vp) => {
                      const distLabel =
                        typeof vp.propuestaDistanciaDestinoKm === 'number'
                          ? vp.propuestaDistanciaDestinoKm < 1
                            ? `${Math.max(50, Math.round(vp.propuestaDistanciaDestinoKm * 1000))} m`
                            : `${vp.propuestaDistanciaDestinoKm} km`
                          : null;
                      const empresaProp = vp.propuestaEmpresaDestino || vp.empresaDestino;
                      return (
                        <div
                          key={`prop-${vp.id}`}
                          className="p-4 rounded-3xl uppa-frosted-card border-2 border-amber-400 shadow-[0_14px_34px_rgba(0,0,0,0.6),0_0_24px_rgba(245,158,11,0.22)] space-y-3 uppa-blur-pop"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-black text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                              <BellRing className="w-4 h-4 animate-bounce" />
                              <span>Propuesta de Viaje Compartido (Viajante ↔ Viajante)</span>
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {vp.propuestaScore && (
                                <span className="px-2 py-0.5 rounded-lg bg-[#B7F36B] text-[#101114] text-[10px] font-black">
                                  {vp.propuestaScore}% Compatibilidad
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-lg bg-sky-400/20 border border-sky-300/60 text-sky-200 text-[10px] font-black uppercase">
                                Solo Auto Taxi
                              </span>
                            </div>
                          </div>

                          <div className="p-3 rounded-2xl bg-[#101114]/90 border border-white/15 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="font-black text-white">
                                🤝 {vp.propuestaViajanteNombre} quiere compartir Auto Taxi con vos
                              </span>
                              <span className="text-[10.5px] font-bold text-[#FFF19A]">
                                {vp.diaSemana} {vp.fecha} · {vp.hora} hs
                              </span>
                            </div>
                            <p className="text-[11px] text-white/85">
                              📍 Espera en: <strong>{vp.propuestaViajanteOrigen || 'Zona compatible'}</strong>
                            </p>
                            <p className="text-[11px] text-[#B7F36B] font-bold">
                              🏁 Su destino: {vp.propuestaViajanteDestino || vp.destino}
                              {distLabel ? ` (a ${distLabel} por GPS de tu destino)` : ''}
                            </p>
                            {empresaProp && (
                              <p className="text-[11px] text-amber-200 font-bold flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Viaje Laboral · Empresa: {empresaProp}</span>
                              </p>
                            )}
                            <p className="text-[10.5px] text-[#9299A5] pt-0.5 flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-[#FFF19A] shrink-0" />
                              <span>
                                Al confirmar ambos, se publica automáticamente solo para prestadores con Auto Taxi (nunca Moto) con código secreto y todos los pasos del viaje.
                              </span>
                            </p>
                          </div>

                          {activeAutoCountForShare === 0 && (
                            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-[11px] text-amber-200 font-semibold">
                              ⚠️ Se requiere al menos 1 prestador con Auto Taxi activo para publicar automáticamente el viaje.
                            </div>
                          )}

                          <div
                            className={`p-2.5 rounded-xl border transition-all ${
                              proposalAceptaPoliticasMap[vp.id]
                                ? 'bg-[#101114] border-[#FFF19A]'
                                : 'bg-[#101114] border-white/15 hover:border-[#FFF19A]/40'
                            }`}
                          >
                            <label className="flex items-start gap-2 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={Boolean(proposalAceptaPoliticasMap[vp.id])}
                                onChange={(e) =>
                                  setProposalAceptaPoliticasMap((prev) => ({
                                    ...prev,
                                    [vp.id]: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 w-4 h-4 accent-[#FFF19A] cursor-pointer"
                              />
                              <span className="text-[11px] text-white leading-snug">
                                Acepto obligatoriamente la{' '}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setIsPoliticasOpen(true);
                                  }}
                                  className="font-bold text-[#FFF19A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ShieldAlert className="w-3 h-3 text-[#FFF19A]" />
                                  <span>Política &amp; Descargo</span>
                                </button>{' '}
                                para publicar el Viaje Compartido.
                              </span>
                            </label>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={
                                acceptingProposalVpId === vp.id ||
                                !proposalAceptaPoliticasMap[vp.id] ||
                                activeAutoCountForShare === 0
                              }
                              onClick={() => handleAcceptPeerProposal(vp)}
                              className="flex-1 min-w-[200px] min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Car className="w-4 h-4 shrink-0" />
                              <span>
                                {acceptingProposalVpId === vp.id
                                  ? 'Publicando Auto Taxi...'
                                  : 'Aceptar y Publicar Auto Taxi'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={acceptingProposalVpId === vp.id}
                              onClick={() => handleRejectPeerProposal(vp.id)}
                              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101114] border border-white/20 hover:border-rose-400 text-rose-300 font-bold text-xs cursor-pointer"
                            >
                              Rechazar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 0C. Viajes Compartidos Viajante <-> Viajante (Titular con Código de Viaje y Subida) */}
                {myViajanteTitularSolicitudes.length > 0 && (
                  <div className="space-y-3">
                    {myViajanteTitularSolicitudes.map((sol) => {
                      const remainingSec = getSolicitudRemainingSeconds(sol, nowTimestamp);
                      const mins = Math.floor(remainingSec / 60);
                      const secs = remainingSec % 60;
                      const formattedTimer = `${mins}:${secs.toString().padStart(2, '0')}`;
                      const matchedDriverObj =
                        taxis.find(
                          (t) =>
                            (sol.choferId && (t.userId === sol.choferId || t.id === sol.choferId)) ||
                            (sol.choferNombre &&
                              t.driverName.trim().toLowerCase() === sol.choferNombre.trim().toLowerCase())
                        ) || null;
                      const cleanViajPhone = (sol.viajanteTelefono || '').replace(/\D/g, '');
                      const fullViajPhone = cleanViajPhone.startsWith('54')
                        ? cleanViajPhone
                        : `549${cleanViajPhone}`;

                      return (
                        <div
                          key={`titular-${sol.id}`}
                          className="p-4 rounded-3xl uppa-frosted-card border-2 border-[#B7F36B]/75 shadow-[0_14px_34px_rgba(0,0,0,0.6),0_0_24px_rgba(183,243,107,0.14)] space-y-3 uppa-blur-motion"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-black text-[#B7F36B] uppercase tracking-wider flex items-center gap-1.5">
                              <Sparkles className="w-4 h-4 animate-pulse" />
                              <span>Viaje Compartido · Viajante ↔ Viajante</span>
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {sol.viajeLaboral && sol.empresaDestino && (
                                <span className="px-2 py-0.5 rounded-lg bg-amber-300 text-[#101114] text-[10px] font-black uppercase flex items-center gap-1">
                                  <Building2 className="w-3 h-3" />
                                  <span>{sol.empresaDestino}</span>
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-lg bg-sky-300 text-[#101114] text-[10px] font-black uppercase">
                                Solo Auto Taxi
                              </span>
                              <span className="px-2.5 py-0.5 rounded-lg bg-[#B7F36B] text-[#101114] text-[10px] font-black uppercase">
                                {sol.estado === 'pendiente'
                                  ? `Buscando Auto (${formattedTimer})`
                                  : `Chofer: ${sol.choferNombre || 'Asignado'}`}
                              </span>
                            </div>
                          </div>

                          <ActiveRideGlassWidget
                            solicitud={sol}
                            matchedDriver={matchedDriverObj}
                            userLocation={userLocation}
                            isViajanteViewer={false}
                            currentUserName={currentUserName}
                            nowTimestamp={nowTimestamp}
                            compact={true}
                          />

                          <div className="space-y-2 text-xs">
                            {/* Paso 1: Equipo conectado + WhatsApp */}
                            <div className="p-3 rounded-2xl bg-[#101114]/85 border border-[#B7F36B]/45 space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-black text-[#B7F36B] flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-[#B7F36B] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                    1
                                  </span>
                                  <span>
                                    Compartís Auto Taxi con {sol.viajanteNombre || 'otro Viajante'}
                                  </span>
                                </span>
                                <span className="text-[10px] font-bold text-[#FFF19A]">
                                  Destino: {sol.destino}
                                </span>
                              </div>
                              {cleanViajPhone.length >= 6 && (
                                <a
                                  href={`https://wa.me/${fullViajPhone}?text=${encodeURIComponent(
                                    `Hola ${sol.viajanteNombre}! Soy ${sol.nombrePasajero} de UPPA. Ya quedó publicado nuestro Viaje Compartido en Auto Taxi hacia ${sol.destino}.`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full min-h-[40px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-2"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                  <span>WhatsApp {sol.viajanteNombre}</span>
                                </a>
                              )}
                            </div>

                            {/* Paso 2: Código Secreto al Chofer (cualquiera de los Viajantes puede pasarlo) */}
                            {sol.estado === 'aceptado' || sol.estado === 'en_camino' ? (
                              <>
                                {!sol.codigoValidado ? (
                                  <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A] shadow-[0_0_20px_rgba(255,241,154,0.16)] space-y-2.5">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <span className="text-xs font-black text-[#FFF19A] flex items-center gap-2">
                                        <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                          2
                                        </span>
                                        <span>Enviá este Código al Chofer</span>
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${
                                          sol.codigoEnviadoPasajero
                                            ? 'bg-[#B7F36B] text-[#101114]'
                                            : 'bg-[#FFF19A] text-[#101114]'
                                        }`}
                                      >
                                        {sol.codigoEnviadoPasajero ? 'Código enviado ✓' : 'Requerido para seguir'}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-3">
                                      <div className="px-3.5 py-1.5 rounded-xl bg-[#202329] border-2 border-[#FFF19A] font-mono text-xl font-black tracking-widest text-[#FFF19A] select-all shrink-0">
                                        {sol.codigoSeguridad || '----'}
                                      </div>
                                      <p className="text-[11px] text-white/85 leading-snug">
                                        El viaje solo continúa cuando alguno de los Viajantes le pase este código a{' '}
                                        <strong className="text-[#B7F36B]">{sol.choferNombre || 'tu chofer'}</strong> y lo valide.
                                      </p>
                                    </div>

                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          playMicroSound('ui_tap');
                                          void enviarCodigoSeguridadAlChofer(sol.id, currentUserName);
                                          setRideSuccessNotice('🔐 Código enviado al chofer. Apenas lo valide continúa el proceso del viaje.');
                                          setTimeout(() => setRideSuccessNotice(null), 4000);
                                        }}
                                        className={`flex-1 min-w-[160px] min-h-[42px] py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                                          sol.codigoEnviadoPasajero
                                            ? 'bg-[#B7F36B]/20 border border-[#B7F36B] text-[#B7F36B]'
                                            : 'bg-[#FFF19A] hover:bg-[#fff6b8] text-[#101114]'
                                        }`}
                                      >
                                        <Zap className="w-4 h-4 shrink-0" />
                                        <span>
                                          {sol.codigoEnviadoPasajero ? 'Enviado al chofer ✓' : 'Enviar Código en UPPA'}
                                        </span>
                                      </button>

                                      {sol.choferTelefono && (
                                        <a
                                          href={`https://wa.me/${sol.choferTelefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                                            `Hola ${sol.choferNombre || 'Chofer'}! Soy ${currentUserName || sol.nombrePasajero} (Viajante en UPPA). El código para validar y continuar nuestro Viaje Compartido es: ${sol.codigoSeguridad}`
                                          )}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={() => {
                                            void enviarCodigoSeguridadAlChofer(sol.id, currentUserName);
                                          }}
                                          className="flex-1 min-w-[180px] min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5"
                                        >
                                          <MessageCircle className="w-4 h-4" />
                                          <span>Enviar ({sol.codigoSeguridad}) por WhatsApp</span>
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="px-3 py-2 rounded-xl bg-[#B7F36B]/12 border border-[#B7F36B]/45 text-[#B7F36B] text-xs font-black flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-2">
                                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                                      <span>Paso 2 · Código {sol.codigoSeguridad} verificado</span>
                                    </span>
                                    <span className="text-[10px] uppercase">Listo</span>
                                  </div>
                                )}

                                {/* Paso 3: Subir al Vehículo (Viajante 1) */}
                                {!sol.codigoValidado ? (
                                  <div className="px-3 py-2.5 rounded-2xl bg-[#101114]/45 border border-white/10 text-[11px] text-[#9299A5] flex items-center gap-2 opacity-65">
                                    <span className="w-5 h-5 rounded-full bg-white/10 text-[#9299A5] text-[10px] font-black flex items-center justify-center shrink-0">
                                      3
                                    </span>
                                    <span>Cuando valide el código tocás SUBIR AL VEHICULO.</span>
                                  </div>
                                ) : sol.pasajeroSubioVehiculo ? (
                                  <div className="p-3 rounded-2xl bg-[#B7F36B]/15 border-2 border-[#B7F36B] text-[#B7F36B] text-xs font-black flex items-center justify-between gap-2 flex-wrap">
                                    <span className="flex items-center gap-2">
                                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                                      <span>
                                        Paso 3 ·{' '}
                                        {sol.viajanteId && !sol.viajanteSubioVehiculo
                                          ? `Ya subiste · Chofer yendo por ${sol.viajanteNombre || 'Viajante 2'}`
                                          : `Ya subiste · Viajando hacia ${sol.destino}`}
                                      </span>
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-[#B7F36B] text-[#101114] text-[10px] uppercase">
                                      A bordo
                                    </span>
                                  </div>
                                ) : (
                                  <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#B7F36B] shadow-[0_0_22px_rgba(183,243,107,0.18)] space-y-2.5">
                                    <div className="flex items-center gap-2 text-xs font-black text-[#B7F36B]">
                                      <span className="w-5 h-5 rounded-full bg-[#B7F36B] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                        3
                                      </span>
                                      <span>¿Ya subiste al vehículo?</span>
                                    </div>
                                    <p className="text-[11px] text-white/85 leading-snug">
                                      Tocá el botón al subir para guiar al chofer hacia{' '}
                                      <strong className="text-white">{sol.viajanteNombre || 'tu compañero'}</strong>:
                                    </p>
                                    <button
                                      type="button"
                                      disabled={passengerBoardingSolicitudId === sol.id}
                                      onClick={() => handlePassengerBoardVehicle(sol)}
                                      className={`w-full min-h-[46px] py-2.5 px-4 rounded-2xl uppa-cta-green font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all duration-200 hover:brightness-110 hover:-translate-y-0.5 disabled:opacity-50 ${
                                        passengerBoardingSolicitudId === sol.id ? '' : 'uppa-subir-vehiculo-titilando'
                                      }`}
                                    >
                                      <Car className="w-4 h-4 shrink-0" />
                                      <span>
                                        {passengerBoardingSolicitudId === sol.id
                                          ? 'Confirmando subida...'
                                          : 'SUBIR AL VEHICULO'}
                                      </span>
                                    </button>
                                  </div>
                                )}

                                {/* Paso 4 */}
                                <div
                                  className={`px-3 py-2 rounded-2xl border text-[11px] flex items-center gap-2 ${
                                    sol.pasajeroSubioVehiculo && sol.viajanteSubioVehiculo
                                      ? 'bg-[#B7F36B]/10 border-[#B7F36B]/45 text-white font-bold'
                                      : 'bg-[#101114]/45 border-white/10 text-[#9299A5] opacity-65'
                                  }`}
                                >
                                  <span
                                    className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                                      sol.pasajeroSubioVehiculo && sol.viajanteSubioVehiculo
                                        ? 'bg-[#B7F36B] text-[#101114]'
                                        : 'bg-white/10 text-[#9299A5]'
                                    }`}
                                  >
                                    4
                                  </span>
                                  <span>
                                    Llegada a <strong className="text-[#FFF19A]">{sol.destino}</strong> · El chofer cierra el viaje al llegar.
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div className="p-3 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/70 text-xs space-y-1">
                                <div className="font-black text-[#FFF19A] flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                    2
                                  </span>
                                  <span>Publicado automáticamente · Esperando Auto Taxi</span>
                                </div>
                                <p className="text-[11px] text-white/75 pl-7">
                                  Apenas acepte un chofer de Auto Taxi se muestra tu Código Secreto para iniciar el viaje.
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 1. Viajes Compartidos Vinculados + Análisis Inteligente de Recogida */}
                {myLinkedSharedRides.length > 0 && (
                  <div className="space-y-3">
                    {myLinkedSharedRides.map((sol) => {
                      const cleanPhone = (sol.telefonoPasajero || '').replace(/\D/g, '');
                      const fullPhone = cleanPhone.startsWith('54') ? cleanPhone : `549${cleanPhone}`;
                      const matchedDriverObj =
                        taxis.find(
                          (t) =>
                            (sol.choferId && (t.userId === sol.choferId || t.id === sol.choferId)) ||
                            (sol.choferNombre &&
                              t.driverName.trim().toLowerCase() === sol.choferNombre.trim().toLowerCase())
                        ) || null;
                      const isDriverAssigned = sol.estado === 'aceptado' || sol.estado === 'en_camino';
                      const isViajanteBoarded = Boolean(sol.viajanteSubioVehiculo);

                      return (
                        <div
                          key={sol.id}
                          className="p-4 rounded-3xl uppa-frosted-card border-2 border-[#B7F36B]/75 shadow-[0_14px_34px_rgba(0,0,0,0.6),0_0_24px_rgba(183,243,107,0.14)] space-y-3 uppa-blur-motion"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-black text-[#B7F36B] uppercase tracking-wider flex items-center gap-1.5">
                              <Sparkles className="w-4 h-4 animate-pulse" />
                              <span>
                                {sol.esEntreViajantes
                                  ? 'Viaje Compartido · Viajante ↔ Viajante'
                                  : 'Viaje Compartido Vinculado'}
                              </span>
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {sol.viajeLaboral && sol.empresaDestino && (
                                <span className="px-2 py-0.5 rounded-lg bg-amber-300 text-[#101114] text-[10px] font-black uppercase flex items-center gap-1">
                                  <Building2 className="w-3 h-3" />
                                  <span>{sol.empresaDestino}</span>
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-lg bg-sky-300 text-[#101114] text-[10px] font-black uppercase">
                                {sol.esEntreViajantes ? 'Solo Auto Taxi' : 'Programado'}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-lg bg-[#B7F36B] text-[#101114] text-[10px] font-black uppercase">
                                {sol.estado === 'pendiente'
                                  ? 'Esperando Chofer'
                                  : `Chofer: ${sol.choferNombre || 'Asignado'}`}
                              </span>
                            </div>
                          </div>

                          {/* Progreso del Viaje con el ítem "Viaje Compartido" */}
                          <ActiveRideGlassWidget
                            solicitud={sol}
                            matchedDriver={matchedDriverObj}
                            userLocation={userLocation}
                            isViajanteViewer={true}
                            currentUserName={currentUserName}
                            nowTimestamp={nowTimestamp}
                            compact={true}
                          />

                          {/* Tarjetas por paso para el Viajante (fáciles de seguir a simple vista) */}
                          <div className="space-y-2">
                            {/* Paso 1: Equipo conectado + WhatsApp */}
                            <div className="p-3 rounded-2xl bg-[#101114]/85 border border-[#B7F36B]/45 space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-xs font-black text-[#B7F36B] flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-[#B7F36B] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                    1
                                  </span>
                                  <span>Compartís viaje con {sol.nombrePasajero}</span>
                                </span>
                                <span className="text-[10px] font-bold text-[#FFF19A]">
                                  Destino: {sol.destino}
                                </span>
                              </div>

                              {cleanPhone.length >= 6 && (
                                <a
                                  href={`https://wa.me/${fullPhone}?text=${encodeURIComponent(
                                    `Hola ${sol.nombrePasajero}! Soy ${currentUserName} (Viajante en UPPA). Ya vinculé nuestro Viaje Compartido hacia ${sol.destino} para dividir los gastos del traslado.`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full min-h-[40px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-2"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                  <span>Coordinar gastos por WhatsApp</span>
                                </a>
                              )}
                            </div>

                            {/* Paso 2: Chofer aceptado + Código de Validación (cualquiera de los Viajantes puede pasarlo) */}
                            {!isDriverAssigned ? (
                              <div className="p-3 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/70 text-xs space-y-1">
                                <div className="font-black text-[#FFF19A] flex items-center gap-2">
                                  <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                    2
                                  </span>
                                  <span>Esperando que un chofer acepte</span>
                                </div>
                                <p className="text-[11px] text-white/75 pl-7">
                                  Apenas acepte un móvil Auto Taxi se mostrará el código para validar y continuar el proceso del viaje.
                                </p>
                              </div>
                            ) : !sol.codigoValidado ? (
                              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A] shadow-[0_0_20px_rgba(255,241,154,0.16)] space-y-2.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-xs font-black text-[#FFF19A] flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                      2
                                    </span>
                                    <span>Pasale este Código al Chofer ({sol.choferNombre || 'Asignado'})</span>
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${
                                      sol.codigoEnviadoPasajero
                                        ? 'bg-[#B7F36B] text-[#101114]'
                                        : 'bg-[#FFF19A] text-[#101114]'
                                    }`}
                                  >
                                    {sol.codigoEnviadoPasajero ? 'Código enviado ✓' : 'Requerido para seguir'}
                                  </span>
                                </div>

                                <div className="flex items-center gap-3">
                                  <div className="px-3.5 py-1.5 rounded-xl bg-[#202329] border-2 border-[#FFF19A] font-mono text-xl font-black tracking-widest text-[#FFF19A] select-all shrink-0">
                                    {sol.codigoSeguridad || '----'}
                                  </div>
                                  <p className="text-[11px] text-white/85 leading-snug">
                                    El viaje solo continúa cuando alguno de los usuarios Viajante le pase este código al chofer y lo valide.
                                  </p>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playMicroSound('ui_tap');
                                      void enviarCodigoSeguridadAlChofer(
                                        sol.id,
                                        currentUserName || sol.viajanteNombre || undefined
                                      );
                                      setRideSuccessNotice('🔐 Código enviado al chofer. Apenas lo valide continúa el proceso del viaje.');
                                      setTimeout(() => setRideSuccessNotice(null), 4000);
                                    }}
                                    className={`flex-1 min-w-[160px] min-h-[42px] py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                                      sol.codigoEnviadoPasajero
                                        ? 'bg-[#B7F36B]/20 border border-[#B7F36B] text-[#B7F36B]'
                                        : 'bg-[#FFF19A] hover:bg-[#fff6b8] text-[#101114]'
                                    }`}
                                  >
                                    <Zap className="w-4 h-4 shrink-0" />
                                    <span>
                                      {sol.codigoEnviadoPasajero ? 'Enviado al chofer ✓' : 'Enviar Código en UPPA'}
                                    </span>
                                  </button>

                                  {sol.choferTelefono && (
                                    <a
                                      href={`https://wa.me/${sol.choferTelefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                                        `Hola ${sol.choferNombre || 'Chofer'}! Soy ${currentUserName || sol.viajanteNombre || 'Viajante'} (Viaje Compartido UPPA). El código para validar y continuar el viaje es: ${sol.codigoSeguridad}`
                                      )}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => {
                                        void enviarCodigoSeguridadAlChofer(
                                          sol.id,
                                          currentUserName || sol.viajanteNombre || undefined
                                        );
                                      }}
                                      className="flex-1 min-w-[180px] min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5"
                                    >
                                      <MessageCircle className="w-4 h-4" />
                                      <span>Enviar ({sol.codigoSeguridad}) por WhatsApp</span>
                                    </a>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="px-3 py-2 rounded-xl bg-[#B7F36B]/12 border border-[#B7F36B]/45 text-xs flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-black text-[#B7F36B] flex items-center gap-2">
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  <span>
                                    Paso 2 · Código {sol.codigoSeguridad} verificado ({sol.choferNombre || 'Chofer'})
                                  </span>
                                </span>
                                <span className="text-[10px] font-bold text-[#B7F36B] uppercase">
                                  Listo
                                </span>
                              </div>
                            )}

                            {/* Paso 3: Tu subida al vehículo (SOLO se habilita después de validar el código) */}
                            {!isDriverAssigned || !sol.codigoValidado ? (
                              <div className="px-3 py-2.5 rounded-2xl bg-[#101114]/45 border border-white/10 text-[11px] text-[#9299A5] flex items-center gap-2 opacity-65">
                                <span className="w-5 h-5 rounded-full bg-white/10 text-[#9299A5] text-[10px] font-black flex items-center justify-center shrink-0">
                                  3
                                </span>
                                <span>
                                  {!isDriverAssigned
                                    ? 'El botón SUBIR AL VEHICULO se habilita cuando acepte el chofer y valide el código.'
                                    : 'El proceso continúa y se habilita SUBIR AL VEHICULO apenas el chofer valide el código.'}
                                </span>
                              </div>
                            ) : isViajanteBoarded ? (
                              <div className="p-3 rounded-2xl bg-[#B7F36B]/15 border-2 border-[#B7F36B] text-[#B7F36B] text-xs font-black flex items-center justify-between gap-2 flex-wrap">
                                <span className="flex items-center gap-2">
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  <span>Paso 3 · ¡Ya subiste al vehículo! Rumbo a {sol.destino}</span>
                                </span>
                                <span className="px-2 py-0.5 rounded bg-[#B7F36B] text-[#101114] text-[10px] uppercase">
                                  A bordo
                                </span>
                              </div>
                            ) : (
                              <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.18)] space-y-2.5">
                                <div className="flex items-center gap-2 text-xs font-black text-sky-300">
                                  <span className="w-5 h-5 rounded-full bg-sky-300 text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                    3
                                  </span>
                                  <span>¡Código validado! Tocá cuando subas al vehículo</span>
                                </div>
                                <p className="text-[11px] text-white/80 leading-snug">
                                  Cuando subas al móvil de <strong className="text-white">{sol.choferNombre || 'tu chofer'}</strong>, apretá este botón para avanzar el viaje hasta finalizar:
                                </p>
                                <button
                                  type="button"
                                  disabled={boardingSolicitudId === sol.id}
                                  onClick={() => handleViajanteBoardVehicle(sol)}
                                  title="Confirmar que subiste al vehículo para cumplir el ítem Viaje Compartido y avanzar con el viaje"
                                  className={`w-full min-h-[46px] py-2.5 px-4 rounded-2xl uppa-cta-green font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all duration-200 hover:brightness-110 hover:-translate-y-0.5 hover:shadow-[0_0_24px_rgba(183,243,107,0.75)] active:translate-y-0 disabled:opacity-50 ${
                                    boardingSolicitudId === sol.id ? '' : 'uppa-subir-vehiculo-titilando'
                                  }`}
                                >
                                  {boardingSolicitudId !== sol.id && (
                                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#101114] opacity-75" />
                                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#101114]" />
                                    </span>
                                  )}
                                  <Car className="w-4 h-4 shrink-0" />
                                  <span>
                                    {boardingSolicitudId === sol.id
                                      ? 'Confirmando subida...'
                                      : 'SUBIR AL VEHICULO'}
                                  </span>
                                </button>
                              </div>
                            )}
                            {/* Paso 4: Llegada a destino */}
                            <div
                              className={`px-3 py-2 rounded-2xl border text-[11px] flex items-center gap-2 ${
                                isViajanteBoarded && sol.codigoValidado
                                  ? 'bg-[#B7F36B]/10 border-[#B7F36B]/45 text-white font-bold'
                                  : 'bg-[#101114]/45 border-white/10 text-[#9299A5] opacity-65'
                              }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                                  isViajanteBoarded && sol.codigoValidado
                                    ? 'bg-[#B7F36B] text-[#101114]'
                                    : 'bg-white/10 text-[#9299A5]'
                                }`}
                              >
                                4
                              </span>
                              <span>
                                Llegada a <strong className="text-[#FFF19A]">{sol.destino}</strong> · El chofer finaliza al llegar.
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 2. Formulario: Agendar Viaje Programado (se oculta automáticamente al agendar) */}
                <div ref={viajanteScheduleFormRef}>
                  {isScheduleFormOpen && (
                    <div
                      data-surface-theme={formTheme}
                      className={`p-4 rounded-3xl uppa-frosted-card border border-white/20 space-y-3.5 uppa-blur-pop uppa-theme-surface ${
                        isFormLight ? 'uppa-light-surface' : ''
                      }`}
                    >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-[#FFF19A]" />
                        <span>Agendar Viaje Programado</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <SmartThemeSwitch
                          isLight={isFormLight}
                          onToggle={toggleFormTheme}
                          compact
                        />
                        <span className="px-2 py-0.5 rounded bg-[#101114] border border-[#FFF19A]/40 text-[#FFF19A] text-[10px] font-black">
                          {getSpanishDayOfWeek(vpFecha)}
                        </span>
                      </div>
                    </div>

                    <form onSubmit={handleCreateViajeProgramado} className="space-y-3">
                      <div className="p-3 rounded-2xl bg-[#101114] border border-white/15 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[10.5px] font-black text-[#B7F36B] uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-4 h-4 rounded-full bg-[#B7F36B] text-[#101114] text-[9px] font-black flex items-center justify-center shrink-0">
                              1
                            </span>
                            <span>Tus Datos</span>
                          </span>
                          <span className="text-[10px] text-[#9299A5]">
                            DNI privado hasta aceptar viaje
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10.5px] font-bold text-white mb-1">
                              Nombre del Viajante *
                            </label>
                            <input
                              type="text"
                              required
                              value={vpNombre}
                              onChange={(e) => setVpNombre(e.target.value)}
                              placeholder="Ej: Lucas Fernández"
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#202329] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10.5px] font-bold text-white mb-1">
                              DNI del Viajante *
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              required
                              maxLength={10}
                              value={vpDni}
                              onChange={(e) => setVpDni(normalizeDni(e.target.value))}
                              placeholder="Ej: 39123456"
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#202329] border border-white/15 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#101114]/70 border border-white/10 space-y-2.5">
                        <div className="text-[10.5px] font-black text-[#FFF19A] uppercase tracking-wider flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full bg-[#FFF19A] text-[#101114] text-[9px] font-black flex items-center justify-center shrink-0">
                            2
                          </span>
                          <span>¿Cuándo y dónde viajás?</span>
                        </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#9299A5] mb-1">Fecha</label>
                          <input
                            type="date"
                            required
                            value={vpFecha}
                            onChange={(e) => setVpFecha(e.target.value)}
                            className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#101114] border border-white/15 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#9299A5] mb-1">Hora</label>
                          <input
                            type="time"
                            required
                            value={vpHora}
                            onChange={(e) => setVpHora(e.target.value)}
                            className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#101114] border border-white/15 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[10.5px] font-bold text-[#9299A5] mb-1">Día Detectado</label>
                          <div className="min-h-[40px] px-3 rounded-xl bg-[#101114] border border-[#B7F36B]/40 text-xs font-black text-[#B7F36B] flex items-center">
                            {getSpanishDayOfWeek(vpFecha)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between mb-1 gap-1">
                            <label className="text-[10.5px] font-bold text-white">
                              Dirección donde esperás el transporte *
                            </label>
                            {userLocation?.address && (
                              <button
                                type="button"
                                onClick={() => setVpOrigen(userLocation.address || '')}
                                className="text-[10px] font-bold text-[#B7F36B] hover:underline cursor-pointer shrink-0"
                              >
                                Usar GPS
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            required
                            value={vpOrigen}
                            onChange={(e) => setVpOrigen(e.target.value)}
                            placeholder="Ej: Av. Rocca 450 esq. 25 de Mayo, Campana"
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#101114] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-white mb-1">Tu Destino *</label>
                          <input
                            type="text"
                            required
                            value={vpDestino}
                            onChange={(e) => setVpDestino(e.target.value)}
                            placeholder="Ej: Centro de Campana, Plaza Eduardo Costa..."
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#101114] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                          />
                        </div>
                      </div>

                      {/* Opción deslizable: Viaje Compartido por GPS entre Viajantes (Solo Auto Taxi) */}
                      <div
                        className={`p-3 rounded-xl border-2 transition-all space-y-2 ${
                          vpViajeCompartido
                            ? 'bg-[#B7F36B]/10 border-[#B7F36B] shadow-[0_0_16px_rgba(183,243,107,0.16)]'
                            : 'bg-[#101114] border-white/15 hover:border-[#B7F36B]/40'
                        }`}
                      >
                        <button
                          type="button"
                          role="switch"
                          aria-checked={vpViajeCompartido}
                          onClick={() => setVpViajeCompartido((prev) => !prev)}
                          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                vpViajeCompartido
                                  ? 'bg-[#B7F36B] text-[#101114]'
                                  : 'bg-[#202329] text-[#9299A5]'
                              }`}
                            >
                              <Users className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black text-white">Viaje Compartido</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                    vpViajeCompartido
                                      ? 'bg-[#B7F36B] text-[#101114]'
                                      : 'bg-[#202329] text-[#9299A5]'
                                  }`}
                                >
                                  {vpViajeCompartido ? 'Activado · Solo Auto Taxi' : 'Desactivado'}
                                </span>
                              </div>
                              <p className="text-[10.5px] text-[#9299A5] leading-snug mt-0.5">
                                {vpViajeCompartido
                                  ? 'Busca compatibilidad por destino GPS con otro Viajante (ej. Centro de Campana ↔ Plaza Eduardo Costa). Si ambos aceptan, se publica automáticamente solo para Auto Taxi.'
                                  : 'Deslizá para activar el cruce inteligente por destino GPS con otros Viajantes y ahorrar en el viaje.'}
                              </p>
                            </div>
                          </div>
                          <div
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                              vpViajeCompartido
                                ? 'bg-[#B7F36B] justify-end'
                                : 'bg-[#202329] border border-white/20 justify-start'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-[#101114] shadow" />
                          </div>
                        </button>

                        {vpViajeCompartido && peerViajanteCompatibles.length > 0 && (
                          <div className="p-2 rounded-lg bg-[#101114]/90 border border-[#B7F36B]/55 flex items-start gap-2 text-[10.5px]">
                            <Sparkles className="w-3.5 h-3.5 text-[#B7F36B] shrink-0 mt-0.5 animate-pulse" />
                            <div className="min-w-0">
                              <span className="font-black text-[#B7F36B] block">
                                ¡Destino GPS compatible con {peerViajanteCompatibles[0].peer.viajanteNombre} (
                                {peerViajanteCompatibles[0].bestRef?.match.score || 85}%)!
                              </span>
                              <span className="text-white/80">
                                Va hacia {peerViajanteCompatibles[0].peer.destino} · Podés proponer compartir abajo en &quot;Viajantes Compatibles por Destino GPS&quot;.
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Campo opcional: Viajes Laborales + Empresa de Destino */}
                      <div
                        className={`p-3 rounded-xl border transition-all space-y-2 ${
                          vpViajeLaboral || vpEmpresaDestino.trim()
                            ? 'bg-amber-400/10 border-amber-300/65'
                            : 'bg-[#101114] border-white/15'
                        }`}
                      >
                        <button
                          type="button"
                          role="switch"
                          aria-checked={vpViajeLaboral}
                          onClick={() => setVpViajeLaboral((prev) => !prev)}
                          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                vpViajeLaboral || vpEmpresaDestino.trim()
                                  ? 'bg-amber-300 text-[#101114]'
                                  : 'bg-[#202329] text-amber-200/80'
                              }`}
                            >
                              <Building2 className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black text-white">Viajes Laborales</span>
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-300/20 border border-amber-300/40 text-amber-200">
                                  Opcional
                                </span>
                              </div>
                              <p className="text-[10.5px] text-[#9299A5] leading-snug mt-0.5">
                                Indicá la empresa donde trabajás o vas para unirte con compañeros que viajan al mismo lugar y ahorrar tarifa.
                              </p>
                            </div>
                          </div>
                          <div
                            className={`w-10 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                              vpViajeLaboral || vpEmpresaDestino.trim()
                                ? 'bg-amber-300 justify-end'
                                : 'bg-[#202329] border border-white/20 justify-start'
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full bg-[#101114]" />
                          </div>
                        </button>

                        {(vpViajeLaboral || vpEmpresaDestino.trim().length > 0) && (
                          <div className="pt-1">
                            <label className="block text-[10.5px] font-bold text-amber-200 mb-1">
                              Empresa de destino (Opcional)
                            </label>
                            <input
                              type="text"
                              value={vpEmpresaDestino}
                              onChange={(e) => {
                                setVpEmpresaDestino(e.target.value);
                                if (e.target.value.trim() && !vpViajeLaboral) {
                                  setVpViajeLaboral(true);
                                }
                              }}
                              placeholder="Ej: Tenaris Siderca, Axion Energy, Toyota, Parque Industrial..."
                              className="w-full min-h-[38px] px-3 rounded-xl bg-[#202329] border border-amber-300/45 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-amber-300"
                            />
                          </div>
                        )}
                      </div>
                      </div>

                      <div className="text-[10.5px] font-black text-sky-300 uppercase tracking-wider flex items-center gap-1.5 pt-0.5">
                        <span className="w-4 h-4 rounded-full bg-sky-300 text-[#101114] text-[9px] font-black flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span>Contacto y SOS opcional</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#9299A5] mb-1">WhatsApp de contacto</label>
                          <input
                            type="tel"
                            value={vpPhone}
                            onChange={(e) => setVpPhone(e.target.value)}
                            placeholder="Ej: 3489 123456"
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#101114] border border-white/15 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-[#9299A5] mb-1">Notas (Opcional)</label>
                          <input
                            type="text"
                            value={vpNotas}
                            onChange={(e) => setVpNotas(e.target.value)}
                            placeholder="Ej: Salgo puntual, repartimos peaje/tarifa"
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#101114] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10.5px] font-bold text-white mb-1 flex items-center gap-1.5 flex-wrap">
                          <span>Número SOS de Emergencia</span>
                          <span className="text-[10px] font-semibold text-[#9299A5]">
                            (Opcional · Amigo, pariente, etc.)
                          </span>
                        </label>
                        <input
                          type="tel"
                          value={vpSosPhone}
                          onChange={(e) => setVpSosPhone(e.target.value)}
                          placeholder="Ej: 3489 654321 (dejar vacío para no activar SOS)"
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#101114] border border-red-500/35 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-red-400"
                        />
                        <p className="text-[10px] text-[#9299A5] mt-1">
                          Opcional: si cargás un contacto SOS, el botón rojo SOS del panel abrirá WhatsApp directo a este número.
                        </p>
                      </div>

                      <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#101114] border border-[#B7F36B]/40 cursor-pointer select-none text-xs">
                        <input
                          type="checkbox"
                          checked={vpPublicarSegundoPlano}
                          onChange={(e) => setVpPublicarSegundoPlano(e.target.checked)}
                          className="w-4 h-4 accent-[#B7F36B] cursor-pointer"
                        />
                        <span className="text-white font-semibold">
                          Publicar en segundo plano para emparejamiento automático por destino GPS con Viajantes y Pasajeros
                        </span>
                      </label>

                      <div
                        className={`p-3 rounded-xl border transition-all ${
                          vpAceptaPoliticas
                            ? 'bg-[#101114] border-[#FFF19A]'
                            : 'bg-[#101114] border-white/15 hover:border-[#FFF19A]/40'
                        }`}
                      >
                        <label className="flex items-start gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={vpAceptaPoliticas}
                            onChange={(e) => setVpAceptaPoliticas(e.target.checked)}
                            className="mt-0.5 w-4 h-4 accent-[#FFF19A] cursor-pointer"
                          />
                          <div className="text-xs text-[#9299A5] leading-snug">
                            <span className="text-white">He leído y acepto obligatoriamente la </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsPoliticasOpen(true);
                              }}
                              className="font-bold text-[#FFF19A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldAlert className="w-3.5 h-3.5 text-[#FFF19A]" />
                              <span>Política &amp; Descargo</span>
                            </button>
                            <span className="block text-[10px] text-[#9299A5] mt-0.5">
                              Obligatorio cada vez que agendás o publicás un viaje como Viajante.
                            </span>
                          </div>
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={
                          isSavingViajeProg ||
                          !vpAceptaPoliticas ||
                          vpNombre.trim().length < 2 ||
                          !isValidDni(vpDni) ||
                          vpOrigen.trim().length < 3 ||
                          !vpDestino.trim()
                        }
                        className="w-full min-h-[42px] rounded-xl uppa-cta-yellow font-black text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Calendar className="w-4 h-4" />
                        <span>{isSavingViajeProg ? 'Guardando en Base de Datos...' : 'Guardar Viaje Programado'}</span>
                      </button>
                    </form>
                  </div>
                  )}
                </div>

                {/* 2B. Tus Viajes Programados (permanece visible en primer plano al ocultarse la agenda) */}
                {myViajesProgramados.length > 0 && (
                  <div className="p-4 rounded-3xl uppa-frosted-card border border-[#FFF19A]/45 space-y-2.5 uppa-blur-motion">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-black uppercase tracking-wider text-[#FFF19A] flex items-center gap-1.5">
                        <Calendar className="w-4 h-4" />
                        <span>Tus Viajes Programados ({myViajesProgramados.length})</span>
                      </span>
                      <span className="text-[10px] font-semibold text-[#9299A5]">
                        Se eliminan automáticamente tras 20 min de guardados
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {myViajesProgramados.map((vp) => {
                        const remSec = getViajeProgramadoRemainingSeconds(vp, nowTimestamp);
                        const remMin = Math.floor(remSec / 60);
                        const remS = remSec % 60;
                        const remLabel = `${remMin}:${remS.toString().padStart(2, '0')}`;
                        const vpTestigo = viajanteCompatInfo.perViaje[vp.id] || { status: 'esperando' };
                        return (
                          <div
                            key={vp.id}
                            className={`p-2.5 rounded-xl bg-[#101114] border-2 text-xs flex items-start justify-between gap-2 transition-all ${
                              vpTestigo.status === 'compatible'
                                ? 'border-amber-400 uppa-viajante-testigo-amber'
                                : vpTestigo.status === 'emparejado' || vp.estado === 'emparejado'
                                ? 'border-[#B7F36B] uppa-viajante-testigo-green'
                                : 'border-white/15'
                            }`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-black text-[#FFF19A]">
                                  {vp.diaSemana} {vp.fecha} · {vp.hora} hs
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase inline-flex items-center gap-1 ${
                                    vpTestigo.status === 'compatible'
                                      ? 'bg-amber-400 text-[#101114]'
                                      : vpTestigo.status === 'emparejado' || vp.estado === 'emparejado'
                                      ? 'bg-[#B7F36B] text-[#101114]'
                                      : vp.publicadoSegundoPlano
                                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                                      : 'bg-[#202329] text-[#9299A5]'
                                  }`}
                                >
                                  <span
                                    className={`w-2 h-2 rounded-full ${
                                      vpTestigo.status === 'compatible'
                                        ? 'bg-[#101114] animate-ping'
                                        : vpTestigo.status === 'emparejado' || vp.estado === 'emparejado'
                                        ? 'bg-[#101114]'
                                        : 'bg-sky-300 animate-pulse'
                                    }`}
                                  />
                                  <span>
                                    {vpTestigo.status === 'compatible'
                                      ? `Testigo Compatible ${vpTestigo.score || ''}%`
                                      : vpTestigo.status === 'emparejado' || vp.estado === 'emparejado'
                                      ? 'Testigo Emparejado'
                                      : vp.publicadoSegundoPlano
                                      ? 'Testigo en espera'
                                      : 'Privado'}
                                  </span>
                                </span>
                                {vp.viajeCompartido !== false && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-[#B7F36B]/15 border border-[#B7F36B]/45 text-[#B7F36B]">
                                    Viaje Compartido
                                  </span>
                                )}
                                {vp.viajeLaboral && vp.empresaDestino && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-amber-300/20 border border-amber-300/45 text-amber-200 inline-flex items-center gap-1">
                                    <Building2 className="w-2.5 h-2.5" />
                                    <span>{vp.empresaDestino}</span>
                                  </span>
                                )}
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                                    remSec <= 180
                                      ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                                      : 'bg-[#202329] text-[#9299A5]'
                                  }`}
                                  title="Tiempo restante antes de que este viaje programado se elimine automáticamente (20 min)"
                                >
                                  ⏱ {remLabel}
                                </span>
                              </div>
                              <p className="text-[11px] text-white truncate">
                                📍 {vp.direccionEspera || vp.origen} ➔ {vp.destino}
                              </p>
                              {vpTestigo.status === 'compatible' && vpTestigo.hasIncomingProposal && vpTestigo.peerViajanteNombre && (
                                <p className="text-[10.5px] font-bold text-amber-300 truncate">
                                  🤝 Propuesta de {vpTestigo.peerViajanteNombre} para Auto Taxi ➔{' '}
                                  {vpTestigo.peerDestino || vp.destino}
                                </p>
                              )}
                              {vpTestigo.status === 'compatible' && !vpTestigo.hasIncomingProposal && vpTestigo.peerViajanteNombre && (
                                <p className="text-[10.5px] font-bold text-amber-300 truncate">
                                  📍 Viajante {vpTestigo.peerViajanteNombre} compatible por GPS ➔{' '}
                                  {vpTestigo.peerDestino}
                                </p>
                              )}
                              {vpTestigo.status === 'compatible' && !vpTestigo.peerViajanteNombre && vpTestigo.pasajeroNombre && (
                                <p className="text-[10.5px] font-bold text-amber-300 truncate">
                                  🔔 Pasajero {vpTestigo.pasajeroNombre} aceptó Viaje Compartido ➔{' '}
                                  {vpTestigo.pasajeroDestino}
                                </p>
                              )}
                              {vpTestigo.status === 'emparejado' && vpTestigo.pasajeroNombre && (
                                <p className="text-[10.5px] font-bold text-[#B7F36B] truncate">
                                  ✅ Compartiendo viaje con {vpTestigo.pasajeroNombre}
                                </p>
                              )}
                              <p className="text-[10px] text-[#9299A5] truncate">
                                Viajante: {vp.viajanteNombre} · {vp.viajanteDni ? 'DNI verificado (privado)' : 'Sin DNI'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => cancelarViajeProgramado(vp.id)}
                              title="Eliminar viaje programado"
                              className="p-1.5 rounded-lg bg-[#202329] text-[#9299A5] hover:text-rose-400 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2C. Compatibilidad GPS entre Viajantes (Viaje Compartido Solo Auto Taxi) */}
                {peerViajanteCompatibles.length > 0 && (
                  <div className="p-4 rounded-3xl uppa-frosted-card border-2 border-sky-400/55 space-y-3 uppa-blur-motion">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                        <Users className="w-4 h-4 text-sky-300" />
                        <span>Viajantes Compatibles por Destino GPS ({peerViajanteCompatibles.length})</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-sky-400/20 border border-sky-300/50 text-sky-200 text-[10px] font-black uppercase">
                        Auto Taxi Exclusivo
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {peerViajanteCompatibles.map(({ peer, bestRef }) => {
                        const matchScore = bestRef?.match.score || 75;
                        const distDestKm = bestRef?.match.distanciaEntreDestinosKm ?? null;
                        const distDestText =
                          distDestKm !== null
                            ? distDestKm < 1
                              ? `${Math.max(50, Math.round(distDestKm * 1000))} m por GPS`
                              : `${distDestKm} km por GPS`
                            : 'Destino compatible';
                        const isPendingMine =
                          peer.propuestaEstado === 'pendiente' &&
                          Boolean(currentUserId && peer.propuestaViajanteId === currentUserId);
                        const myRefVp =
                          bestRef?.myVp && bestRef.myVp.id !== 'form-preview-vp' ? bestRef.myVp : null;
                        const resolvedPeerNombre = (
                          peerLinkNombreMap[peer.id] ??
                          myRefVp?.viajanteNombre ??
                          vpNombre
                        ).trim();
                        const resolvedPeerDni = normalizeDni(
                          peerLinkDniMap[peer.id] ??
                            myRefVp?.viajanteDni ??
                            vpDni ??
                            myViajesProgramados.find((v) => Boolean(v.viajanteDni))?.viajanteDni
                        );
                        const resolvedPeerOrigin = (
                          peerLinkOrigenMap[peer.id] ??
                          myRefVp?.direccionEspera ??
                          vpOrigen ??
                          userLocation?.address ??
                          ''
                        ).trim();
                        const canPropose =
                          !isPendingMine &&
                          proposingVpId !== peer.id &&
                          Boolean(peerLinkAceptaMap[peer.id]) &&
                          resolvedPeerNombre.length >= 2 &&
                          isValidDni(resolvedPeerDni) &&
                          resolvedPeerOrigin.length >= 3;

                        return (
                          <div
                            key={`peer-${peer.id}`}
                            className="p-3.5 rounded-2xl bg-[#101114] border-2 border-sky-400/65 shadow-[0_0_20px_rgba(56,189,248,0.14)] space-y-2.5 flex flex-col justify-between"
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-black text-white text-xs flex items-center gap-1.5">
                                  <Users className="w-4 h-4 text-sky-300" />
                                  <span>{peer.viajanteNombre}</span>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-[#B7F36B] text-[#101114] font-black text-[10px] flex items-center gap-1">
                                  <Sparkles className="w-3 h-3" />
                                  <span>{matchScore}% Coincidencia</span>
                                </span>
                              </div>

                              <div className="text-[11px] space-y-1">
                                <p className="text-white">
                                  📍 Espera en: <strong>{peer.direccionEspera || peer.origen}</strong>
                                </p>
                                <p className="text-[#FFF19A] font-bold">
                                  🏁 Destino: {peer.destino}{' '}
                                  <span className="text-sky-300 font-normal">({distDestText})</span>
                                </p>
                                <p className="text-[10.5px] text-[#9299A5]">
                                  🕒 {peer.diaSemana} {peer.fecha} · {peer.hora} hs
                                </p>
                                {peer.viajeLaboral && peer.empresaDestino && (
                                  <p className="text-[11px] text-amber-200 font-bold flex items-center gap-1">
                                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>Viaje Laboral: {peer.empresaDestino}</span>
                                  </p>
                                )}
                              </div>

                              {bestRef && (
                                <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-400/35 text-[10.5px] text-sky-200">
                                  {bestRef.match.razones.join(' · ')}
                                </div>
                              )}

                              <div className="p-2 rounded-xl bg-[#202329]/80 border border-white/10 text-[10.5px] text-[#9299A5] flex items-center gap-1.5">
                                <Lock className="w-3 h-3 text-[#FFF19A] shrink-0" />
                                <span>
                                  DNI oculto hasta acuerdo mutuo. Al confirmar ambos se publica automáticamente solo para Auto Taxi.
                                </span>
                              </div>

                              {!isPendingMine && (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    <div>
                                      <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                        Tu Nombre *
                                      </label>
                                      <input
                                        type="text"
                                        value={
                                          peerLinkNombreMap[peer.id] ??
                                          myRefVp?.viajanteNombre ??
                                          vpNombre
                                        }
                                        onChange={(e) =>
                                          setPeerLinkNombreMap((prev) => ({
                                            ...prev,
                                            [peer.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="Nombre completo"
                                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-white/15 text-[11px] text-white focus:outline-none focus:border-sky-300"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                        Tu DNI *
                                      </label>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={10}
                                        value={
                                          peerLinkDniMap[peer.id] ??
                                          myRefVp?.viajanteDni ??
                                          vpDni
                                        }
                                        onChange={(e) =>
                                          setPeerLinkDniMap((prev) => ({
                                            ...prev,
                                            [peer.id]: normalizeDni(e.target.value),
                                          }))
                                        }
                                        placeholder="Ej: 39123456"
                                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-white/15 text-[11px] text-white font-mono focus:outline-none focus:border-sky-300"
                                      />
                                    </div>
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                      Dirección donde esperás el Auto Taxi *
                                    </label>
                                    <input
                                      type="text"
                                      value={
                                        peerLinkOrigenMap[peer.id] ??
                                        myRefVp?.direccionEspera ??
                                        vpOrigen ??
                                        userLocation?.address ??
                                        ''
                                      }
                                      onChange={(e) =>
                                        setPeerLinkOrigenMap((prev) => ({
                                          ...prev,
                                          [peer.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Ej: Av. Rocca 450, Campana"
                                      className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-white/15 text-[11px] text-white focus:outline-none focus:border-sky-300"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                      Número SOS de Emergencia (Opcional)
                                    </label>
                                    <input
                                      type="tel"
                                      value={
                                        peerLinkSosMap[peer.id] ??
                                        myRefVp?.viajanteSosTelefono ??
                                        vpSosPhone
                                      }
                                      onChange={(e) =>
                                        setPeerLinkSosMap((prev) => ({
                                          ...prev,
                                          [peer.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Ej: 3489 654321"
                                      className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-red-500/35 text-[11px] text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-red-400"
                                    />
                                  </div>

                                  <div
                                    className={`p-2.5 rounded-xl border transition-all ${
                                      peerLinkAceptaMap[peer.id]
                                        ? 'bg-[#202329] border-[#FFF19A]'
                                        : 'bg-[#202329] border-white/15 hover:border-[#FFF19A]/40'
                                    }`}
                                  >
                                    <label className="flex items-start gap-2 cursor-pointer select-none">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(peerLinkAceptaMap[peer.id])}
                                        onChange={(e) =>
                                          setPeerLinkAceptaMap((prev) => ({
                                            ...prev,
                                            [peer.id]: e.target.checked,
                                          }))
                                        }
                                        className="mt-0.5 w-4 h-4 accent-[#FFF19A] cursor-pointer"
                                      />
                                      <span className="text-[11px] text-white leading-snug">
                                        Acepto obligatoriamente la{' '}
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setIsPoliticasOpen(true);
                                          }}
                                          className="font-bold text-[#FFF19A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <ShieldAlert className="w-3 h-3 text-[#FFF19A]" />
                                          <span>Política &amp; Descargo</span>
                                        </button>{' '}
                                        para este viaje compartido.
                                      </span>
                                    </label>
                                  </div>
                                </>
                              )}
                            </div>

                            {isPendingMine ? (
                              <div className="w-full min-h-[42px] py-2 px-3 rounded-xl bg-amber-400/20 border border-amber-300/60 text-amber-200 font-black text-xs flex items-center justify-center gap-1.5">
                                <Clock className="w-4 h-4 animate-spin" />
                                <span>Propuesta enviada · Esperando que {peer.viajanteNombre} confirme</span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={!canPropose}
                                onClick={() =>
                                  handleProposePeerViaje(peer, myRefVp, matchScore, distDestKm)
                                }
                                className="w-full min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Car className="w-4 h-4" />
                                <span>
                                  {proposingVpId === peer.id
                                    ? 'Enviando propuesta...'
                                    : 'Acordar Viaje Compartido (Solo Auto)'}
                                </span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 3. Feed Inteligente: Viajes Compartidos Publicados por Pasajeros */}
                <div
                  ref={compatFeedRef}
                  className="p-4 rounded-3xl uppa-frosted-card border border-[#FFF19A]/40 space-y-3 uppa-blur-motion"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-black text-white flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#B7F36B]" />
                      <span>Viajes Compartidos Disponibles ({viajeCompartidoDisponibles.length})</span>
                    </span>
                    <span className="text-[10px] font-bold text-[#9299A5]">
                      Emparejamiento inteligente en vivo
                    </span>
                  </div>

                  {viajeCompartidoDisponibles.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-[#101114] border border-white/10 text-center text-xs text-[#9299A5]">
                      {activeAutoCountForShare === 0 ? (
                        <>
                          No hay prestadores con <strong className="text-white">Auto Taxi</strong> activos en este momento. Podés publicar y agendar tu viaje arriba; el{' '}
                          <strong className="text-[#B7F36B]">Viaje Compartido</strong> se habilitará cuando exista al menos 1 Auto Taxi activo y un Pasajero pida Auto Taxi compartido.
                        </>
                      ) : (
                        <>
                          No hay pedidos de <strong className="text-white">Auto Taxi</strong> publicados como{' '}
                          <strong className="text-white">Viaje Compartido</strong> en este momento. Cuando un pasajero pida Auto Taxi y active &quot;Viaje Compartido&quot;, aparecerá aquí automáticamente.
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {viajeCompartidoDisponibles.map(({ sol, bestMatch, pickupPreview, vOriginText, vCoords }) => {
                        const remainingSec = getSolicitudRemainingSeconds(sol, nowTimestamp);
                        const mins = Math.floor(remainingSec / 60);
                        const secs = remainingSec % 60;
                        return (
                          <div
                            key={sol.id}
                            className={`p-3.5 rounded-2xl bg-[#101114] border-2 space-y-2.5 flex flex-col justify-between ${
                              bestMatch ? 'border-[#B7F36B] shadow-[0_0_20px_rgba(183,243,107,0.16)]' : 'border-white/15'
                            }`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-black text-white text-xs flex items-center gap-1.5">
                                  {sol.tipoVehiculoRequerido === 'moto' ? (
                                    <Bike className="w-4 h-4 text-[#FFF19A]" />
                                  ) : (
                                    <Car className="w-4 h-4 text-[#B7F36B]" />
                                  )}
                                  <span>{sol.nombrePasajero}</span>
                                </span>
                                {bestMatch ? (
                                  <span className="px-2 py-0.5 rounded-md bg-[#B7F36B] text-[#101114] font-black text-[10px] flex items-center gap-1">
                                    <Sparkles className="w-3 h-3" />
                                    <span>{bestMatch.match.score}% Coincidencia</span>
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-[#FFF19A]/15 border border-[#FFF19A]/40 text-[#FFF19A] font-black text-[10px]">
                                    {sol.estado === 'pendiente' ? `${mins}:${secs.toString().padStart(2, '0')}` : 'Chofer asignado'}
                                  </span>
                                )}
                              </div>

                              <div className="text-[11px] space-y-1">
                                <p className="text-white">
                                  📍 Pasajero en: <strong>{sol.origen}</strong>
                                </p>
                                <p className="text-[#FFF19A] font-bold">🏁 Destino: {sol.destino}</p>
                              </div>

                              {bestMatch && (
                                <div className="p-2 rounded-xl bg-[#B7F36B]/10 border border-[#B7F36B]/40 text-[10.5px] text-[#B7F36B]">
                                  <span className="font-black block">
                                    Emparejado con tu viaje del {bestMatch.vp.diaSemana} {bestMatch.vp.fecha} ({bestMatch.vp.hora} hs)
                                  </span>
                                  <span className="text-white/80">{bestMatch.match.razones.join(' · ')}</span>
                                </div>
                              )}

                              <div className="p-2 rounded-xl bg-[#202329]/80 border border-white/10 text-[10.5px] text-[#9299A5] flex items-center gap-1.5">
                                <Lock className="w-3 h-3 text-[#FFF19A] shrink-0" />
                                <span>
                                  Identidades por DNI protegidas hasta que vos y el prestador acepten el viaje.
                                </span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                <div>
                                  <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                    Tu Nombre *
                                  </label>
                                  <input
                                    type="text"
                                    value={viajanteLinkNombreMap[sol.id] ?? bestMatch?.vp.viajanteNombre ?? vpNombre}
                                    onChange={(e) =>
                                      setViajanteLinkNombreMap((prev) => ({ ...prev, [sol.id]: e.target.value }))
                                    }
                                    placeholder="Nombre completo"
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-white/15 text-[11px] text-white focus:outline-none focus:border-[#B7F36B]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                    Tu DNI *
                                  </label>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={10}
                                    value={viajanteLinkDniMap[sol.id] ?? bestMatch?.vp.viajanteDni ?? vpDni}
                                    onChange={(e) =>
                                      setViajanteLinkDniMap((prev) => ({
                                        ...prev,
                                        [sol.id]: normalizeDni(e.target.value),
                                      }))
                                    }
                                    placeholder="Ej: 39123456"
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-white/15 text-[11px] text-white font-mono focus:outline-none focus:border-[#B7F36B]"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                  Dirección donde estarás esperando el transporte:
                                </label>
                                <input
                                  type="text"
                                  value={viajanteOrigenOverride[sol.id] ?? bestMatch?.vp.direccionEspera ?? vOriginText}
                                  onChange={(e) =>
                                    setViajanteOrigenOverride((prev) => ({ ...prev, [sol.id]: e.target.value }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-white/15 text-[11px] text-white focus:outline-none focus:border-[#B7F36B]"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-[#9299A5] mb-1">
                                  Número SOS de Emergencia (Opcional · Amigo, pariente, etc.):
                                </label>
                                <input
                                  type="tel"
                                  value={
                                    viajanteLinkSosMap[sol.id] ??
                                    bestMatch?.vp.viajanteSosTelefono ??
                                    vpSosPhone
                                  }
                                  onChange={(e) =>
                                    setViajanteLinkSosMap((prev) => ({
                                      ...prev,
                                      [sol.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Ej: 3489 654321 (dejar vacío para no activar botón SOS)"
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#202329] border border-red-500/35 text-[11px] text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-red-400"
                                />
                              </div>

                              <div className="p-2 rounded-xl bg-[#202329] border border-white/10 text-[10.5px] space-y-1">
                                <div className="font-black text-[#FFF19A] flex items-center justify-between gap-1">
                                  <span className="flex items-center gap-1">
                                    <Route className="w-3.5 h-3.5" />
                                    <span>Orden Sugerido:</span>
                                  </span>
                                  {pickupPreview.ahorroEstimadoKm > 0 && (
                                    <span className="text-[#B7F36B] font-mono">-{pickupPreview.ahorroEstimadoKm} km</span>
                                  )}
                                </div>
                                <div className="text-white font-bold">
                                  1° Buscar a <span className="text-[#B7F36B]">{pickupPreview.primerPunto.nombre}</span> ➔ 2°{' '}
                                  {pickupPreview.segundoPunto.nombre}
                                </div>
                                <p className="text-[10px] text-[#9299A5] leading-snug">{pickupPreview.razon}</p>
                              </div>
                            </div>

                            <div
                              className={`p-2.5 rounded-xl border transition-all ${
                                viajanteLinkAceptaMap[sol.id]
                                  ? 'bg-[#202329] border-[#FFF19A]'
                                  : 'bg-[#202329] border-white/15 hover:border-[#FFF19A]/40'
                              }`}
                            >
                              <label className="flex items-start gap-2 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={Boolean(viajanteLinkAceptaMap[sol.id])}
                                  onChange={(e) =>
                                    setViajanteLinkAceptaMap((prev) => ({
                                      ...prev,
                                      [sol.id]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5 w-4 h-4 accent-[#FFF19A] cursor-pointer"
                                />
                                <span className="text-[11px] text-white leading-snug">
                                  Acepto obligatoriamente la{' '}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setIsPoliticasOpen(true);
                                    }}
                                    className="font-bold text-[#FFF19A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <ShieldAlert className="w-3 h-3 text-[#FFF19A]" />
                                    <span>Política &amp; Descargo</span>
                                  </button>{' '}
                                  para este viaje compartido.
                                </span>
                              </label>
                            </div>

                            {(() => {
                              const resolvedLinkName = (
                                viajanteLinkNombreMap[sol.id] ??
                                bestMatch?.vp.viajanteNombre ??
                                vpNombre
                              ).trim();
                              const resolvedLinkDni = normalizeDni(
                                viajanteLinkDniMap[sol.id] ??
                                  bestMatch?.vp.viajanteDni ??
                                  vpDni ??
                                  myViajesProgramados.find((v) => Boolean(v.viajanteDni))?.viajanteDni
                              );
                              const resolvedWaitingAddr = (
                                viajanteOrigenOverride[sol.id] ??
                                bestMatch?.vp.direccionEspera ??
                                vOriginText
                              ).trim();
                              const resolvedLinkSos = (
                                viajanteLinkSosMap[sol.id] ??
                                bestMatch?.vp.viajanteSosTelefono ??
                                vpSosPhone
                              ).trim();
                              const canLink =
                                linkingSolicitudId !== sol.id &&
                                Boolean(viajanteLinkAceptaMap[sol.id]) &&
                                resolvedLinkName.length >= 2 &&
                                isValidDni(resolvedLinkDni) &&
                                resolvedWaitingAddr.length >= 3;

                              return (
                                <button
                                  type="button"
                                  disabled={!canLink}
                                  onClick={() => {
                                    const fallbackActiveVp = myViajesProgramados.filter(
                                      (v) => v.estado === 'activo'
                                    );
                                    const vpIdToLink =
                                      bestMatch?.vp.id ||
                                      (fallbackActiveVp.length === 1 ? fallbackActiveVp[0].id : null);
                                    handleLinkSharedRide(
                                      sol,
                                      resolvedWaitingAddr,
                                      vCoords,
                                      vpIdToLink,
                                      resolvedLinkName,
                                      resolvedLinkDni,
                                      resolvedLinkSos
                                    );
                                  }}
                                  className="w-full min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <Users className="w-4 h-4" />
                                  <span>
                                    {linkingSolicitudId === sol.id
                                      ? 'Vinculando Viaje Compartido...'
                                      : 'Aceptar y Vincular Viaje Compartido'}
                                  </span>
                                </button>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Vista para el Pasajero: su propia solicitud activa (con Código de Viaje) */}
            {myPassengerSolicitudes.length > 0 && (
              <div className="p-3.5 sm:p-4 rounded-2xl uppa-frosted-card border border-[#FFF19A]/45 space-y-2.5 uppa-blur-motion">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black text-[#FFF19A] flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] animate-pulse" />
                    Tu Solicitud de Viaje en Curso
                  </span>
                </div>

                <div className="space-y-2">
                  {myPassengerSolicitudes.map((sol) => {
                    const remainingSec = getSolicitudRemainingSeconds(sol, nowTimestamp);
                    const mins = Math.floor(remainingSec / 60);
                    const secs = remainingSec % 60;
                    const formattedTimer = `${mins}:${secs.toString().padStart(2, '0')}`;

                    const matchedDriverObj =
                      taxis.find(
                        (t) =>
                          (sol.choferId && (t.userId === sol.choferId || t.id === sol.choferId)) ||
                          (sol.choferNombre &&
                            t.driverName.trim().toLowerCase() === sol.choferNombre.trim().toLowerCase())
                      ) || null;

                    return (
                      <div key={sol.id} className="space-y-2.5">
                        <ActiveRideGlassWidget
                          solicitud={sol}
                          matchedDriver={matchedDriverObj}
                          userLocation={userLocation}
                          nowTimestamp={nowTimestamp}
                          onLocateOnMap={
                            matchedDriverObj && onSelectTaxiOnMap
                              ? () => onSelectTaxiOnMap(matchedDriverObj)
                              : undefined
                          }
                        />

                        {/* Pasos claros en tarjetas para el Pasajero */}
                        <div className="space-y-2 text-xs">
                          {/* Paso 1: Estado del pedido y Viaje Compartido */}
                          <div
                            className={`p-3 rounded-2xl border space-y-2 ${
                              sol.estado === 'aceptado' || sol.estado === 'en_camino'
                                ? 'bg-[#B7F36B]/12 border-[#B7F36B]/50'
                                : 'bg-[#101114] border-[#FFF19A]/50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="font-black text-white flex items-center gap-2">
                                <span
                                  className={`w-5 h-5 rounded-full text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0 ${
                                    sol.estado === 'aceptado' || sol.estado === 'en_camino'
                                      ? 'bg-[#B7F36B]'
                                      : 'bg-[#FFF19A]'
                                  }`}
                                >
                                  {sol.estado === 'aceptado' || sol.estado === 'en_camino' ? '✓' : '1'}
                                </span>
                                <span>
                                  {sol.estado === 'pendiente'
                                    ? sol.viajeCompartido && !sol.viajanteId && !sol.esEntreViajantes
                                      ? 'Buscando Viajante · Viaje Compartido'
                                      : `Buscando ${sol.tipoVehiculoRequerido === 'moto' ? 'Moto Taxi' : 'Auto Taxi'}`
                                    : `Chofer asignado: ${sol.choferNombre || 'En camino'}`}
                                </span>
                              </span>

                              {sol.estado === 'pendiente' && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-black bg-[#FFF19A] text-[#101114]">
                                  {formattedTimer}
                                </span>
                              )}
                            </div>

                            {/* Resumen simple de Viaje Compartido */}
                            {sol.viajeCompartido && (
                              <div className="pt-2 border-t border-white/10 space-y-2">
                                {sol.viajanteId ? (
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="text-[11px] font-bold text-sky-200 flex items-center gap-1.5">
                                      <Users className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                                      <span>
                                        Con <strong>{sol.viajanteNombre}</strong> ·{' '}
                                        {sol.viajanteSubioVehiculo ? 'A bordo ✓' : 'Esperando subida'}
                                      </span>
                                    </span>
                                    {sol.viajanteTelefono && (
                                      <a
                                        href={`https://wa.me/${
                                          sol.viajanteTelefono.replace(/\D/g, '').startsWith('54')
                                            ? sol.viajanteTelefono.replace(/\D/g, '')
                                            : `549${sol.viajanteTelefono.replace(/\D/g, '')}`
                                        }?text=${encodeURIComponent(
                                          `Hola ${sol.viajanteNombre}! Soy ${sol.nombrePasajero} de UPPA. Compartimos viaje hacia ${sol.destino} para dividir gastos.`
                                        )}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1 rounded-lg uppa-cta-green font-black text-[10px] inline-flex items-center gap-1"
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                        <span>WhatsApp Viajante</span>
                                      </a>
                                    )}
                                  </div>
                                ) : (
                                  (() => {
                                    const hasDetectedViajante =
                                      Boolean(sol.matchedViajeProgramadoId) ||
                                      viajesProgramados.some(
                                        (vp) =>
                                          vp.estado === 'activo' &&
                                          vp.viajeCompartido !== false &&
                                          !isViajeProgramadoExpired(vp, nowTimestamp) &&
                                          computeSharedRideMatch(sol, vp).score >= 38
                                      );
                                    const isCanceling = cancelingSharedSolicitudId === sol.id;
                                    return (
                                      <div className="space-y-2">
                                        <div
                                          className={`p-2 rounded-xl border text-[10.5px] leading-snug flex items-start gap-2 ${
                                            hasDetectedViajante
                                              ? 'bg-amber-500/10 border-amber-400/50 text-amber-100'
                                              : 'bg-[#202329]/80 border-[#B7F36B]/35 text-[#B7F36B]'
                                          }`}
                                        >
                                          <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 animate-pulse" />
                                          <span>
                                            {hasDetectedViajante
                                              ? 'Se detectó un Viajante compatible, pero todavía no aceptó la solicitud de Viaje Compartido.'
                                              : 'Buscando un usuario Viajante para dividir gastos (temporizador de 12 min).'}{' '}
                                            <span className="text-white/85">
                                              Si no querés esperar, anulá la búsqueda y pedí tu Auto Taxi directo.
                                            </span>
                                          </span>
                                        </div>
                                        {sol.estado === 'pendiente' && (
                                          <button
                                            type="button"
                                            disabled={isCanceling}
                                            onClick={() => handleAnularBusquedaViajeCompartido(sol)}
                                            title="Anular la búsqueda de Viaje Compartido y habilitar de inmediato la llamada a Auto Taxi"
                                            className="w-full min-h-[42px] px-3 py-2 rounded-xl uppa-cta-yellow font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                                          >
                                            <Car className="w-4 h-4 shrink-0" />
                                            <span>
                                              {isCanceling
                                                ? 'Habilitando llamada a Auto Taxi...'
                                                : 'Anular búsqueda de Viaje Compartido · Pedir Auto Taxi'}
                                            </span>
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })()
                                )}
                              </div>
                            )}

                            {!sol.viajeCompartido &&
                              sol.viajeCompartidoAnuladoPorPasajero &&
                              sol.estado === 'pendiente' && (
                                <div className="pt-1 border-t border-white/10 text-[10.5px] font-bold text-[#B7F36B] flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    Búsqueda compartida anulada · Auto Taxi solicitado directo a los choferes activos.
                                  </span>
                                </div>
                              )}
                          </div>

                          {/* Paso 2: Mostrar Código Secreto al Chofer */}
                          {(sol.estado === 'aceptado' || sol.estado === 'en_camino') && (
                            <>
                              {!sol.codigoValidado ? (
                                <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#FFF19A] shadow-[0_0_20px_rgba(255,241,154,0.16)] space-y-2.5">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="text-xs font-black text-[#FFF19A] flex items-center gap-2">
                                      <span className="w-5 h-5 rounded-full bg-[#FFF19A] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                        2
                                      </span>
                                      <span>Enviá este Código al Chofer</span>
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${
                                        sol.codigoEnviadoPasajero
                                          ? 'bg-[#B7F36B] text-[#101114]'
                                          : 'bg-[#FFF19A] text-[#101114]'
                                      }`}
                                    >
                                      {sol.codigoEnviadoPasajero ? 'Código enviado ✓' : 'Solo vos lo ves'}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-3">
                                    <div className="px-3.5 py-1.5 rounded-xl bg-[#202329] border-2 border-[#FFF19A] font-mono text-xl font-black tracking-widest text-[#FFF19A] select-all shrink-0">
                                      {sol.codigoSeguridad || '----'}
                                    </div>
                                    <p className="text-[11px] text-white/85 leading-snug">
                                      Pasáselo a <strong className="text-[#B7F36B]">{sol.choferNombre || 'tu chofer'}</strong> para arrancar el viaje al instante.
                                    </p>
                                  </div>

                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        playMicroSound('ui_tap');
                                        void enviarCodigoSeguridadAlChofer(sol.id, currentUserName);
                                        setRideSuccessNotice('🔐 Aviso enviado al chofer. Apenas lo valide comienza el viaje al instante.');
                                        setTimeout(() => setRideSuccessNotice(null), 4000);
                                      }}
                                      title="Enviar aviso inmediato al chofer en UPPA"
                                      className={`flex-1 min-w-[160px] min-h-[42px] py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                                        sol.codigoEnviadoPasajero
                                          ? 'bg-[#B7F36B]/20 border border-[#B7F36B] text-[#B7F36B]'
                                          : 'bg-[#FFF19A] hover:bg-[#fff6b8] text-[#101114]'
                                      }`}
                                    >
                                      <Zap className="w-4 h-4 shrink-0" />
                                      <span>
                                        {sol.codigoEnviadoPasajero
                                          ? 'Enviado al chofer ✓'
                                          : 'Enviar Código en UPPA'}
                                      </span>
                                    </button>

                                    {sol.choferTelefono && (
                                      <a
                                        href={`https://wa.me/${sol.choferTelefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                                          `Hola ${sol.choferNombre || 'Chofer'}! Soy ${sol.nombrePasajero}. Mi código de viaje de UPPA es: ${sol.codigoSeguridad}`
                                        )}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => {
                                          void enviarCodigoSeguridadAlChofer(sol.id, currentUserName);
                                        }}
                                        title="Enviar tu código de viaje al WhatsApp del chofer asignado"
                                        className="flex-1 min-w-[180px] min-h-[42px] py-2 px-3 rounded-xl uppa-cta-green font-black text-xs flex items-center justify-center gap-1.5"
                                      >
                                        <MessageCircle className="w-4 h-4" />
                                        <span>Enviar ({sol.codigoSeguridad}) por WhatsApp</span>
                                      </a>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div className="px-3 py-2 rounded-xl bg-[#B7F36B]/12 border border-[#B7F36B]/45 text-[#B7F36B] text-xs font-black flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-2">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>Paso 2 · Código {sol.codigoSeguridad} verificado</span>
                                  </span>
                                  <span className="text-[10px] uppercase">Listo</span>
                                </div>
                              )}

                              {/* Paso 3: Subir al Vehículo */}
                              {!sol.codigoValidado ? (
                                <div className="px-3 py-2.5 rounded-2xl bg-[#101114]/45 border border-white/10 text-[11px] text-[#9299A5] flex items-center gap-2 opacity-65">
                                  <span className="w-5 h-5 rounded-full bg-white/10 text-[#9299A5] text-[10px] font-black flex items-center justify-center shrink-0">
                                    3
                                  </span>
                                  <span>Cuando valide el código tocás SUBIR AL VEHICULO.</span>
                                </div>
                              ) : sol.pasajeroSubioVehiculo ? (
                                <div className="p-3 rounded-2xl bg-[#B7F36B]/15 border-2 border-[#B7F36B] text-[#B7F36B] text-xs font-black flex items-center justify-between gap-2 flex-wrap">
                                  <span className="flex items-center gap-2">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>
                                      Paso 3 ·{' '}
                                      {sol.viajeCompartido && sol.viajanteId && !sol.viajanteSubioVehiculo
                                        ? `Ya subiste · Chofer yendo por ${sol.viajanteNombre || 'Viajante'}`
                                        : `Ya subiste · Viajando hacia ${sol.destino}`}
                                    </span>
                                  </span>
                                  <span className="px-2 py-0.5 rounded bg-[#B7F36B] text-[#101114] text-[10px] uppercase">
                                    A bordo
                                  </span>
                                </div>
                              ) : (
                                <div className="p-3.5 rounded-2xl bg-[#101114] border-2 border-[#B7F36B] shadow-[0_0_22px_rgba(183,243,107,0.18)] space-y-2.5">
                                  <div className="flex items-center gap-2 text-xs font-black text-[#B7F36B]">
                                    <span className="w-5 h-5 rounded-full bg-[#B7F36B] text-[#101114] text-[10px] font-black flex items-center justify-center shrink-0">
                                      3
                                    </span>
                                    <span>¿Ya subiste al vehículo?</span>
                                  </div>
                                  <p className="text-[11px] text-white/85 leading-snug">
                                    {sol.viajeCompartido && sol.viajanteId
                                      ? `Tocá el botón al subir para guiar al chofer hacia ${sol.viajanteNombre || 'tu viajante'}:`
                                      : 'Tocá este botón apenas subas al vehículo para continuar el viaje:'}
                                  </p>
                                  <button
                                    type="button"
                                    disabled={passengerBoardingSolicitudId === sol.id}
                                    onClick={() => handlePassengerBoardVehicle(sol)}
                                    title="Confirmar que subiste al vehículo para continuar el proceso del viaje"
                                    className={`w-full min-h-[46px] py-2.5 px-4 rounded-2xl uppa-cta-green font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all duration-200 hover:brightness-110 hover:-translate-y-0.5 hover:shadow-[0_0_24px_rgba(183,243,107,0.75)] active:translate-y-0 disabled:opacity-50 ${
                                      passengerBoardingSolicitudId === sol.id ? '' : 'uppa-subir-vehiculo-titilando'
                                    }`}
                                  >
                                    {passengerBoardingSolicitudId !== sol.id && (
                                      <span className="relative flex h-2.5 w-2.5 shrink-0">
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#101114] opacity-75" />
                                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#101114]" />
                                      </span>
                                    )}
                                    <Car className="w-4 h-4 shrink-0" />
                                    <span>
                                      {passengerBoardingSolicitudId === sol.id
                                        ? 'Confirmando subida...'
                                        : 'SUBIR AL VEHICULO'}
                                    </span>
                                  </button>
                                </div>
                              )}
                              {/* Paso 4: Llegada a destino */}
                              <div
                                className={`px-3 py-2 rounded-2xl border text-[11px] flex items-center gap-2 ${
                                  sol.pasajeroSubioVehiculo &&
                                  (!sol.viajeCompartido || !sol.viajanteId || sol.viajanteSubioVehiculo)
                                    ? 'bg-[#B7F36B]/10 border-[#B7F36B]/45 text-white font-bold'
                                    : 'bg-[#101114]/45 border-white/10 text-[#9299A5] opacity-65'
                                }`}
                              >
                                <span
                                  className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                                    sol.pasajeroSubioVehiculo &&
                                    (!sol.viajeCompartido || !sol.viajanteId || sol.viajanteSubioVehiculo)
                                      ? 'bg-[#B7F36B] text-[#101114]'
                                      : 'bg-white/10 text-[#9299A5]'
                                  }`}
                                >
                                  4
                                </span>
                                <span>
                                  Llegada a <strong className="text-[#FFF19A]">{sol.destino}</strong> · El chofer cierra el viaje al llegar.
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Acceso rápido para calificar viajes finalizados */}
            {eligibleCompletedRides.length > 0 && (
              <div className="w-full max-w-[580px] md:max-w-3xl mx-auto">
                {eligibleCompletedRides.slice(0, 1).map((ride) => (
                  <div
                    key={ride.id}
                    className="px-3 py-2 rounded-2xl bg-[#202329] border-2 border-[#B7F36B]/50 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-black text-[#B7F36B] truncate block">
                        Viaje finalizado con {ride.choferNombre || 'tu chofer'}
                      </span>
                      <span className="text-[10.5px] text-[#9299A5] truncate block">{ride.destino}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCalificarTarget({
                          driverId: ride.choferId || ride.choferNombre || 'chofer',
                          driverName: ride.choferNombre || 'Prestador UPPA',
                          solicitudId: ride.id,
                          origen: ride.origen,
                          destino: ride.destino,
                        })
                      }
                      className="min-h-[34px] px-2.5 py-1 rounded-xl uppa-cta-yellow uppa-calificar-destello font-black text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Star className="w-3.5 h-3.5 fill-[#101114]" />
                      <span>Calificar Viaje</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ============================================================================
            2. CONSOLA INTERACTIVA DE TAXIS & MOTOS (RESTAURADA CON LOGO AUTO/MOTO Y FICHA COMPLETA)
               - Si es PRESTADOR: ve "Tu Ficha de Prestador Activa" si está en turno (sin cartel de solicitar).
               - Si es PASAJERO/ADMIN: ve la Consola Interactiva con botones Auto Taxi / Moto Taxi,
                 logo interactivo para recorrer fichas y toda la información del móvil.
           ============================================================================ */}
        {(() => {
          const myDriverCardSection =
            isPrestadorLogueado && myActiveDriverCards.length > 0 ? (
              <div className="pt-1">
                <div className="rounded-2xl uppa-frosted-card border border-white/20 overflow-hidden uppa-blur-motion">
                  <button
                    type="button"
                    onClick={() => setIsMyDriverCardOpen((prev) => !prev)}
                    aria-expanded={isMyDriverCardOpen}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.04] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#B7F36B] shrink-0" />
                      <h3 className="text-xs sm:text-sm font-black text-white tracking-wide truncate">
                        Tu Ficha de Prestador Activa
                      </h3>
                      {myAcceptedSolicitud && (
                        <span className="text-[10px] font-black text-[#101114] bg-gradient-to-r from-[#FFF19A] to-[#fde047] px-2 py-0.5 rounded-md shrink-0">
                          {myAcceptedSolicitud.viajeCompartido &&
                          myAcceptedSolicitud.viajanteId &&
                          myAcceptedSolicitud.pasajeroSubioVehiculo
                            ? 'GPS Viajante habilitado'
                            : 'GPS Pasajero habilitado'}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9299A5] shrink-0">
                      <span>{isMyDriverCardOpen ? 'Ocultar' : 'Ver ficha'}</span>
                      {isMyDriverCardOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#FFF19A]" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#FFF19A]" />
                      )}
                    </span>
                  </button>
                  {isMyDriverCardOpen && (
                    <div className="p-3 pt-1 border-t border-white/10 space-y-3 uppa-blur-pop">
                      {myActiveDriverCards.map((taxi) => renderTaxiCard(taxi, true, true))}
                    </div>
                  )}
                </div>
              </div>
            ) : null;

          const featuredAccess = activeDriverFeatured
            ? getDriverTripAccess(
                activeDriverFeatured.userId || activeDriverFeatured.id,
                activeDriverFeatured.driverName,
                activeDriverFeatured.disponibilidad,
                activeDriverFeatured.serviceType === 'delivery' ||
                  activeDriverFeatured.serviceType === 'flete' ||
                  Boolean(activeDriverFeatured.vehicleType === 'moto' && activeDriverFeatured.bolsoDelivery)
              )
            : null;
          const isFeaturedOcupado = Boolean(featuredAccess?.isBusy);
          const isFeaturedPaused = Boolean(featuredAccess?.isPaused);
          const isFeaturedMotoDelivery =
            consoleVehicleType === 'delivery' ||
            (consoleVehicleType === 'moto' &&
              Boolean(activeDriverFeatured ? activeDriverFeatured.bolsoDelivery : isLoggedDriverMotoDelivery));

          const consoleStats =
            consoleVehicleType === 'auto'
              ? autoTaxisStats
              : consoleVehicleType === 'moto'
              ? motoTaxisStats
              : consoleVehicleType === 'delivery'
              ? deliveryStats
              : fleteStats;
          const consoleServiceLabel =
            consoleVehicleType === 'flete'
              ? 'Flete'
              : consoleVehicleType === 'delivery'
              ? 'Delivery'
              : consoleVehicleType === 'moto'
              ? 'Moto Taxi'
              : 'Auto Taxi';
          const showConsoleToggle =
            isViajanteLogueado || hasPassengerActiveRide || hasDriverActiveRide;
          const isConsoleOpen = isViajanteLogueado
            ? isViajanteConsoleOpen
            : hasDriverActiveRide
            ? isPrestadorConsoleOpen
            : !hasPassengerActiveRide || isPassengerConsoleOpen;

          const isPasajeroFullHeightCard = isPasajeroViewer && !hasPassengerActiveRide;
          const isCompactWithAd = isPasajeroFullHeightCard && isAdBannerShowing;

          return (
            <div
              className={
                isPasajeroFullHeightCard
                  ? 'flex-1 min-h-0 flex flex-col'
                  : 'space-y-3'
              }
            >
              {myDriverCardSection}
              <div
                className={
                  isPasajeroFullHeightCard
                    ? 'flex-1 min-h-0 flex flex-col'
                    : 'space-y-2.5'
                }
              >
              {showConsoleToggle && (
                <button
                  type="button"
                  onClick={() =>
                    isViajanteLogueado
                      ? setIsViajanteConsoleOpen((prev) => !prev)
                      : hasDriverActiveRide
                      ? setIsPrestadorConsoleOpen((prev) => !prev)
                      : setIsPassengerConsoleOpen((prev) => !prev)
                  }
                  aria-expanded={isConsoleOpen}
                  className="w-full max-w-[520px] mx-auto px-3.5 py-2.5 rounded-2xl uppa-frosted-card border border-white/20 hover:border-[#FFF19A]/60 flex items-center justify-between gap-2 text-xs font-black text-white transition-all cursor-pointer uppa-micro-lift"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {consoleVehicleType === 'flete' ? (
                      <Truck className="w-4 h-4 text-sky-300 shrink-0" />
                    ) : consoleVehicleType === 'delivery' ? (
                      <Package className="w-4 h-4 text-[#B7F36B] shrink-0" />
                    ) : consoleVehicleType === 'moto' ? (
                      <Bike className="w-4 h-4 text-[#FFF19A] shrink-0" />
                    ) : (
                      <Car className="w-4 h-4 text-[#FFF19A] shrink-0" />
                    )}
                    <span className="truncate">
                      {isViajanteLogueado || isPasajeroViewer
                        ? isConsoleOpen
                          ? 'Ocultar Disponibilidad de Servicios'
                          : 'Disponibilidad de Servicios'
                        : isConsoleOpen
                        ? `Ocultar Disponibilidad de ${consoleServiceLabel}`
                        : `Disponibilidad de ${consoleServiceLabel}`}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#9299A5] shrink-0">
                    <span>
                      {autoCount} autos · {motoCount} motos · {motoDeliveryCount} deliv. · {fleteCount} fletes
                    </span>
                    {isConsoleOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#FFF19A]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#FFF19A]" />
                    )}
                  </span>
                </button>
              )}

              {isConsoleOpen && (
                <div
                  className={`w-full mx-auto rounded-3xl uppa-frosted-card border border-white/20 uppa-blur-pop transition-all duration-200 ${
                    isPasajeroFullHeightCard
                      ? isCompactWithAd
                        ? 'flex-1 min-h-0 flex flex-col max-w-[580px] md:max-w-3xl md:flex-none p-2 sm:p-3 gap-1.5 sm:gap-2 overflow-y-auto'
                        : 'flex-1 min-h-0 flex flex-col max-w-[580px] md:max-w-3xl md:flex-none p-3 sm:p-4 gap-2.5 sm:gap-3 overflow-y-auto'
                      : isPasajeroViewer || isPrestadorRole
                      ? 'max-w-[580px] md:max-w-3xl p-2.5 sm:p-3.5 space-y-2'
                      : 'max-w-[580px] p-3.5 sm:p-4 space-y-3'
                  }`}
                >
              {/* Fila de Estado Superior */}
              <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="min-w-0">
                  <div
                    className={`font-black text-xs sm:text-sm flex items-center gap-2 ${
                      activeDriverFeatured
                        ? isFeaturedOcupado
                          ? 'text-[#FFF19A]'
                          : isFeaturedPaused
                          ? 'text-[#D0D5DD]'
                          : 'text-[#B7F36B]'
                        : 'text-white'
                    }`}
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        activeDriverFeatured
                          ? isFeaturedOcupado
                            ? 'bg-[#FFF19A] animate-pulse'
                            : isFeaturedPaused
                            ? 'bg-[#9299A5]'
                            : 'bg-[#B7F36B]'
                          : 'bg-[#9299A5]'
                      }`}
                    />
                    <span>
                      {isPasajeroViewer || isViajanteLogueado
                        ? 'Disponibilidad de Servicios'
                        : consoleVehicleType === 'flete'
                        ? 'Disponibilidad de Flete (WhatsApp Directo)'
                        : consoleVehicleType === 'delivery'
                        ? 'Disponibilidad de Delivery (WhatsApp Directo)'
                        : consoleVehicleType === 'moto'
                        ? 'Disponibilidad de Moto Taxi'
                        : 'Disponibilidad de Auto Taxi'}
                    </span>
                  </div>
                  {isViajanteLogueado && (
                    <p className="text-[11px] text-[#9299A5] mt-0.5 leading-snug">
                      {consoleVehicleType === 'delivery' || consoleVehicleType === 'flete'
                        ? `Servicio de ${consoleServiceLabel}: elegí un prestador habilitado y pedilo directamente por WhatsApp (sin proceso de viaje).`
                        : 'Elegí Auto Taxi, Moto Taxi, Delivery o Flete. Consultá todas las unidades y pedí Delivery o Flete directo por WhatsApp.'}
                    </p>
                  )}
                </div>
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#101114] border border-white/15 text-white flex items-center gap-1.5 tabular-nums">
                  <span className="text-[#B7F36B]">{consoleStats.available} disp.</span>
                  <span className="text-[#9299A5]">·</span>
                  <span className="text-[#FFF19A]">{consoleStats.busy} ocup.</span>
                  {consoleStats.paused > 0 && (
                    <>
                      <span className="text-[#9299A5]">·</span>
                      <span className="text-[#D0D5DD]">{consoleStats.paused} pausa</span>
                    </>
                  )}
                </span>
              </div>

              {/* Selector interactivo de 4 servicios: Auto Taxi, Moto Taxi, Delivery, Flete */}
              <div
                className={`grid grid-cols-2 sm:grid-cols-4 shrink-0 ${
                  isCompactWithAd
                    ? 'gap-1 sm:gap-2'
                    : isPasajeroViewer || isPrestadorRole
                    ? 'gap-1.5 sm:gap-2'
                    : 'gap-2'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    setConsoleVehicleType('auto');
                    setReqType('auto');
                    setFeaturedIndex(0);
                  }}
                  title={
                    isPrestadorRole
                      ? 'Elegir Auto Taxi para prestar servicio'
                      : 'Ver prestadores de Auto Taxi'
                  }
                  className={`${
                    isCompactWithAd
                      ? 'min-h-[38px] sm:min-h-[46px] px-1.5 sm:px-2 py-1 rounded-xl gap-1 sm:gap-1.5'
                      : isPasajeroFullHeightCard
                      ? 'min-h-[54px] sm:min-h-[56px] px-2 py-1.5 rounded-xl gap-2'
                      : isPasajeroViewer || isPrestadorRole
                      ? 'min-h-[44px] sm:min-h-[52px] px-2 py-1.5 rounded-xl gap-1.5 sm:gap-2'
                      : 'min-h-[60px] px-2.5 py-2 rounded-2xl gap-2'
                  } border-2 flex items-center transition-all cursor-pointer active:scale-[0.98] ${
                    consoleVehicleType === 'auto'
                      ? 'bg-[#101114] border-[#FFF19A] text-white shadow-[0_0_0_1px_#FFF19A]'
                      : 'bg-[#101114]/65 border-white/15 text-[#9299A5] hover:border-white/40 hover:text-white'
                  }`}
                >
                  <div
                    className={`${
                      isCompactWithAd
                        ? 'w-6 h-6 sm:w-8 sm:h-8 rounded-lg p-0.5'
                        : isPasajeroFullHeightCard
                        ? 'w-9 h-9 rounded-lg p-0.5'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-lg p-0.5'
                        : 'w-10 h-10 rounded-xl p-1'
                    } bg-[#202329] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden`}
                  >
                    <img
                      src="/assets/aistudio/auto_vehicle.png"
                      alt="Auto Taxi"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="text-left min-w-0">
                    <div
                      className={`text-[11.5px] font-black leading-tight truncate ${
                        consoleVehicleType === 'auto' ? 'text-[#FFF19A]' : 'text-white'
                      }`}
                    >
                      Auto Taxi
                    </div>
                    <div className="text-[9.5px] font-bold flex items-center gap-1 truncate mt-0.5 tabular-nums">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          autoTaxisStats.total === 0
                            ? 'bg-[#9299A5]'
                            : autoTaxisStats.available > 0
                            ? 'bg-[#B7F36B]'
                            : 'bg-[#FFF19A]'
                        }`}
                      />
                      <span
                        className={
                          autoTaxisStats.total === 0
                            ? 'text-[#9299A5]'
                            : autoTaxisStats.available > 0
                            ? 'text-[#B7F36B]'
                            : 'text-[#FFF19A]'
                        }
                      >
                        {autoTaxisStats.total === 0
                          ? '0 activos'
                          : `${autoTaxisStats.available} disp.${autoTaxisStats.busy > 0 ? ` · ${autoTaxisStats.busy} ocup.` : ''}`}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    setConsoleVehicleType('moto');
                    setReqType('moto');
                    setFeaturedIndex(0);
                  }}
                  title={
                    isPrestadorRole
                      ? 'Elegir Moto Taxi para prestar servicio'
                      : 'Ver prestadores de Moto Taxi'
                  }
                  className={`${
                    isCompactWithAd
                      ? 'min-h-[38px] sm:min-h-[46px] px-1.5 sm:px-2 py-1 rounded-xl gap-1 sm:gap-1.5'
                      : isPasajeroFullHeightCard
                      ? 'min-h-[54px] sm:min-h-[56px] px-2 py-1.5 rounded-xl gap-2'
                      : isPasajeroViewer || isPrestadorRole
                      ? 'min-h-[44px] sm:min-h-[52px] px-2 py-1.5 rounded-xl gap-1.5 sm:gap-2'
                      : 'min-h-[60px] px-2.5 py-2 rounded-2xl gap-2'
                  } border-2 flex items-center transition-all cursor-pointer active:scale-[0.98] ${
                    consoleVehicleType === 'moto'
                      ? 'bg-[#101114] border-[#FFF19A] text-white shadow-[0_0_0_1px_#FFF19A]'
                      : 'bg-[#101114]/65 border-white/15 text-[#9299A5] hover:border-white/40 hover:text-white'
                  }`}
                >
                  <div
                    className={`${
                      isCompactWithAd
                        ? 'w-6 h-6 sm:w-8 sm:h-8 rounded-lg p-0.5'
                        : isPasajeroFullHeightCard
                        ? 'w-9 h-9 rounded-lg p-0.5'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-lg p-0.5'
                        : 'w-10 h-10 rounded-xl p-1'
                    } bg-[#202329] border border-white/15 flex items-center justify-center shrink-0 overflow-hidden`}
                  >
                    <img
                      src="/assets/aistudio/moto_vehicle.png"
                      alt="Moto Taxi"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="text-left min-w-0">
                    <div
                      className={`text-[11.5px] font-black leading-tight truncate ${
                        consoleVehicleType === 'moto' ? 'text-[#FFF19A]' : 'text-white'
                      }`}
                    >
                      Moto Taxi
                    </div>
                    <div className="text-[9.5px] font-bold flex items-center gap-1 truncate mt-0.5 tabular-nums">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          motoTaxisStats.total === 0
                            ? 'bg-[#9299A5]'
                            : motoTaxisStats.available > 0
                            ? 'bg-[#B7F36B]'
                            : 'bg-[#FFF19A]'
                        }`}
                      />
                      <span
                        className={
                          motoTaxisStats.total === 0
                            ? 'text-[#9299A5]'
                            : motoTaxisStats.available > 0
                            ? 'text-[#B7F36B]'
                            : 'text-[#FFF19A]'
                        }
                      >
                        {motoTaxisStats.total === 0
                          ? '0 activos'
                          : `${motoTaxisStats.available} disp.${motoTaxisStats.busy > 0 ? ` · ${motoTaxisStats.busy} ocup.` : ''}`}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    setConsoleVehicleType('delivery');
                    setFeaturedIndex(0);
                  }}
                  title={
                    isPrestadorRole
                      ? 'Elegir Delivery para prestar servicio (WhatsApp directo)'
                      : 'Ver prestadores de Delivery (contacto directo por WhatsApp)'
                  }
                  className={`${
                    isCompactWithAd
                      ? 'min-h-[38px] sm:min-h-[46px] px-1.5 sm:px-2 py-1 rounded-xl gap-1 sm:gap-1.5'
                      : isPasajeroFullHeightCard
                      ? 'min-h-[54px] sm:min-h-[56px] px-2 py-1.5 rounded-xl gap-2'
                      : isPasajeroViewer || isPrestadorRole
                      ? 'min-h-[44px] sm:min-h-[52px] px-2 py-1.5 rounded-xl gap-1.5 sm:gap-2'
                      : 'min-h-[60px] px-2.5 py-2 rounded-2xl gap-2'
                  } border-2 flex items-center transition-all cursor-pointer active:scale-[0.98] ${
                    consoleVehicleType === 'delivery'
                      ? 'bg-[#101114] border-[#B7F36B] text-white shadow-[0_0_0_1px_#B7F36B]'
                      : 'bg-[#101114]/65 border-white/15 text-[#9299A5] hover:border-white/40 hover:text-white'
                  }`}
                >
                  <div
                    className={`${
                      isCompactWithAd
                        ? 'w-6 h-6 sm:w-8 sm:h-8 rounded-lg p-0.5'
                        : isPasajeroFullHeightCard
                        ? 'w-9 h-9 rounded-lg p-0.5'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-lg p-0.5'
                        : 'w-10 h-10 rounded-xl p-0.5'
                    } bg-[#080A0D] border border-[#B7F36B]/30 flex items-center justify-center shrink-0 overflow-hidden`}
                  >
                    <img
                      src={deliveryVehicleImg}
                      alt="Delivery"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain rotate-180"
                    />
                  </div>
                  <div className="text-left min-w-0">
                    <div
                      className={`text-[11.5px] font-black leading-tight truncate ${
                        consoleVehicleType === 'delivery' ? 'text-[#B7F36B]' : 'text-white'
                      }`}
                    >
                      Delivery
                    </div>
                    <div className="text-[9.5px] font-bold flex items-center gap-1 truncate mt-0.5 tabular-nums">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          deliveryStats.total === 0
                            ? 'bg-[#9299A5]'
                            : deliveryStats.available > 0
                            ? 'bg-[#B7F36B]'
                            : 'bg-[#FFF19A]'
                        }`}
                      />
                      <span
                        className={
                          deliveryStats.total === 0
                            ? 'text-[#9299A5]'
                            : deliveryStats.available > 0
                            ? 'text-[#B7F36B]'
                            : 'text-[#FFF19A]'
                        }
                      >
                        {deliveryStats.total === 0
                          ? '0 activos'
                          : `${deliveryStats.available} disp.`}
                      </span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    setConsoleVehicleType('flete');
                    setFeaturedIndex(0);
                  }}
                  title={
                    isPrestadorRole
                      ? 'Elegir Flete para prestar servicio (WhatsApp directo)'
                      : 'Ver prestadores de Flete y mudanzas (contacto directo por WhatsApp)'
                  }
                  className={`${
                    isCompactWithAd
                      ? 'min-h-[38px] sm:min-h-[46px] px-1.5 sm:px-2 py-1 rounded-xl gap-1 sm:gap-1.5'
                      : isPasajeroFullHeightCard
                      ? 'min-h-[54px] sm:min-h-[56px] px-2 py-1.5 rounded-xl gap-2'
                      : isPasajeroViewer || isPrestadorRole
                      ? 'min-h-[44px] sm:min-h-[52px] px-2 py-1.5 rounded-xl gap-1.5 sm:gap-2'
                      : 'min-h-[60px] px-2.5 py-2 rounded-2xl gap-2'
                  } border-2 flex items-center transition-all cursor-pointer active:scale-[0.98] ${
                    consoleVehicleType === 'flete'
                      ? 'bg-[#101114] border-sky-400 text-white shadow-[0_0_0_1px_#38bdf8]'
                      : 'bg-[#101114]/65 border-white/15 text-[#9299A5] hover:border-white/40 hover:text-white'
                  }`}
                >
                  <div
                    className={`${
                      isCompactWithAd
                        ? 'w-6 h-6 sm:w-8 sm:h-8 rounded-lg p-0.5'
                        : isPasajeroFullHeightCard
                        ? 'w-9 h-9 rounded-lg p-0.5'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-lg p-0.5'
                        : 'w-10 h-10 rounded-xl p-0.5'
                    } bg-[#080A0D] border border-sky-400/35 flex items-center justify-center shrink-0 overflow-hidden`}
                  >
                    <img
                      src={fleteVehicleImg}
                      alt="Flete"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="text-left min-w-0">
                    <div
                      className={`text-[11.5px] font-black leading-tight truncate ${
                        consoleVehicleType === 'flete' ? 'text-sky-300' : 'text-white'
                      }`}
                    >
                      Flete
                    </div>
                    <div className="text-[9.5px] font-bold flex items-center gap-1 truncate mt-0.5 tabular-nums">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          fleteStats.total === 0
                            ? 'bg-[#9299A5]'
                            : fleteStats.available > 0
                            ? 'bg-sky-300'
                            : 'bg-[#FFF19A]'
                        }`}
                      />
                      <span
                        className={
                          fleteStats.total === 0
                            ? 'text-[#9299A5]'
                            : fleteStats.available > 0
                            ? 'text-sky-300'
                            : 'text-[#FFF19A]'
                        }
                      >
                        {fleteStats.total === 0
                          ? '0 activos'
                          : `${fleteStats.available} disp.`}
                      </span>
                    </div>
                  </div>
                </button>
              </div>

              {/* Selector inteligente de Ciudad en Disponibilidad: compacto en Pasajero si hay >1 ciudad, completo en Viajante */}
              {isPasajeroViewer && availableCitiesForConsole.length > 1 && (
                <div className="px-2 py-1.5 rounded-xl bg-[#101114]/90 border border-[#FFF19A]/30 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                  <span className="font-black text-[#FFF19A] text-[10px] flex items-center gap-1 shrink-0">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>Ciudad:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playMicroSound('ui_tap');
                      setSelectedCityFilter('all');
                      setFeaturedIndex(0);
                    }}
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-black border transition-all cursor-pointer shrink-0 ${
                      selectedCityFilter === 'all'
                        ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                        : 'bg-[#202329] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    Todas ({consoleVehicleAllTaxis.length})
                  </button>
                  {availableCitiesForConsole.map((c) => {
                    const isActiveFilter = isSameCity(selectedCityFilter, c.city);
                    return (
                      <button
                        key={c.city}
                        type="button"
                        onClick={() => {
                          playMicroSound('ui_tap');
                          setSelectedCityFilter((prev) =>
                            isSameCity(prev, c.city) ? 'all' : c.city
                          );
                          setFeaturedIndex(0);
                        }}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-black border flex items-center gap-1 transition-all cursor-pointer shrink-0 ${
                          isActiveFilter
                            ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114]'
                            : 'bg-[#202329] border-white/15 text-white hover:border-[#FFF19A]/50'
                        }`}
                      >
                        <span>{c.city}</span>
                        <span className="font-mono opacity-80">({c.count})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {isViajanteLogueado && availableCitiesForConsole.length > 0 && (
                <div className="p-2.5 rounded-2xl bg-[#101114]/90 border border-[#FFF19A]/30 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] flex-wrap">
                    <span className="font-black text-[#FFF19A] flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>Ciudad donde prestan servicio</span>
                    </span>
                    <span className="text-[10px] font-bold text-[#9299A5]">
                      {passengerDetectedCity ? (
                        <span className="text-[#B7F36B]">Tu ciudad: {passengerDetectedCity}</span>
                      ) : (
                        'Identificá la ciudad antes de elegir'
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {availableCitiesForConsole.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          playMicroSound('ui_tap');
                          setSelectedCityFilter('all');
                          setFeaturedIndex(0);
                        }}
                        className={`px-2.5 py-1 rounded-xl text-[10.5px] font-black border transition-all cursor-pointer ${
                          selectedCityFilter === 'all'
                            ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                            : 'bg-[#202329] border-white/15 text-[#9299A5] hover:text-white'
                        }`}
                      >
                        Todas ({consoleVehicleAllTaxis.length})
                      </button>
                    )}
                    {availableCitiesForConsole.map((c) => {
                      const isActiveFilter =
                        availableCitiesForConsole.length === 1 ||
                        isSameCity(selectedCityFilter, c.city);
                      return (
                        <button
                          key={c.city}
                          type="button"
                          onClick={() => {
                            if (availableCitiesForConsole.length <= 1) return;
                            playMicroSound('ui_tap');
                            setSelectedCityFilter((prev) =>
                              isSameCity(prev, c.city) ? 'all' : c.city
                            );
                            setFeaturedIndex(0);
                          }}
                          title={
                            availableCitiesForConsole.length > 1
                              ? `Filtrar prestadores en ${c.city}`
                              : `Ciudad activa: ${c.city}`
                          }
                          className={`px-2.5 py-1 rounded-xl text-[10.5px] font-black border flex items-center gap-1 transition-all ${
                            availableCitiesForConsole.length > 1 ? 'cursor-pointer' : 'cursor-default'
                          } ${
                            isActiveFilter
                              ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114]'
                              : 'bg-[#202329] border-white/15 text-white hover:border-[#FFF19A]/50'
                          }`}
                        >
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span>{c.city}</span>
                          <span className="font-mono opacity-80">({c.count})</span>
                          {c.isMyCity && (
                            <span
                              className={`text-[8.5px] uppercase px-1 py-0.2 rounded ${
                                isActiveFilter
                                  ? 'bg-[#101114]/15 text-[#101114]'
                                  : 'bg-[#B7F36B]/20 text-[#B7F36B]'
                              }`}
                            >
                              Tu ciudad
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Selector de prestadores: barra horizontal rápida en Pasajero (sin scroll vertical) / listado completo en Viajante */}
              {consoleMatchingTaxis.length > 0 &&
                (isViajanteLogueado ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] px-0.5">
                      <span className="font-black text-white">
                        Prestadores de {consoleServiceLabel}{' '}
                        {selectedCityFilter !== 'all' ? `en ${selectedCityFilter} ` : ''}
                        ({consoleMatchingTaxis.length})
                      </span>
                      <span className="text-[#9299A5] font-semibold">
                        Tocá uno para elegirlo
                      </span>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                      {consoleMatchingTaxis.map((item, idx) => {
                        const itemPaused = item.isEnPausa;
                        const itemBusy = !item.isDesocupado && !itemPaused;
                        const isSelected = idx === safeFeaturedIndex;
                        const svc = resolveTaxiServiceType(item);
                        const isItemFlete = svc === 'flete';
                        const isItemDelivery = svc === 'delivery';
                        const normType = normalizeVehicleType(item.vehicleType);
                        const itemSafety =
                          typeof item.indiceSeguridad === 'number'
                            ? item.indiceSeguridad
                            : calculateDriverSafetyIndex({
                                vehicleType: normType,
                                serviceType: svc,
                                esFlete: isItemFlete,
                                tipoVehiculoFlete: item.tipoVehiculoFlete,
                                tiposCargaFlete: item.tiposCargaFlete,
                                serviciosAdicionalesFlete: item.serviciosAdicionalesFlete,
                                patente: item.patente || item.plate,
                                empresaAseguradora: item.empresaAseguradora,
                                numeroPoliza: item.numeroPoliza,
                                asientos: item.asientos,
                                aireAcondicionado: item.aireAcondicionado,
                                baul: item.baul,
                                aceptaMascotas: item.aceptaMascotas,
                                cascoExtra: item.cascoExtra,
                                bolsoDelivery: item.bolsoDelivery,
                                whatsapp: item.whatsapp,
                              }).percentage;
                        const comfortSummary: string[] = [];
                        if (isItemFlete) {
                          comfortSummary.push(item.tipoVehiculoFlete || 'Vehículo de carga');
                          if (item.tiposCargaFlete) comfortSummary.push(`Carga: ${item.tiposCargaFlete}`);
                          if (item.serviciosAdicionalesFlete) comfortSummary.push(item.serviciosAdicionalesFlete);
                          comfortSummary.push('WhatsApp directo');
                        } else if (isItemDelivery) {
                          comfortSummary.push('🎒 Bolso/Mochila Delivery');
                          if (item.baul) comfortSummary.push('Baúl');
                          comfortSummary.push('WhatsApp directo');
                        } else if (normType === 'moto') {
                          comfortSummary.push(item.cascoExtra ? 'Casco extra' : 'Sin casco extra');
                          if (item.baul) comfortSummary.push('Baúl');
                        } else {
                          comfortSummary.push(`${item.asientos || 4} plazas`);
                          if (item.aireAcondicionado !== false) comfortSummary.push('Aire');
                          if (item.baul !== false) comfortSummary.push('Baúl');
                          if (item.aceptaMascotas) comfortSummary.push('Mascotas');
                        }
                        if (item.empresaAseguradora || item.numeroPoliza) {
                          comfortSummary.push(item.empresaAseguradora ? `Seguro ${item.empresaAseguradora}` : 'Con seguro');
                        }

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              playMicroSound('ui_tap');
                              setFeaturedIndex(idx);
                            }}
                            className={`w-full min-h-[56px] p-2.5 rounded-2xl border-2 text-left transition-all cursor-pointer active:scale-[0.99] ${
                              isSelected
                                ? itemBusy
                                  ? 'bg-[#FFF19A]/12 border-[#FFF19A] shadow-[0_0_0_1px_rgba(255,241,154,0.35)]'
                                  : itemPaused
                                  ? 'bg-white/[0.08] border-white/60'
                                  : isItemFlete
                                  ? 'bg-sky-400/12 border-sky-400 shadow-[0_0_0_1px_rgba(56,189,248,0.35)]'
                                  : 'bg-[#B7F36B]/12 border-[#B7F36B] shadow-[0_0_0_1px_rgba(183,243,107,0.35)]'
                                : 'bg-[#101114]/90 border-white/15 hover:border-white/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                    itemBusy ? 'bg-[#FFF19A]' : itemPaused ? 'bg-[#9299A5]' : 'bg-[#B7F36B]'
                                  }`}
                                />
                                <span className="font-black text-xs text-white truncate">
                                  {item.driverName}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-black shrink-0 border ${
                                    item.isSameCityAsPassenger
                                      ? 'bg-[#B7F36B]/15 border-[#B7F36B]/55 text-[#B7F36B]'
                                      : 'bg-[#FFF19A]/12 border-[#FFF19A]/40 text-[#FFF19A]'
                                  }`}
                                >
                                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                                  <span>{item.resolvedCiudad}</span>
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 border ${
                                    isItemFlete
                                      ? 'bg-sky-400/15 border-sky-400/55 text-sky-300'
                                      : isItemDelivery
                                      ? 'bg-[#B7F36B]/15 border-[#B7F36B]/55 text-[#B7F36B]'
                                      : 'bg-[#FFF19A]/12 border-[#FFF19A]/40 text-[#FFF19A]'
                                  }`}
                                >
                                  {isItemFlete
                                    ? '🚚 Flete'
                                    : isItemDelivery
                                    ? '🎒 Delivery'
                                    : normType === 'moto'
                                    ? '🏍️ Moto Taxi'
                                    : '🚗 Auto Taxi'}
                                </span>
                                {isSelected && (
                                  <span className="text-[10px] font-black text-[#B7F36B] shrink-0">
                                    · Elegido
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[10px] font-black uppercase shrink-0 tabular-nums">
                                <span
                                  className="text-[#FFF19A] flex items-center gap-0.5 font-mono"
                                  title={
                                    item.ratingCount > 0
                                      ? `Promedio real de ${item.ratingCount} calificación(es): ${item.rating.toFixed(1)}/5`
                                      : 'Sin calificaciones de usuarios aún (0)'
                                  }
                                >
                                  <Star className="w-3 h-3 fill-[#FFF19A] text-[#FFF19A]" />
                                  <span>{item.rating > 0 ? item.rating.toFixed(1) : '0'}</span>
                                  {item.ratingCount > 0 && (
                                    <span className="text-[9.5px] text-[#9299A5] font-semibold">
                                      ({item.ratingCount})
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={
                                    itemBusy
                                      ? 'text-[#FFF19A]'
                                      : itemPaused
                                      ? 'text-[#D0D5DD]'
                                      : 'text-[#B7F36B]'
                                  }
                                >
                                  {itemBusy ? 'Ocupado' : itemPaused ? 'En pausa' : 'Disponible'}
                                </span>
                              </div>
                            </div>

                            <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-[#9299A5] tabular-nums">
                              <span className="truncate text-white/85 font-semibold">
                                {isItemFlete
                                  ? item.tipoVehiculoFlete || item.vehicleModel || 'Flete'
                                  : item.vehicleModel ||
                                    (isItemDelivery ? 'Delivery' : normType === 'moto' ? 'Moto Taxi' : 'Auto Taxi')}
                                {(item.patente || item.plate)
                                  ? ` · ${(item.patente || item.plate)?.toUpperCase()}`
                                  : ''}
                              </span>
                              <span className="shrink-0 font-mono text-[#B7F36B] font-bold">
                                a {item.formattedDistance}
                              </span>
                            </div>

                            <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-[#9299A5]">
                              <span className="truncate">
                                {comfortSummary.join(' · ')}
                              </span>
                              <span className="shrink-0 font-mono font-bold text-white/80 tabular-nums">
                                {itemSafety}% seg.
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar shrink-0">
                    {consoleMatchingTaxis.map((item, idx) => {
                      const itemPaused = item.isEnPausa;
                      const itemBusy = !item.isDesocupado && !itemPaused;
                      const isSelected = idx === safeFeaturedIndex;
                      const svc = resolveTaxiServiceType(item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setFeaturedIndex(idx)}
                          title={`${item.driverName} · ${
                            svc === 'flete'
                              ? item.tipoVehiculoFlete || 'Flete'
                              : item.vehicleModel ||
                                (svc === 'delivery'
                                  ? 'Delivery'
                                  : svc === 'moto'
                                  ? 'Moto Taxi'
                                  : 'Auto Taxi')
                          } · ⭐ ${item.rating > 0 ? item.rating.toFixed(1) : '0'}${item.ratingCount > 0 ? ` (${item.ratingCount})` : ''} · ${itemPaused ? 'EN PAUSA' : itemBusy ? 'OCUPADO (En viaje)' : 'DISPONIBLE'}`}
                          className={`px-2.5 py-1.5 rounded-xl border text-[10.5px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-all ${
                            isSelected
                              ? itemBusy
                                ? 'bg-[#FFF19A]/20 border-[#FFF19A] text-white'
                                : itemPaused
                                ? 'bg-white/10 border-white/40 text-white'
                                : 'bg-[#B7F36B]/20 border-[#B7F36B] text-white'
                              : 'bg-[#101114] border-white/15 text-[#9299A5] hover:border-white/35 hover:text-white'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              itemBusy ? 'bg-[#FFF19A]' : itemPaused ? 'bg-[#9299A5]' : 'bg-[#B7F36B]'
                            }`}
                          />
                          <span className="truncate max-w-[92px] text-white">{item.driverName}</span>
                          <span className="inline-flex items-center gap-0.5 font-mono font-bold text-[#FFF19A] text-[10px] shrink-0">
                            <Star className="w-2.5 h-2.5 fill-[#FFF19A] text-[#FFF19A]" />
                            <span>{item.rating > 0 ? item.rating.toFixed(1) : '0'}</span>
                          </span>
                          <span
                            className={`text-[8.5px] font-black uppercase px-1 py-0.2 rounded ${
                              svc === 'flete'
                                ? 'bg-sky-400/20 text-sky-300'
                                : svc === 'delivery'
                                ? 'bg-[#B7F36B]/20 text-[#B7F36B]'
                                : 'bg-[#FFF19A]/15 text-[#FFF19A]'
                            }`}
                          >
                            {svc === 'flete'
                              ? 'Flete'
                              : svc === 'delivery'
                              ? 'Deliv.'
                              : svc === 'moto'
                              ? 'Moto'
                              : 'Auto'}
                          </span>
                          <span
                            className={`text-[9px] font-black uppercase ${
                              itemBusy ? 'text-[#FFF19A]' : itemPaused ? 'text-[#D0D5DD]' : 'text-[#B7F36B]'
                            }`}
                          >
                            {itemBusy ? 'Ocup.' : itemPaused ? 'Pausa' : 'Disp.'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}

              {/* Contenedor Único: Logo Botón (siguiente ficha del mismo servicio) + Ficha Completa */}
              <div
                className={`relative z-0 grid grid-cols-12 items-stretch ${
                  isPasajeroFullHeightCard
                    ? isCompactWithAd
                      ? 'grow shrink-0 gap-1.5'
                      : 'grow shrink-0 min-h-[210px] sm:min-h-[220px] gap-2.5'
                    : isPasajeroViewer || isPrestadorRole
                    ? 'gap-2'
                    : 'gap-2.5'
                }`}
              >
                {/* Lado Izquierdo: Botón Logo del servicio seleccionado para recorrer las demás fichas */}
                <button
                  type="button"
                  onClick={() => {
                    if (consoleMatchingTaxis.length > 1) {
                      setFeaturedIndex((prev) => (prev + 1) % consoleMatchingTaxis.length);
                    }
                  }}
                  disabled={consoleMatchingTaxis.length <= 1}
                  className={`col-span-5 rounded-2xl bg-[#101114] border-2 ${
                    isCompactWithAd
                      ? 'p-1.5 sm:p-2'
                      : isPasajeroFullHeightCard
                      ? 'p-2.5 sm:p-3'
                      : isPasajeroViewer || isPrestadorRole
                      ? 'p-2'
                      : 'p-2.5'
                  } flex flex-col items-center justify-between transition-all group text-left ${
                    consoleMatchingTaxis.length > 1
                      ? 'border-[#FFF19A]/40 hover:border-[#FFF19A] cursor-pointer active:scale-[0.98]'
                      : 'border-white/15 cursor-default'
                  }`}
                  title={
                    consoleMatchingTaxis.length > 1
                      ? `Tocar logo para ver el siguiente ${consoleServiceLabel} (${safeFeaturedIndex + 1} de ${consoleMatchingTaxis.length})`
                      : `${consoleServiceLabel} activo`
                  }
                >
                  <div className="w-full flex items-center justify-between text-[10px] font-black uppercase tracking-wider px-0.5 gap-1">
                    <span
                      className={`font-mono truncate ${
                        consoleVehicleType === 'flete'
                          ? 'text-sky-300'
                          : consoleVehicleType === 'delivery' || isFeaturedMotoDelivery
                          ? 'text-[#B7F36B]'
                          : 'text-[#FFF19A]'
                      }`}
                    >
                      {consoleVehicleType === 'flete'
                        ? 'FLETE'
                        : consoleVehicleType === 'delivery'
                        ? 'DELIVERY'
                        : consoleVehicleType === 'moto'
                        ? 'MOTO TAXI'
                        : 'AUTO TAXI'}
                    </span>
                    <span className="text-[9px] bg-[#202329] px-1.5 py-0.5 rounded text-white border border-white/10 font-mono shrink-0">
                      {consoleMatchingTaxis.length > 0
                        ? `${safeFeaturedIndex + 1} / ${consoleMatchingTaxis.length}`
                        : '0'}
                    </span>
                  </div>

                  <div
                    className={`my-0.5 flex items-center justify-center w-full rounded-xl bg-[#080A0D] overflow-hidden p-1 ${
                      isCompactWithAd
                        ? 'h-[76px] sm:h-[104px] shrink-0'
                        : isPasajeroFullHeightCard
                        ? 'flex-1 min-h-[120px] sm:min-h-[145px] my-1'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'h-[86px] sm:h-[116px]'
                        : 'my-1 h-[145px]'
                    }`}
                  >
                    <img
                      src={
                        consoleVehicleType === 'flete'
                          ? fleteVehicleImg
                          : consoleVehicleType === 'delivery'
                          ? deliveryVehicleImg
                          : consoleVehicleType === 'auto'
                          ? '/assets/aistudio/auto_vehicle.png'
                          : '/assets/aistudio/moto_vehicle.png'
                      }
                      alt={
                        consoleVehicleType === 'flete'
                          ? 'Flete UPPA'
                          : consoleVehicleType === 'delivery'
                          ? 'Delivery UPPA'
                          : consoleVehicleType === 'auto'
                          ? 'Auto Taxi UPPA'
                          : 'Moto Taxi UPPA'
                      }
                      referrerPolicy="no-referrer"
                      className={`max-h-full object-contain transition-transform duration-300 ${
                        consoleVehicleType === 'delivery' ? 'rotate-180 ' : ''
                      }${consoleMatchingTaxis.length > 1 ? 'group-hover:scale-105' : ''}`}
                    />
                  </div>

                  {activeDriverFeatured && (
                    <div
                      className={`w-full py-1 px-2 rounded-lg text-[9.5px] font-black uppercase text-center mb-1 ${
                        isFeaturedOcupado
                          ? 'bg-[#FFF19A] text-[#101114]'
                          : isFeaturedPaused
                          ? 'bg-[#2A2E37] text-white border border-white/25'
                          : 'bg-[#B7F36B] text-[#101114]'
                      }`}
                    >
                      {isFeaturedOcupado
                        ? '● Ocupado'
                        : isFeaturedPaused
                        ? '● En Pausa'
                        : '● Disponible'}
                    </div>
                  )}

                  <div className="text-[10px] text-[#9299A5] font-bold text-center w-full pt-1.5 border-t border-white/10 leading-tight">
                    {consoleMatchingTaxis.length > 1 ? (
                      <>
                        Tocar logo ➔ <span className="text-[#FFF19A]">Ver siguiente</span>
                      </>
                    ) : consoleMatchingTaxis.length === 1 ? (
                      <span className="text-[#B7F36B]">Único activo</span>
                    ) : (
                      <span>Sin activos</span>
                    )}
                  </div>
                </button>

                {/* Lado Derecho: Ficha Única Completa del Prestador */}
                {activeDriverFeatured ? (
                  <div
                    className={`col-span-7 rounded-2xl bg-[#101114] border-2 flex flex-col justify-between ${
                      isCompactWithAd
                        ? 'p-1.5 sm:p-2 space-y-1'
                        : isPasajeroFullHeightCard
                        ? 'p-2.5 sm:p-3 space-y-2'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'p-2 sm:p-2.5 space-y-1.5'
                        : 'p-3 space-y-2'
                    } ${
                      isFeaturedOcupado
                        ? 'border-[#FFF19A]/70'
                        : isFeaturedPaused
                        ? 'border-white/25 opacity-90'
                        : consoleVehicleType === 'flete'
                        ? 'border-sky-400/60'
                        : 'border-[#B7F36B]/55'
                    }`}
                  >
                    <div className={isPasajeroViewer || isPrestadorRole ? 'space-y-1' : 'space-y-1.5'}>
                      <div
                        className={`px-2 py-0.5 rounded-lg text-[9.5px] font-black uppercase tracking-wide flex items-center justify-between gap-1 ${
                          isFeaturedOcupado
                            ? 'bg-[#FFF19A]/15 border border-[#FFF19A]/60 text-[#FFF19A]'
                            : isFeaturedPaused
                            ? 'bg-[#2A2E37] border border-white/25 text-[#D0D5DD]'
                            : 'bg-[#B7F36B]/15 border border-[#B7F36B]/60 text-[#B7F36B]'
                        }`}
                      >
                        <span>
                          {isFeaturedOcupado
                            ? 'Ocupado · En viaje'
                            : isFeaturedPaused
                            ? 'En pausa'
                            : consoleVehicleType === 'flete' || consoleVehicleType === 'delivery'
                            ? 'Disponible · WhatsApp directo'
                            : 'Disponible ahora'}
                        </span>
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isFeaturedOcupado
                              ? 'bg-[#FFF19A] animate-pulse'
                              : isFeaturedPaused
                              ? 'bg-[#9299A5]'
                              : 'bg-[#B7F36B]'
                          }`}
                        />
                      </div>

                      <div className="flex items-start gap-2">
                        <div className="relative shrink-0">
                          <div
                            className={`${
                              isCompactWithAd
                                ? 'w-7 h-7 sm:w-9 sm:h-9'
                                : isPasajeroFullHeightCard
                                ? 'w-10 h-10'
                                : isPasajeroViewer || isPrestadorRole
                                ? 'w-8 h-8 sm:w-9 sm:h-9'
                                : 'w-10 h-10'
                            } rounded-xl bg-[#202329] border border-[#B7F36B] overflow-hidden flex items-center justify-center`}
                          >
                            {activeDriverFeatured.avatarUrl ? (
                              <img
                                src={activeDriverFeatured.avatarUrl}
                                alt={activeDriverFeatured.driverName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-sm font-black text-[#B7F36B]">
                                {activeDriverFeatured.driverName.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <span
                            className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full ring-2 ring-[#101114] ${
                              isFeaturedOcupado
                                ? 'bg-[#FFF19A]'
                                : isFeaturedPaused
                                ? 'bg-[#9299A5]'
                                : 'bg-[#B7F36B]'
                            }`}
                            title={
                              isFeaturedOcupado
                                ? 'En viaje (Ocupado)'
                                : isFeaturedPaused
                                ? 'En pausa'
                                : 'Disponible'
                            }
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            <h4 className="font-black text-white text-xs sm:text-sm truncate leading-tight">
                              {activeDriverFeatured.driverName}
                            </h4>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-black uppercase shrink-0 ${
                                isFeaturedOcupado
                                  ? 'bg-[#FFF19A] text-[#101114]'
                                  : isFeaturedPaused
                                  ? 'bg-[#2A2E37] text-white border border-white/25'
                                  : 'bg-[#B7F36B] text-[#101114]'
                              }`}
                            >
                              {isFeaturedOcupado
                                ? 'OCUPADO'
                                : isFeaturedPaused
                                ? 'EN PAUSA'
                                : 'DISPONIBLE'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#9299A5] truncate mt-0.5">
                            {consoleVehicleType === 'flete'
                              ? `Vehículo: ${activeDriverFeatured.tipoVehiculoFlete || activeDriverFeatured.vehicleModel}`
                              : activeDriverFeatured.vehicleModel}
                          </p>
                        </div>
                      </div>

                      {/* Patente, Calificación y Viajes */}
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-white text-[#101114] font-mono font-black text-[10px] border border-[#9299A5] tracking-wider uppercase truncate max-w-[110px]">
                          {activeDriverFeatured.plateNumber}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="text-[#FFF19A] font-bold text-xs flex items-center gap-0.5 font-mono"
                            title={
                              activeDriverFeatured.ratingCount > 0
                                ? `Calificación promedio real de ${activeDriverFeatured.ratingCount} usuario(s): ${activeDriverFeatured.rating.toFixed(1)}/5`
                                : 'Sin calificaciones de usuarios aún (0)'
                            }
                          >
                            <Star className="w-3.5 h-3.5 fill-[#FFF19A] text-[#FFF19A]" />
                            <span>
                              {activeDriverFeatured.rating > 0 ? activeDriverFeatured.rating.toFixed(1) : '0'}
                            </span>
                            {activeDriverFeatured.ratingCount > 0 && (
                              <span className="text-[10px] text-[#9299A5] font-semibold">
                                ({activeDriverFeatured.ratingCount})
                              </span>
                            )}
                          </span>
                          {consoleVehicleType !== 'flete' && consoleVehicleType !== 'delivery' && (
                            <span className="text-[10px] text-[#9299A5] font-semibold">
                              · {activeDriverFeatured.completedRides} viajes
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Distancia GPS, Zona y Tiempo restante de turno */}
                      <div className="flex flex-wrap items-center gap-1 text-[10px]">
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-bold px-1.5 py-0.5 rounded-md ${
                            activeDriverFeatured.isClosest && !isFeaturedOcupado
                              ? 'bg-[#B7F36B] text-[#101114] font-black'
                              : 'bg-[#202329] text-white border border-white/10'
                          }`}
                          title="Distancia aproximada en línea recta según coordenadas GPS"
                        >
                          <Navigation className="w-2.5 h-2.5" />
                          <span>a {activeDriverFeatured.formattedDistance}</span>
                          {activeDriverFeatured.isClosest && !isFeaturedOcupado && (
                            <span className="uppercase font-black">(Más cercano)</span>
                          )}
                        </span>

                        <span className="inline-flex items-center gap-1 font-mono font-bold px-1.5 py-0.5 rounded-md bg-[#202329] border border-white/10 text-[#B7F36B]">
                          <Clock className="w-2.5 h-2.5" />
                          <span>{formatRemainingTime(activeDriverFeatured.endsAt)}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[10.5px] text-white min-w-0 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-black text-[10px] border shrink-0 ${
                            activeDriverFeatured.isSameCityAsPassenger
                              ? 'bg-[#B7F36B]/15 border-[#B7F36B]/50 text-[#B7F36B]'
                              : 'bg-[#FFF19A]/15 border-[#FFF19A]/45 text-[#FFF19A]'
                          }`}
                        >
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span>Ciudad: {activeDriverFeatured.ciudad}</span>
                        </span>
                        {activeDriverFeatured.zone &&
                          !isSameCity(activeDriverFeatured.zone, activeDriverFeatured.ciudad) && (
                            <span className="truncate text-[#9299A5] text-[10px]">
                              · {activeDriverFeatured.zone}
                            </span>
                          )}
                      </div>

                      {/* Confort, Capacidad o Datos Específicos de Flete / Delivery */}
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {consoleVehicleType === 'flete' ? (
                          <>
                            {activeDriverFeatured.tipoVehiculoFlete && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-black bg-sky-400/15 border border-sky-400/55 text-sky-200">
                                <Truck className="w-2.5 h-2.5 shrink-0" />
                                <span>{activeDriverFeatured.tipoVehiculoFlete}</span>
                              </span>
                            )}
                            {activeDriverFeatured.tiposCargaFlete && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-[#FFF19A]/45 text-[#FFF19A]">
                                <span>📦</span>
                                <span>Carga: {activeDriverFeatured.tiposCargaFlete}</span>
                              </span>
                            )}
                            {activeDriverFeatured.serviciosAdicionalesFlete && (
                              <span className="inline-flex items-start gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-[#B7F36B]/45 text-[#B7F36B] text-left leading-snug">
                                <span className="shrink-0">🛠️</span>
                                <span>{activeDriverFeatured.serviciosAdicionalesFlete}</span>
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-black bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B]">
                              <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                              <span>Directo WhatsApp</span>
                            </span>
                          </>
                        ) : consoleVehicleType === 'delivery' ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-black bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B]">
                              <span>🎒</span>
                              <span>Bolso/Mochila Delivery</span>
                            </span>
                            {activeDriverFeatured.baul && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-white/15 text-white">
                                <span>📦</span>
                                <span>Baúl</span>
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-black bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B]">
                              <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                              <span>Directo WhatsApp</span>
                            </span>
                          </>
                        ) : consoleVehicleType === 'moto' ? (
                          <>
                            {activeDriverFeatured.bolsoDelivery && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-black bg-[#B7F36B]/15 border border-[#B7F36B]/55 text-[#B7F36B]">
                                <span>🎒</span>
                                <span>Bolso/Mochila Delivery</span>
                              </span>
                            )}
                            {(!activeDriverFeatured.bolsoDelivery || activeDriverFeatured.cascoExtra) && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-[#FFF19A]/35 text-[#FFF19A]">
                                <span>🪖</span>
                                <span>
                                  {activeDriverFeatured.cascoExtra ? 'Casco extra' : 'Sin casco extra'}
                                </span>
                              </span>
                            )}
                            {activeDriverFeatured.baul && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-white/15 text-white">
                                <span>📦</span>
                                <span>Baúl</span>
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-white/15 text-white">
                              <span>👥</span>
                              <span>{activeDriverFeatured.asientos} as.</span>
                            </span>
                            {activeDriverFeatured.aireAcondicionado && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-[#B7F36B]/35 text-[#B7F36B]">
                                <span>❄️</span>
                                <span>Aire</span>
                              </span>
                            )}
                            {activeDriverFeatured.baul && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-white/15 text-white">
                                <span>🧳</span>
                                <span>Baúl</span>
                              </span>
                            )}
                            {activeDriverFeatured.aceptaMascotas && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-[#FFF19A]/35 text-[#FFF19A]">
                                <span>🐾</span>
                                <span>Mascotas</span>
                              </span>
                            )}
                          </>
                        )}
                        {(activeDriverFeatured.empresaAseguradora || activeDriverFeatured.numeroPoliza) && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#202329] border border-[#B7F36B]/40 text-[#B7F36B]">
                            <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                            <span>
                              {activeDriverFeatured.empresaAseguradora || 'Seguro'}
                              {activeDriverFeatured.numeroPoliza ? ` · Pól. ${activeDriverFeatured.numeroPoliza}` : ''}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Barra de Seguridad Verificada */}
                    <div className="pt-1.5 border-t border-white/10 space-y-1">
                      <div className="text-[10px] text-[#9299A5] leading-tight flex items-center justify-between">
                        <span>{activeDriverFeatured.safetyIndex}% seguridad</span>
                        <span className="text-[#B7F36B] font-black">Verificado</span>
                      </div>
                      <div className="w-full bg-[#202329] h-2 rounded-full overflow-hidden border border-white/10">
                        <div
                          className="h-full bg-[#B7F36B] rounded-full transition-all"
                          style={{ width: `${Math.min(100, Math.max(10, activeDriverFeatured.safetyIndex))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`col-span-7 rounded-2xl bg-[#101114] border-2 border-white/10 flex flex-col justify-between ${
                      isCompactWithAd
                        ? 'p-1.5 sm:p-2 space-y-1'
                        : isPasajeroFullHeightCard
                        ? 'p-2.5 sm:p-3 space-y-2'
                        : isPasajeroViewer || isPrestadorRole
                        ? 'p-2 sm:p-2.5 space-y-1.5'
                        : 'p-3 space-y-2.5'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[#FFF19A]">
                        {consoleVehicleType === 'flete' ? (
                          <Truck className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300" />
                        ) : consoleVehicleType === 'delivery' ? (
                          <Package className="w-4 h-4 sm:w-5 sm:h-5 text-[#B7F36B]" />
                        ) : consoleVehicleType === 'moto' ? (
                          <Bike className="w-4 h-4 sm:w-5 sm:h-5" />
                        ) : (
                          <Car className="w-4 h-4 sm:w-5 sm:h-5" />
                        )}
                        <h4 className="font-black text-white text-xs leading-tight">
                          Sin {consoleServiceLabel} activos
                        </h4>
                      </div>
                      <p className="text-[10.5px] text-[#9299A5] leading-snug">
                        No hay prestadores reales de {consoleServiceLabel} con turno vigente en este momento.
                      </p>
                    </div>
                    {isPasajeroViewer || isViajanteLogueado ? (
                      <p className="text-[10px] text-[#9299A5] leading-snug pt-1 border-t border-white/10">
                        Si querés postularte como prestador, ingresá en{' '}
                        <strong className="text-white">Perfil</strong>.
                      </p>
                    ) : isPrestadorRole ? (
                      <p className="text-[10.5px] text-[#B7F36B] leading-snug pt-1 border-t border-white/10">
                        Tocá <strong className="text-white">Prestar Servicio</strong> abajo para completar el formulario de {consoleServiceLabel}.
                      </p>
                    ) : null}
                  </div>
                )}
              </div>

              {/* Botones Integrados de Acción de la Ficha:
                  - En Pasajero: fila compacta (Calificar / Mapa / WhatsApp) para mantener toda la ficha fija sin scroll */}
              {(isPasajeroViewer || isViajanteLogueado) && activeDriverFeatured && featuredAccess && (() => {
                const showInlineWhatsappRow = Boolean(
                  chatWhatsAppUrl &&
                    !(
                      consoleVehicleType === 'delivery' ||
                      consoleVehicleType === 'flete' ||
                      (consoleVehicleType === 'moto' && Boolean(activeDriverFeatured?.bolsoDelivery))
                    )
                );

                if (isPasajeroViewer) {
                  const pasajeroCols =
                    onSelectTaxiOnMap && showInlineWhatsappRow
                      ? 'grid-cols-3'
                      : onSelectTaxiOnMap || showInlineWhatsappRow
                      ? 'grid-cols-2'
                      : 'grid-cols-1';
                  return (
                    <div className={`relative z-10 grid gap-1.5 shrink-0 ${pasajeroCols}`}>
                      <button
                        type="button"
                        disabled={!featuredAccess.canRate}
                        onClick={() => {
                          if (!featuredAccess.canRate) return;
                          if (featuredAccess.eligibleCompletedRide) {
                            setCalificarTarget({
                              driverId: activeDriverFeatured.userId || activeDriverFeatured.id,
                              driverName: activeDriverFeatured.driverName,
                              solicitudId: featuredAccess.eligibleCompletedRide.id,
                              origen: featuredAccess.eligibleCompletedRide.origen,
                              destino: featuredAccess.eligibleCompletedRide.destino,
                            });
                          } else if (featuredAccess.canRateDelivery) {
                            const isFlete = consoleVehicleType === 'flete';
                            setCalificarTarget({
                              driverId: activeDriverFeatured.userId || activeDriverFeatured.id,
                              driverName: activeDriverFeatured.driverName,
                              solicitudId: `${isFlete ? 'flete' : 'delivery'}-${activeDriverFeatured.userId || activeDriverFeatured.id}`,
                              origen: isFlete ? 'Servicio Flete' : 'Servicio Delivery',
                              destino:
                                activeDriverFeatured.ciudad ||
                                activeDriverFeatured.zone ||
                                (isFlete ? 'Flete / Mudanza' : 'Envío / Delivery'),
                            });
                          }
                        }}
                        className={`${
                          isCompactWithAd ? 'min-h-[34px] py-1' : isPasajeroFullHeightCard ? 'min-h-[42px] py-2' : 'min-h-[38px] py-1.5'
                        } px-2 rounded-xl border-2 text-[11px] sm:text-xs font-black flex items-center justify-center gap-1 transition-all ${
                          featuredAccess.canRate
                            ? 'uppa-cta-yellow uppa-calificar-destello border-[#101114] text-[#101114] cursor-pointer active:scale-95'
                            : 'bg-[#101114]/60 text-[#9299A5] border-white/10 opacity-45 cursor-not-allowed'
                        }`}
                        title={
                          featuredAccess.canRate
                            ? featuredAccess.eligibleCompletedRide
                              ? `Calificar tu viaje finalizado con ${activeDriverFeatured.driverName} (1 = Malo, 5 = Muy Bueno)`
                              : `Calificar el servicio ${consoleServiceLabel} de ${activeDriverFeatured.driverName} (1 = Malo, 5 = Muy Bueno)`
                            : consoleVehicleType === 'delivery' || consoleVehicleType === 'flete'
                            ? isDriverAlreadyRatedByMe(
                                activeDriverFeatured.userId || activeDriverFeatured.id,
                                activeDriverFeatured.driverName
                              )
                              ? `Ya calificaste a este prestador de ${consoleServiceLabel}`
                              : 'No podés calificar tu propia ficha'
                            : isFeaturedOcupado
                            ? 'No disponible mientras el prestador lleva un pasajero'
                            : 'Solo podés calificar cuando tomes un servicio con este prestador y finalice el viaje'
                        }
                      >
                        <Star className={`w-3.5 h-3.5 shrink-0 ${featuredAccess.canRate ? 'fill-[#101114]' : ''}`} />
                        <span className="truncate">Calificar</span>
                      </button>

                      {onSelectTaxiOnMap && (
                        <button
                          type="button"
                          onClick={() => onSelectTaxiOnMap(activeDriverFeatured.rawTaxi)}
                          className={`${
                            isCompactWithAd ? 'min-h-[34px] py-1' : isPasajeroFullHeightCard ? 'min-h-[42px] py-2' : 'min-h-[38px] py-1.5'
                          } px-2 rounded-xl bg-[#101114] hover:border-white text-white border-2 border-white/20 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-all active:scale-95 cursor-pointer`}
                          title={`Ver a ${activeDriverFeatured.driverName} en el mapa y trazar ruta`}
                        >
                          <Navigation className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                          <span className="truncate">Mapa</span>
                        </button>
                      )}

                      {showInlineWhatsappRow && chatWhatsAppUrl && (
                        featuredAccess.isWhatsAppLocked ? (
                          <button
                            type="button"
                            disabled
                            title={
                              isFeaturedPaused
                                ? 'El prestador se puso EN PAUSA temporalmente. Se habilita al volver a DISPONIBLE.'
                                : 'WhatsApp bloqueado mientras el prestador lleva un pasajero. Se habilita al pasar a DISPONIBLE.'
                            }
                            className={`${
                              isCompactWithAd ? 'min-h-[34px] py-1' : isPasajeroFullHeightCard ? 'min-h-[42px] py-2' : 'min-h-[38px] py-1.5'
                            } px-2 rounded-xl bg-[#101114]/70 border-2 border-white/10 text-[11px] sm:text-xs font-black text-[#9299A5] flex items-center justify-center gap-1 opacity-60 cursor-not-allowed`}
                          >
                            <Lock className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                            <span className="truncate">{isFeaturedPaused ? 'En pausa' : 'En viaje'}</span>
                          </button>
                        ) : (
                          <a
                            href={chatWhatsAppUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Abrir WhatsApp directo con ${activeDriverFeatured.driverName}`}
                            className={`${
                              isCompactWithAd ? 'min-h-[34px] py-1' : isPasajeroFullHeightCard ? 'min-h-[42px] py-2' : 'min-h-[38px] py-1.5'
                            } px-2 rounded-xl bg-[#101114] hover:border-[#B7F36B] border-2 border-[#B7F36B]/50 text-[#B7F36B] text-[11px] sm:text-xs font-black flex items-center justify-center gap-1 transition-all cursor-pointer active:scale-95`}
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">WhatsApp</span>
                          </a>
                        )
                      )}
                    </div>
                  );
                }

                return (
                <div className="space-y-2 pt-0.5">
                  <div className={`grid gap-2 ${onSelectTaxiOnMap ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    <button
                      type="button"
                      disabled={!featuredAccess.canRate}
                      onClick={() => {
                        if (!featuredAccess.canRate) return;
                        if (featuredAccess.eligibleCompletedRide) {
                          setCalificarTarget({
                            driverId: activeDriverFeatured.userId || activeDriverFeatured.id,
                            driverName: activeDriverFeatured.driverName,
                            solicitudId: featuredAccess.eligibleCompletedRide.id,
                            origen: featuredAccess.eligibleCompletedRide.origen,
                            destino: featuredAccess.eligibleCompletedRide.destino,
                          });
                        } else if (featuredAccess.canRateDelivery) {
                          const isFlete = consoleVehicleType === 'flete';
                          setCalificarTarget({
                            driverId: activeDriverFeatured.userId || activeDriverFeatured.id,
                            driverName: activeDriverFeatured.driverName,
                            solicitudId: `${isFlete ? 'flete' : 'delivery'}-${activeDriverFeatured.userId || activeDriverFeatured.id}`,
                            origen: isFlete ? 'Servicio Flete' : 'Servicio Delivery',
                            destino:
                              activeDriverFeatured.ciudad ||
                              activeDriverFeatured.zone ||
                              (isFlete ? 'Flete / Mudanza' : 'Envío / Delivery'),
                          });
                        }
                      }}
                      className={`min-h-[42px] px-3 py-2 rounded-xl border-2 text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
                        featuredAccess.canRate
                          ? 'uppa-cta-yellow uppa-calificar-destello border-[#101114] text-[#101114] cursor-pointer active:scale-95'
                          : 'bg-[#101114]/60 text-[#9299A5] border-white/10 opacity-45 cursor-not-allowed'
                      }`}
                      title={
                        featuredAccess.canRate
                          ? featuredAccess.eligibleCompletedRide
                            ? `Calificar tu viaje finalizado con ${activeDriverFeatured.driverName} (1 = Malo, 5 = Muy Bueno)`
                            : `Calificar el servicio ${consoleServiceLabel} de ${activeDriverFeatured.driverName} (1 = Malo, 5 = Muy Bueno)`
                          : consoleVehicleType === 'delivery' || consoleVehicleType === 'flete'
                          ? isDriverAlreadyRatedByMe(
                              activeDriverFeatured.userId || activeDriverFeatured.id,
                              activeDriverFeatured.driverName
                            )
                            ? `Ya calificaste a este prestador de ${consoleServiceLabel}`
                            : 'No podés calificar tu propia ficha'
                          : isFeaturedOcupado
                          ? 'No disponible mientras el prestador lleva un pasajero'
                          : 'Solo podés calificar cuando tomes un servicio con este prestador y finalice el viaje'
                      }
                    >
                      <Star className={`w-3.5 h-3.5 ${featuredAccess.canRate ? 'fill-[#101114]' : ''}`} />
                      <span>Calificar</span>
                    </button>

                    {onSelectTaxiOnMap && (
                      <button
                        type="button"
                        onClick={() => onSelectTaxiOnMap(activeDriverFeatured.rawTaxi)}
                        className="min-h-[42px] px-3 py-2 rounded-xl bg-[#101114] hover:border-white text-white border-2 border-white/20 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                        title={`Ver a ${activeDriverFeatured.driverName} en el mapa y trazar ruta`}
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#FFF19A]" />
                        <span>Mapa</span>
                      </button>
                    )}
                  </div>

                  {showInlineWhatsappRow && chatWhatsAppUrl &&
                    (featuredAccess.isWhatsAppLocked ? (
                      <button
                        type="button"
                        disabled
                        title={
                          isFeaturedPaused
                            ? 'El prestador se puso EN PAUSA temporalmente. Se habilita al volver a DISPONIBLE.'
                            : 'WhatsApp bloqueado mientras el prestador lleva un pasajero. Se habilita al pasar a DISPONIBLE.'
                        }
                        className="w-full min-h-[46px] p-1.5 rounded-xl bg-[#101114]/70 border-2 border-white/10 flex items-center justify-between opacity-65 cursor-not-allowed"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[#202329] border border-white/15 flex items-center justify-center text-[#FFF19A] shrink-0">
                          <Lock className="w-4 h-4" />
                        </div>
                        <div className="text-[11px] font-black text-[#9299A5] px-2 text-center truncate">
                          {isFeaturedPaused
                            ? `${activeDriverFeatured.driverName} EN PAUSA · Disponible al reanudar`
                            : `${activeDriverFeatured.driverName} en viaje · WhatsApp bloqueado hasta DISPONIBLE`}
                        </div>
                        <span className="w-4 mr-2 shrink-0" />
                      </button>
                    ) : (
                      <a
                        href={chatWhatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Abrir WhatsApp directo con ${activeDriverFeatured.driverName}`}
                        className="w-full min-h-[46px] p-1.5 rounded-xl bg-[#101114] hover:border-[#B7F36B] border-2 border-white/15 flex items-center justify-between transition-all cursor-pointer group active:scale-[0.98]"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[#B7F36B] flex items-center justify-center text-[#101114] shrink-0">
                          <MessageCircle className="w-4 h-4" />
                        </div>
                        <div className="text-xs font-black text-white group-hover:text-[#B7F36B] transition-colors flex items-center gap-1 px-2 text-center truncate">
                          <span className="truncate">
                            Chatear con {activeDriverFeatured.driverName}
                          </span>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[#B7F36B] mr-2 shrink-0" />
                      </a>
                    ))}
                </div>
                );
              })()}

              {/* CTA Principal dentro del contenedor para Pasajero y Viajante:
                  - Delivery y Flete: Pedido directo por WhatsApp habilitado para ambos roles (botón único)
                  - Auto Taxi / Moto Taxi: Pedir Transporte para Pasajero */}
              {(isPasajeroViewer || isViajanteLogueado) && (() => {
                const isDirectWhatsappServiceSelected =
                  consoleVehicleType === 'delivery' ||
                  consoleVehicleType === 'flete' ||
                  (consoleVehicleType === 'moto' && Boolean(activeDriverFeatured?.bolsoDelivery));

                if (isDirectWhatsappServiceSelected) {
                  const isFleteSvc = consoleVehicleType === 'flete';
                  const canOrderDirectWhatsapp = Boolean(
                    activeDriverFeatured && chatWhatsAppUrl && !featuredAccess?.isWhatsAppLocked
                  );

                  return (
                    <div className={`relative z-10 ${isCompactWithAd ? 'pt-1.5 space-y-0.5' : isPasajeroViewer ? 'pt-2 space-y-1' : 'pt-2 space-y-1.5'} border-t border-white/10 shrink-0`}>
                      {canOrderDirectWhatsapp && activeDriverFeatured && chatWhatsAppUrl ? (
                        <a
                          href={chatWhatsAppUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Pedir ${isFleteSvc ? 'Flete' : 'Delivery'} por WhatsApp directo con ${activeDriverFeatured.driverName}`}
                          className={`w-full ${
                            isCompactWithAd
                              ? 'min-h-[38px] py-1.5'
                              : isPasajeroFullHeightCard
                              ? 'min-h-[48px] py-2.5'
                              : isPasajeroViewer
                              ? 'min-h-[42px] py-2'
                              : 'min-h-[48px] py-2.5'
                          } px-4 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all uppa-cta-green uppa-micro-lift cursor-pointer`}
                        >
                          <MessageCircle className="w-4 h-4 shrink-0" />
                          <span>
                            {isFleteSvc
                              ? 'Pedir Flete por WhatsApp Directo'
                              : 'Pedir Delivery por WhatsApp Directo'}
                          </span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          onClick={() => {
                            showActionError(
                              activeDriverFeatured && featuredAccess?.isWhatsAppLocked
                                ? `${activeDriverFeatured.driverName} está ${
                                    isFeaturedPaused ? 'en pausa' : 'ocupado'
                                  }. Elegí otro prestador disponible arriba.`
                                : `No hay prestadores de ${
                                    isFleteSvc ? 'Flete' : 'Delivery'
                                  } activos en este momento.`
                            );
                          }}
                          title={
                            activeDriverFeatured && featuredAccess?.isWhatsAppLocked
                              ? 'Prestador temporalmente no disponible'
                              : `Sin prestadores de ${isFleteSvc ? 'Flete' : 'Delivery'} activos`
                          }
                          className={`w-full ${
                            isCompactWithAd
                              ? 'min-h-[38px] py-1.5'
                              : isPasajeroFullHeightCard
                              ? 'min-h-[48px] py-2.5'
                              : isPasajeroViewer
                              ? 'min-h-[42px] py-2'
                              : 'min-h-[48px] py-2.5'
                          } px-4 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 bg-[#101114]/75 border-2 border-white/15 text-[#9299A5] opacity-60 cursor-not-allowed`}
                        >
                          <Lock className="w-4 h-4 text-[#FFF19A] shrink-0" />
                          <span>
                            {activeDriverFeatured && featuredAccess?.isWhatsAppLocked
                              ? `${isFleteSvc ? 'Flete' : 'Delivery'} ${
                                  isFeaturedPaused ? 'en pausa' : 'ocupado'
                                }`
                              : `Sin prestadores de ${isFleteSvc ? 'Flete' : 'Delivery'} activos`}
                          </span>
                        </button>
                      )}
                      <p className={`text-[10px] text-center text-[#9299A5] leading-snug truncate ${isCompactWithAd ? 'hidden sm:block' : ''}`}>
                        {activeDriverFeatured && !featuredAccess?.isWhatsAppLocked ? (
                          <span className="text-[#B7F36B] font-semibold">
                            {isFleteSvc ? '🚚 Flete' : '🎒 Delivery'} ·{' '}
                            <strong className="text-white">{activeDriverFeatured.driverName}</strong> · 📍{' '}
                            {activeDriverFeatured.ciudad} · WhatsApp directo
                          </span>
                        ) : activeDriverFeatured ? (
                          <span className="text-[#FFF19A] font-semibold">
                            Elegí otro prestador disponible de {isFleteSvc ? 'Flete' : 'Delivery'} arriba para pedir por WhatsApp.
                          </span>
                        ) : (
                          <span className="text-[#9299A5]">
                            Cuando se habilite un prestador de {isFleteSvc ? 'Flete' : 'Delivery'} podrás pedirlo directo por WhatsApp.
                          </span>
                        )}
                      </p>
                    </div>
                  );
                }

                if (isViajanteLogueado) {
                  return (
                    <div className="pt-2 border-t border-white/10">
                      <p className="text-[10.5px] text-center text-[#9299A5] leading-snug">
                        En rol <strong className="text-sky-300">Viajante</strong> podés compartir Auto Taxi desde{' '}
                        <strong className="text-white">Viajes Compartidos</strong> arriba, o elegir{' '}
                        <strong className="text-[#B7F36B]">Delivery</strong> /{' '}
                        <strong className="text-sky-300">Flete</strong> arriba para pedir directo por WhatsApp.
                      </p>
                    </div>
                  );
                }

                const isPedirDisabled = hasPassengerActiveRide;

                return (
                  <div className={`relative z-10 ${isCompactWithAd ? 'pt-1.5 space-y-0.5' : isPasajeroViewer ? 'pt-2 space-y-1' : 'pt-2 space-y-1.5'} border-t border-white/10 shrink-0`}>
                    <button
                      type="button"
                      disabled={isPedirDisabled}
                      onClick={() => {
                        if (hasPassengerActiveRide) {
                          showActionError(
                            'Tenés un viaje en curso. Esperá a que finalice el proceso del viaje antes de pedir otro transporte.'
                          );
                          return;
                        }
                        if (!isPasajeroProfile) {
                          showActionError(
                            'Para pedir transporte alternativo tu perfil debe estar en "Pasajero". Cambiá tu rol en tu perfil.'
                          );
                          onRequirePasajeroRole?.();
                          return;
                        }
                        playMicroSound('ui_tap');
                        setAceptaPoliticasRide(false);
                        setReqType(consoleVehicleType === 'moto' ? 'moto' : 'auto');
                        setReqViajeCompartido(false);
                        setIsRequestRideOpen(true);
                      }}
                      title={
                        hasPassengerActiveRide
                          ? 'Bloqueado hasta que finalice el proceso de tu viaje actual'
                          : activeDriverFeatured
                          ? `Abrir formulario de ${consoleServiceLabel} con ${activeDriverFeatured.driverName}`
                          : `Abrir formulario para pedir ${consoleServiceLabel}`
                      }
                      className={`w-full ${
                        isCompactWithAd
                          ? 'min-h-[38px] py-1.5'
                          : isPasajeroFullHeightCard
                          ? 'min-h-[48px] py-2.5'
                          : isPasajeroViewer
                          ? 'min-h-[42px] py-2'
                          : 'min-h-[48px] py-2.5'
                      } px-4 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                        isPedirDisabled
                          ? 'bg-[#101114]/75 border-2 border-white/15 text-[#9299A5] opacity-60 cursor-not-allowed'
                          : 'uppa-cta-yellow uppa-micro-lift cursor-pointer'
                      }`}
                    >
                      {isPedirDisabled ? (
                        <Lock className="w-4 h-4 text-[#FFF19A] shrink-0" />
                      ) : (
                        <Zap className="w-4 h-4 shrink-0" />
                      )}
                      <span>Pedir Transporte</span>
                      {hasPassengerActiveRide && (
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-[#FFF19A]">
                          En viaje
                        </span>
                      )}
                    </button>
                    <p className={`text-[10px] text-center text-[#9299A5] leading-snug truncate ${isCompactWithAd ? 'hidden sm:block' : ''}`}>
                      {hasPassengerActiveRide ? (
                        <span className="text-[#FFF19A] font-semibold">
                          Viaje en curso · Bloqueado hasta finalizar el proceso del viaje
                        </span>
                      ) : activeDriverFeatured ? (
                        <>
                          Elegido:{' '}
                          <strong className="text-white">{activeDriverFeatured.driverName}</strong> ·{' '}
                          <strong className="text-[#FFF19A]">📍 {activeDriverFeatured.ciudad}</strong> (
                          {consoleServiceLabel})
                        </>
                      ) : (
                        `Emitir solicitud de ${consoleServiceLabel} desde el formulario`
                      )}
                    </p>
                  </div>
                );
              })()}

              {/* CTA Principal dentro del contenedor para el Rol Prestador de Servicio: Prestar Servicio (bloqueado durante viaje en curso) */}
              {isPrestadorRole && (
                <div className="pt-1.5 border-t border-white/10 space-y-1">
                  <button
                    type="button"
                    disabled={hasDriverActiveRide}
                    onClick={() => {
                      if (hasDriverActiveRide) {
                        showActionError(
                          'Tenés un viaje en curso. Finalizá el viaje actual para volver a habilitar Prestar Servicio.'
                        );
                        return;
                      }
                      playMicroSound('ui_tap');
                      onOpenPublishModal('transfer', consoleVehicleType);
                    }}
                    title={
                      hasDriverActiveRide
                        ? 'Bloqueado hasta que finalice el proceso del viaje actual'
                        : `Abrir formulario de Habilitación de Chofer para prestar servicio de ${consoleServiceLabel}`
                    }
                    className={`w-full min-h-[42px] px-4 py-2 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                      hasDriverActiveRide
                        ? 'bg-[#101114]/75 border-2 border-white/15 text-[#9299A5] opacity-60 cursor-not-allowed'
                        : 'uppa-cta-green uppa-micro-lift cursor-pointer'
                    }`}
                  >
                    {hasDriverActiveRide ? (
                      <Lock className="w-4 h-4 text-[#FFF19A] shrink-0" />
                    ) : consoleVehicleType === 'flete' ? (
                      <Truck className="w-4 h-4 shrink-0" />
                    ) : consoleVehicleType === 'delivery' ? (
                      <Package className="w-4 h-4 shrink-0" />
                    ) : consoleVehicleType === 'moto' ? (
                      <Bike className="w-4 h-4 shrink-0" />
                    ) : (
                      <Car className="w-4 h-4 shrink-0" />
                    )}
                    <span>Prestar Servicio ({consoleServiceLabel})</span>
                    {hasDriverActiveRide && (
                      <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-[#FFF19A]">
                        En viaje
                      </span>
                    )}
                  </button>
                  <p className="text-[10px] text-center text-[#9299A5] leading-snug truncate">
                    {hasDriverActiveRide ? (
                      <span className="text-[#FFF19A] font-semibold">
                        Viaje en curso · Bloqueado hasta finalizar el proceso del viaje
                      </span>
                    ) : (
                      <>
                        Servicio elegido:{' '}
                        <strong className="text-white">{consoleServiceLabel}</strong>{' '}
                        ·{' '}
                        {isPrestadorLogueado
                          ? 'Turno vigente activo o renovación al finalizar el temporizador'
                          : consoleVehicleType === 'delivery' || consoleVehicleType === 'flete'
                          ? 'Comunicación directa por WhatsApp (sin proceso de viaje)'
                          : 'Ir al formulario de Habilitación de Chofer'}
                      </>
                    )}
                  </p>
                </div>
              )}
                </div>
              )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Request Ride Modal Dialog (solo para pasajeros sin viaje activo, portaled al body para verse completo en todos los dispositivos) */}
      {isRequestRideOpen &&
        !isPrestadorRole &&
        !hasPassengerActiveRide &&
        (() => {
          const requestModal = (
            <div className="fixed inset-0 z-[95] flex items-center justify-center p-2 sm:p-4 bg-[#090B0E]/85 backdrop-blur-xl animate-in fade-in duration-150">
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="uppa-solicitud-transporte-title"
                data-surface-theme={formTheme}
                className={`w-full max-w-md md:max-w-2xl uppa-glass-ios border-2 border-[#FFF19A]/55 rounded-2xl sm:rounded-3xl shadow-[0_24px_60px_rgba(0,0,0,0.85)] relative text-white flex flex-col max-h-[94dvh] sm:max-h-[90dvh] overflow-hidden uppa-blur-pop uppa-theme-surface ${
                  isFormLight ? 'uppa-light-surface' : ''
                }`}
              >
                {/* Header fijo compacto */}
                <div className="px-3 py-2 sm:px-4 sm:py-3 border-b border-white/10 bg-[#101114]/90 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#FFF19A] text-[#101114] flex items-center justify-center shrink-0">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3
                          id="uppa-solicitud-transporte-title"
                          className="text-xs sm:text-sm font-black text-white leading-tight truncate"
                        >
                          Solicitud de Transporte Alternativo
                        </h3>
                        <button
                          type="button"
                          onClick={() => setIsPoliticasOpen(true)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9.5px] font-black text-[#FFF19A] bg-[#202329] hover:bg-[#FFF19A] hover:text-[#101114] border border-[#FFF19A]/50 transition-colors cursor-pointer shrink-0"
                          title="Ver Políticas de Uso y Descargo de Responsabilidad"
                        >
                          <ShieldAlert className="w-3 h-3 shrink-0" />
                          <span>Políticas</span>
                        </button>
                      </div>
                      <p className="hidden sm:block text-[10.5px] text-[#9299A5] mt-0.5 leading-snug">
                        Cuando quedás sin micro o necesitás traslado urgente
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <SmartThemeSwitch
                      isLight={isFormLight}
                      onToggle={toggleFormTheme}
                      compact
                    />
                    <button
                      type="button"
                      onClick={() => setIsRequestRideOpen(false)}
                      title="Cerrar ventana de solicitud de viaje"
                      aria-label="Cerrar"
                      className="w-9 h-9 rounded-xl bg-[#202329] border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleCreateRideRequest}
                  className="flex-1 min-h-0 flex flex-col overflow-hidden"
                >
                  {/* Cuerpo adaptable: entra completo en pantalla y permite desplazamiento seguro si se abre el teclado */}
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-2 sm:px-4 sm:py-3 space-y-2 sm:space-y-2.5">
                    {activeDriverFeatured && activeDriverFeatured.serviceType === reqType && (
                      <div className="px-2.5 py-1.5 rounded-xl bg-[#101114] border border-[#B7F36B]/55 text-[11px] flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5 truncate">
                          <span className="text-[10px] font-black uppercase tracking-wide text-[#B7F36B] shrink-0">
                            {reqType === 'moto' ? 'Moto' : 'Auto'}:
                          </span>
                          <span className="font-black text-white truncate">
                            {activeDriverFeatured.driverName}
                          </span>
                          <span className="hidden sm:inline text-[10px] text-[#9299A5] truncate">
                            · {activeDriverFeatured.vehicleModel}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 rounded bg-[#B7F36B]/15 border border-[#B7F36B]/45 text-[#B7F36B] text-[9.5px] font-black">
                            📍 {activeDriverFeatured.ciudad}
                          </span>
                          <span className="font-mono text-[10px] text-[#FFF19A]">
                            {activeDriverFeatured.plateNumber}
                          </span>
                          <span className="text-[9.5px] font-bold text-[#9299A5] tabular-nums">
                            {activeDriverFeatured.formattedDistance}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3 items-start">
                      {/* Columna 1: Recorrido + Vehículo + Viaje Compartido */}
                      <div className="space-y-2">
                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#101114] border border-white/15 space-y-1.5">
                          <div className="text-[10px] font-black text-[#FFF19A] uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-4 h-4 rounded-full bg-[#FFF19A] text-[#101114] text-[9px] font-black flex items-center justify-center shrink-0">
                              1
                            </span>
                            <span>¿Dónde estás y adónde vas?</span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                            <div>
                              <label className="text-[10.5px] font-bold text-white flex items-center gap-1 mb-0.5">
                                <MapPin className="w-3 h-3 text-[#B7F36B] shrink-0" />
                                <span className="truncate">Origen *</span>
                              </label>
                              <div className="relative">
                                <input
                                  type="text"
                                  required
                                  autoComplete="off"
                                  value={reqOrigin}
                                  onChange={(e) => setReqOrigin(e.target.value)}
                                  placeholder="Dónde estás"
                                  className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 pr-7 rounded-xl bg-[#202329] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                                />
                                {reqOrigin && (
                                  <button
                                    type="button"
                                    onClick={() => setReqOrigin('')}
                                    title="Borrar origen"
                                    aria-label="Borrar origen"
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div>
                              <label className="text-[10.5px] font-bold text-white flex items-center gap-1 mb-0.5">
                                <MapPin className="w-3 h-3 text-[#FFF19A] shrink-0" />
                                <span className="truncate">Destino *</span>
                              </label>
                              <div className="relative">
                                <input
                                  type="text"
                                  required
                                  autoComplete="off"
                                  value={reqDestination}
                                  onChange={(e) => setReqDestination(e.target.value)}
                                  placeholder="Hacia dónde vas"
                                  className="w-full min-h-[38px] sm:min-h-[40px] px-2.5 pr-7 rounded-xl bg-[#202329] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                                />
                                {reqDestination && (
                                  <button
                                    type="button"
                                    onClick={() => setReqDestination('')}
                                    title="Borrar destino"
                                    aria-label="Borrar destino"
                                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-black text-[#FFF19A] uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-4 h-4 rounded-full bg-[#FFF19A] text-[#101114] text-[9px] font-black flex items-center justify-center shrink-0">
                              3
                            </span>
                            <span>Elegí vehículo y Viaje Compartido</span>
                          </label>
                          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setReqType('moto');
                                setReqViajeCompartido(false);
                              }}
                              title="Solicitar Moto Taxi (sin Viaje Compartido)"
                              className={`min-h-[40px] sm:min-h-[42px] px-2 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border-2 transition-all cursor-pointer ${
                                reqType === 'moto'
                                  ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                                  : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                              }`}
                            >
                              <Bike className="w-4 h-4 shrink-0" />
                              <span className="truncate">Moto Taxi</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setReqType('auto')}
                              title="Solicitar Auto Taxi"
                              className={`min-h-[40px] sm:min-h-[42px] px-2 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 border-2 transition-all cursor-pointer ${
                                reqType === 'auto'
                                  ? 'bg-[#FFF19A] border-[#FFF19A] text-[#101114]'
                                  : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                              }`}
                            >
                              <Car className="w-4 h-4 shrink-0" />
                              <span className="truncate">Auto Taxi</span>
                            </button>
                          </div>
                        </div>

                        {/* Opción: Publicar en Viaje Compartido (Solo disponible al elegir Auto Taxi y existir prestadores Auto Taxi activos) */}
                        {reqType === 'auto' && (
                          <div
                            className={`px-2.5 py-2 rounded-xl border-2 transition-all space-y-1.5 ${
                              activeAutoCountForShare === 0
                                ? isPasajeroProfile
                                  ? 'bg-[#101114] border-amber-400 uppa-viaje-compartido-sin-auto-titilando'
                                  : 'bg-[#101114]/80 border-white/15 opacity-80'
                                : reqViajeCompartido
                                ? isPasajeroProfile
                                  ? 'bg-green-500/10 border-green-400 shadow-[0_0_16px_rgba(74,222,128,0.28)]'
                                  : 'bg-[#101114] border-[#B7F36B] shadow-[0_0_14px_rgba(183,243,107,0.16)]'
                                : isPasajeroProfile
                                ? 'bg-[#101114] border-orange-400/75 shadow-[0_0_12px_rgba(249,115,22,0.18)] hover:border-orange-300'
                                : 'bg-[#101114] border-white/15 hover:border-[#B7F36B]/40'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={activeAutoCountForShare === 0}
                              onClick={() => {
                                if (activeAutoCountForShare === 0) return;
                                setReqViajeCompartido((prev) => !prev);
                              }}
                              title={
                                activeAutoCountForShare === 0
                                  ? 'Se requiere al menos 1 prestador con Auto Taxi activo para habilitar Viaje Compartido'
                                  : 'Publicar o no en Viaje Compartido para dividir gastos con usuarios Viajante'
                              }
                              className={`w-full flex items-center justify-between gap-2 text-left ${
                                activeAutoCountForShare === 0 ? 'cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                    activeAutoCountForShare === 0
                                      ? 'bg-[#202329] text-amber-300 border border-amber-400/40'
                                      : reqViajeCompartido
                                      ? isPasajeroProfile
                                        ? 'bg-green-400 text-[#101114]'
                                        : 'bg-[#B7F36B] text-[#101114]'
                                      : isPasajeroProfile
                                      ? 'bg-orange-500/20 text-orange-400 border border-orange-400/50'
                                      : 'bg-[#202329] text-[#B7F36B]'
                                  }`}
                                >
                                  {activeAutoCountForShare === 0 ? (
                                    <Lock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Users className="w-3.5 h-3.5" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[11px] font-black text-white">Viaje Compartido</span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase ${
                                        activeAutoCountForShare === 0
                                          ? 'bg-amber-500/15 text-amber-300 border border-amber-400/40'
                                          : reqViajeCompartido
                                          ? isPasajeroProfile
                                            ? 'bg-green-400 text-[#101114]'
                                            : 'bg-[#B7F36B] text-[#101114]'
                                          : isPasajeroProfile
                                          ? 'bg-orange-500/20 text-orange-300 border border-orange-400/40'
                                          : 'bg-[#202329] text-[#9299A5]'
                                      }`}
                                    >
                                      {activeAutoCountForShare === 0
                                        ? 'Requiere Auto activo'
                                        : reqViajeCompartido
                                        ? 'Publicado'
                                        : 'Opcional'}
                                    </span>
                                  </div>
                                  <p
                                    className={`text-[10px] leading-tight mt-0.5 line-clamp-1 ${
                                      activeAutoCountForShare === 0 && isPasajeroProfile
                                        ? 'font-bold uppa-texto-sin-auto-titilando'
                                        : 'text-[#9299A5]'
                                    }`}
                                  >
                                    {activeAutoCountForShare === 0
                                      ? 'Se habilita al haber Auto Taxi activo.'
                                      : reqViajeCompartido
                                      ? 'Visible para Viajantes para dividir gastos.'
                                      : 'Activá para compartir gastos con un Viajante.'}
                                  </p>
                                </div>
                              </div>
                              <div
                                className={`w-10 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                                  activeAutoCountForShare === 0
                                    ? 'bg-[#202329] border border-white/10 justify-start opacity-50'
                                    : reqViajeCompartido
                                    ? isPasajeroProfile
                                      ? 'bg-green-400 justify-end'
                                      : 'bg-[#B7F36B] justify-end'
                                    : isPasajeroProfile
                                    ? 'bg-[#202329] border border-orange-400/60 justify-start'
                                    : 'bg-[#202329] border border-white/15 justify-start'
                                }`}
                              >
                                <span className="w-4 h-4 rounded-full bg-[#101114]" />
                              </div>
                            </button>

                            {reqViajeCompartido && activeAutoCountForShare > 0 && reqBackgroundMatch && (
                              <div className="p-1.5 rounded-lg bg-[#B7F36B]/15 border border-[#B7F36B]/60 flex items-start gap-1.5 text-[10px]">
                                <Sparkles className="w-3.5 h-3.5 text-[#B7F36B] shrink-0 mt-0.5 animate-pulse" />
                                <div className="min-w-0">
                                  <span className="font-black text-[#B7F36B]">
                                    ¡Compatibilidad {reqBackgroundMatch.match.score}% con {reqBackgroundMatch.vp.viajanteNombre}!
                                  </span>
                                  <p className="text-white/80 leading-tight">
                                    {reqBackgroundMatch.vp.diaSemana} {reqBackgroundMatch.vp.fecha} ({reqBackgroundMatch.vp.hora} hs)
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Columna 2: Datos Personales + Privacidad */}
                      <div className="space-y-2">
                        <div className="p-2 sm:p-2.5 rounded-xl bg-[#101114] border border-white/15 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-black text-[#B7F36B] uppercase tracking-wider flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-[#B7F36B] text-[#101114] text-[9px] font-black flex items-center justify-center shrink-0">
                                2
                              </span>
                              <span>Tus Datos Seguros</span>
                            </span>
                            <span className="text-[9.5px] text-[#9299A5] truncate">
                              DNI privado al aceptar
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="text-[10.5px] font-bold text-white block mb-0.5 truncate">
                                Nombre completo *
                              </label>
                              <input
                                type="text"
                                required
                                value={reqNombre}
                                onChange={(e) => setReqNombre(e.target.value)}
                                placeholder="Laura Gómez"
                                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#202329] border border-white/15 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                              />
                            </div>
                            <div>
                              <label className="text-[10.5px] font-bold text-white block mb-0.5 truncate">
                                DNI *
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                required
                                maxLength={10}
                                value={reqDni}
                                onChange={(e) => setReqDni(normalizeDni(e.target.value))}
                                placeholder="38456789"
                                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#202329] border border-white/15 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="text-[10.5px] font-bold text-white flex items-center gap-1 mb-0.5 truncate">
                                <Phone className="w-3 h-3 text-[#B7F36B] shrink-0" />
                                <span className="truncate">Tu WhatsApp</span>
                              </label>
                              <input
                                type="tel"
                                value={reqPhone}
                                onChange={(e) => setReqPhone(e.target.value)}
                                placeholder="3489 123456"
                                title="Solo lo verá el chofer que acepte"
                                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#202329] border border-white/15 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] transition-colors"
                              />
                            </div>
                            <div>
                              <label
                                className="text-[10.5px] font-bold text-white flex items-center gap-1 mb-0.5 truncate"
                                title="Contacto de emergencia opcional para activar el botón rojo SOS del panel"
                              >
                                <ShieldAlert className="w-3 h-3 text-red-400 shrink-0" />
                                <span className="truncate">SOS Emergencia (opc.)</span>
                              </label>
                              <input
                                type="tel"
                                value={reqSosPhone}
                                onChange={(e) => setReqSosPhone(e.target.value)}
                                placeholder="3489 654321"
                                title="Opcional: si lo completás, el botón rojo SOS enviará WhatsApp a este contacto"
                                className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#202329] border border-red-500/40 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-red-400 transition-colors"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="px-2.5 py-1.5 rounded-xl bg-[#101114] border border-white/15 text-[10px] text-[#9299A5] flex items-center gap-2 leading-tight">
                          <Clock className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                          <span>
                            <strong className="text-[#FFF19A]">Privacidad &amp; 12 min:</strong> Tu DNI, GPS y WhatsApp solo se muestran a quien acepte tu viaje.
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Pie fijo con Políticas y Botón Emitir (siempre visible en todos los dispositivos) */}
                  <div className="px-3 py-2 sm:px-4 sm:py-3 border-t border-white/10 bg-[#101114]/95 space-y-1.5 shrink-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                    {rideActionError && (
                      <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-400/50 text-rose-200 text-[11px] font-bold flex items-center gap-2 leading-tight">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span>{rideActionError}</span>
                      </div>
                    )}
                    <div
                      className={`px-2.5 py-1.5 rounded-xl border transition-all ${
                        aceptaPoliticasRide
                          ? 'bg-[#202329] border-[#FFF19A]'
                          : 'bg-[#202329]/70 border-white/15 hover:border-[#FFF19A]/40'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer select-none min-h-[30px]">
                        <input
                          type="checkbox"
                          checked={aceptaPoliticasRide}
                          onChange={(e) => setAceptaPoliticasRide(e.target.checked)}
                          className="w-4 h-4 rounded border-white/30 bg-[#101114] accent-[#FFF19A] cursor-pointer shrink-0"
                        />
                        <div className="text-[11px] sm:text-xs text-[#9299A5] leading-tight min-w-0 flex-1">
                          <span>He leído y acepto la </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsPoliticasOpen(true);
                            }}
                            title="Leer Política & Descargo de Responsabilidad"
                            className="font-bold text-[#FFF19A] underline underline-offset-2 cursor-pointer inline-flex items-center gap-1"
                          >
                            <ShieldAlert className="w-3 h-3 inline shrink-0" />
                            <span>Política &amp; Descargo</span>
                          </button>
                        </div>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={
                        isSubmittingRide ||
                        !aceptaPoliticasRide ||
                        !reqOrigin.trim() ||
                        !reqDestination.trim() ||
                        reqNombre.trim().length < 2 ||
                        !isValidDni(reqDni)
                      }
                      title="Emitir pedido de transporte alternativo en vivo"
                      className={`w-full min-h-[44px] px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition-all ${
                        !aceptaPoliticasRide ||
                        !reqOrigin.trim() ||
                        !reqDestination.trim() ||
                        reqNombre.trim().length < 2 ||
                        !isValidDni(reqDni) ||
                        isSubmittingRide
                          ? 'bg-[#202329] text-[#9299A5] border border-white/15 cursor-not-allowed opacity-65'
                          : 'uppa-cta-yellow cursor-pointer'
                      }`}
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      <span>
                        {isSubmittingRide
                          ? 'Emitiendo aviso a los choferes...'
                          : 'Emitir Pedido de Transporte Alternativo'}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );

          return typeof document !== 'undefined'
            ? createPortal(requestModal, document.body)
            : requestModal;
        })()}

      {/* Modal de Calificación a Prestador de Servicios */}
      {calificarTarget && (
        <CalificarChoferModal
          isOpen={!!calificarTarget}
          onClose={() => setCalificarTarget(null)}
          driverId={calificarTarget.driverId}
          driverName={calificarTarget.driverName}
          pasajeroId={currentUserId}
          pasajeroNombre={currentUserName}
          rolCalificador={isViajanteLogueado ? 'viajante' : 'pasajero'}
          solicitudId={calificarTarget.solicitudId}
          origen={calificarTarget.origen}
          destino={calificarTarget.destino}
          onSuccess={() => {
            markSolicitudAsRated(
              calificarTarget.solicitudId,
              calificarTarget.driverId,
              calificarTarget.driverName
            );
          }}
        />
      )}

      {/* Politicas & Descargo Modal */}
      <PoliticasTransporteModal
        isOpen={isPoliticasOpen}
        onClose={() => setIsPoliticasOpen(false)}
        onAccept={
          isRequestRideOpen
            ? () => {
                setAceptaPoliticasRide(true);
              }
            : undefined
        }
      />
    </div>
  );
};
