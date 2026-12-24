import React, { useEffect, useState } from 'react';
import { BusDirection, CorridorId, EventType, TransitRoute, MapEvent } from '../../types';
import { X, MapPin, Send, Navigation, Compass } from 'lucide-react';
import {
  calculateRealBusSpeed,
  calculateRealBusHeading,
  captureMostPreciseGpsReading,
  formatHeadingCardinal,
} from '../../utils/busSpeedEstimator';
import { UserLocation, isWithinTacticalGpsMargin } from '../../utils/geolocation';
import { computeEventExpiresAtMs, getEventExposureLabel } from '../../utils/eventExpiration';
import { ZARATE_LUJAN_ROUTE_ID } from '../../data/zarateLujanRoute';
import { ZARATE_ESCOBAR_ROUTE_ID } from '../../data/zarateEscobarRoute';
import { LINEA_194_ROUTE_ID } from '../../data/linea194Route';
import { LINEA_204_ROUTE_ID } from '../../data/linea204Route';
import { LIMA_ZARATE_ROUTE_ID } from '../../data/limaZarateRoute';
import { useSurfaceTheme } from '../../hooks/useSurfaceTheme';
import { SmartThemeSwitch } from '../common/SmartThemeSwitch';

interface ReportEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (newEvent: Omit<MapEvent, 'id' | 'confirmations' | 'confirmedByUserIds' | 'reportedAt'>) => void;
  routes: TransitRoute[];
  initialLat?: number;
  initialLng?: number;
  userLocation?: UserLocation | null;
  currentUserName: string;
  currentUserId: string;
  activeCorridor?: CorridorId;
}

const EVENT_OPTIONS: { type: EventType; label: string; icon: string; color: string; defaultTitle: string; durationLabel: string }[] = [
  { type: 'bus_location', label: 'Ubicación de colectivo ahora', icon: '📍', color: 'border-cyan-400 text-cyan-200 bg-cyan-500/25 ring-2 ring-cyan-400/50 shadow-md', defaultTitle: 'Ubicación de colectivo ahora', durationLabel: '1 min' },
  { type: 'accident', label: 'Accidente en ruta/calle', icon: '💥', color: 'border-red-400/40 text-red-200 bg-red-400/10', defaultTitle: 'Accidente en ruta/calle', durationLabel: '3 hs' },
  { type: 'traffic', label: 'Congestión / Tránsito lento', icon: '🚗', color: 'border-yellow-400/40 text-yellow-200 bg-yellow-400/10', defaultTitle: 'Congestión / tránsito lento', durationLabel: '2 hs' },
  { type: 'corte', label: 'Corte de calle / Desvío', icon: '🚧', color: 'border-purple-400/40 text-purple-200 bg-purple-400/10', defaultTitle: 'Corte de calle / desvío', durationLabel: '3 hs' },
  { type: 'breakdown', label: 'Unidad averiada (desperfecto)', icon: '🔧', color: 'border-rose-400/40 text-rose-200 bg-rose-400/10', defaultTitle: 'Unidad averiada por desperfecto mecánico', durationLabel: '5 hs' },
  { type: 'missed', label: 'No paró el colectivo', icon: '❌', color: 'border-orange-400/40 text-orange-200 bg-orange-400/10', defaultTitle: 'No paró el colectivo', durationLabel: '5 min' },
  { type: 'control', label: 'Control policial', icon: '👮', color: 'border-indigo-400/40 text-indigo-200 bg-indigo-400/10', defaultTitle: 'Control policial', durationLabel: '3.5 hs' },
  { type: 'inundacion', label: 'Calle anegada / inundada', icon: '🌧️', color: 'border-cyan-400/40 text-cyan-200 bg-cyan-400/10', defaultTitle: 'Calle anegada / inundada', durationLabel: '24 hs' },
  { type: 'moving', label: 'Servicio normal / con asiento', icon: '⚡', color: 'border-emerald-400/40 text-emerald-200 bg-emerald-400/10', defaultTitle: 'Servicio normal / con asiento', durationLabel: '5 min' },
  { type: 'danger', label: 'Alerta general / Peligro', icon: '⚠️', color: 'border-amber-400/40 text-amber-200 bg-amber-400/10', defaultTitle: 'Alerta general / peligro', durationLabel: '6 hs' },
  { type: 'late', label: 'Demora prolongada', icon: '⏳', color: 'border-amber-400/40 text-amber-200 bg-amber-400/10', defaultTitle: 'Micro demorado', durationLabel: '2 hs' },
];

export const ReportEventModal: React.FC<ReportEventModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  routes,
  initialLat = -34.1683,
  initialLng = -58.9592,
  userLocation,
  currentUserName,
  currentUserId,
  activeCorridor = 'zarate-campana',
}) => {
  const { theme: formTheme, isLight: isFormLight, toggleTheme: toggleFormTheme } = useSurfaceTheme('forms');
  const [selectedType, setSelectedType] = useState<EventType>('bus_location');
  const [busDirection, setBusDirection] = useState<BusDirection>('hacia_zarate');
  const [selectedRouteId, setSelectedRouteId] = useState(
    activeCorridor === 'zarate-lujan'
      ? ZARATE_LUJAN_ROUTE_ID
      : activeCorridor === 'zarate-escobar'
      ? ZARATE_ESCOBAR_ROUTE_ID
      : activeCorridor === 'linea-194'
      ? LINEA_194_ROUTE_ID
      : activeCorridor === 'linea-204'
      ? LINEA_204_ROUTE_ID
      : activeCorridor === 'lima-zarate'
      ? LIMA_ZARATE_ROUTE_ID
      : routes[0]?.id || 'route-zarate-malvinas'
  );
  const [comment, setComment] = useState('');
  const [calibrationProgress, setCalibrationProgress] = useState<{
    samples: number;
    bestAccuracy: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (activeCorridor === 'zarate-lujan') {
      setSelectedRouteId(ZARATE_LUJAN_ROUTE_ID);
      setBusDirection((prev) =>
        prev === 'hacia_malvinas' ||
        prev === 'hacia_escobar' ||
        prev === 'hacia_once' ||
        prev === 'hacia_escobar_204' ||
        prev === 'hacia_lima'
          ? 'hacia_lujan'
          : prev
      );
    } else if (activeCorridor === 'zarate-escobar') {
      setSelectedRouteId(ZARATE_ESCOBAR_ROUTE_ID);
      setBusDirection((prev) =>
        prev === 'hacia_malvinas' ||
        prev === 'hacia_lujan' ||
        prev === 'hacia_once' ||
        prev === 'hacia_escobar_204' ||
        prev === 'hacia_lima'
          ? 'hacia_escobar'
          : prev
      );
    } else if (activeCorridor === 'linea-194') {
      setSelectedRouteId(LINEA_194_ROUTE_ID);
      setBusDirection((prev) =>
        prev === 'hacia_malvinas' ||
        prev === 'hacia_lujan' ||
        prev === 'hacia_escobar' ||
        prev === 'hacia_escobar_204' ||
        prev === 'hacia_lima'
          ? 'hacia_once'
          : prev
      );
    } else if (activeCorridor === 'linea-204') {
      setSelectedRouteId(LINEA_204_ROUTE_ID);
      setBusDirection((prev) =>
        prev === 'hacia_malvinas' ||
        prev === 'hacia_lujan' ||
        prev === 'hacia_escobar' ||
        prev === 'hacia_once' ||
        prev === 'hacia_lima'
          ? 'hacia_escobar_204'
          : prev
      );
    } else if (activeCorridor === 'lima-zarate') {
      setSelectedRouteId(LIMA_ZARATE_ROUTE_ID);
      setBusDirection((prev) =>
        prev === 'hacia_malvinas' ||
        prev === 'hacia_lujan' ||
        prev === 'hacia_escobar' ||
        prev === 'hacia_once' ||
        prev === 'hacia_escobar_204'
          ? 'hacia_lima'
          : prev
      );
    } else {
      setSelectedRouteId((prev) =>
        prev === ZARATE_LUJAN_ROUTE_ID ||
        prev === ZARATE_ESCOBAR_ROUTE_ID ||
        prev === LINEA_194_ROUTE_ID ||
        prev === LINEA_204_ROUTE_ID ||
        prev === LIMA_ZARATE_ROUTE_ID
          ? routes[0]?.id || 'route-zarate-malvinas'
          : prev
      );
      setBusDirection((prev) =>
        prev === 'hacia_lujan' ||
        prev === 'hacia_escobar' ||
        prev === 'hacia_once' ||
        prev === 'hacia_escobar_204' ||
        prev === 'hacia_lima'
          ? 'hacia_malvinas'
          : prev
      );
    }
  }, [isOpen, activeCorridor, routes]);

  if (!isOpen) return null;

  const isZarateLujan = selectedRouteId === ZARATE_LUJAN_ROUTE_ID;
  const isZarateEscobar = selectedRouteId === ZARATE_ESCOBAR_ROUTE_ID;
  const isLinea194 = selectedRouteId === LINEA_194_ROUTE_ID;
  const isLinea204 = selectedRouteId === LINEA_204_ROUTE_ID;
  const isLimaZarate = selectedRouteId === LIMA_ZARATE_ROUTE_ID;
  const currentOption = EVENT_OPTIONS.find((o) => o.type === selectedType) || EVENT_OPTIONS[0];
  const isBusLocation = selectedType === 'bus_location';

  const liveSpeedData = calculateRealBusSpeed(userLocation?.lat || initialLat, userLocation?.lng || initialLng);
  const liveHeadingData = calculateRealBusHeading();
  const displayHeading =
    liveHeadingData.cardinalLabel !== '—'
      ? liveHeadingData.cardinalLabel
      : formatHeadingCardinal(userLocation?.heading);
  const displayAccuracy = Math.round(userLocation?.accuracy || 15);
  const shownAccuracy = calibrationProgress ? calibrationProgress.bestAccuracy : displayAccuracy;
  const isTacticalAccuracyOk = isWithinTacticalGpsMargin(shownAccuracy);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (calibrationProgress) return;

    setCalibrationProgress({ samples: 1, bestAccuracy: displayAccuracy });

    let preciseFix;
    try {
      preciseFix = await captureMostPreciseGpsReading({
        fallbackLat: userLocation?.lat || initialLat,
        fallbackLng: userLocation?.lng || initialLng,
        fallbackAccuracy: userLocation?.accuracy || 20,
        fallbackSpeedMps: userLocation?.speed ?? null,
        fallbackHeadingDeg: userLocation?.heading ?? null,
        maxDurationMs: 2800,
        targetSamples: 8,
        onProgress: ({ samplesCollected, bestAccuracyMeters }) => {
          setCalibrationProgress({
            samples: samplesCollected,
            bestAccuracy: bestAccuracyMeters,
          });
        },
      });
    } finally {
      setCalibrationProgress(null);
    }

    const now = Date.now();
    const normalizedDir: BusDirection = isZarateLujan
      ? busDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_lujan'
      : isZarateEscobar
      ? busDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_escobar'
      : isLinea194
      ? busDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_once'
      : isLinea204
      ? busDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_escobar_204'
      : isLimaZarate
      ? busDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_lima'
      : busDirection === 'hacia_zarate'
      ? 'hacia_zarate'
      : 'hacia_malvinas';

    const resolvedDirection: BusDirection = isBusLocation
      ? normalizedDir
      : isZarateLujan
      ? preciseFix.inferredDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_lujan'
      : isZarateEscobar
      ? preciseFix.inferredDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_escobar'
      : isLinea194
      ? preciseFix.inferredDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_once'
      : isLinea204
      ? preciseFix.inferredDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_escobar_204'
      : isLimaZarate
      ? preciseFix.inferredDirection === 'hacia_zarate'
        ? 'hacia_zarate'
        : 'hacia_lima'
      : preciseFix.inferredDirection || 'hacia_malvinas';

    const eventTitle = isBusLocation
      ? isZarateLujan
        ? `Ubicación de colectivo ahora · ${
            normalizedDir === 'hacia_zarate' ? 'De Luján hacia Zárate' : 'De Zárate hacia Luján'
          }`
        : isZarateEscobar
        ? `Ubicación de colectivo ahora · ${
            normalizedDir === 'hacia_zarate' ? 'De Escobar hacia Zárate' : 'De Zárate hacia Escobar'
          }`
        : isLinea194
        ? `Ubicación de colectivo ahora · ${
            normalizedDir === 'hacia_zarate' ? 'De Once hacia Zárate' : 'De Zárate hacia Once'
          }`
        : isLinea204
        ? `Ubicación de colectivo ahora · ${
            normalizedDir === 'hacia_zarate'
              ? 'Línea 204 · De Escobar hacia Zárate'
              : 'Línea 204 · De Zárate hacia Escobar'
          }`
        : isLimaZarate
        ? `Ubicación de colectivo ahora · ${
            normalizedDir === 'hacia_zarate' ? 'De Lima hacia Zárate' : 'De Zárate hacia Lima'
          }`
        : `Ubicación de colectivo ahora (${
            normalizedDir === 'hacia_zarate' ? 'De Campana hacia Zárate' : 'De Zárate hacia Malvinas'
          })`
      : currentOption.defaultTitle;

    onSubmit({
      routeId: selectedRouteId,
      ruta: isZarateLujan
        ? 'zarate-lujan'
        : isZarateEscobar
        ? 'zarate-escobar'
        : isLinea194
        ? 'linea-194'
        : isLinea204
        ? 'linea-204'
        : isLimaZarate
        ? 'lima-zarate'
        : 'campana-zarate',
      type: selectedType,
      title: eventTitle,
      description: comment.trim(),
      lat: preciseFix.lat,
      lng: preciseFix.lng,
      reportedBy: currentUserName,
      reportedByUserId: currentUserId,
      direction: resolvedDirection,
      sentido: isBusLocation ? normalizedDir : undefined,
      velocidadKmH: preciseFix.speedKmH,
      rumboGrados: preciseFix.headingDeg,
      rumboCardinal: preciseFix.headingCardinal,
      precisionMetros: preciseFix.accuracyMeters,
      lecturasGps: preciseFix.samplesCollected,
      createdAtMs: now,
      expiresAtMs: computeEventExpiresAtMs(selectedType, now),
      isVerified: false,
    });

    onClose();
    setComment('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        data-surface-theme={formTheme}
        className={`w-full max-w-sm bg-[#202329] border-2 border-[#FFF19A]/45 rounded-2xl p-5 shadow-[6px_6px_0px_#101114] relative uppa-theme-surface ${
          isFormLight ? 'uppa-light-surface' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <h2 className="text-sm font-black text-white flex items-center gap-2 min-w-0 truncate">
            {isBusLocation ? (
              <>
                <span className="text-[#FFF19A] text-base">📍</span>
                <span className="text-[#FFF19A] font-black truncate">
                  Ubicación de colectivo ahora
                </span>
              </>
            ) : (
              <>
                <span>⚠️</span>
                <span className="truncate">Reportar Evento / Alerta</span>
              </>
            )}
          </h2>
          <div className="flex items-center gap-1.5 shrink-0">
            <SmartThemeSwitch
              isLight={isFormLight}
              onToggle={toggleFormTheme}
              compact
            />
            <button
              onClick={onClose}
              disabled={Boolean(calibrationProgress)}
              title="Cerrar ventana para reportar evento"
              className="w-9 h-9 rounded-xl bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
              aria-label="Cerrar modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="pt-3.5 space-y-3">
          {/* Live Continuous Background Telemetry Pill */}
          <div className="px-3 py-2 rounded-xl bg-[#101114] border border-white/10 flex items-center justify-between gap-2 text-[10.5px] font-mono">
            <span className="flex items-center gap-1 text-[#B7F36B] font-bold">
              <Navigation className="w-3 h-3 shrink-0" />
              <span>{liveSpeedData.speedKmH} km/h</span>
            </span>
            <span className="flex items-center gap-1 text-sky-300 font-bold">
              <Compass className="w-3 h-3 shrink-0" />
              <span>{displayHeading}</span>
            </span>
            <span
              className={`px-1.5 py-0.5 rounded font-black border ${
                isTacticalAccuracyOk
                  ? 'bg-[#B7F36B]/20 border-[#B7F36B]/50 text-[#B7F36B]'
                  : 'bg-[#202329] border-[#FFF19A]/40 text-[#FFF19A]'
              }`}
              title="Margen táctico GPS objetivo: ±50m"
            >
              {isTacticalAccuracyOk ? `🎯 ±${shownAccuracy}m (≤50m)` : `📡 ±${shownAccuracy}m / ±50m`}
            </span>
          </div>

          {/* Options Grid */}
          <div className="grid grid-cols-2 gap-2">
            {EVENT_OPTIONS.slice(0, 4).map((opt) => {
              const isSelected = selectedType === opt.type;
              return (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => setSelectedType(opt.type)}
                  title={`Seleccionar tipo de reporte: ${opt.label} (${opt.durationLabel})`}
                  className={`min-h-[64px] p-2.5 rounded-xl border-2 text-center transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    isSelected
                      ? 'bg-[#FFF19A] border-[#101114] text-[#101114]'
                      : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white hover:border-white/25'
                  }`}
                >
                  <span className="text-xl">{opt.icon}</span>
                  <span className="text-[11px] font-extrabold leading-tight">{opt.label}</span>
                  <span
                    className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      isSelected ? 'bg-[#101114]/15 text-[#101114]' : 'bg-white/5 text-[#9299A5]'
                    }`}
                  >
                    {opt.durationLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Direction Selector for Ubicación de Colectivo Ahora */}
          {isBusLocation && (
            <div className="p-3 rounded-xl bg-[#101114] border border-[#FFF19A]/40 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#FFF19A]">
                  ¿Hacia dónde va el colectivo?
                </span>
                <span className="text-[10px] text-[#101114] bg-[#B7F36B] px-2 py-0.5 rounded font-mono font-black">
                  1 min
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBusDirection('hacia_zarate')}
                  title={
                    isZarateLujan
                      ? 'Colectivo de Luján hacia Zárate'
                      : isZarateEscobar
                      ? 'Colectivo de Escobar hacia Zárate'
                      : isLinea194
                      ? 'Colectivo Línea 194 de Once hacia Zárate'
                      : isLinea204
                      ? 'Colectivo Línea 204 de Escobar hacia Zárate'
                      : isLimaZarate
                      ? 'Colectivo de Lima hacia Zárate'
                      : 'Colectivo de Campana hacia Zárate'
                  }
                  className={`min-h-[44px] py-2 px-2.5 rounded-xl text-[11px] font-black transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                    busDirection === 'hacia_zarate'
                      ? isZarateLujan
                        ? 'bg-fuchsia-600 text-white border-fuchsia-300'
                        : isZarateEscobar
                        ? 'bg-emerald-600 text-white border-emerald-300'
                        : isLinea194
                        ? 'bg-orange-500 text-[#101114] border-orange-300'
                        : isLinea204
                        ? 'bg-indigo-500 text-white border-indigo-300'
                        : isLimaZarate
                        ? 'bg-rose-500 text-white border-rose-300'
                        : 'bg-red-600 text-white border-red-300'
                      : 'bg-[#202329] border-white/15 text-[#9299A5] hover:text-white'
                  }`}
                >
                  <span>➡️</span>
                  <span>
                    {isZarateLujan
                      ? 'Luján → Zárate'
                      : isZarateEscobar
                      ? 'Escobar → Zárate'
                      : isLinea194
                      ? 'Once → Zárate'
                      : isLinea204
                      ? 'Escobar → Zárate (204)'
                      : isLimaZarate
                      ? 'Lima → Zárate'
                      : 'Hacia Zárate'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setBusDirection(
                      isZarateLujan
                        ? 'hacia_lujan'
                        : isZarateEscobar
                        ? 'hacia_escobar'
                        : isLinea194
                        ? 'hacia_once'
                        : isLinea204
                        ? 'hacia_escobar_204'
                        : isLimaZarate
                        ? 'hacia_lima'
                        : 'hacia_malvinas'
                    )
                  }
                  title={
                    isZarateLujan
                      ? 'Colectivo de Zárate hacia Luján'
                      : isZarateEscobar
                      ? 'Colectivo de Zárate hacia Escobar'
                      : isLinea194
                      ? 'Colectivo Línea 194 de Zárate hacia Once'
                      : isLinea204
                      ? 'Colectivo Línea 204 de Zárate hacia Escobar'
                      : isLimaZarate
                      ? 'Colectivo de Zárate hacia Lima'
                      : 'Colectivo de Zárate hacia Malvinas'
                  }
                  className={`min-h-[44px] py-2 px-2.5 rounded-xl text-[11px] font-black transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                    busDirection !== 'hacia_zarate'
                      ? isZarateLujan
                        ? 'bg-purple-600 text-white border-purple-300'
                        : isZarateEscobar
                        ? 'bg-teal-600 text-white border-teal-300'
                        : isLinea194
                        ? 'bg-amber-500 text-[#101114] border-amber-300'
                        : isLinea204
                        ? 'bg-violet-600 text-white border-violet-300'
                        : isLimaZarate
                        ? 'bg-pink-600 text-white border-pink-300'
                        : 'bg-blue-600 text-white border-blue-300'
                      : 'bg-[#202329] border-white/15 text-[#9299A5] hover:text-white'
                  }`}
                >
                  <span>⬅️</span>
                  <span>
                    {isZarateLujan
                      ? 'Zárate → Luján'
                      : isZarateEscobar
                      ? 'Zárate → Escobar'
                      : isLinea194
                      ? 'Zárate → Once'
                      : isLinea204
                      ? 'Zárate → Escobar (204)'
                      : isLimaZarate
                      ? 'Zárate → Lima'
                      : 'Hacia Malvinas'}
                  </span>
                </button>
              </div>
              <p className="text-[10px] text-[#9299A5] leading-snug">
                El ícono 📍 (
                {isZarateLujan
                  ? 'Corredor Zárate–Luján'
                  : isZarateEscobar
                  ? 'Corredor Zárate–Escobar'
                  : isLinea194
                  ? 'Línea 194 · Zárate–Once'
                  : isLinea204
                  ? 'Línea 204 · Zárate–Escobar'
                  : isLimaZarate
                  ? 'Corredor Lima–Zárate'
                  : 'Corredor Zárate–Campana'}
                ) quedará visible 1 minuto en el mapa.
              </p>
            </div>
          )}

          {/* Other events dropdown */}
          <div className="pt-1">
            <details className="text-xs text-[#9299A5] group">
              <summary className="cursor-pointer hover:text-white flex items-center justify-between py-1 font-bold">
                <span>Otros tipos de alertas...</span>
                <span className="text-[10px] text-[#9299A5] group-open:rotate-180 transition-transform">▼</span>
              </summary>
              <div className="grid grid-cols-2 gap-1.5 pt-2">
                {EVENT_OPTIONS.slice(4).map((opt) => {
                  const isSelected = selectedType === opt.type;
                  return (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => setSelectedType(opt.type)}
                      title={`Seleccionar alerta: ${opt.label} (${opt.durationLabel})`}
                      className={`min-h-[44px] p-2 rounded-xl border text-left transition-all flex items-center justify-between gap-1.5 cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFF19A] border-[#101114] text-[#101114] font-black'
                          : 'bg-[#101114] border-white/10 text-[#9299A5] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="text-base shrink-0">{opt.icon}</span>
                        <span className="text-[10.5px] font-bold truncate">{opt.label}</span>
                      </span>
                      <span className="text-[9px] font-mono opacity-80 shrink-0">{opt.durationLabel}</span>
                    </button>
                  );
                })}
              </div>
            </details>
          </div>

          {/* Route selector */}
          <div>
            <label className="text-[10.5px] text-[#9299A5] font-bold mb-1 block">Línea de transporte:</label>
            <select
              value={selectedRouteId}
              onChange={(e) => setSelectedRouteId(e.target.value)}
              className="w-full min-h-[44px] bg-[#101114] border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FFF19A]"
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id} className="bg-[#101114]">
                  {r.shortName}
                </option>
              ))}
            </select>
          </div>

          {/* Optional comment */}
          <div>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Nota opcional (ej: pasando por arco de Campana)"
              className="w-full min-h-[44px] bg-[#101114] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder:text-[#9299A5] focus:outline-none focus:border-[#FFF19A]"
            />
          </div>

          <button
            type="submit"
            disabled={Boolean(calibrationProgress)}
            title={isBusLocation ? 'Calibrar GPS (±50m) y publicar ubicación del colectivo' : 'Calibrar GPS (±50m) y publicar reporte'}
            className={`w-full min-h-[48px] font-black text-xs rounded-xl flex items-center justify-center gap-1.5 border-2 border-[#101114] active:scale-95 transition-all cursor-pointer disabled:opacity-80 ${
              isBusLocation
                ? 'bg-[#B7F36B] hover:brightness-95 text-[#101114]'
                : 'bg-[#FFF19A] hover:brightness-95 text-[#101114]'
            }`}
          >
            {calibrationProgress ? (
              <span className="animate-pulse">
                📡 Calibrando GPS ±50m ({calibrationProgress.samples}/8 · ±{calibrationProgress.bestAccuracy}m)...
              </span>
            ) : isBusLocation ? (
              <>
                <MapPin className="w-4 h-4" />
                <span>Publicar Ubicación Táctica (1 min)</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>
                  Publicar Reporte Preciso
                  {getEventExposureLabel(selectedType) ? ` (${getEventExposureLabel(selectedType)})` : ''}
                </span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
