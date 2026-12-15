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
        `¡Alerta de transporte enviada! Todos los choferes habilitados de ${
          tipoVehiculo === 'moto' ? 'Moto Taxi' : 'Auto Taxi'
        } han recibido tu mensaje en tiempo real${
          effectiveViajeCompartido
            ? ' y fue publicado para usuarios Viajante para compartir gastos'
            : ''
        }.`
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
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-2.5 sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="uppa-pedir-transporte-title"
        className="w-full max-w-lg bg-[#202329] border-2 border-white/20 rounded-2xl sm:rounded-3xl text-white shadow-[0_8px_0_rgba(0,0,0,0.65)] relative overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88dvh]"
      >
        <div className="h-1.5 bg-[#FFF19A] w-full shrink-0" />

        {/* Header */}
        <div className="px-3.5 pt-3 pb-2.5 sm:px-5 sm:pt-4 sm:pb-3 border-b border-white/10 bg-[#101114] shrink-0">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-[#202329] border border-[#FFF19A]/50 flex items-center justify-center text-[#FFF19A] shrink-0 mt-0.5">
                <Zap className="w-4 h-4 fill-[#FFF19A]" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="uppa-pedir-transporte-title"
                  className="text-sm sm:text-base font-extrabold text-white font-display leading-snug"
                >
                  Pedir Transporte Alternativo
                </h2>
                <p className="text-[10.5px] sm:text-[11px] text-[#9299A5] leading-snug mt-0.5">
                  Privacidad protegida: solo el chofer que acepte verá tu GPS y WhatsApp
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#202329] hover:bg-white/10 border border-white/15 text-[#9299A5] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center flex-wrap gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setIsPoliticasOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold text-[#101114] bg-[#FFF19A] hover:brightness-105 border border-white transition-all cursor-pointer active:scale-95"
              title="Políticas y Descargo"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[#101114] shrink-0" />
              <span>Políticas &amp; Descargo</span>
            </button>
            <RankingPrestadoresDropdown
              useFixedOverlay
              triggerLabel="Ver ranking de prestadores"
              onOpenTaxiTab={() => {
                onClose();
                if (onOpenTaxiTab) onOpenTaxiTab();
              }}
              triggerButtonClassName="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold text-[#FFF19A] bg-[#202329] hover:bg-[#FFF19A] hover:text-[#101114] border border-[#FFF19A]/50 transition-all cursor-pointer active:scale-95"
            />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 sm:px-5 sm:py-4 space-y-3">
            <div className="p-2.5 sm:p-3 rounded-2xl bg-[#101114] border border-[#FFF19A]/35 text-xs flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-[#FFF19A] shrink-0 mt-0.5" />
              <div className="space-y-0.5 leading-relaxed min-w-0 flex-1">
                <span className="font-bold text-[#FFF19A]">Privacidad de Identidad &amp; Temporizador de 12 min:</span>
                <p className="text-[11px] text-[#9299A5]">
                  Tu solicitud dura <strong className="text-white">12 minutos</strong>. Tu <strong className="text-white">DNI, GPS y código</strong> quedan ocultos al público y solo son visibles para el prestador (y Viajante en viajes compartidos) cuando aceptan el viaje.
                </p>
              </div>
            </div>

            {liveAvailableProviders.length > 0 && (
              <div className="p-2.5 rounded-2xl bg-[#B7F36B]/10 border border-[#B7F36B]/45 flex items-center justify-between gap-2 text-[11px] flex-wrap">
                <span className="font-bold text-[#B7F36B] flex items-center gap-1.5 min-w-0 flex-1">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span className="leading-snug">
                    {liveAutoProvidersCount + liveMotoProvidersCount} prestador(es) de viaje disponibles ahora ({liveAutoProvidersCount} Auto · {liveMotoProvidersCount} Moto Taxi)
                    {liveMotoDeliveryCount > 0 || liveFleteCount > 0
                      ? ` · ${liveMotoDeliveryCount} Delivery · ${liveFleteCount} Flete (WhatsApp en Disponibilidad de Servicios)`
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
                    className="px-2 py-1 rounded-lg bg-[#101114] border border-[#B7F36B]/50 text-[#B7F36B] hover:bg-[#B7F36B] hover:text-[#101114] font-black text-[9.5px] shrink-0 cursor-pointer transition-colors"
                  >
                    Ver Delivery / Flete
                  </button>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-[#101114] text-[#FFF19A] font-black text-[9.5px] shrink-0">
                    Listos
                  </span>
                )}
              </div>
            )}

          <div>
            <label className="block text-[11px] font-bold text-white mb-1.5 uppercase tracking-wider">
              ¿Qué transporte necesitás?
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTipoVehiculo('moto');
                  setViajeCompartido(false);
                }}
                title="Elegir Moto Taxi (sin Viaje Compartido)"
                className={`min-h-[48px] p-3 rounded-2xl border-2 text-center transition-all flex items-center justify-center gap-2 font-extrabold text-xs cursor-pointer ${
                  tipoVehiculo === 'moto'
                    ? 'bg-[#FFF19A] border-white text-[#101114] shadow-[0_3px_0_#0A0B0D]'
                    : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white'
                }`}
              >
                <Bike className="w-4 h-4" />
                <span>Moto Taxi</span>
              </button>

              <button
                type="button"
                onClick={() => setTipoVehiculo('auto')}
                title="Elegir Auto Taxi"
                className={`min-h-[48px] p-3 rounded-2xl border-2 text-center transition-all flex items-center justify-center gap-2 font-extrabold text-xs cursor-pointer ${
                  tipoVehiculo === 'auto'
                    ? 'bg-[#B7F36B] border-white text-[#101114] shadow-[0_3px_0_#0A0B0D]'
                    : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white'
                }`}
              >
                <Car className="w-4 h-4" />
                <span>Auto Taxi</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#B7F36B]" />
                  <span>¿Dónde estás? (Origen)</span>
                </label>
                {origen && (
                  <button
                    type="button"
                    onClick={() => setOrigen('')}
                    className="text-[10px] text-[#9299A5] hover:text-[#FFF19A] transition-colors cursor-pointer"
                    title="Limpiar origen"
                  >
                    Borrar texto
                  </button>
                )}
              </div>
              <input
                type="text"
                required
                autoComplete="off"
                value={origen}
                onChange={(e) => setOrigen(e.target.value)}
                placeholder="Escribí dónde te encontrás (ej: Justo Vigalondo 1419, Plaza Costa...)"
                className="w-full min-h-[44px] bg-[#101114] border border-white/15 focus:border-[#FFF19A] rounded-xl px-3 py-2.5 text-xs text-white placeholder-[#9299A5] focus:outline-none transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#FFF19A]" />
                  <span>¿Hacia dónde vas? (Destino)</span>
                </label>
                {destino && (
                  <button
                    type="button"
                    onClick={() => setDestino('')}
                    className="text-[10px] text-[#9299A5] hover:text-[#FFF19A] transition-colors cursor-pointer"
                    title="Limpiar destino"
                  >
                    Borrar texto
                  </button>
                )}
              </div>
              <input
                type="text"
                required
                autoComplete="off"
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
                placeholder="Escribí hacia dónde vas (ej: McDonald's Panamericana Km 72.5...)"
                className="w-full min-h-[44px] bg-[#101114] border border-white/15 focus:border-[#FFF19A] rounded-xl px-3 py-2.5 text-xs text-white placeholder-[#9299A5] focus:outline-none transition-colors"
              />
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-[#101114] border border-white/15 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-black text-[#B7F36B] uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Datos Personales (Seguridad)</span>
              </span>
              <span className="text-[10px] text-[#9299A5]">
                DNI visible solo al aceptar el viaje
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-white mb-1">
                  Nombre completo *
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej: Laura Gómez"
                  className="w-full min-h-[42px] bg-[#202329] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-white mb-1">
                  DNI *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={10}
                  value={dni}
                  onChange={(e) => setDni(normalizeDni(e.target.value))}
                  placeholder="Ej: 38456789"
                  className="w-full min-h-[42px] bg-[#202329] border border-white/15 rounded-xl px-3 py-2 text-xs text-white font-mono placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-white mb-1">
                WhatsApp o Teléfono (Para recibir al chofer)
              </label>
              <input
                type="tel"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="Ej: 3489 123456"
                className="w-full min-h-[42px] bg-[#202329] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-[#FFF19A] font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-white mb-1 flex items-center gap-1.5 flex-wrap">
                <span>Número SOS de Emergencia</span>
                <span className="text-[10px] font-bold text-[#9299A5]">
                  (Opcional · Amigo, pariente, etc.)
                </span>
              </label>
              <input
                type="tel"
                value={sosTelefono}
                onChange={(e) => setSosTelefono(e.target.value)}
                placeholder="Ej: 3489 654321 (dejar vacío si no querés activar SOS)"
                className="w-full min-h-[42px] bg-[#202329] border border-red-500/35 rounded-xl px-3 py-2 text-xs text-white placeholder-[#9299A5] focus:outline-none focus:border-red-400 font-mono"
              />
              <p className="text-[10px] text-[#9299A5] mt-1">
                Opcional: si lo completás, el botón rojo SOS del panel abrirá WhatsApp directo a ese contacto ante cualquier problema.
              </p>
            </div>
          </div>

          {/* Opción: Publicar en Viaje Compartido (Solo disponible al elegir Auto Taxi y existir prestadores Auto Taxi activos) */}
          {tipoVehiculo === 'auto' && (
            <div
              className={`p-3 rounded-2xl border-2 transition-all space-y-2 ${
                liveAllActiveAutoCount === 0
                  ? 'bg-[#101114]/80 border-white/15 opacity-80'
                  : viajeCompartido
                  ? isPasajeroRole
                    ? 'bg-green-500/10 border-green-400 shadow-[0_0_20px_rgba(74,222,128,0.32)]'
                    : 'bg-[#101114] border-[#B7F36B] shadow-[0_0_18px_rgba(183,243,107,0.18)]'
                  : isPasajeroRole
                  ? 'bg-[#101114] border-orange-500 uppa-viaje-compartido-naranja-titilando hover:border-orange-400'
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
                className={`w-full flex items-center justify-between gap-3 text-left ${
                  liveAllActiveAutoCount === 0 ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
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
                      <Lock className="w-4 h-4" />
                    ) : (
                      <Users className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-black text-white">Viaje Compartido</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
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
                          ? 'Requiere Auto Taxi activo'
                          : viajeCompartido
                          ? 'Publicado para Viajantes'
                          : 'Privado (Opcional)'}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#9299A5] leading-snug mt-0.5">
                      {liveAllActiveAutoCount === 0
                        ? 'No hay prestadores con Auto Taxi activos en este momento. Cuando exista al menos un Auto Taxi activo podrás compartir el viaje con un Viajante.'
                        : viajeCompartido
                        ? 'Visible solo para usuarios con rol Viajante para repartir gastos. Tu código de seguridad sigue siendo privado para el chofer.'
                        : 'Activá si querés compartir el Auto Taxi con un Viajante para dividir gastos del vehículo.'}
                    </p>
                  </div>
                </div>
                <div
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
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
                  <span className="w-5 h-5 rounded-full bg-[#101114] shadow" />
                </div>
              </button>

              {viajeCompartido && liveAllActiveAutoCount > 0 && backgroundMatchInfo && (
                <div className="p-2.5 rounded-xl bg-[#B7F36B]/15 border border-[#B7F36B]/60 flex items-start gap-2 text-[11px] animate-in fade-in">
                  <Sparkles className="w-4 h-4 text-[#B7F36B] shrink-0 mt-0.5 animate-pulse" />
                  <div className="min-w-0">
                    <div className="font-black text-[#B7F36B] flex items-center gap-1.5 flex-wrap">
                      <span>¡Compatibilidad {backgroundMatchInfo.match.score}% con Viajante!</span>
                      <span className="text-white font-semibold">
                        {backgroundMatchInfo.vp.viajanteNombre}
                      </span>
                    </div>
                    <p className="text-[10px] text-white/85 mt-0.5">
                      Viaje programado {backgroundMatchInfo.vp.diaSemana} {backgroundMatchInfo.vp.fecha} ({backgroundMatchInfo.vp.hora} hs) · Al emitir, se activará el testigo con alarma en el panel del Viajante.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div
            className={`p-3 rounded-2xl border transition-all ${
              aceptaPoliticas
                ? 'bg-[#101114] border-[#FFF19A]'
                : 'bg-[#101114] border-white/15 hover:border-[#FFF19A]/40'
            }`}
          >
            <label className="flex items-start gap-2.5 sm:gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={aceptaPoliticas}
                onChange={(e) => {
                  setAceptaPoliticas(e.target.checked);
                  if (e.target.checked && errorMsg.includes('Política')) {
                    setErrorMsg('');
                  }
                }}
                className="mt-0.5 w-4 h-4 shrink-0 rounded border-white/20 accent-[#FFF19A] cursor-pointer"
              />
              <div className="text-xs text-[#9299A5] leading-snug min-w-0 flex-1">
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
                  <ShieldAlert className="w-3.5 h-3.5 text-[#FFF19A] inline shrink-0" />
                  <span>Política &amp; Descargo</span>
                </button>
                <span className="text-[#9299A5] block text-[11px] mt-0.5">
                  Obligatorio para emitir la solicitud a los prestadores habilitados.
                </span>
              </div>
            </label>
          </div>
          </div>

          {/* Pinned Footer — siempre visible en desktop y mobile */}
          <div className="px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3.5 border-t border-white/10 bg-[#101114] space-y-2 shrink-0">
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] leading-snug flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-2.5 rounded-xl bg-[#B7F36B]/15 border border-[#B7F36B]/50 text-[#B7F36B] text-[11px] leading-snug flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#B7F36B] shrink-0 mt-0.5" />
                <span className="font-semibold">{successMsg}</span>
              </div>
            )}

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
              className={`w-full min-h-[46px] px-3.5 sm:px-4 py-2.5 font-extrabold text-[11px] sm:text-xs uppercase tracking-wide rounded-xl sm:rounded-2xl flex items-center justify-center gap-2 text-center transition-all ${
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
              <p className="text-[10.5px] text-[#FFF19A] text-center flex items-center justify-center gap-1.5 font-medium leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Debés aceptar la &quot;Política &amp; Descargo&quot; para poder emitir el pedido.</span>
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
