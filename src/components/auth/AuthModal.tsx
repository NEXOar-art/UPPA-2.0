import React, { useState, useEffect, useRef } from 'react';
import { User, PrestadorServiceType, SolicitudTransporteFirestore } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { auth } from '../../config/firebase';
import { updateUserDocument } from '../../services/firestoreService';
import { ResetPasswordModal } from './ResetPasswordModal';
import { GoogleAccountChooserModal } from './GoogleAccountChooserModal';
import { PoliticasTransporteModal, UPPA_POLITICAS_VERSION } from '../taxi/PoliticasTransporteModal';
import { normalizeSosPhone } from '../../utils/sosWhatsapp';
import {
  X,
  Mail,
  User as UserIcon,
  Check,
  KeyRound,
  Sparkles,
  Phone,
  MapPin,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Send,
  Bike,
  Car,
  Package,
  Truck,
  LogOut,
  Zap,
  ChevronDown,
  ChevronUp,
  Users,
  ShieldAlert,
  Shield,
  Lock,
} from 'lucide-react';
import {
  setDriverDisponibilidad,
  subscribeToDriversDisponibilidad,
  subscribeToSolicitudesTransporte,
  syncDriverDisponibilidadToFirestore,
} from '../../services/realtimeFirebaseService';
import { getActiveDriverSession } from '../../services/driverActivationService';
import { ActiveRideLockInfo, getActiveRideRoleLock } from '../../utils/activeRideLock';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from '../common/SmartThemeSwitch';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  onUpdateUser: (updated: User) => void;
  defaultMode?: 'register' | 'login' | 'profile';
  focusEmailVerificationTick?: number;
  isHabilitado?: boolean;
  onOpenPublishTaxi?: (vehicleType?: PrestadorServiceType) => void;
  onOpenAdminPanel?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUpdateUser,
  defaultMode,
  focusEmailVerificationTick,
  isHabilitado,
  onOpenPublishTaxi,
  onOpenAdminPanel,
}) => {
  const { theme: formTheme, isLight: isFormLight, toggleTheme: toggleFormTheme } = useSurfaceTheme('forms');
  const {
    user: authUser,
    firebaseUser,
    isAuthenticated,
    isEmailVerified,
    emailVerificationSent,
    registerWithEmail,
    loginWithEmail,
    logout,
    sendVerificationEmail,
    reloadAuthUser,
    updateProfileData,
    switchUserRole,
    authError,
    setAuthError,
    authNotice,
  } = useAuth();

  const [mode, setMode] = useState<'register' | 'login' | 'profile'>('register');

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regSosPhone, setRegSosPhone] = useState('');
  const [regBarrio, setRegBarrio] = useState('');
  const [regRole, setRegRole] = useState<
    'pasajero' | 'viajante' | 'chofer_moto' | 'chofer_auto' | 'chofer_delivery' | 'chofer_flete'
  >('pasajero');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regAceptaPoliticas, setRegAceptaPoliticas] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Edit profile state
  const [editName, setEditName] = useState('');
  const [editBarrio, setEditBarrio] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editSosPhone, setEditSosPhone] = useState('');

  // UI state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isGoogleChooserOpen, setIsGoogleChooserOpen] = useState(false);
  const [isPoliticasOpen, setIsPoliticasOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [verificationSentNotice, setVerificationSentNotice] = useState<string | null>(null);
  const [isCheckingVerification, setIsCheckingVerification] = useState(false);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [isHabilitacionCardExpanded, setIsHabilitacionCardExpanded] = useState(false);
  const [needsReauthForEmail, setNeedsReauthForEmail] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [showReauthPassword, setShowReauthPassword] = useState(false);
  const [highlightEmailCard, setHighlightEmailCard] = useState(false);
  const [isSwitchingRole, setIsSwitchingRole] = useState(false);
  const emailVerificationCardRef = useRef<HTMLDivElement | null>(null);

  const [driverDisponibilidad, setDriverDisponibilidadState] = useState<'desocupado' | 'ocupado' | 'en_pausa'>('desocupado');

  useEffect(() => {
    if (!isOpen) return;

    setAuthError(null);
    setSuccessMessage(null);
    setVerificationSentNotice(null);
    setNeedsReauthForEmail(false);
    setReauthPassword('');
    setRegName('');
    setRegEmail('');
    setRegPassword('');
    setRegPhone('');
    setRegBarrio('');
    setRegAceptaPoliticas(false);
    setLoginEmail('');
    setLoginPassword('');

    if (defaultMode) {
      setMode(defaultMode);
    } else if (focusEmailVerificationTick) {
      setMode('profile');
    } else if (isAuthenticated && (authUser || currentUser?.email)) {
      setMode('profile');
    } else {
      setMode('register');
    }

    if (authUser) {
      setEditName(authUser.nombre || currentUser.name || '');
      setEditBarrio(authUser.barrio || currentUser.barrio || '');
      setEditPhone(authUser.phone || currentUser.phone || '');
      setEditSosPhone(authUser.sosTelefono || currentUser.sosTelefono || '');
    } else {
      setEditName(currentUser.name || '');
      setEditBarrio(currentUser.barrio || '');
      setEditPhone(currentUser.phone || '');
      setEditSosPhone(currentUser.sosTelefono || '');
    }
  }, [isOpen, isAuthenticated, authUser, currentUser, defaultMode, focusEmailVerificationTick]);

  useEffect(() => {
    if (!isOpen || mode !== 'profile' || !focusEmailVerificationTick) return;
    setHighlightEmailCard(true);
    const scrollTimer = setTimeout(() => {
      emailVerificationCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
    const clearTimer = setTimeout(() => setHighlightEmailCard(false), 3000);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
  }, [isOpen, mode, focusEmailVerificationTick]);

  const currentUid = authUser?.uid || currentUser?.uid || currentUser?.id || '';

  const [hasActiveDriverRide, setHasActiveDriverRide] = useState(false);
  const [activeRideRoleLock, setActiveRideRoleLock] = useState<ActiveRideLockInfo>({
    isLocked: false,
    roleInRide: null,
    roleLabel: '',
    solicitud: null,
    isSharedRide: false,
    message: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    const unsubDisp = subscribeToDriversDisponibilidad((map) => {
      const keys = [
        currentUid,
        authUser?.uid,
        currentUser?.uid,
        currentUser?.id,
        authUser?.nombre,
        currentUser?.name,
        currentUser?.nombre,
        authUser?.phone,
        currentUser?.phone,
      ].filter(Boolean) as string[];

      for (const k of keys) {
        const val = map[k] || map[k.toLowerCase()];
        if (val) {
          setDriverDisponibilidadState(val);
          return;
        }
      }
      setDriverDisponibilidadState('desocupado');
    });

    const unsubSol = subscribeToSolicitudesTransporte((list) => {
      const sessionNow = getActiveDriverSession();
      const myIds = new Set(
        [currentUid, authUser?.uid, currentUser?.uid, currentUser?.id, sessionNow?.driverId].filter(
          Boolean
        ) as string[]
      );
      const myNames = new Set(
        [authUser?.nombre, currentUser?.name, currentUser?.nombre, sessionNow?.driverName]
          .filter(Boolean)
          .map((n) => String(n).trim().toLowerCase())
      );
      const active = list.some((s: SolicitudTransporteFirestore) => {
        if (s.estado !== 'aceptado' && s.estado !== 'en_camino') return false;
        const matchId = Boolean(s.choferId && myIds.has(s.choferId));
        const matchName = Boolean(s.choferNombre && myNames.has(s.choferNombre.trim().toLowerCase()));
        return matchId || matchName;
      });
      setHasActiveDriverRide(active);

      const lockInfo = getActiveRideRoleLock({
        solicitudes: list,
        userIds: [currentUid, authUser?.uid, currentUser?.uid, currentUser?.id, sessionNow?.driverId],
        userNames: [authUser?.nombre, currentUser?.name, currentUser?.nombre, sessionNow?.driverName],
      });
      setActiveRideRoleLock(lockInfo);
    });

    return () => {
      unsubDisp();
      unsubSol();
    };
  }, [isOpen, currentUid, authUser, currentUser]);

  if (!isOpen) return null;

  const currentRol =
    authUser?.rol || currentUser?.rol || (currentUser?.role === 'admin' ? 'administrador' : 'pasajero');
  const currentEstado = authUser?.estado || currentUser?.estado || 'activo';
  const currentFecha = authUser?.fechaRegistro || currentUser?.fechaRegistro || 'Reciente';
  const effectiveEsChofer = authUser ? Boolean(authUser.esChofer) : Boolean(currentUser.esChofer);
  const effectiveAppRole = authUser?.role || currentUser.role;

  // Verificación estricta de rol: pasajeros y administradores nunca ven paneles exclusivos de chofer
  const activeDriverSession = getActiveDriverSession();
  const isNonDriverRole =
    effectiveAppRole === 'admin' ||
    currentRol === 'administrador' ||
    currentRol === 'viajante' ||
    effectiveAppRole === 'viajante' ||
    (currentRol === 'pasajero' && !effectiveEsChofer);

  const isDriverUser = Boolean(
    !isNonDriverRole &&
      (effectiveEsChofer ||
        currentRol === 'chofer_moto' ||
        currentRol === 'chofer_auto' ||
        currentRol === 'chofer_delivery' ||
        currentRol === 'chofer_flete' ||
        effectiveAppRole === 'driver' ||
        Boolean(activeDriverSession) ||
        isHabilitado)
  );

  const effectiveServiceRole = (() => {
    if (currentRol === 'chofer_delivery') return 'chofer_delivery';
    if (currentRol === 'chofer_flete') return 'chofer_flete';
    if (currentRol === 'chofer_moto') return 'chofer_moto';
    if (currentRol === 'chofer_auto') return 'chofer_auto';
    const svc =
      authUser?.tipoServicioPrestador ||
      currentUser?.tipoServicioPrestador ||
      activeDriverSession?.serviceType;
    if (svc === 'delivery') return 'chofer_delivery';
    if (svc === 'flete' || activeDriverSession?.esFlete) return 'chofer_flete';
    if (svc === 'moto' || currentUser?.tipoVehiculo === 'moto') return 'chofer_moto';
    return 'chofer_auto';
  })();

  const handleSelectRoleInProfile = async (
    nextRol: 'pasajero' | 'viajante' | 'chofer_moto' | 'chofer_auto' | 'chofer_delivery' | 'chofer_flete'
  ) => {
    const currentlyViajante = currentRol === 'viajante' || effectiveAppRole === 'viajante';
    const currentlyPasajero =
      !isDriverUser &&
      !currentlyViajante &&
      currentRol !== 'chofer_moto' &&
      currentRol !== 'chofer_auto' &&
      currentRol !== 'chofer_delivery' &&
      currentRol !== 'chofer_flete' &&
      effectiveAppRole !== 'driver';
    const alreadyInTargetMode =
      nextRol === 'pasajero'
        ? currentlyPasajero
        : nextRol === 'viajante'
        ? currentlyViajante
        : isDriverUser && effectiveServiceRole === nextRol;
    if (alreadyInTargetMode || isSwitchingRole) return;

    if (activeRideRoleLock.isLocked) {
      setAuthError(activeRideRoleLock.message);
      setSuccessMessage(null);
      return;
    }

    const isChofer =
      nextRol === 'chofer_moto' ||
      nextRol === 'chofer_auto' ||
      nextRol === 'chofer_delivery' ||
      nextRol === 'chofer_flete';

    setIsSwitchingRole(true);
    setAuthError(null);
    setSuccessMessage(null);
    try {
      const updated = await switchUserRole(nextRol);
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
      const appRole = isChofer ? 'driver' : nextRol === 'viajante' ? 'viajante' : 'passenger';
      const mergedFallback: User = updated || {
        ...currentUser,
        rol: nextRol,
        role: appRole,
        esChofer: isChofer,
        tipoVehiculo,
        tipoServicioPrestador,
      };
      onUpdateUser(mergedFallback);
      if (isChofer && !isHabilitado) {
        setIsHabilitacionCardExpanded(true);
        if (onOpenPublishTaxi && tipoServicioPrestador) {
          onClose();
          onOpenPublishTaxi(tipoServicioPrestador);
          return;
        }
      }
      setSuccessMessage(
        nextRol === 'pasajero'
          ? '¡Rol cambiado a Pasajero sin cerrar sesión! Ya estás operando en modo usuario.'
          : nextRol === 'viajante'
          ? '¡Rol cambiado a Viajante! Ya podés ver viajes compartidos publicados, agendar en 2° plano y emparejar viajes.'
          : nextRol === 'chofer_delivery'
          ? '¡Rol cambiado a Delivery! Operás por WhatsApp directo sin proceso de viaje.'
          : nextRol === 'chofer_flete'
          ? '¡Rol cambiado a Flete! Operás por WhatsApp directo sin proceso de viaje.'
          : nextRol === 'chofer_moto'
          ? '¡Rol cambiado a Prestador (Moto Taxi)! Toda la lógica de chofer está activa sin salir de tu cuenta.'
          : '¡Rol cambiado a Prestador (Auto Taxi)! Toda la lógica de chofer está activa sin salir de tu cuenta.'
      );
    } catch (err) {
      console.error('Error al cambiar rol en Mi Perfil:', err);
      setAuthError('No se pudo cambiar el rol en este momento. Intentá nuevamente.');
    } finally {
      setIsSwitchingRole(false);
    }
  };

  const applyDriverDisponibilidad = async (nextState: 'desocupado' | 'ocupado' | 'en_pausa') => {
    if ((nextState === 'desocupado' || nextState === 'en_pausa') && hasActiveDriverRide) {
      setAuthError(
        nextState === 'en_pausa'
          ? 'Tenés un viaje activo en curso. Finalizalo primero para ponerte EN PAUSA.'
          : 'Tenés un viaje activo en curso. Para finalizar usá el botón "FINALIZAR VIAJE" en Taxis & Motos y pasarás automáticamente a DISPONIBLE.'
      );
      return;
    }
    const keys = [
      currentUid,
      authUser?.uid,
      currentUser?.uid,
      currentUser?.id,
      authUser?.nombre,
      currentUser?.name,
      currentUser?.nombre,
      authUser?.phone,
      currentUser?.phone,
    ].filter(Boolean) as string[];

    keys.forEach((k) => {
      setDriverDisponibilidad(k, nextState);
    });
    syncDriverDisponibilidadToFirestore(keys, nextState).catch(() => {});
    setDriverDisponibilidadState(nextState);
  };

  const handleToggleDriverDisponibilidad = async () => {
    const nextState: 'desocupado' | 'en_pausa' =
      driverDisponibilidad === 'ocupado' || driverDisponibilidad === 'en_pausa'
        ? 'desocupado'
        : 'en_pausa';
    await applyDriverDisponibilidad(nextState);
  };

  const handleRegisterProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSuccessMessage(null);
    setVerificationSentNotice(null);

    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanPassword = regPassword.trim();
    const cleanName = regName.trim();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanName) {
      setAuthError('Por favor ingresá tu nombre completo.');
      return;
    }
    if (!emailRegex.test(cleanEmail)) {
      setAuthError('Por favor ingresá un correo electrónico válido.');
      return;
    }
    if (!cleanPassword || cleanPassword.length < 6) {
      setAuthError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (!regAceptaPoliticas) {
      setAuthError('Debés leer y aceptar la Política & Descargo de UPPA para poder registrar tu cuenta.');
      return;
    }

    setIsSubmitting(true);

    try {
      const isChofer =
        regRole === 'chofer_moto' ||
        regRole === 'chofer_auto' ||
        regRole === 'chofer_delivery' ||
        regRole === 'chofer_flete';
      const tipoVehiculo =
        regRole === 'chofer_moto' || regRole === 'chofer_delivery'
          ? 'moto'
          : regRole === 'chofer_auto' || regRole === 'chofer_flete'
          ? 'auto'
          : null;
      const tipoServicioPrestador: PrestadorServiceType | null =
        regRole === 'chofer_delivery'
          ? 'delivery'
          : regRole === 'chofer_flete'
          ? 'flete'
          : regRole === 'chofer_moto'
          ? 'moto'
          : regRole === 'chofer_auto'
          ? 'auto'
          : null;
      const normalizedDriverSos = isChofer ? normalizeSosPhone(regSosPhone) : '';
      const acceptedAt = new Date().toISOString();

      const profile = await registerWithEmail(cleanEmail, cleanPassword, cleanName, regRole, {
        phone: regPhone.trim(),
        ...(normalizedDriverSos ? { sosTelefono: normalizedDriverSos } : {}),
        barrio: regBarrio.trim(),
        esChofer: isChofer,
        tipoVehiculo: tipoVehiculo,
        tipoServicioPrestador,
        aceptaPoliticas: true,
        fechaAceptacionPoliticas: acceptedAt,
        politicasVersion: UPPA_POLITICAS_VERSION,
      });

      onUpdateUser({
        ...currentUser,
        id: profile.uid || profile.id || currentUser.id,
        uid: profile.uid || profile.id || currentUser.uid,
        name: profile.nombre || profile.name || currentUser.name,
        nombre: profile.nombre || profile.name || currentUser.nombre,
        email: profile.email,
        role: isChofer ? 'driver' : regRole === 'viajante' ? 'viajante' : 'passenger',
        rol: profile.rol as any,
        esChofer: isChofer,
        tipoVehiculo: tipoVehiculo,
        phone: profile.phone,
        ...(normalizedDriverSos ? { sosTelefono: normalizedDriverSos } : {}),
        barrio: profile.barrio,
        emailVerificado: Boolean(profile.emailVerificado),
        estado: profile.estado,
        fechaRegistro: profile.fechaRegistro,
        avatarUrl: profile.avatarUrl,
        aceptaPoliticas: true,
        fechaAceptacionPoliticas: profile.fechaAceptacionPoliticas || acceptedAt,
        politicasVersion: profile.politicasVersion || UPPA_POLITICAS_VERSION,
      });

      setSuccessMessage('¡Perfil guardado en Firebase con éxito!');
      if (!profile.emailVerificado) {
        setVerificationSentNotice(
          `Te enviamos un correo electrónico a ${cleanEmail} para autenticar tu cuenta oficial de UPPA.`
        );
      }
      setMode('profile');
    } catch (err: any) {
      console.error('Error al registrar perfil:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSuccessMessage(null);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const cleanEmail = loginEmail.trim().toLowerCase();
    const cleanPassword = loginPassword.trim();

    if (!emailRegex.test(cleanEmail)) {
      setAuthError('Por favor ingresá un correo electrónico válido.');
      return;
    }
    if (!cleanPassword) {
      setAuthError('Por favor ingresá tu contraseña.');
      return;
    }

    setIsSubmitting(true);

    try {
      const profile = await loginWithEmail(cleanEmail, cleanPassword);

      onUpdateUser({
        ...currentUser,
        id: profile.uid || profile.id || currentUser.id,
        uid: profile.uid || profile.id || currentUser.uid,
        name: profile.nombre || profile.name || currentUser.name,
        nombre: profile.nombre || profile.name || currentUser.nombre,
        email: profile.email,
        role: profile.rol === 'administrador' ? 'admin' : profile.esChofer ? 'driver' : profile.rol === 'viajante' ? 'viajante' : 'passenger',
        rol: profile.rol as any,
        esChofer: profile.esChofer,
        tipoVehiculo: profile.tipoVehiculo,
        phone: profile.phone,
        barrio: profile.barrio,
        estado: profile.estado,
        fechaRegistro: profile.fechaRegistro,
        avatarUrl: profile.avatarUrl,
        emailVerificado: Boolean(profile.emailVerificado),
        aceptaPoliticas: profile.aceptaPoliticas,
        fechaAceptacionPoliticas: profile.fechaAceptacionPoliticas,
        politicasVersion: profile.politicasVersion,
      });

      setSuccessMessage('¡Sesión iniciada con éxito!');
      setMode('profile');
    } catch (err: any) {
      console.error('Error al iniciar sesión:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSuccess = (profile: User) => {
    onUpdateUser({
      ...currentUser,
      id: profile.uid || profile.id || currentUser.id,
      uid: profile.uid || profile.id || currentUser.uid,
      name: profile.nombre || profile.name || currentUser.name,
      nombre: profile.nombre || profile.name || currentUser.nombre,
      email: profile.email,
      role: profile.rol === 'administrador' ? 'admin' : profile.esChofer ? 'driver' : profile.rol === 'viajante' ? 'viajante' : 'passenger',
      rol: profile.rol as any,
      esChofer: profile.esChofer,
      tipoVehiculo: profile.tipoVehiculo,
      phone: profile.phone,
      barrio: profile.barrio,
      estado: profile.estado,
      fechaRegistro: profile.fechaRegistro,
      avatarUrl: profile.avatarUrl,
      emailVerificado: true,
      aceptaPoliticas: profile.aceptaPoliticas,
      fechaAceptacionPoliticas: profile.fechaAceptacionPoliticas,
      politicasVersion: profile.politicasVersion,
    });
    setSuccessMessage('¡Conectado con tu cuenta de Google!');
    setMode('profile');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSuccessMessage(null);

    try {
      const targetFsUid =
        (auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null) ||
        auth.currentUser?.uid ||
        currentUid;
      const cleanEditSos = normalizeSosPhone(editSosPhone);

      if (targetFsUid) {
        await updateUserDocument(targetFsUid, {
          nombre: editName.trim(),
          barrio: editBarrio.trim(),
          phone: editPhone.trim(),
          sosTelefono: cleanEditSos,
        });
      }
      if (updateProfileData) {
        await updateProfileData({
          name: editName.trim(),
          nombre: editName.trim(),
          barrio: editBarrio.trim(),
          phone: editPhone.trim(),
          sosTelefono: cleanEditSos,
        });
      }

      onUpdateUser({
        ...currentUser,
        name: editName.trim(),
        nombre: editName.trim(),
        barrio: editBarrio.trim(),
        phone: editPhone.trim(),
        sosTelefono: cleanEditSos,
      });

      setSuccessMessage('¡Datos actualizados en Firestore!');
      setTimeout(() => {
        setIsSubmitting(false);
      }, 500);
    } catch (err) {
      console.error('Error guardando perfil:', err);
      setIsSubmitting(false);
    }
  };

  const targetVerificationEmail = firebaseUser?.email || authUser?.email || currentUser.email || '';

  const handleResendVerification = async () => {
    setIsResendingEmail(true);
    setAuthError(null);
    setSuccessMessage(null);
    setVerificationSentNotice(null);
    try {
      await sendVerificationEmail();
      setNeedsReauthForEmail(false);
      setVerificationSentNotice(
        `¡Correo enviado a ${targetVerificationEmail}! Revisá tu bandeja de entrada, Promociones o Spam (remitente: noreply@uppa-22dc3.firebaseapp.com) y hacé clic en el enlace.`
      );
    } catch (err: any) {
      console.error('Error al reenviar:', err);
      const rawMsg = err?.message || 'No se pudo enviar el correo de verificación.';
      if (rawMsg.startsWith('REAUTH_REQUIRED:')) {
        setNeedsReauthForEmail(true);
        setAuthError(rawMsg.replace('REAUTH_REQUIRED:', '').trim());
      } else {
        setAuthError(rawMsg);
      }
    } finally {
      setIsResendingEmail(false);
    }
  };

  const handleReauthAndSendVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetVerificationEmail || !reauthPassword.trim()) {
      setAuthError('Ingresá tu contraseña para conectar tu correo y enviar el mail de verificación.');
      return;
    }
    setIsResendingEmail(true);
    setAuthError(null);
    setVerificationSentNotice(null);
    try {
      await loginWithEmail(targetVerificationEmail, reauthPassword.trim());
      setNeedsReauthForEmail(false);
      setReauthPassword('');
      await sendVerificationEmail();
      setVerificationSentNotice(
        `¡Correo enviado a ${targetVerificationEmail}! Revisá tu bandeja de entrada o carpeta de Spam y hacé clic en el enlace.`
      );
    } catch (err: any) {
      setAuthError(err?.message || 'No se pudo autenticar y enviar el correo de verificación.');
    } finally {
      setIsResendingEmail(false);
    }
  };

  const handleCheckVerification = async () => {
    setIsCheckingVerification(true);
    setAuthError(null);
    try {
      const verified = await reloadAuthUser();
      if (verified) {
        setVerificationSentNotice(null);
        setNeedsReauthForEmail(false);
        setSuccessMessage('¡Excelente! Tu correo electrónico ha sido autenticado en Firebase.');
        onUpdateUser({
          ...currentUser,
          emailVerificado: true,
        });
      } else {
        setAuthError(
          'El correo aún figura como pendiente de verificación. Hacé clic en el enlace que llegó a tu casilla o presioná "Enviar / Reenviar mail".'
        );
      }
    } catch (err: any) {
      console.error('Error comprobando verificación:', err);
      setAuthError(err?.message || 'No se pudo comprobar el estado de verificación.');
    } finally {
      setIsCheckingVerification(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        data-surface-theme={formTheme}
        className={`w-full max-w-lg bg-[#202329] border-2 border-white/20 rounded-3xl shadow-[0_8px_0_rgba(0,0,0,0.65)] text-white relative max-h-[92vh] overflow-hidden flex flex-col uppa-theme-surface ${
          isFormLight ? 'uppa-light-surface' : ''
        }`}
      >
        <div className="h-1.5 bg-[#FFF19A] w-full shrink-0" />

        <div className="p-5 sm:p-6 overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between pb-3.5 border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FFF19A] flex items-center justify-center text-[#101114] font-black text-sm">
                U
              </div>
              <div>
                <h2 className="text-base font-black text-white flex items-center gap-1.5 font-display tracking-tight">
                  UPPA · {mode === 'register' ? 'Crear Perfil' : mode === 'login' ? 'Iniciar Sesión' : 'Mi Perfil'}
                </h2>
                <p className="text-[11px] text-[#9299A5] font-mono">
                  {mode === 'profile'
                    ? `Firestore: usuarios/${(currentUid || 'usr').slice(0, 8)}...`
                    : 'Autenticación Oficial & Cloud Firestore'}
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
                onClick={onClose}
                title="Cerrar ventana de perfil y cuenta"
                className="w-9 h-9 rounded-xl bg-[#101114] hover:bg-white/10 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="flex items-center gap-1.5 mt-4 p-1 rounded-2xl bg-[#101114] border border-white/15">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setAuthError(null);
              }}
              title="Crear una nueva cuenta de pasajero o chofer"
              className={`flex-1 min-h-[38px] px-2 text-xs font-black rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#FFF19A] text-[#101114]'
                  : 'text-[#9299A5] hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Hacerse un Perfil</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('login');
                setAuthError(null);
              }}
              title="Iniciar sesión con tu cuenta registrada"
              className={`flex-1 min-h-[38px] px-2 text-xs font-black rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#FFF19A] text-[#101114]'
                  : 'text-[#9299A5] hover:text-white'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Iniciar Sesión</span>
            </button>

            {isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  setMode('profile');
                  setAuthError(null);
                }}
                title="Ver y editar los datos de tu perfil actual"
                className={`flex-1 min-h-[38px] px-2 text-xs font-black rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'profile'
                    ? 'bg-[#FFF19A] text-[#101114]'
                    : 'text-[#9299A5] hover:text-white'
                }`}
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Mi Perfil</span>
              </button>
            )}
          </div>

          {authError && (
            <div className="mt-3.5 p-3 rounded-xl bg-rose-950/50 border border-rose-400/50 text-rose-200 text-xs flex items-start gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                {authError.includes('configuration-not-found') || authError.includes('CONFIGURATION_NOT_FOUND')
                  ? 'El proyecto de Firebase aún no tiene habilitado el proveedor de correo en la Consola. Hemos habilitado el Modo Resiliente para que puedas guardar tu perfil y usar todas las funciones de UPPA.'
                  : authError}
              </div>
            </div>
          )}

          {(successMessage || authNotice) && (
            <div className="mt-3.5 p-3 rounded-xl bg-[#101114] border border-[#B7F36B]/50 text-[#B7F36B] text-xs flex items-start gap-2.5 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 text-[#B7F36B] shrink-0 mt-0.5" />
              <div className="leading-relaxed font-bold">{authNotice || successMessage}</div>
            </div>
          )}

          {verificationSentNotice && (
            <div className="mt-3.5 p-4 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/45 text-white text-xs space-y-2.5 animate-in fade-in">
              <div className="flex items-center gap-2 text-[#FFF19A] font-black text-sm">
                <Mail className="w-4 h-4 animate-pulse" />
                <span>¡Mail de Autenticación Enviado!</span>
              </div>
              <p className="text-[#9299A5] leading-relaxed text-[11.5px]">{verificationSentNotice}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleCheckVerification}
                  disabled={isCheckingVerification}
                  title="Verificar si ya confirmaste tu correo electrónico"
                  className="px-3 min-h-[38px] rounded-xl uppa-cta-green font-black text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isCheckingVerification ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Comprobar si ya verifiqué</span>
                </button>

                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={isResendingEmail}
                  title="Volver a enviar el correo de confirmación"
                  className="px-3 min-h-[38px] rounded-xl bg-[#202329] hover:bg-white/10 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 border border-white/15"
                >
                  {isResendingEmail ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5 text-[#FFF19A]" />
                  )}
                  <span>Reenviar correo</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: REGISTER */}
          {mode === 'register' && (
            <form onSubmit={handleRegisterProfile} noValidate className="mt-4 space-y-3.5 animate-in fade-in">
              <div className="p-3 rounded-xl bg-[#101114] border border-white/15 text-xs text-[#9299A5] leading-snug">
                ✨ <strong className="text-white">Creación de perfil oficial:</strong> Tus datos se cargarán en <strong className="text-[#FFF19A]">Firebase Firestore</strong> y te enviaremos el correo de autenticación para validar tu cuenta en Campana ↔ Zárate.
              </div>

              <div>
                <label className="block text-xs font-bold text-white mb-1">Nombre y Apellido *</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    name="name"
                    autoComplete="name"
                    required
                    placeholder="Ej: Gastón Giménez"
                    value={regName}
                    onChange={(e) => {
                      setRegName(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-white mb-1">
                  Correo Electrónico *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                    placeholder="tu.email@ejemplo.com"
                    value={regEmail}
                    onChange={(e) => {
                      setRegEmail(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-white mb-1">
                  Contraseña segura (mínimo 6 caracteres) *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete="new-password"
                    required
                    placeholder="••••••••"
                    value={regPassword}
                    onChange={(e) => {
                      setRegPassword(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 rounded-xl pl-9 pr-10 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword(!showRegPassword)}
                    title={showRegPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9299A5] hover:text-white cursor-pointer"
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-white mb-1">Teléfono / WhatsApp</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      placeholder="+54 9 3487 55-2190"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      className="w-full min-h-[40px] bg-[#101114] border-2 border-white/15 rounded-xl pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1">Barrio o Localidad</label>
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Campana Centro / Zárate"
                      value={regBarrio}
                      onChange={(e) => setRegBarrio(e.target.value)}
                      className="w-full min-h-[40px] bg-[#101114] border-2 border-white/15 rounded-xl pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-white mb-1.5">
                  ¿Qué tipo de perfil deseas crear?
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setRegRole('pasajero')}
                    title="Crear perfil como Pasajero / Vecino"
                    className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      regRole === 'pasajero'
                        ? 'bg-[#FFF19A] border-white/25 text-[#101114]'
                        : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    <UserIcon className={`w-4 h-4 mb-1 ${regRole === 'pasajero' ? 'text-[#101114]' : 'text-[#FFF19A]'}`} />
                    <div className="text-[11px] font-black">Pasajero</div>
                    <div className={`text-[9.5px] ${regRole === 'pasajero' ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                      Pedir viajes
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegRole('viajante')}
                    title="Crear perfil como Viajante para compartir viajes y gastos"
                    className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      regRole === 'viajante'
                        ? 'bg-[#38BDF8] border-white/25 text-[#101114]'
                        : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    <Users className={`w-4 h-4 mb-1 ${regRole === 'viajante' ? 'text-[#101114]' : 'text-[#38BDF8]'}`} />
                    <div className="text-[11px] font-black">Viajante</div>
                    <div className={`text-[9.5px] ${regRole === 'viajante' ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                      Viaje Compartido
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegRole('chofer_auto')}
                    title="Crear perfil como Chofer de Auto Taxi"
                    className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      regRole === 'chofer_auto'
                        ? 'bg-[#FFF19A] border-white/25 text-[#101114]'
                        : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    <Car className={`w-4 h-4 mb-1 ${regRole === 'chofer_auto' ? 'text-[#101114]' : 'text-[#FFF19A]'}`} />
                    <div className="text-[11px] font-black">Auto Taxi</div>
                    <div className={`text-[9.5px] ${regRole === 'chofer_auto' ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                      Chofer de Auto
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegRole('chofer_moto')}
                    title="Crear perfil como Chofer de Moto Taxi"
                    className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      regRole === 'chofer_moto'
                        ? 'bg-[#B7F36B] border-white/25 text-[#101114]'
                        : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    <Bike className={`w-4 h-4 mb-1 ${regRole === 'chofer_moto' ? 'text-[#101114]' : 'text-[#B7F36B]'}`} />
                    <div className="text-[11px] font-black">Moto Taxi</div>
                    <div className={`text-[9.5px] ${regRole === 'chofer_moto' ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                      Chofer de Moto
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegRole('chofer_delivery')}
                    title="Crear perfil como Prestador de Delivery (WhatsApp directo)"
                    className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      regRole === 'chofer_delivery'
                        ? 'bg-[#B7F36B] border-white/25 text-[#101114]'
                        : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    <Package className={`w-4 h-4 mb-1 ${regRole === 'chofer_delivery' ? 'text-[#101114]' : 'text-[#B7F36B]'}`} />
                    <div className="text-[11px] font-black">Delivery</div>
                    <div className={`text-[9.5px] ${regRole === 'chofer_delivery' ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                      Envíos WhatsApp
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegRole('chofer_flete')}
                    title="Crear perfil como Prestador de Flete y mudanzas (WhatsApp directo)"
                    className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      regRole === 'chofer_flete'
                        ? 'bg-sky-300 border-white/25 text-[#101114]'
                        : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                    }`}
                  >
                    <Truck className={`w-4 h-4 mb-1 ${regRole === 'chofer_flete' ? 'text-[#101114]' : 'text-sky-300'}`} />
                    <div className="text-[11px] font-black">Flete</div>
                    <div className={`text-[9.5px] ${regRole === 'chofer_flete' ? 'text-[#101114]/80' : 'text-[#9299A5]'}`}>
                      Cargas WhatsApp
                    </div>
                  </button>
                </div>
              </div>

              {(regRole === 'chofer_moto' ||
                regRole === 'chofer_auto' ||
                regRole === 'chofer_delivery' ||
                regRole === 'chofer_flete') && (
                <div className="p-3 rounded-xl bg-[#101114] border border-red-500/35 space-y-1.5">
                  <label className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                    <Phone className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    <span>WhatsApp SOS de Emergencia</span>
                    <span className="text-[10px] font-bold text-[#9299A5]">(Opcional · Prestador)</span>
                  </label>
                  <input
                    type="tel"
                    value={regSosPhone}
                    onChange={(e) => setRegSosPhone(e.target.value)}
                    placeholder="Ej: 3489 654321 (para activar botón rojo SOS)"
                    className="w-full min-h-[40px] bg-[#202329] border border-red-500/40 focus:border-red-400 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-[#9299A5] focus:outline-none font-mono"
                  />
                  <p className="text-[10px] text-[#9299A5] leading-snug">
                    Si cargás un contacto de confianza, el botón rojo SOS enviará tu ubicación GPS por WhatsApp ante emergencias.
                  </p>
                </div>
              )}

              <div
                className={`p-3 rounded-2xl border-2 transition-all ${
                  regAceptaPoliticas
                    ? 'bg-[#101114] border-[#FFF19A]'
                    : 'bg-[#101114] border-white/15 hover:border-[#FFF19A]/40'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={regAceptaPoliticas}
                    onChange={(e) => {
                      setRegAceptaPoliticas(e.target.checked);
                      if (e.target.checked && authError?.includes('Política')) {
                        setAuthError(null);
                      }
                    }}
                    className="mt-0.5 w-4 h-4 accent-[#FFF19A] cursor-pointer"
                  />
                  <div className="text-[11.5px] text-[#9299A5] leading-snug">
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
                      Casilla obligatoria para registrar tu cuenta en UPPA.
                    </span>
                  </div>
                </label>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || !regAceptaPoliticas}
                title="Registrar cuenta en Firebase y enviar correo de verificación"
                className="w-full min-h-[46px] mt-2 uppa-cta-yellow font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Guardando en Firebase y enviando mail...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Crear Perfil y Enviar Mail de Autenticación</span>
                  </>
                )}
              </button>

              <div className="pt-1 space-y-2">
                <button
                  type="button"
                  onClick={() => setIsGoogleChooserOpen(true)}
                  disabled={isSubmitting}
                  title="Seleccionar una cuenta de Google para ingresar"
                  className="w-full min-h-[42px] rounded-xl bg-[#101114] hover:bg-white/10 border-2 border-white/15 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Continuar con Google</span>
                </button>

                {onOpenAdminPanel && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdminPanel();
                    }}
                    title="Ingresar al Panel de Administración UPPA"
                    className="w-full min-h-[40px] rounded-xl bg-[#101114] hover:border-[#FFF19A] border border-white/15 text-[#FFF19A] font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-[#FFF19A]" />
                    <span>Acceso Administrador (Panel Admin)</span>
                  </button>
                )}
              </div>
            </form>
          )}

          {/* TAB 2: LOGIN */}
          {mode === 'login' && (
            <div className="mt-4 space-y-3.5 animate-in fade-in">
              <form onSubmit={handleLogin} noValidate className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-white mb-1">Correo Electrónico</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      required
                      placeholder="usuario@ejemplo.com"
                      value={loginEmail}
                      onChange={(e) => {
                        setLoginEmail(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-white">Contraseña</label>
                    <button
                      type="button"
                      onClick={() => setIsResetModalOpen(true)}
                      title="Recuperar contraseña por email"
                      className="text-[11px] text-[#FFF19A] hover:underline font-bold cursor-pointer"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete="current-password"
                      required
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 rounded-xl pl-9 pr-10 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      title={showLoginPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9299A5] hover:text-white cursor-pointer"
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  title="Iniciar sesión con correo y contraseña"
                  className="w-full min-h-[46px] uppa-cta-yellow font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" />
                      <span>Iniciar Sesión en Firebase</span>
                    </>
                  )}
                </button>

                <div className="relative flex items-center justify-center py-2">
                  <div className="border-t border-white/10 w-full"></div>
                  <span className="bg-[#202329] px-3 text-[11px] text-[#9299A5] uppercase tracking-wider font-bold">
                    o
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsGoogleChooserOpen(true)}
                  disabled={isSubmitting}
                  title="Seleccionar una cuenta de Google para ingresar"
                  className="w-full min-h-[44px] rounded-xl bg-[#101114] hover:bg-white/10 border-2 border-white/15 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Continuar con Google</span>
                </button>

                {onOpenAdminPanel && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdminPanel();
                    }}
                    title="Ingresar al Panel de Administración UPPA"
                    className="w-full min-h-[42px] rounded-xl bg-[#101114] hover:border-[#FFF19A] border border-white/15 text-[#FFF19A] font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-[#FFF19A]" />
                    <span>Acceso Administrador (Panel Admin)</span>
                  </button>
                )}
              </form>
            </div>
          )}

          {/* TAB 3: MI PERFIL */}
          {mode === 'profile' && (
            <div className="mt-4 space-y-3.5 animate-in fade-in">
              {/* Si el email está pendiente de verificación, mostrar esta tarjeta PRIMERO arriba de todo en Mi Perfil */}
              {!isEmailVerified && (
                <div
                  ref={emailVerificationCardRef}
                  className={`p-4 rounded-2xl border-2 text-xs space-y-2.5 bg-[#101114] text-white transition-all ${
                    highlightEmailCard
                      ? 'border-[#FFF19A] shadow-[0_0_20px_rgba(255,241,154,0.35)]'
                      : 'border-[#FFF19A]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-black">
                      <Mail className="w-4 h-4 text-[#FFF19A]" />
                      <span className="text-[#FFF19A]">Email Pendiente de Verificación</span>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-[#FFF19A]/15 text-[#FFF19A] border border-[#FFF19A]/40">
                      Pendiente
                    </span>
                  </div>

                  <p className="text-[11px] text-[#9299A5] leading-relaxed">
                    Correo ingresado:{' '}
                    <strong className="text-white font-mono">{targetVerificationEmail}</strong>.{' '}
                    Presioná <strong className="text-[#FFF19A]">Enviar mail de verificación</strong> y luego abrí el enlace en tu casilla (revisá también <strong className="text-white">Spam / Promociones</strong>).
                  </p>

                  {!needsReauthForEmail ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleResendVerification}
                        disabled={isResendingEmail}
                        title="Enviar correo de verificación a la casilla ingresada"
                        className="px-3.5 min-h-[40px] rounded-xl uppa-cta-yellow font-black text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isResendingEmail ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {emailVerificationSent || verificationSentNotice
                            ? 'Reenviar mail de verificación'
                            : 'Enviar mail de verificación'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCheckVerification}
                        disabled={isCheckingVerification}
                        title="Comprobar en Firebase si ya confirmaste el enlace del correo"
                        className="px-3 min-h-[40px] rounded-xl bg-[#202329] hover:bg-white/10 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer border border-white/15 disabled:opacity-50"
                      >
                        {isCheckingVerification ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-[#B7F36B]" />
                        )}
                        <span>Ya verifiqué · Comprobar</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleReauthAndSendVerification} className="space-y-2 pt-1 border-t border-white/10">
                      <label className="block text-[11px] font-bold text-[#FFF19A]">
                        Ingresá tu contraseña para conectar con Firebase y enviar el correo:
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <KeyRound className="w-3.5 h-3.5 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showReauthPassword ? 'text' : 'password'}
                            value={reauthPassword}
                            onChange={(e) => setReauthPassword(e.target.value)}
                            placeholder="Tu contraseña de UPPA"
                            className="w-full min-h-[38px] bg-[#202329] border border-white/20 rounded-xl pl-8 pr-8 py-1.5 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowReauthPassword((p) => !p)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9299A5] hover:text-white cursor-pointer"
                          >
                            {showReauthPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <button
                          type="submit"
                          disabled={isResendingEmail}
                          className="px-3 min-h-[38px] rounded-xl uppa-cta-yellow font-black text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                        >
                          {isResendingEmail ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                          <span>Enviar</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Selector de Cambio de Rol en Sesión (Sin cerrar sesión) */}
              {currentRol !== 'administrador' && effectiveAppRole !== 'admin' && (
                <div className={`p-4 rounded-2xl border-2 bg-[#101114] text-white space-y-2.5 ${activeRideRoleLock.isLocked ? 'border-amber-400/60' : 'border-white/15'}`}>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-black text-white uppercase tracking-wide flex items-center gap-1.5">
                      {activeRideRoleLock.isLocked ? (
                        <Lock className="w-4 h-4 text-amber-300" />
                      ) : (
                        <Zap className="w-4 h-4 text-[#FFF19A]" />
                      )}
                      <span>Cambiar Rol (Sin cerrar sesión)</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeRideRoleLock.isLocked && (
                        <span className="text-[9.5px] font-black uppercase px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/50 text-amber-200 flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          <span>Viaje en curso</span>
                        </span>
                      )}
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-[#202329] border border-white/15 text-[#FFF19A]">
                        {isDriverUser
                          ? effectiveServiceRole === 'chofer_delivery'
                            ? 'Delivery'
                            : effectiveServiceRole === 'chofer_flete'
                            ? 'Flete'
                            : effectiveServiceRole === 'chofer_moto'
                            ? 'Moto Taxi'
                            : 'Auto Taxi'
                          : currentRol === 'viajante' || effectiveAppRole === 'viajante'
                          ? 'Viajante'
                          : 'Pasajero'}
                      </span>
                    </div>
                  </div>

                  {activeRideRoleLock.isLocked ? (
                    <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-[11px] text-amber-100 font-semibold leading-snug flex items-start gap-2">
                      <Lock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <span>
                        {activeRideRoleLock.message}
                      </span>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#9299A5] leading-snug">
                      Cambiá entre <strong className="text-white">Pasajero</strong>,{' '}
                      <strong className="text-[#38BDF8]">Viajante</strong> (viajes compartidos),{' '}
                      <strong className="text-[#B7F36B]">Auto Taxi</strong>,{' '}
                      <strong className="text-[#B7F36B]">Moto Taxi</strong>,{' '}
                      <strong className="text-[#B7F36B]">Delivery</strong> y{' '}
                      <strong className="text-sky-300">Flete</strong> sin cerrar sesión.
                    </p>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                      onClick={() => handleSelectRoleInProfile('pasajero')}
                      className={`p-2.5 rounded-xl border-2 text-center flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        (currentRol === 'pasajero' || (!currentRol?.includes('chofer') && currentRol !== 'viajante' && effectiveAppRole !== 'viajante' && effectiveAppRole !== 'driver'))
                          ? 'bg-[#FFF19A] text-[#101114] border-[#101114] shadow-[0_0_0_2px_#FFF19A]'
                          : 'bg-[#202329] text-white border-white/15 hover:border-[#FFF19A]/60'
                      }`}
                    >
                      <UserIcon className="w-4 h-4" />
                      <span className="text-[11px] font-black leading-tight">Pasajero</span>
                      <span className="text-[9px] opacity-80 leading-tight">Pedir viajes</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                      onClick={() => handleSelectRoleInProfile('viajante')}
                      className={`p-2.5 rounded-xl border-2 text-center flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        currentRol === 'viajante' || effectiveAppRole === 'viajante'
                          ? 'bg-[#38BDF8] text-[#101114] border-[#101114] shadow-[0_0_0_2px_#38BDF8]'
                          : 'bg-[#202329] text-white border-white/15 hover:border-[#38BDF8]/60'
                      }`}
                    >
                      <Users className="w-4 h-4" />
                      <span className="text-[11px] font-black leading-tight">Viajante</span>
                      <span className="text-[9px] opacity-80 leading-tight">Compartir viaje</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                      onClick={() => handleSelectRoleInProfile('chofer_auto')}
                      className={`p-2.5 rounded-xl border-2 text-center flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        isDriverUser && effectiveServiceRole === 'chofer_auto'
                          ? 'bg-[#B7F36B] text-[#101114] border-[#101114] shadow-[0_0_0_2px_#B7F36B]'
                          : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                      }`}
                    >
                      <Car className="w-4 h-4" />
                      <span className="text-[11px] font-black leading-tight">Auto Taxi</span>
                      <span className="text-[9px] opacity-80 leading-tight">
                        {isDriverUser && effectiveServiceRole === 'chofer_auto' ? 'Activo' : 'Habilitación'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                      onClick={() => handleSelectRoleInProfile('chofer_moto')}
                      className={`p-2.5 rounded-xl border-2 text-center flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        isDriverUser && effectiveServiceRole === 'chofer_moto'
                          ? 'bg-[#B7F36B] text-[#101114] border-[#101114] shadow-[0_0_0_2px_#B7F36B]'
                          : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                      }`}
                    >
                      <Bike className="w-4 h-4" />
                      <span className="text-[11px] font-black leading-tight">Moto Taxi</span>
                      <span className="text-[9px] opacity-80 leading-tight">
                        {isDriverUser && effectiveServiceRole === 'chofer_moto' ? 'Activo' : 'Habilitación'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                      onClick={() => handleSelectRoleInProfile('chofer_delivery')}
                      className={`p-2.5 rounded-xl border-2 text-center flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        isDriverUser && effectiveServiceRole === 'chofer_delivery'
                          ? 'bg-[#B7F36B] text-[#101114] border-[#101114] shadow-[0_0_0_2px_#B7F36B]'
                          : 'bg-[#202329] text-white border-white/15 hover:border-[#B7F36B]/60'
                      }`}
                    >
                      <Package className="w-4 h-4" />
                      <span className="text-[11px] font-black leading-tight">Delivery</span>
                      <span className="text-[9px] opacity-80 leading-tight">
                        {isDriverUser && effectiveServiceRole === 'chofer_delivery' ? 'Activo' : 'WhatsApp'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSwitchingRole || activeRideRoleLock.isLocked}
                      onClick={() => handleSelectRoleInProfile('chofer_flete')}
                      className={`p-2.5 rounded-xl border-2 text-center flex flex-col items-center justify-center gap-1 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        isDriverUser && effectiveServiceRole === 'chofer_flete'
                          ? 'bg-sky-300 text-[#101114] border-[#101114] shadow-[0_0_0_2px_#7dd3fc]'
                          : 'bg-[#202329] text-white border-white/15 hover:border-sky-400/60'
                      }`}
                    >
                      <Truck className="w-4 h-4" />
                      <span className="text-[11px] font-black leading-tight">Flete</span>
                      <span className="text-[9px] opacity-80 leading-tight">
                        {isDriverUser && effectiveServiceRole === 'chofer_flete' ? 'Activo' : 'WhatsApp'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {isDriverUser &&
                (isHabilitado ? (
                  <div className="p-4 rounded-2xl border-2 bg-[#101114] border-[#B7F36B] text-white shadow-[4px_4px_0px_#000000]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-white">Disponibilidad de Servicio</span>
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/50">
                            <span className="relative flex h-2 w-2">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#B7F36B] opacity-80" />
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#B7F36B]" />
                            </span>
                            <span>PRESTADOR HABILITADO</span>
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          {driverDisponibilidad === 'ocupado' || hasActiveDriverRide ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-black tracking-wider uppercase bg-[#FFF19A]/15 text-[#FFF19A] border border-[#FFF19A]/50">
                              <span className="w-2 h-2 rounded-full bg-[#FFF19A]" />
                              <span>OCUPADO (EN VIAJE)</span>
                            </span>
                          ) : driverDisponibilidad === 'en_pausa' ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-black tracking-wider uppercase bg-[#2A2E37] text-white border border-white/25">
                              <span className="w-2 h-2 rounded-full bg-[#9299A5]" />
                              <span>EN PAUSA</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-black tracking-wider uppercase bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/50">
                              <span className="w-2 h-2 rounded-full bg-[#B7F36B]" />
                              <span>DISPONIBLE</span>
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-[#9299A5] leading-snug">
                          Al finalizar un viaje pasás automáticamente a <em className="text-[#B7F36B]">Disponible</em>. Si no querés recibir viajes, podés pasar a <em className="text-white">En Pausa</em> en cualquier momento.
                        </p>

                        <div className="pt-1">
                          <label className="text-[10.5px] text-[#9299A5] font-bold block mb-1">
                            Estado para la comunidad:
                          </label>
                          <select
                            value={hasActiveDriverRide ? 'ocupado' : driverDisponibilidad}
                            disabled={hasActiveDriverRide}
                            onChange={(e) => {
                              applyDriverDisponibilidad(
                                e.target.value as 'desocupado' | 'ocupado' | 'en_pausa'
                              );
                            }}
                            aria-label="Cambiar disponibilidad de conductor"
                            className="bg-[#202329] border border-white/20 rounded-xl px-2.5 min-h-[38px] text-xs text-white font-bold cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                          >
                            <option value="desocupado">🟢 DISPONIBLE (Conductor en línea)</option>
                            <option value="en_pausa">⏸️ EN PAUSA (Sin recibir viajes)</option>
                            <option value="ocupado">🟡 OCUPADO (En viaje activo)</option>
                          </select>
                        </div>
                      </div>

                      <div className="shrink-0 pt-1 sm:pt-0">
                        <button
                          type="button"
                          disabled={hasActiveDriverRide}
                          onClick={handleToggleDriverDisponibilidad}
                          className={`w-full sm:w-auto px-4 min-h-[44px] rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                            driverDisponibilidad === 'ocupado' ||
                            driverDisponibilidad === 'en_pausa' ||
                            hasActiveDriverRide
                              ? 'uppa-cta-green'
                              : 'bg-[#202329] hover:bg-white/10 text-white border-2 border-white/25'
                          }`}
                          title={
                            hasActiveDriverRide
                              ? 'Tenés un viaje activo. Al finalizar pasás automáticamente a DISPONIBLE'
                              : driverDisponibilidad === 'en_pausa'
                              ? 'Activar Conductor en Línea (Pasar a DISPONIBLE)'
                              : driverDisponibilidad === 'ocupado'
                              ? 'Pasar a estado Disponible'
                              : 'Pausar servicio temporalmente (EN PAUSA)'
                          }
                        >
                          {hasActiveDriverRide ? (
                            <>
                              <Zap className="w-4 h-4" />
                              <span>OCUPADO (En viaje)</span>
                            </>
                          ) : driverDisponibilidad === 'en_pausa' ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                              <span>Activar DISPONIBLE</span>
                            </>
                          ) : driverDisponibilidad === 'ocupado' ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 stroke-[3]" />
                              <span>Colocar DISPONIBLE</span>
                            </>
                          ) : (
                            <>
                              <Zap className="w-4 h-4 text-[#FFF19A]" />
                              <span>Pausar (EN PAUSA)</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl border-2 bg-[#101114] border-[#FFF19A]/45 text-white space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-black text-white flex items-center gap-1.5 uppercase tracking-wide">
                        <KeyRound className="w-4 h-4 text-[#FFF19A]" />
                        <span>Habilitación de Chofer</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-[#FFF19A]/15 text-[#FFF19A] border border-[#FFF19A]/45">
                        <span className="w-2 h-2 rounded-full bg-[#FFF19A] animate-pulse" />
                        <span>PENDIENTE DE HABILITACIÓN</span>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsHabilitacionCardExpanded((prev) => !prev)}
                      title="Mostrar u ocultar instrucciones de habilitación"
                      className="w-full min-h-[40px] px-3 rounded-xl bg-[#202329] hover:bg-white/10 border border-[#FFF19A]/35 text-[#FFF19A] text-xs font-bold flex items-center justify-between transition-colors cursor-pointer"
                    >
                      <span>{isHabilitacionCardExpanded ? 'Ocultar información' : 'Ver información de habilitación'}</span>
                      {isHabilitacionCardExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {isHabilitacionCardExpanded && (
                      <div className="space-y-2.5 pt-2 border-t border-white/10 animate-in fade-in duration-200">
                        <div className="text-xs font-black text-[#FFF19A]">Habilitación por Administrador</div>
                        <p className="text-[11px] text-[#9299A5] leading-relaxed">
                          Para figurar como <strong className="text-white">Habilitado</strong> en la red UPPA (Auto Taxi, Moto Taxi, Delivery o Flete), el Administrador debe validar tu comprobante y activar tu unidad. En ese momento comenzará tu temporizador en vivo.
                        </p>

                        {onOpenPublishTaxi && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              const svc: PrestadorServiceType =
                                effectiveServiceRole === 'chofer_delivery'
                                  ? 'delivery'
                                  : effectiveServiceRole === 'chofer_flete'
                                  ? 'flete'
                                  : effectiveServiceRole === 'chofer_moto'
                                  ? 'moto'
                                  : 'auto';
                              onOpenPublishTaxi(svc);
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl uppa-cta-yellow font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <KeyRound className="w-4 h-4 shrink-0" />
                            <span>Completar Abono / Solicitud de Turno</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}

              {/* Status Card */}
              <div className="p-3.5 rounded-2xl bg-[#101114] border border-white/10 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#9299A5] font-mono text-[11px]">UID Firebase:</span>
                  <span className="font-mono text-[#FFF19A] font-bold text-[11px] truncate max-w-[200px]">
                    {currentUid}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[#9299A5]">Rol del Usuario:</span>
                  <span
                    className={`px-2 py-0.5 rounded-md font-black uppercase text-[10px] border ${
                      currentRol === 'administrador'
                        ? 'bg-[#FFF19A]/15 text-[#FFF19A] border-[#FFF19A]/45'
                        : currentRol?.includes('chofer')
                        ? 'bg-[#B7F36B]/15 text-[#B7F36B] border-[#B7F36B]/45'
                        : 'bg-[#202329] text-white border-white/20'
                    }`}
                  >
                    {currentRol === 'chofer_delivery'
                      ? 'Delivery'
                      : currentRol === 'chofer_flete'
                      ? 'Flete'
                      : currentRol === 'chofer_moto'
                      ? 'Moto Taxi'
                      : currentRol === 'chofer_auto'
                      ? 'Auto Taxi'
                      : currentRol}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[#9299A5]">Estado de Cuenta:</span>
                  <span className="px-2 py-0.5 rounded-md bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/45 font-black text-[10px] uppercase">
                    {currentEstado}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[#9299A5]">Fecha de Registro:</span>
                  <span className="text-white/90 font-mono text-[11px]">
                    {typeof currentFecha === 'string' && currentFecha.includes('T')
                      ? currentFecha.split('T')[0]
                      : currentFecha}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                  <span className="text-[#9299A5]">Política &amp; Descargo:</span>
                  <span className="px-2 py-0.5 rounded-md bg-[#B7F36B]/15 text-[#B7F36B] border border-[#B7F36B]/45 font-black text-[10px]">
                    {authUser?.aceptaPoliticas ?? currentUser?.aceptaPoliticas
                      ? `Aceptada ✓${
                          authUser?.politicasVersion || currentUser?.politicasVersion
                            ? ` (${authUser?.politicasVersion || currentUser?.politicasVersion})`
                            : ''
                        }`
                      : 'Aceptada al ingresar ✓'}
                  </span>
                </div>
              </div>

              {/* Email Verification Status (cuando ya está verificado) */}
              {isEmailVerified && (
                <div
                  ref={emailVerificationCardRef}
                  className="p-3.5 rounded-2xl border text-xs space-y-2 bg-[#101114] border-[#B7F36B]/45 text-white"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-black">
                      <CheckCircle2 className="w-4 h-4 text-[#B7F36B]" />
                      <span className="text-[#B7F36B]">Email Autenticado Oficial</span>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-[#B7F36B]/15 text-[#B7F36B]">
                      Verificado
                    </span>
                  </div>

                  <p className="text-[11px] text-[#9299A5] leading-snug">
                    Tu correo ({targetVerificationEmail}) está autenticado correctamente en Firebase Authentication.
                  </p>
                </div>
              )}

              {/* Editable Profile Form */}
              <form onSubmit={handleSaveProfile} className="space-y-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-white mb-1">Nombre completo</label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full min-h-[42px] bg-[#101114] border-2 border-white/15 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1">Email Registrado</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      disabled
                      value={firebaseUser?.email || currentUser.email}
                      className="w-full min-h-[42px] bg-[#101114]/60 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-[#9299A5] font-mono cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#101114] border border-white/10 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs text-[#9299A5]">
                    <KeyRound className="w-4 h-4 text-[#FFF19A]" />
                    <span>Contraseña de acceso</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsResetModalOpen(true)}
                    title="Abrir recuperación o cambio de contraseña"
                    className="text-xs text-[#FFF19A] hover:underline font-bold cursor-pointer"
                  >
                    Cambiar / Recuperar
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-white mb-1">Barrio o localidad</label>
                    <div className="relative">
                      <MapPin className="w-3.5 h-3.5 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={editBarrio}
                        onChange={(e) => setEditBarrio(e.target.value)}
                        className="w-full min-h-[40px] bg-[#101114] border-2 border-white/15 rounded-xl pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-white mb-1">Teléfono</label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-[#9299A5] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full min-h-[40px] bg-[#101114] border-2 border-white/15 rounded-xl pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A] font-mono"
                      />
                    </div>
                  </div>
                </div>

                {isDriverUser && (
                  <div className="p-3 rounded-xl bg-[#101114] border border-red-500/35 space-y-1.5">
                    <label className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                      <Phone className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      <span>WhatsApp SOS de Emergencia (Prestador)</span>
                    </label>
                    <input
                      type="tel"
                      value={editSosPhone}
                      onChange={(e) => setEditSosPhone(e.target.value)}
                      placeholder="Ej: 3489 654321 (dejar vacío si no querés SOS)"
                      className="w-full min-h-[40px] bg-[#202329] border border-red-500/40 focus:border-red-400 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none font-mono"
                    />
                    <p className="text-[10px] text-[#9299A5] leading-snug">
                      Activa el botón rojo SOS del panel inferior para enviar tu GPS directo por WhatsApp a este contacto.
                    </p>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    title="Guardar cambios de tu perfil en Firestore"
                    className="flex-1 min-h-[46px] uppa-cta-yellow font-black text-xs rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Guardar en Firestore</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                      onClose();
                    }}
                    className="min-h-[46px] px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-400/40 text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer"
                    title="Cerrar sesión en este dispositivo"
                  >
                    <LogOut className="w-4 h-4" />
                    <span className="hidden sm:inline">Salir</span>
                  </button>
                </div>

                {onOpenAdminPanel && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdminPanel();
                    }}
                    title="Abrir login del Panel de Administración UPPA"
                    className="w-full min-h-[42px] rounded-xl bg-[#101114] hover:border-[#FFF19A] border border-white/15 text-[#FFF19A] font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Shield className="w-4 h-4 text-[#FFF19A]" />
                    <span>Panel Admin (Ingresar como Administrador)</span>
                  </button>
                )}
              </form>
            </div>
          )}

          <ResetPasswordModal
            isOpen={isResetModalOpen}
            onClose={() => setIsResetModalOpen(false)}
            initialEmail={firebaseUser?.email || currentUser.email}
          />

          <GoogleAccountChooserModal
            isOpen={isGoogleChooserOpen}
            onClose={() => setIsGoogleChooserOpen(false)}
            onSuccess={handleGoogleSuccess}
            requirePolicyAcceptance={mode === 'register'}
          />

          <PoliticasTransporteModal
            isOpen={isPoliticasOpen}
            onClose={() => setIsPoliticasOpen(false)}
            onAccept={() => {
              setRegAceptaPoliticas(true);
              if (authError?.includes('Política')) setAuthError(null);
            }}
          />
        </div>
      </div>
    </div>
  );
};
