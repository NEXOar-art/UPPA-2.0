import React, { useState, useEffect } from 'react';
import { UserLocation } from '../../utils/geolocation';
import { getTimerState } from '../../services/driverActivationService';
import {
  Power,
  Radio,
  Navigation,
  Clock,
  KeyRound,
  AlertTriangle,
  RotateCw,
  Bike,
  Car,
  Sparkles,
} from 'lucide-react';

interface DriverConnectionBarProps {
  isOnline: boolean;
  onToggleOnline: () => void;
  location: UserLocation | null;
  driverName: string;
  vehicleType: 'auto' | 'moto';
  endsAt?: number;
  activationCode?: string;
  disponibilidad?: 'desocupado' | 'ocupado' | 'en_pausa';
  hasUnvalidatedRide?: boolean;
  hasActiveRide?: boolean;
  onToggleDisponibilidad?: () => void;
  onCenterMap: () => void;
  onOpenRenewModal?: () => void;
}

export const DriverConnectionBar: React.FC<DriverConnectionBarProps> = ({
  isOnline,
  onToggleOnline,
  location,
  driverName,
  vehicleType,
  endsAt = 0,
  activationCode,
  disponibilidad = 'desocupado',
  hasUnvalidatedRide = false,
  hasActiveRide = false,
  onToggleDisponibilidad,
  onCenterMap,
  onOpenRenewModal,
}) => {
  const [timerDisplay, setTimerDisplay] = useState(() => getTimerState(endsAt));

  useEffect(() => {
    // Tick every 1 second for live countdown
    const update = () => {
      setTimerDisplay(getTimerState(endsAt));
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [endsAt]);

  const isLowTime = timerDisplay.totalSeconds < 1800 && !timerDisplay.isExpired;
  const isLockedByRide = hasUnvalidatedRide || hasActiveRide;
  const isPaused = !isOnline || disponibilidad === 'en_pausa';

  return (
    <div
      className={`w-full border-b-2 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs transition-all z-20 ${
        timerDisplay.isExpired
          ? 'bg-rose-950 border-rose-500/60 text-rose-200'
          : !isPaused
          ? 'bg-[#202329] border-[#B7F36B]/50 text-white'
          : 'bg-[#101114] border-white/15 text-[#9299A5]'
      }`}
    >
      {/* Driver Online/Pause toggle */}
      <div className="flex items-center gap-2.5 flex-wrap">
        <button
          type="button"
          disabled={isLockedByRide}
          onClick={onToggleOnline}
          title={
            timerDisplay.isExpired
              ? 'Tu turno abonado expiró. Renová para seguir en línea'
              : isLockedByRide
              ? 'Tenés un viaje activo en curso. Finalizalo primero (pasás automáticamente a DISPONIBLE) para poder pausar.'
              : !isPaused
              ? 'Conductor en línea · Tocá para pasar a EN PAUSA (visible en toda la app)'
              : 'Estás EN PAUSA · Tocá para activar CONDUCTOR EN LÍNEA (DISPONIBLE)'
          }
          className={`relative min-h-[38px] flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-black text-xs transition-all border-2 ${
            timerDisplay.isExpired
              ? 'bg-rose-600 border-rose-400 text-white cursor-pointer'
              : isLockedByRide
              ? 'bg-[#202329] border-[#FFF19A]/45 text-[#FFF19A] opacity-75 cursor-not-allowed'
              : !isPaused
              ? 'bg-[#B7F36B] border-[#B7F36B] text-[#101114] uppa-driver-online-titilando active:scale-95 cursor-pointer'
              : 'bg-[#2A2E37] text-white hover:bg-white/10 border-white/30 active:scale-95 cursor-pointer'
          }`}
        >
          {!isPaused && !timerDisplay.isExpired && !isLockedByRide && (
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#101114] opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#101114]" />
            </span>
          )}
          <Power className="w-3.5 h-3.5" />
          <span>
            {timerDisplay.isExpired
              ? 'TIEMPO EXPIRADO'
              : !isPaused
              ? 'CONDUCTOR EN LÍNEA'
              : 'EN PAUSA · ACTIVAR'}
          </span>
        </button>

        {/* Driver identity & vehicle */}
        <div className="flex items-center gap-1.5 text-[#9299A5]">
          <span className="font-black text-white text-xs">{driverName}</span>
          <span>·</span>
          <span className="flex items-center gap-1 text-[11px] font-bold text-white">
            {vehicleType === 'moto' ? (
              <>
                <Bike className="w-3.5 h-3.5 text-[#FFF19A]" />
                <span>Moto Taxi</span>
              </>
            ) : (
              <>
                <Car className="w-3.5 h-3.5 text-[#B7F36B]" />
                <span>Auto Taxi</span>
              </>
            )}
          </span>
        </div>

        {/* Botón de Disponibilidad sincronizado con Taxis & Motos (Disponible / En Pausa / Ocupado) */}
        {onToggleDisponibilidad && (
          <button
            type="button"
            disabled={isLockedByRide}
            onClick={onToggleDisponibilidad}
            className={`min-h-[38px] flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-black text-xs transition-all border-2 ${
              isLockedByRide
                ? 'bg-[#FFF19A]/75 text-[#101114] border-[#FFF19A]/75 cursor-not-allowed opacity-90'
                : disponibilidad === 'ocupado'
                ? 'bg-[#FFF19A] text-[#101114] border-[#FFF19A] active:scale-95 cursor-pointer'
                : isPaused
                ? 'bg-[#2A2E37] text-white border-white/30 hover:border-[#B7F36B] active:scale-95 cursor-pointer'
                : 'bg-[#101114] hover:bg-white/5 border-[#B7F36B] text-[#B7F36B] active:scale-95 cursor-pointer'
            }`}
            title={
              hasUnvalidatedRide
                ? 'Estás OCUPADO. Validá el código del pasajero antes de finalizar'
                : hasActiveRide
                ? 'Estás OCUPADO realizando un viaje. Al finalizarlo pasás automáticamente a DISPONIBLE'
                : disponibilidad === 'ocupado'
                ? 'Estás en estado OCUPADO (sincronizado). Clic para pasar a DISPONIBLE'
                : isPaused
                ? 'Estás EN PAUSA (visible para todos). Clic para pasar a DISPONIBLE'
                : 'Estás en estado DISPONIBLE (sincronizado). Clic para pasar a OCUPADO'
            }
          >
            {hasUnvalidatedRide ? (
              <>
                <span className="w-2 h-2 rounded-full bg-[#101114] animate-pulse" />
                <span>Estado: OCUPADO (Validar código)</span>
              </>
            ) : hasActiveRide ? (
              <>
                <span className="w-2 h-2 rounded-full bg-[#101114] animate-pulse" />
                <span>Estado: OCUPADO (En viaje activo)</span>
              </>
            ) : disponibilidad === 'ocupado' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-[#101114] animate-pulse" />
                <span>Estado: OCUPADO · Pasar a Disponible</span>
              </>
            ) : isPaused ? (
              <>
                <span className="w-2 h-2 rounded-full bg-[#9299A5]" />
                <span>Estado: EN PAUSA · Reanudar</span>
              </>
            ) : (
              <>
                <span className="w-2 h-2 rounded-full bg-[#B7F36B]" />
                <span>Estado: DISPONIBLE</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Real-time Countdown Timer Badge */}
      <div className="flex items-center gap-2 flex-wrap">
        <div
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 font-mono font-bold text-xs tracking-wider ${
            timerDisplay.isExpired
              ? 'bg-rose-950 border-rose-500 text-rose-200'
              : isLowTime
              ? 'bg-[#101114] border-[#FFF19A] text-[#FFF19A]'
              : 'bg-[#101114] border-[#B7F36B]/50 text-[#B7F36B]'
          }`}
          title="Temporizador de servicio pagado en vivo"
        >
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <div className="flex flex-col text-left leading-none">
            <span className="text-[9px] uppercase text-[#9299A5] font-sans tracking-tight">
              {timerDisplay.isExpired ? 'Servicio Finalizado' : 'Tiempo Pagado'}
            </span>
            <span className="text-sm font-black">{timerDisplay.formatted}</span>
          </div>
        </div>

        {/* Activation Code Pill */}
        {activationCode && (
          <div
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#101114] border border-white/15 text-[#FFF19A] font-mono text-[11px]"
            title="Código de habilitación activo"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="font-bold">{activationCode}</span>
          </div>
        )}

        {/* Renew / Add hours button (solo habilitado cuando finaliza el temporizador activo) */}
        {onOpenRenewModal && timerDisplay.isExpired && (
          <button
            type="button"
            onClick={onOpenRenewModal}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#101114] hover:bg-white/5 text-[#FFF19A] border-2 border-[#FFF19A]/40 font-black text-[11px] flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
            title="Renovar turno o extender horas como prestador"
          >
            <RotateCw className="w-3 h-3" />
            <span className="hidden md:inline">Renovar</span>
          </button>
        )}

        {/* Center map button */}
        <button
          type="button"
          onClick={onCenterMap}
          title="Ver ubicación y centrar GPS en el mapa"
          className="min-h-[38px] px-3 py-1.5 bg-[#101114] hover:bg-white/5 border-2 border-white/15 text-white rounded-xl text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer"
        >
          <Navigation className="w-3 h-3 text-[#B7F36B]" />
          <span>Ver GPS</span>
        </button>
      </div>
    </div>
  );
};
