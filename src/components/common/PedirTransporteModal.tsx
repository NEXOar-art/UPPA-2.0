import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  SolicitudTransporteFirestore,
  TaxiListing,
  ViajeProgramadoFirestore,
  resolveListingServiceType,
} from '../../types';
import {
  crearSolicitudTransporte,
  subscribeToViajesProgramados,
  isViajeProgramadoExpired,
} from '../../services/realtimeFirebaseService';
import {
  computeSharedRideMatch,
  getCurrentHHmm,
  getTodayIsoDate,
} from '../../utils/sharedRideMatcher';
import { isValidDni, normalizeDni } from '../../utils/dniPrivacy';
import { isWithinTacticalGpsMargin } from '../../utils/geolocation';
import { resolveServiceCity } from '../../utils/cityResolver';
import { captureMostPreciseGpsReading } from '../../utils/busSpeedEstimator';
import {
  X,
  Zap,
  Bike,
  Car,
  MapPin,
  Send,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  Users,
  Sparkles,
  Lock,
} from 'lucide-react';
import { PoliticasTransporteModal } from '../taxi/PoliticasTransporteModal';
import { RankingPrestadoresDropdown } from '../taxi/RankingPrestadoresDropdown';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from './SmartThemeSwitch';

interface PedirTransporteModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId?: string;
  currentUserName?: string;
  currentUserPhone?: string;
  initialOrigin?: string;
  userLocation?: { lat: number; lng: number; accuracy?: number; address?: string; isSimulated?: boolean } | null;
  isPasajeroRole?: boolean;
  initialViajeCompartido?: boolean;
  availableTaxis?: TaxiListing[];
  onSuccess?: (solicitud: SolicitudTransporteFirestore) => void;
  onOpenTaxiTab?: () => void;
}

export const PedirTransporteModal: React.FC<PedirTransporteModalProps> = ({
  isOpen,
  onClose,
  currentUserId = 'usr-anonimo',
  currentUserName = 'Pasajero Comunidad UPPA',
  currentUserPhone = '',
  initialOrigin = 'Campana Centro (Plaza Eduardo Costa)',
  userLocation,
  isPasajeroRole = true,
  initialViajeCompartido = false,
  availableTaxis = [],
  onSuccess,
  onOpenTaxiTab,
}) => {
  const { theme: formTheme, isLight: isFormLight, toggleTheme: toggleFormTheme } = useSurfaceTheme('forms');
  const [origen, setOrigen] = useState(initialOrigin);
  const [destino, setDestino] = useState('');
  const [tipoVehiculo, setTipoVehiculo] = useState<'moto' | 'auto'>(
    initialViajeCompartido ? 'auto' : 'moto'
  );
  const [telefono, setTelefono] = useState(currentUserPhone || '');
  const [sosTelefono, setSosTelefono] = useState('');
  const [nombre, setNombre] = useState(
    currentUserName && currentUserName !== 'Pasajero' && currentUserName !== 'Comunidad UPPA'
      ? currentUserName
      : ''
  );
  const [dni, setDni] = useState('');
  const [aceptaPoliticas, setAceptaPoliticas] = useState(false);
  const [viajeCompartido, setViajeCompartido] = useState(initialViajeCompartido);
  const [viajesProgramados, setViajesProgramados] = useState<ViajeProgramadoFirestore[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPoliticasOpen, setIsPoliticasOpen] = useState(false);

  const prevIsOpenRef = useRef(false);

  const liveAllActiveAutoCount = useMemo(() => {
    const nowTs = Date.now();
    return availableTaxis.filter(
      (t) =>
        t.status === 'active' &&
        (!t.endsAt || t.endsAt > nowTs) &&
        t.disponibilidad !== 'en_pausa' &&
        t.isOnline !== false &&
        resolveListingServiceType(t) === 'auto'
    ).length;
  }, [availableTaxis]);

  const liveAvailableProviders = useMemo(() => {
    const nowTs = Date.now();
    return availableTaxis.filter(
      (t) =>
        t.status === 'active' &&
        (!t.endsAt || t.endsAt > nowTs) &&
        t.disponibilidad !== 'ocupado' &&
        t.disponibilidad !== 'en_pausa' &&
        t.isOnline !== false
    );
  }, [availableTaxis]);

  const liveAutoProvidersCount = useMemo(
    () => liveAvailableProviders.filter((t) => resolveListingServiceType(t) === 'auto').length,
    [liveAvailableProviders]
  );
  const liveMotoProvidersCount = useMemo(
    () => liveAvailableProviders.filter((t) => resolveListingServiceType(t) === 'moto').length,
    [liveAvailableProviders]
  );
  const liveMotoDeliveryCount = useMemo(
    () => liveAvailableProviders.filter((t) => resolveListingServiceType(t) === 'delivery').length,
    [liveAvailableProviders]
  );
  const liveFleteCount = useMemo(
    () => liveAvailableProviders.filter((t) => resolveListingServiceType(t) === 'flete').length,
    [liveAvailableProviders]
  );
  const liveActiveCitiesLabel = useMemo(() => {
    const cities = Array.from(
      new Set(
        liveAvailableProviders.map((t) =>
          resolveServiceCity({ ciudad: t.ciudad, zone: t.zone, lat: t.lat, lng: t.lng })
        )
      )
    );
    return cities.join(', ');
  }, [liveAvailableProviders]);

  const canEnableSharedRide = tipoVehiculo === 'auto' && liveAllActiveAutoCount > 0;

  useEffect(() => {
    if (!isOpen) return;
    const unsub = subscribeToViajesProgramados((list) => {
      setViajesProgramados(list);
    });
    return () => unsub();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setOrigen(initialOrigin || '');
      setDestino('');
      setNombre(
        currentUserName && currentUserName !== 'Pasajero' && currentUserName !== 'Comunidad UPPA'
          ? currentUserName
          : ''
      );
      setDni('');
      setTelefono(currentUserPhone || '');
      setSosTelefono('');
      setErrorMsg('');
      setSuccessMsg(null);
      setAceptaPoliticas(false);
      const hasAutoProviders = liveAllActiveAutoCount > 0;
      const nextVehicle: 'moto' | 'auto' =
        initialViajeCompartido || hasAutoProviders ? 'auto' : 'moto';
      setTipoVehiculo(nextVehicle);
      setViajeCompartido(
        nextVehicle === 'auto' && hasAutoProviders && Boolean(initialViajeCompartido)
      );
    }
    prevIsOpenRef.current = isOpen;
  }, [
    isOpen,
    initialOrigin,
    currentUserName,
    currentUserPhone,
    initialViajeCompartido,
    liveAllActiveAutoCount,
  ]);

  useEffect(() => {
    if (tipoVehiculo !== 'auto' || liveAllActiveAutoCount === 0) {
      setViajeCompartido(false);
    }
  }, [tipoVehiculo, liveAllActiveAutoCount]);

  const backgroundMatchInfo = useMemo(() => {
    if (tipoVehiculo !== 'auto' || liveAllActiveAutoCount === 0 || !viajeCompartido || !destino.trim()) {
      return null;
    }
    const nowMs = Date.now();
    const activeBg = viajesProgramados.filter(
      (v) =>
        v.estado === 'activo' &&
        v.publicadoSegundoPlano !== false &&
        !isViajeProgramadoExpired(v, nowMs)
    );
    if (activeBg.length === 0) return null;

    const syntheticSol: SolicitudTransporteFirestore = {
      id: 'preview',
      pasajeroId: currentUserId,
      nombrePasajero: nombre || currentUserName,
      origen: origen.trim(),
      destino: destino.trim(),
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
    viajeCompartido,
    viajesProgramados,
    origen,
    destino,
    tipoVehiculo,
    liveAllActiveAutoCount,
    userLocation,
    currentUserId,
    nombre,
    currentUserName,
  ]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!origen.trim()) {
      setErrorMsg('Ingresá el lugar donde te encontrás en el campo "¿Dónde estás? (Origen)".');
      return;
    }
    if (!destino.trim()) {
      setErrorMsg('Ingresá el punto hacia donde vas en el campo "¿Hacia dónde vas? (Destino)".');
      return;
    }
    if (nombre.trim().length < 2) {
      setErrorMsg('Ingresá tu nombre completo para mayor seguridad del viaje.');
      return;
    }
    if (!isValidDni(dni)) {
      setErrorMsg('Ingresá un DNI válido (7 a 9 dígitos). Solo lo verá el participante que acepte tu viaje.');
      return;
    }
    if (!aceptaPoliticas) {
      setErrorMsg('Debés aceptar la "Política & Descargo" para poder emitir el pedido de transporte alternativo.');
      return;
    }

    setIsLoading(true);
    const effectiveViajeCompartido = canEnableSharedRide && viajeCompartido;
    try {
      let resolvedCoords =
        userLocation && !userLocation.isSimulated
          ? { lat: userLocation.lat, lng: userLocation.lng }
          : undefined;
      if (!resolvedCoords || !isWithinTacticalGpsMargin(userLocation?.accuracy)) {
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

      const solicitud = await crearSolicitudTransporte({
        pasajeroId: currentUserId || `usr-${Date.now()}`,
        nombrePasajero: nombre.trim(),
        pasajeroDni: normalizeDni(dni),
        telefonoPasajero: telefono.trim(),
        pasajeroSosTelefono: sosTelefono.trim() || undefined,
        origen: origen.trim(),
        destino: destino.trim(),
        origenCoords: resolvedCoords,
        tipoVehiculoRequerido: tipoVehiculo,
        precioEstimado: tipoVehiculo === 'moto' ? 2200 : 3800,
        distanciaKm: 4.8,
        viajeCompartido: effectiveViajeCompartido,
        viajeCompartidoFecha: getTodayIsoDate(),
        viajeCompartidoHora: getCurrentHHmm(),
        matchedViajeProgramadoId:
          effectiveViajeCompartido && backgroundMatchInfo ? backgroundMatchInfo.vp.id : null,
        matchedViajeProgramadoScore:
          effectiveViajeCompartido && backgroundMatchInfo ? backgroundMatchInfo.match.score : null,
      });

      setSuccessMsg(
        effectiveViajeCompartido
          ? '¡Búsqueda de Viaje Compartido iniciada (12 min)! Si ningún Viajante acepta, podés anular la búsqueda y pedir tu Auto Taxi directo.'
          : `¡Alerta de transporte enviada! Todos los choferes habilitados de ${
              tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
            } han recibido tu mensaje en tiempo real.`
      );

      if (onSuccess && solicitud) {
        onSuccess(solicitud);
      }

      setTimeout(() => {
        setSuccessMsg(null);
        onClose();
      }, 2500);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al emitir la solicitud de transporte.');
    } finally {
      setIsLoading(false);
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="uppa-pedir-transporte-title"
        data-surface-theme={formTheme}
        className={`w-full max-w-md md:max-w-2xl bg-[#202329] border-2 border-white/20 rounded-2xl sm:rounded-3xl text-white shadow-[0_8px_0_rgba(0,0,0,0.65)] relative overflow-hidden flex flex-col max-h-[94dvh] sm:max-h-[90dvh] uppa-theme-surface ${
          isFormLight ? 'uppa-light-surface' : ''
        }`}
      >
        <div className="h-1 bg-[#FFF19A] w-full shrink-0" />

        {/* Header compacto */}
        <div className="px-3 py-2 sm:px-4 sm:py-3 border-b border-white/10 bg-[#101114] shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#202329] border border-[#FFF19A]/50 flex items-center justify-center text-[#FFF19A] shrink-0">
                <Zap className="w-4 h-4 fill-[#FFF19A]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2
                    id="uppa-pedir-transporte-title"
                    className="text-xs sm:text-sm font-extrabold text-white font-display leading-tight truncate"
                  >
                    Pedir Transporte Alternativo
                  </h2>
                  <button
                    type="button"
                    onClick={() => setIsPoliticasOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9.5px] font-extrabold text-[#101114] bg-[#FFF19A] hover:brightness-105 border border-white transition-all cursor-pointer active:scale-95 shrink-0"
                    title="Políticas y Descargo"
                  >
                    <ShieldAlert className="w-3 h-3 text-[#101114] shrink-0" />
                    <span>Políticas</span>
                  </button>
                  <RankingPrestadoresDropdown
                    useFixedOverlay
                    triggerLabel="Ranking"
                    onOpenTaxiTab={() => {
                      onClose();
                      if (onOpenTaxiTab) onOpenTaxiTab();
                    }}
                    triggerButtonClassName="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[9.5px] font-extrabold text-[#FFF19A] bg-[#202329] hover:bg-[#FFF19A] hover:text-[#101114] border border-[#FFF19A]/50 transition-all cursor-pointer active:scale-95 shrink-0"
                  />
                </div>
                <p className="hidden sm:block text-[10.5px] text-[#9299A5] leading-snug mt-0.5">
                  Privacidad protegida: solo el chofer que acepte verá tu GPS y WhatsApp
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
                aria-label="Cerrar"
                className="w-9 h-9 rounded-xl bg-[#202329] hover:bg-white/10 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-2 sm:px-4 sm:py-3 space-y-2">
            {liveAvailableProviders.length > 0 && (
              <div className="px-2.5 py-1.5 rounded-xl bg-[#B7F36B]/10 border border-[#B7F36B]/45 flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-bold text-[#B7F36B] flex items-center gap-1.5 min-w-0 flex-1 truncate">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {liveAutoProvidersCount} Auto · {liveMotoProvidersCount} Moto Taxi
                    {liveMotoDeliveryCount > 0 || liveFleteCount > 0
                      ? ` · ${liveMotoDeliveryCount} Delivery · ${liveFleteCount} Flete`
                      : ''}
                    {liveActiveCitiesLabel ? ` · 📍 ${liveActiveCitiesLabel}` : ''}
                  </span>
                </span>
                {onOpenTaxiTab && (liveMotoDeliveryCount > 0 || liveFleteCount > 0) ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTaxiTab();
                    }}
                    className="px-2 py-0.5 rounded-lg bg-[#101114] border border-[#B7F36B]/50 text-[#B7F36B] hover:bg-[#B7F36B] hover:text-[#101114] font-black text-[9.5px] shrink-0 cursor-pointer transition-colors"
                  >
                    Ver Delivery / Flete
                  </button>
                ) : (
                  <span className="px-1.5 py-0.5 rounded bg-[#101114] text-[#FFF19A] font-black text-[9px] shrink-0">
                    Listos
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3 items-start">
              {/* Columna 1: Vehículo + Recorrido + Viaje Compartido */}
              <div className="space-y-2">
                <div className="p-2 sm:p-2.5 rounded-xl bg-[#101114] border border-white/15 space-y-1.5">
                  <label className="block text-[10px] font-black text-[#FFF19A] uppercase tracking-wider">
                    1 · ¿Dónde estás y adónde vas?
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="text-[10.5px] font-semibold text-white flex items-center gap-1 mb-0.5">
                        <MapPin className="w-3 h-3 text-[#B7F36B] shrink-0" />
                        <span className="truncate">Origen *</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          autoComplete="off"
                          value={origen}
                          onChange={(e) => setOrigen(e.target.value)}
                          placeholder="Dónde estás"
                          className="w-full min-h-[38px] bg-[#202329] border border-white/15 focus:border-[#FFF19A] rounded-xl px-2.5 pr-7 text-xs text-white placeholder-[#9299A5] focus:outline-none transition-colors"
                        />
                        {origen && (
                          <button
                            type="button"
                            onClick={() => setOrigen('')}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
                            title="Limpiar origen"
                            aria-label="Limpiar origen"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="text-[10.5px] font-semibold text-white flex items-center gap-1 mb-0.5">
                        <MapPin className="w-3 h-3 text-[#FFF19A] shrink-0" />
                        <span className="truncate">Destino *</span>
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          required
                          autoComplete="off"
                          value={destino}
                          onChange={(e) => setDestino(e.target.value)}
                          placeholder="Hacia dónde vas"
                          className="w-full min-h-[38px] bg-[#202329] border border-white/15 focus:border-[#FFF19A] rounded-xl px-2.5 pr-7 text-xs text-white placeholder-[#9299A5] focus:outline-none transition-colors"
                        />
                        {destino && (
                          <button
                            type="button"
                            onClick={() => setDestino('')}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
                            title="Limpiar destino"
                            aria-label="Limpiar destino"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-[#FFF19A] mb-1 uppercase tracking-wider">
                    3 · ¿Qué transporte necesitás?
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTipoVehiculo('moto');
                        setViajeCompartido(false);
                      }}
                      title="Elegir Moto Taxi (sin Viaje Compartido)"
                      className={`min-h-[40px] px-2 rounded-xl border-2 text-center transition-all flex items-center justify-center gap-1.5 font-extrabold text-xs cursor-pointer ${
                        tipoVehiculo === 'moto'
                          ? 'bg-[#FFF19A] border-white text-[#101114] shadow-[0_2px_0_#0A0B0D]'
                          : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                      }`}
                    >
                      <Bike className="w-4 h-4 shrink-0" />
                      <span>Moto Taxi</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTipoVehiculo('auto')}
                      title="Elegir Auto Taxi"
                      className={`min-h-[40px] px-2 rounded-xl border-2 text-center transition-all flex items-center justify-center gap-1.5 font-extrabold text-xs cursor-pointer ${
                        tipoVehiculo === 'auto'
                          ? 'bg-[#B7F36B] border-white text-[#101114] shadow-[0_2px_0_#0A0B0D]'
                          : 'bg-[#101114] border-white/15 text-[#9299A5] hover:text-white'
                      }`}
                    >
                      <Car className="w-4 h-4 shrink-0" />
                      <span>Auto Taxi</span>
                    </button>
                  </div>
                </div>

                {/* Opción: Publicar en Viaje Compartido (Solo disponible al elegir Auto Taxi y existir prestadores Auto Taxi activos) */}
                {tipoVehiculo === 'auto' && (
                  <div
                    className={`px-2.5 py-2 rounded-xl border-2 transition-all space-y-1.5 ${
                      liveAllActiveAutoCount === 0
                        ? isPasajeroRole
                          ? 'bg-[#101114] border-amber-400 uppa-viaje-compartido-sin-auto-titilando'
                          : 'bg-[#101114]/80 border-white/15 opacity-80'
                        : viajeCompartido
                        ? isPasajeroRole
                          ? 'bg-green-500/10 border-green-400 shadow-[0_0_16px_rgba(74,222,128,0.28)]'
                          : 'bg-[#101114] border-[#B7F36B] shadow-[0_0_14px_rgba(183,243,107,0.16)]'
                        : isPasajeroRole
                        ? 'bg-[#101114] border-orange-400/75 shadow-[0_0_12px_rgba(249,115,22,0.18)] hover:border-orange-300'
                        : 'bg-[#101114] border-white/15 hover:border-[#B7F36B]/40'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={liveAllActiveAutoCount === 0}
                      onClick={() => {
                        if (liveAllActiveAutoCount === 0) return;
                        setViajeCompartido((prev) => !prev);
                      }}
                      title={
                        liveAllActiveAutoCount === 0
                          ? 'Se requiere al menos 1 prestador de Auto Taxi activo para habilitar Viaje Compartido'
                          : 'Publicar o no este pedido como Viaje Compartido para repartir gastos con un Viajante'
                      }
                      className={`w-full flex items-center justify-between gap-2 text-left ${
                        liveAllActiveAutoCount === 0 ? 'cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                            liveAllActiveAutoCount === 0
                              ? 'bg-[#202329] text-amber-300 border border-amber-400/40'
                              : viajeCompartido
                              ? isPasajeroRole
                                ? 'bg-green-400 text-[#101114]'
                                : 'bg-[#B7F36B] text-[#101114]'
                              : isPasajeroRole
                              ? 'bg-orange-500/20 text-orange-400 border border-orange-400/50'
                              : 'bg-[#202329] text-[#B7F36B] border border-white/10'
                          }`}
                        >
                          {liveAllActiveAutoCount === 0 ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Users className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-black text-white">Viaje Compartido</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase ${
                                liveAllActiveAutoCount === 0
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-400/40'
                                  : viajeCompartido
                                  ? isPasajeroRole
                                    ? 'bg-green-400 text-[#101114]'
                                    : 'bg-[#B7F36B] text-[#101114]'
                                  : isPasajeroRole
                                  ? 'bg-orange-500/20 text-orange-300 border border-orange-400/40'
                                  : 'bg-[#202329] text-[#9299A5] border border-white/10'
                              }`}
                            >
                              {liveAllActiveAutoCount === 0
                                ? 'Requiere Auto activo'
                                : viajeCompartido
                                ? 'Publicado'
                                : 'Opcional'}
                            </span>
                          </div>
                          <p
                            className={`text-[10px] leading-tight mt-0.5 line-clamp-1 ${
                              liveAllActiveAutoCount === 0 && isPasajeroRole
                                ? 'font-bold uppa-texto-sin-auto-titilando'
                                : 'text-[#9299A5]'
                            }`}
                          >
                            {liveAllActiveAutoCount === 0
                              ? 'Se habilita al haber Auto Taxi activo.'
                              : viajeCompartido
                              ? 'Visible para Viajantes para repartir gastos.'
                              : 'Activá para compartir el Auto Taxi con un Viajante.'}
                          </p>
                        </div>
                      </div>
                      <div
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                          liveAllActiveAutoCount === 0
                            ? 'bg-[#202329] border border-white/10 justify-start opacity-50'
                            : viajeCompartido
                            ? isPasajeroRole
                              ? 'bg-green-400 justify-end'
                              : 'bg-[#B7F36B] justify-end'
                            : isPasajeroRole
                            ? 'bg-[#202329] border border-orange-400/60 justify-start'
                            : 'bg-[#202329] border border-white/15 justify-start'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full bg-[#101114] shadow" />
                      </div>
                    </button>

                    {viajeCompartido && liveAllActiveAutoCount > 0 && backgroundMatchInfo && (
                      <div className="p-1.5 rounded-lg bg-[#B7F36B]/15 border border-[#B7F36B]/60 flex items-start gap-1.5 text-[10px] animate-in fade-in">
                        <Sparkles className="w-3.5 h-3.5 text-[#B7F36B] shrink-0 mt-0.5 animate-pulse" />
                        <div className="min-w-0">
                          <div className="font-black text-[#B7F36B] truncate">
                            ¡Compatibilidad {backgroundMatchInfo.match.score}% · {backgroundMatchInfo.vp.viajanteNombre}!
                          </div>
                          <p className="text-[9.5px] text-white/85 leading-tight">
                            {backgroundMatchInfo.vp.diaSemana} {backgroundMatchInfo.vp.fecha} ({backgroundMatchInfo.vp.hora} hs)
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
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>2 · Datos de Seguridad</span>
                    </span>
                    <span className="text-[9.5px] text-[#9299A5] truncate">
                      DNI privado al aceptar
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10.5px] font-semibold text-white mb-0.5 truncate">
                        Nombre completo *
                      </label>
                      <input
                        type="text"
                        required
                        value={nombre}
                        onChange={(e) => setNombre(e.target.value)}
                        placeholder="Laura Gómez"
                        className="w-full min-h-[38px] bg-[#202329] border border-white/15 rounded-xl px-2.5 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                      />
                    </div>

                    <div>
                      <label className="block text-[10.5px] font-semibold text-white mb-0.5 truncate">
                        DNI *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={10}
                        value={dni}
                        onChange={(e) => setDni(normalizeDni(e.target.value))}
                        placeholder="38456789"
                        className="w-full min-h-[38px] bg-[#202329] border border-white/15 rounded-xl px-2.5 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10.5px] font-semibold text-white mb-0.5 truncate">
                        WhatsApp / Teléfono
                      </label>
                      <input
                        type="tel"
                        value={telefono}
                        onChange={(e) => setTelefono(e.target.value)}
                        placeholder="3489 123456"
                        title="Para recibir al chofer"
                        className="w-full min-h-[38px] bg-[#202329] border border-white/15 rounded-xl px-2.5 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] font-mono"
                      />
                    </div>

                    <div>
                      <label
                        className="text-[10.5px] font-semibold text-white mb-0.5 flex items-center gap-1 truncate"
                        title="Opcional: contacto para activar el botón rojo SOS del panel"
                      >
                        <ShieldAlert className="w-3 h-3 text-red-400 shrink-0" />
                        <span className="truncate">SOS Emergencia (opc.)</span>
                      </label>
                      <input
                        type="tel"
                        value={sosTelefono}
                        onChange={(e) => setSosTelefono(e.target.value)}
                        placeholder="3489 654321"
                        title="Opcional: si lo completás, el botón rojo SOS abrirá WhatsApp directo a este contacto"
                        className="w-full min-h-[38px] bg-[#202329] border border-red-500/40 rounded-xl px-2.5 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-red-400 font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="px-2.5 py-1.5 rounded-xl bg-[#101114] border border-[#FFF19A]/35 text-[10px] text-[#9299A5] flex items-center gap-2 leading-tight">
                  <Clock className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
                  <span>
                    <strong className="text-[#FFF19A]">Privacidad &amp; 12 min:</strong> Tu DNI, GPS y código solo son visibles al aceptar el viaje.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Pinned Footer — siempre visible en desktop, tablet y mobile */}
          <div className="px-3 py-2 sm:px-4 sm:py-3 border-t border-white/10 bg-[#101114] space-y-1.5 shrink-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {errorMsg && (
              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] leading-snug flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-2 rounded-xl bg-[#B7F36B]/15 border border-[#B7F36B]/50 text-[#B7F36B] text-[11px] leading-snug flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#B7F36B] shrink-0 mt-0.5" />
                <span className="font-semibold">{successMsg}</span>
              </div>
            )}

            <div
              className={`px-2.5 py-1.5 rounded-xl border transition-all ${
                aceptaPoliticas
                  ? 'bg-[#202329] border-[#FFF19A]'
                  : 'bg-[#202329]/70 border-white/15 hover:border-[#FFF19A]/40'
              }`}
            >
              <label className="flex items-center gap-2.5 cursor-pointer select-none min-h-[30px]">
                <input
                  type="checkbox"
                  checked={aceptaPoliticas}
                  onChange={(e) => {
                    setAceptaPoliticas(e.target.checked);
                    if (e.target.checked && errorMsg.includes('Política')) {
                      setErrorMsg('');
                    }
                  }}
                  className="w-4 h-4 shrink-0 rounded border-white/20 accent-[#FFF19A] cursor-pointer"
                />
                <div className="text-[11px] sm:text-xs text-[#9299A5] leading-tight min-w-0 flex-1">
                  <span className="text-white">He leído y acepto la </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsPoliticasOpen(true);
                    }}
                    title="Leer Política y Descargo"
                    className="font-bold text-[#FFF19A] hover:underline underline-offset-2 transition-colors cursor-pointer inline-flex items-center gap-1"
                  >
                    <ShieldAlert className="w-3 h-3 text-[#FFF19A] inline shrink-0" />
                    <span>Política &amp; Descargo</span>
                  </button>
                </div>
              </label>
            </div>

            <button
              type="submit"
              disabled={
                isLoading ||
                !!successMsg ||
                !aceptaPoliticas ||
                !origen.trim() ||
                !destino.trim() ||
                nombre.trim().length < 2 ||
                !isValidDni(dni)
              }
              title="Emitir pedido de viaje"
              className={`w-full min-h-[44px] px-3.5 py-2 font-extrabold text-[11px] sm:text-xs uppercase tracking-wide rounded-xl flex items-center justify-center gap-2 text-center transition-all ${
                !aceptaPoliticas ||
                !origen.trim() ||
                !destino.trim() ||
                nombre.trim().length < 2 ||
                !isValidDni(dni) ||
                isLoading
                  ? 'bg-[#202329] text-[#9299A5] border border-white/15 cursor-not-allowed opacity-70'
                  : 'uppa-cta-yellow cursor-pointer'
              }`}
            >
              <Send className="w-4 h-4 shrink-0" />
              <span className="leading-snug">
                {isLoading
                  ? 'Emitiendo aviso a los choferes...'
                  : 'Emitir Pedido de Transporte Alternativo'}
              </span>
            </button>

            {!aceptaPoliticas && !errorMsg && !successMsg && (
              <p className="text-[10px] text-[#FFF19A] text-center flex items-center justify-center gap-1 font-medium leading-tight">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>Debés aceptar la &quot;Política &amp; Descargo&quot; para emitir el pedido.</span>
              </p>
            )}
          </div>
        </form>
      </div>

      <PoliticasTransporteModal
        isOpen={isPoliticasOpen}
        onClose={() => setIsPoliticasOpen(false)}
        onAccept={() => {
          setAceptaPoliticas(true);
          if (errorMsg.includes('Política')) {
            setErrorMsg('');
          }
        }}
      />
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
