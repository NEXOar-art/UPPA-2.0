import React, { useState, useEffect } from 'react';
import { getTimerState } from '../../services/driverActivationService';
import {
  Power,
  Clock,
  KeyRound,
  RotateCw,
  Bike,
  Car,
  Package,
  Truck,
} from 'lucide-react';
import { PrestadorServiceType } from '../../types';

interface DriverConnectionBarProps {
  isOnline: boolean;
  onToggleOnline: () => void;
  driverName: string;
  vehicleType: 'auto' | 'moto';
  serviceType?: PrestadorServiceType;
  endsAt?: number;
  activationCode?: string;
  disponibilidad?: 'desocupado' | 'ocupado' | 'en_pausa';
  hasUnvalidatedRide?: boolean;
  hasActiveRide?: boolean;
  onToggleDisponibilidad?: () => void;
  onOpenRenewModal?: () => void;
}

export const DriverConnectionBar: React.FC<DriverConnectionBarProps> = ({
  isOnline,
  onToggleOnline,
  driverName,
  vehicleType,
  serviceType,
  endsAt = 0,
  activationCode,
  disponibilidad = 'desocupado',
  hasUnvalidatedRide = false,
  hasActiveRide = false,
  onToggleDisponibilidad,
  onOpenRenewModal,
}) => {
  const [timerDisplay, setTimerDisplay] = useState(() => getTimerState(endsAt));

  useEffect(() => {
    const update = () => {
      setTimerDisplay(getTimerState(endsAt));
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [endsAt]);

  const resolvedService: PrestadorServiceType = serviceType || vehicleType;
  const isDirectWhatsappService = resolvedService === 'delivery' || resolvedService === 'flete';
  const isLowTime = timerDisplay.totalSeconds < 1800 && !timerDisplay.isExpired;
  const isLockedByRide = !isDirectWhatsappService && (hasUnvalidatedRide || hasActiveRide);
  const isPaused = !isOnline || disponibilidad === 'en_pausa';

  return (
    <div
      className={`w-full border-b px-2 sm:px-3 py-1 flex items-center justify-between gap-1.5 text-[11px] transition-all z-20 shrink-0 ${
        timerDisplay.isExpired
          ? 'bg-rose-950 border-rose-500/60 text-rose-200'
          : !isPaused
          ? 'bg-[#202329] border-[#B7F36B]/45 text-white'
          : 'bg-[#101114] border-white/15 text-[#9299A5]'
      }`}
    >
      {/* Bloque izquierdo: Conductor en Línea + Identidad compacta en desktop */}
      <div className="flex items-center gap-1.5 min-w-0">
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
              ? isDirectWhatsappService
                ? 'Servicio en línea (WhatsApp directo) · Tocá para pasar a EN PAUSA'
                : 'Conductor en línea · Tocá para pasar a EN PAUSA (visible en toda la app)'
              : isDirectWhatsappService
              ? 'Estás EN PAUSA · Tocá para activar DISPONIBLE (WhatsApp directo)'
              : 'Estás EN PAUSA · Tocá para activar CONDUCTOR EN LÍNEA (DISPONIBLE)'
          }
          className={`relative min-h-[32px] flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg font-black text-[10.5px] sm:text-[11px] transition-all border whitespace-nowrap shrink-0 ${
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
            <span className="relative flex h-1.5 w-1.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#101114] opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#101114]" />
            </span>
          )}
          <Power className="w-3 h-3 shrink-0" />
          <span className="sm:hidden">
            {timerDisplay.isExpired
              ? 'EXPIRADO'
              : !isPaused
              ? 'EN LÍNEA'
              : 'EN PAUSA'}
          </span>
          <span className="hidden sm:inline">
            {timerDisplay.isExpired
              ? 'TIEMPO EXPIRADO'
              : !isPaused
              ? resolvedService === 'delivery'
                ? 'DELIVERY EN LÍNEA'
                : resolvedService === 'flete'
                ? 'FLETE EN LÍNEA'
                : 'CONDUCTOR EN LÍNEA'
              : 'EN PAUSA · ACTIVAR'}
          </span>
        </button>

        <div className="hidden md:flex items-center gap-1 text-[#9299A5] min-w-0">
          {resolvedService === 'delivery' ? (
            <Package className="w-3.5 h-3.5 text-[#B7F36B] shrink-0" />
          ) : resolvedService === 'flete' ? (
            <Truck className="w-3.5 h-3.5 text-sky-300 shrink-0" />
          ) : resolvedService === 'moto' ? (
            <Bike className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
          ) : (
            <Car className="w-3.5 h-3.5 text-[#B7F36B] shrink-0" />
          )}
          <span className="font-bold text-white text-[11px] truncate max-w-[110px]">
            {driverName}
          </span>
        </div>
      </div>

      {/* Bloque central: Estado Disponible / Ocupado / En Pausa */}
      {onToggleDisponibilidad && (
        <button
          type="button"
          disabled={isLockedByRide}
          onClick={onToggleDisponibilidad}
          className={`min-h-[32px] flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg font-black text-[10.5px] sm:text-[11px] transition-all border whitespace-nowrap shrink-0 ${
            isLockedByRide
              ? 'bg-[#FFF19A]/75 text-[#101114] border-[#FFF19A]/75 cursor-not-allowed opacity-90'
              : disponibilidad === 'ocupado'
              ? 'bg-[#FFF19A] text-[#101114] border-[#FFF19A] active:scale-95 cursor-pointer'
              : isPaused
              ? 'bg-[#2A2E37] text-white border-white/30 hover:border-[#B7F36B] active:scale-95 cursor-pointer'
              : 'bg-[#101114] hover:bg-white/5 border-[#B7F36B]/75 text-[#B7F36B] active:scale-95 cursor-pointer'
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
              <span className="w-1.5 h-1.5 rounded-full bg-[#101114] animate-pulse shrink-0" />
              <span className="sm:hidden">OCUPADO</span>
              <span className="hidden sm:inline">Estado: OCUPADO (Código)</span>
            </>
          ) : hasActiveRide ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-[#101114] animate-pulse shrink-0" />
              <span className="sm:hidden">EN VIAJE</span>
              <span className="hidden sm:inline">Estado: OCUPADO (En viaje)</span>
            </>
          ) : disponibilidad === 'ocupado' ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-[#101114] animate-pulse shrink-0" />
              <span className="sm:hidden">OCUPADO</span>
              <span className="hidden sm:inline">Estado: OCUPADO</span>
            </>
          ) : isPaused ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-[#9299A5] shrink-0" />
              <span className="sm:hidden">PAUSA</span>
              <span className="hidden sm:inline">Estado: EN PAUSA</span>
            </>
          ) : (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-[#B7F36B] shrink-0" />
              <span className="sm:hidden">DISPONIBLE</span>
              <span className="hidden sm:inline">Estado: DISPONIBLE</span>
            </>
          )}
        </button>
      )}

      {/* Bloque derecho: Tiempo Pagado compacto (+ Código en pantallas amplias / Renovar si expiró) */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          className={`min-h-[32px] flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-lg border font-mono font-bold tracking-tight ${
            timerDisplay.isExpired
              ? 'bg-rose-950 border-rose-500 text-rose-200'
              : isLowTime
              ? 'bg-[#101114] border-[#FFF19A] text-[#FFF19A]'
              : 'bg-[#101114] border-[#B7F36B]/50 text-[#B7F36B]'
          }`}
          title="Temporizador de servicio pagado en vivo"
        >
          <Clock className="w-3 h-3 shrink-0" />
          <div className="flex flex-col text-left leading-none">
            <span className="text-[8px] uppercase text-[#9299A5] font-sans tracking-tight">
              {timerDisplay.isExpired ? 'Finalizado' : 'Tiempo Pagado'}
            </span>
            <span className="text-[11px] sm:text-xs font-black tabular-nums">
              {timerDisplay.formatted}
            </span>
          </div>
        </div>

        {activationCode && (
          <div
            className="hidden lg:flex min-h-[32px] items-center gap-1 px-2 py-0.5 rounded-lg bg-[#101114] border border-white/15 text-[#FFF19A] font-mono text-[10.5px]"
            title="Código de habilitación activo"
          >
            <KeyRound className="w-3 h-3 shrink-0" />
            <span className="font-bold">{activationCode}</span>
          </div>
        )}

        {onOpenRenewModal && timerDisplay.isExpired && (
          <button
            type="button"
            onClick={onOpenRenewModal}
            className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#101114] hover:bg-white/5 text-[#FFF19A] border border-[#FFF19A]/45 font-black text-[10.5px] flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
            title="Renovar turno o extender horas como prestador"
          >
            <RotateCw className="w-3 h-3 shrink-0" />
            <span className="hidden sm:inline">Renovar</span>
          </button>
        )}
      </div>
    </div>
  );
};
