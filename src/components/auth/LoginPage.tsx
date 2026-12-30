import React, { useState, useEffect } from 'react';
import { User, mapFirestoreRolToAppRole } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { ResetPasswordModal } from './ResetPasswordModal';
import { GoogleAccountChooserModal } from './GoogleAccountChooserModal';
import { PoliticasTransporteModal, UPPA_POLITICAS_VERSION } from '../taxi/PoliticasTransporteModal';
import { normalizeSosPhone } from '../../utils/sosWhatsapp';
import {
  ShieldAlert,
  Lock,
  Mail,
  User as UserIcon,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Phone,
  MapPin,
} from 'lucide-react';

interface LoginPageProps {
  onLogin: (user: User) => void;
  onExploreGuest: () => void;
}

const AUTH_BG_IMAGE = '/assets/aistudio/FONDO_AUTENTIFICACION_7beadb68.jpeg';

const ROLE_OPTIONS = [
  {
    id: 'pasajero' as const,
    label: 'Pasajero',
    sub: 'Viajo en la zona',
    icon: '🚶',
    activeCls: 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20',
  },
  {
    id: 'viajante' as const,
    label: 'Viajante',
    sub: 'Viaje compartido',
    icon: '🤝',
    activeCls: 'border-sky-500 bg-sky-50 text-sky-950 ring-2 ring-sky-500/20',
  },
  {
    id: 'chofer_auto' as const,
    label: 'Auto Taxi',
    sub: 'Chofer auto',
    icon: '🚕',
    activeCls: 'border-amber-500 bg-amber-50 text-amber-950 ring-2 ring-amber-500/20',
  },
  {
    id: 'chofer_moto' as const,
    label: 'Moto Taxi',
    sub: 'Chofer moto',
    icon: '🏍️',
    activeCls: 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20',
  },
  {
    id: 'chofer_delivery' as const,
    label: 'Delivery',
    sub: 'Envíos',
    icon: '📦',
    activeCls: 'border-violet-500 bg-violet-50 text-violet-950 ring-2 ring-violet-500/20',
  },
  {
    id: 'chofer_flete' as const,
    label: 'Flete',
    sub: 'Cargas',
    icon: '🚚',
    activeCls: 'border-sky-500 bg-sky-50 text-sky-950 ring-2 ring-sky-500/20',
  },
];

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const {
    registerWithEmail,
    loginWithEmail,
    authError,
    setAuthError,
    authNotice,
  } = useAuth();

  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<
    'pasajero' | 'viajante' | 'chofer_moto' | 'chofer_auto' | 'chofer_delivery' | 'chofer_flete'
  >('pasajero');
  const [phone, setPhone] = useState('');
  const [sosPhone, setSosPhone] = useState('');
  const [barrio, setBarrio] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isGoogleChooserOpen, setIsGoogleChooserOpen] = useState(false);
  const [aceptaPoliticas, setAceptaPoliticas] = useState(false);
  const [isPoliticasOpen, setIsPoliticasOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowForm(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, []);

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const isDriverRole =
    role === 'chofer_moto' ||
    role === 'chofer_auto' ||
    role === 'chofer_delivery' ||
    role === 'chofer_flete';
  const showBarrioField = role !== 'pasajero' && role !== 'viajante';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setLocalNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();
    const cleanName = name.trim();

    if (authMode === 'register' && !cleanName) {
      setAuthError('Por favor ingresá tu nombre y apellido.');
      return;
    }

    if (!EMAIL_REGEX.test(cleanEmail)) {
      setAuthError('Por favor ingresá un e-mail válido.');
      return;
    }

    if (!cleanPassword || cleanPassword.length < 6) {
      setAuthError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (authMode === 'register' && !aceptaPoliticas) {
      setAuthError('Debés leer y aceptar la Política & Descargo de UPPA para poder registrar tu cuenta.');
      return;
    }

    setIsSubmitting(true);

    try {
      if (authMode === 'register') {
        const effectiveName = cleanName || cleanEmail.split('@')[0] || 'Usuario UPPA';
        const isChofer = isDriverRole;
        const effectiveBarrio = showBarrioField ? barrio.trim() : '';
        const tipoVehiculo =
          role === 'chofer_moto' || role === 'chofer_delivery'
            ? 'moto'
            : role === 'chofer_auto' || role === 'chofer_flete'
            ? 'auto'
            : null;
        const tipoServicioPrestador =
          role === 'chofer_delivery'
            ? 'delivery'
            : role === 'chofer_flete'
            ? 'flete'
            : role === 'chofer_moto'
            ? 'moto'
            : role === 'chofer_auto'
            ? 'auto'
            : null;
        const normalizedDriverSos = isChofer ? normalizeSosPhone(sosPhone) : '';
        const acceptedAt = new Date().toISOString();
        const userProfile = await registerWithEmail(cleanEmail, cleanPassword, effectiveName, role, {
          phone: phone.trim(),
          ...(normalizedDriverSos ? { sosTelefono: normalizedDriverSos } : {}),
          barrio: effectiveBarrio,
          esChofer: isChofer,
          tipoVehiculo: tipoVehiculo,
          tipoServicioPrestador,
          aceptaPoliticas: true,
          fechaAceptacionPoliticas: acceptedAt,
          politicasVersion: UPPA_POLITICAS_VERSION,
        });

        setLocalNotice('¡Cuenta creada correctamente!');
        setIsSubmitting(false);
        const computedRole = mapFirestoreRolToAppRole(userProfile.rol, isChofer);
        onLogin({
          id: userProfile.uid || userProfile.id || 'usr_' + Date.now(),
          uid: userProfile.uid || userProfile.id,
          name: userProfile.nombre || userProfile.name || effectiveName,
          nombre: userProfile.nombre || userProfile.name || effectiveName,
          email: userProfile.email,
          role: computedRole,
          rol: userProfile.rol || role,
          esChofer: isChofer,
          tipoVehiculo: tipoVehiculo,
          tipoServicioPrestador,
          estado: userProfile.estado || 'activo',
          fechaRegistro: userProfile.fechaRegistro || new Date().toISOString(),
          barrio: showBarrioField ? userProfile.barrio || effectiveBarrio : '',
          phone: userProfile.phone || phone,
          ...(normalizedDriverSos ? { sosTelefono: normalizedDriverSos } : {}),
          avatarUrl: userProfile.avatarUrl,
          emailVerificado: Boolean(userProfile.emailVerificado),
          aceptaPoliticas: true,
          fechaAceptacionPoliticas: userProfile.fechaAceptacionPoliticas || acceptedAt,
          politicasVersion: userProfile.politicasVersion || UPPA_POLITICAS_VERSION,
        });
      } else {
        setLocalNotice('Verificando tus datos…');
        const userProfile = await loginWithEmail(cleanEmail, cleanPassword);

        setLocalNotice('¡Sesión iniciada!');
        setIsSubmitting(false);
        const computedRole = mapFirestoreRolToAppRole(userProfile.rol, userProfile.esChofer);
        onLogin({
          id: userProfile.uid || userProfile.id || 'usr_' + Date.now(),
          uid: userProfile.uid || userProfile.id,
          name: userProfile.nombre || userProfile.name || 'Usuario',
          nombre: userProfile.nombre || userProfile.name || 'Usuario',
          email: userProfile.email,
          role: computedRole,
          rol: userProfile.rol,
          esChofer: userProfile.esChofer,
          tipoVehiculo: userProfile.tipoVehiculo,
          estado: userProfile.estado,
          fechaRegistro: userProfile.fechaRegistro,
          barrio: userProfile.barrio,
          phone: userProfile.phone,
          avatarUrl: userProfile.avatarUrl,
          emailVerificado: Boolean(userProfile.emailVerificado),
        });
      }
    } catch {
      setIsSubmitting(false);
      setLocalNotice(null);
    }
  };

  const handleGoogleSuccess = (userProfile: User) => {
    setAuthError(null);
    setLocalNotice('¡Acceso concedido mediante Google!');
    const computedRole = mapFirestoreRolToAppRole(userProfile.rol, userProfile.esChofer);
    onLogin({
      id: userProfile.uid || userProfile.id || 'usr_' + Date.now(),
      uid: userProfile.uid || userProfile.id,
      name: userProfile.nombre || userProfile.name || 'Usuario',
      nombre: userProfile.nombre || userProfile.name || 'Usuario',
      email: userProfile.email,
      role: computedRole,
      rol: userProfile.rol,
      esChofer: userProfile.esChofer,
      tipoVehiculo: userProfile.tipoVehiculo,
      estado: userProfile.estado,
      fechaRegistro: userProfile.fechaRegistro,
      barrio: userProfile.barrio,
      phone: userProfile.phone,
      avatarUrl: userProfile.avatarUrl,
      emailVerificado: true,
    });
  };

  return (
    <div
      className={`relative min-h-dvh w-full bg-[#F7FBF8] text-slate-900 flex flex-col justify-between uppa-auth-editorial-font ${
        showForm ? 'overflow-x-hidden overflow-y-auto' : 'h-dvh min-h-[560px] overflow-hidden'
      }`}
    >
      {/* Ilustración de fondo en movimiento continuo */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
        <img
          src={AUTH_BG_IMAGE}
          alt=""
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover object-center transition-all duration-700 ${
            showForm
              ? 'opacity-95 uppa-auth-bg-motion'
              : 'opacity-18 blur-2xl scale-125 uppa-auth-bg-motion'
          }`}
        />

        {/* Sutil brisa luminosa en movimiento sobre el cielo */}
        <div
          className="absolute -top-16 left-0 right-0 h-[55%] uppa-auth-breeze-layer"
          style={{
            background:
              'radial-gradient(52% 60% at 24% 25%, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0) 70%), radial-gradient(48% 56% at 78% 22%, rgba(220,252,231,0.52) 0%, rgba(220,252,231,0) 72%)',
          }}
        />

        {/* Trazos suaves de desplazamiento urbano */}
        <div className="absolute inset-0 overflow-hidden">
          <span
            className="uppa-auth-speed-streak absolute top-[14%] left-0 h-[2px] w-24 rounded-full bg-gradient-to-r from-transparent via-emerald-400/45 to-transparent"
            style={{ animationDuration: '7.5s', animationDelay: '0s' }}
          />
          <span
            className="uppa-auth-speed-streak absolute top-[32%] left-0 h-[2px] w-32 rounded-full bg-gradient-to-r from-transparent via-sky-300/40 to-transparent"
            style={{ animationDuration: '9.2s', animationDelay: '2.1s' }}
          />
          <span
            className="uppa-auth-speed-streak absolute top-[68%] left-0 h-[2.5px] w-28 rounded-full bg-gradient-to-r from-transparent via-emerald-500/35 to-transparent"
            style={{ animationDuration: '6.8s', animationDelay: '1.1s' }}
          />
          <span
            className="uppa-auth-speed-streak absolute top-[82%] left-0 h-[2px] w-20 rounded-full bg-gradient-to-r from-transparent via-violet-300/35 to-transparent"
            style={{ animationDuration: '8.6s', animationDelay: '3.4s' }}
          />
        </div>

        {/* Velo suave para el formulario */}
        <div
          className={`absolute inset-0 transition-opacity duration-700 ${
            showForm ? 'opacity-100' : 'opacity-0'
          } bg-gradient-to-b from-white/25 via-white/10 to-emerald-50/25`}
        />
      </div>

      {/* Encabezado limpio y compacto */}
      <header className="relative z-20 shrink-0 w-full px-4 sm:px-6 py-2 flex items-center justify-between max-w-6xl mx-auto">
        <div className="flex items-center gap-2 bg-white/85 backdrop-blur-md px-2.5 py-1 rounded-xl border border-white shadow-sm">
          <div className="w-7 h-7 rounded-lg overflow-hidden bg-[#0C121E] shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="UPPA"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-sm font-extrabold tracking-tight text-[#0B1C26] uppa-auth-editorial-font whitespace-nowrap">
            UPPA
          </span>
        </div>

        {!showForm && (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="text-[11.5px] font-bold text-[#0B1C26]/75 hover:text-[#16A34A] px-2.5 py-1 rounded-lg bg-white/80 backdrop-blur-sm border border-slate-200/70 shadow-xs transition-colors cursor-pointer"
          >
            Ingresar ahora →
          </button>
        )}
      </header>

      {/* Presentación editorial (0s → 4s): texto repartido arriba y abajo, ilustración libre en el centro */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col justify-center px-3 py-1 w-full">
        {!showForm ? (
          <section
            className="flex-1 min-h-0 w-full max-w-5xl mx-auto px-2 sm:px-5 pb-3 sm:pb-5 flex flex-col justify-between items-center gap-2 sm:gap-3"
            aria-label="Presentación UPPA"
          >
            {/* Banda superior: fuera del área de tren, edificios y vehículos */}
            <div className="shrink-0 w-full grid grid-cols-1 sm:grid-cols-[0.82fr_1.18fr] gap-0.5 sm:gap-6 items-baseline text-center sm:text-left">
              <h1 className="uppa-auth-editorial-font uppa-auth-line-1 text-[1.85rem] sm:text-[2.35rem] md:text-[2.75rem] font-extrabold text-[#0B1C26] leading-[1.03] tracking-[-0.035em]">
                Cada viaje cuenta
              </h1>

              <h2 className="uppa-auth-editorial-font uppa-auth-line-2 sm:text-right text-[1.6rem] sm:text-[2.15rem] md:text-[2.5rem] font-extrabold text-[#0B1C26] leading-[1.04] tracking-[-0.035em]">
                La ciudad <span className="text-[#1EB258]">también</span> entrega
              </h2>
            </div>

            {/* Escenario central despejado: ilustración completa en movimiento sin texto encima */}
            <div
              className="relative flex-1 min-h-[210px] w-full flex items-center justify-center overflow-hidden uppa-auth-edge-fade"
              aria-hidden="true"
            >
              <img
                src={AUTH_BG_IMAGE}
                alt="Tren, colectivo, taxis, moto, delivery y flete conectados en una misma red urbana"
                referrerPolicy="no-referrer"
                className="w-full h-full max-w-[560px] object-contain object-center select-none uppa-auth-showcase-motion"
              />
            </div>

            {/* Banda inferior: fuera del colectivo, moto y repartidor */}
            <div className="shrink-0 w-full max-w-2xl mx-auto text-center space-y-1 sm:space-y-1.5">
              <p className="uppa-auth-line-3 text-[1.05rem] sm:text-[1.28rem] md:text-[1.38rem] font-bold text-[#1EB258] tracking-[-0.02em] leading-tight">
                Cada recorrido cuenta
              </p>

              <p className="uppa-auth-line-4 text-[0.82rem] sm:text-[0.94rem] md:text-[1rem] font-semibold text-[#1E333F] leading-[1.35] px-1">
                Tren, autos, motos, deliverys, fletes forman parte de una misma red urbana.
              </p>

              {/* Indicador lineal de transición (4 segundos) */}
              <div className="pt-1.5 flex justify-center">
                <div className="w-40 sm:w-48 h-[4px] rounded-full bg-[#E1E6EB] overflow-hidden">
                  <div className="h-full w-full rounded-full bg-gradient-to-r from-[#FCE071] via-[#84CBE4] to-[#EF4A4A] uppa-auth-intro-progress" />
                </div>
              </div>
            </div>
          </section>
        ) : (
          <div className="w-full max-w-[356px] sm:max-w-[388px] mx-auto py-3 sm:py-4 uppa-auth-card-reveal">
            <div className="bg-white/88 backdrop-blur-md rounded-2xl p-4 sm:p-5 relative overflow-hidden shadow-[0_14px_40px_rgba(15,23,42,0.14)] border border-white/95">
              <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-emerald-500 via-green-400 to-sky-400" />

            {/* Selector Registro / Iniciar Sesión */}
            <div className="flex rounded-xl bg-slate-100/90 p-1 mb-3.5 border border-slate-200/70">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError(null);
                  setLocalNotice(null);
                  setAceptaPoliticas(false);
                }}
                title="Crear una cuenta nueva en UPPA"
                className={`flex-1 min-h-[38px] text-[13px] font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  authMode === 'register'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Creá tu cuenta
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError(null);
                  setLocalNotice(null);
                }}
                title="Ingresar con una cuenta existente"
                className={`flex-1 min-h-[38px] text-[13px] font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  authMode === 'login'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Iniciar Sesión
              </button>
            </div>

            {authError && (
              <div className="mb-3 px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span className="flex-1 leading-snug">
                  {authError.includes('configuration-not-found') ||
                  authError.includes('CONFIGURATION_NOT_FOUND')
                    ? 'Por el momento podés ingresar o registrarte directamente con tu correo y contraseña.'
                    : authError}
                </span>
              </div>
            )}

            {(localNotice || authNotice) && (
              <div className="mb-3 px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 text-center font-semibold flex items-center justify-center gap-1.5 animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{authNotice || localNotice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-3">
              {authMode === 'register' && (
                <>
                  {/* Nombre y Teléfono apilados a ancho completo para mejor lectura en móvil */}
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                        Nombre y apellido
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          name="name"
                          autoComplete="name"
                          required
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            if (authError) setAuthError(null);
                          }}
                          placeholder="Ana Gómez"
                          className="w-full min-h-[42px] bg-slate-50/90 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                        Teléfono
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="3487 123456"
                          className="w-full min-h-[42px] bg-slate-50/90 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 tabular-nums transition-colors"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Selector de rol cómodo para uso táctil */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11.5px] font-bold text-slate-700">
                        Tu función en UPPA
                      </label>
                      <span className="text-[10.5px] text-slate-400">Obligatoria</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {ROLE_OPTIONS.map((r) => {
                        const isSelected = role === r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setRole(r.id)}
                            title={`${r.label} — ${r.sub}`}
                            className={`min-h-[42px] px-1.5 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                              isSelected
                                ? `${r.activeCls} font-bold shadow-sm`
                                : 'bg-slate-50/90 border-slate-200 text-slate-700 hover:bg-white hover:border-slate-300'
                            }`}
                          >
                            <span className="text-sm leading-none shrink-0" aria-hidden="true">
                              {r.icon}
                            </span>
                            <span className="text-[11px] font-bold leading-none truncate">
                              {r.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Solo para prestadores: Barrio/Zona y WhatsApp SOS amplios */}
                  {showBarrioField && (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                          Barrio / Zona
                        </label>
                        <div className="relative">
                          <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={barrio}
                            onChange={(e) => setBarrio(e.target.value)}
                            placeholder="Campana Centro"
                            className="w-full min-h-[42px] bg-slate-50/90 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11.5px] font-bold text-rose-700 mb-1">
                          WhatsApp SOS <span className="font-normal text-rose-500">(opcional)</span>
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-rose-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            value={sosPhone}
                            onChange={(e) => setSosPhone(e.target.value)}
                            placeholder="3489 654321"
                            className="w-full min-h-[42px] bg-rose-50/70 border border-rose-200 rounded-xl pl-9 pr-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-rose-400 focus:ring-2 focus:ring-rose-500/15 tabular-nums transition-colors"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* E-mail y Contraseña apilados a ancho completo para visibilidad total */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11.5px] font-bold text-slate-700 mb-1">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="correo@ejemplo.com"
                      className="w-full min-h-[42px] bg-slate-50/90 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11.5px] font-bold text-slate-700">
                      Contraseña
                    </label>
                    {authMode === 'login' && (
                      <button
                        type="button"
                        onClick={() => setIsResetModalOpen(true)}
                        title="Recuperar contraseña por correo electrónico"
                        className="text-[11.5px] text-emerald-700 hover:underline cursor-pointer font-semibold"
                      >
                        ¿Olvidaste tu clave?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      required
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full min-h-[42px] bg-slate-50/90 border border-slate-200 rounded-xl pl-9 pr-10 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 cursor-pointer"
                      title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {authMode === 'register' && (
                <label className="flex items-center gap-2 px-0.5 py-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={aceptaPoliticas}
                    onChange={(e) => {
                      setAceptaPoliticas(e.target.checked);
                      if (e.target.checked && authError?.includes('Política')) {
                        setAuthError(null);
                      }
                    }}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                  />
                  <span className="text-[12px] text-slate-600 leading-snug">
                    Acepto la{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsPoliticasOpen(true);
                      }}
                      className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Política &amp; Descargo</span>
                    </button>
                  </span>
                </label>
              )}

              {/* Fila de acciones con altura cómoda */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isSubmitting || (authMode === 'register' && !aceptaPoliticas)}
                  title={authMode === 'register' ? 'Crear cuenta en UPPA y acceder' : 'Iniciar sesión con email y contraseña'}
                  className="flex-1 min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13.5px] rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-[0_6px_16px_rgba(22,163,74,0.28)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99] whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>{authMode === 'register' ? 'Registrarme' : 'Ingresar'}</span>
                      <ChevronRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsGoogleChooserOpen(true)}
                  disabled={isSubmitting}
                  title="Elegir una cuenta de Google para ingresar a UPPA"
                  className="shrink-0 min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-[13px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer active:scale-[0.99] transition-all shadow-sm whitespace-nowrap"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Google</span>
                </button>
              </div>
            </form>

            <div className="mt-3.5 pt-3 border-t border-slate-200/70 flex items-center justify-center">
              <button
                type="button"
                onClick={() => setIsResetModalOpen(true)}
                title="Solicitar enlace para restablecer contraseña"
                className="text-slate-500 hover:text-emerald-700 flex items-center gap-1.5 transition-colors text-[12px] font-medium min-h-[28px] cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Recuperar contraseña</span>
              </button>
            </div>
          </div>
        </div>
        )}
      </main>

      <ResetPasswordModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        initialEmail={email}
      />

      <GoogleAccountChooserModal
        isOpen={isGoogleChooserOpen}
        onClose={() => setIsGoogleChooserOpen(false)}
        onSuccess={handleGoogleSuccess}
        requirePolicyAcceptance={authMode === 'register'}
      />

      <PoliticasTransporteModal
        isOpen={isPoliticasOpen}
        onClose={() => setIsPoliticasOpen(false)}
        onAccept={() => {
          setAceptaPoliticas(true);
          if (authError?.includes('Política')) setAuthError(null);
        }}
      />

      {showForm && (
        <footer className="relative z-10 shrink-0 w-full px-6 py-2 text-center text-[11px] text-slate-700 font-medium max-w-6xl mx-auto">
          <span>UPPA · Comunidad de Transporte Zárate ↔ Campana</span>
        </footer>
      )}
    </div>
  );
};
