import React from 'react';
import { MapEvent } from '../../types';
import { ThumbsUp, MessageSquare, X, MapPin } from 'lucide-react';
import { isCoordinateAddress } from '../../utils/geolocation';
import { isZarateLujanEvent } from '../../data/zarateLujanRoute';
import { isZarateEscobarEvent } from '../../data/zarateEscobarRoute';
import { isLinea194Event } from '../../data/linea194Route';
import { isLinea204Event } from '../../data/linea204Route';
import { isLimaZarateEvent } from '../../data/limaZarateRoute';

interface EventBottomSheetProps {
  event: MapEvent | null;
  currentUserId: string;
  onClose: () => void;
  onConfirm: (eventId: string) => void;
  onReportFalse: (eventId: string) => void;
  onOpenContextualChat: (event: MapEvent) => void;
}

export const EventBottomSheet: React.FC<EventBottomSheetProps> = ({
  event,
  currentUserId,
  onClose,
  onConfirm,
  onReportFalse,
  onOpenContextualChat,
}) => {
  if (!event) return null;

  const hasConfirmed = event.confirmedByUserIds.includes(currentUserId);

  const getEventMeta = (type: MapEvent['type']) => {
    switch (type) {
      case 'bus_location':
        return { label: 'Ubicación de colectivo ahora (1 min)', icon: '📍', color: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50 shadow-sm' };
      case 'breakdown':
        return { label: 'Unidad Averiada (5 hs)', icon: '🔧', color: 'bg-rose-400/20 text-rose-300 border-rose-400/30' };
      case 'late':
        return { label: 'Demora Prolongada (2 hs)', icon: '⏳', color: 'bg-amber-400/20 text-amber-300 border-amber-400/30' };
      case 'missed':
        return { label: 'No Paró (5 min)', icon: '❌', color: 'bg-orange-400/20 text-orange-300 border-orange-400/30' };
      case 'accident':
        return { label: 'Accidente (3 hs)', icon: '💥', color: 'bg-red-400/20 text-red-300 border-red-400/30' };
      case 'traffic':
        return { label: 'Congestión / Tránsito Lento (2 hs)', icon: '🚗', color: 'bg-yellow-400/20 text-yellow-300 border-yellow-400/30' };
      case 'moving':
        return { label: 'Servicio Normal / Con Asiento (5 min)', icon: '⚡', color: 'bg-emerald-400/20 text-emerald-300 border-emerald-400/30' };
      case 'corte':
        return { label: 'Corte / Desvío (3 hs)', icon: '🚧', color: 'bg-purple-400/20 text-purple-300 border-purple-400/30' };
      case 'danger':
        return { label: 'Alerta General / Peligro (6 hs)', icon: '⚠️', color: 'bg-amber-400/20 text-amber-300 border-amber-400/30' };
      case 'control':
        return { label: 'Control Policial (3.5 hs)', icon: '👮', color: 'bg-indigo-400/20 text-indigo-300 border-indigo-400/30' };
      case 'inundacion':
        return { label: 'Calle Anegada / Inundada (24 hs)', icon: '🌧️', color: 'bg-cyan-400/20 text-cyan-300 border-cyan-400/30' };
      default:
        return { label: 'Alerta', icon: '⚠️', color: 'bg-slate-400/20 text-slate-300 border-slate-400/30' };
    }
  };

  const meta = getEventMeta(event.type);
  const isBusLocation = event.type === 'bus_location';
  const isZlEvent = isZarateLujanEvent(event);
  const isZeEvent = !isZlEvent && isZarateEscobarEvent(event);
  const is194Event = !isZlEvent && !isZeEvent && isLinea194Event(event);
  const is204Event = !isZlEvent && !isZeEvent && !is194Event && isLinea204Event(event);
  const isLzEvent = !isZlEvent && !isZeEvent && !is194Event && !is204Event && isLimaZarateEvent(event);
  const dirLabel = isZlEvent
    ? event.direction === 'hacia_zarate' || event.sentido === 'hacia_zarate'
      ? '➡️ De Luján hacia Zárate'
      : '⬅️ De Zárate hacia Luján'
    : isZeEvent
    ? event.direction === 'hacia_zarate' || event.sentido === 'hacia_zarate'
      ? '➡️ De Escobar hacia Zárate'
      : '⬅️ De Zárate hacia Escobar'
    : is194Event
    ? event.direction === 'hacia_zarate' || event.sentido === 'hacia_zarate'
      ? '➡️ De Once hacia Zárate'
      : '⬅️ De Zárate hacia Once'
    : is204Event
    ? event.direction === 'hacia_zarate' || event.sentido === 'hacia_zarate'
      ? '➡️ Línea 204 · De Escobar hacia Zárate'
      : '⬅️ Línea 204 · De Zárate hacia Escobar'
    : isLzEvent
    ? event.direction === 'hacia_zarate' || event.sentido === 'hacia_zarate'
      ? '➡️ De Lima hacia Zárate'
      : '⬅️ De Zárate hacia Lima'
    : event.direction === 'hacia_zarate' || event.sentido === 'hacia_zarate'
    ? '➡️ De Campana hacia Zárate'
    : '⬅️ De Zárate hacia Malvinas';

  return (
    <div className="fixed inset-x-0 bottom-36 lg:bottom-24 z-[60] p-3 sm:p-5 flex justify-center pointer-events-none uppa-blur-sheet">
      <div className="w-full max-w-sm uppa-glass-ios rounded-2xl p-4.5 pointer-events-auto text-white flex flex-col gap-3">
        {/* Grab Handle */}
        <div className="w-10 h-1 bg-white/30 rounded-full mx-auto cursor-pointer" onClick={onClose} />

        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-2xl shrink-0">{meta.icon}</span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${meta.color}`}>
                  {meta.label}
                </span>
                <span
                  className={`text-[9.5px] font-black px-1.5 py-0.5 rounded-md border ${
                    isZlEvent
                      ? 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/50'
                      : isZeEvent
                      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                      : is194Event
                      ? 'bg-orange-500/20 text-orange-200 border-orange-400/50'
                      : is204Event
                      ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                      : isLzEvent
                      ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                      : 'bg-cyan-500/15 text-cyan-200 border-cyan-400/40'
                  }`}
                >
                  {isZlEvent
                    ? 'Zárate ↔ Luján'
                    : isZeEvent
                    ? 'Zárate ↔ Escobar'
                    : is194Event
                    ? 'Línea 194 · Zárate ↔ Once'
                    : is204Event
                    ? 'Línea 204 · Zárate ↔ Escobar'
                    : isLzEvent
                    ? 'Lima ↔ Zárate'
                    : 'Zárate ↔ Campana'}
                </span>
                <span className="text-[11px] text-[#9299A5] font-mono">{event.reportedAt}</span>
              </div>
              <h3 className="text-sm font-black text-white mt-1 leading-snug">
                {event.title}
              </h3>
            </div>
          </div>

          <button
            onClick={onClose}
            title="Cerrar detalle de este reporte"
            className="w-9 h-9 rounded-xl bg-[#101114] border border-white/15 hover:border-[#FFF19A] text-[#9299A5] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bloque especial para Ubicación de Colectivo Ahora */}
        {isBusLocation && (
          <div
            className={`p-3 rounded-xl bg-[#101114] border text-xs space-y-2 ${
              isZlEvent
                ? 'border-fuchsia-400/55'
                : isZeEvent
                ? 'border-emerald-400/55'
                : is194Event
                ? 'border-orange-400/55'
                : is204Event
                ? 'border-indigo-400/55'
                : isLzEvent
                ? 'border-rose-400/55'
                : 'border-[#FFF19A]/45'
            }`}
          >
            <div className="flex items-center justify-between flex-wrap gap-1.5">
              <span className="font-bold text-white flex items-center gap-1.5">
                <span>Dirección:</span>
                <span
                  className={`px-2 py-0.5 rounded-md font-black ${
                    isZlEvent
                      ? 'bg-fuchsia-500 text-white'
                      : isZeEvent
                      ? 'bg-emerald-500 text-[#101114]'
                      : is194Event
                      ? 'bg-orange-500 text-[#101114]'
                      : is204Event
                      ? 'bg-indigo-500 text-white'
                      : isLzEvent
                      ? 'bg-rose-500 text-white'
                      : 'bg-[#FFF19A] text-[#101114]'
                  }`}
                >
                  {dirLabel}
                </span>
              </span>
              {event.velocidadKmH !== undefined && (
                <span className="font-mono text-[#101114] font-black bg-[#B7F36B] px-2 py-0.5 rounded-md">
                  {event.velocidadKmH} km/h
                </span>
              )}
            </div>
            <div className="flex items-center flex-wrap gap-1.5 text-[10.5px] font-mono">
              {event.precisionMetros !== undefined && (
                <span className="px-2 py-0.5 rounded-md bg-[#202329] border border-white/15 text-[#FFF19A] font-bold">
                  📡 Precisión ±{event.precisionMetros}m{event.lecturasGps ? ` (${event.lecturasGps} lect.)` : ''}
                </span>
              )}
              {event.rumboCardinal && event.rumboCardinal !== '—' && (
                <span className="px-2 py-0.5 rounded-md bg-[#202329] border border-sky-400/35 text-sky-300 font-bold">
                  🧭 Rumbo {event.rumboCardinal}
                </span>
              )}
            </div>
            <p className="text-[10.5px] text-[#9299A5] leading-tight">
              Marcador en vivo: permanece activo por 1 minuto en el mapa para máxima exactitud.
            </p>
          </div>
        )}

        {/* Dirección exacta determinada por geocodificación inversa */}
        <div className="px-3 py-2 rounded-xl bg-[#101114] border border-[#FFF19A]/25 flex items-center gap-2 text-xs">
          <MapPin className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#9299A5] block leading-none">
              Dirección exacta (Geocodificación inversa)
            </span>
            <span className="text-xs font-extrabold text-[#FFF19A] truncate block mt-0.5">
              {event.streetAddress && !isCoordinateAddress(event.streetAddress)
                ? event.streetAddress
                : 'Obteniendo dirección exacta...'}
            </span>
            <span className="text-[10px] font-mono text-[#9299A5] block">
              {event.lat.toFixed(5)}, {event.lng.toFixed(5)}
            </span>
          </div>
        </div>

        {event.description && (
          <p className="text-xs text-[#9299A5] bg-[#101114] p-3 rounded-xl border border-white/10">
            {event.description}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            onClick={() => onConfirm(event.id)}
            title="Confirmar que este reporte sigue activo en ruta"
            className={`min-h-[44px] rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer border ${
              hasConfirmed
                ? 'bg-[#B7F36B] text-[#101114] border-[#101114]'
                : 'bg-[#FFF19A] hover:brightness-95 text-[#101114] border-[#101114]'
            }`}
          >
            <ThumbsUp className="w-3.5 h-3.5" />
            <span>+{event.confirmations} Confirmar</span>
          </button>

          <button
            onClick={() => onOpenContextualChat(event)}
            title="Comentar este reporte en el chat comunitario"
            className="min-h-[44px] rounded-xl bg-[#101114] hover:border-[#FFF19A] border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#FFF19A]" />
            <span>Chat</span>
          </button>
        </div>
      </div>
    </div>
  );
};
