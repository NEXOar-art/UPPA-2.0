import React from 'react';
import {
  ShieldCheck,
  Car,
  Bike,
  Users,
  Sparkles,
  MessageSquare,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { LiveCommunitySentimentReport } from '../../utils/sentiment';
import { GeminiMobilityInsightData } from '../../services/aiMobilityService';

interface AiMobilitySafetyDetailsProps {
  corridorTitle: string;
  report: LiveCommunitySentimentReport;
  geminiInsight: GeminiMobilityInsightData | null;
  geminiLoading?: boolean;
  geminiError?: string | null;
  onRequestSharedAlternative?: () => void;
  onOpenTaxis?: () => void;
  onOpenChat?: () => void;
  onClose?: () => void;
  showChatButton?: boolean;
}

export const AiMobilitySafetyDetails: React.FC<AiMobilitySafetyDetailsProps> = ({
  corridorTitle,
  report,
  geminiInsight,
  geminiLoading = false,
  geminiError = null,
  onRequestSharedAlternative,
  onOpenTaxis,
  onOpenChat,
  onClose,
  showChatButton = false,
}) => {
  const { aiMobilityAdvisory: advisory } = report;
  const effectiveSafetyText =
    geminiInsight?.safetyRecommendation || advisory.safetyMessage;
  const effectiveCombinedTip =
    geminiInsight?.combinedPlanTip || advisory.combinedRidePlanText;
  const showAlternativeHighlight =
    advisory.hasDisruption ||
    Boolean(geminiInsight?.suggestAlternativeTransport) ||
    Boolean(geminiInsight?.suggestSharedRide);

  return (
    <div className="px-2.5 py-2 space-y-2 bg-[#101114]/90 rounded-b-xl text-white">
      {/* Cabecera de métricas reales del análisis de sentimiento */}
      <div className="flex items-center justify-between gap-2 text-[9.5px] tabular-nums flex-wrap">
        <span className="font-bold text-[#9299A5] flex items-center gap-1.5">
          <span>
            {corridorTitle} · {report.evaluatedChatCount} msg(s)
            {report.activeEventsCount > 0 ? ` + ${report.activeEventsCount} rep.` : ''}
          </span>
          {geminiInsight ? (
            <span className="px-1.5 py-0.2 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300 font-black text-[8.5px]">
              Gemini IA
            </span>
          ) : geminiLoading ? (
            <span className="text-[9px] text-[#FFF19A] animate-pulse font-semibold">
              Analizando...
            </span>
          ) : null}
        </span>
        {report.score !== null && (
          <span className="font-mono font-bold text-white/90">
            Índice {report.score}/100
          </span>
        )}
      </div>

      {/* Tarjeta de Seguridad & Acompañamiento + Transporte Alternativo + Viaje Compartido */}
      <div
        className={`p-2 rounded-xl border space-y-1.5 ${
          showAlternativeHighlight
            ? 'bg-gradient-to-br from-rose-500/10 via-[#181B20] to-amber-500/10 border-amber-400/45 shadow-[0_0_16px_rgba(251,191,36,0.12)]'
            : 'bg-gradient-to-br from-[#181B20] to-emerald-500/[0.06] border-[#B7F36B]/30'
        }`}
      >
        <div className="flex items-start gap-2">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
              showAlternativeHighlight
                ? 'bg-amber-400/20 border-amber-300/60 text-amber-300'
                : 'bg-[#B7F36B]/20 border-[#B7F36B]/50 text-[#B7F36B]'
            }`}
          >
            {showAlternativeHighlight ? (
              <AlertTriangle className="w-3.5 h-3.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[10.5px] font-black text-white leading-tight">
              {advisory.disruptionTitle}
            </p>
            <p className="text-[10px] text-white/85 leading-snug">
              {effectiveSafetyText}
            </p>
          </div>
        </div>

        {/* Registro real de prestadores disponibles y Viajantes */}
        <div className="grid grid-cols-3 gap-1 pt-0.5 text-[9.5px] tabular-nums">
          <div className="px-2 py-1 rounded-lg bg-[#101114]/90 border border-white/10 flex items-center gap-1">
            <Car className="w-3 h-3 text-[#B7F36B] shrink-0" />
            <span className="truncate font-bold text-white">
              {advisory.availableAutoCount} Auto{advisory.availableAutoCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="px-2 py-1 rounded-lg bg-[#101114]/90 border border-white/10 flex items-center gap-1">
            <Bike className="w-3 h-3 text-[#FFF19A] shrink-0" />
            <span className="truncate font-bold text-white">
              {advisory.availableMotoCount} Moto{advisory.availableMotoCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="px-2 py-1 rounded-lg bg-[#101114]/90 border border-sky-400/25 flex items-center gap-1">
            <Users className="w-3 h-3 text-sky-300 shrink-0" />
            <span className="truncate font-bold text-sky-200">
              {advisory.activeViajantesCount} Viajante{advisory.activeViajantesCount === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {advisory.featuredProvider && (
          <div className="px-2 py-1 rounded-lg bg-[#101114]/80 border border-[#B7F36B]/30 flex items-center justify-between gap-2 text-[9.5px]">
            <span className="text-[#B7F36B] font-bold truncate">
              Prestador listo: {advisory.featuredProvider.name} · {advisory.featuredProvider.vehicleModel}
            </span>
            <span className="font-mono font-black text-white/90 shrink-0">
              {advisory.featuredProvider.seats} pl. · {advisory.featuredProvider.safetyIndex}% seg.
            </span>
          </div>
        )}

        <div className="p-1.5 rounded-lg bg-[#101114]/75 border border-white/10 text-[10px] text-[#FFF19A]/95 leading-snug flex items-start gap-1.5">
          <Sparkles className="w-3 h-3 text-[#FFF19A] shrink-0 mt-0.5" />
          <span>{effectiveCombinedTip}</span>
        </div>

        {(onRequestSharedAlternative || onOpenTaxis) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {onRequestSharedAlternative && (
              <button
                type="button"
                onClick={onRequestSharedAlternative}
                className="flex-1 min-w-[165px] min-h-[32px] px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#B7F36B] to-emerald-400 text-[#101114] font-black text-[10px] flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-105 active:scale-95 transition-all shadow-sm"
              >
                <Users className="w-3 h-3 shrink-0" />
                <span>Pedir Viaje + Compartido (-Tarifa)</span>
                <ArrowRight className="w-3 h-3 shrink-0" />
              </button>
            )}
            {onOpenTaxis && (
              <button
                type="button"
                onClick={onOpenTaxis}
                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#202329] hover:border-[#FFF19A] border border-white/20 text-white font-bold text-[10px] flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <Car className="w-3 h-3 text-[#FFF19A]" />
                <span>
                  Ver Prestadores ({advisory.availableProvidersCount})
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Hallazgos reales detectados en el chat */}
      {report.detailedInsights.length > 0 && (
        <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
          {report.detailedInsights.map((item) => (
            <div
              key={`${item.category}_${item.id}`}
              className="p-1.5 rounded-lg bg-[#181B20] border border-white/10 text-[10px] leading-snug"
            >
              <div className="flex items-center justify-between gap-1.5 mb-0.5">
                <span
                  className={`font-black ${
                    item.severity === 'critical'
                      ? 'text-rose-300'
                      : item.severity === 'warning'
                      ? 'text-amber-300'
                      : item.severity === 'positive'
                      ? 'text-[#B7F36B]'
                      : 'text-[#FFF19A]'
                  }`}
                >
                  {item.badge}
                </span>
                <span className="text-[9px] text-[#9299A5] font-mono shrink-0">
                  {item.author} · {item.ageLabel}
                </span>
              </div>
              <p className="text-white/90 break-words">"{item.excerpt}"</p>
            </div>
          ))}
        </div>
      )}

      {geminiError && !geminiInsight && (
        <p className="text-[9px] text-[#9299A5] leading-tight">
          Nota Gemini API: {geminiError}
        </p>
      )}

      <div className="pt-0.5 flex items-center justify-between gap-2">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="text-[9.5px] font-bold text-[#9299A5] hover:text-white cursor-pointer"
          >
            Ocultar
          </button>
        ) : (
          <span />
        )}
        {showChatButton && onOpenChat && (
          <button
            type="button"
            onClick={onOpenChat}
            className="px-2 py-1 rounded-lg bg-[#FFF19A] text-[#101114] font-black text-[10px] flex items-center gap-1 cursor-pointer hover:brightness-95"
          >
            <MessageSquare className="w-3 h-3" />
            <span>Ir al Chat</span>
          </button>
        )}
      </div>
    </div>
  );
};
