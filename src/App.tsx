import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  MOCK_ROUTES,
  MOCK_EVENTS,
  MOCK_LIVE_BUSES,
  MOCK_TAXI_LISTINGS,
  MOCK_PAYMENTS,
  MOCK_CHAT_MESSAGES,
  MOCK_ADS,
  INITIAL_USER,
} from './data/mockInitialData';
import {
  TransitRoute,
  MapEvent,
  LiveBus,
  TaxiListing,
  PaymentProof,
  ChatMessage,
  MensajeChatFirestore,
  AdListing,
  User,
  PushNotificationPayload,
  mapFirestoreRolToAppRole,
  HabilitacionChofer,
  SolicitudTransporteFirestore,
  ViajeProgramadoFirestore,
  CalificacionChoferFirestore,
  CorridorId,
  BusDirection,
  ReporteFirestore,
  PrestadorServiceType,
} from './types';
import { computeLineSentiment } from './utils/sentiment';
import {
  UserLocation,
  reverseGeocode,
  getCachedStreetName,
  isCoordinateAddress,
  isFallbackZoneAddress,
  getDistanceMeters,
  shouldAcceptTacticalGpsUpdate,
  isWithinTacticalGpsMargin,
  GPS_UPDATE_INTERVAL_MS,
  GPS_TARGET_ACCURACY_METERS,
} from './utils/geolocation';
import {
  recordGpsSample,
  calculateRealBusHeading,
  captureMostPreciseGpsReading,
} from './utils/busSpeedEstimator';
import { computeEventExpiresAtMs, isMapEventExpired, getEventExposureLabel } from './utils/eventExpiration';
import { resolvePassengerCity } from './utils/cityResolver';
import { TeslaMap } from './components/map/TeslaMap';
import { EventBottomSheet } from './components/map/EventBottomSheet';
import { AdBanner } from './components/ads/AdBanner';
import { DriverConnectionBar } from './components/driver/DriverConnectionBar';
import { SplashScreen } from './components/splash/SplashScreen';
import { UppaAccessLoader } from './components/auth/UppaAccessLoader';
import { Linea228LiveContainer } from './components/common/Linea228LiveContainer';
import { TrenesMitreLiveContainer } from './components/common/TrenesMitreLiveContainer';
import { ActiveRideGlassWidget } from './components/common/ActiveRideGlassWidget';
import { PassengerCodeAlertPopup } from './components/common/PassengerCodeAlertPopup';
import { WeatherDynamicBadge } from './components/common/WeatherDynamicBadge';
import { useGpsWeather } from './hooks/useGpsWeather';
import { useMitreOfficialInfo } from './hooks/useMitreOfficialInfo';
import type { AppSectionId } from './components/common/SectionInfoSheetModal';
import { ZARATE_LUJAN_ROUTE_ID, isZarateLujanEvent } from './data/zarateLujanRoute';
import { ZARATE_ESCOBAR_ROUTE_ID, isZarateEscobarEvent } from './data/zarateEscobarRoute';
import { LINEA_194_ROUTE_ID, isLinea194Event } from './data/linea194Route';
import { LINEA_204_ROUTE_ID, isLinea204Event } from './data/linea204Route';
import { LIMA_ZARATE_ROUTE_ID, isLimaZarateEvent } from './data/limaZarateRoute';
import { isColectoraMapEvent } from './utils/colectoraTraffic';
import {
  buildRoutePolylineMetrics,
  sampleAnimatedBusState,
  type RoutePolylineMetrics,
} from './utils/routeBusAnimator';
import {
  activateVoiceExperienceOnUserGesture,
  discardPrewarmedSpeechRecognition,
  isGlobalAssistantVoiceMuted,
  isIosDevice,
  isMobileBrowser,
  parseVoiceMuteCommand,
  resumeSharedAudioBundle,
  setGlobalAssistantVoiceMuted,
  setPreferredAudioSession,
  speakAnnouncementReliable,
  stopAllAnnouncementsNow,
  subscribeMobileMicPermissionChange,
  syncMobileMicPermissionState,
  unlockMobileVoiceOnUserGesture,
} from './utils/mobileVoiceAudio';

const TaxiMarketplace = lazy(() =>
  import('./components/taxi/TaxiMarketplace').then((m) => ({ default: m.TaxiMarketplace }))
);
const CommunityChat = lazy(() =>
  import('./components/chat/CommunityChat').then((m) => ({ default: m.CommunityChat }))
);
const AdminPanel = lazy(() =>
  import('./components/admin/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const TrainScheduleSection = lazy(() =>
  import('./components/train/TrainScheduleSection').then((m) => ({ default: m.TrainScheduleSection }))
);
const ControlVozSection = lazy(() =>
  import('./components/ccv/ControlVozSection').then((m) => ({ default: m.ControlVozSection }))
);
const ReportEventModal = lazy(() =>
  import('./components/map/ReportEventModal').then((m) => ({ default: m.ReportEventModal }))
);
const PedirTransporteModal = lazy(() =>
  import('./components/common/PedirTransporteModal').then((m) => ({ default: m.PedirTransporteModal }))
);
const PublishTaxiModal = lazy(() =>
  import('./components/taxi/PublishTaxiModal').then((m) => ({ default: m.PublishTaxiModal }))
);
const ContactAdModal = lazy(() =>
  import('./components/ads/ContactAdModal').then((m) => ({ default: m.ContactAdModal }))
);
const PublicApiModal = lazy(() =>
  import('./components/api/PublicApiModal').then((m) => ({ default: m.PublicApiModal }))
);
const AuthModal = lazy(() =>
  import('./components/auth/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const LoginPage = lazy(() =>
  import('./components/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const LocationPermissionModal = lazy(() =>
  import('./components/auth/LocationPermissionModal').then((m) => ({
    default: m.LocationPermissionModal,
  }))
);
const TicketConsultaModal = lazy(() =>
  import('./components/common/TicketConsultaModal').then((m) => ({ default: m.TicketConsultaModal }))
);
const SectionInfoSheetModal = lazy(() =>
  import('./components/common/SectionInfoSheetModal').then((m) => ({
    default: m.SectionInfoSheetModal,
  }))
);
const ShareQrModal = lazy(() =>
  import('./components/common/ShareQrModal').then((m) => ({ default: m.ShareQrModal }))
);
const CalificarChoferModal = lazy(() =>
  import('./components/taxi/CalificarChoferModal').then((m) => ({ default: m.CalificarChoferModal }))
);
import { useAuth } from './context/AuthContext';
import {
  playMicroSound,
  startDriverRequestAlarm,
  stopDriverRequestAlarm,
  startViajanteMatchAlarm,
  stopViajanteMatchAlarm,
  startSharedAcceptanceAlarm,
  stopSharedAcceptanceAlarm,
  unlockSoundEffectsOnUserGesture,
} from './utils/soundEffects';
import {
  ActiveDriverSession,
  getActiveDriverSession,
} from './services/driverActivationService';
import {
  subscribeToReportes,
  subscribeToHabilitacionesChofer,
  obtenerHabilitacionesActuales,
  subscribeToChat,
  subscribeToSolicitudesTransporte,
  isSolicitudExpired,
  subscribeToViajesProgramados,
  isViajeProgramadoExpired,
  onPushNotification,
  triggerInAppPushNotification,
  crearReporte,
  actualizarCalleReporte,
  subscribeToDriversDisponibilidad,
  getDriversDisponibilidadMap,
  setDriverDisponibilidad,
  syncDriverDisponibilidadToFirestore,
  finalizarViajeDeChofer,
  activarGpsHaciaPasajero,
  actualizarUbicacionPasajeroSolicitud,
  actualizarUbicacionChoferGps,
  anunciarVehiculoDesocupado,
  isRealCommunityReport,
  enviarMensajeChat,
  getMessageTimestampMs,
  subscribeToCalificacionesChofer,
  computeDriverAverageRating,
  subscribeToConnectedUsersPresence,
  DriverDisponibilidadEstado,
} from './services/realtimeFirebaseService';
import { ensureFirebaseAuthSession } from './config/firebase';

import { getActiveRideRoleLock } from './utils/activeRideLock';
import {
  buildSosMessageText,
  buildSosTelUrl,
  buildSosWhatsAppUrl,
  normalizeSosPhone,
  parseSosVoiceAction,
  resolveSosDispatchStrategy,
  SOS_NO_WHATSAPP_CALL_911_DELAY_MS,
  SOS_NO_WHATSAPP_NOTICE_1_TEXT,
  SOS_NO_WHATSAPP_NOTICE_2_TEXT,
  SOS_NO_WHATSAPP_SECOND_NOTICE_DELAY_MS,
  SOS_NO_WHATSAPP_SILENCE_DELAY_MS,
  SosVoiceAction,
} from './utils/sosWhatsapp';
import { evaluateViajanteScheduledCompatibility } from './utils/sharedRideMatcher';
import { checkPlatformFreshness } from './utils/cacheFreshness';
import { PWAInstallButton } from './components/common/PWAInstallButton';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import {
  MapPin,
  Car,
  MessageSquare,
  Shield,
  Plus,
  Code,
  Radio,
  Clock,
  Sparkles,
  LogOut,
  Bus,
  Database,
  User as UserIcon,
  X,
  Bike,
  KeyRound,
  Mail,
  MoreVertical,
  Zap,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Ticket,
  Info,
  AlertTriangle,
  QrCode,
  Star,
  Users,
  BellRing,
  Volume2,
  VolumeX,
  TrainFront,
  Megaphone,
  EyeOff,
  Lock,
  PhoneCall,
  Package,
  Truck,
  Mic,
} from 'lucide-react';

function GlobalHoverTooltip() {
  const [tooltip, setTooltip] = useState<{ text: string; x: number; y: number; placeBelow: boolean } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const canHover = window.matchMedia('(hover: hover)').matches;

    let currentEl: HTMLElement | null = null;
    let dismissedEl: HTMLElement | null = null;
    let hideTimer: number | null = null;
    let lastPointerDownAt = 0;

    const clearHideTimer = () => {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
    };

    const restoreNativeTitle = (el: HTMLElement | null) => {
      if (el && el.dataset.uppaNativeTitle !== undefined) {
        el.setAttribute('title', el.dataset.uppaNativeTitle);
        delete el.dataset.uppaNativeTitle;
      }
    };

    const hide = (keepDismissed = false) => {
      clearHideTimer();
      restoreNativeTitle(currentEl);
      if (!keepDismissed) {
        dismissedEl = null;
        currentEl = null;
      }
      setTooltip(null);
    };

    const showForElement = (target: EventTarget | null, force = false) => {
      if (!(target instanceof Element)) return;
      const el = target.closest('[data-tooltip], [title]') as HTMLElement | null;
      if (!el) {
        hide(false);
        return;
      }
      if (!force && el === dismissedEl) {
        return;
      }
      if (!force && el === currentEl) {
        return;
      }

      const rawTitle = el.getAttribute('title');
      const text = (
        el.getAttribute('data-tooltip') ||
        el.dataset.uppaNativeTitle ||
        rawTitle ||
        ''
      ).trim();
      if (!text) return;

      // Suprimir el atributo title nativo mientras el tooltip personalizado está activo para evitar duplicados
      if (rawTitle !== null) {
        el.dataset.uppaNativeTitle = rawTitle;
        el.removeAttribute('title');
      }

      if (currentEl && currentEl !== el) {
        restoreNativeTitle(currentEl);
      }

      dismissedEl = null;
      currentEl = el;

      const rect = el.getBoundingClientRect();
      const placeBelow = rect.top < 56;
      const clampedX = Math.max(110, Math.min(window.innerWidth - 110, rect.left + rect.width / 2));
      const y = placeBelow ? rect.bottom + 8 : rect.top - 8;
      setTooltip({ text, x: clampedX, y, placeBelow });

      clearHideTimer();
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        restoreNativeTitle(currentEl);
        dismissedEl = currentEl;
        setTooltip(null);
      }, 3000);
    };

    const handleMouseOver = (e: MouseEvent) => {
      if (canHover) showForElement(e.target);
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (Date.now() - lastPointerDownAt < 350) return;
      showForElement(e.target, true);
    };

    const handleFocusOut = (e: FocusEvent) => {
      const activeTarget = currentEl || dismissedEl;
      if (!activeTarget) return;
      const related = e.relatedTarget as Node | null;
      if (!related || !activeTarget.contains(related)) {
        hide(false);
      }
    };

    const handleMouseOut = (e: MouseEvent) => {
      const activeTarget = currentEl || dismissedEl;
      if (!activeTarget) return;
      const related = e.relatedTarget as Element | null;
      if (!related || !activeTarget.contains(related)) {
        hide(false);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      lastPointerDownAt = Date.now();
      const target = e.target;
      const el =
        target instanceof Element
          ? (target.closest('[data-tooltip], [title]') as HTMLElement | null)
          : null;
      if (!el) {
        hide(false);
        return;
      }
      if (e.pointerType !== 'mouse') {
        showForElement(el, true);
      } else if (el !== dismissedEl) {
        showForElement(el, true);
      }
    };

    const handleScroll = () => hide(false);

    document.addEventListener('mouseover', handleMouseOver, { passive: true });
    document.addEventListener('focusin', handleFocusIn, { passive: true });
    document.addEventListener('focusout', handleFocusOut, { passive: true });
    document.addEventListener('mouseout', handleMouseOut, { passive: true });
    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });

    return () => {
      clearHideTimer();
      restoreNativeTitle(currentEl);
      document.removeEventListener('mouseover', handleMouseOver);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      document.removeEventListener('mouseout', handleMouseOut);
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, []);

  if (!tooltip) return null;

  return (
    <div
      role="tooltip"
      className="fixed z-[9999] pointer-events-none max-w-[230px] px-2.5 py-1.5 rounded-lg bg-[#202329] border border-[#FFF19A]/70 text-white text-[10.5px] font-semibold leading-snug text-center shadow-[2px_2px_0px_#101114]"
      style={{
        left: `${tooltip.x}px`,
        top: `${tooltip.y}px`,
        transform: tooltip.placeBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
    >
      {tooltip.text}
    </div>
  );
}

export default function App() {
  const {
    user: authUser,
    isAuthenticated,
    isEmailVerified,
    isAdmin: isFirebaseAdmin,
    logout: firebaseLogout,
    isLoading: isAuthLoading,
    switchUserRole,
  } = useAuth();

  // Authentication state - Requerida al inicio para acceder a todas las funcionalidades
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem('uppa_session_user');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && (parsed.email || parsed.phone) && !(parsed.email || '').includes('guest') && parsed.id !== 'usr-comunidad') {
          return true;
        }
      }
    } catch {}
    return false;
  });

  const [currentUser, setCurrentUser] = useState<User>(() => {
    try {
      const stored = localStorage.getItem('uppa_session_user');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && (parsed.email || parsed.phone) && !(parsed.email || '').includes('guest') && parsed.id !== 'usr-comunidad') {
          return parsed;
        }
      }
    } catch {}
    return INITIAL_USER;
  });

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isTicketModalOpen, setIsTicketModalOpen] = useState(false);
  const [isShareQrModalOpen, setIsShareQrModalOpen] = useState(false);
  const [authModalDefaultMode, setAuthModalDefaultMode] = useState<'register' | 'login' | 'profile' | undefined>(undefined);
  const [emailVerificationFocusTick, setEmailVerificationFocusTick] = useState(0);
  const [sectionInfoModal, setSectionInfoModal] = useState<AppSectionId | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const [firestorePermissionAlert, setFirestorePermissionAlert] = useState<{
    path?: string | null;
    anonymousAuthBlocked?: boolean;
  } | null>(null);

  useEffect(() => {
    const handlePermErr = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      setFirestorePermissionAlert({
        path: detail?.path,
        anonymousAuthBlocked: detail?.anonymousAuthBlocked,
      });
    };
    const handleSyncOk = (ev: Event) => {
      const okPath = (ev as CustomEvent)?.detail?.path as string | undefined;
      setFirestorePermissionAlert((prev) => {
        if (!prev) return null;
        if (!prev.path || !okPath) return null;
        const prevRoot = prev.path.split('/')[0];
        const okRoot = okPath.split('/')[0];
        return prevRoot === okRoot ? null : prev;
      });
    };
    window.addEventListener('uppa-firestore-permission-error', handlePermErr);
    window.addEventListener('uppa-firestore-sync-ok', handleSyncOk);
    return () => {
      window.removeEventListener('uppa-firestore-permission-error', handlePermErr);
      window.removeEventListener('uppa-firestore-sync-ok', handleSyncOk);
    };
  }, []);

  // Garantiza que los usuarios reciban la última versión publicada y datos en tiempo real sin caché antiguo
  useEffect(() => {
    let lastCheckMs = 0;

    const triggerVersionAndDataSync = (forceCheck = false) => {
      const now = Date.now();
      if (!forceCheck && now - lastCheckMs < 60_000) return;
      lastCheckMs = now;
      void checkPlatformFreshness({
        onBeforeReload: () => {
          setToastMessage('Actualizando UPPA a la última versión...');
        },
      });
    };

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        try {
          window.dispatchEvent(new CustomEvent('uppa-firestore-retry-sync'));
        } catch {}
        triggerVersionAndDataSync(false);
      }
    };

    const handleOnline = () => {
      try {
        window.dispatchEvent(new CustomEvent('uppa-firestore-retry-sync'));
      } catch {}
      triggerVersionAndDataSync(true);
    };

    triggerVersionAndDataSync(true);
    const interval = window.setInterval(() => triggerVersionAndDataSync(true), 3 * 60 * 1000);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Sobrescritura manual en sesión cuando un usuario elige operar temporalmente como Pasajero o Viajante
  const [sessionModeOverride, setSessionModeOverride] = useState<'viajante' | 'pasajero' | null>(() => {
    try {
      const saved = localStorage.getItem('uppa_session_mode_override');
      if (saved === 'viajante' || saved === 'pasajero') return saved;
      if (localStorage.getItem('uppa_manual_pasajero_override') === '1') return 'pasajero';
    } catch {}
    return null;
  });
  const [manualPasajeroOverride, setManualPasajeroOverride] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('uppa_session_mode_override');
      return (
        saved === 'viajante' ||
        saved === 'pasajero' ||
        localStorage.getItem('uppa_manual_pasajero_override') === '1'
      );
    } catch {
      return false;
    }
  });
  const [isSwitchingRole, setIsSwitchingRole] = useState<boolean>(false);

  // Driver Activation Session with paid countdown timer
  const [driverSession, setDriverSession] = useState<ActiveDriverSession | null>(() => getActiveDriverSession());

  // Listen to driver session activations
  useEffect(() => {
    const handleDriverSessionChange = () => {
      setDriverSession(getActiveDriverSession());
    };
    window.addEventListener('uppa-driver-session-updated', handleDriverSessionChange);
    return () => window.removeEventListener('uppa-driver-session-updated', handleDriverSessionChange);
  }, []);

  // Sync Firebase Auth session with App state
  useEffect(() => {
    if (authUser) {
      const explicitNonDriver =
        manualPasajeroOverride ||
        authUser.rol === 'viajante' ||
        (authUser.rol === 'pasajero' && authUser.esChofer === false);
      const isDriverMode = !explicitNonDriver && Boolean(driverSession && driverSession.endsAt > Date.now());
      const computedRole = mapFirestoreRolToAppRole(authUser.rol, Boolean(authUser.esChofer || isDriverMode));
      const synchedUser: User = {
        ...currentUser,
        id: authUser.id || authUser.uid || currentUser.id,
        uid: authUser.uid || authUser.id || currentUser.uid,
        name: authUser.nombre || authUser.name || currentUser.name,
        nombre: authUser.nombre || authUser.name || currentUser.nombre,
        email: authUser.email || currentUser.email,
        role: computedRole,
        rol: authUser.rol,
        esChofer: authUser.esChofer || computedRole === 'driver',
        tipoVehiculo:
          authUser.rol === 'pasajero' || authUser.rol === 'viajante'
            ? null
            : authUser.tipoVehiculo ??
              (authUser.rol === 'chofer_moto' || authUser.rol === 'chofer_delivery'
                ? 'moto'
                : authUser.rol === 'chofer_auto' || authUser.rol === 'chofer_flete'
                ? 'auto'
                : currentUser.tipoVehiculo ?? null),
        tipoServicioPrestador:
          authUser.rol === 'pasajero' || authUser.rol === 'viajante'
            ? null
            : authUser.tipoServicioPrestador ??
              (authUser.rol === 'chofer_delivery'
                ? 'delivery'
                : authUser.rol === 'chofer_flete'
                ? 'flete'
                : authUser.rol === 'chofer_moto'
                ? 'moto'
                : authUser.rol === 'chofer_auto'
                ? 'auto'
                : currentUser.tipoServicioPrestador ?? null),
        estado: authUser.estado,
        fechaRegistro: authUser.fechaRegistro,
        barrio: authUser.barrio || currentUser.barrio,
        phone: authUser.phone || currentUser.phone,
        avatarUrl: authUser.avatarUrl || currentUser.avatarUrl,
        emailVerificado: authUser.emailVerificado ?? isEmailVerified,
      };
      setCurrentUser(synchedUser);
      setIsLoggedIn(true);
      try {
        localStorage.setItem('uppa_session_user', JSON.stringify(synchedUser));
      } catch {}
    } else if (!isAuthLoading) {
      try {
        const stored = localStorage.getItem('uppa_session_user');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && (parsed.email || parsed.phone) && !(parsed.email || '').includes('guest') && parsed.id !== 'usr-comunidad') {
            setCurrentUser(parsed);
            setIsLoggedIn(true);
            return;
          }
        }
      } catch {}
      setCurrentUser(INITIAL_USER);
      setIsLoggedIn(false);
    }
  }, [authUser, isAuthLoading, isEmailVerified]);

  // Global State
  const [routes, setRoutes] = useState<TransitRoute[]>(MOCK_ROUTES);
  const [events, setEvents] = useState<MapEvent[]>([]);
  const [liveBuses, setLiveBuses] = useState<LiveBus[]>(MOCK_LIVE_BUSES);
  // Prestadores de Servicio Habilitados 100% Reales (sin datos simulados)
  const [taxis, setTaxis] = useState<TaxiListing[]>([]);
  const [payments, setPayments] = useState<PaymentProof[]>(MOCK_PAYMENTS);
  const [messages, setMessages] = useState<ChatMessage[]>(MOCK_CHAT_MESSAGES);
  // Publicidades reales en el banner (Rotisería Malvinas, Nexo Art, CV-ATS y Mercado de Locales)
  const [ads, setAds] = useState<AdListing[]>(() =>
    MOCK_ADS.filter(
      (a) =>
        a.id === 'ad-rotiseria-malvinas' ||
        a.id === 'ad-nexo-art' ||
        a.id === 'ad-cv-ats' ||
        a.id === 'ad-mercado-de-locales'
    )
  );
  const [isAdBannerEnabled, setIsAdBannerEnabled] = useState<boolean>(false);
  const [idleSpotlightAd, setIdleSpotlightAd] = useState<AdListing | null>(null);
  const lastIdleAdIdRef = useRef<string | null>(null);
  const isAdBannerShowing = isAdBannerEnabled || Boolean(idleSpotlightAd);

  // User & Driver Geolocation state
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);

  // Habilitaciones de Choferes gestionadas por el Administrador UPPA (en tiempo real)
  const [habilitacionesList, setHabilitacionesList] = useState<HabilitacionChofer[]>(() =>
    obtenerHabilitacionesActuales()
  );

  useEffect(() => {
    const unsub = subscribeToHabilitacionesChofer((list) => {
      setHabilitacionesList(list);
    });
    return () => unsub();
  }, []);

  // Control estricto de vista exclusiva de Administrador (Rol admin o sesión desbloqueada por PIN)
  const [isAdminPinUnlocked, setIsAdminPinUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('uppa_admin_unlocked') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncAdminUnlock = () => {
      try {
        setIsAdminPinUnlocked(sessionStorage.getItem('uppa_admin_unlocked') === 'true');
      } catch {
        setIsAdminPinUnlocked(false);
      }
    };
    window.addEventListener('uppa-admin-unlock-changed', syncAdminUnlock);
    window.addEventListener('storage', syncAdminUnlock);
    return () => {
      window.removeEventListener('uppa-admin-unlock-changed', syncAdminUnlock);
      window.removeEventListener('storage', syncAdminUnlock);
    };
  }, []);

  const prevSessionIdentityRef = useRef<string | null>(null);
  useEffect(() => {
    const currIdentity = currentUser.uid || currentUser.id || null;
    if (
      prevSessionIdentityRef.current &&
      currIdentity &&
      prevSessionIdentityRef.current !== currIdentity
    ) {
      setIsAdminPinUnlocked(false);
      try {
        sessionStorage.removeItem('uppa_admin_unlocked');
      } catch {}
    }
    prevSessionIdentityRef.current = currIdentity;
  }, [currentUser.uid, currentUser.id]);

  const isOfficialAdminUser = Boolean(
    isFirebaseAdmin ||
      ((currentUser.role === 'admin' || currentUser.rol === 'administrador') &&
        currentUser.email?.toLowerCase() === 'gastonrobertogimenez@gmail.com')
  );

  const isAdminViewer = Boolean(isOfficialAdminUser || isAdminPinUnlocked);
  const isAdminViewerRef = useRef(isAdminViewer);
  isAdminViewerRef.current = isAdminViewer;

  const [adminNowTick, setAdminNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!isAdminViewer) return;
    setAdminNowTick(Date.now());
    const timer = setInterval(() => setAdminNowTick(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [isAdminViewer]);

  // Solicitudes pendientes de habilitación (visibles EXCLUSIVAMENTE para el Administrador)
  const pendingAdminHabilitaciones = useMemo(() => {
    if (!isAdminViewer) return [];
    return habilitacionesList.filter(
      (h) => h.estado === 'pendiente' && h.id !== 'hab-2' && h.driverId !== 'drv-carlos'
    );
  }, [isAdminViewer, habilitacionesList]);

  // Habilitación específica del usuario actual (validación estricta por UID cuando existe)
  const userHabilitacionRecord = useMemo(() => {
    return (
      habilitacionesList.find((h) => {
        const uidMatch =
          (currentUser.id && h.driverId === currentUser.id) ||
          (currentUser.uid && h.driverId === currentUser.uid);
        if (uidMatch) return true;

        const hasDistinctRealUid =
          Boolean(h.driverId) &&
          !h.driverId.startsWith('drv-') &&
          !h.driverId.startsWith('usr-driver-') &&
          !h.driverId.startsWith('usr-');
        if (hasDistinctRealUid && (currentUser.uid || currentUser.id)) {
          return false;
        }

        const matchName =
          currentUser.name &&
          h.driverName &&
          h.driverName.trim().toLowerCase() === currentUser.name.trim().toLowerCase();
        const cleanPhone = currentUser.phone ? currentUser.phone.replace(/\D/g, '') : '';
        const matchPhone =
          cleanPhone.length >= 6 &&
          h.whatsapp &&
          h.whatsapp.replace(/\D/g, '').includes(cleanPhone);
        return Boolean(matchName || matchPhone);
      }) || null
    );
  }, [habilitacionesList, currentUser]);

  const isViajanteProfile =
    sessionModeOverride === 'viajante' ||
    (sessionModeOverride !== 'pasajero' &&
      (currentUser.role === 'viajante' || currentUser.rol === 'viajante'));

  // Verificar si el usuario es prestador de servicio (habilitado por Admin, sesión activa o rol chofer)
  const isDriverUser = useMemo(() => {
    // Administradores exclusivos y usuarios en modo Viajante o Pasajero manual no usan herramientas de chofer
    if (
      sessionModeOverride === 'viajante' ||
      sessionModeOverride === 'pasajero' ||
      manualPasajeroOverride ||
      currentUser.role === 'admin' ||
      currentUser.rol === 'administrador' ||
      currentUser.role === 'viajante' ||
      currentUser.rol === 'viajante'
    ) {
      return false;
    }
    const now = Date.now();
    const hasActiveAdminHabilitacion = Boolean(
      userHabilitacionRecord &&
        userHabilitacionRecord.estado === 'activo' &&
        (userHabilitacionRecord.activadoConClaveAdmin || userHabilitacionRecord.habilitadoPor) &&
        (!userHabilitacionRecord.endsAt || userHabilitacionRecord.endsAt > now)
    );
    const hasActiveSession = Boolean(
      driverSession && driverSession.endsAt > now && driverSession.activationCode
    );
    const hasDriverRole = Boolean(
      currentUser.esChofer ||
        currentUser.rol === 'chofer_moto' ||
        currentUser.rol === 'chofer_auto' ||
        currentUser.rol === 'chofer_delivery' ||
        currentUser.rol === 'chofer_flete' ||
        currentUser.role === 'driver'
    );
    return hasDriverRole || hasActiveAdminHabilitacion || hasActiveSession;
  }, [currentUser, userHabilitacionRecord, driverSession, manualPasajeroOverride, sessionModeOverride]);

  const resolvedDriverServiceType: PrestadorServiceType = useMemo(() => {
    if (currentUser.rol === 'chofer_delivery') return 'delivery';
    if (currentUser.rol === 'chofer_flete') return 'flete';
    if (currentUser.rol === 'chofer_moto') return 'moto';
    if (currentUser.rol === 'chofer_auto') return 'auto';
    if (currentUser.tipoServicioPrestador) return currentUser.tipoServicioPrestador;
    if (userHabilitacionRecord?.serviceType) return userHabilitacionRecord.serviceType;
    if (userHabilitacionRecord?.esFlete) return 'flete';
    if (userHabilitacionRecord?.bolsoDelivery) return 'delivery';
    if (driverSession?.serviceType) return driverSession.serviceType;
    if (driverSession?.esFlete) return 'flete';
    if (driverSession?.bolsoDelivery) return 'delivery';
    if (
      userHabilitacionRecord?.vehicleType === 'moto' ||
      driverSession?.vehicleType === 'moto' ||
      currentUser.tipoVehiculo === 'moto'
    ) {
      return 'moto';
    }
    return 'auto';
  }, [
    currentUser.rol,
    currentUser.tipoServicioPrestador,
    currentUser.tipoVehiculo,
    userHabilitacionRecord?.serviceType,
    userHabilitacionRecord?.esFlete,
    userHabilitacionRecord?.bolsoDelivery,
    userHabilitacionRecord?.vehicleType,
    driverSession?.serviceType,
    driverSession?.esFlete,
    driverSession?.bolsoDelivery,
    driverSession?.vehicleType,
  ]);

  // Verifica si el usuario tiene actualmente un abono y habilitación vigente aprobada por Administración
  const hasActivePaidDriverHabilitacion = useMemo(() => {
    if (currentUser.role === 'admin' || currentUser.rol === 'administrador') {
      return false;
    }
    const now = Date.now();
    if (userHabilitacionRecord) {
      const isActivo = userHabilitacionRecord.estado === 'activo';
      const isApprovedByAdmin = Boolean(
        userHabilitacionRecord.activadoConClaveAdmin || userHabilitacionRecord.habilitadoPor
      );
      const isWithinTime = (userHabilitacionRecord.endsAt || 0) > now;
      return isActivo && isApprovedByAdmin && isWithinTime;
    }
    if (driverSession && driverSession.endsAt > now && driverSession.activationCode) {
      const sessionHab = habilitacionesList.find(
        (h) =>
          h.activationCode === driverSession.activationCode ||
          (driverSession.driverName && h.driverName === driverSession.driverName)
      );
      if (sessionHab) {
        return sessionHab.estado === 'activo' && (sessionHab.endsAt || 0) > now;
      }
      return true;
    }
    return false;
  }, [currentUser.role, currentUser.rol, userHabilitacionRecord, driverSession, habilitacionesList]);

  const isPasajeroProfile =
    sessionModeOverride === 'pasajero' ||
    (!isDriverUser &&
      !isViajanteProfile &&
      currentUser.rol !== 'chofer_auto' &&
      currentUser.rol !== 'chofer_moto' &&
      currentUser.rol !== 'chofer_delivery' &&
      currentUser.rol !== 'chofer_flete' &&
      currentUser.role !== 'driver');

  const isDriverRoleProfile =
    isDriverUser ||
    (!sessionModeOverride &&
      (currentUser.rol === 'chofer_auto' ||
        currentUser.rol === 'chofer_moto' ||
        currentUser.rol === 'chofer_delivery' ||
        currentUser.rol === 'chofer_flete' ||
        currentUser.role === 'driver'));

  const handleRequestPedirTransporte = () => {
    if (activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud)) {
      showToast(
        'Tenés un viaje en curso. Esperá a que finalice el proceso del viaje antes de pedir otro transporte.'
      );
      setActiveTab('taxi');
      return;
    }
    if (!isPasajeroProfile) {
      showToast(
        'Para pedir transporte alternativo tu perfil debe estar en "Pasajero". Cambiá tu rol a Pasajero en tu perfil.'
      );
      if (isLoggedIn) {
        setIsProfileDropdownOpen(true);
      } else {
        setIsAuthModalOpen(true);
      }
      return;
    }
    setPedirTransportePreselectShared(false);
    setIsPedirTransporteOpen(true);
  };

  const handleRequestSharedAlternativeFromAi = () => {
    if (isViajanteProfile) {
      try {
        (window as any).__uppaOpenViajanteForm = true;
      } catch {}
      setActiveTab('taxi');
      window.dispatchEvent(new CustomEvent('uppa-open-viajante-form'));
      showToast(
        'Completá el formulario de Viaje Programado / Viaje Compartido o vinculate con un pedido de Auto Taxi.'
      );
      return;
    }
    if (isDriverRoleProfile) {
      if (activeRideRoleLock.isLocked) {
        showToast(activeRideRoleLock.message);
        return;
      }
      showToast(
        'En rol Prestador no podés solicitar Viaje Compartido. Cambiá tu rol a "Pasajero" o "Viajante" desde tu Perfil.'
      );
      if (isLoggedIn) {
        setIsProfileDropdownOpen(true);
      } else {
        setIsAuthModalOpen(true);
      }
      return;
    }
    if (!isPasajeroProfile) {
      if (activeRideRoleLock.isLocked) {
        showToast(activeRideRoleLock.message);
        return;
      }
      showToast('Para generar un viaje con Viaje Compartido cambiá tu perfil a "Pasajero".');
      if (isLoggedIn) {
        setIsProfileDropdownOpen(true);
      } else {
        setIsAuthModalOpen(true);
      }
      return;
    }
    if (activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud)) {
      showToast(
        'Tenés un viaje en curso. Esperá a que finalice el proceso del viaje antes de pedir otro transporte.'
      );
      setActiveTab('taxi');
      return;
    }
    const nowCheck = Date.now();
    const hasActiveAuto = marketplaceTaxis.some(
      (t) =>
        t.status === 'active' &&
        (!t.endsAt || t.endsAt > nowCheck) &&
        !String(t.vehicleType || '').toLowerCase().includes('moto') &&
        !t.esFlete &&
        t.serviceType !== 'flete'
    );
    if (!hasActiveAuto) {
      setPedirTransportePreselectShared(false);
      setIsPedirTransporteOpen(true);
      showToast(
        'Viaje Compartido se habilita solo cuando hay prestadores con Auto Taxi activos. Podés pedir tu traslado individual igualmente.'
      );
      return;
    }
    setPedirTransportePreselectShared(true);
    setIsPedirTransporteOpen(true);
  };

  const handleRequestPrestarServicio = (
    tab: 'transfer' | 'enter-code' = 'transfer',
    preferredVehicle?: PrestadorServiceType
  ) => {
    if (activeRideRoleLock.isLocked || Boolean(myDriverActiveRide)) {
      showToast(
        activeRideRoleLock.roleInRide === 'chofer' || myDriverActiveRide
          ? 'Tenés un viaje en curso. Finalizá el proceso del viaje actual para volver a habilitar Prestar Servicio.'
          : activeRideRoleLock.message
      );
      return;
    }

    if (!isDriverRoleProfile) {
      showToast(
        'Para prestar servicio elegí "Auto Taxi", "Moto Taxi", "Delivery" o "Flete" en tu perfil para ir a Habilitación de Chofer.'
      );
      if (isLoggedIn) {
        setIsProfileDropdownOpen(true);
      } else {
        setIsAuthModalOpen(true);
      }
      return;
    }
    setPublishTaxiInitialTab(tab);
    const vehicle: PrestadorServiceType = preferredVehicle || resolvedDriverServiceType;
    setPublishTaxiInitialVehicle(vehicle);
    setIsPublishTaxiOpen(true);
  };

  const handleSwitchRoleInSession = async (
    nextRol:
      | 'pasajero'
      | 'viajante'
      | 'chofer_moto'
      | 'chofer_auto'
      | 'chofer_delivery'
      | 'chofer_flete'
      | 'admin'
  ) => {
    if (isSwitchingRole) return;

    const isAdminAccount =
      isOfficialAdminUser ||
      currentUser.role === 'admin' ||
      currentUser.rol === 'administrador';

    const alreadyInTargetMode =
      (nextRol === 'viajante' && isViajanteProfile) ||
      (nextRol === 'pasajero' &&
        isPasajeroProfile &&
        (!isAdminAccount || sessionModeOverride === 'pasajero')) ||
      (nextRol === 'admin' && isAdminAccount && sessionModeOverride === null) ||
      (nextRol === 'chofer_auto' && isDriverUser && resolvedDriverServiceType === 'auto') ||
      (nextRol === 'chofer_moto' && isDriverUser && resolvedDriverServiceType === 'moto') ||
      (nextRol === 'chofer_delivery' && isDriverUser && resolvedDriverServiceType === 'delivery') ||
      (nextRol === 'chofer_flete' && isDriverUser && resolvedDriverServiceType === 'flete');

    if (alreadyInTargetMode) {
      setIsProfileDropdownOpen(false);
      if (
        nextRol === 'viajante' ||
        nextRol === 'chofer_delivery' ||
        nextRol === 'chofer_flete'
      ) {
        setActiveTab('taxi');
      }
      return;
    }

    if (activeRideRoleLock.isLocked) {
      showToast(activeRideRoleLock.message);
      return;
    }

    // Restaurar modo Administrador exclusivo sin alterar permisos
    if (nextRol === 'admin') {
      setSessionModeOverride(null);
      setManualPasajeroOverride(false);
      try {
        localStorage.removeItem('uppa_session_mode_override');
        localStorage.removeItem('uppa_manual_pasajero_override');
      } catch {}
      setIsProfileDropdownOpen(false);
      showToast('Modo Administrador UPPA restaurado');
      return;
    }

    const isChofer =
      nextRol === 'chofer_moto' ||
      nextRol === 'chofer_auto' ||
      nextRol === 'chofer_delivery' ||
      nextRol === 'chofer_flete';
    const isViajante = nextRol === 'viajante';
    const tipoVehiculo: 'moto' | 'auto' | null =
      nextRol === 'chofer_moto' || nextRol === 'chofer_delivery'
        ? 'moto'
        : nextRol === 'chofer_auto' || nextRol === 'chofer_flete'
        ? 'auto'
        : null;
    const tipoServicioPrestador: PrestadorServiceType | null =
      nextRol === 'chofer_delivery'
        ? 'delivery'
        : nextRol === 'chofer_flete'
        ? 'flete'
        : nextRol === 'chofer_moto'
        ? 'moto'
        : nextRol === 'chofer_auto'
        ? 'auto'
        : null;

    // Si es Administrador oficial, cambiar el modo operativo en sesión sin sobreescribir su rol Admin en Firestore
    if (isAdminAccount) {
      if (isChofer) {
        showToast('Como Administrador podés operar en modo Pasajero o Viajante desde este menú.');
        return;
      }
      const modeVal: 'viajante' | 'pasajero' = isViajante ? 'viajante' : 'pasajero';
      setSessionModeOverride(modeVal);
      setManualPasajeroOverride(true);
      try {
        localStorage.setItem('uppa_session_mode_override', modeVal);
        localStorage.setItem('uppa_manual_pasajero_override', '1');
      } catch {}
      setIsProfileDropdownOpen(false);
      if (isViajante) {
        setActiveTab('taxi');
        showToast('Modo Viajante activo · Ya podés ver Viajes Compartidos y agendar viajes en 2° plano');
      } else {
        showToast('Modo Pasajero activo en sesión');
      }
      return;
    }

    setIsSwitchingRole(true);
    try {
      const nextModeOverride: 'viajante' | 'pasajero' | null = isViajante
        ? 'viajante'
        : nextRol === 'pasajero'
        ? 'pasajero'
        : null;
      const nextManualOverride = nextModeOverride !== null;
      setSessionModeOverride(nextModeOverride);
      setManualPasajeroOverride(nextManualOverride);
      try {
        if (nextModeOverride) {
          localStorage.setItem('uppa_session_mode_override', nextModeOverride);
          localStorage.setItem('uppa_manual_pasajero_override', '1');
        } else {
          localStorage.removeItem('uppa_session_mode_override');
          localStorage.removeItem('uppa_manual_pasajero_override');
        }
      } catch {}

      const updated = isLoggedIn ? await switchUserRole(nextRol) : null;
      const nextUser: User = updated || {
        ...currentUser,
        rol: nextRol,
        role: isChofer ? 'driver' : isViajante ? 'viajante' : 'passenger',
        esChofer: isChofer,
        tipoVehiculo,
        tipoServicioPrestador,
      };
      setCurrentUser(nextUser);
      if (isLoggedIn) {
        try {
          localStorage.setItem('uppa_session_user', JSON.stringify(nextUser));
        } catch {}
      }

      if (isChofer && tipoServicioPrestador) {
        const label =
          nextRol === 'chofer_delivery'
            ? 'Delivery'
            : nextRol === 'chofer_flete'
            ? 'Flete'
            : nextRol === 'chofer_moto'
            ? 'Moto Taxi'
            : 'Auto Taxi';
        const isDirectWhatsapp =
          nextRol === 'chofer_delivery' || nextRol === 'chofer_flete';
        setIsHabilitacionCardExpanded(true);
        setActiveTab('taxi');
        if (!hasActivePaidDriverHabilitacion && !hasPendingPaidHabilitacion) {
          setPublishTaxiInitialTab('transfer');
          setPublishTaxiInitialVehicle(tipoServicioPrestador);
          setIsProfileDropdownOpen(false);
          setIsPublishTaxiOpen(true);
          showToast(
            isDirectWhatsapp
              ? `Completá el formulario de ${label} (contacto directo por WhatsApp).`
              : `Completá el formulario de Habilitación de Chofer para ${label}.`
          );
        } else if (hasPendingPaidHabilitacion) {
          setIsProfileDropdownOpen(false);
          showToast(`Rol cambiado a ${label} · Tu solicitud con comprobante ya fue enviada y está pendiente.`);
        } else {
          setIsProfileDropdownOpen(false);
          showToast(
            isDirectWhatsapp
              ? `Rol cambiado a ${label} · Contacto directo por WhatsApp activo.`
              : `Rol cambiado a Prestador Habilitado (${label}) sin cerrar sesión`
          );
        }
      } else if (isViajante) {
        setIsProfileDropdownOpen(false);
        setActiveTab('taxi');
        showToast('Rol cambiado a Viajante · Ya podés ver Viajes Compartidos y agendar viajes en 2° plano');
      } else {
        showToast('Rol cambiado a Pasajero sin cerrar sesión');
      }
    } finally {
      setIsSwitchingRole(false);
    }
  };

  // HABILITADO POR EL ADMINISTRADOR:
  // Condición lógica indispensable: Solo aparece como habilitado cuando el Administrador
  // valida y completa su habilitación con la clave autorizada en Administración UPPA,
  // y mientras esté dentro del período de tiempo abonado (endsAt > now).
  const isDriverHabilitado = useMemo(() => {
    if (!isDriverUser) return false;
    return hasActivePaidDriverHabilitacion;
  }, [isDriverUser, hasActivePaidDriverHabilitacion]);

  // Conductor en línea transmitiendo GPS: SOLO si está habilitado por el administrador y tiene moto o auto
  const isPrestandoServicioTaxi = useMemo(() => {
    if (!isDriverHabilitado) return false;
    const vehicle =
      userHabilitacionRecord?.vehicleType ||
      driverSession?.vehicleType ||
      currentUser.tipoVehiculo ||
      (currentUser.rol === 'chofer_moto' || currentUser.rol === 'chofer_delivery' ? 'moto' : 'auto');

    return vehicle === 'moto' || vehicle === 'auto';
  }, [isDriverHabilitado, userHabilitacionRecord, driverSession, currentUser]);

  // Tiempo real abonado como prestador de servicio de transporte alternativo:
  // Se calcula estrictamente a partir del registro de habilitación o sesión paga y solo mientras esté vigente (endsAt > now).
  // Sin tiempos ficticios ni valores arbitrarios por defecto.
  const driverPaidEndsAt = useMemo(() => {
    const now = Date.now();
    if (userHabilitacionRecord?.endsAt && userHabilitacionRecord.endsAt > now) {
      return userHabilitacionRecord.endsAt;
    }
    if (driverSession?.endsAt && driverSession.endsAt > now) {
      return driverSession.endsAt;
    }
    return 0;
  }, [userHabilitacionRecord, driverSession]);

  // Verifica si el prestador ya envió una solicitud con comprobante real que aún está pendiente de aprobación
  const hasPendingPaidHabilitacion = useMemo(() => {
    if (currentUser.role === 'admin' || currentUser.rol === 'administrador') {
      return false;
    }
    if (!userHabilitacionRecord) return false;
    return (
      userHabilitacionRecord.estado === 'pendiente' &&
      Boolean(userHabilitacionRecord.comprobanteUrl) &&
      !userHabilitacionRecord.comprobanteFileName?.startsWith('Registro inicial')
    );
  }, [currentUser.role, currentUser.rol, userHabilitacionRecord]);

  // Disponibilidad de prestador (Desocupado / Ocupado / En Pausa) gestionada únicamente por el titular y sincronizada entre Mapa, Taxis & Motos y toda la app
  const [driversDisponibilidadMap, setDriversDisponibilidadMap] = useState<
    Record<string, DriverDisponibilidadEstado>
  >(() => getDriversDisponibilidadMap());
  const [driverDisponibilidad, setDriverDisponibilidadState] = useState<DriverDisponibilidadEstado>(
    () =>
      userHabilitacionRecord?.isOnline === false ||
      userHabilitacionRecord?.disponibilidad === 'en_pausa'
        ? 'en_pausa'
        : userHabilitacionRecord?.disponibilidad || 'desocupado'
  );
  const isDriverOnline = driverDisponibilidad !== 'en_pausa';

  // Ícono y contornos iluminados del perfil sincronizados con el rol activo seleccionado
  const activeProfileRoleVisual = useMemo(() => {
    const isAdminActive =
      (isOfficialAdminUser ||
        currentUser.role === 'admin' ||
        currentUser.rol === 'administrador' ||
        isFirebaseAdmin) &&
      sessionModeOverride === null;

    if (isDriverUser) {
      const IconComponent =
        resolvedDriverServiceType === 'delivery'
          ? Package
          : resolvedDriverServiceType === 'flete'
          ? Truck
          : resolvedDriverServiceType === 'moto'
          ? Bike
          : Car;
      const roleShortName =
        resolvedDriverServiceType === 'delivery'
          ? 'Delivery'
          : resolvedDriverServiceType === 'flete'
          ? 'Flete'
          : resolvedDriverServiceType === 'moto'
          ? 'Moto Taxi'
          : 'Auto Taxi';

      if (isDriverHabilitado) {
        if (driverDisponibilidad === 'ocupado') {
          return {
            Icon: IconComponent,
            roleLabel: `${roleShortName} (Ocupado)`,
            buttonClass:
              'bg-[#FFF19A]/15 border-[#FFF19A] text-[#FFF19A] shadow-[0_0_16px_rgba(255,241,154,0.48),inset_0_0_8px_rgba(255,241,154,0.18)] hover:bg-[#FFF19A]/20',
            iconBoxClass:
              'bg-[#FFF19A]/20 border-[#FFF19A] text-[#FFF19A] shadow-[0_0_12px_rgba(255,241,154,0.78),inset_0_0_6px_rgba(255,241,154,0.32)]',
            iconGlowClass: 'drop-shadow-[0_0_6px_rgba(255,241,154,0.95)]',
          };
        }
        if (driverDisponibilidad === 'en_pausa') {
          return {
            Icon: IconComponent,
            roleLabel: `${roleShortName} (En Pausa)`,
            buttonClass:
              'bg-white/[0.08] border-slate-300/75 text-slate-200 shadow-[0_0_14px_rgba(226,232,240,0.32),inset_0_0_8px_rgba(226,232,240,0.14)] hover:bg-white/12',
            iconBoxClass:
              'bg-white/15 border-slate-200/85 text-white shadow-[0_0_10px_rgba(226,232,240,0.58),inset_0_0_5px_rgba(255,255,255,0.22)]',
            iconGlowClass: 'drop-shadow-[0_0_5px_rgba(226,232,240,0.85)]',
          };
        }
        if (resolvedDriverServiceType === 'flete') {
          return {
            Icon: IconComponent,
            roleLabel: `${roleShortName} (Disponible)`,
            buttonClass:
              'bg-sky-400/15 border-sky-400 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.48),inset_0_0_8px_rgba(56,189,248,0.2)] hover:bg-sky-400/20',
            iconBoxClass:
              'bg-sky-400/20 border-sky-300 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.82),inset_0_0_6px_rgba(56,189,248,0.35)]',
            iconGlowClass: 'drop-shadow-[0_0_6px_rgba(56,189,248,0.95)]',
          };
        }
        return {
          Icon: IconComponent,
          roleLabel: `${roleShortName} (Disponible)`,
          buttonClass:
            'bg-[#B7F36B]/15 border-[#B7F36B] text-[#B7F36B] shadow-[0_0_18px_rgba(183,243,107,0.5),inset_0_0_8px_rgba(183,243,107,0.2)] hover:bg-[#B7F36B]/20',
          iconBoxClass:
            'bg-[#B7F36B]/20 border-[#B7F36B] text-[#B7F36B] shadow-[0_0_12px_rgba(183,243,107,0.82),inset_0_0_6px_rgba(183,243,107,0.35)]',
          iconGlowClass: 'drop-shadow-[0_0_6px_rgba(183,243,107,0.95)]',
        };
      }

      if (resolvedDriverServiceType === 'flete') {
        return {
          Icon: IconComponent,
          roleLabel: `${roleShortName} (Pendiente)`,
          buttonClass:
            'bg-sky-400/12 border-sky-400/90 text-sky-200 shadow-[0_0_15px_rgba(56,189,248,0.4),inset_0_0_8px_rgba(56,189,248,0.16)] hover:bg-sky-400/20',
          iconBoxClass:
            'bg-sky-400/18 border-sky-300 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.72),inset_0_0_6px_rgba(56,189,248,0.3)]',
          iconGlowClass: 'drop-shadow-[0_0_6px_rgba(56,189,248,0.9)]',
        };
      }

      return {
        Icon: IconComponent,
        roleLabel: `${roleShortName} (Pendiente)`,
        buttonClass:
          'bg-[#FFF19A]/12 border-[#FFF19A]/90 text-[#FFF19A] shadow-[0_0_15px_rgba(255,241,154,0.42),inset_0_0_8px_rgba(255,241,154,0.16)] hover:bg-[#FFF19A]/20',
        iconBoxClass:
          'bg-[#FFF19A]/18 border-[#FFF19A] text-[#FFF19A] shadow-[0_0_12px_rgba(255,241,154,0.75),inset_0_0_6px_rgba(255,241,154,0.3)]',
        iconGlowClass: 'drop-shadow-[0_0_6px_rgba(255,241,154,0.9)]',
      };
    }

    if (isViajanteProfile) {
      return {
        Icon: Users,
        roleLabel: 'Viajante',
        buttonClass:
          'bg-sky-400/15 border-sky-400 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.48),inset_0_0_8px_rgba(56,189,248,0.2)] hover:bg-sky-400/20',
        iconBoxClass:
          'bg-sky-400/20 border-sky-300 text-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.82),inset_0_0_6px_rgba(56,189,248,0.35)]',
        iconGlowClass: 'drop-shadow-[0_0_6px_rgba(56,189,248,0.95)]',
      };
    }

    if (isAdminActive) {
      return {
        Icon: Shield,
        roleLabel: 'Administrador UPPA',
        buttonClass:
          'bg-[#B7F36B]/14 border-[#B7F36B] text-[#B7F36B] shadow-[0_0_18px_rgba(183,243,107,0.48),inset_0_0_8px_rgba(183,243,107,0.2)] hover:bg-[#B7F36B]/20',
        iconBoxClass:
          'bg-[#B7F36B]/20 border-[#B7F36B] text-[#B7F36B] shadow-[0_0_12px_rgba(183,243,107,0.8),inset_0_0_6px_rgba(183,243,107,0.35)]',
        iconGlowClass: 'drop-shadow-[0_0_6px_rgba(183,243,107,0.95)]',
      };
    }

    return {
      Icon: UserIcon,
      roleLabel: 'Pasajero',
      buttonClass:
        'bg-[#FFF19A]/12 border-[#FFF19A]/90 text-[#FFF19A] shadow-[0_0_16px_rgba(255,241,154,0.42),inset_0_0_8px_rgba(255,241,154,0.16)] hover:bg-[#FFF19A]/20',
      iconBoxClass:
        'bg-[#FFF19A]/20 border-[#FFF19A] text-[#FFF19A] shadow-[0_0_12px_rgba(255,241,154,0.75),inset_0_0_6px_rgba(255,241,154,0.32)]',
      iconGlowClass: 'drop-shadow-[0_0_6px_rgba(255,241,154,0.95)]',
    };
  }, [
    isOfficialAdminUser,
    currentUser.role,
    currentUser.rol,
    isFirebaseAdmin,
    sessionModeOverride,
    isDriverUser,
    resolvedDriverServiceType,
    isDriverHabilitado,
    driverDisponibilidad,
    isViajanteProfile,
  ]);

  useEffect(() => {
    const unsub = subscribeToDriversDisponibilidad((map) => {
      setDriversDisponibilidadMap(map);
    });
    return () => unsub();
  }, []);

  const handleSetDriverDisponibilidad = async (
    nextState: DriverDisponibilidadEstado,
    targetSolicitudId?: string
  ) => {
    const driverId =
      userHabilitacionRecord?.driverId ||
      currentUser?.uid ||
      currentUser?.id ||
      driverSession?.driverId ||
      '';
    const driverName =
      userHabilitacionRecord?.driverName ||
      driverSession?.driverName ||
      currentUser?.nombre ||
      currentUser?.name ||
      '';

    if (nextState === 'desocupado' || nextState === 'en_pausa') {
      const myIds = new Set(
        [currentUser?.id, currentUser?.uid, driverSession?.driverId, userHabilitacionRecord?.driverId].filter(Boolean) as string[]
      );
      const myNames = new Set(
        [currentUser?.name, currentUser?.nombre, driverSession?.driverName, userHabilitacionRecord?.driverName]
          .filter(Boolean)
          .map((n) => String(n).trim().toLowerCase())
      );
      const blockingRide = solicitudesList.find((s) => {
        if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
        if (targetSolicitudId && s.id === targetSolicitudId) return true;
        const matchDriver =
          (s.choferId && myIds.has(s.choferId)) ||
          (s.choferNombre && myNames.has(s.choferNombre.trim().toLowerCase()));
        return matchDriver;
      });
      if (blockingRide) {
        if (nextState === 'en_pausa') {
          showToast('Tenés un viaje activo en curso. Finalizalo primero para ponerte EN PAUSA.');
          return;
        }
        if (!targetSolicitudId) {
          showToast('Tenés un viaje activo en curso. Usá el botón "FINALIZAR VIAJE" para concluir y pasar automáticamente a DISPONIBLE.');
          setActiveTab('taxi');
          return;
        }
        if (!blockingRide.codigoValidado) {
          showToast('Ingresá y validá el código del pasajero en Taxis & Motos antes de finalizar el viaje.');
          setActiveTab('taxi');
          return;
        }
        if (
          blockingRide.viajeCompartido &&
          blockingRide.viajanteId &&
          (!blockingRide.viajanteSubioVehiculo ||
            (blockingRide.esEntreViajantes && !blockingRide.pasajeroSubioVehiculo))
        ) {
          showToast(
            blockingRide.esEntreViajantes
              ? 'Viaje Compartido Programado: esperá a que ambos Viajantes presionen "SUBIR AL VEHICULO" para avanzar y finalizar.'
              : 'Viaje Compartido Programado: esperá a que el Viajante presione "SUBIR AL VEHICULO" para avanzar y finalizar.'
          );
          setActiveTab('taxi');
          return;
        }
      }
    }

    const keys = [
      currentUser?.uid,
      currentUser?.id,
      currentUser?.nombre,
      currentUser?.name,
      currentUser?.phone,
      driverSession?.driverId,
      driverSession?.driverName,
      userHabilitacionRecord?.id,
      userHabilitacionRecord?.driverId,
      userHabilitacionRecord?.driverName,
      userHabilitacionRecord?.whatsapp,
    ].filter(Boolean) as string[];

    let didFinalizeRide = false;

    // Si el prestador finaliza el viaje (o pasa a desocupado), sincroniza y pasa automáticamente a DISPONIBLE en todas las secciones
    if (nextState === 'desocupado') {
      const hasRideToFinalize = Boolean(
        targetSolicitudId ||
          solicitudesList.some((s) => {
            if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
            return Boolean(
              (driverId && s.choferId === driverId) ||
                (driverName && s.choferNombre?.trim().toLowerCase() === driverName.trim().toLowerCase())
            );
          })
      );

      if (hasRideToFinalize) {
        didFinalizeRide = true;
        setSolicitudesList((prev) =>
          prev.map((s) => {
            const matchesDriver =
              (driverId && s.choferId === driverId) ||
              (driverName && s.choferNombre?.trim().toLowerCase() === driverName.trim().toLowerCase());
            if (
              (s.estado === 'aceptado' || s.estado === 'en_camino') &&
              ((targetSolicitudId && s.id === targetSolicitudId) || (!targetSolicitudId && matchesDriver))
            ) {
              return { ...s, estado: 'completado', fechaCompletado: Date.now() };
            }
            return s;
          })
        );
        try {
          await finalizarViajeDeChofer(driverId, driverName, targetSolicitudId, keys);
        } catch (err) {
          console.warn('Error al finalizar viaje automático:', err);
        }
      }

      const vType =
        (userHabilitacionRecord?.vehicleType ||
          driverSession?.vehicleType ||
          currentUser?.tipoVehiculo) === 'moto'
          ? 'moto'
          : 'auto';
      await anunciarVehiculoDesocupado(driverId, driverName, vType);
      setActiveTrackingPassenger(null);
      setActiveMapGlassRideId(null);
    }

    keys.forEach((k) => {
      setDriverDisponibilidad(k, nextState);
    });
    setDriversDisponibilidadMap((prev) => {
      const next = { ...prev };
      keys.forEach((k) => {
        next[k] = nextState;
      });
      return next;
    });
    await syncDriverDisponibilidadToFirestore(keys, nextState).catch(() => {});
    setDriverDisponibilidadState(nextState);

    showToast(
      nextState === 'en_pausa'
        ? '⏸️ Estado: EN PAUSA (Visible para todos en Mapa y Taxis & Motos)'
        : nextState === 'ocupado'
        ? '🟡 Estado: OCUPADO (Sincronizado en Mapa y Taxis & Motos)'
        : didFinalizeRide
        ? '🟢 ¡Viaje finalizado! Pasaste automáticamente a DISPONIBLE.'
        : '🟢 ¡CONDUCTOR EN LÍNEA! Estado: DISPONIBLE en todas las secciones.'
    );
  };

  const handleToggleDriverDisponibilidad = () => {
    const nextState: DriverDisponibilidadEstado =
      driverDisponibilidad === 'ocupado' || driverDisponibilidad === 'en_pausa'
        ? 'desocupado'
        : 'ocupado';
    handleSetDriverDisponibilidad(nextState);
  };

  const handleToggleDriverOnline = () => {
    const nextState: DriverDisponibilidadEstado = isDriverOnline ? 'en_pausa' : 'desocupado';
    handleSetDriverDisponibilidad(nextState);
  };

  // Escuchar cuando el prestador acepta un viaje en cualquier parte de la app
  // Active passenger tracking for driver GPS navigation
  const [activeTrackingPassenger, setActiveTrackingPassenger] = useState<SolicitudTransporteFirestore | null>(null);

  useEffect(() => {
    const handleAcceptedRide = () => {
      setDriverDisponibilidadState('ocupado');
    };
    window.addEventListener('uppa-driver-accepted-ride', handleAcceptedRide);
    return () => window.removeEventListener('uppa-driver-accepted-ride', handleAcceptedRide);
  }, []);

  useEffect(() => {
    const handleViajeFinalizado = (ev: Event) => {
      const finishedIds = (ev as CustomEvent<{ finishedIds?: string[] }>).detail?.finishedIds || [];
      if (finishedIds.length > 0) {
        const finishedSet = new Set(finishedIds);
        setSolicitudesList((prev) =>
          prev.map((s) =>
            finishedSet.has(s.id) && s.estado !== 'completado'
              ? { ...s, estado: 'completado', fechaCompletado: Date.now() }
              : s
          )
        );
      }
      setActiveTrackingPassenger(null);
      setActiveMapGlassRideId(null);
      setDriverDisponibilidadState('desocupado');
    };
    window.addEventListener('uppa-viaje-finalizado', handleViajeFinalizado);
    return () => window.removeEventListener('uppa-viaje-finalizado', handleViajeFinalizado);
  }, []);

  // Active View / Tabs ('tren' desde estación, 'ccv' desde Control Voz inferior)
  const [activeTab, setActiveTab] = useState<'map' | 'taxi' | 'chat' | 'admin' | 'tren' | 'ccv'>(() => {
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'map' || tabParam === 'taxi' || tabParam === 'chat' || tabParam === 'admin' || tabParam === 'tren' || tabParam === 'ccv') {
        return tabParam;
      }
    } catch {}
    return 'map';
  });
  const [selectedTrainStation, setSelectedTrainStation] = useState<string>('campana');
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [selectedEvent, setSelectedEvent] = useState<MapEvent | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('route-zarate-malvinas');
  const [isTrainCorridorActive, setIsTrainCorridorActive] = useState<boolean>(false);
  const [showTaxis, setShowTaxis] = useState<boolean>(true);
  const activeCorridor: CorridorId =
    selectedRouteId === ZARATE_LUJAN_ROUTE_ID
      ? 'zarate-lujan'
      : selectedRouteId === ZARATE_ESCOBAR_ROUTE_ID
      ? 'zarate-escobar'
      : selectedRouteId === LINEA_194_ROUTE_ID
      ? 'linea-194'
      : selectedRouteId === LINEA_204_ROUTE_ID
      ? 'linea-204'
      : selectedRouteId === LIMA_ZARATE_ROUTE_ID
      ? 'lima-zarate'
      : 'zarate-campana';
  const gpsWeather = useGpsWeather(userLocation, activeCorridor);
  const mitreOfficialState = useMitreOfficialInfo();
  const handleChangeCorridor = useCallback((corridor: CorridorId) => {
    setSelectedRouteId(
      corridor === 'zarate-lujan'
        ? ZARATE_LUJAN_ROUTE_ID
        : corridor === 'zarate-escobar'
        ? ZARATE_ESCOBAR_ROUTE_ID
        : corridor === 'linea-194'
        ? LINEA_194_ROUTE_ID
        : corridor === 'linea-204'
        ? LINEA_204_ROUTE_ID
        : corridor === 'lima-zarate'
        ? LIMA_ZARATE_ROUTE_ID
        : 'route-zarate-malvinas'
    );
    setSelectedEvent((prev) => {
      if (!prev) return null;
      const evCorridor: CorridorId = isZarateLujanEvent(prev)
        ? 'zarate-lujan'
        : isZarateEscobarEvent(prev)
        ? 'zarate-escobar'
        : isLinea194Event(prev)
        ? 'linea-194'
        : isLinea204Event(prev)
        ? 'linea-204'
        : isLimaZarateEvent(prev)
        ? 'lima-zarate'
        : 'zarate-campana';
      return evCorridor !== corridor ? null : prev;
    });
  }, []);
  const [activeTrackingTaxi, setActiveTrackingTaxi] = useState<TaxiListing | null>(null);
  const [isStopsPanelOpen, setIsStopsPanelOpen] = useState(false);

  // Retorno manos libres por voz ("volver") cuando UPPA derivó al usuario a otra sección
  const [isHandsFreeVoiceReturnActive, setIsHandsFreeVoiceReturnActive] = useState<boolean>(false);
  const isHandsFreeVoiceReturnActiveRef = useRef<boolean>(false);
  isHandsFreeVoiceReturnActiveRef.current = isHandsFreeVoiceReturnActive;
  // Escucha de emergencia SOS siempre lista en la sección "Mapa" (sin disparar navegación accidental por "volver")
  const [isMapSosVoiceArmed, setIsMapSosVoiceArmed] = useState<boolean>(false);
  const mapSosVoicePausedByUserRef = useRef<boolean>(false);
  const mapSosMicDeniedRef = useRef<boolean>(false);
  const globalVoiceReturnRecRef = useRef<any>(null);

  const stopGlobalVoiceReturnMic = useCallback((useAbort = false) => {
    if (globalVoiceReturnRecRef.current) {
      try {
        globalVoiceReturnRecRef.current.onstart = null;
        globalVoiceReturnRecRef.current.onend = null;
        globalVoiceReturnRecRef.current.onresult = null;
        globalVoiceReturnRecRef.current.onerror = null;
        if (useAbort && typeof globalVoiceReturnRecRef.current.abort === 'function') {
          globalVoiceReturnRecRef.current.abort();
        } else {
          globalVoiceReturnRecRef.current.stop();
        }
      } catch {}
      globalVoiceReturnRecRef.current = null;
    }
  }, []);

  useEffect(() => {
    const unsubscribeMicPerm = subscribeMobileMicPermissionChange((state) => {
      if (state === 'granted') {
        mapSosMicDeniedRef.current = false;
        if (!mapSosVoicePausedByUserRef.current) {
          setIsMapSosVoiceArmed(true);
        }
      } else if (state === 'denied') {
        mapSosMicDeniedRef.current = true;
        setIsMapSosVoiceArmed(false);
      }
    });
    void syncMobileMicPermissionState().then((state) => {
      if (state === 'granted' && !mapSosVoicePausedByUserRef.current) {
        mapSosMicDeniedRef.current = false;
        setIsMapSosVoiceArmed(true);
      } else if (state === 'denied') {
        mapSosMicDeniedRef.current = true;
        setIsMapSosVoiceArmed(false);
      }
    });
    const preloadTimer = window.setTimeout(() => {
      void import('./components/ccv/ControlVozSection');
    }, 900);

    // Desbloqueo global de audio en móviles (iOS Safari / Android Chrome / Samsung Internet)
    // y activación automática del micrófono SOS en Mapa al primer toque si aún no tenía permiso previo.
    const handleGlobalAudioUnlock = () => {
      unlockSoundEffectsOnUserGesture();
      unlockMobileVoiceOnUserGesture();
      if (
        activeTabRef.current === 'map' &&
        !mapSosVoicePausedByUserRef.current &&
        !mapSosMicDeniedRef.current
      ) {
        setIsMapSosVoiceArmed(true);
      }
    };
    window.addEventListener('pointerdown', handleGlobalAudioUnlock, { passive: true, capture: true });
    window.addEventListener('pointerup', handleGlobalAudioUnlock, { passive: true, capture: true });
    window.addEventListener('touchstart', handleGlobalAudioUnlock, { passive: true, capture: true });
    window.addEventListener('touchend', handleGlobalAudioUnlock, { passive: true, capture: true });
    window.addEventListener('click', handleGlobalAudioUnlock, { passive: true, capture: true });

    return () => {
      unsubscribeMicPerm();
      window.clearTimeout(preloadTimer);
      window.removeEventListener('pointerdown', handleGlobalAudioUnlock, true);
      window.removeEventListener('pointerup', handleGlobalAudioUnlock, true);
      window.removeEventListener('touchstart', handleGlobalAudioUnlock, true);
      window.removeEventListener('touchend', handleGlobalAudioUnlock, true);
      window.removeEventListener('click', handleGlobalAudioUnlock, true);
    };
  }, []);

  const showToastRef = useRef<(msg: string) => void>(() => {});
  const triggerSosEmergencyDispatchRef = useRef<(mode?: SosVoiceAction) => void>(() => {});
  const lastSosVoiceActionRef = useRef<{ action: string; at: number }>({ action: '', at: 0 });
  const sosVoiceHintPendingRef = useRef<boolean>(false);
  const sosVoiceHintDelayMsRef = useRef<number>(2400);
  const [sosOverlayOpen, setSosOverlayOpen] = useState<boolean>(false);
  const sosOverlayOpenRef = useRef<boolean>(false);
  sosOverlayOpenRef.current = sosOverlayOpen;
  const sosAuxilioLinkRef = useRef<HTMLAnchorElement | null>(null);
  const sosCall911LinkRef = useRef<HTMLAnchorElement | null>(null);
  const [sosAuxilioFlash, setSosAuxilioFlash] = useState<boolean>(false);
  const sosAuxilioFlashTimerRef = useRef<number | null>(null);
  const [sosPopupBlockedHint, setSosPopupBlockedHint] = useState<boolean>(false);
  const sosPopupBlockedTimerRef = useRef<number | null>(null);
  const sosNavigateTimerRef = useRef<number | null>(null);
  const [sosNoWhatsappStage, setSosNoWhatsappStage] = useState<'idle' | 'notice_1' | 'notice_2' | 'silent_911'>('idle');
  const sosNoWhatsappActiveRef = useRef<boolean>(false);
  const sosNoWhatsappEscalatedRef = useRef<boolean>(false);
  const sosNoWhatsappTimersRef = useRef<number[]>([]);
  const clearSosPopupBlockedTimer = useCallback(() => {
    if (sosPopupBlockedTimerRef.current !== null) {
      window.clearTimeout(sosPopupBlockedTimerRef.current);
      sosPopupBlockedTimerRef.current = null;
    }
  }, []);
  const cancelSosNoWhatsappSequence = useCallback((resetEscalated = true) => {
    if (sosNoWhatsappTimersRef.current.length > 0) {
      sosNoWhatsappTimersRef.current.forEach((id) => window.clearTimeout(id));
      sosNoWhatsappTimersRef.current = [];
    }
    sosNoWhatsappActiveRef.current = false;
    if (resetEscalated) {
      sosNoWhatsappEscalatedRef.current = false;
    }
    setSosNoWhatsappStage('idle');
  }, []);
  const triggerAuxilioFlash = useCallback(() => {
    setSosAuxilioFlash(true);
    if (sosAuxilioFlashTimerRef.current !== null) {
      window.clearTimeout(sosAuxilioFlashTimerRef.current);
    }
    sosAuxilioFlashTimerRef.current = window.setTimeout(() => {
      sosAuxilioFlashTimerRef.current = null;
      setSosAuxilioFlash(false);
    }, 1600);
  }, []);
  useEffect(() => {
    const clearHintOnLeave = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) {
        clearSosPopupBlockedTimer();
        setSosPopupBlockedHint(false);
      }
    };
    window.addEventListener('blur', clearHintOnLeave);
    document.addEventListener('visibilitychange', clearHintOnLeave);
    return () => {
      window.removeEventListener('blur', clearHintOnLeave);
      document.removeEventListener('visibilitychange', clearHintOnLeave);
      clearSosPopupBlockedTimer();
      cancelSosNoWhatsappSequence(true);
      if (sosAuxilioFlashTimerRef.current !== null) {
        window.clearTimeout(sosAuxilioFlashTimerRef.current);
      }
      if (sosNavigateTimerRef.current !== null) {
        window.clearTimeout(sosNavigateTimerRef.current);
      }
    };
  }, [cancelSosNoWhatsappSequence, clearSosPopupBlockedTimer]);

  useEffect(() => {
    if (activeTab === 'ccv') {
      mapSosVoicePausedByUserRef.current = false;
      stopGlobalVoiceReturnMic(true);
      if (isHandsFreeVoiceReturnActive) {
        setIsHandsFreeVoiceReturnActive(false);
      }
      return;
    }

    discardPrewarmedSpeechRecognition();

    const shouldListenForMapSos = activeTab === 'map' && isMapSosVoiceArmed;
    if (!isHandsFreeVoiceReturnActive && !shouldListenForMapSos) {
      stopGlobalVoiceReturnMic(false);
      return;
    }

    void import('./components/ccv/ControlVozSection');

    const SpeechRecognitionCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;

    let cancelled = false;
    let bootTimer: number | null = null;
    let restartTimer: number | null = null;
    let consecutiveErrors = 0;

    const startReturnRec = () => {
      if (cancelled || activeTabRef.current === 'ccv') return;
      if (globalVoiceReturnRecRef.current) return;

      try {
        setPreferredAudioSession('play-and-record');
        const rec = new SpeechRecognitionCtor();
        rec.lang = 'es-AR';
        rec.interimResults = true;
        rec.continuous = !isIosDevice();
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          consecutiveErrors = 0;
        };

        rec.onresult = (e: any) => {
          consecutiveErrors = 0;
          if (cancelled || activeTabRef.current === 'ccv') return;
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const res = e.results[i];
            const txt = String(res?.[0]?.transcript || '').trim();
            if (!txt) continue;

            const norm = txt
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .replace(/[¿?¡!.,;:()[\]"]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();

            if (/\b(pausar microfono|apagar microfono|desactivar microfono|cerrar microfono)\b/.test(norm)) {
              mapSosVoicePausedByUserRef.current = true;
              stopGlobalVoiceReturnMic();
              setIsMapSosVoiceArmed(false);
              setIsHandsFreeVoiceReturnActive(false);
              return;
            }

            const muteCmd = parseVoiceMuteCommand(txt, { isFinal: Boolean(res.isFinal) });
            if (muteCmd === 'mute') {
              if (!isGlobalAssistantVoiceMuted()) {
                setGlobalAssistantVoiceMuted(true);
                playMicroSound('ui_tap');
                showToastRef.current(
                  'Silencio activado: el asistente no hablará (decí "Asistente" para reactivarlo)'
                );
              }
              return;
            }
            if (muteCmd === 'unmute') {
              if (isGlobalAssistantVoiceMuted()) {
                setGlobalAssistantVoiceMuted(false);
                playMicroSound('ui_tap');
                showToastRef.current('Asistente habilitado');
                speakAnnouncementReliable('Asistente habilitado.');
              }
              return;
            }

            const sosAction = parseSosVoiceAction(txt, {
              isFinal: Boolean(res.isFinal),
              sosPanelOpen: sosOverlayOpenRef.current,
              mapSosMode: activeTabRef.current === 'map',
            });
            if (sosAction) {
              const nowMs = Date.now();
              const prevSos = lastSosVoiceActionRef.current;
              if (prevSos.action === sosAction && nowMs - prevSos.at < 1200) {
                return;
              }
              lastSosVoiceActionRef.current = { action: sosAction, at: nowMs };
              // En móvil pausar mic un instante para que la guía/confirmación por voz suene clara
              if (isMobileBrowser()) {
                try {
                  rec.onend = null;
                  rec.stop();
                } catch {}
                if (globalVoiceReturnRecRef.current === rec) {
                  globalVoiceReturnRecRef.current = null;
                }
                triggerSosEmergencyDispatchRef.current(sosAction);
                if (restartTimer !== null) window.clearTimeout(restartTimer);
                restartTimer = window.setTimeout(() => {
                  restartTimer = null;
                  if (!cancelled && activeTabRef.current !== 'ccv') {
                    startReturnRec();
                  }
                }, sosAction === 'open_panel' ? 1700 : 1800);
              } else {
                triggerSosEmergencyDispatchRef.current(sosAction);
              }
              return;
            }

            // Comando directo "asistente" disponible SIEMPRE desde Mapa (sin requerir venir de UPPA)
            if (
              res.isFinal
                ? /^(?:(?:ir\s+a(?:l)?|abrir(?:\s+el)?|mostrar(?:\s+el)?|pasar\s+a(?:l)?)\s+)?(?:asis?tente(?:\s+uppa|\s+de\s+voz|\s+por\s+voz)?|control\s+(?:de\s+)?voz|uppa)$/.test(
                    norm
                  ) || /\b(?:ir al asis?tente|abrir asis?tente|abrir el asis?tente|abrir uppa)\b/.test(norm)
                : /^(?:asis?tente|ir al asis?tente|abrir asis?tente|control voz|control de voz)$/.test(
                    norm
                  )
            ) {
              cancelled = true;
              stopGlobalVoiceReturnMic(true);
              unlockMobileVoiceOnUserGesture();
              activateVoiceExperienceOnUserGesture();
              playMicroSound('ui_tap');
              setIsHandsFreeVoiceReturnActive(false);
              setIsStopsPanelOpen(false);
              setActiveTab('ccv');
              return;
            }

            // Solo escuchar navegación manos libres ("mapa", "volver") si el usuario vino desde UPPA
            if (!isHandsFreeVoiceReturnActiveRef.current) {
              continue;
            }

            if (
              norm === 'mapa' ||
              /^(ir al|volver al|abrir el) mapa( principal)?$/.test(norm)
            ) {
              setIsStopsPanelOpen(false);
              setActiveTab('map');
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
              }, 60);
              return;
            }

            if (
              res.isFinal
                ? /\b(volver|regresar|asistente|control voz|control de voz|abrir uppa|volver a uppa|volvamos)\b/.test(norm)
                : /^(volver|regresar|volver al asistente|volver a uppa|control voz|control de voz)$/.test(norm)
            ) {
              cancelled = true;
              stopGlobalVoiceReturnMic(true);
              unlockMobileVoiceOnUserGesture();
              activateVoiceExperienceOnUserGesture();
              setIsHandsFreeVoiceReturnActive(false);
              setIsStopsPanelOpen(false);
              setActiveTab('ccv');
              return;
            }
          }
        };

        rec.onerror = (e: any) => {
          if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
            cancelled = true;
            mapSosMicDeniedRef.current = true;
            stopGlobalVoiceReturnMic();
            setIsMapSosVoiceArmed(false);
            setIsHandsFreeVoiceReturnActive(false);
            return;
          }
          if (e?.error !== 'no-speech') {
            consecutiveErrors = Math.min(6, consecutiveErrors + 1);
          }
        };

        rec.onend = () => {
          if (globalVoiceReturnRecRef.current === rec) {
            globalVoiceReturnRecRef.current = null;
          }
          if (!cancelled && activeTabRef.current !== 'ccv') {
            const backoffSchedule = [120, 350, 750, 1400];
            const delayMs = backoffSchedule[Math.min(consecutiveErrors, backoffSchedule.length - 1)];
            restartTimer = window.setTimeout(() => {
              restartTimer = null;
              startReturnRec();
            }, delayMs);
          }
        };

        globalVoiceReturnRecRef.current = rec;
        rec.start();
      } catch {
        globalVoiceReturnRecRef.current = null;
        consecutiveErrors = Math.min(6, consecutiveErrors + 1);
        if (!cancelled && restartTimer === null) {
          restartTimer = window.setTimeout(() => {
            restartTimer = null;
            if (!cancelled && activeTabRef.current !== 'ccv') {
              startReturnRec();
            }
          }, 450);
        }
      }
    };

    const handleReturnVisibility = () => {
      if (document.visibilityState === 'visible' && !cancelled && activeTabRef.current !== 'ccv') {
        void resumeSharedAudioBundle();
        startReturnRec();
      }
    };

    const livenessTimer = window.setInterval(() => {
      if (
        !cancelled &&
        document.visibilityState === 'visible' &&
        activeTabRef.current !== 'ccv' &&
        !globalVoiceReturnRecRef.current &&
        restartTimer === null
      ) {
        startReturnRec();
      }
    }, 2000);

    bootTimer = window.setTimeout(() => {
      if (sosVoiceHintPendingRef.current) {
        sosVoiceHintPendingRef.current = false;
        const hintDelay = sosVoiceHintDelayMsRef.current;
        restartTimer = window.setTimeout(() => {
          restartTimer = null;
          if (!cancelled && activeTabRef.current !== 'ccv') {
            startReturnRec();
          }
        }, isMobileBrowser() ? hintDelay : 200);
        return;
      }
      startReturnRec();
    }, 120);
    document.addEventListener('visibilitychange', handleReturnVisibility);
    window.addEventListener('pageshow', handleReturnVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(livenessTimer);
      document.removeEventListener('visibilitychange', handleReturnVisibility);
      window.removeEventListener('pageshow', handleReturnVisibility);
      if (bootTimer !== null) window.clearTimeout(bootTimer);
      if (restartTimer !== null) window.clearTimeout(restartTimer);
      stopGlobalVoiceReturnMic(true);
    };
  }, [activeTab, isHandsFreeVoiceReturnActive, isMapSosVoiceArmed, stopGlobalVoiceReturnMic]);
  const [isMapLiveCardExpanded, setIsMapLiveCardExpanded] = useState(false);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const [isHeaderMenuHovered, setIsHeaderMenuHovered] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);

  // Menú Desplegable del Perfil (con control directo de Ocupado/Desocupado para el prestador)
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const [isHabilitacionCardExpanded, setIsHabilitacionCardExpanded] = useState(false);
  const profileDropdownRef = useRef<HTMLDivElement>(null);

  // Modals
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isPedirTransporteOpen, setIsPedirTransporteOpen] = useState(false);
  const [pedirTransportePreselectShared, setPedirTransportePreselectShared] = useState(false);
  const [isPublishTaxiOpen, setIsPublishTaxiOpen] = useState(false);
  const [publishTaxiInitialTab, setPublishTaxiInitialTab] = useState<'transfer' | 'enter-code'>('transfer');
  const [publishTaxiInitialVehicle, setPublishTaxiInitialVehicle] = useState<PrestadorServiceType>('auto');
  const [isContactAdOpen, setIsContactAdOpen] = useState(false);
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Modo reposo: tras 60s sin explorar la app, muestra 1 imagen aleatoria del carrusel por 8.5s y desaparece
  useEffect(() => {
    if (isAdBannerEnabled) {
      setIdleSpotlightAd(null);
      return;
    }
    if (showSplash || idleSpotlightAd) return;

    const isModalBlockingIdle =
      isAuthModalOpen ||
      isLocationModalOpen ||
      isPublishTaxiOpen ||
      isPedirTransporteOpen ||
      isContactAdOpen ||
      isReportModalOpen ||
      isApiModalOpen;
    if (isModalBlockingIdle) return;

    const activeAdsPool = ads.filter((a) => a.isActive);
    if (activeAdsPool.length === 0) return;

    let idleTimer: number | null = null;
    let lastResetAt = 0;

    const scheduleIdleSpotlight = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
      }
      idleTimer = window.setTimeout(() => {
        const candidates =
          activeAdsPool.length > 1 && lastIdleAdIdRef.current
            ? activeAdsPool.filter((a) => a.id !== lastIdleAdIdRef.current)
            : activeAdsPool;
        const chosen =
          candidates[Math.floor(Math.random() * candidates.length)] || activeAdsPool[0];
        if (chosen) {
          lastIdleAdIdRef.current = chosen.id;
          setIdleSpotlightAd(chosen);
        }
      }, 60000);
    };

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastResetAt < 250) return;
      lastResetAt = now;
      scheduleIdleSpotlight();
    };

    scheduleIdleSpotlight();

    window.addEventListener('pointerdown', handleActivity, { passive: true, capture: true });
    window.addEventListener('pointermove', handleActivity, { passive: true, capture: true });
    window.addEventListener('touchstart', handleActivity, { passive: true, capture: true });
    window.addEventListener('keydown', handleActivity, { passive: true, capture: true });
    window.addEventListener('wheel', handleActivity, { passive: true, capture: true });
    window.addEventListener('scroll', handleActivity, { passive: true, capture: true });

    return () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
      }
      window.removeEventListener('pointerdown', handleActivity, true);
      window.removeEventListener('pointermove', handleActivity, true);
      window.removeEventListener('touchstart', handleActivity, true);
      window.removeEventListener('keydown', handleActivity, true);
      window.removeEventListener('wheel', handleActivity, true);
      window.removeEventListener('scroll', handleActivity, true);
    };
  }, [
    isAdBannerEnabled,
    showSplash,
    idleSpotlightAd,
    ads,
    isAuthModalOpen,
    isLocationModalOpen,
    isPublishTaxiOpen,
    isPedirTransporteOpen,
    isContactAdOpen,
    isReportModalOpen,
    isApiModalOpen,
  ]);

  // Ocultar automáticamente la imagen aleatoria tras 8.5 segundos (o al volver a explorar fuera del banner)
  useEffect(() => {
    if (!idleSpotlightAd || isAdBannerEnabled) return;

    const autoHideTimer = window.setTimeout(() => {
      setIdleSpotlightAd(null);
    }, 8500);

    const handleResumeOutsideBanner = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest('[data-uppa-ad-banner="true"]')) {
        return;
      }
      setIdleSpotlightAd(null);
    };

    window.addEventListener('pointerdown', handleResumeOutsideBanner, { passive: true, capture: true });
    window.addEventListener('keydown', handleResumeOutsideBanner, { passive: true, capture: true });

    return () => {
      window.clearTimeout(autoHideTimer);
      window.removeEventListener('pointerdown', handleResumeOutsideBanner, true);
      window.removeEventListener('keydown', handleResumeOutsideBanner, true);
    };
  }, [idleSpotlightAd, isAdBannerEnabled]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [contextEventForChat, setContextEventForChat] = useState<MapEvent | null>(null);
  const [communityChatList, setCommunityChatList] = useState<MensajeChatFirestore[]>([]);
  const [dismissedChatMsgId, setDismissedChatMsgId] = useState<string | null>(null);
  const [solicitudesList, setSolicitudesList] = useState<SolicitudTransporteFirestore[]>([]);
  const [viajesProgramadosList, setViajesProgramadosList] = useState<ViajeProgramadoFirestore[]>([]);
  const [requestNowTick, setRequestNowTick] = useState<number>(() => Date.now());
  const activeRideRoleLock = useMemo(
    () =>
      getActiveRideRoleLock({
        solicitudes: solicitudesList,
        userIds: [
          currentUser?.id,
          currentUser?.uid,
          driverSession?.driverId,
          userHabilitacionRecord?.driverId,
        ],
        userNames: [
          currentUser?.name,
          currentUser?.nombre,
          driverSession?.driverName,
          userHabilitacionRecord?.driverName,
        ],
        now: requestNowTick,
      }),
    [
      solicitudesList,
      currentUser?.id,
      currentUser?.uid,
      currentUser?.name,
      currentUser?.nombre,
      driverSession?.driverId,
      driverSession?.driverName,
      userHabilitacionRecord?.driverId,
      userHabilitacionRecord?.driverName,
      requestNowTick,
    ]
  );
  const [ratedSolicitudIds, setRatedSolicitudIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`uppa_rated_solicitudes_${INITIAL_USER.id || 'anon'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [ratedDriverKeys, setRatedDriverKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`uppa_rated_drivers_${INITIAL_USER.id || 'anon'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [allCalificacionesList, setAllCalificacionesList] = useState<CalificacionChoferFirestore[]>([]);
  const [dismissedRateBannerId, setDismissedRateBannerId] = useState<string | null>(null);
  const [mapCalificarTarget, setMapCalificarTarget] = useState<{
    driverId: string;
    driverName: string;
    solicitudId: string;
    origen?: string;
    destino?: string;
  } | null>(null);
  const autoPromptedRateSolicitudIdsRef = useRef<Set<string>>(new Set());
  const seenMyPassengerSolicitudIdsRef = useRef<Set<string>>(new Set());
  const [activeMapGlassRideId, setActiveMapGlassRideId] = useState<string | null>(null);
  const shownMapGlassRideIdsRef = useRef<Set<string>>(new Set());
  const mapGlassAutoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setRequestNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsub = subscribeToCalificacionesChofer((list) => {
      setAllCalificacionesList(list);
    });
    return () => unsub();
  }, []);

  const [connectedUsersCount, setConnectedUsersCount] = useState<number>(1);
  const devicePresenceIdRef = useRef<string | null>(null);
  if (!devicePresenceIdRef.current) {
    try {
      const existing = typeof window !== 'undefined' ? localStorage.getItem('uppa_device_presence_id') : null;
      if (existing) {
        devicePresenceIdRef.current = existing;
      } else {
        const created = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        if (typeof window !== 'undefined') {
          localStorage.setItem('uppa_device_presence_id', created);
        }
        devicePresenceIdRef.current = created;
      }
    } catch {
      devicePresenceIdRef.current = `dev_${Math.random().toString(36).slice(2, 8)}`;
    }
  }

  const activePresenceKey = useMemo(() => {
    const candidateId = currentUser.uid || currentUser.id;
    if (
      isLoggedIn &&
      candidateId &&
      candidateId !== 'usr-anon' &&
      candidateId !== 'usr-comunidad'
    ) {
      return `usr_${candidateId}`;
    }
    return devicePresenceIdRef.current || 'dev_visitante';
  }, [isLoggedIn, currentUser.uid, currentUser.id]);

  useEffect(() => {
    const unsub = subscribeToConnectedUsersPresence(activePresenceKey, (count) => {
      setConnectedUsersCount(count);
    });
    return () => unsub();
  }, [activePresenceKey]);

  useEffect(() => {
    try {
      const rawSol = localStorage.getItem(`uppa_rated_solicitudes_${currentUser.id || 'anon'}`);
      setRatedSolicitudIds(rawSol ? JSON.parse(rawSol) : []);
      const rawDrv = localStorage.getItem(`uppa_rated_drivers_${currentUser.id || 'anon'}`);
      setRatedDriverKeys(rawDrv ? JSON.parse(rawDrv) : []);
    } catch {
      setRatedSolicitudIds([]);
      setRatedDriverKeys([]);
    }
  }, [currentUser.id]);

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

  const isDriverAlreadyRatedByMe = useCallback(
    (driverId?: string | null, driverName?: string | null): boolean => {
      const dKeys = buildDriverKeys(driverId, driverName);
      if (dKeys.some((k) => ratedDriverKeys.includes(k))) return true;

      const cleanId = (driverId || '').trim();
      const cleanName = (driverName || '').trim().toLowerCase();
      const myCleanName = (currentUser.name || '').trim().toLowerCase();

      return allCalificacionesList.some((cal) => {
        const isFromMe =
          (currentUser.id && currentUser.id !== 'usr-anon' && cal.pasajeroId === currentUser.id) ||
          (currentUser.uid && cal.pasajeroId === currentUser.uid) ||
          Boolean(myCleanName && cal.pasajeroNombre?.trim().toLowerCase() === myCleanName);
        if (!isFromMe) return false;
        const matchId = Boolean(cleanId && cleanId !== 'chofer' && cal.driverId === cleanId);
        const matchName = Boolean(
          cleanName && cal.driverName?.trim().toLowerCase() === cleanName
        );
        return matchId || matchName;
      });
    },
    [ratedDriverKeys, allCalificacionesList, currentUser.id, currentUser.uid, currentUser.name]
  );

  const markSolicitudAsRated = (solId: string, driverId?: string | null, driverName?: string | null) => {
    setRatedSolicitudIds((prev) => {
      if (prev.includes(solId)) return prev;
      const next = [...prev, solId];
      try {
        localStorage.setItem(`uppa_rated_solicitudes_${currentUser.id || 'anon'}`, JSON.stringify(next));
      } catch {}
      return next;
    });
    const dKeys = buildDriverKeys(driverId, driverName);
    if (dKeys.length > 0) {
      setRatedDriverKeys((prev) => {
        const next = Array.from(new Set([...prev, ...dKeys]));
        try {
          localStorage.setItem(`uppa_rated_drivers_${currentUser.id || 'anon'}`, JSON.stringify(next));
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

  // Pop-up exclusivo de 10 segundos para el prestador cuando el pasajero recibe su código
  const [driverCodePopup, setDriverCodePopup] = useState<{
    solicitudId: string;
    pasajeroNombre: string;
    origen: string;
    destino: string;
    solicitud: SolicitudTransporteFirestore;
    expiresAt: number;
  } | null>(null);
  const shownDriverCodePopupIdsRef = useRef<Set<string>>(new Set());

  // Pop-up inteligente global para el pasajero cuando el prestador acepta y necesita el código de viaje (titila hasta tocarlo para desactivar)
  const [silencedPassengerCodeBlinkIds, setSilencedPassengerCodeBlinkIds] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem('uppa_silenced_passenger_code_blink_ids');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [dismissedPassengerCodePopupIds, setDismissedPassengerCodePopupIds] = useState<string[]>([]);
  const announcedPassengerCodeIdsRef = useRef<Set<string>>(new Set());

  const handleDeactivatePassengerCodeBlink = useCallback((solId: string) => {
    setSilencedPassengerCodeBlinkIds((prev) => {
      if (prev.includes(solId)) return prev;
      const next = [...prev, solId];
      try {
        sessionStorage.setItem('uppa_silenced_passenger_code_blink_ids', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // Pop-up global de 5 segundos en la sección principal del mapa al quedar un vehículo DESOCUPADO
  const [desocupadoMapPopup, setDesocupadoMapPopup] = useState<{
    id: string;
    driverName: string;
    vehicleType?: 'auto' | 'moto';
    expiresAt: number;
  } | null>(null);
  const shownDesocupadoEventsRef = useRef<Set<string>>(new Set());

  // Eventos Push en Pantalla (Exposición de 7 segundos para mantener el mapa despejado)
  const [screenPushEvents, setScreenPushEvents] = useState<PushNotificationPayload[]>([]);
  // Cartel Oficial de Alerta Push de Administración UPPA en la sección del Mapa (5 segundos exactos)
  const [mapAdminAlert, setMapAdminAlert] = useState<{
    id: string;
    title: string;
    body: string;
    createdAt: number;
    expiresAt: number | null;
  } | null>(null);
  const [mapAdminAlertNow, setMapAdminAlertNow] = useState<number>(Date.now());
  const seenAdminAlertMsgIdsRef = useRef<Set<string>>(new Set());
  const adminAlertChatInitRef = useRef<boolean>(false);
  const lastLocalAdminAlertRef = useRef<{ text: string; at: number } | null>(null);

  const triggerMapAdminAlertCartel = (id: string, title: string, body: string) => {
    const now = Date.now();
    setMapAdminAlertNow(now);
    setMapAdminAlert({
      id,
      title: title.trim() || 'Alerta Oficial UPPA',
      body: body.trim(),
      createdAt: now,
      expiresAt: activeTabRef.current === 'map' ? now + 5000 : null,
    });
  };

  useEffect(() => {
    if (!mapAdminAlert) return;
    if (activeTab === 'map' && mapAdminAlert.expiresAt === null) {
      const now = Date.now();
      if (now - mapAdminAlert.createdAt > 90000) {
        setMapAdminAlert(null);
      } else {
        setMapAdminAlertNow(now);
        setMapAdminAlert((prev) =>
          prev && prev.id === mapAdminAlert.id && prev.expiresAt === null
            ? { ...prev, expiresAt: now + 5000 }
            : prev
        );
      }
      return;
    }

    if (activeTab === 'map' && mapAdminAlert.expiresAt !== null) {
      const targetExpiresAt = mapAdminAlert.expiresAt;
      const tick = setInterval(() => {
        const now = Date.now();
        setMapAdminAlertNow(now);
        if (now >= targetExpiresAt) {
          setMapAdminAlert((prev) => (prev?.id === mapAdminAlert.id ? null : prev));
        }
      }, 100);
      return () => clearInterval(tick);
    }
  }, [activeTab, mapAdminAlert]);

  useEffect(() => {
    if (!communityChatList || communityChatList.length === 0) {
      adminAlertChatInitRef.current = true;
      return;
    }

    const now = Date.now();
    if (!adminAlertChatInitRef.current) {
      for (const m of communityChatList) {
        const ts = getMessageTimestampMs(m.enviadoEn);
        if (now - ts >= 8000) {
          seenAdminAlertMsgIdsRef.current.add(m.id);
        }
      }
      adminAlertChatInitRef.current = true;
    }

    for (const m of communityChatList) {
      if (seenAdminAlertMsgIdsRef.current.has(m.id)) continue;
      seenAdminAlertMsgIdsRef.current.add(m.id);
      const rawText = (m.texto || '').trim();
      if (!rawText.startsWith('🚨 [ALERTA OFICIAL UPPA]')) continue;
      const ts = getMessageTimestampMs(m.enviadoEn);
      if (now - ts > 20000) continue;

      if (
        lastLocalAdminAlertRef.current &&
        lastLocalAdminAlertRef.current.text === rawText &&
        now - lastLocalAdminAlertRef.current.at < 12000
      ) {
        continue;
      }

      const contentWithoutPrefix = rawText.replace('🚨 [ALERTA OFICIAL UPPA]', '').trim();
      const sepIndex = contentWithoutPrefix.indexOf(' — ');
      const parsedTitle =
        sepIndex >= 0
          ? contentWithoutPrefix.slice(0, sepIndex).trim()
          : contentWithoutPrefix || 'Alerta Oficial UPPA';
      const parsedBody = sepIndex >= 0 ? contentWithoutPrefix.slice(sepIndex + 3).trim() : '';

      triggerMapAdminAlertCartel(m.id, parsedTitle, parsedBody);
      triggerInAppPushNotification(
        parsedTitle,
        parsedBody || 'Comunicado oficial de Administración UPPA',
        'admin',
        { fromChatId: m.id }
      );
    }
  }, [communityChatList]);

  // Alerta automática en el Chat General SOLO cuando el GPS detecta lluvia o alta probabilidad de lluvia (>= 60%)
  const [weatherChatHydrated, setWeatherChatHydrated] = useState(false);
  const weatherChatSendingRef = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setWeatherChatHydrated(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!weatherChatHydrated || !gpsWeather || gpsWeather.source !== 'gps') return;
    if (!gpsWeather.isHighRainRisk) return;
    if (weatherChatSendingRef.current) return;

    const COOLDOWN_MS = 90 * 60 * 1000;
    const now = Date.now();
    const WEATHER_CHAT_PREFIXES = ['🌧️ [CLIMA GPS]', '⛈️ [CLIMA GPS]', '🌦️ [CLIMA GPS]'];

    const alreadyPostedInChat = communityChatList.some((m) => {
      const txt = (m.texto || '').trim();
      if (!WEATHER_CHAT_PREFIXES.some((p) => txt.startsWith(p))) return false;
      const msgTs = getMessageTimestampMs(m.enviadoEn);
      return now - msgTs < COOLDOWN_MS;
    });
    if (alreadyPostedInChat) return;

    try {
      const rawCooldown = localStorage.getItem('uppa_weather_general_alert_v1');
      if (rawCooldown) {
        const parsed = JSON.parse(rawCooldown) as { sentAt?: number };
        if (parsed?.sentAt && now - parsed.sentAt < COOLDOWN_MS) {
          return;
        }
      }
    } catch {}

    weatherChatSendingRef.current = true;
    const prefix =
      gpsWeather.conditionKey === 'storm'
        ? '⛈️ [CLIMA GPS]'
        : gpsWeather.isRaining
        ? '🌧️ [CLIMA GPS]'
        : '🌦️ [CLIMA GPS]';
    const zoneLabel =
      userLocation?.address && !isFallbackZoneAddress(userLocation.address)
        ? ` en zona ${userLocation.address}`
        : ' en tu zona';
    const texto = gpsWeather.isRaining
      ? `${prefix} Llueve${zoneLabel} (${gpsWeather.temperatureC}°C · ${gpsWeather.conditionLabel}, ${gpsWeather.rainProbability}% prob.). Evaluá pedir un Transporte Alternativo o Viaje Compartido.`
      : `${prefix} Alta probabilidad de lluvia${zoneLabel} (${gpsWeather.rainProbability}% · ${gpsWeather.temperatureC}°C). Prevení tu traslado evaluando Transporte Alternativo.`;

    try {
      localStorage.setItem(
        'uppa_weather_general_alert_v1',
        JSON.stringify({ sentAt: now, conditionKey: gpsWeather.conditionKey })
      );
    } catch {}

    enviarMensajeChat('general', {
      usuarioId: currentUser.id || 'sistema-clima-uppa',
      nombreUsuario: 'UPPA Clima GPS',
      texto,
      rol: 'pasajero',
    })
      .catch(() => {})
      .finally(() => {
        weatherChatSendingRef.current = false;
      });
  }, [weatherChatHydrated, gpsWeather, communityChatList, currentUser.id, userLocation?.address]);

  const selectedEventAutoCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSelectedEventAutoClose = () => {
    if (selectedEventAutoCloseTimerRef.current) {
      clearTimeout(selectedEventAutoCloseTimerRef.current);
      selectedEventAutoCloseTimerRef.current = null;
    }
  };

  const openAutoDismissEvent = (ev: MapEvent) => {
    clearSelectedEventAutoClose();
    setSelectedEvent(ev);
    selectedEventAutoCloseTimerRef.current = setTimeout(() => {
      setSelectedEvent((prev) => (prev?.id === ev.id ? null : prev));
      selectedEventAutoCloseTimerRef.current = null;
    }, 7000);
  };

  useEffect(() => {
    return () => {
      clearSelectedEventAutoClose();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (mapGlassAutoHideTimerRef.current) clearTimeout(mapGlassAutoHideTimerRef.current);
    };
  }, []);

  // Cerrar menú de 3 puntos y desplegable de perfil al hacer clic afuera
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setIsHeaderMenuOpen(false);
      }
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target as Node)) {
        setIsProfileDropdownOpen(false);
      }
    };
    if (isHeaderMenuOpen || isProfileDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isHeaderMenuOpen, isProfileDropdownOpen]);

  // Al desplegar "Más opciones" (3 puntos) o "Mi Perfil", ocultar automáticamente el panel flotante Línea 228
  useEffect(() => {
    if (isHeaderMenuOpen || isProfileDropdownOpen) {
      window.dispatchEvent(new CustomEvent('uppa-map-hide-controls'));
    }
  }, [isHeaderMenuOpen, isProfileDropdownOpen]);

  // Limpieza exacta de eventos push en pantalla usando un único timeout al próximo vencimiento
  useEffect(() => {
    if (screenPushEvents.length === 0) return;
    const now = Date.now();
    let nextExpiry = Infinity;
    for (const ev of screenPushEvents) {
      const exp = ev.exposureExpiresAt || 0;
      if (exp < nextExpiry) nextExpiry = exp;
    }
    const delayMs = Math.max(40, nextExpiry - now + 20);
    const cleaner = setTimeout(() => {
      const currentNow = Date.now();
      setScreenPushEvents((prev) => {
        const filtered = prev.filter((ev) => (ev.exposureExpiresAt || 0) > currentNow);
        return filtered.length === prev.length ? prev : filtered;
      });
    }, Math.min(delayMs, 30000));
    return () => clearTimeout(cleaner);
  }, [screenPushEvents]);

  // Subscribe to real-time Firestore reports and push notifications
  useEffect(() => {
    // Limpieza periódica de eventos vencidos en el mapa según exposición configurada por tipo
    const expiredEventsCleaner = setInterval(() => {
      const now = Date.now();
      setEvents((prev) => {
        const filtered = prev.filter((ev) => !isMapEventExpired(ev, now));
        return filtered.length === prev.length ? prev : filtered;
      });
      setSelectedEvent((prev) => (prev && isMapEventExpired(prev, now) ? null : prev));
    }, 5000);

    const unsubReportes = subscribeToReportes((reps) => {
      const realReports = (reps || []).filter(isRealCommunityReport);
      const now = Date.now();
      if (realReports && realReports.length > 0) {
        const mapped: MapEvent[] = realReports
          .map((r) => {
            let evType: MapEvent['type'] = 'late';
            if (r.tipo === 'ubicacion_colectivo') evType = 'bus_location';
            else if (r.tipo === 'accidente') evType = 'accident';
            else if (r.tipo === 'demora') evType = 'late';
            else if (r.tipo === 'congestion') evType = 'traffic';
            else if (r.tipo === 'corte') evType = 'corte';
            else if (r.tipo === 'control') evType = 'control';
            else if (r.tipo === 'inundacion') evType = 'inundacion';
            else if (r.tipo === 'desperfecto') evType = 'breakdown';
            else if (r.tipo === 'no_paro') evType = 'missed';
            else if (r.tipo === 'servicio_normal') evType = 'moving';
            else evType = 'danger';

            const createdMs =
              typeof r.creadoEnMs === 'number'
                ? r.creadoEnMs
                : typeof r.creadoEn === 'number'
                ? r.creadoEn
                : typeof r.creadoEn?.toMillis === 'function'
                ? r.creadoEn.toMillis()
                : typeof r.creadoEn?.seconds === 'number'
                ? r.creadoEn.seconds * 1000
                : typeof (r.creadoEn as any)?._seconds === 'number'
                ? (r.creadoEn as any)._seconds * 1000
                : Date.now();

            const isZl = r.ruta === 'zarate-lujan' || r.sentido === 'hacia_lujan';
            const isZe = !isZl && (r.ruta === 'zarate-escobar' || r.sentido === 'hacia_escobar');
            const is194 = !isZl && !isZe && (r.ruta === 'linea-194' || r.sentido === 'hacia_once');
            const is204 = !isZl && !isZe && !is194 && (r.ruta === 'linea-204' || r.sentido === 'hacia_escobar_204');
            const isLz = !isZl && !isZe && !is194 && !is204 && (r.ruta === 'lima-zarate' || r.sentido === 'hacia_lima');
            const direction: BusDirection =
              r.sentido ||
              (r.ruta === 'campana-zarate'
                ? 'hacia_zarate'
                : isZl
                ? 'hacia_lujan'
                : isZe
                ? 'hacia_escobar'
                : is194
                ? 'hacia_once'
                : is204
                ? 'hacia_escobar_204'
                : isLz
                ? 'hacia_lima'
                : 'hacia_malvinas');

            const dirTitle = isZl
              ? direction === 'hacia_zarate'
                ? 'De Luján hacia Zárate'
                : 'De Zárate hacia Luján'
              : isZe
              ? direction === 'hacia_zarate'
                ? 'De Escobar hacia Zárate'
                : 'De Zárate hacia Escobar'
              : is194
              ? direction === 'hacia_zarate'
                ? 'De Once hacia Zárate'
                : 'De Zárate hacia Once'
              : is204
              ? direction === 'hacia_zarate'
                ? 'Línea 204 · De Escobar hacia Zárate'
                : 'Línea 204 · De Zárate hacia Escobar'
              : isLz
              ? direction === 'hacia_zarate'
                ? 'De Lima hacia Zárate'
                : 'De Zárate hacia Lima'
              : direction === 'hacia_zarate'
              ? 'De Campana hacia Zárate'
              : 'De Zárate hacia Malvinas';

            const descLower = String(r.descripcion || '').toLowerCase();
            const isRotondaDesc =
              descLower.includes('rotonda macdonald') ||
              descLower.includes('rotonda mcdonald') ||
              descLower.includes('circuito colectora');
            const title =
              evType === 'bus_location'
                ? `Ubicación de colectivo ahora · ${dirTitle}`
                : isRotondaDesc
                ? String(r.descripcion || '').split('·')[0].trim() ||
                  `Circuito Rotonda Macdonald: ${
                    evType === 'moving'
                      ? 'Tránsito Fluido'
                      : evType === 'late'
                      ? 'Tránsito Moderado'
                      : evType === 'traffic'
                      ? 'Tránsito Denso'
                      : 'Tránsito Severo'
                  }`
                : `${r.tipo.toUpperCase()}: ${
                    isZl
                      ? 'Zárate ↔ Luján'
                      : isZe
                      ? 'Zárate ↔ Escobar'
                      : is194
                      ? 'Línea 194 · Zárate ↔ Once'
                      : is204
                      ? 'Línea 204 · Zárate ↔ Escobar'
                      : isLz
                      ? 'Lima ↔ Zárate'
                      : r.ruta || 'Zárate ↔ Campana'
                  }`;

            return {
              id: r.id,
              routeId: isZl
                ? ZARATE_LUJAN_ROUTE_ID
                : isZe
                ? ZARATE_ESCOBAR_ROUTE_ID
                : is194
                ? LINEA_194_ROUTE_ID
                : is204
                ? LINEA_204_ROUTE_ID
                : isLz
                ? LIMA_ZARATE_ROUTE_ID
                : r.ruta === 'vigalondo-mcdonalds'
                ? 'route-vigalondo-mcdonalds'
                : 'route-zarate-malvinas',
              ruta: r.ruta,
              type: evType,
              title,
              description: r.descripcion,
              lat: r.ubicacion.lat,
              lng: r.ubicacion.lng,
              reportedBy: r.nombreUsuario,
              reportedByUserId: r.usuarioId,
              confirmations: r.confirmaciones || 1,
              confirmaciones: r.confirmaciones || 1,
              confirmedByUserIds: [],
              reportedAt: 'En vivo',
              direction,
              sentido: r.sentido,
              velocidadKmH: r.velocidadKmH,
              rumboGrados: r.rumboGrados,
              rumboCardinal: r.rumboCardinal,
              precisionMetros: r.precisionMetros,
              lecturasGps: r.lecturasGps,
              createdAtMs: createdMs,
              expiresAtMs: computeEventExpiresAtMs(evType, createdMs, r.expiresAtMs),
              isVerified: true,
              estado: r.estado,
              streetAddress:
                (r.calle && !isFallbackZoneAddress(r.calle) ? r.calle : null) ||
                getCachedStreetName(r.ubicacion.lat, r.ubicacion.lng) ||
                undefined,
            };
          })
          .filter((ev) => !isMapEventExpired(ev, now));

        // Deduplicación de eventos en mapa:
        // - En Rotonda Macdonald / Circuito Colectora se conserva 1 voto vigente por USUARIO
        //   (múltiples usuarios se acumulan para el análisis; si el mismo usuario cambia de opinión, prevalece la más reciente).
        // - En el resto del mapa se preserva el reporte más reciente por tipo, sentido y ubicación.
        const uniqueReportsMap = new Map<string, MapEvent>();
        mapped.forEach((ev) => {
          const isRotondaEvent =
            isColectoraMapEvent(ev) &&
            /rotonda|macdonald|mcdonald|colectora/i.test(`${ev.title || ''} ${ev.description || ''}`);
          const userKey = String(ev.reportedByUserId || ev.reportedBy || ev.id).toLowerCase().trim();
          const key = isRotondaEvent
            ? `rotonda_user_${userKey}`
            : `${ev.type}_${ev.direction || ''}_${ev.lat.toFixed(4)}_${ev.lng.toFixed(4)}`;
          const existing = uniqueReportsMap.get(key);
          if (!existing || (ev.createdAtMs || 0) > (existing.createdAtMs || 0)) {
            uniqueReportsMap.set(key, ev);
          }
        });
        setEvents(Array.from(uniqueReportsMap.values()));
      } else {
        setEvents([]);
      }
    });

    const unsubHabs = subscribeToHabilitacionesChofer((habs) => {
      const now = Date.now();
      const activeHabs = habs.filter(
        (h) => h.estado === 'activo' && (!h.endsAt || h.endsAt > now)
      );
      if (activeHabs.length > 0) {
        const habTaxis: TaxiListing[] = activeHabs.map((h, i) => ({
          id: h.id,
          userId: h.driverId,
          driverName: h.driverName,
          vehicleType: h.vehicleType,
          vehicleModel: h.vehicleModel,
          patente: h.patente || '',
          empresaAseguradora: h.empresaAseguradora || '',
          numeroPoliza: h.numeroPoliza || '',
          whatsapp: h.whatsapp,
          ciudad: h.ciudad || '',
          zone: h.zone || 'Zárate ↔ Campana',
          lat: -34.195 + ((i % 7) * 0.006) - 0.015,
          lng: -58.945 + ((i % 5) * 0.006) - 0.012,
          hoursPaid: h.horas,
          startsAt: h.startsAt || now,
          endsAt: h.endsAt || (now + h.horas * 3600 * 1000),
          status: 'active',
          rating: typeof h.rating === 'number' ? h.rating : 0,
          completedRides: (h as any).completedRides || (h as any).viajesRealizados || 0,
          indiceSeguridad: h.indiceSeguridad,
          activationCode: h.activationCode,
          isOnline: h.isOnline !== false && h.disponibilidad !== 'en_pausa',
          disponibilidad:
            h.isOnline === false || h.disponibilidad === 'en_pausa'
              ? 'en_pausa'
              : h.disponibilidad || 'desocupado',
          asientos: h.asientos,
          aireAcondicionado: h.aireAcondicionado,
          baul: h.baul,
          aceptaMascotas: h.aceptaMascotas,
          cascoExtra: h.cascoExtra,
          bolsoDelivery: h.bolsoDelivery,
          ...(h.serviceType ? { serviceType: h.serviceType } : {}),
          ...(h.esFlete ? { esFlete: true } : {}),
          ...(h.tipoVehiculoFlete ? { tipoVehiculoFlete: h.tipoVehiculoFlete } : {}),
          ...(h.tiposCargaFlete ? { tiposCargaFlete: h.tiposCargaFlete } : {}),
          ...(h.serviciosAdicionalesFlete
            ? { serviciosAdicionalesFlete: h.serviciosAdicionalesFlete }
            : {}),
        }));
        setTaxis(habTaxis);
      } else {
        setTaxis([]);
      }
    });

    const unsubNotif = onPushNotification((notif) => {
      if (!notif) return;
      if (!isRealCommunityReport(notif)) return;
      if (notif.type === 'admin') return;
      if (notif.type === 'chat' && (activeTabRef.current === 'taxi' || activeTabRef.current === 'chat')) {
        return;
      }
      showToast(`${notif.title}: ${notif.body}`);

      setScreenPushEvents((prev) => {
        // Regla: Si se repiten los eventos, SOLO se toma 1 de esos eventos para la pantalla
        const cleanTitle = notif.title.trim().toLowerCase();
        const cleanBody = notif.body.trim().toLowerCase();
        const isDuplicate = prev.some(
          (p) =>
            p.id === notif.id ||
            (p.title.trim().toLowerCase() === cleanTitle &&
              p.body.trim().toLowerCase() === cleanBody)
        );

        if (isDuplicate) {
          return prev; // No duplicar en pantalla
        }

        // Chat: 4.5 segundos exactos (en otras pantallas fuera de Taxis & Motos). Otros: 7 segundos
        const durationMs = notif.type === 'chat' ? 4500 : 7 * 1000;
        const maxExpiresAt = Date.now() + durationMs;
        const exposureExpiresAt = notif.exposureExpiresAt
          ? Math.min(notif.exposureExpiresAt, maxExpiresAt)
          : maxExpiresAt;
        return [{ ...notif, exposureExpiresAt }, ...prev];
      });
    });

    const unsubChat = subscribeToChat('todos', (msgs) => {
      setCommunityChatList(msgs);
    });

    const unsubSolicitudes = subscribeToSolicitudesTransporte((list) => {
      setSolicitudesList(list || []);
    });

    const unsubViajesProgramados = subscribeToViajesProgramados((list) => {
      setViajesProgramadosList(list || []);
    });

    return () => {
      clearInterval(expiredEventsCleaner);
      unsubReportes();
      unsubHabs();
      unsubNotif();
      unsubChat();
      unsubSolicitudes();
      unsubViajesProgramados();
    };
  }, []);

  // Detectar cuando el pasajero recibe su código de seguridad y mostrar pop-up de 10s SOLO al prestador asignado
  useEffect(() => {
    const myIds = new Set(
      [currentUser.id, currentUser.uid].filter(Boolean) as string[]
    );
    const myNames = new Set(
      [currentUser.name, currentUser.nombre, driverSession?.driverName]
        .filter(Boolean)
        .map((n) => String(n).trim().toLowerCase())
    );

    const assignedPendingCode = solicitudesList.find((sol) => {
      if (sol.estado !== 'aceptado' && sol.estado !== 'en_camino') return false;
      if (!sol.codigoSeguridad || sol.codigoValidado) return false;
      const matchesId = Boolean(sol.choferId && myIds.has(sol.choferId));
      const matchesName = Boolean(
        isDriverUser &&
          sol.choferNombre &&
          myNames.has(sol.choferNombre.trim().toLowerCase())
      );
      return matchesId || matchesName;
    });

    if (!assignedPendingCode) return;
    if (activeTabRef.current === 'taxi') return;

    const solId = assignedPendingCode.id;
    let alreadyShown = shownDriverCodePopupIdsRef.current.has(solId);
    if (!alreadyShown) {
      try {
        alreadyShown = sessionStorage.getItem(`uppa_shown_code_pop_${solId}`) === '1';
      } catch {}
    }
    if (alreadyShown) return;

    shownDriverCodePopupIdsRef.current.add(solId);
    try {
      sessionStorage.setItem(`uppa_shown_code_pop_${solId}`, '1');
    } catch {}

    playMicroSound('ride_accepted');
    const sharedParticipantsLabel =
      assignedPendingCode.viajeCompartido && assignedPendingCode.viajanteNombre
        ? `${assignedPendingCode.nombrePasajero} + ${assignedPendingCode.viajanteNombre}`
        : assignedPendingCode.nombrePasajero;
    setDriverCodePopup({
      solicitudId: solId,
      pasajeroNombre: sharedParticipantsLabel,
      origen: assignedPendingCode.origen,
      destino: assignedPendingCode.destino,
      solicitud: assignedPendingCode,
      expiresAt: Date.now() + 10000,
    });
  }, [solicitudesList, currentUser.id, currentUser.uid, currentUser.name, currentUser.nombre, driverSession?.driverName, isDriverUser]);

  useEffect(() => {
    if (!driverCodePopup) return;
    const msLeft = Math.max(0, driverCodePopup.expiresAt - Date.now());
    const t = setTimeout(() => {
      setDriverCodePopup(null);
    }, msLeft || 10000);
    return () => clearTimeout(t);
  }, [driverCodePopup]);

  // Escuchar eventos globales de vehículo DESOCUPADO (ventana local, BroadcastChannel y Firestore)
  useEffect(() => {
    const triggerPopup = (driverName: string, vehicleType?: 'auto' | 'moto', ts?: number) => {
      const stamp = typeof ts === 'number' ? ts : Date.now();
      const bucket = Math.floor(stamp / 3000);
      const dedupeKey = `${(driverName || 'chofer').trim().toLowerCase()}_${bucket}`;
      if (shownDesocupadoEventsRef.current.has(dedupeKey)) return;
      shownDesocupadoEventsRef.current.add(dedupeKey);

      playMicroSound('step_progress');
      setDesocupadoMapPopup({
        id: `${dedupeKey}-${stamp}`,
        driverName: driverName || 'Prestador habilitado',
        vehicleType,
        expiresAt: Date.now() + 5000,
      });
    };

    const handleWindowEvent = (ev: Event) => {
      const custom = ev as CustomEvent<{
        choferId?: string;
        choferNombre?: string;
        vehicleType?: 'auto' | 'moto';
        timestamp?: number;
      }>;
      if (custom.detail) {
        triggerPopup(
          custom.detail.choferNombre || 'Prestador habilitado',
          custom.detail.vehicleType,
          custom.detail.timestamp
        );
      }
    };

    window.addEventListener('uppa-vehiculo-desocupado', handleWindowEvent);
    return () => {
      window.removeEventListener('uppa-vehiculo-desocupado', handleWindowEvent);
    };
  }, []);

  useEffect(() => {
    const now = Date.now();
    habilitacionesList.forEach((h) => {
      if (
        h.estado === 'activo' &&
        typeof h.ultimoDesocupadoAt === 'number' &&
        now - h.ultimoDesocupadoAt < 12000 &&
        h.ultimoDesocupadoAt <= now + 5000
      ) {
        const bucket = Math.floor(h.ultimoDesocupadoAt / 3000);
        const dedupeKey = `${h.driverName.trim().toLowerCase()}_${bucket}`;
        if (!shownDesocupadoEventsRef.current.has(dedupeKey)) {
          shownDesocupadoEventsRef.current.add(dedupeKey);
          playMicroSound('step_progress');
          setDesocupadoMapPopup({
            id: `${dedupeKey}-${h.ultimoDesocupadoAt}`,
            driverName: h.driverName,
            vehicleType: h.vehicleType,
            expiresAt: Date.now() + 5000,
          });
        }
      }
    });
  }, [habilitacionesList]);

  useEffect(() => {
    if (!desocupadoMapPopup) return;
    const msLeft = Math.max(0, desocupadoMapPopup.expiresAt - Date.now());
    const t = setTimeout(() => {
      setDesocupadoMapPopup(null);
    }, msLeft || 5000);
    return () => clearTimeout(t);
  }, [desocupadoMapPopup]);

  const watchIdRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3000);
  };
  showToastRef.current = showToast;

  const latestCommunityMessage = communityChatList.length > 0 ? communityChatList[communityChatList.length - 1] : null;

  // Auto-ocultar el contenedor flotante del chat tras 4.5 segundos (solo visible fuera de Chat y Taxis & Motos)
  useEffect(() => {
    if (!latestCommunityMessage?.id) return;
    if (activeTab === 'chat') {
      if (dismissedChatMsgId !== latestCommunityMessage.id) {
        setDismissedChatMsgId(latestCommunityMessage.id);
      }
      return;
    }
    if (latestCommunityMessage.id === dismissedChatMsgId) return;

    const msgId = latestCommunityMessage.id;
    const hideChatTimer = setTimeout(() => {
      setDismissedChatMsgId(msgId);
    }, 4500);

    return () => clearTimeout(hideChatTimer);
  }, [latestCommunityMessage?.id, dismissedChatMsgId, activeTab]);

  const sentiment = useMemo(
    () =>
      computeLineSentiment(
        communityChatList.map((m) => ({
          id: m.id,
          channel: 'general',
          userId: m.usuarioId,
          userName: m.nombreUsuario,
          content: m.texto,
          timestamp: '',
          sentiment: 'neutral',
        })),
        events
      ),
    [communityChatList, events]
  );

  // Avance determinista de colectivos sobre el trazado exacto de su línea (sin desvíos aleatorios)
  const routeMetricsCacheRef = useRef<Map<string, RoutePolylineMetrics>>(new Map());
  const busAnimStartMsRef = useRef<number>(Date.now());
  useEffect(() => {
    if (activeTab !== 'map') return;
    const cache = routeMetricsCacheRef.current;
    const getMetrics = (routeId: string) => {
      const existing = cache.get(routeId);
      if (existing) return existing;
      const route = routes.find((r) => r.id === routeId);
      if (!route || route.coordinates.length < 2) return null;
      const built = buildRoutePolylineMetrics(route.coordinates, route.stops);
      cache.set(routeId, built);
      return built;
    };

    const tick = () => {
      const elapsedSec = (Date.now() - busAnimStartMsRef.current) / 1000;
      setLiveBuses((prev) =>
        prev.map((bus, idx) => {
          const metrics = getMetrics(bus.routeId);
          if (!metrics) return bus;
          const sampled = sampleAnimatedBusState(
            {
              id: bus.id,
              routeId: bus.routeId,
              routeLabel: bus.routeId,
              routeCode: bus.internalNumber,
              internalNumber: bus.internalNumber,
              color: '#06b6d4',
              glowColor: '#22d3ee',
              startFraction: ((idx * 0.29) + 0.14) % 0.92,
              startDirection: idx % 2 === 0 ? 1 : -1,
              speedKmH: bus.speedKmH,
              coords: metrics.coords,
              stops: [],
            },
            metrics,
            elapsedSec
          );
          return {
            ...bus,
            lat: sampled.lat,
            lng: sampled.lng,
            heading: sampled.headingDeg,
            nextStopName: sampled.nextStopName || bus.nextStopName,
            etaMinutes: sampled.etaMinutes,
          };
        })
      );
    };

    tick();
    const interval = setInterval(tick, 3500);
    return () => clearInterval(interval);
  }, [activeTab, routes]);

  const lastReverseGeocodeRef = useRef<{
    lat: number;
    lng: number;
    address: string;
    at: number;
  } | null>(null);

  const userLocationLatestRef = useRef<UserLocation | null>(userLocation);
  userLocationLatestRef.current = userLocation;

  const applyTacticalCoordsFix = useCallback(
    async (fix: {
      latitude: number;
      longitude: number;
      accuracy?: number | null;
      speed?: number | null;
      heading?: number | null;
      timestamp?: number;
    }) => {
      const { latitude, longitude, accuracy, speed, heading } = fix;
      const now = fix.timestamp || Date.now();
      const normalizedAccuracy =
        accuracy && Number.isFinite(accuracy) && accuracy > 0 ? Math.round(accuracy) : 15;

      // Compuerta táctica ±50m: no permitir que lecturas imprecisas (> 50m) degraden un bloqueo ≤ 50m activo
      if (
        !shouldAcceptTacticalGpsUpdate(userLocationLatestRef.current, {
          lat: latitude,
          lng: longitude,
          accuracy: normalizedAccuracy,
          timestamp: now,
        })
      ) {
        return;
      }

      recordGpsSample({
        latitude,
        longitude,
        speed,
        heading,
        accuracy: normalizedAccuracy,
        timestamp: now,
      });
      const headingCalc = calculateRealBusHeading();
      const resolvedHeading =
        heading != null && Number.isFinite(heading) && heading >= 0
          ? Math.round(((heading % 360) + 360) % 360)
          : headingCalc.headingDeg;

      const cachedGeo = lastReverseGeocodeRef.current;
      const movedMeters = cachedGeo
        ? getDistanceMeters(cachedGeo.lat, cachedGeo.lng, latitude, longitude)
        : Infinity;
      const needsGeocode =
        !cachedGeo ||
        isFallbackZoneAddress(cachedGeo.address) ||
        movedMeters >= GPS_TARGET_ACCURACY_METERS ||
        now - cachedGeo.at > 25000;

      const nextLoc: UserLocation = {
        lat: latitude,
        lng: longitude,
        accuracy: normalizedAccuracy,
        speed: speed ?? userLocationLatestRef.current?.speed ?? 0,
        heading: resolvedHeading ?? userLocationLatestRef.current?.heading ?? 0,
        address: cachedGeo?.address || userLocationLatestRef.current?.address,
        timestamp: now,
        isSimulated: false,
      };
      userLocationLatestRef.current = nextLoc;
      setUserLocation(nextLoc);

      if (needsGeocode) {
        try {
          const address = await reverseGeocode(latitude, longitude);
          lastReverseGeocodeRef.current = {
            lat: latitude,
            lng: longitude,
            address,
            at: Date.now(),
          };
          setUserLocation((prev) =>
            prev
              ? {
                  ...prev,
                  address,
                }
              : prev
          );
        } catch {}
      }
    },
    []
  );

  const applyFreshGpsFix = useCallback(
    async (pos: GeolocationPosition) => {
      await applyTacticalCoordsFix({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed,
        heading: pos.coords.heading,
        timestamp: pos.timestamp || Date.now(),
      });
    },
    [applyTacticalCoordsFix]
  );

  // Auto-activar GPS del dispositivo con calibración táctica ±50m al iniciar sesión
  const prevLoggedInRef = useRef<boolean>(false);
  const lastGpsLoginUserIdRef = useRef<string | null>(null);

  const activateDeviceGpsOnLogin = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setIsLocationModalOpen(true);
      return;
    }

    const onSuccess = async (pos: GeolocationPosition) => {
      await applyFreshGpsFix(pos);
      setIsLocationModalOpen(false);
      const acc = Math.round(pos.coords.accuracy || 15);
      if (isWithinTacticalGpsMargin(acc)) {
        showToast(`📡 GPS táctico activo (±${acc}m · dentro de margen ±50m)`);
        return;
      }
      // Si la primera lectura supera 50m, ejecutar ráfaga silenciosa para afinar a ≤ 50m sin bloquear la app
      try {
        const refined = await captureMostPreciseGpsReading({
          fallbackLat: pos.coords.latitude,
          fallbackLng: pos.coords.longitude,
          fallbackAccuracy: acc,
          fallbackSpeedMps: pos.coords.speed ?? null,
          fallbackHeadingDeg: pos.coords.heading ?? null,
          maxDurationMs: 4500,
          targetSamples: 5,
        });
        if (refined.usedRealGps) {
          await applyTacticalCoordsFix({
            latitude: refined.lat,
            longitude: refined.lng,
            accuracy: refined.accuracyMeters,
            speed: refined.rawSpeedMps,
            heading: refined.headingDeg,
            timestamp: Date.now(),
          });
        }
        showToast(
          refined.withinTacticalMargin
            ? `📡 GPS táctico fijado (±${refined.accuracyMeters}m · ≤ 50m)`
            : `📡 GPS activo (±${refined.accuracyMeters}m)`
        );
      } catch {
        showToast('📡 GPS del dispositivo activado automáticamente');
      }
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        // Si el permiso fue denegado explícitamente (code 1), abrir modal de permisos
        if (err?.code === 1) {
          setIsLocationModalOpen(true);
          return;
        }
        // En móviles, si alta precisión venció o no tuvo señal satelital inmediata, intentar A-GPS estándar
        navigator.geolocation.getCurrentPosition(
          onSuccess,
          () => {
            if (!userLocationLatestRef.current || userLocationLatestRef.current.isSimulated) {
              setIsLocationModalOpen(true);
            }
          },
          {
            enableHighAccuracy: false,
            maximumAge: 60000,
            timeout: 10000,
          }
        );
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 10000,
      }
    );
  }, [applyFreshGpsFix, applyTacticalCoordsFix]);

  useEffect(() => {
    const wasLoggedIn = prevLoggedInRef.current;
    prevLoggedInRef.current = isLoggedIn;

    if (!isLoggedIn) {
      lastGpsLoginUserIdRef.current = null;
      return;
    }

    const activeUid = currentUser.id || currentUser.uid || 'usr';
    if (!wasLoggedIn || lastGpsLoginUserIdRef.current !== activeUid) {
      lastGpsLoginUserIdRef.current = activeUid;
      activateDeviceGpsOnLogin();
    }
  }, [isLoggedIn, currentUser.id, currentUser.uid, activateDeviceGpsOnLogin]);

  // Continuous GPS Watcher + Mobile A-GPS Warmup + Background Visibility Sync (Speed & Heading)
  useEffect(() => {
    if (!('geolocation' in navigator)) return;

    const highAccWatchOpts: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: 4000,
      timeout: 15000,
    };
    const highAccPollOpts: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: 4000,
      timeout: 10000,
    };
    const standardFallbackOpts: PositionOptions = {
      enableHighAccuracy: false,
      maximumAge: 45000,
      timeout: 10000,
    };

    const requestWithFallback = () => {
      navigator.geolocation.getCurrentPosition(
        applyFreshGpsFix,
        (err) => {
          if (err?.code !== 1) {
            navigator.geolocation.getCurrentPosition(
              applyFreshGpsFix,
              () => {},
              standardFallbackOpts
            );
          }
        },
        highAccPollOpts
      );
    };

    // Arranque inmediato en teléfonos: pedir A-GPS rápido si todavía no hay ubicación real y en paralelo iniciar watch de alta precisión
    if (!userLocationLatestRef.current || userLocationLatestRef.current.isSimulated) {
      navigator.geolocation.getCurrentPosition(applyFreshGpsFix, () => {}, standardFallbackOpts);
    }
    requestWithFallback();

    watchIdRef.current = navigator.geolocation.watchPosition(
      applyFreshGpsFix,
      (err) => {
        if (err?.code !== 1 && (!userLocationLatestRef.current || userLocationLatestRef.current.isSimulated)) {
          navigator.geolocation.getCurrentPosition(applyFreshGpsFix, () => {}, standardFallbackOpts);
        }
      },
      highAccWatchOpts
    );

    const pollIntervalMs = Math.max(8000, GPS_UPDATE_INTERVAL_MS * 2);
    const gpsPollInterval = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        requestWithFallback();
      }
    }, pollIntervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWithFallback();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(gpsPollInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [applyFreshGpsFix]);

  // Sync Driver GPS to Marketplace with activation code and countdown timer
  useEffect(() => {
    if (isPrestandoServicioTaxi && isDriverOnline) {
      const activeId = driverSession?.driverId || currentUser.uid || currentUser.id;
      const activeName = driverSession?.driverName || currentUser.name;
      const activeService: PrestadorServiceType = resolvedDriverServiceType;
      const activeType: 'auto' | 'moto' =
        activeService === 'moto' || activeService === 'delivery' ? 'moto' : 'auto';
      const activeModel =
        driverSession?.vehicleModel ||
        userHabilitacionRecord?.vehicleModel ||
        (activeService === 'flete'
          ? driverSession?.tipoVehiculoFlete || 'Flete en Línea'
          : activeService === 'delivery'
          ? 'Delivery en Línea'
          : activeType === 'moto'
          ? 'Moto Taxi en Línea'
          : 'Auto Taxi en Línea');
      const activeWhatsapp =
        driverSession?.whatsapp ||
        (currentUser.phone ? currentUser.phone.replace(/\D/g, '') : '5493487552190');
      const activeEndsAt = driverSession?.endsAt || Date.now() + 12 * 3600 * 1000;
      const activeHours = driverSession?.hoursPaid || 12;
      const activeLat = userLocation ? userLocation.lat : -34.1914;
      const activeLng = userLocation ? userLocation.lng : -58.9447;
      const activeZone = userLocation?.address || driverSession?.zone || 'Zárate ↔ Campana';
      const activeCiudad =
        driverSession?.ciudad ||
        userHabilitacionRecord?.ciudad ||
        resolvePassengerCity(userLocation) ||
        '';

      setTaxis((prev) => {
        const existingIdx = prev.findIndex(
          (t) => t.userId === activeId || (driverSession && t.activationCode === driverSession.activationCode)
        );
        const fleteFields =
          activeService === 'flete'
            ? {
                esFlete: true,
                tipoVehiculoFlete:
                  driverSession?.tipoVehiculoFlete || userHabilitacionRecord?.tipoVehiculoFlete,
                tiposCargaFlete:
                  driverSession?.tiposCargaFlete || userHabilitacionRecord?.tiposCargaFlete,
                serviciosAdicionalesFlete:
                  driverSession?.serviciosAdicionalesFlete ||
                  userHabilitacionRecord?.serviciosAdicionalesFlete,
              }
            : { esFlete: false };
        const deliveryFields = { bolsoDelivery: activeService === 'delivery' };

        if (existingIdx >= 0) {
          const copy = [...prev];
          copy[existingIdx] = {
            ...copy[existingIdx],
            driverName: activeName,
            vehicleType: activeType,
            serviceType: activeService,
            ...fleteFields,
            ...deliveryFields,
            vehicleModel: activeModel,
            whatsapp: activeWhatsapp,
            lat: activeLat,
            lng: activeLng,
            ciudad: copy[existingIdx].ciudad || activeCiudad,
            zone: activeZone,
            endsAt: activeEndsAt,
            status: 'active',
            activationCode: driverSession?.activationCode,
            isOnline: isDriverOnline,
            disponibilidad: driverDisponibilidad,
          };
          return copy;
        } else {
          const newListing: TaxiListing = {
            id: activeId,
            userId: activeId,
            driverName: activeName,
            vehicleType: activeType,
            serviceType: activeService,
            ...fleteFields,
            ...deliveryFields,
            vehicleModel: activeModel,
            whatsapp: activeWhatsapp,
            ciudad: activeCiudad,
            zone: activeZone,
            lat: activeLat,
            lng: activeLng,
            hoursPaid: activeHours,
            startsAt: driverSession?.startsAt || Date.now(),
            endsAt: activeEndsAt,
            status: 'active',
            rating: typeof userHabilitacionRecord?.rating === 'number' ? userHabilitacionRecord.rating : 0,
            completedRides: (userHabilitacionRecord as any)?.completedRides || 0,
            activationCode: driverSession?.activationCode,
            isOnline: isDriverOnline,
            disponibilidad: driverDisponibilidad,
          };
          return [newListing, ...prev];
        }
      });
    }
  }, [userLocation, currentUser, driverSession, isDriverOnline, driverDisponibilidad, userHabilitacionRecord, isPrestandoServicioTaxi, resolvedDriverServiceType]);

  const handleLocationGranted = (loc: UserLocation) => {
    setUserLocation(loc);
    setIsLocationModalOpen(false);

    if (loc.address) {
      setCurrentUser((prev) => ({ ...prev, barrio: loc.address }));
    }
    showToast(`GPS Activo: ${loc.address}`);
  };

  const handleConfirmEvent = (eventId: string) => {
    setEvents((prev) =>
      prev.map((ev) => {
        if (ev.id === eventId) {
          const alreadyConfirmed = ev.confirmedByUserIds.includes(currentUser.id);
          const newIds = alreadyConfirmed
            ? ev.confirmedByUserIds.filter((id) => id !== currentUser.id)
            : [...ev.confirmedByUserIds, currentUser.id];
          return {
            ...ev,
            confirmations: alreadyConfirmed ? ev.confirmations - 1 : ev.confirmations + 1,
            confirmedByUserIds: newIds,
          };
        }
        return ev;
      })
    );
    showToast('+1 Confirmado');
  };

  const handleReportFalseEvent = (eventId: string) => {
    clearSelectedEventAutoClose();
    setEvents((prev) => prev.filter((ev) => ev.id !== eventId));
    setSelectedEvent(null);
    showToast('Reporte ocultado');
  };

  const [resolvedEventStreets, setResolvedEventStreets] = useState<Record<string, string>>({});
  const resolvingEventStreetsRef = useRef<Set<string>>(new Set());

  // Determinar automáticamente en segundo plano la dirección exacta de cada evento mediante geocodificación inversa
  useEffect(() => {
    let cancelled = false;
    events.forEach((ev) => {
      const hasValidExisting = Boolean(ev.streetAddress && !isFallbackZoneAddress(ev.streetAddress));
      const hasValidResolved = Boolean(
        resolvedEventStreets[ev.id] && !isFallbackZoneAddress(resolvedEventStreets[ev.id])
      );
      if (hasValidExisting || hasValidResolved || resolvingEventStreetsRef.current.has(ev.id)) {
        return;
      }
      const cached = getCachedStreetName(ev.lat, ev.lng);
      if (cached && !isFallbackZoneAddress(cached)) {
        setResolvedEventStreets((prev) => (prev[ev.id] === cached ? prev : { ...prev, [ev.id]: cached }));
        return;
      }
      resolvingEventStreetsRef.current.add(ev.id);
      reverseGeocode(ev.lat, ev.lng)
        .then((street) => {
          if (cancelled || !street) return;
          if (!isCoordinateAddress(street)) {
            setResolvedEventStreets((prev) => (prev[ev.id] === street ? prev : { ...prev, [ev.id]: street }));
          }
        })
        .catch(() => {})
        .finally(() => {
          resolvingEventStreetsRef.current.delete(ev.id);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [events, resolvedEventStreets]);

  const eventsWithStreet = useMemo(() => {
    return events.map((ev) => {
      const resolved =
        (resolvedEventStreets[ev.id] && !isCoordinateAddress(resolvedEventStreets[ev.id])
          ? resolvedEventStreets[ev.id]
          : undefined) ||
        getCachedStreetName(ev.lat, ev.lng) ||
        (ev.streetAddress && !isCoordinateAddress(ev.streetAddress) ? ev.streetAddress : undefined);
      return resolved && resolved !== ev.streetAddress ? { ...ev, streetAddress: resolved } : ev;
    });
  }, [events, resolvedEventStreets]);

  const busLocationEvents = useMemo(
    () => eventsWithStreet.filter((e) => e.type === 'bus_location'),
    [eventsWithStreet]
  );

  const selectedEventWithStreet = useMemo(() => {
    if (!selectedEvent) return null;
    const matched = eventsWithStreet.find((e) => e.id === selectedEvent.id);
    if (matched) return matched;
    const street =
      resolvedEventStreets[selectedEvent.id] ||
      getCachedStreetName(selectedEvent.lat, selectedEvent.lng) ||
      (selectedEvent.streetAddress && !isCoordinateAddress(selectedEvent.streetAddress)
        ? selectedEvent.streetAddress
        : undefined);
    return street ? { ...selectedEvent, streetAddress: street } : selectedEvent;
  }, [selectedEvent, eventsWithStreet, resolvedEventStreets]);

  const handleCreateEvent = async (
    newEventData: Omit<MapEvent, 'id' | 'confirmations' | 'confirmedByUserIds' | 'reportedAt'>
  ) => {
    const now = Date.now();
    const isNearUserLoc =
      Boolean(userLocation?.address) &&
      !isFallbackZoneAddress(userLocation?.address) &&
      getDistanceMeters(userLocation!.lat, userLocation!.lng, newEventData.lat, newEventData.lng) <= GPS_TARGET_ACCURACY_METERS;
    const quickStreetCandidate =
      (newEventData.streetAddress && !isFallbackZoneAddress(newEventData.streetAddress)
        ? newEventData.streetAddress
        : undefined) ||
      getCachedStreetName(newEventData.lat, newEventData.lng) ||
      (isNearUserLoc ? userLocation?.address : undefined);

    const createdAtMs = newEventData.createdAtMs || now;
    const created: MapEvent = {
      ...newEventData,
      id: `live-ev-${now}`,
      confirmations: 1,
      confirmedByUserIds: [currentUser.id],
      reportedAt: 'Recién',
      createdAtMs,
      expiresAtMs: computeEventExpiresAtMs(newEventData.type, createdAtMs, newEventData.expiresAtMs),
      streetAddress: quickStreetCandidate,
    };
    const isCreatedRotondaVote =
      isColectoraMapEvent(created) &&
      /rotonda|macdonald|mcdonald|colectora/i.test(`${created.title || ''} ${created.description || ''}`);
    const createdUserKey = String(created.reportedByUserId || created.reportedBy || '').toLowerCase().trim();
    setEvents((prev) => {
      const nextBase = isCreatedRotondaVote && createdUserKey
        ? prev.filter((ev) => {
            const evIsRotonda =
              isColectoraMapEvent(ev) &&
              /rotonda|macdonald|mcdonald|colectora/i.test(`${ev.title || ''} ${ev.description || ''}`);
            const evUserKey = String(ev.reportedByUserId || ev.reportedBy || '').toLowerCase().trim();
            return !(evIsRotonda && evUserKey === createdUserKey);
          })
        : prev;
      return [created, ...nextBase];
    });
    if (newEventData.type === 'bus_location') {
      openAutoDismissEvent(created);
    }
    setActiveTab('map');

    const isZl = isZarateLujanEvent(newEventData);
    const isZe = !isZl && isZarateEscobarEvent(newEventData);
    const is194 = !isZl && !isZe && isLinea194Event(newEventData);
    const is204 = !isZl && !isZe && !is194 && isLinea204Event(newEventData);
    const isLz = !isZl && !isZe && !is194 && !is204 && isLimaZarateEvent(newEventData);
    const resolvedCorridor: CorridorId = isZl
      ? 'zarate-lujan'
      : isZe
      ? 'zarate-escobar'
      : is194
      ? 'linea-194'
      : is204
      ? 'linea-204'
      : isLz
      ? 'lima-zarate'
      : 'zarate-campana';
    const resolvedDir: BusDirection =
      newEventData.direction === 'hacia_zarate'
        ? 'hacia_zarate'
        : isZl
        ? 'hacia_lujan'
        : isZe
        ? 'hacia_escobar'
        : is194
        ? 'hacia_once'
        : is204
        ? 'hacia_escobar_204'
        : isLz
        ? 'hacia_lima'
        : 'hacia_malvinas';

    if (newEventData.type === 'bus_location') {
      const dirText = isZl
        ? resolvedDir === 'hacia_zarate'
          ? 'De Luján hacia Zárate'
          : 'De Zárate hacia Luján'
        : isZe
        ? resolvedDir === 'hacia_zarate'
          ? 'De Escobar hacia Zárate'
          : 'De Zárate hacia Escobar'
        : is194
        ? resolvedDir === 'hacia_zarate'
          ? 'De Once hacia Zárate'
          : 'De Zárate hacia Once'
        : is204
        ? resolvedDir === 'hacia_zarate'
          ? 'Línea 204 · De Escobar hacia Zárate'
          : 'Línea 204 · De Zárate hacia Escobar'
        : isLz
        ? resolvedDir === 'hacia_zarate'
          ? 'De Lima hacia Zárate'
          : 'De Zárate hacia Lima'
        : resolvedDir === 'hacia_zarate'
        ? 'De Campana hacia Zárate'
        : 'De Zárate hacia Malvinas';
      const speedText = newEventData.velocidadKmH ? ` · ${newEventData.velocidadKmH} km/h` : '';
      showToast(`📍 Ubicación de colectivo ahora (${dirText}${speedText}) registrada`);
    } else {
      const ttlLabel = getEventExposureLabel(newEventData.type);
      showToast(
        ttlLabel
          ? `✅ ${created.title} fijado en el Mapa, Rotonda y Chat (${ttlLabel})`
          : `✅ ${created.title} fijado en el Mapa, Rotonda y Chat`
      );
    }

    const firestoreType: ReporteFirestore['tipo'] =
      newEventData.type === 'bus_location'
        ? 'ubicacion_colectivo'
        : newEventData.type === 'accident'
        ? 'accidente'
        : newEventData.type === 'late'
        ? 'demora'
        : newEventData.type === 'traffic'
        ? 'congestion'
        : newEventData.type === 'control'
        ? 'control'
        : newEventData.type === 'inundacion'
        ? 'inundacion'
        : newEventData.type === 'corte'
        ? 'corte'
        : newEventData.type === 'breakdown'
        ? 'desperfecto'
        : newEventData.type === 'missed'
        ? 'no_paro'
        : newEventData.type === 'moving'
        ? 'servicio_normal'
        : 'alerta';

    // Guardar en Firebase Firestore inmediatamente para distribuir en vivo al mapa de todos los pasajeros
    const firestoreReportPromise = crearReporte({
      usuarioId: currentUser.id || 'usr-anon',
      nombreUsuario: currentUser.name || 'Vecino UPPA',
      tipo: firestoreType,
      descripcion: newEventData.description || newEventData.title,
      ubicacion: { lat: newEventData.lat, lng: newEventData.lng },
      calle: quickStreetCandidate,
      ruta: isZl
        ? 'zarate-lujan'
        : isZe
        ? 'zarate-escobar'
        : is194
        ? 'linea-194'
        : is204
        ? 'linea-204'
        : isLz
        ? 'lima-zarate'
        : newEventData.routeId === 'route-vigalondo-mcdonalds'
        ? 'vigalondo-mcdonalds'
        : 'campana-zarate',
      sentido: resolvedDir,
      velocidadKmH: newEventData.velocidadKmH,
      rumboGrados: newEventData.rumboGrados,
      rumboCardinal: newEventData.rumboCardinal,
      precisionMetros: newEventData.precisionMetros,
      lecturasGps: newEventData.lecturasGps,
      expiresAtMs: created.expiresAtMs,
    }).catch((err) => {
      console.warn('Firestore report write notice:', err);
      return null;
    });

    // Obtener la dirección exacta mediante geocodificación inversa (Nominatim / Photon) en paralelo y actualizar Firestore + UI
    let resolvedStreet = quickStreetCandidate;
    if (!resolvedStreet || isFallbackZoneAddress(resolvedStreet)) {
      try {
        resolvedStreet = await reverseGeocode(newEventData.lat, newEventData.lng);
      } catch {
        resolvedStreet = `${newEventData.lat.toFixed(4)}, ${newEventData.lng.toFixed(4)}`;
      }
    }

    if (resolvedStreet && !isCoordinateAddress(resolvedStreet)) {
      setResolvedEventStreets((prev) => ({ ...prev, [created.id]: resolvedStreet! }));
      setEvents((prev) =>
        prev.map((ev) => (ev.id === created.id ? { ...ev, streetAddress: resolvedStreet } : ev))
      );
      setSelectedEvent((prev) =>
        prev && prev.id === created.id ? { ...prev, streetAddress: resolvedStreet } : prev
      );
      firestoreReportPromise.then((savedReport) => {
        if (savedReport?.id && resolvedStreet) {
          actualizarCalleReporte(savedReport.id, resolvedStreet);
        }
      });
    }

    // Publicar automáticamente el evento en el chat comunitario con la dirección exacta obtenida por geocodificación inversa
    const streetChatPart = resolvedStreet
      ? ` · 📍 Dirección: ${resolvedStreet}`
      : ` · 📍 Coordenadas: ${newEventData.lat.toFixed(5)}, ${newEventData.lng.toFixed(5)}`;
    const descChatPart =
      created.description && created.description !== created.title ? `: ${created.description}` : '';
    const busDirChatLabel = isZl
      ? resolvedDir === 'hacia_zarate'
        ? '➡️ De Luján hacia Zárate'
        : '⬅️ De Zárate hacia Luján'
      : isZe
      ? resolvedDir === 'hacia_zarate'
        ? '➡️ De Escobar hacia Zárate'
        : '⬅️ De Zárate hacia Escobar'
      : is194
      ? resolvedDir === 'hacia_zarate'
        ? '➡️ De Once hacia Zárate'
        : '⬅️ De Zárate hacia Once'
      : is204
      ? resolvedDir === 'hacia_zarate'
        ? '➡️ Línea 204 · De Escobar hacia Zárate'
        : '⬅️ Línea 204 · De Zárate hacia Escobar'
      : isLz
      ? resolvedDir === 'hacia_zarate'
        ? '➡️ De Lima hacia Zárate'
        : '⬅️ De Zárate hacia Lima'
      : resolvedDir === 'hacia_zarate'
      ? '➡️ De Campana hacia Zárate'
      : '⬅️ De Zárate hacia Malvinas';
    const isColectoraCreated = isColectoraMapEvent(created);
    const corridorChatTag = isColectoraCreated
      ? ' [Rotonda Macdonald]'
      : isZl
      ? ' [Zárate ↔ Luján]'
      : isZe
      ? ' [Zárate ↔ Escobar]'
      : is194
      ? ' [Línea 194 · Zárate ↔ Once]'
      : is204
      ? ' [Línea 204 · Zárate ↔ Escobar]'
      : isLz
      ? ' [Lima ↔ Zárate]'
      : '';
    const eventChatText =
      newEventData.type === 'bus_location'
        ? `📍 [UBICACIÓN COLECTIVO AHORA]${corridorChatTag} Colectivo reportado por ${currentUser.name}: ${busDirChatLabel}${streetChatPart}${newEventData.velocidadKmH ? ` · Velocidad: ${newEventData.velocidadKmH} km/h` : ''}. Visible en el mapa.`
        : `📢 [EVENTO EN VIVO]${corridorChatTag} ${created.title}${descChatPart}${streetChatPart}. Reportado por ${currentUser.name}. Actualiza Rotonda, Chat y banners de Líneas 228, 194, 204 y Lima–Zárate.`;

    const targetChatRoom = isZl
      ? 'zarate-lujan'
      : isZe
      ? 'zarate-escobar'
      : is194
      ? 'linea-194'
      : is204
      ? 'linea-204'
      : isLz
      ? 'lima-zarate'
      : resolvedDir === 'hacia_zarate'
      ? 'campana-zarate'
      : 'zarate-campana';

    enviarMensajeChat(targetChatRoom, {
      usuarioId: currentUser.id || 'sistema-alertas',
      nombreUsuario: currentUser.name || 'Vecino UPPA',
      texto: eventChatText,
      rol: currentUser.role || 'pasajero',
      avatarUrl: currentUser.avatarUrl,
    }).catch((err) => console.warn('Chat auto-event broadcast notice:', err));

    const chatNoticeMsg: ChatMessage = {
      id: `msg-ev-${now}`,
      channel: 'general',
      userId: currentUser.id || 'usr-auto',
      userName: currentUser.name || 'Alerta Comunitaria',
      content: eventChatText,
      timestamp: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      sentiment: 'neutral',
      mapEventId: created.id,
    };
    setMessages((prev) => [...prev, chatNoticeMsg]);
  };

  // Prestadores de Servicio Habilitados por el Administrador UPPA (Tiempo Real)
  // Solo se visualizan los prestadores cuya habilitación fue aprobada por el Administrador
  // y que están dentro de su tiempo abonado (endsAt > now).
  const marketplaceTaxis = useMemo(() => {
    const now = Date.now();
    const result: TaxiListing[] = [];
    const seen = new Set<string>();

    const resolveTaxiDisponibilidad = (
      keys: (string | undefined)[],
      fallback?: DriverDisponibilidadEstado,
      driverName?: string,
      driverId?: string,
      habId?: string,
      habIsOnline?: boolean
    ): DriverDisponibilidadEstado => {
      const cleanName = (driverName || '').trim().toLowerCase();
      const hasActiveRide = solicitudesList.some((s) => {
        if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
        const solName = (s.choferNombre || '').trim().toLowerCase();
        return Boolean(
          (s.choferId && (s.choferId === driverId || s.choferId === habId)) ||
            (cleanName && solName && solName === cleanName)
        );
      });
      if (hasActiveRide) return 'ocupado';

      for (const rawKey of keys) {
        if (!rawKey) continue;
        const val =
          driversDisponibilidadMap[rawKey] ||
          driversDisponibilidadMap[rawKey.trim().toLowerCase()];
        if (val) return val;
      }
      if (habIsOnline === false || fallback === 'en_pausa') return 'en_pausa';
      return fallback || 'desocupado';
    };

    // 1. Prestadores habilitados por el Administrador en 'habilitaciones'
    habilitacionesList.forEach((hab, idx) => {
      const isActivo = hab.estado === 'activo';
      const isApprovedByAdmin = Boolean(hab.activadoConClaveAdmin || hab.habilitadoPor);
      const isWithinTime = (hab.endsAt || 0) > now;

      if (isActivo && isApprovedByAdmin && isWithinTime) {
        const keyName = hab.driverName.trim().toLowerCase();
        seen.add(keyName);
        if (hab.whatsapp) seen.add(hab.whatsapp.replace(/\D/g, ''));
        if (hab.activationCode) seen.add(hab.activationCode.toUpperCase());

        const isViewerThisDriver = Boolean(
          (currentUser.id && hab.driverId === currentUser.id) ||
          (currentUser.uid && hab.driverId === currentUser.uid) ||
          (currentUser.name &&
            hab.driverName &&
            hab.driverName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
        );
        const detLat = -34.175 + ((idx % 7) - 3) * 0.0055;
        const detLng = -58.965 + ((idx % 5) - 2) * 0.0055;
        const liveLat =
          isViewerThisDriver && userLocation
            ? userLocation.lat
            : typeof hab.lat === 'number' && Number.isFinite(hab.lat)
            ? hab.lat
            : detLat;
        const liveLng =
          isViewerThisDriver && userLocation
            ? userLocation.lng
            : typeof hab.lng === 'number' && Number.isFinite(hab.lng)
            ? hab.lng
            : detLng;

        const effectiveDisp = resolveTaxiDisponibilidad(
          [hab.id, hab.driverId, hab.driverName, hab.whatsapp],
          hab.disponibilidad,
          hab.driverName,
          hab.driverId,
          hab.id,
          hab.isOnline
        );

        const avgStats = computeDriverAverageRating(allCalificacionesList, {
          id: hab.id,
          driverId: hab.driverId,
          driverName: hab.driverName,
        });

        result.push({
          id: hab.id,
          userId: hab.driverId || hab.id,
          driverName: hab.driverName,
          vehicleType: hab.vehicleType,
          vehicleModel: hab.vehicleModel,
          patente: hab.patente || '',
          empresaAseguradora: hab.empresaAseguradora || '',
          numeroPoliza: hab.numeroPoliza || '',
          whatsapp: hab.whatsapp,
          sosTelefono: hab.sosTelefono,
          ciudad: hab.ciudad || '',
          zone: hab.zone || 'Zárate ↔ Campana',
          lat: liveLat,
          lng: liveLng,
          hoursPaid: hab.horas || 12,
          startsAt: hab.startsAt || now,
          endsAt: hab.endsAt || now + 12 * 3600 * 1000,
          status: 'active',
          rating: avgStats.count > 0 ? avgStats.average : typeof hab.rating === 'number' ? hab.rating : 0,
          ratingCount: avgStats.count,
          completedRides: (hab as any).completedRides || (hab as any).viajesRealizados || 0,
          indiceSeguridad: hab.indiceSeguridad,
          activationCode: hab.activationCode,
          isOnline: effectiveDisp !== 'en_pausa',
          disponibilidad: effectiveDisp,
          asientos: hab.asientos,
          aireAcondicionado: hab.aireAcondicionado,
          baul: hab.baul,
          aceptaMascotas: hab.aceptaMascotas,
          cascoExtra: hab.cascoExtra,
          bolsoDelivery: hab.bolsoDelivery,
          ...(hab.serviceType ? { serviceType: hab.serviceType } : {}),
          ...(hab.esFlete ? { esFlete: true } : {}),
          ...(hab.tipoVehiculoFlete ? { tipoVehiculoFlete: hab.tipoVehiculoFlete } : {}),
          ...(hab.tiposCargaFlete ? { tiposCargaFlete: hab.tiposCargaFlete } : {}),
          ...(hab.serviciosAdicionalesFlete
            ? { serviciosAdicionalesFlete: hab.serviciosAdicionalesFlete }
            : {}),
        });
      }
    });

    // 2. Si el conductor actual tiene sesión activa habilitada con código y tiempo vigente
    if (driverSession && driverSession.endsAt > now) {
      const sName = (driverSession.driverName || currentUser.name || '').trim().toLowerCase();
      if (!seen.has(sName)) {
        seen.add(sName);
        const sessionDisp = resolveTaxiDisponibilidad(
          [
            driverSession.driverId,
            driverSession.driverName,
            driverSession.whatsapp,
            currentUser.id,
            currentUser.uid,
            currentUser.name,
            currentUser.phone,
          ],
          'desocupado',
          driverSession.driverName || currentUser.name,
          driverSession.driverId || currentUser.id
        );
        const sessionAvgStats = computeDriverAverageRating(allCalificacionesList, {
          id: driverSession.driverId,
          driverId: driverSession.driverId,
          userId: currentUser.id,
          driverName: driverSession.driverName || currentUser.name,
        });
        result.push({
          id: driverSession.driverId || `session-${currentUser.id}`,
          userId: driverSession.driverId || currentUser.id,
          driverName: driverSession.driverName || currentUser.name,
          vehicleType: driverSession.vehicleType || 'auto',
          vehicleModel: driverSession.vehicleModel || 'Vehículo Habilitado',
          patente: (driverSession as any).patente || '',
          empresaAseguradora: driverSession.empresaAseguradora || '',
          numeroPoliza: driverSession.numeroPoliza || '',
          whatsapp: driverSession.whatsapp || (currentUser.phone ? currentUser.phone.replace(/\D/g, '') : '5493487552190'),
          sosTelefono: driverSession.sosTelefono,
          ciudad: driverSession.ciudad || '',
          zone: driverSession.zone || userLocation?.address || 'Zárate ↔ Campana',
          lat: userLocation ? userLocation.lat : -34.1914,
          lng: userLocation ? userLocation.lng : -58.9447,
          hoursPaid: driverSession.hoursPaid || 12,
          startsAt: driverSession.startsAt || now,
          endsAt: driverSession.endsAt,
          status: 'active',
          rating:
            sessionAvgStats.count > 0
              ? sessionAvgStats.average
              : typeof (driverSession as any).rating === 'number'
              ? (driverSession as any).rating
              : 0,
          ratingCount: sessionAvgStats.count,
          completedRides: (driverSession as any).completedRides || 0,
          indiceSeguridad: (driverSession as any).indiceSeguridad,
          activationCode: driverSession.activationCode,
          isOnline: sessionDisp !== 'en_pausa',
          disponibilidad: sessionDisp,
          asientos: (driverSession as any).asientos,
          aireAcondicionado: (driverSession as any).aireAcondicionado,
          baul: (driverSession as any).baul,
          aceptaMascotas: (driverSession as any).aceptaMascotas,
          cascoExtra: (driverSession as any).cascoExtra,
          bolsoDelivery: (driverSession as any).bolsoDelivery,
          ...(driverSession.serviceType ? { serviceType: driverSession.serviceType } : {}),
          ...(driverSession.esFlete ? { esFlete: true } : {}),
          ...(driverSession.tipoVehiculoFlete
            ? { tipoVehiculoFlete: driverSession.tipoVehiculoFlete }
            : {}),
          ...(driverSession.tiposCargaFlete
            ? { tiposCargaFlete: driverSession.tiposCargaFlete }
            : {}),
          ...(driverSession.serviciosAdicionalesFlete
            ? { serviciosAdicionalesFlete: driverSession.serviciosAdicionalesFlete }
            : {}),
        });
      }
    }

    // Solo se devuelven los prestadores de servicio 100% reales habilitados por el Administrador
    return result;
  }, [habilitacionesList, driverSession, currentUser, userLocation, driversDisponibilidadMap, solicitudesList, allCalificacionesList]);

  // Viaje activo asignado al prestador logueado y sincronización total de su estado OCUPADO / DISPONIBLE / EN PAUSA
  const myDriverActiveRide = useMemo(() => {
    if (!isDriverUser) return null;
    const myIds = new Set(
      [currentUser?.id, currentUser?.uid, driverSession?.driverId, userHabilitacionRecord?.driverId].filter(
        Boolean
      ) as string[]
    );
    const myNames = new Set(
      [currentUser?.name, currentUser?.nombre, driverSession?.driverName, userHabilitacionRecord?.driverName]
        .filter(Boolean)
        .map((n) => String(n).trim().toLowerCase())
    );
    return (
      solicitudesList.find((s) => {
        if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
        const matchId = Boolean(s.choferId && myIds.has(s.choferId));
        const matchName = Boolean(
          s.choferNombre && myNames.has(s.choferNombre.trim().toLowerCase())
        );
        return matchId || matchName;
      }) || null
    );
  }, [
    isDriverUser,
    solicitudesList,
    currentUser?.id,
    currentUser?.uid,
    currentUser?.name,
    currentUser?.nombre,
    driverSession?.driverId,
    driverSession?.driverName,
    userHabilitacionRecord?.driverId,
    userHabilitacionRecord?.driverName,
  ]);

  const myUnvalidatedDriverRide = Boolean(myDriverActiveRide && !myDriverActiveRide.codigoValidado);

  useEffect(() => {
    if (myDriverActiveRide) {
      setDriverDisponibilidadState('ocupado');
      return;
    }

    const keys = [
      currentUser?.uid,
      currentUser?.id,
      currentUser?.nombre,
      currentUser?.name,
      currentUser?.phone,
      driverSession?.driverId,
      driverSession?.driverName,
      userHabilitacionRecord?.id,
      userHabilitacionRecord?.driverId,
      userHabilitacionRecord?.driverName,
      userHabilitacionRecord?.whatsapp,
    ].filter(Boolean) as string[];

    for (const k of keys) {
      const val =
        driversDisponibilidadMap[k] ||
        driversDisponibilidadMap[k.trim().toLowerCase()];
      if (val) {
        setDriverDisponibilidadState(val);
        return;
      }
    }

    if (userHabilitacionRecord?.isOnline === false || userHabilitacionRecord?.disponibilidad === 'en_pausa') {
      setDriverDisponibilidadState('en_pausa');
      return;
    }

    if (userHabilitacionRecord?.disponibilidad) {
      setDriverDisponibilidadState(userHabilitacionRecord.disponibilidad);
      return;
    }

    setDriverDisponibilidadState('desocupado');
  }, [
    myDriverActiveRide,
    driversDisponibilidadMap,
    currentUser,
    driverSession,
    userHabilitacionRecord,
  ]);

  const myLiveActiveSolicitud = useMemo(() => {
    if (isDriverUser) return null;
    const getTs = (s: SolicitudTransporteFirestore) => {
      if (typeof s.fechaAceptado === 'number') return s.fechaAceptado;
      if (typeof s.fechaSolicitud === 'number') return s.fechaSolicitud;
      if (typeof s.fechaSolicitud?.seconds === 'number') return s.fechaSolicitud.seconds * 1000;
      return 0;
    };
    const rawCleanName = (currentUser.name || currentUser.nombre || '').trim().toLowerCase();
    const myCleanName =
      rawCleanName && rawCleanName !== 'pasajero' && rawCleanName !== 'comunidad uppa'
        ? rawCleanName
        : '';
    const relevant = solicitudesList.filter((sol) => {
      if (sol.estado === 'cancelado' || sol.estado === 'expirada' || sol.estado === 'anulado' || sol.estado === 'completado') {
        return false;
      }
      if (isSolicitudExpired(sol, requestNowTick)) return false;
      // Tarjeta de viaje activo para el pasajero creador o cualquiera de los Viajantes participantes en Viaje Compartido
      const isMyPassengerRide =
        (currentUser.id && sol.pasajeroId === currentUser.id) ||
        (currentUser.uid && sol.pasajeroId === currentUser.uid) ||
        Boolean(sol.esEntreViajantes && myCleanName && sol.nombrePasajero?.trim().toLowerCase() === myCleanName);
      const isMyLinkedViajanteRide = Boolean(
        sol.viajeCompartido &&
          ((currentUser.id && sol.viajanteId === currentUser.id) ||
            (currentUser.uid && sol.viajanteId === currentUser.uid) ||
            (myCleanName && sol.viajanteNombre?.trim().toLowerCase() === myCleanName))
      );
      if (isViajanteProfile) {
        return Boolean((sol.esEntreViajantes && isMyPassengerRide) || isMyLinkedViajanteRide);
      }
      return Boolean(isMyPassengerRide);
    });
    if (relevant.length === 0) return null;
    const sorted = [...relevant].sort((a, b) => {
      const rank = (s: SolicitudTransporteFirestore) =>
        s.estado === 'en_camino' || s.estado === 'aceptado'
          ? 3
          : s.estado === 'pendiente'
          ? 2
          : 0;
      const diffRank = rank(b) - rank(a);
      if (diffRank !== 0) return diffRank;
      return getTs(b) - getTs(a);
    });
    return sorted[0] || null;
  }, [solicitudesList, currentUser.id, currentUser.uid, currentUser.name, currentUser.nombre, isDriverUser, isViajanteProfile, requestNowTick]);

  // Objetivo SOS unificado: WhatsApp + teléfono directo + texto formateado (con fallback a perfil sosTelefono y 911)
  const activeSosTarget = useMemo(() => {
    if (currentUser.role === 'admin' || currentUser.rol === 'administrador') {
      return {
        phoneDigits: null as string | null,
        whatsappUrl: null as string | null,
        telUrl: 'tel:911',
        messageText: buildSosMessageText({
          userName: currentUser.name || currentUser.nombre || '',
          userLocation,
        }),
      };
    }

    const userName = currentUser.name || currentUser.nombre || '';

    const makeResult = (rawPhone: string | undefined | null, roleLabel: string, solicitud?: SolicitudTransporteFirestore | null, origen?: string | null, destino?: string | null) => {
      const phoneDigits = normalizeSosPhone(rawPhone) || null;
      const ctx = { userName, roleLabel, userLocation, solicitud, origen, destino };
      return {
        phoneDigits,
        whatsappUrl: phoneDigits ? buildSosWhatsAppUrl(phoneDigits, ctx) : null,
        telUrl: buildSosTelUrl(phoneDigits),
        messageText: buildSosMessageText(ctx),
      };
    };

    if (isDriverUser) {
      const driverSosPhone =
        userHabilitacionRecord?.sosTelefono ||
        driverSession?.sosTelefono ||
        currentUser.sosTelefono ||
        myDriverActiveRide?.choferSosTelefono;
      const sosServiceLabel =
        resolvedDriverServiceType === 'delivery'
          ? 'Prestador Delivery'
          : resolvedDriverServiceType === 'flete'
          ? 'Prestador Flete'
          : resolvedDriverServiceType === 'moto'
          ? 'Prestador Moto'
          : 'Prestador Auto';
      return makeResult(driverSosPhone, sosServiceLabel, myDriverActiveRide);
    }

    const myIds = new Set([currentUser.id, currentUser.uid].filter(Boolean) as string[]);
    const rawCleanName = userName.trim().toLowerCase();
    const myCleanName =
      rawCleanName && rawCleanName !== 'pasajero' && rawCleanName !== 'comunidad uppa'
        ? rawCleanName
        : '';

    const toMs = (val: any): number => {
      if (typeof val === 'number') return val;
      if (typeof val?.seconds === 'number') return val.seconds * 1000;
      return 0;
    };

    if (isViajanteProfile) {
      const linkedShared = solicitudesList
        .filter((sol) => {
          if (
            sol.estado === 'cancelado' ||
            sol.estado === 'expirada' ||
            sol.estado === 'anulado' ||
            sol.estado === 'completado'
          ) {
            return false;
          }
          if (!sol.viajeCompartido || isSolicitudExpired(sol, requestNowTick)) return false;
          const matchViajante =
            Boolean(sol.viajanteId && myIds.has(sol.viajanteId)) ||
            Boolean(myCleanName && sol.viajanteNombre?.trim().toLowerCase() === myCleanName);
          const matchTitular = Boolean(
            sol.esEntreViajantes &&
              ((sol.pasajeroId && myIds.has(sol.pasajeroId)) ||
                (myCleanName && sol.nombrePasajero?.trim().toLowerCase() === myCleanName))
          );
          return matchViajante || matchTitular;
        })
        .sort(
          (a, b) =>
            toMs(b.viajanteLinkedAt || b.fechaAceptado || b.fechaSolicitud) -
            toMs(a.viajanteLinkedAt || a.fechaAceptado || a.fechaSolicitud)
        );

      if (linkedShared.length > 0) {
        const latestSol = linkedShared[0];
        const isTitularInSol = Boolean(
          latestSol.esEntreViajantes &&
            ((latestSol.pasajeroId && myIds.has(latestSol.pasajeroId)) ||
              (myCleanName && latestSol.nombrePasajero?.trim().toLowerCase() === myCleanName))
        );
        const sosNumber = isTitularInSol
          ? latestSol.pasajeroSosTelefono || latestSol.viajanteSosTelefono || currentUser.sosTelefono
          : latestSol.viajanteSosTelefono || currentUser.sosTelefono;
        return makeResult(sosNumber, 'Viajante', latestSol);
      }

      const myActiveVps = viajesProgramadosList
        .filter((vp) => {
          if (vp.estado !== 'activo' && vp.estado !== 'emparejado') return false;
          if (isViajeProgramadoExpired(vp, requestNowTick)) return false;
          if (vp.solicitudVinculadaId) {
            const linked = solicitudesList.find((s) => s.id === vp.solicitudVinculadaId);
            if (
              linked &&
              (linked.estado === 'completado' ||
                linked.estado === 'cancelado' ||
                linked.estado === 'anulado' ||
                linked.estado === 'expirada')
            ) {
              return false;
            }
          }
          const matchId = Boolean(vp.viajanteId && myIds.has(vp.viajanteId));
          const matchName = Boolean(
            myCleanName && vp.viajanteNombre?.trim().toLowerCase() === myCleanName
          );
          return matchId || matchName;
        })
        .sort((a, b) => toMs(b.actualizadoEn || b.creadoEn) - toMs(a.actualizadoEn || a.creadoEn));

      const latestVp = myActiveVps[0];
      return makeResult(
        latestVp?.viajanteSosTelefono || currentUser.sosTelefono,
        'Viajante',
        null,
        latestVp?.direccionEspera || latestVp?.origen,
        latestVp?.destino
      );
    }

    return makeResult(
      myLiveActiveSolicitud?.pasajeroSosTelefono || currentUser.sosTelefono,
      'Pasajero',
      myLiveActiveSolicitud
    );
  }, [
    isDriverUser,
    isViajanteProfile,
    currentUser.role,
    currentUser.rol,
    currentUser.name,
    currentUser.nombre,
    currentUser.id,
    currentUser.uid,
    currentUser.tipoVehiculo,
    currentUser.sosTelefono,
    userHabilitacionRecord?.sosTelefono,
    userHabilitacionRecord?.vehicleType,
    driverSession?.sosTelefono,
    driverSession?.vehicleType,
    myDriverActiveRide,
    solicitudesList,
    viajesProgramadosList,
    myLiveActiveSolicitud,
    userLocation,
    requestNowTick,
  ]);
  const activeSosWhatsAppUrl = activeSosTarget.whatsappUrl;

  triggerSosEmergencyDispatchRef.current = (mode: SosVoiceAction = 'open_panel') => {
    const comingFromCcv = activeTabRef.current === 'ccv';
    setIsStopsPanelOpen(false);
    setActiveTab('map');
    playMicroSound('driver_near');
    setSosOverlayOpen(true);
    setIsHandsFreeVoiceReturnActive(true);

    // Copiar mensaje SOS completo al portapapeles como respaldo inmediato
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        void navigator.clipboard.writeText(activeSosTarget.messageText).catch(() => {});
      }
    } catch {}

    const clickExternal = (href: string, newTab: boolean) => {
      try {
        const link = document.createElement('a');
        link.href = href;
        if (newTab) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        }
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {}
    };

    const isInIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();
    const hasUserActivation = Boolean((navigator as any).userActivation?.isActive);
    const dispatchStrategy = resolveSosDispatchStrategy({
      hasUserActivation,
      isInIframe,
    });

    const openExternalHref = (
      href: string,
      opts?: { preferAnchorRef?: boolean; isWhatsApp?: boolean }
    ): 'opened' | 'blocked_hint' => {
      clearSosPopupBlockedTimer();
      setSosPopupBlockedHint(false);

      if (dispatchStrategy === 'same_tab_assign') {
        if (sosNavigateTimerRef.current !== null) {
          window.clearTimeout(sosNavigateTimerRef.current);
        }
        sosNavigateTimerRef.current = window.setTimeout(() => {
          sosNavigateTimerRef.current = null;
          try {
            window.location.assign(href);
          } catch {
            clickExternal(href, true);
          }
        }, 50);
        return 'opened';
      }

      if (opts?.preferAnchorRef && sosAuxilioLinkRef.current) {
        try {
          sosAuxilioLinkRef.current.click();
        } catch {
          clickExternal(href, true);
        }
      } else {
        clickExternal(href, true);
      }

      if (opts?.isWhatsApp && dispatchStrategy === 'iframe_blank_with_hint') {
        sosPopupBlockedTimerRef.current = window.setTimeout(() => {
          sosPopupBlockedTimerRef.current = null;
          if (document.visibilityState === 'visible' && document.hasFocus()) {
            setSosPopupBlockedHint(true);
            showToastRef.current(
              'En la vista previa tocá "Auxilio" para abrir WhatsApp (en enlace directo abre solo)'
            );
            speakAnnouncementReliable('Tocá el botón Auxilio para abrir WhatsApp.');
          }
        }, 1100);
        return 'blocked_hint';
      }

      return 'opened';
    };

    const openAuxilioWhatsApp = (): 'missing' | 'opened' | 'blocked_hint' => {
      if (!activeSosTarget.whatsappUrl) return 'missing';
      triggerAuxilioFlash();
      return openExternalHref(activeSosTarget.whatsappUrl, {
        preferAnchorRef: true,
        isWhatsApp: true,
      });
    };

    const dial911Now = (speakConfirmation: boolean) => {
      if (dispatchStrategy === 'same_tab_assign') {
        try {
          window.location.assign('tel:911');
        } catch {
          if (sosCall911LinkRef.current) {
            try {
              sosCall911LinkRef.current.click();
            } catch {
              clickExternal('tel:911', false);
            }
          } else {
            clickExternal('tel:911', false);
          }
        }
      } else if (sosCall911LinkRef.current) {
        try {
          sosCall911LinkRef.current.click();
        } catch {
          clickExternal('tel:911', false);
        }
      } else {
        clickExternal('tel:911', false);
      }
      showToastRef.current('Llamar 911: abriendo marcador de emergencia');
      if (speakConfirmation) {
        speakAnnouncementReliable('Abriendo llamada de emergencia al 911.');
      }
    };

    const startNoWhatsappTwoNoticesThen911 = () => {
      // Si ya avisó 2 veces y escaló al 911, o si la secuencia ya está en curso, NO volver a hablar
      if (sosNoWhatsappActiveRef.current || sosNoWhatsappEscalatedRef.current) {
        return;
      }
      cancelSosNoWhatsappSequence(false);
      sosNoWhatsappActiveRef.current = true;
      sosNoWhatsappEscalatedRef.current = false;
      setSosNoWhatsappStage('notice_1');
      stopAllAnnouncementsNow();
      showToastRef.current('Sin WhatsApp SOS (aviso 1/2): pasando al 911...');
      speakAnnouncementReliable(SOS_NO_WHATSAPP_NOTICE_1_TEXT);

      const t2 = window.setTimeout(() => {
        if (!sosOverlayOpenRef.current || !sosNoWhatsappActiveRef.current) return;
        setSosNoWhatsappStage('notice_2');
        stopAllAnnouncementsNow();
        showToastRef.current('Sin WhatsApp SOS (aviso 2/2): haciendo silencio y pasando al 911...');
        speakAnnouncementReliable(SOS_NO_WHATSAPP_NOTICE_2_TEXT);
      }, SOS_NO_WHATSAPP_SECOND_NOTICE_DELAY_MS);

      const tSilence = window.setTimeout(() => {
        if (!sosOverlayOpenRef.current || !sosNoWhatsappActiveRef.current) return;
        // Silencio estricto antes de pasar la llamada al 911
        stopAllAnnouncementsNow();
        setSosNoWhatsappStage('silent_911');
        showToastRef.current('Silencio · Pasando al 911...');
      }, SOS_NO_WHATSAPP_SILENCE_DELAY_MS);

      const t911 = window.setTimeout(() => {
        if (!sosOverlayOpenRef.current || !sosNoWhatsappActiveRef.current) return;
        sosNoWhatsappActiveRef.current = false;
        sosNoWhatsappEscalatedRef.current = true;
        sosNoWhatsappTimersRef.current = [];
        setSosNoWhatsappStage('silent_911');
        stopAllAnnouncementsNow();
        dial911Now(false);
      }, SOS_NO_WHATSAPP_CALL_911_DELAY_MS);

      sosNoWhatsappTimersRef.current = [t2, tSilence, t911];
    };

    if (mode === 'call_911') {
      cancelSosNoWhatsappSequence(true);
      if (comingFromCcv) {
        sosVoiceHintPendingRef.current = true;
        sosVoiceHintDelayMsRef.current = 1700;
      }
      dial911Now(true);
      return;
    }

    if (mode === 'auxilio') {
      if (comingFromCcv) {
        sosVoiceHintPendingRef.current = true;
        sosVoiceHintDelayMsRef.current = 1800;
      }
      const waResult = openAuxilioWhatsApp();
      if (waResult === 'opened' || waResult === 'blocked_hint') {
        cancelSosNoWhatsappSequence(true);
        showToastRef.current('Auxilio: abriendo WhatsApp con toda tu información y ubicación');
        if (waResult === 'opened') {
          speakAnnouncementReliable('Auxilio activado. Abriendo WhatsApp.');
        }
      } else {
        startNoWhatsappTwoNoticesThen911();
      }
      return;
    }

    // mode === 'open_panel': abrir WhatsApp de inmediato con toda la información y ubicación, y mantener panel con "Auxilio" y "Llamar 911"
    if (comingFromCcv) {
      sosVoiceHintPendingRef.current = true;
      sosVoiceHintDelayMsRef.current = 1700;
    }
    const waResult = openAuxilioWhatsApp();
    if (waResult === 'opened' || waResult === 'blocked_hint') {
      cancelSosNoWhatsappSequence(true);
      showToastRef.current('SOS activado: abriendo WhatsApp con toda tu información y ubicación');
      if (waResult === 'opened') {
        speakAnnouncementReliable('Decí Auxilio o Llamar 911.');
      }
    } else {
      startNoWhatsappTwoNoticesThen911();
    }
  };

  // Solicitudes pendientes activas para alarma global en todas las secciones para prestadores disponibles
  // Delivery y Flete funcionan por WhatsApp directo sin proceso de viaje (nunca disparan alarmas de pedidos).
  // El Viaje Compartido y Viajante <-> Viajante son EXCLUSIVOS de Auto Taxi (nunca Moto Taxi).
  const activePendingTransportRequests = useMemo(() => {
    if (
      isDriverUser &&
      (resolvedDriverServiceType === 'delivery' || resolvedDriverServiceType === 'flete')
    ) {
      return [];
    }
    const resolvedVehicleType =
      resolvedDriverServiceType === 'moto'
        ? 'moto'
        : resolvedDriverServiceType === 'auto'
        ? 'auto'
        : userHabilitacionRecord?.vehicleType ||
          driverSession?.vehicleType ||
          currentUser.tipoVehiculo ||
          (currentUser.rol === 'chofer_moto' ? 'moto' : 'auto');
    return solicitudesList.filter((sol) => {
      if (sol.estado !== 'pendiente' || isSolicitudExpired(sol, requestNowTick)) return false;
      // Mientras el Pasajero busca Viajante (sin confirmar aún), la llamada al prestador queda en espera
      // hasta que un Viajante acepte o el Pasajero anule la búsqueda de Viaje Compartido.
      if (sol.viajeCompartido && !sol.viajanteId && !sol.esEntreViajantes) {
        return false;
      }
      if (
        isDriverUser &&
        resolvedVehicleType === 'moto' &&
        (sol.viajeCompartido || sol.esEntreViajantes || sol.tipoVehiculoRequerido === 'auto')
      ) {
        return false;
      }
      return true;
    });
  }, [
    solicitudesList,
    requestNowTick,
    isDriverUser,
    resolvedDriverServiceType,
    userHabilitacionRecord?.vehicleType,
    driverSession?.vehicleType,
    currentUser.tipoVehiculo,
    currentUser.rol,
  ]);

  // Cuando el prestador está OCUPADO o realizando un viaje activo, no puede recibir alertas de nuevos pedidos hasta finalizar el viaje
  const isDriverBlockedForNewRequests =
    !isDriverUser || driverDisponibilidad === 'ocupado' || Boolean(myDriverActiveRide);

  const [isDriverAlarmMuted, setIsDriverAlarmMuted] = useState(false);
  const [isDriverAlarmRinging, setIsDriverAlarmRinging] = useState(false);
  const seenPendingAlarmIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const activeIds = new Set(activePendingTransportRequests.map((s) => s.id));
    seenPendingAlarmIdsRef.current.forEach((id) => {
      if (!activeIds.has(id)) {
        seenPendingAlarmIdsRef.current.delete(id);
      }
    });

    if (isDriverBlockedForNewRequests || activePendingTransportRequests.length === 0) {
      stopDriverRequestAlarm();
      setIsDriverAlarmRinging(false);
      setIsDriverAlarmMuted(false);
      return;
    }

    let hasNew = false;
    activePendingTransportRequests.forEach((sol) => {
      if (!seenPendingAlarmIdsRef.current.has(sol.id)) {
        seenPendingAlarmIdsRef.current.add(sol.id);
        hasNew = true;
      }
    });

    if (hasNew) {
      setIsDriverAlarmMuted(false);
      setIsDriverAlarmRinging(true);
      startDriverRequestAlarm(60000, () => {
        setIsDriverAlarmRinging(false);
      });
    }
  }, [isDriverBlockedForNewRequests, activePendingTransportRequests]);

  useEffect(() => {
    return () => {
      stopDriverRequestAlarm();
    };
  }, []);

  const handleToggleDriverAlarmSound = useCallback(() => {
    if (isDriverAlarmRinging && !isDriverAlarmMuted) {
      stopDriverRequestAlarm();
      setIsDriverAlarmMuted(true);
      setIsDriverAlarmRinging(false);
    } else {
      setIsDriverAlarmMuted(false);
      setIsDriverAlarmRinging(true);
      startDriverRequestAlarm(60000, () => {
        setIsDriverAlarmRinging(false);
      });
    }
  }, [isDriverAlarmRinging, isDriverAlarmMuted]);

  // Indicador Testigo + Alarma global para Viajante cuando un Pasajero activa Viaje Compartido compatible con su viaje programado
  const myViajesProgramadosForAlert = useMemo(() => {
    if (!isViajanteProfile) return [];
    const myIds = new Set([currentUser.id, currentUser.uid].filter(Boolean) as string[]);
    const rawCleanName = (currentUser.name || currentUser.nombre || '').trim().toLowerCase();
    const myCleanName =
      rawCleanName && rawCleanName !== 'pasajero' && rawCleanName !== 'comunidad uppa'
        ? rawCleanName
        : '';

    return viajesProgramadosList.filter((vp) => {
      if (vp.estado !== 'activo' && vp.estado !== 'emparejado') return false;
      if (isViajeProgramadoExpired(vp, requestNowTick)) return false;
      if (vp.solicitudVinculadaId) {
        const linked = solicitudesList.find((s) => s.id === vp.solicitudVinculadaId);
        if (
          linked &&
          (linked.estado === 'completado' ||
            linked.estado === 'cancelado' ||
            linked.estado === 'anulado' ||
            linked.estado === 'expirada')
        ) {
          return false;
        }
      }
      const matchId = Boolean(vp.viajanteId && myIds.has(vp.viajanteId));
      const matchName = Boolean(myCleanName && vp.viajanteNombre?.trim().toLowerCase() === myCleanName);
      return matchId || matchName;
    });
  }, [
    isViajanteProfile,
    currentUser.id,
    currentUser.uid,
    currentUser.name,
    currentUser.nombre,
    viajesProgramadosList,
    solicitudesList,
    requestNowTick,
  ]);

  const activeSolicitudesForViajanteAlert = useMemo(() => {
    return solicitudesList.filter(
      (sol) =>
        sol.estado !== 'cancelado' &&
        sol.estado !== 'expirada' &&
        sol.estado !== 'anulado' &&
        sol.estado !== 'completado' &&
        !isSolicitudExpired(sol, requestNowTick)
    );
  }, [solicitudesList, requestNowTick]);

  const myViajanteSharedRidesForAlert = useMemo(() => {
    if (!isViajanteProfile) return [];
    const myIds = new Set([currentUser.id, currentUser.uid].filter(Boolean) as string[]);
    const rawCleanName = (currentUser.name || currentUser.nombre || '').trim().toLowerCase();
    const myCleanName =
      rawCleanName && rawCleanName !== 'pasajero' && rawCleanName !== 'comunidad uppa'
        ? rawCleanName
        : '';

    return activeSolicitudesForViajanteAlert.filter((sol) => {
      if (!sol.viajeCompartido) return false;
      const matchViajId = Boolean(sol.viajanteId && myIds.has(sol.viajanteId));
      const matchViajName = Boolean(
        myCleanName && sol.viajanteNombre?.trim().toLowerCase() === myCleanName
      );
      const matchTitular = Boolean(
        sol.esEntreViajantes &&
          ((sol.pasajeroId && myIds.has(sol.pasajeroId)) ||
            (myCleanName && sol.nombrePasajero?.trim().toLowerCase() === myCleanName))
      );
      return matchViajId || matchViajName || matchTitular;
    });
  }, [
    isViajanteProfile,
    activeSolicitudesForViajanteAlert,
    currentUser.id,
    currentUser.uid,
    currentUser.name,
    currentUser.nombre,
  ]);

  const isViajanteAwaitingBoarding = useMemo(() => {
    const myIds = new Set([currentUser.id, currentUser.uid].filter(Boolean) as string[]);
    return myViajanteSharedRidesForAlert.some((sol) => {
      if (sol.estado !== 'aceptado' && sol.estado !== 'en_camino') return false;
      if (!sol.codigoValidado) return false;
      if (sol.esEntreViajantes && sol.pasajeroId && myIds.has(sol.pasajeroId)) {
        return !sol.pasajeroSubioVehiculo;
      }
      return !sol.viajanteSubioVehiculo;
    });
  }, [myViajanteSharedRidesForAlert, currentUser.id, currentUser.uid]);

  const activeAutoProvidersCount = useMemo(() => {
    return marketplaceTaxis.filter(
      (t) =>
        t.status === 'active' &&
        (!t.endsAt || t.endsAt > requestNowTick) &&
        !String(t.vehicleType || '').toLowerCase().includes('moto') &&
        !t.esFlete &&
        t.serviceType !== 'flete'
    ).length;
  }, [marketplaceTaxis, requestNowTick]);

  const viajanteCompatInfo = useMemo(() => {
    return evaluateViajanteScheduledCompatibility({
      myViajesProgramados: myViajesProgramadosForAlert,
      allViajesProgramados: viajesProgramadosList.filter(
        (v) => !isViajeProgramadoExpired(v, requestNowTick)
      ),
      currentUserId: currentUser.id || currentUser.uid || '',
      currentUserName: currentUser.name || currentUser.nombre || '',
      solicitudes: activeSolicitudesForViajanteAlert,
      myLinkedSharedRides: myViajanteSharedRidesForAlert,
      hasActiveAutoProviders: activeAutoProvidersCount > 0,
      minScore: 30,
    });
  }, [
    myViajesProgramadosForAlert,
    viajesProgramadosList,
    requestNowTick,
    currentUser.id,
    currentUser.uid,
    currentUser.name,
    currentUser.nombre,
    activeSolicitudesForViajanteAlert,
    myViajanteSharedRidesForAlert,
    activeAutoProvidersCount,
  ]);

  const [isViajanteMatchAlarmMuted, setIsViajanteMatchAlarmMuted] = useState(false);
  const [isViajanteMatchAlarmRinging, setIsViajanteMatchAlarmRinging] = useState(false);
  const seenViajanteCompatKeyRef = useRef<string>('');

  useEffect(() => {
    if (!isViajanteProfile || isViajanteAwaitingBoarding || viajanteCompatInfo.mode !== 'compatible') {
      stopViajanteMatchAlarm();
      setIsViajanteMatchAlarmRinging(false);
      if (viajanteCompatInfo.mode !== 'compatible') {
        setIsViajanteMatchAlarmMuted(false);
        seenViajanteCompatKeyRef.current = '';
      }
      return;
    }

    if (
      viajanteCompatInfo.alertKey &&
      seenViajanteCompatKeyRef.current !== viajanteCompatInfo.alertKey
    ) {
      seenViajanteCompatKeyRef.current = viajanteCompatInfo.alertKey;
      setIsViajanteMatchAlarmMuted(false);
      setIsViajanteMatchAlarmRinging(true);
      startViajanteMatchAlarm(45000, () => {
        setIsViajanteMatchAlarmRinging(false);
      });
    }
  }, [
    isViajanteProfile,
    isViajanteAwaitingBoarding,
    viajanteCompatInfo.mode,
    viajanteCompatInfo.alertKey,
  ]);

  useEffect(() => {
    return () => {
      stopViajanteMatchAlarm();
    };
  }, []);

  const handleToggleViajanteMatchAlarm = useCallback(() => {
    if (isViajanteMatchAlarmRinging && !isViajanteMatchAlarmMuted) {
      stopViajanteMatchAlarm();
      setIsViajanteMatchAlarmMuted(true);
      setIsViajanteMatchAlarmRinging(false);
    } else {
      setIsViajanteMatchAlarmMuted(false);
      setIsViajanteMatchAlarmRinging(true);
      startViajanteMatchAlarm(45000, () => {
        setIsViajanteMatchAlarmRinging(false);
      });
    }
  }, [isViajanteMatchAlarmRinging, isViajanteMatchAlarmMuted]);

  // Alarma sonora de aceptación de Viaje Compartido para AMBOS usuarios involucrados
  // (Pasajero + Viajante cuando se vinculan, o Viajante + Viajante al aceptar mutuamente)
  const activeSharedAcceptedInfo = useMemo(() => {
    if (
      isDriverUser ||
      currentUser.role === 'admin' ||
      currentUser.rol === 'administrador'
    ) {
      return null;
    }
    const myIds = new Set([currentUser.id, currentUser.uid].filter(Boolean) as string[]);

    if (
      myLiveActiveSolicitud &&
      myLiveActiveSolicitud.viajeCompartido &&
      Boolean(myLiveActiveSolicitud.viajanteId) &&
      (myLiveActiveSolicitud.estado === 'pendiente' ||
        myLiveActiveSolicitud.estado === 'aceptado' ||
        myLiveActiveSolicitud.estado === 'en_camino') &&
      !myLiveActiveSolicitud.pasajeroSubioVehiculo
    ) {
      return {
        key: `${myLiveActiveSolicitud.id}__${myLiveActiveSolicitud.viajanteId}`,
        solicitudId: myLiveActiveSolicitud.id,
        companionName: myLiveActiveSolicitud.viajanteNombre || 'Viajante',
        destino: myLiveActiveSolicitud.destino,
        esEntreViajantes: Boolean(myLiveActiveSolicitud.esEntreViajantes),
        empresaDestino: myLiveActiveSolicitud.empresaDestino || null,
        estado: myLiveActiveSolicitud.estado,
      };
    }

    if (isViajanteProfile) {
      const activeLinked = myViajanteSharedRidesForAlert.find((sol) => {
        if (
          sol.estado !== 'pendiente' &&
          sol.estado !== 'aceptado' &&
          sol.estado !== 'en_camino'
        ) {
          return false;
        }
        const isPrimary = Boolean(sol.pasajeroId && myIds.has(sol.pasajeroId));
        const alreadyBoarded = isPrimary
          ? Boolean(sol.pasajeroSubioVehiculo)
          : Boolean(sol.viajanteSubioVehiculo);
        return !alreadyBoarded && Boolean(sol.viajanteId || sol.esEntreViajantes);
      });

      if (activeLinked) {
        const isPrimary = Boolean(activeLinked.pasajeroId && myIds.has(activeLinked.pasajeroId));
        const companionName = isPrimary
          ? activeLinked.viajanteNombre || 'Viajante'
          : activeLinked.nombrePasajero || 'Acompañante';
        return {
          key: `${activeLinked.id}__${activeLinked.viajanteId || 'emp'}`,
          solicitudId: activeLinked.id,
          companionName,
          destino: activeLinked.destino,
          esEntreViajantes: Boolean(activeLinked.esEntreViajantes),
          empresaDestino: activeLinked.empresaDestino || null,
          estado: activeLinked.estado,
        };
      }
    }

    return null;
  }, [
    isDriverUser,
    isViajanteProfile,
    currentUser.role,
    currentUser.rol,
    currentUser.id,
    currentUser.uid,
    myLiveActiveSolicitud,
    myViajanteSharedRidesForAlert,
  ]);

  const [isSharedAcceptanceAlarmMuted, setIsSharedAcceptanceAlarmMuted] = useState(false);
  const [isSharedAcceptanceAlarmRinging, setIsSharedAcceptanceAlarmRinging] = useState(false);
  const [dismissedSharedAcceptedBannerKey, setDismissedSharedAcceptedBannerKey] = useState<string>('');
  const seenSharedAcceptanceKeyRef = useRef<string>('');

  useEffect(() => {
    if (!activeSharedAcceptedInfo) {
      stopSharedAcceptanceAlarm();
      setIsSharedAcceptanceAlarmRinging(false);
      setIsSharedAcceptanceAlarmMuted(false);
      return;
    }

    if (seenSharedAcceptanceKeyRef.current !== activeSharedAcceptedInfo.key) {
      seenSharedAcceptanceKeyRef.current = activeSharedAcceptedInfo.key;
      setIsSharedAcceptanceAlarmMuted(false);
      setIsSharedAcceptanceAlarmRinging(true);
      startSharedAcceptanceAlarm(18000, () => {
        setIsSharedAcceptanceAlarmRinging(false);
      });
      showToast(
        activeSharedAcceptedInfo.esEntreViajantes
          ? `🤝 ¡Aceptación de Viaje Compartido! Compartís Auto Taxi con ${activeSharedAcceptedInfo.companionName} ➔ ${activeSharedAcceptedInfo.destino}`
          : `🤝 ¡Aceptación de Viaje Compartido! ${activeSharedAcceptedInfo.companionName} se sumó a tu viaje ➔ ${activeSharedAcceptedInfo.destino}`
      );
    }
  }, [activeSharedAcceptedInfo, showToast]);

  useEffect(() => {
    return () => {
      stopSharedAcceptanceAlarm();
    };
  }, []);

  const handleToggleSharedAcceptanceAlarm = useCallback(() => {
    if (isSharedAcceptanceAlarmRinging && !isSharedAcceptanceAlarmMuted) {
      stopSharedAcceptanceAlarm();
      setIsSharedAcceptanceAlarmMuted(true);
      setIsSharedAcceptanceAlarmRinging(false);
    } else {
      setIsSharedAcceptanceAlarmMuted(false);
      setIsSharedAcceptanceAlarmRinging(true);
      startSharedAcceptanceAlarm(18000, () => {
        setIsSharedAcceptanceAlarmRinging(false);
      });
    }
  }, [isSharedAcceptanceAlarmRinging, isSharedAcceptanceAlarmMuted]);

  // Registrar IDs de viajes propios del pasajero mientras están activos para detectar su finalización al instante
  useEffect(() => {
    if (myLiveActiveSolicitud?.id) {
      seenMyPassengerSolicitudIdsRef.current.add(myLiveActiveSolicitud.id);
    }
  }, [myLiveActiveSolicitud?.id]);

  // Viaje finalizado del pasajero (o Viajante en Viaje Compartido) pendiente de calificación (últimas 3 horas)
  const unratedCompletedPassengerRide = useMemo(() => {
    if (
      isDriverUser ||
      currentUser.role === 'admin' ||
      currentUser.rol === 'administrador'
    ) {
      return null;
    }
    const cutoff = requestNowTick - 3 * 60 * 60 * 1000;
    const cleanUser = (currentUser.name || currentUser.nombre || '').trim().toLowerCase();
    const candidates = solicitudesList
      .filter((sol) => {
        if (sol.estado !== 'completado') return false;
        if (ratedSolicitudIds.includes(sol.id)) return false;
        const matchedTracked = seenMyPassengerSolicitudIdsRef.current.has(sol.id);
        const matchId =
          (currentUser.id && currentUser.id !== 'usr-anon' && sol.pasajeroId === currentUser.id) ||
          (currentUser.uid && sol.pasajeroId === currentUser.uid);
        const matchViajanteId = Boolean(
          (currentUser.id && currentUser.id !== 'usr-anon' && sol.viajanteId === currentUser.id) ||
            (currentUser.uid && sol.viajanteId === currentUser.uid)
        );
        const cleanPass = (sol.nombrePasajero || '').trim().toLowerCase();
        const cleanViaj = (sol.viajanteNombre || '').trim().toLowerCase();
        const matchName = Boolean(cleanUser && cleanPass && cleanPass === cleanUser);
        const matchViajName = Boolean(cleanUser && cleanViaj && cleanViaj === cleanUser);

        if (isViajanteProfile) {
          if (!sol.viajeCompartido) return false;
          if (!matchViajanteId && !matchViajName && !(sol.esEntreViajantes && (matchId || matchName || matchedTracked))) {
            return false;
          }
        } else if (!matchedTracked && !matchId && !matchName) {
          return false;
        }
        const ts = Number(sol.fechaCompletado || sol.fechaAceptado || sol.fechaSolicitud || 0);
        return !ts || ts >= cutoff;
      })
      .sort(
        (a, b) =>
          Number(b.fechaCompletado || b.fechaAceptado || 0) -
          Number(a.fechaCompletado || a.fechaAceptado || 0)
      );
    return candidates[0] || null;
  }, [
    isDriverUser,
    isViajanteProfile,
    currentUser.role,
    currentUser.rol,
    currentUser.id,
    currentUser.uid,
    currentUser.name,
    currentUser.nombre,
    solicitudesList,
    ratedSolicitudIds,
    requestNowTick,
  ]);

  // Cada vez que el prestador termina el viaje, abrir automáticamente la ficha para calificarlo
  useEffect(() => {
    if (!unratedCompletedPassengerRide) return;
    if (unratedCompletedPassengerRide.id === dismissedRateBannerId) return;
    if (autoPromptedRateSolicitudIdsRef.current.has(unratedCompletedPassengerRide.id)) return;

    const finishedTs = Number(
      unratedCompletedPassengerRide.fechaCompletado ||
        unratedCompletedPassengerRide.fechaAceptado ||
        0
    );
    const isRecentOrTracked =
      seenMyPassengerSolicitudIdsRef.current.has(unratedCompletedPassengerRide.id) ||
      !finishedTs ||
      Date.now() - finishedTs <= 20 * 60 * 1000;

    if (!isRecentOrTracked) return;

    autoPromptedRateSolicitudIdsRef.current.add(unratedCompletedPassengerRide.id);
    playMicroSound('payment_done');
    setMapCalificarTarget({
      driverId:
        unratedCompletedPassengerRide.choferId ||
        unratedCompletedPassengerRide.choferNombre ||
        'chofer',
      driverName: unratedCompletedPassengerRide.choferNombre || 'Prestador UPPA',
      solicitudId: unratedCompletedPassengerRide.id,
      origen: unratedCompletedPassengerRide.origen,
      destino: unratedCompletedPassengerRide.destino,
    });
  }, [unratedCompletedPassengerRide, dismissedRateBannerId]);

  // Mostrar la tarjeta de viaje activo al pasajero: 4s mientras busca móvil, y permanente al confirmarse el viaje con su Código de Viaje
  useEffect(() => {
    if (activeTab !== 'map') return;
    if (!myLiveActiveSolicitud?.id) return;
    const solId = myLiveActiveSolicitud.id;
    const isConfirmedRide =
      myLiveActiveSolicitud.estado === 'aceptado' || myLiveActiveSolicitud.estado === 'en_camino';
    const stateKey = `${solId}_${isConfirmedRide ? 'confirmado' : 'pendiente'}`;

    if (shownMapGlassRideIdsRef.current.has(stateKey)) return;

    shownMapGlassRideIdsRef.current.add(stateKey);
    setActiveMapGlassRideId(solId);

    if (mapGlassAutoHideTimerRef.current) {
      clearTimeout(mapGlassAutoHideTimerRef.current);
      mapGlassAutoHideTimerRef.current = null;
    }

    if (!isConfirmedRide) {
      mapGlassAutoHideTimerRef.current = setTimeout(() => {
        setActiveMapGlassRideId((prev) => (prev === solId ? null : prev));
        mapGlassAutoHideTimerRef.current = null;
      }, 4000);
    } else {
      showToast(
        myLiveActiveSolicitud.codigoSeguridad
          ? `✅ ¡Viaje confirmado! Tu Código de Viaje es ${myLiveActiveSolicitud.codigoSeguridad}`
          : '✅ ¡Viaje confirmado! Chofer en camino.'
      );
    }
  }, [activeTab, myLiveActiveSolicitud?.id, myLiveActiveSolicitud?.estado, myLiveActiveSolicitud?.codigoSeguridad]);

  const matchedLiveDriver = useMemo(() => {
    if (!myLiveActiveSolicitud?.choferId) return null;
    return (
      marketplaceTaxis.find(
        (t) =>
          t.userId === myLiveActiveSolicitud.choferId ||
          t.id === myLiveActiveSolicitud.choferId ||
          (myLiveActiveSolicitud.choferNombre &&
            t.driverName.trim().toLowerCase() ===
              myLiveActiveSolicitud.choferNombre.trim().toLowerCase())
      ) || null
    );
  }, [myLiveActiveSolicitud, marketplaceTaxis]);

  // Solicitud del pasajero que ya fue aceptada y requiere envío del código asignado al prestador
  const passengerPendingCodeSolicitud = useMemo(() => {
    if (!myLiveActiveSolicitud) return null;
    if (
      myLiveActiveSolicitud.estado !== 'aceptado' &&
      myLiveActiveSolicitud.estado !== 'en_camino'
    ) {
      return null;
    }
    if (!myLiveActiveSolicitud.codigoSeguridad || myLiveActiveSolicitud.codigoValidado) {
      return null;
    }
    const myIds = new Set(
      [currentUser.id, currentUser.uid, driverSession?.driverId].filter(Boolean) as string[]
    );
    if (myLiveActiveSolicitud.choferId && myIds.has(myLiveActiveSolicitud.choferId)) {
      return null;
    }
    return myLiveActiveSolicitud;
  }, [myLiveActiveSolicitud, currentUser.id, currentUser.uid, driverSession?.driverId]);

  useEffect(() => {
    if (!passengerPendingCodeSolicitud) return;
    const solId = passengerPendingCodeSolicitud.id;
    if (announcedPassengerCodeIdsRef.current.has(solId)) return;
    announcedPassengerCodeIdsRef.current.add(solId);
    playMicroSound('ride_accepted');
  }, [passengerPendingCodeSolicitud?.id]);

  const announcedValidatedRideIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!myLiveActiveSolicitud?.id || !myLiveActiveSolicitud.codigoValidado) return;
    const solId = myLiveActiveSolicitud.id;
    if (announcedValidatedRideIdsRef.current.has(solId)) return;
    announcedValidatedRideIdsRef.current.add(solId);
    playMicroSound('payment_done');
    showToast('🚀 ¡Código validado! Tu viaje comenzó, tocá SUBIR AL VEHICULO al abordar.');
  }, [myLiveActiveSolicitud?.id, myLiveActiveSolicitud?.codigoValidado]);

  // Mantener coordenadas de rastreo sincronizadas en vivo cada 3s para mapa de conductor y pasajero
  const liveActiveTrackingTaxi = useMemo(() => {
    if (!activeTrackingTaxi) return null;
    return (
      marketplaceTaxis.find(
        (t) =>
          t.id === activeTrackingTaxi.id ||
          t.userId === activeTrackingTaxi.userId ||
          t.driverName.trim().toLowerCase() === activeTrackingTaxi.driverName.trim().toLowerCase()
      ) || activeTrackingTaxi
    );
  }, [activeTrackingTaxi, marketplaceTaxis]);

  const liveActiveTrackingPassenger = useMemo(() => {
    if (!activeTrackingPassenger) return null;
    const latest = solicitudesList.find((s) => s.id === activeTrackingPassenger.id);
    if (!latest) return activeTrackingPassenger;
    if (
      latest.estado === 'completado' ||
      latest.estado === 'cancelado' ||
      latest.estado === 'anulado'
    ) {
      return null;
    }
    return latest;
  }, [activeTrackingPassenger, solicitudesList]);

  // Transmisión GPS compartida cada 3 segundos hacia Firestore (Chofer en línea + Pasajero con viaje activo)
  const gpsBroadcastContextRef = useRef<{
    userLocation: UserLocation | null;
    isPrestandoServicioTaxi: boolean;
    isDriverOnline: boolean;
    driverIdentifiers: string[];
    activeSolicitudId: string | null;
  }>({
    userLocation: null,
    isPrestandoServicioTaxi: false,
    isDriverOnline: false,
    driverIdentifiers: [],
    activeSolicitudId: null,
  });

  gpsBroadcastContextRef.current = {
    userLocation,
    isPrestandoServicioTaxi,
    isDriverOnline,
    driverIdentifiers: [
      userHabilitacionRecord?.id,
      userHabilitacionRecord?.driverId,
      driverSession?.driverId,
      currentUser.uid,
      currentUser.id,
      driverSession?.driverName,
      currentUser.nombre,
      currentUser.name,
    ].filter(Boolean) as string[],
    activeSolicitudId:
      myLiveActiveSolicitud &&
      (myLiveActiveSolicitud.estado === 'pendiente' ||
        myLiveActiveSolicitud.estado === 'aceptado' ||
        myLiveActiveSolicitud.estado === 'en_camino')
        ? myLiveActiveSolicitud.id
        : null,
  };

  const lastGpsPushSnapshotRef = useRef<{
    driverSig: string;
    driverAt: number;
    pasajeroSig: string;
    pasajeroAt: number;
  }>({
    driverSig: '',
    driverAt: 0,
    pasajeroSig: '',
    pasajeroAt: 0,
  });

  useEffect(() => {
    const pushLiveGpsSync = () => {
      const ctx = gpsBroadcastContextRef.current;
      const loc = ctx.userLocation;
      if (!loc || loc.isSimulated) return;
      const now = Date.now();
      const latRounded = loc.lat.toFixed(4);
      const lngRounded = loc.lng.toFixed(4);

      if (ctx.isPrestandoServicioTaxi && ctx.isDriverOnline && ctx.driverIdentifiers.length > 0) {
        const driverSig = `${ctx.driverIdentifiers[0]}:${latRounded},${lngRounded}:${loc.address || ''}`;
        const prev = lastGpsPushSnapshotRef.current;
        if (driverSig !== prev.driverSig || now - prev.driverAt >= 15000) {
          lastGpsPushSnapshotRef.current.driverSig = driverSig;
          lastGpsPushSnapshotRef.current.driverAt = now;
          actualizarUbicacionChoferGps(ctx.driverIdentifiers, {
            lat: loc.lat,
            lng: loc.lng,
            speed: loc.speed,
            heading: loc.heading,
            accuracy: loc.accuracy,
            zone: loc.address,
          });
        }
      }

      if (ctx.activeSolicitudId) {
        const pasajeroSig = `${ctx.activeSolicitudId}:${latRounded},${lngRounded}`;
        const prev = lastGpsPushSnapshotRef.current;
        if (pasajeroSig !== prev.pasajeroSig || now - prev.pasajeroAt >= 15000) {
          lastGpsPushSnapshotRef.current.pasajeroSig = pasajeroSig;
          lastGpsPushSnapshotRef.current.pasajeroAt = now;
          actualizarUbicacionPasajeroSolicitud(ctx.activeSolicitudId, {
            lat: loc.lat,
            lng: loc.lng,
          });
        }
      }
    };

    pushLiveGpsSync();
    const timer = setInterval(pushLiveGpsSync, GPS_UPDATE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const handlePublishTaxi = (
    listingData: Omit<TaxiListing, 'id' | 'startsAt' | 'endsAt' | 'status' | 'rating' | 'completedRides'>,
    paymentData: Omit<PaymentProof, 'id' | 'createdAt' | 'status'>
  ) => {
    const paymentId = `pay-${Date.now()}`;
    const newPayment: PaymentProof = {
      ...paymentData,
      id: paymentId,
      status: 'pending',
      createdAt: 'Recién',
    };

    if (activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'chofer') {
      showToast(activeRideRoleLock.message);
      return;
    }

    const resolvedSvc: PrestadorServiceType =
      listingData.serviceType ||
      (listingData.esFlete
        ? 'flete'
        : listingData.vehicleType === 'moto' && listingData.bolsoDelivery
        ? 'delivery'
        : listingData.vehicleType === 'moto'
        ? 'moto'
        : 'auto');
    const nextRol: 'chofer_moto' | 'chofer_auto' | 'chofer_delivery' | 'chofer_flete' =
      resolvedSvc === 'delivery'
        ? 'chofer_delivery'
        : resolvedSvc === 'flete'
        ? 'chofer_flete'
        : resolvedSvc === 'moto'
        ? 'chofer_moto'
        : 'chofer_auto';
    setManualPasajeroOverride(false);
    setSessionModeOverride(null);
    try {
      localStorage.removeItem('uppa_manual_pasajero_override');
      localStorage.removeItem('uppa_session_mode_override');
    } catch {}
    setIsPedirTransporteOpen(false);
    switchUserRole(nextRol)
      .then((updated) => {
        setCurrentUser((prev) => {
          const hasCustomPrevName =
            prev.name && prev.name !== 'Comunidad UPPA' && prev.name !== 'Pasajero';
          const nextUser: User = updated
            ? {
                ...updated,
                name: hasCustomPrevName ? prev.name : listingData.driverName || updated.name,
                nombre: hasCustomPrevName ? prev.nombre || prev.name : listingData.driverName || updated.nombre,
                phone: prev.phone || listingData.whatsapp || updated.phone,
                rol: nextRol,
                role: 'driver',
                esChofer: true,
                tipoVehiculo: listingData.vehicleType,
                tipoServicioPrestador: resolvedSvc,
                ...(listingData.sosTelefono ? { sosTelefono: listingData.sosTelefono } : {}),
              }
            : {
                ...prev,
                rol: nextRol,
                role: 'driver',
                esChofer: true,
                tipoVehiculo: listingData.vehicleType,
                tipoServicioPrestador: resolvedSvc,
                name: listingData.driverName || prev.name,
                phone: listingData.whatsapp || prev.phone,
                ...(listingData.sosTelefono ? { sosTelefono: listingData.sosTelefono } : {}),
              };
          try {
            localStorage.setItem('uppa_session_user', JSON.stringify(nextUser));
          } catch {}
          return nextUser;
        });
      })
      .catch(() => {});

    setPayments((prev) => [newPayment, ...prev]);
    setActiveTab('taxi');
    showToast(`Datos y comprobante de ${listingData.driverName} guardados. Tocá "Entendido / Cerrar" para habilitar tu servicio.`);
  };

  const activateDriverSessionInApp = (
    session: ActiveDriverSession,
    redirectTab: 'taxi' | 'keep' = 'taxi'
  ) => {
    if (activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'chofer') {
      showToast(activeRideRoleLock.message);
      return;
    }
    playMicroSound('payment_done');
    setManualPasajeroOverride(false);
    setSessionModeOverride(null);
    try {
      localStorage.removeItem('uppa_manual_pasajero_override');
      localStorage.removeItem('uppa_session_mode_override');
    } catch {}
    setDriverSession(session);
    setDriverDisponibilidadState('desocupado');
    setCurrentUser((prev) => {
      const resolvedSessSvc: PrestadorServiceType =
        session.serviceType ||
        (session.esFlete
          ? 'flete'
          : session.bolsoDelivery
          ? 'delivery'
          : session.vehicleType === 'moto'
          ? 'moto'
          : 'auto');
      const resolvedSessRol: 'chofer_moto' | 'chofer_auto' | 'chofer_delivery' | 'chofer_flete' =
        resolvedSessSvc === 'delivery'
          ? 'chofer_delivery'
          : resolvedSessSvc === 'flete'
          ? 'chofer_flete'
          : resolvedSessSvc === 'moto'
          ? 'chofer_moto'
          : 'chofer_auto';
      const updatedUser: User = {
        ...prev,
        role: 'driver',
        rol: resolvedSessRol,
        esChofer: true,
        tipoVehiculo: session.vehicleType,
        tipoServicioPrestador: resolvedSessSvc,
        name: session.driverName,
        nombre: session.driverName,
        phone: session.whatsapp,
        ...(session.sosTelefono ? { sosTelefono: session.sosTelefono } : {}),
      };
      try {
        localStorage.setItem('uppa_session_user', JSON.stringify(updatedUser));
      } catch {}
      return updatedUser;
    });
    const activateKeys = [
      session.driverId,
      session.driverName,
      session.whatsapp,
      currentUser.id,
      currentUser.uid,
      currentUser.name,
      currentUser.phone,
    ].filter(Boolean) as string[];
    activateKeys.forEach((k) => setDriverDisponibilidad(k, 'desocupado'));
    syncDriverDisponibilidadToFirestore(activateKeys, 'desocupado').catch(() => {});
    if (redirectTab === 'taxi') {
      setActiveTab('taxi');
    }
    showToast(
      session.serviceType === 'flete' || session.esFlete
        ? `¡Servicio de Flete Habilitado! Temporizador de ${session.hoursPaid}h activo y WhatsApp directo disponible.`
        : session.serviceType === 'delivery' || session.bolsoDelivery
        ? `¡Servicio de Delivery Habilitado! Temporizador de ${session.hoursPaid}h activo y WhatsApp directo disponible.`
        : `¡Servicio de Chofer Habilitado! Temporizador de ${session.hoursPaid}h activo y estado Disponible.`
    );
  };

  const handleSendMessage = (channel: ChatMessage['channel'], text: string) => {
    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      channel,
      userId: currentUser.id,
      userName: currentUser.name,
      content: text,
      timestamp: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      sentiment: text.toLowerCase().includes('demora') || text.toLowerCase().includes('tarde') ? 'negative' : 'neutral',
      mapEventId: contextEventForChat?.id,
    };
    setMessages((prev) => [...prev, newMsg]);
  };

  const handleApprovePayment = (paymentId: string) => {
    setPayments((prev) =>
      prev.map((p) => (p.id === paymentId ? { ...p, status: 'approved', approvedAt: 'Recién' } : p))
    );
    showToast('Pago luciaveronicag aprobado');
  };

  const handleRejectPayment = (paymentId: string) => {
    setPayments((prev) =>
      prev.map((p) => (p.id === paymentId ? { ...p, status: 'rejected' } : p))
    );
    showToast('Pago rechazado');
  };

  const handleDeleteEvent = (eventId: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== eventId));
    showToast('Evento eliminado');
  };

  const handleVerifyEvent = (eventId: string) => {
    setEvents((prev) =>
      prev.map((e) => (e.id === eventId ? { ...e, isVerified: true } : e))
    );
    showToast('Evento verificado');
  };

  const handleToggleAd = (adId: string) => {
    setAds((prev) =>
      prev.map((a) => (a.id === adId ? { ...a, isActive: !a.isActive } : a))
    );
  };

  const handleBroadcastAlert = (title: string, description: string) => {
    const now = Date.now();
    const cleanTitle = title.trim() || 'Alerta Oficial UPPA';
    const cleanDesc = description.trim();
    const alertChatText = cleanDesc
      ? `🚨 [ALERTA OFICIAL UPPA] ${cleanTitle} — ${cleanDesc}`
      : `🚨 [ALERTA OFICIAL UPPA] ${cleanTitle}`;

    lastLocalAdminAlertRef.current = { text: alertChatText, at: now };

    // 1. Mostrar cartel destacado de 5 segundos en la sección del Mapa
    triggerMapAdminAlertCartel(`admin-alert-${now}`, cleanTitle, cleanDesc);

    // 2. Disparar alerta sonora y notificación Web Push
    triggerInAppPushNotification(
      cleanTitle,
      cleanDesc || 'Comunicado oficial de Administración UPPA',
      'admin'
    );

    // 3. Publicar automáticamente en el Chat General (todos los usuarios conectados)
    enviarMensajeChat('todos', {
      usuarioId: currentUser.uid || currentUser.id || 'usr-admin',
      nombreUsuario: 'Administración UPPA',
      texto: alertChatText,
      rol: 'administrador',
      avatarUrl: currentUser.avatarUrl,
    }).catch((err) => console.warn('Admin alert chat broadcast notice:', err));

    const adminChatNotice: ChatMessage = {
      id: `msg-admin-${now}`,
      channel: 'general',
      userId: currentUser.uid || currentUser.id || 'usr-admin',
      userName: 'Administración UPPA',
      content: alertChatText,
      timestamp: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      sentiment: 'neutral',
    };
    setMessages((prev) => [...prev, adminChatNotice]);

    showToast('Alerta oficial enviada al Mapa (5s) y al Chat General');
  };

  const handleOpenContextualChat = (event: MapEvent) => {
    const resolvedStreet =
      event.streetAddress ||
      resolvedEventStreets[event.id] ||
      getCachedStreetName(event.lat, event.lng) ||
      undefined;
    setContextEventForChat(resolvedStreet ? { ...event, streetAddress: resolvedStreet } : event);
    setActiveTab('chat');
  };

  // Pantalla de Carga Inicial con Logo Oficial UPPA
  if (showSplash) {
    return <SplashScreen onFinish={() => setShowSplash(false)} />;
  }

  // Si Firebase Auth está inicializando la verificación de sesión
  if (isAuthLoading) {
    return <UppaAccessLoader label="Cargando acceso UPPA..." />;
  }

  // Autenticación Requerida al Inicio para acceder a todas las funcionalidades
  if (!isLoggedIn) {
    return (
      <>
        <GlobalHoverTooltip />
        <Suspense fallback={<UppaAccessLoader label="Cargando acceso UPPA..." />}>
          <LoginPage
            onLogin={(user) => {
              setIsAdminPinUnlocked(false);
              try {
                sessionStorage.removeItem('uppa_admin_unlocked');
                localStorage.setItem('uppa_session_user', JSON.stringify(user));
              } catch {}
              setCurrentUser(user);
              setIsLoggedIn(true);
              showToast(`¡Bienvenido a UPPA, ${user.name}!`);
            }}
            onExploreGuest={() => {
              showToast('La autenticación es obligatoria para acceder a las funcionalidades');
            }}
          />
        </Suspense>
      </>
    );
  }

  return (
    <div className="relative flex flex-col uppa-app-shell w-full max-w-full bg-[#101114] text-white overflow-hidden font-sans">
      <GlobalHoverTooltip />

      {/* Pop-up exclusivo de 10 segundos para el prestador cuando el pasajero recibe su código */}
      {driverCodePopup && (
        <div
          role="alertdialog"
          aria-label="Código facilitado por el pasajero"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-[65] w-[calc(100vw-1.5rem)] max-w-md pointer-events-auto uppa-card-enter"
        >
          <div className="uppa-glass-ios rounded-2xl border-2 border-[#FFF19A] shadow-[0_12px_32px_rgba(0,0,0,0.7)] p-3.5 text-white space-y-2.5">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#FFF19A] text-[#101114] flex items-center justify-center shrink-0 border border-[#101114]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-[13px] font-black text-[#FFF19A] leading-snug tracking-wide">
                    {driverCodePopup.solicitud.viajeCompartido
                      ? 'CODIGO DE VIAJE COMPARTIDO FACILITADO POR VIAJANTE'
                      : 'CODIGO PARA TAXIS & MOTOS FACILITADO POR EL PASAJERO'}
                  </p>
                  <p className="text-[11px] text-white/90 mt-0.5 truncate">
                    {driverCodePopup.solicitud.viajeCompartido ? 'Viajantes:' : 'Pasajero:'}{' '}
                    <strong className="text-[#B7F36B]">{driverCodePopup.pasajeroNombre}</strong>
                  </p>
                  <p className="text-[10px] text-[#9299A5] truncate">
                    {driverCodePopup.origen} ➔ {driverCodePopup.destino}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDriverCodePopup(null)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                title="Cerrar aviso"
                aria-label="Cerrar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('taxi');
                  setDriverCodePopup(null);
                }}
                className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#B7F36B] hover:brightness-95 text-[#101114] border border-[#101114] text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer"
                title="Ir a Taxis & Motos para ingresar y validar el código"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Ingresar y Validar Código en Taxis &amp; Motos</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up inteligente global para el pasajero cuando el prestador aceptó y necesita el código de viaje (visible en cualquier sección) */}
      {passengerPendingCodeSolicitud &&
        !dismissedPassengerCodePopupIds.includes(passengerPendingCodeSolicitud.id) && (
          <PassengerCodeAlertPopup
            solicitud={passengerPendingCodeSolicitud}
            matchedDriver={matchedLiveDriver}
            isBlinking={
              !silencedPassengerCodeBlinkIds.includes(passengerPendingCodeSolicitud.id)
            }
            onDeactivateBlink={() =>
              handleDeactivatePassengerCodeBlink(passengerPendingCodeSolicitud.id)
            }
            onDismiss={() => {
              handleDeactivatePassengerCodeBlink(passengerPendingCodeSolicitud.id);
              setDismissedPassengerCodePopupIds((prev) =>
                prev.includes(passengerPendingCodeSolicitud.id)
                  ? prev
                  : [...prev, passengerPendingCodeSolicitud.id]
              );
            }}
            onGoToTaxiTab={() => {
              handleDeactivatePassengerCodeBlink(passengerPendingCodeSolicitud.id);
              setActiveTab('taxi');
            }}
            senderName={currentUser.nombre || currentUser.name}
          />
        )}

      {/* Panel de Despacho Rápido SOS (se abre automáticamente por comando de voz "SOS") */}
      <AnimatePresence>
        {sosOverlayOpen && (
          <motion.div
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="alertdialog"
            aria-label="Emergencia SOS activada"
            className="fixed top-20 left-1/2 -translate-x-1/2 z-[85] w-[92vw] max-w-sm rounded-3xl bg-[#2A0505]/95 border-2 border-[#FF3B3B] shadow-[0_18px_50px_rgba(220,0,0,0.45)] backdrop-blur-xl p-4 text-white"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#E50000] border border-white/60 flex items-center justify-center shrink-0">
                  <PhoneCall className="w-5 h-5 text-white animate-pulse" strokeWidth={2.5} />
                </div>
                <div>
                  <p className="text-sm font-black tracking-wide text-white">SOS ACTIVADO</p>
                  <p className="text-[11px] text-red-100/90 leading-snug">
                    {activeSosTarget.whatsappUrl
                      ? sosPopupBlockedHint
                        ? 'En la vista previa tocá "Auxilio" o permití ventanas emergentes para abrir WhatsApp (en el enlace directo abre solo):'
                        : 'Decí "Auxilio" (WhatsApp con tu ubicación) o "Llamar 911":'
                      : sosNoWhatsappStage === 'notice_1'
                      ? 'Sin WhatsApp SOS (aviso 1/2): pasando al 911…'
                      : sosNoWhatsappStage === 'notice_2'
                      ? 'Sin WhatsApp SOS (aviso 2/2): silencio y pasando al 911…'
                      : sosNoWhatsappStage === 'silent_911'
                      ? 'Silencio · Pasando al 911. Tocá "Llamar 911" si no abre solo:'
                      : 'Decí "Llamar 911" o cargá un contacto SOS para usar "Auxilio":'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearSosPopupBlockedTimer();
                  cancelSosNoWhatsappSequence(true);
                  stopAllAnnouncementsNow();
                  setSosPopupBlockedHint(false);
                  setSosOverlayOpen(false);
                }}
                aria-label="Cerrar panel SOS"
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/90 text-xs font-bold shrink-0"
              >
                ✕
              </button>
            </div>
            <div className="mt-3 flex gap-2">
              {activeSosTarget.whatsappUrl ? (
                <a
                  ref={sosAuxilioLinkRef}
                  href={activeSosTarget.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    clearSosPopupBlockedTimer();
                    cancelSosNoWhatsappSequence(true);
                    setSosPopupBlockedHint(false);
                    triggerAuxilioFlash();
                    try {
                      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                        void navigator.clipboard.writeText(activeSosTarget.messageText).catch(() => {});
                      }
                    } catch {}
                  }}
                  className={`flex-1 py-2.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black text-center flex items-center justify-center gap-1.5 transition-all ${
                    sosPopupBlockedHint
                      ? 'ring-2 ring-[#FFF19A] scale-[1.03] bg-emerald-500 animate-pulse'
                      : sosAuxilioFlash
                      ? 'ring-2 ring-white scale-[1.03] bg-emerald-500'
                      : ''
                  }`}
                >
                  Auxilio
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    showToast(
                      'Cargá un contacto SOS opcional en tu ficha de Pasajero, Viajante o Prestador para habilitar Auxilio por WhatsApp.'
                    )
                  }
                  className="flex-1 py-2.5 px-3 rounded-2xl bg-emerald-900/60 border border-emerald-400/30 text-emerald-100/75 text-xs font-black text-center flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  Auxilio
                </button>
              )}
              <a
                ref={sosCall911LinkRef}
                href="tel:911"
                onClick={() => {
                  cancelSosNoWhatsappSequence(true);
                  stopAllAnnouncementsNow();
                }}
                className={`flex-1 py-2.5 px-3 rounded-2xl bg-white text-[#9B0000] hover:bg-red-50 text-xs font-black text-center flex items-center justify-center gap-1.5 transition-all ${
                  !activeSosTarget.whatsappUrl && sosNoWhatsappStage === 'silent_911'
                    ? 'ring-2 ring-[#FFF19A] scale-[1.03] animate-pulse'
                    : ''
                }`}
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Llamar 911
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key={toastMessage}
            initial={{ opacity: 0, y: -10, scale: 0.94, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, scale: 0.94, filter: 'blur(8px)' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-16 left-1/2 -translate-x-1/2 z-[70] uppa-glass-ios border-2 border-[#FFF19A]/85 px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 text-white max-w-[92vw]"
          >
            <Sparkles className="w-4 h-4 text-[#FFF19A] shrink-0 animate-pulse" />
            <span className="truncate">{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Eventos Push en Pantalla */}
      {(() => {
        const visiblePushEvents = screenPushEvents.filter(
          (ev) => !(ev.type === 'chat' && (activeTab === 'taxi' || activeTab === 'chat'))
        );
        if (visiblePushEvents.length === 0) return null;
        return (
          <aside aria-label="Eventos en tiempo real" className="fixed top-16 right-3 sm:right-6 z-[58] max-w-sm w-[calc(100vw-1.5rem)] sm:w-88 space-y-2 pointer-events-none">
            {visiblePushEvents.slice(0, 4).map((ev) => {
              const remainingMs = Math.max(0, (ev.exposureExpiresAt || 0) - Date.now());
              const remainingSec = Math.floor(remainingMs / 1000);
              const min = Math.floor(remainingSec / 60);
              const sec = remainingSec % 60;
              const formattedTime =
                ev.type === 'chat'
                  ? `${(remainingMs / 1000).toFixed(1)}s`
                  : `${min}:${sec.toString().padStart(2, '0')}`;

              const badgeBg =
                ev.type === 'reporte'
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                  : ev.type === 'transporte'
                  ? 'bg-[#B7F36B]/15 border-[#B7F36B]/60 text-[#B7F36B]'
                  : ev.type === 'admin'
                  ? 'bg-[#FFF19A]/15 border-[#FFF19A]/60 text-[#FFF19A]'
                  : 'bg-white/10 border-white/20 text-white';

              const icon =
                ev.type === 'reporte'
                  ? '💥'
                  : ev.type === 'transporte'
                  ? '🚕'
                  : ev.type === 'admin'
                  ? '🛡️'
                  : '💬';

              return (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-2xl uppa-glass-ios pointer-events-auto space-y-2 uppa-blur-motion"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-base">{icon}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${badgeBg}`}>
                        {ev.type}
                      </span>
                      <h4 className="text-xs font-extrabold text-white line-clamp-1">{ev.title}</h4>
                    </div>
                    <button
                      onClick={() => setScreenPushEvents((prev) => prev.filter((p) => p.id !== ev.id))}
                      className="text-[#9299A5] hover:text-white p-1.5 rounded-lg bg-[#101114] border border-white/10 cursor-pointer shrink-0"
                      title="Cerrar"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-[11px] text-[#9299A5] leading-snug">{ev.body}</p>

                  <div className="flex items-center justify-between text-[10px] text-[#9299A5] pt-1.5 border-t border-white/10 font-mono">
                    <span className="flex items-center gap-1 text-[#FFF19A] font-bold">
                      <Clock className="w-3 h-3 text-[#FFF19A]" />
                      <span>Exposición: {formattedTime}</span>
                    </span>
                    <span className="text-[9px] text-[#9299A5]">Aviso en vivo</span>
                  </div>
                </div>
              );
            })}
          </aside>
        );
      })()}

      {/* Alerta / Recordatorio de email pendiente de autenticar */}
      {isLoggedIn &&
        !isEmailVerified &&
        (authUser?.email || currentUser.email) &&
        !(authUser?.email || currentUser.email).includes('guest') && (
        <div className="bg-[#202329] border-b border-[#FFF19A]/45 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-white z-40">
          <button
            type="button"
            onClick={() => {
              playMicroSound('ui_tap');
              setAuthModalDefaultMode('profile');
              setEmailVerificationFocusTick((n) => n + 1);
              setIsAuthModalOpen(true);
            }}
            title="Verificar correo en Mi Perfil"
            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
          >
            <Mail className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
            <span className="truncate text-[#9299A5] group-hover:text-white transition-colors">
              Correo <strong className="text-white">{authUser?.email || currentUser.email}</strong> pendiente de verificación.
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              playMicroSound('ui_tap');
              setAuthModalDefaultMode('profile');
              setEmailVerificationFocusTick((n) => n + 1);
              setIsAuthModalOpen(true);
            }}
            title="Verificar correo"
            className="text-[11px] font-black bg-[#FFF19A] text-[#101114] hover:brightness-95 cursor-pointer shrink-0 px-2.5 py-1 rounded-lg border border-[#101114] active:scale-95 transition-all"
          >
            Verificar Mail
          </button>
        </div>
      )}

      {/* Top Navigation Header — Luxury Dark Frosted Glass Automotive */}
      <header className="min-h-[calc(3rem+env(safe-area-inset-top,0px))] h-[calc(3rem+env(safe-area-inset-top,0px))] sm:min-h-[calc(3.5rem+env(safe-area-inset-top,0px))] sm:h-[calc(3.5rem+env(safe-area-inset-top,0px))] w-full max-w-full px-1.5 sm:px-4 safe-area-pt uppa-frosted-bar border-b border-white/15 flex items-center justify-between gap-1 sm:gap-3 shrink-0 z-[49]">
        {/* Brand: Solo el texto UPPA sin icono + Indicador luminoso rojo de solicitud de transporte */}
        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 min-w-0">
          <button
            onClick={() => setActiveTab('map')}
            title="Ir al Mapa"
            className="flex items-center min-h-[38px] sm:min-h-[44px] px-0.5 sm:px-1 cursor-pointer active:scale-95 transition-transform shrink-0"
          >
            <span className="text-base min-[375px]:text-lg sm:text-xl font-black tracking-wider sm:tracking-widest bg-gradient-to-r from-white via-white to-[#FFF19A] bg-clip-text text-transparent font-display drop-shadow-[0_2px_10px_rgba(255,241,154,0.2)]">
              UPPA
            </span>
          </button>

          {!isDriverBlockedForNewRequests && activePendingTransportRequests.length > 0 && (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setActiveTab('taxi');
              }}
              title={`Pasajero solicitando transporte (${activePendingTransportRequests.length}) · Ir a Taxis & Motos`}
              aria-label="Pasajero solicitando transporte"
              className="relative min-h-[30px] sm:min-h-[34px] px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-red-600/25 backdrop-blur-md border-2 border-red-400 hover:bg-red-600/40 text-red-100 flex items-center gap-1 sm:gap-1.5 cursor-pointer active:scale-95 transition-all shrink-0 shadow-[0_0_16px_rgba(239,68,68,0.6)]"
            >
              <span className="relative flex h-2 w-2 sm:h-2.5 sm:w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-95" />
                <span className="relative inline-flex rounded-full h-2 w-2 sm:h-2.5 sm:w-2.5 bg-red-500" />
              </span>
              <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wide whitespace-nowrap">
                <span className="sm:hidden tabular-nums">{activePendingTransportRequests.length}</span>
                <span className="hidden sm:inline">Pasajero solicitando ({activePendingTransportRequests.length})</span>
              </span>
            </button>
          )}
        </div>

        {/* Route status indicator + Personas conectadas en la plataforma */}
        {(() => {
          const headerIndicator = isTrainCorridorActive
            ? {
                key: 'tren-mitre',
                lineLabel: 'Tren Mitre',
                shortMobileLabel: 'Mitre',
                routeLabel: 'V. Ballester ↔ Zárate',
                dotClass: 'bg-[#38bdf8] shadow-[0_0_10px_rgba(56,189,248,0.95)]',
                routeTextClass: 'text-[#38bdf8]',
              }
            : activeCorridor === 'linea-194'
            ? {
                key: 'linea-194',
                lineLabel: 'Línea 194',
                shortMobileLabel: '194',
                routeLabel: 'Zárate ↔ Once',
                dotClass: 'bg-[#f97316] shadow-[0_0_10px_rgba(249,115,22,0.95)]',
                routeTextClass: 'text-[#fb923c]',
              }
            : activeCorridor === 'linea-204'
            ? {
                key: 'linea-204',
                lineLabel: 'Línea 204',
                shortMobileLabel: '204',
                routeLabel: 'Zárate ↔ Escobar',
                dotClass: 'bg-[#6366f1] shadow-[0_0_10px_rgba(99,102,241,0.95)]',
                routeTextClass: 'text-[#818cf8]',
              }
            : activeCorridor === 'lima-zarate'
            ? {
                key: 'lima-zarate',
                lineLabel: 'Colectivos',
                shortMobileLabel: 'Lima',
                routeLabel: 'Lima ↔ Zárate',
                dotClass: 'bg-[#f43f5e] shadow-[0_0_10px_rgba(244,63,94,0.95)]',
                routeTextClass: 'text-[#fb7185]',
              }
            : activeCorridor === 'zarate-lujan'
            ? {
                key: 'zarate-lujan',
                lineLabel: 'Línea 228',
                shortMobileLabel: '228 Luj',
                routeLabel: 'Zárate ↔ Luján',
                dotClass: 'bg-[#e879f9] shadow-[0_0_10px_rgba(232,121,249,0.95)]',
                routeTextClass: 'text-[#e879f9]',
              }
            : activeCorridor === 'zarate-escobar'
            ? {
                key: 'zarate-escobar',
                lineLabel: 'Línea 228',
                shortMobileLabel: '228 Esc',
                routeLabel: 'Zárate ↔ Escobar',
                dotClass: 'bg-[#10b981] shadow-[0_0_10px_rgba(16,185,129,0.95)]',
                routeTextClass: 'text-[#34d399]',
              }
            : {
                key: 'zarate-campana',
                lineLabel: 'Línea 228',
                shortMobileLabel: '228',
                routeLabel: 'Zárate ↔ Campana',
                dotClass: 'bg-[#22d3ee] shadow-[0_0_10px_rgba(34,211,238,0.95)]',
                routeTextClass: 'text-[#22d3ee]',
              };

          return (
            <div
              className="h-8 sm:h-10 flex items-center gap-1 sm:gap-2.5 px-1.5 sm:px-3 rounded-xl bg-white/[0.06] backdrop-blur-md border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] text-xs min-w-0 shrink"
              title={`${headerIndicator.lineLabel} (${headerIndicator.routeLabel}) · ${connectedUsersCount} ${
                connectedUsersCount === 1 ? 'persona conectada' : 'personas conectadas'
              } en la plataforma`}
              aria-label={`${headerIndicator.lineLabel} ${headerIndicator.routeLabel}, ${connectedUsersCount} ${
                connectedUsersCount === 1 ? 'persona conectada' : 'personas conectadas'
              }`}
            >
              {/* Mobile: punto de color + nombre corto de la línea conectada */}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={headerIndicator.key}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0"
                >
                  <span
                    className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 transition-colors duration-200 ${headerIndicator.dotClass}`}
                  />
                  <span
                    className={`sm:hidden text-[9.5px] font-black leading-none whitespace-nowrap max-w-[44px] truncate ${headerIndicator.routeTextClass}`}
                  >
                    {headerIndicator.shortMobileLabel}
                  </span>
                  <div className="hidden sm:flex flex-col justify-center leading-none min-w-0">
                    <span className="font-extrabold text-white text-[11px] leading-none truncate">
                      {headerIndicator.lineLabel}
                    </span>
                    <span
                      className={`text-[10px] font-bold tracking-tight leading-none mt-0.5 truncate ${headerIndicator.routeTextClass}`}
                    >
                      {headerIndicator.routeLabel}
                    </span>
                  </div>
                </motion.div>
              </AnimatePresence>

              <span className="h-3.5 sm:h-5 w-px bg-white/15 shrink-0" aria-hidden="true" />

              {/* Cantidad de usuarios conectados */}
              <div className="flex flex-col items-center justify-center leading-none shrink-0">
                <div className="flex items-center gap-0.5 sm:gap-1 text-[#B7F36B] font-mono font-black text-[11px] sm:text-xs leading-none tabular-nums">
                  <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#B7F36B] shrink-0" />
                  <span>{connectedUsersCount}</span>
                </div>
                <span className="hidden sm:inline text-[9px] text-[#9299A5] font-semibold tracking-tight leading-none mt-0.5 whitespace-nowrap">
                  conectados
                </span>
              </div>
            </div>
          );
        })()}

        {/* Right Actions */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Opción inteligente de bajar/instalar la App UPPA (solo visible en web cuando NO está instalada) */}
          <PWAInstallButton variant="header" />

          {/* Clima GPS compacto: temperatura en números + icono dinámico de probabilidad de lluvia */}
          <WeatherDynamicBadge
            weather={gpsWeather}
            tooltipPlacement="bottom"
            tooltipAlign="right"
            variant="header"
          />

          {/* Menú de 3 puntos: Prestar Servicio / Pedir Transporte Alternativo */}
          <div
            className="relative"
            ref={headerMenuRef}
            onMouseEnter={() => setIsHeaderMenuHovered(true)}
            onMouseLeave={() => setIsHeaderMenuHovered(false)}
          >
            <button
              onClick={() => {
                setIsProfileDropdownOpen(false);
                setIsHeaderMenuOpen((prev) => !prev);
              }}
              onFocus={() => setIsHeaderMenuHovered(true)}
              onBlur={() => setIsHeaderMenuHovered(false)}
              className="h-9 w-9 min-[375px]:h-10 min-[375px]:w-10 sm:h-11 sm:w-11 rounded-xl bg-white/[0.06] backdrop-blur-md border border-white/20 hover:border-[#FFF19A]/70 hover:bg-white/12 flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
              title="Más opciones"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isHeaderMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-68 max-w-[calc(100vw-1rem)] rounded-2xl uppa-glass-ios p-2 z-50 uppa-blur-pop space-y-1">
                <PWAInstallButton
                  variant="menu"
                  onAction={() => {
                    setIsHeaderMenuOpen(false);
                    setIsHeaderMenuHovered(false);
                  }}
                />
                <button
                  disabled={activeRideRoleLock.isLocked || Boolean(myDriverActiveRide)}
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    setIsHeaderMenuHovered(false);
                    handleRequestPrestarServicio('transfer');
                  }}
                  title={
                    activeRideRoleLock.isLocked || Boolean(myDriverActiveRide)
                      ? 'Bloqueado hasta que finalice el proceso del viaje actual'
                      : 'Prestar Servicio (Auto Taxi o Moto Taxi)'
                  }
                  className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-between gap-2.5 transition-all border ${
                    activeRideRoleLock.isLocked || Boolean(myDriverActiveRide)
                      ? 'text-[#9299A5] bg-[#101114]/70 border-amber-400/35 opacity-60 cursor-not-allowed'
                      : 'text-[#101114] bg-[#B7F36B] hover:brightness-95 border-[#101114] cursor-pointer'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {activeRideRoleLock.isLocked || Boolean(myDriverActiveRide) ? (
                      <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                    ) : (
                      <div className="flex items-center gap-0.5">
                        <Bike className="w-4 h-4 text-[#101114]" />
                        <Car className="w-4 h-4 text-[#101114]" />
                      </div>
                    )}
                    <span>Prestar Servicio</span>
                  </span>
                  {(activeRideRoleLock.isLocked || Boolean(myDriverActiveRide)) && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/40 text-[9px] font-black uppercase">
                      En viaje
                    </span>
                  )}
                </button>

                <button
                  disabled={activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud)}
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    setIsHeaderMenuHovered(false);
                    handleRequestPedirTransporte();
                  }}
                  title={
                    activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud)
                      ? 'Bloqueado hasta que finalice el proceso del viaje actual'
                      : 'Pedir Auto o Moto (Modo Pasajero)'
                  }
                  className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-between gap-2.5 transition-all border ${
                    activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud)
                      ? 'text-[#9299A5] bg-[#101114]/70 border-amber-400/35 opacity-60 cursor-not-allowed'
                      : 'text-[#101114] bg-[#FFF19A] hover:brightness-95 border-[#101114] cursor-pointer'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud) ? (
                      <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                    ) : (
                      <Zap className="w-4 h-4 fill-[#101114] text-[#101114]" />
                    )}
                    <span>Pedir Transporte Alternativo</span>
                  </span>
                  {(activeRideRoleLock.isLocked || Boolean(myLiveActiveSolicitud)) && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/40 text-[9px] font-black uppercase">
                      En viaje
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    setIsHeaderMenuHovered(false);
                    handleSwitchRoleInSession('viajante');
                  }}
                  title={
                    activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'viajante'
                      ? activeRideRoleLock.message
                      : 'Viajante (Ver Viajes Compartidos y agendar viajes en 2° plano)'
                  }
                  className={`w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-between gap-2.5 transition-all cursor-pointer border ${
                    isViajanteProfile
                      ? 'bg-sky-400 text-[#101114] border-[#101114]'
                      : activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'viajante'
                      ? 'text-[#9299A5] bg-[#101114]/70 border-amber-400/35 opacity-75'
                      : 'text-sky-300 bg-[#101114] hover:bg-sky-500/15 border-sky-400/55'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'viajante' ? (
                      <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                    ) : (
                      <Users className={`w-4 h-4 shrink-0 ${isViajanteProfile ? 'text-[#101114]' : 'text-sky-400'}`} />
                    )}
                    <span>Viajante (Viaje Compartido)</span>
                  </span>
                  {isViajanteProfile ? (
                    <span className="px-1.5 py-0.5 rounded bg-[#101114] text-sky-300 text-[9px] font-black uppercase">
                      Activo
                    </span>
                  ) : activeRideRoleLock.isLocked ? (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/40 text-[9px] font-black uppercase">
                      En viaje
                    </span>
                  ) : null}
                </button>

                <button
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    setIsHeaderMenuHovered(false);
                    setActiveTab('tren');
                  }}
                  title="Servicio Inteligente de Trenes (Línea Mitre · Campana / Zárate / Retiro)"
                  className="w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl text-xs font-black text-[#FFF19A] bg-[#101114] hover:bg-sky-500/15 border border-sky-400/50 flex items-center gap-2.5 transition-all cursor-pointer"
                >
                  <TrainFront className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Servicio Inteligente de Trenes</span>
                </button>

                <button
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    setIsHeaderMenuHovered(false);
                    setActiveTab('chat');
                  }}
                  title="Chat Comunitario en tiempo real"
                  className="w-full min-h-[44px] text-left px-3 py-2.5 rounded-xl text-xs font-black text-white bg-[#101114] hover:border-[#FFF19A] border border-white/20 flex items-center justify-between gap-2.5 transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <MessageSquare className="w-4 h-4 text-[#FFF19A] shrink-0" />
                    <span>Chat Comunitario</span>
                  </span>
                  {communityChatList.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/40 text-[10px] font-mono font-bold">
                      {communityChatList.length}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Indicador Azul Titilante Exclusivo del Administrador al lado del Perfil Superior */}
          {isAdminViewer && pendingAdminHabilitaciones.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              title={`Habilitar (${pendingAdminHabilitaciones.length}): ir a Admin`}
              aria-label="Indicador de habilitación pendiente para Administrador"
              className="relative min-h-[44px] px-2.5 py-1.5 rounded-xl bg-[#202329] border-2 border-blue-400 text-blue-200 hover:bg-blue-500/15 flex items-center gap-2 cursor-pointer transition-all shrink-0"
            >
              <span className="relative flex h-3 w-3 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-90" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500 shadow-[0_0_10px_#3b82f6]" />
              </span>
              <span className="text-[11px] font-black text-blue-200 hidden sm:inline whitespace-nowrap">
                Habilitar ({pendingAdminHabilitaciones.length})
              </span>
              <span className="text-[11px] font-black text-blue-200 sm:hidden font-mono">
                {pendingAdminHabilitaciones.length}
              </span>
            </button>
          )}

          {isLoggedIn ? (
            <div className="relative" ref={profileDropdownRef}>
              {(() => {
                const ActiveRoleIcon = activeProfileRoleVisual.Icon;
                return (
                  <button
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      setIsHeaderMenuHovered(false);
                      setIsProfileDropdownOpen((prev) => !prev);
                    }}
                    className={`relative min-h-[38px] sm:min-h-[44px] px-1 min-[375px]:px-1.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-xs cursor-pointer flex items-center gap-1 sm:gap-2 transition-all border backdrop-blur-md whitespace-nowrap shrink-0 ${activeProfileRoleVisual.buttonClass}`}
                    title={`Mi Perfil · Rol activo: ${activeProfileRoleVisual.roleLabel}`}
                    aria-label={`Mi Perfil · Rol activo: ${activeProfileRoleVisual.roleLabel}`}
                  >
                    {/* Ícono del rol elegido con contornos iluminados */}
                    <span
                      className={`relative w-6 h-6 sm:w-7 sm:h-7 rounded-lg border flex items-center justify-center shrink-0 transition-all ${activeProfileRoleVisual.iconBoxClass}`}
                    >
                      <ActiveRoleIcon
                        className={`w-4 h-4 stroke-[2.3] ${activeProfileRoleVisual.iconGlowClass}`}
                      />
                      {isDriverUser && isDriverHabilitado && driverDisponibilidad === 'ocupado' && (
                        <span
                          className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#FFF19A] border border-[#101114] shadow-[0_0_8px_rgba(255,241,154,0.95)]"
                          aria-hidden="true"
                        />
                      )}
                    </span>

                    <span className="text-xs font-extrabold text-white max-w-[110px] truncate hidden md:inline">
                      {currentUser.name}
                    </span>

                    {/* Badge en el botón del perfil */}
                    {isViajanteProfile && !isDriverUser && (
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#101114] hidden sm:inline px-2 py-0.5 rounded-md bg-sky-300">
                        VIAJANTE
                      </span>
                    )}

                    {isDriverUser && isDriverHabilitado && (
                      driverDisponibilidad === 'ocupado' ? (
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#101114] hidden sm:inline px-2 py-0.5 rounded-md bg-[#FFF19A]">
                          OCUPADO
                        </span>
                      ) : driverDisponibilidad === 'en_pausa' ? (
                        <span className="text-[10px] font-black uppercase tracking-wider text-white hidden sm:inline px-2 py-0.5 rounded-md bg-[#2A2E37] border border-white/25">
                          EN PAUSA
                        </span>
                      ) : (
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#101114] hidden sm:inline px-2 py-0.5 rounded-md bg-[#B7F36B]">
                          DISPONIBLE
                        </span>
                      )
                    )}

                    {isDriverUser && !isDriverHabilitado && (
                      <span className="text-[10px] font-bold text-[#FFF19A] hidden sm:inline px-1.5 py-0.5 rounded bg-[#101114] border border-[#FFF19A]/40">
                        Pendiente
                      </span>
                    )}

                    <ChevronDown className={`w-3.5 h-3.5 opacity-85 shrink-0 transition-transform duration-200 ${isProfileDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                );
              })()}

              {/* Menú Desplegable del Perfil */}
              {isProfileDropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-4.5rem)] overflow-y-auto rounded-2xl uppa-glass-ios p-3.5 z-50 uppa-blur-pop space-y-3">
                  {/* Encabezado con datos del usuario */}
                  <div className="flex items-center gap-3 pb-3 border-b border-white/10">
                    {(() => {
                      const ActiveRoleIcon = activeProfileRoleVisual.Icon;
                      return (
                        <div
                          className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-all ${activeProfileRoleVisual.iconBoxClass}`}
                        >
                          <ActiveRoleIcon
                            className={`w-5 h-5 stroke-[2.25] ${activeProfileRoleVisual.iconGlowClass}`}
                          />
                        </div>
                      );
                    })()}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-white truncate">
                        {currentUser.name || 'Mi Perfil'}
                      </p>
                      <p className="text-[11px] text-[#9299A5] truncate font-mono">
                        {currentUser.email || 'Sin correo registrado'}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                            isDriverUser
                              ? isDriverHabilitado
                                ? driverDisponibilidad === 'ocupado'
                                  ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                                  : driverDisponibilidad === 'en_pausa'
                                  ? 'bg-[#2A2E37] text-white border-white/25'
                                  : 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                                : 'bg-[#101114] text-[#FFF19A] border-[#FFF19A]/40'
                              : isViajanteProfile
                              ? 'bg-sky-400/20 text-sky-300 border-sky-400/50'
                              : 'bg-[#101114] text-white border-white/15'
                          }`}
                        >
                          {isDriverUser
                            ? isDriverHabilitado
                              ? resolvedDriverServiceType === 'delivery' ||
                                resolvedDriverServiceType === 'flete'
                                ? `${resolvedDriverServiceType === 'flete' ? 'Flete' : 'Delivery'} · WhatsApp (${
                                    driverDisponibilidad === 'en_pausa' ? 'En Pausa' : 'Disponible'
                                  })`
                                : driverDisponibilidad === 'ocupado'
                                ? 'OCUPADO (En Viaje)'
                                : driverDisponibilidad === 'en_pausa'
                                ? 'Habilitado (En Pausa)'
                                : 'Habilitado (Disponible)'
                              : `${
                                  resolvedDriverServiceType === 'delivery'
                                    ? 'Delivery'
                                    : resolvedDriverServiceType === 'flete'
                                    ? 'Flete'
                                    : resolvedDriverServiceType === 'moto'
                                    ? 'Moto Taxi'
                                    : 'Auto Taxi'
                                } · Pendiente`
                            : isViajanteProfile
                            ? 'Viajante · Viaje Compartido'
                            : isOfficialAdminUser && sessionModeOverride === null
                            ? 'Administrador UPPA'
                            : 'Pasajero'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Selector Rápido de Rol sin cerrar sesión */}
                  <div className={`p-2.5 rounded-xl bg-[#101114] border space-y-2 ${activeRideRoleLock.isLocked ? 'border-amber-400/55' : 'border-white/15'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-black uppercase tracking-wide text-white flex items-center gap-1">
                        {activeRideRoleLock.isLocked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-300" />
                        ) : (
                          <Zap className="w-3.5 h-3.5 text-[#FFF19A]" />
                        )}
                        <span>Cambiar Rol en Sesión</span>
                      </span>
                      {activeRideRoleLock.isLocked ? (
                        <span className="text-[9.5px] font-black text-amber-200 bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 rounded flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          <span>Bloqueado</span>
                        </span>
                      ) : (
                        <span className="text-[9.5px] font-bold text-[#9299A5]">Sin salir</span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                        onClick={() => handleSwitchRoleInSession('pasajero')}
                        title={activeRideRoleLock.isLocked ? activeRideRoleLock.message : 'Cambiar a Pasajero'}
                        className={`py-2 px-1.5 rounded-lg border text-[10.5px] font-black flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isPasajeroProfile && (!isOfficialAdminUser || sessionModeOverride === 'pasajero')
                            ? 'bg-[#FFF19A] text-[#101114] border-[#101114]'
                            : 'bg-[#202329] text-white border-white/15 hover:border-[#FFF19A]/60'
                        }`}
                      >
                        <UserIcon className="w-3.5 h-3.5" />
                        <span>Pasajero</span>
                      </button>
                      <button
                        type="button"
                        disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                        onClick={() => handleSwitchRoleInSession('viajante')}
                        title={
                          activeRideRoleLock.isLocked
                            ? activeRideRoleLock.message
                            : 'Cambiar a Viajante (Viaje Compartido y Viajes Programados)'
                        }
                        className={`py-2 px-1.5 rounded-lg border text-[10.5px] font-black flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isViajanteProfile
                            ? 'bg-sky-300 text-[#101114] border-[#101114]'
                            : 'bg-[#202329] text-white border-white/15 hover:border-sky-400/60'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Viajante</span>
                      </button>
                      {!isOfficialAdminUser ? (
                        <>
                          <button
                            type="button"
                            disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                            onClick={() => handleSwitchRoleInSession('chofer_auto')}
                            title={activeRideRoleLock.isLocked ? activeRideRoleLock.message : 'Cambiar a Auto Taxi'}
                            className={`py-2 px-1.5 rounded-lg border text-[10.5px] font-black flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isDriverUser && resolvedDriverServiceType === 'auto'
                                ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                                : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                            }`}
                          >
                            <Car className="w-3.5 h-3.5" />
                            <span>Auto Taxi</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                            onClick={() => handleSwitchRoleInSession('chofer_moto')}
                            title={activeRideRoleLock.isLocked ? activeRideRoleLock.message : 'Cambiar a Moto Taxi'}
                            className={`py-2 px-1.5 rounded-lg border text-[10.5px] font-black flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isDriverUser && resolvedDriverServiceType === 'moto'
                                ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                                : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                            }`}
                          >
                            <Bike className="w-3.5 h-3.5" />
                            <span>Moto Taxi</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                            onClick={() => handleSwitchRoleInSession('chofer_delivery')}
                            title={
                              activeRideRoleLock.isLocked
                                ? activeRideRoleLock.message
                                : 'Cambiar a Prestador de Delivery (WhatsApp directo)'
                            }
                            className={`py-2 px-1.5 rounded-lg border text-[10.5px] font-black flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isDriverUser && resolvedDriverServiceType === 'delivery'
                                ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                                : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                            }`}
                          >
                            <Package className="w-3.5 h-3.5" />
                            <span>Delivery</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                            onClick={() => handleSwitchRoleInSession('chofer_flete')}
                            title={
                              activeRideRoleLock.isLocked
                                ? activeRideRoleLock.message
                                : 'Cambiar a Prestador de Flete y mudanzas (WhatsApp directo)'
                            }
                            className={`py-2 px-1.5 rounded-lg border text-[10.5px] font-black flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isDriverUser && resolvedDriverServiceType === 'flete'
                                ? 'bg-sky-300 text-[#101114] border-[#101114]'
                                : 'bg-[#202329] text-white border-white/15 hover:border-sky-400/60'
                            }`}
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Flete</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                          onClick={() => handleSwitchRoleInSession('admin')}
                          title={
                            activeRideRoleLock.isLocked
                              ? activeRideRoleLock.message
                              : 'Volver al Modo Administrador UPPA'
                          }
                          className={`col-span-2 py-2 px-2 rounded-lg border text-[10.5px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            sessionModeOverride === null
                              ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                              : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                          }`}
                        >
                          <Shield className="w-3.5 h-3.5" />
                          <span>Modo Administrador UPPA</span>
                        </button>
                      )}
                    </div>
                    {activeRideRoleLock.isLocked ? (
                      <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[9.5px] text-amber-100 font-semibold leading-tight flex items-start gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                        <span>{activeRideRoleLock.message}</span>
                      </div>
                    ) : (
                      <p className="text-[9.5px] text-[#9299A5] leading-tight">
                        {isViajanteProfile ? (
                          <>
                            En modo <strong className="text-sky-300">Viajante</strong> ves pedidos de <strong className="text-white">Viaje Compartido</strong> y podés agendar viajes en 2° plano.
                          </>
                        ) : isPasajeroProfile ? (
                          <>
                            Elegí <strong className="text-sky-300">Viajante</strong> para compartir gastos{!isOfficialAdminUser ? <>, o <strong className="text-white">Auto/Moto/Delivery/Flete</strong> para <strong className="text-[#B7F36B]">Habilitación</strong></> : null}.
                          </>
                        ) : (
                          <>
                            Podés volver a <strong className="text-[#FFF19A]">Pasajero</strong> o <strong className="text-sky-300">Viajante</strong> cuando quieras.
                          </>
                        )}
                      </p>
                    )}
                  </div>

                  {/* Sección para Prestador Pendiente de Habilitación con Desplegable */}
                  {isDriverUser && !isDriverHabilitado && (
                    <div className="p-3 rounded-xl bg-[#101114] border border-[#FFF19A]/40 space-y-2 text-left">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] font-black text-[#FFF19A] uppercase tracking-wide flex items-center gap-1.5 min-w-0 truncate">
                          <KeyRound className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                          <span>Habilitación de Chofer</span>
                        </span>
                        <span className="text-[9px] font-bold text-[#101114] bg-[#FFF19A] px-1.5 py-0.5 rounded shrink-0">
                          Pendiente
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsHabilitacionCardExpanded((prev) => !prev)}
                        title={isHabilitacionCardExpanded ? 'Ocultar info' : 'Ver info'}
                        className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-[#202329] hover:border-[#FFF19A] border border-white/15 text-white text-xs font-bold flex items-center justify-between transition-colors cursor-pointer"
                      >
                        <span>{isHabilitacionCardExpanded ? 'Ocultar información' : 'Ver información de habilitación'}</span>
                        {isHabilitacionCardExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[#FFF19A]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#FFF19A]" />
                        )}
                      </button>

                      {isHabilitacionCardExpanded && (
                        <div className="pt-2 space-y-2 border-t border-white/10 animate-in fade-in duration-200">
                          <div className="text-[11px] font-bold text-white">
                            Habilitación por Administrador
                          </div>
                          <p className="text-[10.5px] text-[#9299A5] leading-relaxed">
                            Para figurar como Habilitado en la plataforma, completá tu solicitud de turno y el Administrador validará tu comprobante para iniciar tu temporizador en vivo.
                          </p>
                          {hasPendingPaidHabilitacion ? (
                            <div className="w-full py-2.5 px-3 rounded-xl bg-[#B7F36B]/15 border border-[#B7F36B]/50 text-[#B7F36B] font-bold text-[11px] text-center">
                              ✓ Datos y comprobante enviados · Pendiente de habilitación
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setIsProfileDropdownOpen(false);
                                handleRequestPrestarServicio('transfer', resolvedDriverServiceType);
                              }}
                              className="w-full min-h-[42px] py-2 px-3 rounded-xl uppa-cta-yellow font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4" />
                              <span>Abonar y Solicitar Habilitación de Turno</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Sección Exclusiva para Prestadores de Servicio Habilitados */}
                  {isDriverUser && isDriverHabilitado && (
                    <div className="p-3 rounded-xl bg-[#101114] border border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white">
                          Disponibilidad de Servicio
                        </span>
                        {driverDisponibilidad === 'ocupado' ? (
                          <span className="text-[10px] font-black text-[#101114] bg-[#FFF19A] px-2 py-0.5 rounded flex items-center gap-1">
                            OCUPADO
                          </span>
                        ) : driverDisponibilidad === 'en_pausa' ? (
                          <span className="text-[10px] font-black text-white bg-[#2A2E37] border border-white/25 px-2 py-0.5 rounded flex items-center gap-1">
                            EN PAUSA
                          </span>
                        ) : (
                          <span className="text-[10px] font-black text-[#101114] bg-[#B7F36B] px-2 py-0.5 rounded flex items-center gap-1">
                            DISPONIBLE
                          </span>
                        )}
                      </div>

                      <div>
                        <label className="text-[10.5px] text-[#9299A5] block mb-1">
                          Desplegable de estado:
                        </label>
                        <select
                          value={driverDisponibilidad}
                          disabled={Boolean(myDriverActiveRide)}
                          onChange={(e) => {
                            handleSetDriverDisponibilidad(e.target.value as DriverDisponibilidadEstado);
                          }}
                          className="w-full min-h-[44px] bg-[#202329] border border-white/15 hover:border-[#FFF19A] disabled:opacity-60 disabled:cursor-not-allowed rounded-xl px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-[#FFF19A] transition-colors cursor-pointer"
                        >
                          <option value="desocupado">DISPONIBLE (Conductor en línea)</option>
                          <option value="en_pausa">EN PAUSA (Pausar servicio temporalmente)</option>
                          <option value="ocupado">OCUPADO (En viaje activo con pasajero)</option>
                        </select>
                      </div>

                      {driverDisponibilidad === 'ocupado' || driverDisponibilidad === 'en_pausa' ? (
                        <button
                          type="button"
                          disabled={Boolean(myDriverActiveRide)}
                          onClick={() => {
                            if (myDriverActiveRide) {
                              setIsProfileDropdownOpen(false);
                              setActiveTab('taxi');
                              return;
                            }
                            handleSetDriverDisponibilidad('desocupado');
                            setIsProfileDropdownOpen(false);
                          }}
                          title={
                            myDriverActiveRide
                              ? 'Tenés un viaje activo: al finalizar pasás automáticamente a DISPONIBLE'
                              : 'Activar Conductor en Línea (Pasar a Disponible)'
                          }
                          className="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-[#B7F36B] hover:brightness-95 disabled:opacity-55 disabled:cursor-not-allowed text-[#101114] border-2 border-[#101114] font-black text-xs flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4 text-[#101114] stroke-[2.5]" />
                          <span>
                            {myDriverActiveRide
                              ? 'OCUPADO · Finalizá desde Taxis & Motos'
                              : driverDisponibilidad === 'en_pausa'
                              ? 'Reanudar · Pasar a DISPONIBLE'
                              : 'Colocar DISPONIBLE'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            handleSetDriverDisponibilidad('en_pausa');
                            setIsProfileDropdownOpen(false);
                          }}
                          title="Pausar conductor temporalmente (EN PAUSA)"
                          className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-[#202329] hover:bg-white/10 text-white border-2 border-white/25 font-black text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                        >
                          <Zap className="w-4 h-4 text-[#FFF19A]" />
                          <span>Pausar servicio (EN PAUSA)</span>
                        </button>
                      )}

                      <p className="text-[10px] text-[#9299A5] leading-tight">
                        {myDriverActiveRide ? (
                          <>
                            Mientras tenés un viaje activo permanecés en{' '}
                            <strong className="text-[#FFF19A]">OCUPADO</strong> y al finalizar pasás automáticamente a{' '}
                            <strong className="text-[#B7F36B]">DISPONIBLE</strong>.
                          </>
                        ) : (
                          <>
                            Los cambios entre <strong className="text-[#B7F36B]">Disponible</strong> y{' '}
                            <strong className="text-white">En Pausa</strong> se ven al instante para todos los usuarios en Mapa y Taxis &amp; Motos.
                          </>
                        )}
                      </p>
                    </div>
                  )}

                  {/* Acciones generales del menú */}
                  <div className="pt-1 space-y-1.5 border-t border-white/10">
                    {!isEmailVerified && (authUser?.email || currentUser.email) && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileDropdownOpen(false);
                          setAuthModalDefaultMode('profile');
                          setEmailVerificationFocusTick((n) => n + 1);
                          setIsAuthModalOpen(true);
                        }}
                        title="Verificar correo"
                        className="w-full min-h-[42px] text-left px-3 py-2 rounded-xl text-xs font-black text-[#101114] bg-[#FFF19A] hover:brightness-95 border border-[#101114] flex items-center gap-2 transition-all cursor-pointer"
                      >
                        <Mail className="w-4 h-4 text-[#101114]" />
                        <span>Verificar Email Pendiente</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileDropdownOpen(false);
                        setAuthModalDefaultMode('profile');
                        setIsAuthModalOpen(true);
                      }}
                      title="Editar mi perfil"
                      className="w-full min-h-[44px] text-left px-3 py-2 rounded-xl text-xs font-bold text-white hover:bg-[#101114] border border-white/10 flex items-center gap-2 transition-all cursor-pointer"
                    >
                      <UserIcon className="w-4 h-4 text-[#FFF19A]" />
                      <span>Mi Perfil y Datos</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsProfileDropdownOpen(false);
                        setActiveTab('admin');
                      }}
                      title="Abrir login del Panel de Administración UPPA"
                      className="w-full min-h-[44px] text-left px-3 py-2 rounded-xl text-xs font-bold text-[#FFF19A] hover:bg-[#101114] border border-[#FFF19A]/25 flex items-center gap-2 transition-all cursor-pointer"
                    >
                      <Shield className="w-4 h-4 text-[#FFF19A]" />
                      <span>Panel Admin (Ingresar)</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setIsProfileDropdownOpen(false);
                        await firebaseLogout();
                        setSessionModeOverride(null);
                        setManualPasajeroOverride(false);
                        setCurrentUser(INITIAL_USER);
                        setIsLoggedIn(false);
                        setIsAdminPinUnlocked(false);
                        try {
                          localStorage.removeItem('uppa_session_user');
                          localStorage.removeItem('uppa_session_mode_override');
                          localStorage.removeItem('uppa_manual_pasajero_override');
                          sessionStorage.removeItem('uppa_admin_unlocked');
                        } catch {}
                        showToast('Sesión cerrada');
                      }}
                      title="Cerrar sesión"
                      className="w-full min-h-[44px] text-left px-3 py-2 rounded-xl text-xs font-bold text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 transition-all cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 text-rose-400" />
                      <span>Cerrar Sesión</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => setIsAuthModalOpen(true)}
              className="min-h-[38px] sm:min-h-[44px] px-2 sm:px-3 rounded-xl bg-[#FFF19A] text-[#101114] border-2 border-[#101114] text-xs font-black flex items-center gap-1 sm:gap-1.5 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
              title="Crear o ingresar a mi perfil"
            >
              <UserIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#101114] shrink-0" />
              <span className="sm:hidden">Perfil</span>
              <span className="hidden sm:inline">Hacerse un Perfil</span>
            </button>
          )}
        </div>
      </header>

      {/* Alarma Global en TODAS las secciones para Prestadores disponibles: Pasajero o Usuarios Rol "Viajante" Solicitando Transporte */}
      {!isDriverBlockedForNewRequests && activePendingTransportRequests.length > 0 && (() => {
        const viajanteSharedList = activePendingTransportRequests.filter((sol) =>
          Boolean(sol.esEntreViajantes || (sol.viajeCompartido && sol.viajanteId))
        );
        const latestPending = viajanteSharedList[0] || activePendingTransportRequests[0];
        const pendingCount = activePendingTransportRequests.length;
        const isEntreViajantesReq = Boolean(latestPending.esEntreViajantes);
        const isSharedWithViajanteReq = Boolean(
          latestPending.viajeCompartido && latestPending.viajanteId
        );
        const soundActive = isDriverAlarmRinging && !isDriverAlarmMuted;
        const participantsLabel = latestPending.viajanteNombre
          ? `${latestPending.nombrePasajero} + ${latestPending.viajanteNombre}`
          : latestPending.nombrePasajero;

        return (
          <div
            role="status"
            aria-live="polite"
            className={`w-full border-b-2 px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-xs z-30 shrink-0 ${
              isEntreViajantesReq || isSharedWithViajanteReq
                ? 'bg-gradient-to-r from-sky-950/95 via-[#202329] to-emerald-950/95 border-[#B7F36B] shadow-[0_6px_22px_rgba(183,243,107,0.35)]'
                : 'bg-gradient-to-r from-red-950/95 via-[#202329] to-red-950/95 border-red-500 shadow-[0_6px_22px_rgba(239,68,68,0.45)]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setActiveTab('taxi');
              }}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
              title="Abrir Taxis & Motos para aceptar pedido"
            >
              <span
                className={`relative flex items-center justify-center w-7 h-7 rounded-xl shrink-0 ${
                  isEntreViajantesReq || isSharedWithViajanteReq
                    ? 'bg-[#B7F36B] text-[#101114] shadow-[0_0_12px_rgba(183,243,107,0.85)]'
                    : 'bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.85)]'
                }`}
              >
                <span
                  className={`animate-ping absolute inline-flex h-full w-full rounded-xl opacity-60 ${
                    isEntreViajantesReq || isSharedWithViajanteReq ? 'bg-[#B7F36B]' : 'bg-red-400'
                  }`}
                />
                <BellRing className="w-4 h-4 relative z-10 animate-bounce" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap leading-tight">
                  <span
                    className={`text-[10.5px] sm:text-xs font-black uppercase tracking-wide ${
                      isEntreViajantesReq || isSharedWithViajanteReq
                        ? 'text-[#B7F36B]'
                        : 'text-red-200'
                    }`}
                  >
                    {isEntreViajantesReq
                      ? `Solicitud de Viaje Compartido · Usuarios rol "Viajante" (${pendingCount})`
                      : isSharedWithViajanteReq
                      ? `Solicitud de Viaje Compartido (Pasajero + rol "Viajante") (${pendingCount})`
                      : `Pasajero solicitando transporte (${pendingCount})`}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase shrink-0 ${
                      isEntreViajantesReq || isSharedWithViajanteReq
                        ? 'bg-sky-300 text-[#101114]'
                        : 'bg-red-500 text-white'
                    }`}
                  >
                    {isEntreViajantesReq || isSharedWithViajanteReq
                      ? 'Solo Auto Taxi'
                      : latestPending.tipoVehiculoRequerido === 'moto'
                      ? 'Moto'
                      : 'Auto'}
                  </span>
                  {latestPending.viajeLaboral && latestPending.empresaDestino && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-300 text-[#101114] text-[9px] font-black uppercase shrink-0">
                      Laboral: {latestPending.empresaDestino}
                    </span>
                  )}
                  {soundActive && (
                    <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[9px] font-bold uppercase animate-pulse">
                      <Volume2 className="w-2.5 h-2.5" />
                      Alarma sonora
                    </span>
                  )}
                </div>
                <p className="text-[10.5px] text-white/90 truncate leading-tight mt-0.5">
                  <strong className="text-[#FFF19A]">{participantsLabel}</strong>:{' '}
                  {latestPending.origen} ➔ <strong className="text-[#B7F36B]">{latestPending.destino}</strong>
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleToggleDriverAlarmSound}
                title={soundActive ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
                aria-label={soundActive ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
                className={`min-h-[32px] px-2 py-1 rounded-xl border font-bold text-[10px] sm:text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all ${
                  soundActive
                    ? 'bg-red-500/25 border-red-400 text-red-100 hover:bg-red-500/40'
                    : 'bg-white/10 border-white/20 text-white/80 hover:bg-white/15'
                }`}
              >
                {soundActive ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 animate-pulse text-amber-300" />
                    <span className="hidden sm:inline">Silenciar</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-white/70" />
                    <span className="hidden sm:inline">Sonar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  setActiveTab('taxi');
                }}
                className="min-h-[32px] px-2.5 sm:px-3 py-1 rounded-xl bg-[#FFF19A] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-[10.5px] sm:text-xs shrink-0 cursor-pointer active:scale-95 transition-all"
              >
                {activeTab === 'taxi' ? 'Ver abajo' : 'Ver pedido'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Indicador Testigo Global para Viajante (cuando navega en Mapa/Chat/Tren y su Viaje Programado tiene compatibilidad o emparejamiento) */}
      {isViajanteProfile &&
        activeTab !== 'taxi' &&
        (viajanteCompatInfo.mode === 'compatible' || viajanteCompatInfo.mode === 'emparejado') &&
        (() => {
          const isCompat = viajanteCompatInfo.mode === 'compatible';
          const bestProp = viajanteCompatInfo.bestIncomingProposal;
          const best = viajanteCompatInfo.bestCompatible;
          const bestPeer = viajanteCompatInfo.bestPeerCompatible;
          const topScore =
            bestProp?.propuestaScore || best?.score || bestPeer?.match.score || '';
          const emp = viajanteCompatInfo.emparejadoTrips[0];
          const soundActive = isViajanteMatchAlarmRinging && !isViajanteMatchAlarmMuted;

          return (
            <div
              role="status"
              aria-live="polite"
              className={`w-full px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-xs z-30 shrink-0 border-b-2 ${
                isCompat
                  ? 'uppa-viajante-testigo-amber bg-gradient-to-r from-amber-950/95 via-[#202329] to-lime-950/95 border-amber-400 shadow-[0_6px_22px_rgba(245,158,11,0.42)]'
                  : 'uppa-viajante-testigo-green bg-gradient-to-r from-emerald-950/95 via-[#182420] to-emerald-950/95 border-[#B7F36B] shadow-[0_6px_20px_rgba(183,243,107,0.3)]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  setActiveTab('taxi');
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                title="Abrir Viajante para ver compatibilidad"
              >
                <span
                  className={`relative flex items-center justify-center w-7 h-7 rounded-xl shrink-0 ${
                    isCompat
                      ? 'bg-amber-400 text-[#101114] shadow-[0_0_12px_rgba(245,158,11,0.9)]'
                      : 'bg-[#B7F36B] text-[#101114] shadow-[0_0_12px_rgba(183,243,107,0.85)]'
                  }`}
                >
                  {isCompat && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-xl bg-amber-300 opacity-65" />
                  )}
                  {isCompat ? (
                    <BellRing className="w-4 h-4 relative z-10 animate-bounce" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 relative z-10" />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap leading-tight">
                    <span
                      className={`text-[10.5px] sm:text-xs font-black uppercase tracking-wide ${
                        isCompat ? 'text-amber-200' : 'text-[#B7F36B]'
                      }`}
                    >
                      {isCompat
                        ? `Testigo Viajante · ¡Compatibilidad ${topScore}%!`
                        : 'Testigo Viajante · Viaje Compartido Emparejado'}
                    </span>
                    {isCompat && soundActive && (
                      <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[9px] font-bold uppercase animate-pulse">
                        <Volume2 className="w-2.5 h-2.5" />
                        Alarma activa
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-white/90 truncate leading-tight mt-0.5">
                    {isCompat && bestProp ? (
                      <>
                        Viajante <strong className="text-[#FFF19A]">{bestProp.propuestaViajanteNombre}</strong> propone Auto Taxi ➔{' '}
                        <strong className="text-[#B7F36B]">{bestProp.propuestaViajanteDestino || bestProp.destino}</strong>
                      </>
                    ) : isCompat && best ? (
                      <>
                        Pasajero <strong className="text-[#FFF19A]">{best.sol.nombrePasajero}</strong> aceptó compartido:{' '}
                        {best.sol.origen} ➔ <strong className="text-[#B7F36B]">{best.sol.destino}</strong>
                      </>
                    ) : isCompat && bestPeer ? (
                      <>
                        Viajante <strong className="text-[#FFF19A]">{bestPeer.peerVp.viajanteNombre}</strong> compatible por GPS ➔{' '}
                        <strong className="text-[#B7F36B]">{bestPeer.peerVp.destino}</strong>
                        {bestPeer.peerVp.empresaDestino ? ` (${bestPeer.peerVp.empresaDestino})` : ''}
                      </>
                    ) : emp ? (
                      <>
                        Compartido con{' '}
                        <strong className="text-[#FFF19A]">
                          {emp.sol?.esEntreViajantes
                            ? emp.sol.viajanteNombre || emp.sol.nombrePasajero
                            : emp.sol?.nombrePasajero || emp.vp.pasajeroVinculadoNombre || 'Acompañante'}
                        </strong>{' '}
                        ({emp.vp.origen} ➔ {emp.vp.destino})
                      </>
                    ) : (
                      'Tu viaje programado está emparejado en Viaje Compartido.'
                    )}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {isCompat && (
                  <button
                    type="button"
                    onClick={handleToggleViajanteMatchAlarm}
                    title={soundActive ? 'Silenciar alarma de compatibilidad' : 'Activar alarma de compatibilidad'}
                    aria-label={soundActive ? 'Silenciar alarma de compatibilidad' : 'Activar alarma de compatibilidad'}
                    className={`min-h-[32px] px-2 py-1 rounded-xl border font-bold text-[10px] sm:text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all ${
                      soundActive
                        ? 'bg-amber-400/25 border-amber-300 text-amber-100 hover:bg-amber-400/40'
                        : 'bg-white/10 border-white/20 text-white/80 hover:bg-white/15'
                    }`}
                  >
                    {soundActive ? (
                      <>
                        <Volume2 className="w-3.5 h-3.5 animate-pulse text-amber-300" />
                        <span className="hidden sm:inline">Silenciar</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-white/70" />
                        <span className="hidden sm:inline">Alarma</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    setActiveTab('taxi');
                  }}
                  className={`min-h-[32px] px-2.5 sm:px-3 py-1 rounded-xl border border-[#101114] font-black text-[10.5px] sm:text-xs shrink-0 cursor-pointer active:scale-95 transition-all ${
                    isCompat
                      ? 'bg-amber-300 hover:brightness-95 text-[#101114]'
                      : 'bg-[#B7F36B] hover:brightness-95 text-[#101114]'
                  }`}
                >
                  {isCompat ? 'Ver en Viajante' : 'Ver Viaje'}
                </button>
              </div>
            </div>
          );
        })()}

      {/* Alarma y Banner Global de Aceptación de Viaje Compartido para AMBOS usuarios involucrados */}
      {activeSharedAcceptedInfo &&
        dismissedSharedAcceptedBannerKey !== activeSharedAcceptedInfo.key &&
        (() => {
          const soundActive = isSharedAcceptanceAlarmRinging && !isSharedAcceptanceAlarmMuted;
          return (
            <div
              role="alert"
              aria-live="assertive"
              className="w-full bg-gradient-to-r from-emerald-950/95 via-[#182420] to-sky-950/95 border-b-2 border-[#B7F36B] px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-xs z-30 shadow-[0_6px_22px_rgba(183,243,107,0.38)] shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  playMicroSound('ui_tap');
                  stopSharedAcceptanceAlarm();
                  setIsSharedAcceptanceAlarmRinging(false);
                  setActiveTab('taxi');
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                title="Ver tu Viaje Compartido aceptado"
              >
                <span className="relative flex items-center justify-center w-7 h-7 rounded-xl bg-[#B7F36B] text-[#101114] shrink-0 shadow-[0_0_12px_rgba(183,243,107,0.88)]">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-xl bg-[#B7F36B] opacity-60" />
                  <Users className="w-4 h-4 relative z-10" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap leading-tight">
                    <span className="text-[10.5px] sm:text-xs font-black uppercase tracking-wide text-[#B7F36B]">
                      ¡Aceptación de Viaje Compartido!
                    </span>
                    {activeSharedAcceptedInfo.empresaDestino && (
                      <span className="px-1.5 py-0.2 rounded bg-amber-300 text-[#101114] text-[9px] font-black uppercase shrink-0">
                        Laboral: {activeSharedAcceptedInfo.empresaDestino}
                      </span>
                    )}
                    {soundActive && (
                      <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#B7F36B]/20 border border-[#B7F36B]/50 text-[#B7F36B] text-[9px] font-bold uppercase animate-pulse">
                        <Volume2 className="w-2.5 h-2.5" />
                        Alarma de aceptación
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-white/95 truncate leading-tight mt-0.5">
                    Compartís Auto Taxi con{' '}
                    <strong className="text-[#FFF19A]">{activeSharedAcceptedInfo.companionName}</strong> ➔{' '}
                    <strong className="text-[#B7F36B]">{activeSharedAcceptedInfo.destino}</strong>
                    {activeSharedAcceptedInfo.estado === 'pendiente'
                      ? ' · Publicado a prestadores'
                      : ' · Chofer confirmado'}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleSharedAcceptanceAlarm}
                  title={soundActive ? 'Silenciar alarma de aceptación' : 'Activar alarma de aceptación'}
                  aria-label={soundActive ? 'Silenciar alarma de aceptación' : 'Activar alarma de aceptación'}
                  className={`min-h-[32px] px-2 py-1 rounded-xl border font-bold text-[10px] sm:text-[11px] flex items-center gap-1 cursor-pointer active:scale-95 transition-all ${
                    soundActive
                      ? 'bg-[#B7F36B]/25 border-[#B7F36B] text-[#B7F36B] hover:bg-[#B7F36B]/35'
                      : 'bg-white/10 border-white/20 text-white/80 hover:bg-white/15'
                  }`}
                >
                  {soundActive ? (
                    <>
                      <Volume2 className="w-3.5 h-3.5 animate-pulse text-[#B7F36B]" />
                      <span className="hidden sm:inline">Silenciar</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-white/70" />
                      <span className="hidden sm:inline">Sonar</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playMicroSound('ui_tap');
                    stopSharedAcceptanceAlarm();
                    setIsSharedAcceptanceAlarmRinging(false);
                    setActiveTab('taxi');
                  }}
                  className="min-h-[32px] px-2.5 sm:px-3 py-1 rounded-xl bg-[#B7F36B] hover:brightness-95 text-[#101114] border border-[#101114] font-black text-[10.5px] sm:text-xs shrink-0 cursor-pointer active:scale-95 transition-all"
                >
                  Ver Viaje
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopSharedAcceptanceAlarm();
                    setIsSharedAcceptanceAlarmRinging(false);
                    setDismissedSharedAcceptedBannerKey(activeSharedAcceptedInfo.key);
                  }}
                  title="Cerrar aviso"
                  aria-label="Cerrar aviso"
                  className="w-8 h-8 rounded-xl bg-white/10 border border-white/15 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })()}

      {/* Driver GPS Status Bar with Real-time Countdown Timer - EXCLUSIVO en la sección "mapa" y SOLO para el prestador de servicio habilitado con tiempo real abonado */}
      {activeTab === 'map' && isPrestandoServicioTaxi && isDriverHabilitado && driverPaidEndsAt > Date.now() && (
        <DriverConnectionBar
          isOnline={isDriverOnline}
          onToggleOnline={handleToggleDriverOnline}
          driverName={userHabilitacionRecord?.driverName || driverSession?.driverName || currentUser.nombre || currentUser.name}
          vehicleType={((userHabilitacionRecord?.vehicleType || driverSession?.vehicleType || currentUser.tipoVehiculo || (currentUser.rol === 'chofer_moto' || currentUser.rol === 'chofer_delivery' ? 'moto' : 'auto')) === 'moto' ? 'moto' : 'auto')}
          serviceType={resolvedDriverServiceType}
          endsAt={driverPaidEndsAt}
          activationCode={userHabilitacionRecord?.activationCode || driverSession?.activationCode}
          disponibilidad={driverDisponibilidad}
          hasUnvalidatedRide={myUnvalidatedDriverRide}
          hasActiveRide={Boolean(myDriverActiveRide)}
          onToggleDisponibilidad={handleToggleDriverDisponibilidad}
          onOpenRenewModal={() => handleRequestPrestarServicio('transfer', resolvedDriverServiceType)}
        />
      )}

      {/* Main View Area (Full screen map dominance) */}
      <main className="flex-1 min-h-0 relative overflow-hidden flex flex-col">
        {firestorePermissionAlert && activeTab !== 'chat' && (
          <div className="bg-amber-500/15 border-b border-amber-400/40 px-3 py-2 flex items-center justify-between gap-2.5 text-xs text-amber-100 shrink-0 z-30">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              <p className="text-[11px] leading-snug truncate">
                <strong className="text-amber-200 font-black">
                  Permisos de Firestore bloqueados{firestorePermissionAlert.path ? ` (${firestorePermissionAlert.path})` : ''}:
                </strong>{' '}
                {firestorePermissionAlert.anonymousAuthBlocked
                  ? 'Habilitá el inicio Anónimo en Firebase Auth o ingresá con Google/Correo.'
                  : 'Revisá las reglas de Firestore para habilitar reportes, chat y viajes para todos.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await ensureFirebaseAuthSession();
                  window.dispatchEvent(new CustomEvent('uppa-firestore-retry-sync'));
                  showToast('Reintentando conexión con Firestore...');
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-400 text-[#101114] font-black text-[10.5px] cursor-pointer hover:brightness-95 active:scale-95 transition-all"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={() => setFirestorePermissionAlert(null)}
                aria-label="Cerrar aviso de Firestore"
                className="p-1 rounded-lg text-amber-200 hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {activeTab === 'map' && (
          <div className="relative w-full h-full flex flex-col">
            <div className="flex-1 w-full h-full">
              <TeslaMap
                routes={routes}
                events={eventsWithStreet}
                liveBuses={liveBuses}
                taxis={marketplaceTaxis}
                selectedEvent={selectedEventWithStreet}
                onSelectEvent={(ev) => {
                  clearSelectedEventAutoClose();
                  setSelectedEvent(ev);
                }}
                onSelectTaxi={(tx) => {
                  setActiveTrackingTaxi(tx);
                  showToast(`Trayectoria con ${tx.driverName}`);
                }}
                onOpenReportModal={() => setIsReportModalOpen(true)}
                onOpenTaxisView={() => setActiveTab('taxi')}
                selectedRouteId={selectedRouteId}
                onSelectRouteId={(routeId) => setSelectedRouteId(routeId)}
                activeCorridor={activeCorridor}
                onChangeCorridor={handleChangeCorridor}
                isTrainCorridorActive={isTrainCorridorActive}
                onSetTrainCorridorActive={setIsTrainCorridorActive}
                showTaxis={showTaxis}
                onSetShowTaxis={setShowTaxis}
                userLocation={userLocation}
                isDriverMode={isPrestandoServicioTaxi}
                isDriverOnline={isDriverOnline}
                driverDisponibilidad={driverDisponibilidad}
                onToggleDriverDisponibilidad={handleToggleDriverDisponibilidad}
                hasUnvalidatedRide={myUnvalidatedDriverRide}
                hasActiveRide={Boolean(myDriverActiveRide)}
                activeTrackingTaxi={liveActiveTrackingTaxi}
                onClearTrackingTaxi={() => setActiveTrackingTaxi(null)}
                onOpenPedirTransporte={handleRequestPedirTransporte}
                onAddEvent={handleCreateEvent}
                currentUserName={currentUser.name}
                currentUserId={currentUser.id}
                hideTopBarButtons={isHeaderMenuOpen || isHeaderMenuHovered || isProfileDropdownOpen}
                isStopsPanelOpen={isStopsPanelOpen}
                onSetIsStopsPanelOpen={setIsStopsPanelOpen}
                activeTrackingPassenger={liveActiveTrackingPassenger}
                onClearTrackingPassenger={() => setActiveTrackingPassenger(null)}
                onFinalizePassengerRide={async (solicitudId) => {
                  await handleSetDriverDisponibilidad('desocupado', solicitudId);
                }}
                onOpenTrainSection={(stationId) => {
                  setSelectedTrainStation(stationId);
                  setActiveTab('tren');
                }}
                onUpdateUserLocation={(loc) => {
                  void applyTacticalCoordsFix({
                    latitude: loc.lat,
                    longitude: loc.lng,
                    accuracy: loc.accuracy,
                    speed: loc.speed,
                    heading: loc.heading,
                    timestamp: loc.timestamp,
                  });
                }}
                onRequestActivateGps={() => setIsLocationModalOpen(true)}
                recentChatMessages={communityChatList}
                hasTranslucentBottomDock={activeTab === 'map'}
                hasAdBannerOffset={isAdBannerShowing}
                mitreOfficialState={mitreOfficialState}
                isLiveCardExpandedProp={isMapLiveCardExpanded}
                isProfileMenuOpenProp={isProfileDropdownOpen}
              />
            </div>

            {/* Icono pequeño (i) de información de funcionalidades de la sección Mapa */}
            {!isMapLiveCardExpanded && (
              <button
                type="button"
                onClick={() => setSectionInfoModal('map')}
                title="Info del mapa"
                aria-label="Información de Mapa en Vivo"
                className="absolute top-3 left-3 z-20 w-7 h-7 rounded-full bg-[#202329]/90 backdrop-blur-md border border-white/25 hover:border-[#FFF19A] text-[#FFF19A] shadow-[0_2px_8px_rgba(0,0,0,0.5)] flex items-center justify-center cursor-pointer active:scale-95 transition-all"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Tarjeta Glassmorphism iOS de Viaje Activo en Mapa (con Código de Viaje para el pasajero al confirmarse) */}
            {myLiveActiveSolicitud &&
              !activeTrackingPassenger &&
              !activeTrackingTaxi &&
              !(
                passengerPendingCodeSolicitud &&
                !dismissedPassengerCodePopupIds.includes(passengerPendingCodeSolicitud.id)
              ) &&
              (myLiveActiveSolicitud.id === activeMapGlassRideId ? (
                <div className="absolute top-16 left-3 right-3 sm:left-4 sm:right-auto sm:w-[375px] z-[48] pointer-events-auto">
                  <ActiveRideGlassWidget
                    solicitud={myLiveActiveSolicitud}
                    matchedDriver={matchedLiveDriver}
                    userLocation={userLocation}
                    isDriverViewer={false}
                    isViajanteViewer={Boolean(
                      isViajanteProfile &&
                        myLiveActiveSolicitud.viajanteId &&
                        !(
                          (currentUser.id && myLiveActiveSolicitud.pasajeroId === currentUser.id) ||
                          (currentUser.uid && myLiveActiveSolicitud.pasajeroId === currentUser.uid)
                        )
                    )}
                    currentUserName={currentUser.nombre || currentUser.name}
                    onLocateOnMap={() => {
                      if (matchedLiveDriver) {
                        setActiveTrackingTaxi(matchedLiveDriver);
                        showToast(`Trazando trayectoria con ${matchedLiveDriver.driverName}`);
                      } else {
                        setActiveTab('taxi');
                      }
                    }}
                    onOpenTaxiTab={() => setActiveTab('taxi')}
                    onClose={() => {
                      if (mapGlassAutoHideTimerRef.current) {
                        clearTimeout(mapGlassAutoHideTimerRef.current);
                        mapGlassAutoHideTimerRef.current = null;
                      }
                      setActiveMapGlassRideId(null);
                    }}
                  />
                </div>
              ) : (myLiveActiveSolicitud.estado === 'aceptado' || myLiveActiveSolicitud.estado === 'en_camino') &&
                myLiveActiveSolicitud.codigoSeguridad ? (
                <button
                  type="button"
                  onClick={() => setActiveMapGlassRideId(myLiveActiveSolicitud.id)}
                  title="Ver Código de Viaje"
                  className="absolute top-14 left-3 z-[48] px-3 py-2 rounded-2xl bg-[#101114]/95 border-2 border-[#FFF19A] text-white shadow-[0_6px_18px_rgba(0,0,0,0.65)] flex items-center gap-2 cursor-pointer active:scale-95 transition-all"
                >
                  <KeyRound className="w-4 h-4 text-[#FFF19A] shrink-0" />
                  <span className="text-[11px] font-bold">Código de Viaje:</span>
                  <span className="font-mono font-black text-sm text-[#FFF19A] tracking-wider">
                    {myLiveActiveSolicitud.codigoSeguridad}
                  </span>
                </button>
              ) : null)}

            {/* Pop-up global de 5 segundos en la sección principal del mapa cuando un vehículo queda DESOCUPADO */}
            {desocupadoMapPopup && (
              <div
                role="status"
                aria-live="polite"
                className="absolute top-16 left-1/2 -translate-x-1/2 z-[55] w-[calc(100vw-1.5rem)] max-w-md pointer-events-auto uppa-card-enter"
              >
                <div className="uppa-glass-ios rounded-2xl border-2 border-[#B7F36B] shadow-[0_12px_32px_rgba(0,0,0,0.72)] p-3.5 text-white flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setDesocupadoMapPopup(null);
                      setActiveTab('taxi');
                    }}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer group"
                    title="Ir a Taxis & Motos"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#B7F36B] text-[#101114] flex items-center justify-center shrink-0 border border-[#101114]">
                      {desocupadoMapPopup.vehicleType === 'moto' ? (
                        <Bike className="w-5 h-5" />
                      ) : (
                        <Car className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-[13px] font-black text-[#B7F36B] group-hover:text-[#FFF19A] transition-colors leading-snug tracking-wide">
                        VEHICULO DISPONIBLE IR A TAXIS &amp; MOTOS
                      </p>
                      <p className="text-[11px] text-white/85 truncate mt-0.5">
                        {desocupadoMapPopup.driverName} · Disponible ahora
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDesocupadoMapPopup(null)}
                    className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                    title="Cerrar aviso"
                    aria-label="Cerrar aviso"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Cartel Oficial de Alerta Push de Administración UPPA en la sección del Mapa (5 segundos) */}
            {mapAdminAlert && mapAdminAlert.expiresAt !== null && (() => {
              const remainingMs = Math.max(0, mapAdminAlert.expiresAt - mapAdminAlertNow);
              if (remainingMs <= 0) return null;
              const progressPct = Math.max(0, Math.min(100, (remainingMs / 5000) * 100));

              return (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="absolute top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100vw-2rem)] max-w-md pointer-events-auto animate-in fade-in slide-in-from-top-3 duration-200"
                >
                  <div className="rounded-2xl bg-[#101114]/95 backdrop-blur-xl border-2 border-[#FFF19A] shadow-[0_12px_34px_rgba(0,0,0,0.82)] overflow-hidden text-white">
                    <div className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[#FFF19A] text-[#101114] border border-[#101114] flex items-center justify-center shrink-0">
                            <Radio className="w-4 h-4 animate-pulse" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded bg-[#FFF19A]/20 text-[#FFF19A] border border-[#FFF19A]/45 text-[9.5px] font-black uppercase tracking-wide">
                                Alerta Oficial UPPA
                              </span>
                              <span className="text-[10px] font-mono font-bold text-[#B7F36B]">
                                {(remainingMs / 1000).toFixed(1)}s
                              </span>
                            </div>
                            <h4 className="text-xs sm:text-sm font-black text-white leading-snug mt-1">
                              {mapAdminAlert.title}
                            </h4>
                            {mapAdminAlert.body && (
                              <p className="text-[11px] sm:text-xs text-white/85 leading-snug mt-0.5">
                                {mapAdminAlert.body}
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setMapAdminAlert(null)}
                          className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                          title="Cerrar cartel"
                          aria-label="Cerrar cartel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 text-[10px] text-[#9299A5]">
                        <span>También publicado en el Chat General</span>
                        <button
                          type="button"
                          onClick={() => {
                            setMapAdminAlert(null);
                            setActiveTab('chat');
                          }}
                          className="px-2 py-1 rounded-lg bg-[#202329] hover:border-[#FFF19A] border border-white/15 text-[#FFF19A] font-bold cursor-pointer transition-colors"
                        >
                          Ver en Chat
                        </button>
                      </div>
                    </div>

                    <div className="h-1 w-full bg-white/10">
                      <div
                        className="h-full bg-gradient-to-r from-[#FFF19A] to-[#B7F36B] transition-[width] duration-100 ease-linear"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Aviso en vivo para el pasajero al finalizar el viaje (por encima de los botones inferiores) */}
            {unratedCompletedPassengerRide &&
              unratedCompletedPassengerRide.id !== dismissedRateBannerId && (
                <div className="absolute bottom-36 lg:bottom-24 left-1/2 -translate-x-1/2 z-[56] w-[calc(100vw-1.5rem)] max-w-md pointer-events-auto uppa-card-enter">
                  <div className="uppa-glass-ios rounded-2xl border-2 border-[#FFF19A]/75 shadow-[0_12px_32px_rgba(0,0,0,0.78)] p-3 text-white flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#B7F36B] text-[#101114] border border-[#101114] flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-[#B7F36B] truncate">
                          Viaje finalizado con {unratedCompletedPassengerRide.choferNombre || 'tu chofer'}
                        </p>
                        <p className="text-[11px] text-[#9299A5] truncate">
                          {unratedCompletedPassengerRide.destino || 'Calificá el servicio para el ranking en vivo'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          playMicroSound('ui_tap');
                          setMapCalificarTarget({
                            driverId:
                              unratedCompletedPassengerRide.choferId ||
                              unratedCompletedPassengerRide.choferNombre ||
                              'chofer',
                            driverName: unratedCompletedPassengerRide.choferNombre || 'Prestador UPPA',
                            solicitudId: unratedCompletedPassengerRide.id,
                            origen: unratedCompletedPassengerRide.origen,
                            destino: unratedCompletedPassengerRide.destino,
                          });
                        }}
                        title="Calificar prestador"
                        className="min-h-[38px] px-3 py-1.5 rounded-xl uppa-cta-yellow uppa-calificar-destello font-black text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 fill-[#101114]" />
                        <span>Calificar Viaje</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissedRateBannerId(unratedCompletedPassengerRide.id)}
                        className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
                        title="Cerrar"
                        aria-label="Cerrar aviso"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

            {/* Contenedor flotante encima del banner y por encima de los botones inferiores en móvil, tablet y desktop */}
            <div
              className={`absolute left-0 right-0 pointer-events-none flex flex-col justify-end ${
                isMapLiveCardExpanded
                  ? 'top-2 sm:top-3 z-[48]'
                  : isAdBannerShowing
                  ? 'top-2 sm:top-3 z-[43]'
                  : 'top-12 sm:top-14 z-[43]'
              } ${
                isAdBannerShowing
                  ? 'bottom-[264px] sm:bottom-[304px] lg:bottom-[328px]'
                  : 'bottom-[108px] sm:bottom-[142px] lg:bottom-[82px]'
              }`}
            >
              {isTrainCorridorActive ? (
                <TrenesMitreLiveContainer
                  userLocation={userLocation}
                  allEvents={eventsWithStreet}
                  recentChatMessages={communityChatList}
                  hasActivePassengerTracking={Boolean(liveActiveTrackingPassenger)}
                  isExternalMenuOpen={isHeaderMenuOpen || isProfileDropdownOpen}
                  onOpenTrainSection={(stationId) => {
                    setSelectedTrainStation(stationId);
                    setActiveTab('tren');
                  }}
                  mitreOfficialState={mitreOfficialState}
                  weather={gpsWeather}
                  onExpandedChange={setIsMapLiveCardExpanded}
                />
              ) : (
                <Linea228LiveContainer
                  onOpenChat={() => setActiveTab('chat')}
                  busEvents={busLocationEvents}
                  allEvents={eventsWithStreet}
                  recentChatMessages={communityChatList}
                  availableTaxis={marketplaceTaxis}
                  viajesProgramados={viajesProgramadosList}
                  activeRequests={solicitudesList}
                  onRequestSharedAlternative={handleRequestSharedAlternativeFromAi}
                  onOpenSharedRideForm={handleRequestSharedAlternativeFromAi}
                  onRequestPedirTransporte={handleRequestPedirTransporte}
                  onOpenTaxis={() => setActiveTab('taxi')}
                  onOpenStops={() => {
                    setActiveTab('map');
                    setIsStopsPanelOpen((prev) => !prev);
                  }}
                  isStopsOpen={isStopsPanelOpen}
                  pendingRequestsCount={isDriverBlockedForNewRequests ? 0 : activePendingTransportRequests.length}
                  userLocation={userLocation}
                  hasActivePassengerTracking={Boolean(liveActiveTrackingPassenger)}
                  hasActivePassengerRide={Boolean(myLiveActiveSolicitud)}
                  isExternalMenuOpen={isHeaderMenuOpen || isProfileDropdownOpen}
                  activeCorridor={activeCorridor}
                  isViajanteProfile={isViajanteProfile}
                  isPasajeroProfile={isPasajeroProfile}
                  isDriverProfile={isDriverRoleProfile}
                  weather={gpsWeather}
                  mitreOfficialState={mitreOfficialState}
                  onExpandedChange={setIsMapLiveCardExpanded}
                />
              )}
            </div>

            <EventBottomSheet
              event={selectedEventWithStreet}
              currentUserId={currentUser.id}
              onClose={() => {
                clearSelectedEventAutoClose();
                setSelectedEvent(null);
              }}
              onConfirm={handleConfirmEvent}
              onReportFalse={handleReportFalseEvent}
              onOpenContextualChat={handleOpenContextualChat}
            />
          </div>
        )}

        {activeTab === 'taxi' && (
          <motion.div
            key="tab-taxi"
            initial={{ opacity: 0, filter: 'blur(8px)', scale: 0.99 }}
            animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 min-h-0 w-full h-full overflow-hidden flex flex-col"
          >
            <Suspense
              fallback={
                <div className="flex-1 w-full h-full flex items-center justify-center uppa-aurora-canvas text-[#9299A5] text-xs font-bold">
                  Cargando Taxis, Motos &amp; Viaje Compartido...
                </div>
              }
            >
              <TaxiMarketplace
                taxis={marketplaceTaxis}
                currentUserId={currentUser.id}
                currentUserName={currentUser.name}
                currentUserPhone={currentUser.phone}
                currentUserRole={
                  isDriverUser
                    ? resolvedDriverServiceType === 'delivery'
                      ? 'chofer_delivery'
                      : resolvedDriverServiceType === 'flete'
                      ? 'chofer_flete'
                      : resolvedDriverServiceType === 'moto'
                      ? 'chofer_moto'
                      : 'chofer_auto'
                    : isViajanteProfile
                    ? 'viajante'
                    : isPasajeroProfile
                    ? 'passenger'
                    : currentUser.role
                }
                isDriverHabilitado={isDriverHabilitado}
                isPasajeroProfile={isPasajeroProfile}
                isViajanteProfile={isViajanteProfile}
                onRequirePasajeroRole={() => {
                  if (activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'pasajero') {
                    showToast(activeRideRoleLock.message);
                    return;
                  }
                  showToast(
                    'Para pedir transporte alternativo tu perfil debe estar en "Pasajero". Cambiá tu rol a Pasajero en tu perfil.'
                  );
                  if (isLoggedIn) {
                    setIsProfileDropdownOpen(true);
                  } else {
                    setIsAuthModalOpen(true);
                  }
                }}
                userLocation={userLocation}
                onOpenInfo={() => setSectionInfoModal('taxi')}
                onOpenPublishModal={(tab, vehicleType) =>
                  handleRequestPrestarServicio(tab || 'transfer', vehicleType)
                }
                onSelectTaxiOnMap={(taxi) => {
                  setActiveTrackingTaxi(taxi);
                  setActiveTab('map');
                  showToast(`Trazando trayectoria con ${taxi.driverName}`);
                }}
                onLocatePassengerOnMap={(solicitud) => {
                  setActiveTrackingPassenger(solicitud);
                  setActiveTab('map');
                  const isToViajante = Boolean(
                    solicitud.viajeCompartido &&
                      solicitud.viajanteId &&
                      solicitud.pasajeroSubioVehiculo
                  );
                  showToast(
                    isToViajante
                      ? `📍 Ubicación del Viajante ${solicitud.viajanteNombre || ''} habilitada en GPS`
                      : `📍 Ubicación de ${solicitud.nombrePasajero} habilitada en GPS`
                  );
                }}
                viajanteCompatAlarmRinging={isViajanteMatchAlarmRinging}
                viajanteCompatAlarmMuted={isViajanteMatchAlarmMuted}
                onToggleViajanteCompatAlarm={handleToggleViajanteMatchAlarm}
                isDriverOnline={isDriverOnline}
                onToggleDriverOnline={handleToggleDriverOnline}
                isAdBannerShowing={isAdBannerShowing}
              />
            </Suspense>
          </motion.div>
        )}

        {activeTab === 'chat' && (
          <motion.div
            key="tab-chat"
            initial={{ opacity: 0, filter: 'blur(8px)', scale: 0.99 }}
            animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 w-full h-full overflow-hidden flex flex-col"
          >
            <Suspense
              fallback={
                <div className="flex-1 w-full h-full flex items-center justify-center uppa-aurora-canvas text-[#9299A5] text-xs font-bold">
                  Cargando Chat Comunitario...
                </div>
              }
            >
              <CommunityChat
                currentUser={currentUser}
                activeCorridor={activeCorridor}
                activeContextEvent={contextEventForChat}
                onClearContextEvent={() => setContextEventForChat(null)}
                onOpenInfo={() => setSectionInfoModal('chat')}
                availableTaxis={marketplaceTaxis}
                viajesProgramados={viajesProgramadosList}
                activeRequests={solicitudesList}
                mapEvents={eventsWithStreet}
                onRequestSharedAlternative={handleRequestSharedAlternativeFromAi}
                onOpenTaxis={() => setActiveTab('taxi')}
              />
            </Suspense>
          </motion.div>
        )}

        {activeTab === 'admin' && (
          <motion.div
            key="tab-admin"
            initial={{ opacity: 0, filter: 'blur(8px)', scale: 0.99 }}
            animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 w-full h-full overflow-hidden flex flex-col"
          >
            <Suspense
              fallback={
                <div className="flex-1 w-full h-full flex items-center justify-center uppa-aurora-canvas text-[#9299A5] text-xs font-bold">
                  Cargando Panel Administrador...
                </div>
              }
            >
              <AdminPanel
                events={eventsWithStreet}
                ads={ads}
                taxis={taxis}
                onDeleteEvent={handleDeleteEvent}
                onVerifyEvent={handleVerifyEvent}
                onBroadcastAlert={handleBroadcastAlert}
                currentUser={currentUser}
              />
            </Suspense>
          </motion.div>
        )}

        {activeTab === 'tren' && (
          <motion.div
            key="tab-tren"
            initial={{ opacity: 0, filter: 'blur(8px)', scale: 0.99 }}
            animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 w-full h-full overflow-y-auto"
          >
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center uppa-aurora-canvas text-[#9299A5] text-xs font-bold">
                  Cargando Horarios de Tren...
                </div>
              }
            >
              <TrainScheduleSection
                initialStationId={selectedTrainStation}
                onBackToMap={() => setActiveTab('map')}
                mitreOfficialState={mitreOfficialState}
              />
            </Suspense>
          </motion.div>
        )}

        {activeTab === 'ccv' && (
          <motion.div
            key="tab-ccv"
            initial={{ opacity: 0, filter: 'blur(6px)', scale: 0.99 }}
            animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 w-full h-full overflow-hidden flex flex-col bg-white"
          >
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center bg-white text-slate-700 text-xs font-bold">
                  Iniciando UPPA · Asistente de Voz...
                </div>
              }
            >
              <ControlVozSection
                currentUser={currentUser}
                userLocation={userLocation}
                activeCorridor={activeCorridor}
                gpsWeather={gpsWeather}
                events={eventsWithStreet}
                recentChatMessages={communityChatList}
                availableTaxis={marketplaceTaxis}
                viajesProgramados={viajesProgramadosList}
                activeRequests={solicitudesList}
                mitreOfficialState={mitreOfficialState}
                ads={ads}
                calificaciones={allCalificacionesList}
                connectedUsersCount={connectedUsersCount}
                roleLabel={activeProfileRoleVisual.roleLabel}
                isPasajeroProfile={isPasajeroProfile}
                isViajanteProfile={isViajanteProfile}
                isDriverProfile={isDriverRoleProfile}
                hasActiveRideLock={activeRideRoleLock.isLocked}
                activeRideLockMessage={activeRideRoleLock.message}
                onBackToMap={() => {
                  setActiveTab('map');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                  }, 60);
                }}
                onOpenTaxis={() => setActiveTab('taxi')}
                onOpenTren={() => setActiveTab('tren')}
                onOpenChat={() => setActiveTab('chat')}
                onOpenStops={() => {
                  setActiveTab('map');
                  setIsStopsPanelOpen(true);
                }}
                onOpenSos={(mode?: SosVoiceAction) => {
                  const chosen = mode || 'open_panel';
                  lastSosVoiceActionRef.current = { action: chosen, at: Date.now() };
                  triggerSosEmergencyDispatchRef.current(chosen);
                }}
                onOpenViajante={() => {
                  setIsStopsPanelOpen(false);
                  if (activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'viajante') {
                    showToast(activeRideRoleLock.message);
                    return;
                  }
                  if (!isViajanteProfile) {
                    void handleSwitchRoleInSession('viajante');
                  }
                  setActiveTab('taxi');
                }}
                onOpenTicket={() => {
                  setIsStopsPanelOpen(false);
                  setActiveTab('map');
                  setIsTicketModalOpen(true);
                }}
                onOpenPublicidad={() => {
                  setIsStopsPanelOpen(false);
                  setIdleSpotlightAd(null);
                  setIsAdBannerEnabled(true);
                  setActiveTab('map');
                  showToast('Banner publicitario habilitado en el mapa');
                }}
                onHandsFreeNavigateAway={() => {
                  setIsHandsFreeVoiceReturnActive(true);
                  showToast(
                    'Manos libres activo: decí "volver" para regresar al asistente'
                  );
                }}
                onSwitchToPasajero={async () => {
                  if (activeRideRoleLock.isLocked) {
                    showToast(activeRideRoleLock.message);
                    return false;
                  }
                  await handleSwitchRoleInSession('pasajero');
                  return true;
                }}
                onTransportRequestCreated={() => {
                  showToast('Pedido emitido desde CCV');
                }}
                onPublishDriverSubmission={(listing, payment) => {
                  setPayments((prev) => [
                    {
                      ...payment,
                      id: `pay-${Date.now()}`,
                      status: 'pending',
                      createdAt: 'Recién',
                    },
                    ...prev,
                  ]);
                  if (listing.driverName) {
                    showToast(`Registro y comprobante de ${listing.driverName} guardados`);
                  }
                }}
                onActivateDriverSession={(session) => {
                  activateDriverSessionInApp(session, 'keep');
                }}
                showToast={showToast}
              />
            </Suspense>
          </motion.div>
        )}
      </main>

      {/* Barra Flotante de Acceso Rápido al Chat Comunitario (visible en otras pantallas excepto Chat, Taxis & Motos y CCV) */}
      {activeTab !== 'chat' && activeTab !== 'taxi' && activeTab !== 'ccv' && latestCommunityMessage && latestCommunityMessage.id !== dismissedChatMsgId && (
        <div
          className={`fixed right-3 sm:right-5 max-w-[calc(100vw-24px)] sm:max-w-sm z-[46] uppa-blur-sheet ${
            isAdBannerShowing
              ? 'bottom-[264px] sm:bottom-[304px] lg:bottom-[328px]'
              : activeTab === 'map'
              ? 'bottom-36 lg:bottom-24'
              : 'bottom-24 sm:bottom-28'
          }`}
        >
          <div className="p-2.5 rounded-2xl uppa-glass-ios border-2 border-[#FFF19A]/50 flex items-center justify-between gap-2.5 text-xs">
            <button
              onClick={() => setActiveTab('chat')}
              title="Abrir Chat"
              className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer group"
            >
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FFF19A]/25 to-white/5 text-[#FFF19A] flex items-center justify-center shrink-0 border border-[#FFF19A]/40">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-white text-[11px] truncate group-hover:text-[#FFF19A]">
                    {latestCommunityMessage.nombreUsuario}
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/45 shrink-0">
                    Escribió en Chat
                  </span>
                </div>
                <p className="text-[11px] text-[#9299A5] truncate">
                  {latestCommunityMessage.texto}
                </p>
              </div>
            </button>

            <button
              onClick={() => setActiveTab('chat')}
              title="Ver Chat"
              className="min-h-[38px] px-3 py-1.5 rounded-xl uppa-cta-yellow font-black text-xs shrink-0 cursor-pointer flex items-center gap-1"
            >
              <span>Ver Chat</span>
            </button>

            <button
              onClick={() => setDismissedChatMsgId(latestCommunityMessage.id)}
              className="p-2 rounded-lg text-[#9299A5] hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              title="Cerrar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Dock inferior: sobre el mapa usa efecto cristal translúcido dejando ver el mapa real por debajo */}
      <div
        className={
          activeTab === 'map'
            ? 'absolute bottom-0 left-0 right-0 z-40 pointer-events-none flex flex-col'
            : 'shrink-0 z-40 flex flex-col'
        }
      >
        {/* Footer Advertising Banner: carrusel completo manual o destello aleatorio 8.5s en reposo */}
        {isAdBannerShowing ? (
          <div className="pointer-events-auto animate-in fade-in slide-in-from-bottom-2 duration-200">
            <AdBanner
              ads={ads}
              spotlightAd={isAdBannerEnabled ? null : idleSpotlightAd}
              spotlightDurationMs={8500}
              onHideAds={() => {
                if (isAdBannerEnabled) {
                  setIsAdBannerEnabled(false);
                  showToast('Publicidad deshabilitada · Menú de navegación restaurado');
                }
                setIdleSpotlightAd(null);
              }}
              onOpenAuspicio={() => {
                setIdleSpotlightAd(null);
                setIsContactAdOpen(true);
              }}
            />
          </div>
        ) : (
        /* Barra de Navegación Inferior — Fija cuando la publicidad está desactivada */
        <nav
          className={`pointer-events-auto shrink-0 w-full max-w-full overflow-x-hidden px-1 min-[390px]:px-1.5 sm:px-3 pt-1 pb-1 sm:py-2 safe-area-pb transition-colors duration-300 ${
            activeTab === 'map'
              ? 'bg-white border-t border-slate-200 shadow-[0_-6px_22px_rgba(15,23,42,0.12)]'
              : 'uppa-frosted-bar border-t border-white/15'
          }`}
        >
        {(() => {
          const isMapWhiteDock = activeTab === 'map';
          const btnMapa = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                if (activeTab !== 'map') {
                  setActiveTab('map');
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                  }, 60);
                  showToast(
                    isTrainCorridorActive
                      ? 'Mapa activo: 🚆 Estaciones de Trenes (Línea Mitre)'
                      : activeCorridor === 'zarate-lujan'
                      ? 'Mapa activo: Zárate ↔ Luján'
                      : activeCorridor === 'zarate-escobar'
                      ? 'Mapa activo: Zárate ↔ Escobar'
                      : activeCorridor === 'linea-194'
                      ? 'Mapa activo: 🟠 Línea 194 · Zárate ↔ Once'
                      : activeCorridor === 'linea-204'
                      ? 'Mapa activo: 🟣 Línea 204 · Zárate ↔ Escobar'
                      : activeCorridor === 'lima-zarate'
                      ? 'Mapa activo: 🌹 Lima ↔ Zárate'
                      : 'Mapa activo: Zárate ↔ Campana'
                  );
                  return;
                }
                if (isTrainCorridorActive) {
                  setIsTrainCorridorActive(false);
                  handleChangeCorridor('zarate-campana');
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('uppa-map-fit-route'));
                    window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                  }, 60);
                  showToast('Recorrido cambiado a: Zárate ↔ Campana');
                  return;
                }
                if (activeCorridor === 'lima-zarate') {
                  setIsTrainCorridorActive(true);
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('uppa-map-fit-route'));
                    window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                    window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                  }, 60);
                  showToast('Recorrido cambiado a: 🚆 Estaciones de Trenes (Línea Mitre)');
                  return;
                }
                const nextCorridor: CorridorId =
                  activeCorridor === 'zarate-campana'
                    ? 'zarate-lujan'
                    : activeCorridor === 'zarate-lujan'
                    ? 'zarate-escobar'
                    : activeCorridor === 'zarate-escobar'
                    ? 'linea-194'
                    : activeCorridor === 'linea-194'
                    ? 'linea-204'
                    : 'lima-zarate';
                handleChangeCorridor(nextCorridor);
                setTimeout(() => {
                  window.dispatchEvent(new CustomEvent('uppa-map-fit-route'));
                  window.dispatchEvent(new CustomEvent('uppa-linea228-open-from-map-btn'));
                  window.dispatchEvent(new CustomEvent('uppa-map-show-controls'));
                }, 60);
                showToast(
                  nextCorridor === 'zarate-lujan'
                    ? 'Recorrido cambiado a: Zárate ↔ Luján'
                    : nextCorridor === 'zarate-escobar'
                    ? 'Recorrido cambiado a: Zárate ↔ Escobar'
                    : nextCorridor === 'linea-194'
                    ? 'Recorrido cambiado a: 🟠 Línea 194 (Zárate ↔ Once)'
                    : nextCorridor === 'linea-204'
                    ? 'Recorrido cambiado a: 🟣 Línea 204 (Zárate ↔ Escobar)'
                    : 'Recorrido cambiado a: 🌹 Lima ↔ Zárate'
                );
              }}
              data-tooltip="Ir a Líneas o tocar nuevamente para cambiar de recorrido (incluye Estaciones de Trenes)"
              aria-label="Líneas"
              className={`min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                activeTab === 'map'
                  ? isTrainCorridorActive
                    ? 'bg-gradient-to-br from-sky-500 to-sky-600 border-sky-600 text-white shadow-sm'
                    : 'bg-gradient-to-br from-amber-300 to-amber-400 border-amber-400 text-slate-950 shadow-sm'
                  : 'bg-white/[0.06] backdrop-blur-md border-white/15 text-white hover:border-[#FFF19A] hover:bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              {isTrainCorridorActive ? (
                <TrainFront className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              ) : (
                <Bus className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              )}
              <span className="text-[9px] min-[390px]:text-[10px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0">
                Líneas
              </span>
            </button>
          );

          const btnTaxis = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                setActiveTab('taxi');
              }}
              data-tooltip="Pedir Auto/Moto o ver vehículos disponibles"
              aria-label="Taxis & Motos"
              className={`relative min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                activeTab === 'taxi' && !isViajanteProfile
                  ? 'bg-gradient-to-br from-[#CAFB8D] to-[#9EE84B] border-white/80 text-[#101114] shadow-[0_6px_18px_rgba(183,243,107,0.38),inset_0_1px_0_rgba(255,255,255,0.7)]'
                  : !isDriverBlockedForNewRequests && activePendingTransportRequests.length > 0
                  ? isMapWhiteDock
                    ? 'bg-red-50 border-red-400 text-red-700 shadow-sm animate-pulse'
                    : 'bg-red-500/20 backdrop-blur-md border-red-400 text-red-100 shadow-[0_0_14px_rgba(239,68,68,0.5)] animate-pulse'
                  : isMapWhiteDock
                  ? 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-white/[0.06] backdrop-blur-md border-white/15 text-white hover:border-[#B7F36B] hover:bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              <div className="flex items-center -space-x-1 shrink-0">
                <Bike className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <Car className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <span className="text-[8.5px] min-[390px]:text-[9.5px] sm:text-[11px] lg:text-xs font-black tracking-tight leading-none whitespace-nowrap shrink-0">
                Taxis &amp; Motos
              </span>
              {!isDriverBlockedForNewRequests && activePendingTransportRequests.length > 0 && (
                <span className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 px-1 sm:px-1.5 py-0.2 rounded-full bg-red-500 text-white font-black text-[8.5px] sm:text-[9px] min-w-3.5 sm:min-w-4 text-center border border-[#101114]">
                  {activePendingTransportRequests.length}
                </span>
              )}
            </button>
          );

          const sosButton = activeSosWhatsAppUrl ? (
            <a
              href={activeSosWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-tooltip='SOS: Tocá o decí "SOS", "Auxilio", "Emergencia" o "Socorro" para abrir WhatsApp directo'
              aria-label="SOS: Enviar alerta por WhatsApp o activar por voz"
              className="relative w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full bg-gradient-to-b from-[#FF2A2A] via-[#E50000] to-[#B00000] border-2 border-white text-white uppa-sos-active-btn hover:brightness-110 active:scale-95 flex flex-col items-center justify-center shrink-0 transition-all cursor-pointer mx-auto"
            >
              <span className="absolute -inset-1 rounded-full border-2 border-[#FF3B3B] animate-ping pointer-events-none opacity-75" />
              <span className="relative z-10 flex flex-col items-center justify-center gap-0.5 text-white uppa-sos-white-titilando">
                <PhoneCall className="w-3.5 h-3.5 sm:w-[18px] sm:h-[18px] shrink-0 text-white" strokeWidth={2.6} />
                <span className="text-[8.5px] sm:text-[10px] font-black tracking-wider leading-none text-white">
                  SOS
                </span>
              </span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              aria-disabled="true"
              data-tooltip="SOS sin número asignado: cargá un contacto SOS opcional en tu ficha de Pasajero, Viajante o Prestador"
              aria-label="SOS desactivado"
              className="w-[44px] h-[44px] sm:w-[54px] sm:h-[54px] rounded-full bg-gradient-to-b from-[#DC1414] via-[#B80B0B] to-[#8F0505] border-2 border-[#FF8585]/80 text-white/90 shadow-[0_0_14px_rgba(220,20,20,0.45),inset_0_1px_1px_rgba(255,255,255,0.22)] flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-default select-none mx-auto"
            >
              <PhoneCall className="w-3.5 h-3.5 sm:w-[18px] sm:h-[18px] shrink-0 text-white/90" />
              <span className="text-[8.5px] sm:text-[10px] font-black tracking-wider leading-none text-white/95">
                SOS
              </span>
            </button>
          );

          const isViajanteLockedOut =
            activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'viajante';
          const viajanteLedMode =
            isViajanteProfile && !isViajanteLockedOut ? viajanteCompatInfo.mode : 'none';

          const btnViajante = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                if (isViajanteLockedOut) {
                  showToast(activeRideRoleLock.message);
                  return;
                }
                if (!isViajanteProfile) {
                  handleSwitchRoleInSession('viajante');
                }
                setActiveTab('taxi');
              }}
              data-tooltip={
                isViajanteLockedOut
                  ? activeRideRoleLock.message
                  : viajanteLedMode === 'compatible'
                  ? `Testigo Viajante: ¡Compatibilidad ${
                      viajanteCompatInfo.bestIncomingProposal?.propuestaScore ||
                      viajanteCompatInfo.bestCompatible?.score ||
                      viajanteCompatInfo.bestPeerCompatible?.match.score ||
                      ''
                    }% en tu viaje programado!`
                  : viajanteLedMode === 'emparejado'
                  ? 'Testigo Viajante: Viaje Compartido Emparejado'
                  : viajanteLedMode === 'waiting'
                  ? 'Testigo Viajante activo: monitoreando compatibilidad de tu viaje programado'
                  : 'Activar rol Viajante para ver y agendar viajes compartidos'
              }
              aria-label="Viajante"
              className={`relative min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                viajanteLedMode === 'compatible'
                  ? isMapWhiteDock
                    ? 'uppa-viajante-testigo-amber bg-amber-50 border-amber-400 text-amber-800 shadow-sm'
                    : 'uppa-viajante-testigo-amber bg-gradient-to-br from-amber-400/25 via-lime-400/15 to-amber-500/25 border-amber-400 text-amber-100 shadow-[0_0_16px_rgba(245,158,11,0.5)]'
                  : viajanteLedMode === 'emparejado'
                  ? isMapWhiteDock
                    ? 'uppa-viajante-testigo-green bg-emerald-50 border-emerald-500 text-emerald-800 shadow-sm'
                    : 'uppa-viajante-testigo-green bg-gradient-to-br from-emerald-400/20 to-[#B7F36B]/20 border-[#B7F36B] text-[#E4FFD0] shadow-[0_0_14px_rgba(183,243,107,0.4)]'
                  : isViajanteProfile && activeTab === 'taxi'
                  ? 'bg-gradient-to-br from-sky-300 to-sky-500 border-white/80 text-[#101114] shadow-[0_6px_18px_rgba(56,189,248,0.42),inset_0_1px_0_rgba(255,255,255,0.65)]'
                  : isViajanteLockedOut
                  ? isMapWhiteDock
                    ? 'bg-slate-100 border-slate-200 text-slate-400 opacity-75'
                    : 'bg-white/[0.04] backdrop-blur-md border-amber-400/35 text-[#9299A5] opacity-65'
                  : isMapWhiteDock
                  ? 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100 hover:border-sky-300 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-sky-500/[0.08] backdrop-blur-md border-sky-400/35 text-sky-200 hover:border-[#38BDF8] hover:bg-sky-500/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              <Users className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="text-[9px] min-[390px]:text-[10px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0">
                Viajante
              </span>
              {isViajanteLockedOut && (
                <Lock className="w-3 h-3 text-amber-300 absolute top-1.5 right-1.5" />
              )}
              {viajanteLedMode === 'compatible' && (
                <span className="absolute top-1.5 right-1.5 flex h-3 w-3" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-85" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-400 border border-[#101114] shadow-[0_0_8px_#F59E0B]" />
                </span>
              )}
              {viajanteLedMode === 'emparejado' && (
                <span
                  className="absolute top-1.5 right-1.5 inline-flex h-2.5 w-2.5 rounded-full bg-[#B7F36B] border border-[#101114] shadow-[0_0_8px_#B7F36B]"
                  aria-hidden="true"
                />
              )}
              {viajanteLedMode === 'waiting' && (
                <span
                  className="absolute top-1.5 right-1.5 inline-flex h-2 w-2 rounded-full bg-sky-300 border border-[#101114]"
                  aria-hidden="true"
                />
              )}
            </button>
          );

          const btnChat = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                setActiveTab('chat');
              }}
              data-tooltip="Abrir chat comunitario por recorrido"
              aria-label="Chat"
              className={`relative min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                activeTab === 'chat'
                  ? 'bg-gradient-to-br from-[#FFF5AE] to-[#F9DA4A] border-white/80 text-[#101114] shadow-[0_6px_18px_rgba(255,241,154,0.34),inset_0_1px_0_rgba(255,255,255,0.7)]'
                  : isMapWhiteDock
                  ? 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100 hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-white/[0.06] backdrop-blur-md border-white/15 text-white hover:border-[#FFF19A] hover:bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="text-[9px] min-[390px]:text-[10px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0">
                Chat
              </span>
              {communityChatList.length > 0 && (
                <span className="absolute top-0.5 right-0.5 sm:top-1 sm:right-1 px-1 sm:px-1.5 py-0.2 rounded-full bg-[#B7F36B] text-[#101114] font-black text-[8.5px] sm:text-[9px] min-w-3.5 sm:min-w-4 text-center border border-[#101114]">
                  {communityChatList.length}
                </span>
              )}
            </button>
          );

          const btnTicket = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                setIsTicketModalOpen(true);
              }}
              data-tooltip="Enviar ticket de consulta o soporte"
              aria-label="Ticket"
              className={`min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                isTicketModalOpen
                  ? isMapWhiteDock
                    ? 'bg-gradient-to-br from-amber-300 to-amber-400 border-amber-500 text-slate-950 shadow-sm'
                    : 'bg-gradient-to-br from-[#FFF5AE] to-[#F9DA4A] border-white/80 text-[#101114] shadow-[0_6px_18px_rgba(255,241,154,0.34)]'
                  : isMapWhiteDock
                  ? 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100 hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-white/[0.06] backdrop-blur-md border-white/15 text-white hover:border-[#FFF19A] hover:bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              <Ticket className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="text-[9px] min-[390px]:text-[10px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0">
                Ticket
              </span>
            </button>
          );

          const btnControlVoz = (
            <button
              type="button"
              onClick={() => {
                stopGlobalVoiceReturnMic(true);
                unlockSoundEffectsOnUserGesture();
                activateVoiceExperienceOnUserGesture();
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                setActiveTab('ccv');
              }}
              data-tooltip="Asistente por voz inteligente (decí &quot;Asistente&quot; desde el mapa)"
              aria-label="Asistente"
              className={`min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                activeTab === 'ccv'
                  ? 'bg-white border-white text-[#101114] shadow-[0_6px_18px_rgba(255,255,255,0.45)]'
                  : isMapWhiteDock
                  ? 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100 hover:border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-white/[0.06] backdrop-blur-md border-white/15 text-white hover:border-white hover:bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              <Mic className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="text-[9px] min-[390px]:text-[10px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0">
                Asistente
              </span>
            </button>
          );

          const btnShareQr = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIsStopsPanelOpen(false);
                setIsShareQrModalOpen(true);
              }}
              data-tooltip="Compartir enlace y código QR de UPPA"
              aria-label="Compartir QR"
              className={`min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                isShareQrModalOpen
                  ? isMapWhiteDock
                    ? 'bg-gradient-to-br from-lime-300 to-lime-400 border-lime-500 text-slate-950 shadow-sm'
                    : 'bg-gradient-to-br from-[#CAFB8D] to-[#9EE84B] border-white/80 text-[#101114] shadow-[0_6px_18px_rgba(183,243,107,0.45)]'
                  : isMapWhiteDock
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100 hover:border-emerald-300 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-[#B7F36B]/[0.08] backdrop-blur-md border-[#B7F36B]/45 text-[#B7F36B] hover:border-[#B7F36B] hover:bg-[#B7F36B]/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
              }`}
            >
              <QrCode className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span className="text-[8.5px] min-[390px]:text-[9.5px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0">
                Compartir QR
              </span>
            </button>
          );

          const btnPublicidad = (
            <button
              type="button"
              onClick={() => {
                playMicroSound('ui_tap');
                setIdleSpotlightAd(null);
                const next = !isAdBannerEnabled;
                setIsAdBannerEnabled(next);
                showToast(
                  next
                    ? 'Banner publicitario habilitado'
                    : 'Banner publicitario deshabilitado para ver mejor el mapa'
                );
              }}
              aria-pressed={isAdBannerEnabled}
              data-tooltip={
                isAdBannerEnabled
                  ? 'Deshabilitar banner publicitario para ver mejor el mapa'
                  : 'Activar publicidad destacada y opciones de auspicio'
              }
              aria-label={isAdBannerEnabled ? 'Ocultar publicidad' : 'Mostrar publicidad'}
              className={`min-w-0 min-h-[44px] sm:min-h-[56px] py-1 sm:py-1.5 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl border flex flex-col items-center justify-center gap-0.5 sm:gap-1 text-center transition-all cursor-pointer active:scale-95 uppa-micro-lift ${
                isAdBannerEnabled
                  ? isMapWhiteDock
                    ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100 shadow-sm'
                    : 'bg-[#FFF19A]/15 backdrop-blur-md border-[#FFF19A]/55 text-[#FFF19A] hover:border-[#FFF19A] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                  : isMapWhiteDock
                  ? 'bg-slate-50 border-amber-200 text-amber-700 hover:bg-amber-50 hover:border-amber-300 shadow-[0_1px_2px_rgba(15,23,42,0.05)]'
                  : 'bg-[#FFF19A]/[0.06] backdrop-blur-md text-[#FFF19A]/85 hover:text-[#FFF19A] uppa-publicidad-sutil-glow'
              }`}
            >
              {isAdBannerEnabled ? (
                <Megaphone className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              ) : (
                <EyeOff
                  className={`w-4 h-4 sm:w-5 sm:h-5 shrink-0 ${
                    isMapWhiteDock
                      ? 'text-amber-600'
                      : 'text-[#FFF19A]/80 drop-shadow-[0_0_6px_rgba(255,241,154,0.3)]'
                  }`}
                />
              )}
              <span
                className={`text-[9px] min-[390px]:text-[10px] sm:text-xs font-black leading-none tracking-tight whitespace-nowrap shrink-0 ${
                  !isAdBannerEnabled && !isMapWhiteDock ? 'uppa-publicidad-texto-luminico' : ''
                }`}
              >
                Publicidad
              </span>
            </button>
          );

          return (
            <>
              {/* Mobile y Tablet: SOS exactamente al centro (1fr · auto · 1fr), todo visible sin scroll */}
              <div className="max-w-5xl mx-auto flex flex-col gap-1 lg:hidden">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-1 min-[390px]:gap-1.5 items-center">
                  <div className="grid grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] gap-1 items-center">
                    {btnMapa}
                    {btnTaxis}
                  </div>
                  {sosButton}
                  <div className="grid grid-cols-2 gap-1 items-center">
                    {btnViajante}
                    {btnChat}
                  </div>
                </div>
                <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,0.95fr)] sm:grid-cols-4 gap-1 items-center">
                  {btnTicket}
                  {btnControlVoz}
                  {btnShareQr}
                  {btnPublicidad}
                </div>
              </div>

              {/* Escritorio: 4 botones a la izquierda · SOS exactamente al centro · 4 botones a la derecha */}
              <div className="hidden lg:grid max-w-5xl mx-auto grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-2 items-center">
                <div className="grid grid-cols-4 gap-1.5 items-center">
                  {btnMapa}
                  {btnTaxis}
                  {btnViajante}
                  {btnChat}
                </div>
                {sosButton}
                <div className="grid grid-cols-4 gap-1.5 items-center">
                  {btnTicket}
                  {btnControlVoz}
                  {btnShareQr}
                  {btnPublicidad}
                </div>
              </div>
            </>
          );
        })()}
        </nav>
        )}
      </div>

      {/* Location Modal */}
      {isLocationModalOpen && (
        <Suspense fallback={null}>
          <LocationPermissionModal
            isOpen={isLocationModalOpen}
            userRole={currentUser.role}
            userName={currentUser.name}
            onLocationGranted={handleLocationGranted}
            onDismiss={() => setIsLocationModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Modals (carga diferida bajo demanda) */}
      {isReportModalOpen && (
        <Suspense fallback={null}>
          <ReportEventModal
            isOpen={isReportModalOpen}
            onClose={() => setIsReportModalOpen(false)}
            onSubmit={handleCreateEvent}
            routes={routes}
            initialLat={userLocation?.lat || -34.1683}
            initialLng={userLocation?.lng || -58.9592}
            userLocation={userLocation}
            currentUserName={currentUser.name}
            currentUserId={currentUser.id}
            activeCorridor={activeCorridor}
          />
        </Suspense>
      )}

      {isPedirTransporteOpen && (
        <Suspense fallback={null}>
          <PedirTransporteModal
            isOpen={isPedirTransporteOpen}
            onClose={() => {
              setIsPedirTransporteOpen(false);
              setPedirTransportePreselectShared(false);
            }}
            currentUserId={currentUser.id}
            currentUserName={currentUser.name}
            currentUserPhone={currentUser.phone}
            initialOrigin={userLocation?.address || 'Campana Centro (Plaza Eduardo Costa)'}
            userLocation={userLocation}
            isPasajeroRole={isPasajeroProfile}
            initialViajeCompartido={pedirTransportePreselectShared}
            availableTaxis={marketplaceTaxis}
            onOpenTaxiTab={() => setActiveTab('taxi')}
            onSuccess={() => {
              showToast('¡Aviso emitido! Solo los choferes disponibles recibirán tu solicitud.');
              setActiveTab('taxi');
            }}
          />
        </Suspense>
      )}

      {isPublishTaxiOpen && (
        <Suspense fallback={null}>
          <PublishTaxiModal
            isOpen={isPublishTaxiOpen}
            initialTab={publishTaxiInitialTab}
            initialVehicleType={publishTaxiInitialVehicle}
            initialCity={resolvePassengerCity(userLocation) || ''}
            onClose={() => setIsPublishTaxiOpen(false)}
            onSubmit={handlePublishTaxi}
            onActivateDriverSession={(session) => {
              if (activeRideRoleLock.isLocked && activeRideRoleLock.roleInRide !== 'chofer') {
                showToast(activeRideRoleLock.message);
                return;
              }
              playMicroSound('payment_done');
              setManualPasajeroOverride(false);
              setSessionModeOverride(null);
              try {
                localStorage.removeItem('uppa_manual_pasajero_override');
                localStorage.removeItem('uppa_session_mode_override');
              } catch {}
              setDriverSession(session);
              setDriverDisponibilidadState('desocupado');
              setCurrentUser((prev) => {
                const resolvedSessSvc: PrestadorServiceType =
                  session.serviceType ||
                  (session.esFlete
                    ? 'flete'
                    : session.bolsoDelivery
                    ? 'delivery'
                    : session.vehicleType === 'moto'
                    ? 'moto'
                    : 'auto');
                const resolvedSessRol: 'chofer_moto' | 'chofer_auto' | 'chofer_delivery' | 'chofer_flete' =
                  resolvedSessSvc === 'delivery'
                    ? 'chofer_delivery'
                    : resolvedSessSvc === 'flete'
                    ? 'chofer_flete'
                    : resolvedSessSvc === 'moto'
                    ? 'chofer_moto'
                    : 'chofer_auto';
                const updatedUser: User = {
                  ...prev,
                  role: 'driver',
                  rol: resolvedSessRol,
                  esChofer: true,
                  tipoVehiculo: session.vehicleType,
                  tipoServicioPrestador: resolvedSessSvc,
                  name: session.driverName,
                  nombre: session.driverName,
                  phone: session.whatsapp,
                  ...(session.sosTelefono ? { sosTelefono: session.sosTelefono } : {}),
                };
                try {
                  localStorage.setItem('uppa_session_user', JSON.stringify(updatedUser));
                } catch {}
                return updatedUser;
              });
              const activateKeys = [
                session.driverId,
                session.driverName,
                session.whatsapp,
                currentUser.id,
                currentUser.uid,
                currentUser.name,
                currentUser.phone,
              ].filter(Boolean) as string[];
              activateKeys.forEach((k) => setDriverDisponibilidad(k, 'desocupado'));
              syncDriverDisponibilidadToFirestore(activateKeys, 'desocupado').catch(() => {});
              setActiveTab('taxi');
              showToast(
                session.serviceType === 'flete' || session.esFlete
                  ? `¡Servicio de Flete Habilitado! Temporizador de ${session.hoursPaid}h activo y WhatsApp directo disponible.`
                  : session.serviceType === 'delivery' || session.bolsoDelivery
                  ? `¡Servicio de Delivery Habilitado! Temporizador de ${session.hoursPaid}h activo y WhatsApp directo disponible.`
                  : `¡Servicio de Chofer Habilitado! Temporizador de ${session.hoursPaid}h activo y estado Disponible.`
              );
            }}
            currentUserId={currentUser.id}
            currentUserName={currentUser.name}
            currentUserPhone={currentUser.phone}
            currentUserSosPhone={
              userHabilitacionRecord?.sosTelefono ||
              driverSession?.sosTelefono ||
              currentUser.sosTelefono ||
              ''
            }
            activePaidEndsAt={hasActivePaidDriverHabilitacion ? driverPaidEndsAt : 0}
            hasPendingHabilitacion={hasPendingPaidHabilitacion}
          />
        </Suspense>
      )}

      {isContactAdOpen && (
        <Suspense fallback={null}>
          <ContactAdModal
            isOpen={isContactAdOpen}
            onClose={() => setIsContactAdOpen(false)}
            onSubmitInquiry={(data) =>
              showToast(`Solicitud para "${data.businessName}" registrada. WhatsApp: 3489686939`)
            }
          />
        </Suspense>
      )}

      {isApiModalOpen && (
        <Suspense fallback={null}>
          <PublicApiModal
            isOpen={isApiModalOpen}
            onClose={() => setIsApiModalOpen(false)}
            routes={routes}
            events={eventsWithStreet}
            taxis={taxis}
          />
        </Suspense>
      )}

      {isTicketModalOpen && (
        <Suspense fallback={null}>
          <TicketConsultaModal
            isOpen={isTicketModalOpen}
            onClose={() => setIsTicketModalOpen(false)}
            currentUserName={currentUser.name}
            currentUserEmail={currentUser.email}
            currentUserRole={currentUser.rol || currentUser.role}
            onSubmitted={() =>
              showToast('Ticket listo para enviar a uppatransportecolaborativo@gmail.com')
            }
          />
        </Suspense>
      )}

      {sectionInfoModal && (
        <Suspense fallback={null}>
          <SectionInfoSheetModal
            isOpen={Boolean(sectionInfoModal)}
            initialSection={sectionInfoModal || 'map'}
            isViajanteMode={isViajanteProfile}
            onClose={() => setSectionInfoModal(null)}
          />
        </Suspense>
      )}

      {isShareQrModalOpen && (
        <Suspense fallback={null}>
          <ShareQrModal
            isOpen={isShareQrModalOpen}
            onClose={() => setIsShareQrModalOpen(false)}
            onCopied={(msg) => showToast(msg)}
          />
        </Suspense>
      )}

      {mapCalificarTarget && (
        <Suspense fallback={null}>
          <CalificarChoferModal
            isOpen={Boolean(mapCalificarTarget)}
            onClose={() => setMapCalificarTarget(null)}
            driverId={mapCalificarTarget.driverId}
            driverName={mapCalificarTarget.driverName}
            pasajeroId={currentUser.id}
            pasajeroNombre={currentUser.name}
            rolCalificador={isViajanteProfile ? 'viajante' : 'pasajero'}
            solicitudId={mapCalificarTarget.solicitudId}
            origen={mapCalificarTarget.origen}
            destino={mapCalificarTarget.destino}
            onSuccess={() => {
              markSolicitudAsRated(
                mapCalificarTarget.solicitudId,
                mapCalificarTarget.driverId,
                mapCalificarTarget.driverName
              );
              showToast(`¡Calificación enviada para ${mapCalificarTarget.driverName}! Ranking actualizado.`);
            }}
          />
        </Suspense>
      )}

      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => {
              setIsAuthModalOpen(false);
              setAuthModalDefaultMode(undefined);
            }}
            currentUser={currentUser}
            defaultMode={authModalDefaultMode}
            focusEmailVerificationTick={emailVerificationFocusTick}
            isHabilitado={hasActivePaidDriverHabilitacion}
            onOpenPublishTaxi={(vehicleType) => {
              handleRequestPrestarServicio('transfer', vehicleType);
            }}
            onOpenAdminPanel={() => setActiveTab('admin')}
            onUpdateUser={(updated) => {
              const roleChanged =
                updated.role !== currentUser.role ||
                updated.rol !== currentUser.rol ||
                Boolean(updated.esChofer) !== Boolean(currentUser.esChofer);

              if (roleChanged && activeRideRoleLock.isLocked) {
                showToast(activeRideRoleLock.message);
                const preservedUser: User = {
                  ...updated,
                  role: currentUser.role,
                  rol: currentUser.rol,
                  esChofer: currentUser.esChofer,
                  tipoVehiculo: currentUser.tipoVehiculo,
                };
                setCurrentUser(preservedUser);
                return;
              }

              if (updated.rol === 'viajante' || updated.role === 'viajante') {
                setSessionModeOverride('viajante');
                setManualPasajeroOverride(true);
                try {
                  localStorage.setItem('uppa_session_mode_override', 'viajante');
                  localStorage.setItem('uppa_manual_pasajero_override', '1');
                } catch {}
              } else if (updated.rol === 'pasajero' && !updated.esChofer) {
                setSessionModeOverride('pasajero');
                setManualPasajeroOverride(true);
                try {
                  localStorage.setItem('uppa_session_mode_override', 'pasajero');
                  localStorage.setItem('uppa_manual_pasajero_override', '1');
                } catch {}
              } else if (
                updated.esChofer ||
                updated.rol === 'chofer_moto' ||
                updated.rol === 'chofer_auto' ||
                updated.rol === 'chofer_delivery' ||
                updated.rol === 'chofer_flete' ||
                updated.role === 'driver' ||
                updated.role === 'admin'
              ) {
                setSessionModeOverride(null);
                setManualPasajeroOverride(false);
                try {
                  localStorage.removeItem('uppa_session_mode_override');
                  localStorage.removeItem('uppa_manual_pasajero_override');
                } catch {}
              }
              setCurrentUser(updated);
              if (roleChanged && !userLocation) setIsLocationModalOpen(true);
              if (
                updated.rol === 'viajante' ||
                updated.role === 'viajante' ||
                updated.rol === 'chofer_delivery' ||
                updated.rol === 'chofer_flete'
              ) {
                setActiveTab('taxi');
              }
              const updatedSvcLabel =
                updated.rol === 'chofer_delivery' || updated.tipoServicioPrestador === 'delivery'
                  ? 'Delivery (WhatsApp)'
                  : updated.rol === 'chofer_flete' || updated.tipoServicioPrestador === 'flete'
                  ? 'Flete (WhatsApp)'
                  : updated.rol === 'chofer_moto' || updated.tipoVehiculo === 'moto'
                  ? 'Moto Taxi'
                  : 'Auto Taxi';
              showToast(
                updated.esChofer || updated.rol?.includes('chofer')
                  ? `Rol activo: Prestador (${updatedSvcLabel})`
                  : updated.rol === 'viajante' || updated.role === 'viajante'
                  ? 'Rol activo: Viajante · Viaje Compartido'
                  : updated.role === 'admin'
                  ? 'Rol activo: Administrador UPPA'
                  : 'Rol activo: Pasajero'
              );
            }}
          />
        </Suspense>
      )}

      {/* Non-blocking Login / Register Modal for optional account access */}
      {isLoginModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-4xl max-h-[95vh] overflow-y-auto bg-[#101114] border-2 border-[#FFF19A]/40 rounded-3xl relative shadow-[6px_6px_0px_#202329]">
            <button
              onClick={() => setIsLoginModalOpen(false)}
              title="Cerrar"
              className="absolute top-4 right-4 z-20 w-11 h-11 rounded-xl bg-[#202329] hover:border-[#FFF19A] border border-white/15 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <Suspense fallback={<UppaAccessLoader label="Cargando acceso UPPA..." compact />}>
              <LoginPage
                onLogin={(user) => {
                  setIsAdminPinUnlocked(false);
                  try {
                    sessionStorage.removeItem('uppa_admin_unlocked');
                    localStorage.removeItem('uppa_session_mode_override');
                    localStorage.removeItem('uppa_manual_pasajero_override');
                  } catch {}
                  setSessionModeOverride(null);
                  setManualPasajeroOverride(false);
                  setCurrentUser(user);
                  setIsLoggedIn(true);
                  setIsLoginModalOpen(false);
                  showToast(`¡Hola, ${user.name}!`);
                }}
                onExploreGuest={() => {
                  setIsLoginModalOpen(false);
                  showToast('Modo libre activo');
                }}
              />
            </Suspense>
          </div>
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
