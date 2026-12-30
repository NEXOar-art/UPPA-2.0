import React, { useState } from 'react';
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
    <div className="relative min-h-screen w-full bg-[#f4f9f5] text-slate-900 flex flex-col justify-between overflow-x-hidden">
      {/* Ilustración de fondo amigable y luminosa */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
        <img
          src={AUTH_BG_IMAGE}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center opacity-95"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-white/35 via-white/15 to-emerald-50/35" />
      </div>

      {/* Encabezado limpio */}
      <header className="relative z-10 w-full px-5 sm:px-8 py-4 flex items-center justify-between max-w-6xl mx-auto">
        <div className="flex items-center gap-2.5 bg-white/85 backdrop-blur-md px-3 py-1.5 rounded-2xl border border-slate-200/80 shadow-sm">
          <div className="w-8 h-8 rounded-xl overflow-hidden bg-[#0C121E] shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="UPPA"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-base font-black tracking-tight text-slate-900 font-display whitespace-nowrap">
            UPPA
          </span>
        </div>
      </header>

      {/* Contenido principal: tarjeta compacta centrada para lucir la ilustración de fondo */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-2 sm:py-4 w-full">
        <div className="w-full max-w-[330px] sm:max-w-[356px] mx-auto">
          <div className="bg-white/88 backdrop-blur-md rounded-2xl p-3.5 sm:p-4 relative overflow-hidden shadow-[0_14px_40px_rgba(15,23,42,0.14)] border border-white/95">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-green-400 to-sky-400" />

              {/* Selector de pestaña Registro / Iniciar Sesión */}
              <div className="flex rounded-xl bg-slate-100/90 p-0.5 mb-2.5 border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                    setLocalNotice(null);
                    setAceptaPoliticas(false);
                  }}
                  title="Crear una cuenta nueva en UPPA"
                  className={`flex-1 min-h-[34px] text-[11px] font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    authMode === 'register'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Registro
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                    setLocalNotice(null);
                  }}
                  title="Ingresar con una cuenta existente"
                  className={`flex-1 min-h-[34px] text-[11px] font-bold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    authMode === 'login'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Iniciar Sesión
                </button>
              </div>

              <div className="mb-2.5">
                <h2 className="text-[15px] font-black text-slate-900 leading-tight">
                  {authMode === 'register' ? 'Creá tu cuenta' : '¡Hola de nuevo!'}
                </h2>
                <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                  {authMode === 'register'
                    ? 'Elegí cómo usás UPPA y completá tus datos.'
                    : 'Ingresá tu e-mail y contraseña.'}
                </p>
              </div>

              {authError && (
                <div className="mb-2 p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-1.5 animate-in fade-in">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-600" />
                  <div className="flex-1">
                    <span>
                      {authError.includes('configuration-not-found') ||
                      authError.includes('CONFIGURATION_NOT_FOUND')
                        ? 'Por el momento podés ingresar o registrarte directamente con tu correo y contraseña.'
                        : authError}
                    </span>
                  </div>
                </div>
              )}

              {(localNotice || authNotice) && (
                <div className="mb-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 text-center font-semibold flex items-center justify-center gap-1.5 animate-in fade-in">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{authNotice || localNotice}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-2">
                {authMode === 'register' && (
                  <>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                        Nombre y apellido
                      </label>
                      <div className="relative">
                        <UserIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                          placeholder="Ej: Ana Gómez"
                          className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[10.5px] font-bold text-slate-700">
                          ¿Cómo vas a usar UPPA?
                        </label>
                        <span className="text-[10px] text-slate-500">Obligatorio</span>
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
                              className={`min-h-[46px] py-1.5 px-1 rounded-lg border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                                isSelected
                                  ? `${r.activeCls} font-bold shadow-sm`
                                  : 'bg-slate-50/90 border-slate-200 text-slate-700 hover:bg-white hover:border-slate-300'
                              }`}
                            >
                              <span className="text-base leading-none" aria-hidden="true">
                                {r.icon}
                              </span>
                              <span className="text-[10px] font-bold leading-tight whitespace-nowrap">
                                {r.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className={`grid gap-2 ${showBarrioField ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                          Teléfono
                        </label>
                        <div className="relative">
                          <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="+54 9 3487..."
                            className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 tabular-nums transition-colors"
                          />
                        </div>
                      </div>

                      {showBarrioField && (
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                            Barrio / Zona
                          </label>
                          <div className="relative">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={barrio}
                              onChange={(e) => setBarrio(e.target.value)}
                              placeholder="Campana Centro"
                              className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {isDriverRole && (
                      <div className="p-2 rounded-xl bg-rose-50/85 border border-rose-200 space-y-1">
                        <label className="text-[10.5px] font-bold text-rose-900 flex items-center gap-1 flex-wrap">
                          <Phone className="w-3 h-3 text-rose-600 shrink-0" />
                          <span>WhatsApp SOS</span>
                          <span className="text-[9.5px] font-medium text-rose-700">· Opcional</span>
                        </label>
                        <input
                          type="tel"
                          value={sosPhone}
                          onChange={(e) => setSosPhone(e.target.value)}
                          placeholder="Ej: 3489 654321"
                          className="w-full min-h-[34px] bg-white border border-rose-200 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 rounded-lg px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none tabular-nums"
                        />
                      </div>
                    )}
                  </>
                )}

                <div>
                  <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                      className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="text-[10.5px] font-bold text-slate-700">
                      Contraseña
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsResetModalOpen(true)}
                      title="Recuperar contraseña por correo electrónico"
                      className="text-[10.5px] text-emerald-700 hover:underline transition-colors cursor-pointer font-semibold"
                    >
                      ¿Olvidaste tu clave?
                    </button>
                  </div>

                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                      className="w-full min-h-[36px] bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-9 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 cursor-pointer"
                      title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {authMode === 'register' && (
                  <div
                    className={`px-2.5 py-2 rounded-xl border transition-all ${
                      aceptaPoliticas
                        ? 'bg-emerald-50/70 border-emerald-400'
                        : 'bg-slate-50/90 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={aceptaPoliticas}
                        onChange={(e) => {
                          setAceptaPoliticas(e.target.checked);
                          if (e.target.checked && authError?.includes('Política')) {
                            setAuthError(null);
                          }
                        }}
                        className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer shrink-0"
                      />
                      <div className="text-[11px] text-slate-600 leading-tight">
                        <span>Acepto la </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setIsPoliticasOpen(true);
                          }}
                          className="font-bold text-emerald-700 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <ShieldAlert className="w-3 h-3 text-emerald-600" />
                          <span>Política &amp; Descargo</span>
                        </button>
                      </div>
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || (authMode === 'register' && !aceptaPoliticas)}
                  title={authMode === 'register' ? 'Crear cuenta en UPPA y acceder' : 'Iniciar sesión con email y contraseña'}
                  className="w-full min-h-[38px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-[0_6px_16px_rgba(22,163,74,0.26)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <>
                      <span>{authMode === 'register' ? 'Registrarme e Ingresar' : 'Iniciar Sesión'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>

                <div className="flex items-center gap-2.5" aria-hidden="true">
                  <div className="flex-1 h-px bg-slate-200" />
                  <span className="text-[10px] text-slate-400 font-medium">o</span>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={() => setIsGoogleChooserOpen(true)}
                  disabled={isSubmitting}
                  title="Elegir una cuenta de Google para ingresar a UPPA"
                  className="w-full min-h-[36px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.99] transition-all shadow-sm"
                >
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Continuar con Google</span>
                </button>
              </form>

              <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setIsResetModalOpen(true)}
                  title="Solicitar enlace para restablecer contraseña"
                  className="text-slate-500 hover:text-emerald-700 flex items-center gap-1 transition-colors text-[11px] font-medium cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Recuperar contraseña</span>
                </button>
              </div>
            </div>
        </div>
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

      <footer className="relative z-10 w-full px-6 py-3 text-center text-[11px] text-slate-700 font-medium max-w-6xl mx-auto">
        <span>UPPA · Comunidad de Transporte Zárate ↔ Campana</span>
      </footer>
    </div>
  );
};
