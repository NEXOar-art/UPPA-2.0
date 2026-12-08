import React, { useState } from 'react';
import {
  UserLocation,
  reverseGeocode,
  GPS_TARGET_ACCURACY_METERS,
} from '../../utils/geolocation';
import { captureMostPreciseGpsReading } from '../../utils/busSpeedEstimator';
import { Navigation, CheckCircle2, AlertCircle, RefreshCw, Smartphone, X } from 'lucide-react';
import { UserRole } from '../../types';

interface LocationPermissionModalProps {
  isOpen: boolean;
  userRole: UserRole;
  userName: string;
  onLocationGranted: (location: UserLocation) => void;
  onDismiss?: () => void;
}

export const LocationPermissionModal: React.FC<LocationPermissionModalProps> = ({
  isOpen,
  userRole,
  userName,
  onLocationGranted,
  onDismiss,
}) => {
  const [isDetecting, setIsDetecting] = useState(false);
  const [calibrationStatus, setCalibrationStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleRequestGPS = async () => {
    setIsDetecting(true);
    setCalibrationStatus('Buscando satélites GPS (±50m)...');
    setError(null);

    if (!('geolocation' in navigator)) {
      setIsDetecting(false);
      setCalibrationStatus(null);
      setError('Tu navegador o dispositivo no soporta geolocalización GPS.');
      return;
    }

    try {
      const fix = await captureMostPreciseGpsReading({
        fallbackLat: 0,
        fallbackLng: 0,
        fallbackAccuracy: 9999,
        maxDurationMs: 8500,
        targetSamples: 6,
        onProgress: ({ samplesCollected, bestAccuracyMeters, withinTacticalMargin }) => {
          setCalibrationStatus(
            withinTacticalMargin
              ? `🎯 Bloqueo táctico ±${bestAccuracyMeters}m (${samplesCollected}/6)`
              : `📡 Detectando GPS real (${samplesCollected}/6 · ±${bestAccuracyMeters}m)`
          );
        },
      });

      if (!fix.usedRealGps || (fix.lat === 0 && fix.lng === 0)) {
        setIsDetecting(false);
        setCalibrationStatus(null);
        if (fix.geoErrorCode === 1) {
          setError(
            'Permiso de ubicación denegado. Habilitá el GPS en los ajustes del navegador para ubicar tu teléfono con exactitud ±50m.'
          );
        } else if (fix.geoErrorCode === 2) {
          setError('No se pudo obtener la señal GPS. Verificá que el GPS del teléfono esté encendido.');
        } else {
          setError('Tiempo de espera agotado al buscar satélites GPS. Intentá nuevamente o usá referencia.');
        }
        return;
      }

      const address = await reverseGeocode(fix.lat, fix.lng);
      const location: UserLocation = {
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracyMeters || GPS_TARGET_ACCURACY_METERS,
        speed: fix.rawSpeedMps ?? 0,
        heading: fix.headingDeg ?? 0,
        address,
        timestamp: Date.now(),
        isSimulated: false,
      };

      setIsDetecting(false);
      setCalibrationStatus(null);
      onLocationGranted(location);
    } catch {
      setIsDetecting(false);
      setCalibrationStatus(null);
      setError('No se pudo calibrar el GPS. Verificá los permisos de ubicación.');
    }
  };

  const applyFallbackLocation = async () => {
    const defaultCoords =
      userRole === 'driver'
        ? { lat: -34.1950, lng: -58.9720, address: 'Barrio Malvinas, Campana (Punto de Partida)' }
        : { lat: -34.1683, lng: -58.9592, address: 'Plaza Eduardo Costa, Campana Centro' };

    const location: UserLocation = {
      lat: defaultCoords.lat,
      lng: defaultCoords.lng,
      accuracy: 25,
      speed: 0,
      heading: 0,
      address: defaultCoords.address,
      timestamp: Date.now(),
      isSimulated: true,
    };

    setIsDetecting(false);
    setCalibrationStatus(null);
    onLocationGranted(location);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-[#202329] border-2 border-white/20 rounded-3xl shadow-[0_8px_0_rgba(0,0,0,0.65)] p-6 text-white flex flex-col gap-4 relative overflow-hidden">
        <div className="h-1.5 bg-[#FFF19A] absolute top-0 left-0 right-0" />
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar aviso de ubicación"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="w-14 h-14 rounded-2xl bg-[#101114] border-2 border-[#FFF19A]/50 flex items-center justify-center text-[#FFF19A] mx-auto mt-1">
          <Navigation className="w-7 h-7 animate-pulse text-[#FFF19A]" />
        </div>

        <div className="text-center space-y-1">
          <h2 className="text-lg font-black text-white font-display">
            Ubicación Táctica en Tiempo Real (±50m)
          </h2>
          <p className="text-xs text-[#9299A5]">
            ¡Hola, <strong className="text-[#FFF19A]">{userName}</strong>! Para ubicar micros, taxis y paradas con precisión de hasta ±50 metros en UPPA, es necesario acceder al GPS de tu móvil.
          </p>
        </div>

        {userRole === 'driver' && (
          <div className="p-3 rounded-xl bg-[#101114] border border-[#B7F36B]/45 text-[#B7F36B] text-xs flex items-start gap-2.5">
            <Smartphone className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-white">Modo Conductor Conectado:</strong>
              <span className="text-[#9299A5]">
                Tu ubicación GPS calibrada (±50m) se transmitirá en vivo al mapa de UPPA para que los pasajeros vean tu proximidad exacta.
              </span>
            </div>
          </div>
        )}

        <div className="space-y-2 text-xs text-[#9299A5] bg-[#101114] p-3.5 rounded-2xl border border-white/10">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#B7F36B] shrink-0" />
            <span>Filtro GPS táctico con margen máximo de ±50 metros</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#B7F36B] shrink-0" />
            <span>Distancia exacta en metros y km hacia paradas y móviles</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#B7F36B] shrink-0" />
            <span>Cálculo automático del barrio y calle exacta por GPS</span>
          </div>
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-400/50 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="pt-2 flex flex-col gap-2">
          <button
            type="button"
            onClick={handleRequestGPS}
            disabled={isDetecting}
            title="Solicitar permiso GPS de alta precisión (±50m)"
            className="w-full min-h-[48px] uppa-cta-yellow disabled:opacity-50 font-black text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer"
          >
            {isDetecting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{calibrationStatus || 'Calibrando GPS ±50m...'}</span>
              </>
            ) : (
              <>
                <Navigation className="w-4 h-4" />
                <span>Activar GPS Preciso (±50m)</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => applyFallbackLocation()}
            title="Continuar con una ubicación de referencia en Barrio Malvinas sin sensor GPS"
            className="text-[11px] text-[#9299A5] hover:text-white py-2 transition-colors cursor-pointer"
          >
            Usar ubicación de referencia (Barrio Malvinas)
          </button>
        </div>
      </div>
    </div>
  );
};
