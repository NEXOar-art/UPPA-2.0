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
  CloudRain,
  Briefcase,
  MapPin,
  Navigation,
  Layers,
  StickyNote,
} from 'lucide-react';
import { GpsWeatherData } from '../../types';
import { LiveCommunitySentimentReport } from '../../utils/sentiment';
import { ColectoraTrafficStatus } from '../../utils/colectoraTraffic';
import { MobilityClusterAnalysis } from '../../utils/mobilityClusterEngine';
import {
  AnonymizedWorkTrip,
  GeminiMobilityInsightData,
} from '../../services/aiMobilityService';

export interface ContextualNewsSnapshot {
  rotondaLive: ColectoraTrafficStatus;
  weather: GpsWeatherData | null;
  sharedDestinations: string[];
  workTrips: AnonymizedWorkTrip[];
  activeAutoCount: number;
  activeMotoCount: number;
  criticalRouteWarning: string | null;
  rainProviderReassurance: string | null;
  clusterAnalysis?: MobilityClusterAnalysis;
}

interface AiMobilitySafetyDetailsProps {
  corridorTitle: string;
  report: LiveCommunitySentimentReport;
  geminiInsight: GeminiMobilityInsightData | null;
  geminiLoading?: boolean;
  geminiError?: string | null;
  contextualSnapshot?: ContextualNewsSnapshot;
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
  contextualSnapshot,
  onRequestSharedAlternative,
  onOpenTaxis,
  onOpenChat,
  onClose,
  showChatButton = false,
}) => {
  const { aiMobilityAdvisory: advisory } = report;

  const weather = contextualSnapshot?.weather ?? null;
  const rotondaLive = contextualSnapshot?.rotondaLive;
  const clusterAnalysis = contextualSnapshot?.clusterAnalysis;
  const sharedDestinations = contextualSnapshot?.sharedDestinations ?? [];
  const workTrips = contextualSnapshot?.workTrips ?? [];
  const realUserNotes = clusterAnalysis?.realUserNotes ?? [];
  const hiddenPatterns = clusterAnalysis?.hiddenPatterns ?? [];
  const activeAutoCount = contextualSnapshot?.activeAutoCount ?? advisory.availableAutoCount;
  const activeMotoCount = contextualSnapshot?.activeMotoCount ?? advisory.availableMotoCount;
  const totalActiveProviders = activeAutoCount + activeMotoCount;

  const isRotondaImpacted =
    rotondaLive?.stage === 'severa' || rotondaLive?.stage === 'denso';
  const isRainRelevant = Boolean(
    weather && (weather.isRaining || weather.isHighRainRisk || weather.rainProbability >= 45)
  );
  const hasSharedOrWork = sharedDestinations.length > 0 || workTrips.length > 0;

  const effectiveSafetyText =
    geminiInsight?.safetyRecommendation ||
    clusterAnalysis?.reassuranceHeadline ||
    advisory.safetyMessage;
  const effectiveTrafficAdvice =
    geminiInsight?.trafficRouteAdvice || contextualSnapshot?.criticalRouteWarning || null;
  const effectiveWeatherAdvice =
    geminiInsight?.weatherAdvisory || contextualSnapshot?.rainProviderReassurance || null;
  const effectiveCombinedTip = hasSharedOrWork
    ? geminiInsight?.sharedOpportunityTip ||
      geminiInsight?.combinedPlanTip ||
      'Destinos vigentes publicados por usuarios reales en este momento. Tocá un destino para explorar Viaje Compartido.'
    : 'En este instante no hay destinos de Viaje Compartido ni Laborales publicados en vivo. Podés abrir Viaje Compartido para publicar o consultar disponibilidad.';

  const isCriticalOverall =
    report.tone === 'critico' ||
    geminiInsight?.severity === 'critical' ||
    rotondaLive?.stage === 'severa' ||
    Boolean(contextualSnapshot?.criticalRouteWarning) ||
    hiddenPatterns.some((p) => p.severity === 'critical');

  const showAlternativeHighlight =
    isCriticalOverall ||
    advisory.hasDisruption ||
    isRainRelevant ||
    Boolean(geminiInsight?.suggestAlternativeTransport) ||
    Boolean(geminiInsight?.suggestSharedRide);

  return (
    <div className="px-2.5 py-2 space-y-2 bg-[#101114]/95 rounded-b-xl text-white">
      {/* Cabecera de métricas reales acumuladas de todas las fuentes */}
      <div className="flex items-center justify-between gap-2 text-[10px] tabular-nums flex-wrap">
        <span className="font-news-banner font-bold text-[#9299A5] flex items-center gap-1.5 flex-wrap">
          <span>
            {corridorTitle} · {report.evaluatedChatCount} chat
            {report.activeEventsCount > 0 ? ` + ${report.activeEventsCount} ev.` : ''}
            {realUserNotes.length > 0 ? ` + ${realUserNotes.length} notas` : ''}
          </span>
          {geminiInsight ? (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-sky-200 font-black text-[9px] uppercase tracking-wider">
              INFO 24/7 · Multifuente
            </span>
          ) : geminiLoading ? (
            <span className="text-[9.5px] text-[#FFF19A] animate-pulse font-bold">
              Agrupando fuentes reales...
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-white/10 border border-white/20 text-white/85 font-black text-[9px] uppercase tracking-wider">
              INFO 24/7 · Verificado
            </span>
          )}
        </span>
        {report.score !== null && (
          <span className="font-mono font-bold text-white/90">
            Índice {report.score}/100
          </span>
        )}
      </div>

      {/* 0. PATRONES OCULTOS DETECTADOS POR CLUSTERING MULTIFUENTE */}
      {hiddenPatterns.length > 0 && (
        <div className="p-2.5 rounded-xl border border-indigo-400/45 bg-gradient-to-br from-indigo-950/35 via-[#151822] to-[#111319] space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-news-banner text-[11px] font-extrabold text-indigo-200 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
              <span>Patrones Detectados · Guía 24/7</span>
            </span>
            <span className="text-[9.5px] font-mono font-bold text-indigo-300">
              {clusterAnalysis?.totalAccumulatedSignals || 0} señales reales
            </span>
          </div>
          <div className="space-y-1.5">
            {hiddenPatterns.slice(0, 3).map((pat) => (
              <div
                key={pat.id}
                className={`p-2 rounded-lg border text-[10.5px] leading-snug space-y-0.5 ${
                  pat.severity === 'critical'
                    ? 'bg-rose-950/55 border-rose-500/65 text-rose-100'
                    : pat.severity === 'alert'
                    ? 'bg-amber-950/45 border-amber-400/55 text-amber-100'
                    : pat.severity === 'opportunity'
                    ? 'bg-cyan-950/45 border-cyan-400/55 text-cyan-100'
                    : 'bg-[#181B20] border-white/15 text-white/90'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 flex-wrap">
                  <span
                    className={`font-news-banner px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider ${
                      pat.severity === 'critical'
                        ? 'bg-rose-600 text-white'
                        : pat.severity === 'alert'
                        ? 'bg-amber-400 text-[#101114]'
                        : pat.severity === 'opportunity'
                        ? 'bg-cyan-400 text-[#101114]'
                        : 'bg-[#FFF19A] text-[#101114]'
                    }`}
                  >
                    {pat.tag}
                  </span>
                  <span className="text-[9px] font-mono text-white/70">
                    {pat.clusterSize} señal{pat.clusterSize === 1 ? '' : 'es'} ({pat.sources.join(' + ')})
                  </span>
                </div>
                <p className="font-news-banner font-extrabold text-white text-[11px]">
                  {pat.headline}
                </p>
                <p className="text-white/85">{pat.guidanceText}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1. BLOQUE CRÍTICO DE TRÁNSITO Y RECORRIDO (Rotonda McDonald's, cortes, eventos, demoras reales) */}
      {(effectiveTrafficAdvice || isRotondaImpacted || advisory.hasDisruption) && (
        <div
          className={`p-2.5 rounded-xl border space-y-1.5 ${
            isCriticalOverall
              ? 'bg-gradient-to-br from-rose-600/20 via-[#1E1216] to-[#141115] border-rose-500/75 shadow-[0_0_18px_rgba(244,63,94,0.22)]'
              : 'bg-gradient-to-br from-amber-500/12 via-[#181B20] to-[#14161A] border-amber-400/55'
          }`}
        >
          <div className="flex items-start gap-2">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                isCriticalOverall
                  ? 'bg-rose-600 border-rose-300 text-white'
                  : 'bg-amber-400/25 border-amber-300/60 text-amber-200'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`font-news-banner px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                    isCriticalOverall
                      ? 'bg-rose-600 text-white'
                      : 'bg-amber-400 text-[#101114]'
                  }`}
                >
                  {isCriticalOverall ? 'Alerta Crítica de Recorrido' : 'Novedad de Tránsito'}
                </span>
                {rotondaLive && (
                  <span className="text-[10px] font-bold text-white/85">
                    Rotonda: {rotondaLive.shortLabel}
                  </span>
                )}
              </div>
              <p className="font-news-banner text-[11.5px] font-extrabold text-white leading-snug">
                {effectiveTrafficAdvice || advisory.disruptionTitle}
              </p>
              <p className="text-[10.5px] text-white/85 leading-snug">
                {effectiveSafetyText}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 2. BLOQUE CLIMA, RESGUARDO Y PRESTADORES REALES ACTIVOS */}
      <div
        className={`p-2.5 rounded-xl border space-y-2 ${
          isRainRelevant
            ? 'bg-gradient-to-br from-sky-500/15 via-[#131922] to-[#12161C] border-sky-400/60 shadow-[0_0_16px_rgba(56,189,248,0.16)]'
            : showAlternativeHighlight
            ? 'bg-[#181B20] border-amber-400/35'
            : 'bg-gradient-to-br from-[#181B20] to-emerald-500/[0.06] border-[#B7F36B]/35'
        }`}
      >
        <div className="flex items-start gap-2">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
              isRainRelevant
                ? 'bg-sky-500/25 border-sky-300/65 text-sky-200'
                : 'bg-[#B7F36B]/20 border-[#B7F36B]/50 text-[#B7F36B]'
            }`}
          >
            {isRainRelevant ? (
              <CloudRain className="w-3.5 h-3.5" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-news-banner text-[11px] font-extrabold text-white">
                {isRainRelevant && weather
                  ? `${weather.isRaining ? 'Llueve ahora' : 'Probabilidad alta de lluvia'} (${weather.rainProbability}% · ${weather.temperatureC}°C)`
                  : 'Resguardo y Prestadores Activos'}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                  totalActiveProviders > 0
                    ? 'bg-[#B7F36B]/20 text-[#B7F36B] border border-[#B7F36B]/45'
                    : 'bg-amber-500/20 text-amber-200 border border-amber-400/45'
                }`}
              >
                {totalActiveProviders > 0
                  ? `${totalActiveProviders} en servicio`
                  : 'Sin libres ahora'}
              </span>
            </div>
            <p className="text-[10.5px] text-white/90 leading-snug">
              {effectiveWeatherAdvice ||
                (totalActiveProviders > 0
                  ? `Para tu tranquilidad, hay ${activeAutoCount} Auto Taxi y ${activeMotoCount} Moto Taxi reales activos en servicio en la red.`
                  : 'En este instante no hay prestadores desocupados visibles; podés emitir tu solicitud prioritaria en Taxis & Motos.')}
            </p>
          </div>
        </div>

        {/* Contadores reales de Auto, Moto y Viajantes vigentes */}
        <div className="grid grid-cols-3 gap-1.5 text-[10px] tabular-nums">
          <div className="px-2 py-1.5 rounded-lg bg-[#101114]/90 border border-white/10 flex items-center gap-1.5">
            <Car className="w-3.5 h-3.5 text-[#B7F36B] shrink-0" />
            <span className="truncate font-bold text-white">
              {activeAutoCount} Auto{activeAutoCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="px-2 py-1.5 rounded-lg bg-[#101114]/90 border border-white/10 flex items-center gap-1.5">
            <Bike className="w-3.5 h-3.5 text-[#FFF19A] shrink-0" />
            <span className="truncate font-bold text-white">
              {activeMotoCount} Moto{activeMotoCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="px-2 py-1.5 rounded-lg bg-[#101114]/90 border border-sky-400/30 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="truncate font-bold text-sky-200">
              {advisory.activeViajantesCount} Viajante{advisory.activeViajantesCount === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {advisory.featuredProvider && (
          <div className="px-2 py-1 rounded-lg bg-[#101114]/80 border border-[#B7F36B]/30 flex items-center justify-between gap-2 text-[10px]">
            <span className="text-[#B7F36B] font-bold truncate">
              Disponible: {advisory.featuredProvider.name} · {advisory.featuredProvider.vehicleModel}
            </span>
            <span className="font-mono font-black text-white/90 shrink-0">
              {advisory.featuredProvider.seats} pl.
              {advisory.featuredProvider.safetyIndex !== null
                ? ` · ${advisory.featuredProvider.safetyIndex}% seg.`
                : ''}
            </span>
          </div>
        )}
      </div>

      {/* 3. BLOQUE VIAJE COMPARTIDO Y DESTINOS LABORALES REALES (SOLO DESTINOS VIGENTES, CERO INVENCIÓN) */}
      <div
        className={`p-2.5 rounded-xl border space-y-2 ${
          hasSharedOrWork
            ? 'bg-gradient-to-br from-cyan-500/12 via-[#131A22] to-[#121418] border-cyan-400/55'
            : 'bg-[#181B20] border-white/12'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-news-banner text-[11px] font-extrabold text-cyan-200 flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span>Destinos Reales · Viaje Compartido</span>
          </span>
          {hasSharedOrWork && (
            <span className="px-1.5 py-0.5 rounded bg-cyan-400 text-[#101114] text-[9px] font-black uppercase tracking-wider">
              Vigentes Ahora
            </span>
          )}
        </div>

        {sharedDestinations.length > 0 && (
          <div className="space-y-1">
            <p className="text-[9.5px] font-black uppercase tracking-wider text-cyan-300">
              Destinos reales publicados para compartir:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {sharedDestinations.map((dest) => (
                <button
                  key={dest}
                  type="button"
                  onClick={onRequestSharedAlternative}
                  className="px-2 py-1 rounded-lg bg-[#101114]/90 border border-cyan-400/45 hover:border-cyan-200 text-cyan-100 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <MapPin className="w-3 h-3 text-cyan-300 shrink-0" />
                  <span>{dest}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {workTrips.length > 0 && (
          <div className="space-y-1">
            <p className="text-[9.5px] font-black uppercase tracking-wider text-[#FFF19A]">
              Destinos laborales reales publicados:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {workTrips.map((wt, idx) => {
                const label =
                  wt.empresaDestino && wt.destino && wt.empresaDestino !== wt.destino
                    ? `${wt.empresaDestino} · ${wt.destino}`
                    : wt.empresaDestino || wt.destino;
                return (
                  <button
                    key={`${label}_${idx}`}
                    type="button"
                    onClick={onRequestSharedAlternative}
                    className="px-2 py-1 rounded-lg bg-[#101114]/90 border border-[#FFF19A]/45 hover:border-[#FFF19A] text-[#FFF19A] text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Briefcase className="w-3 h-3 text-[#FFF19A] shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {realUserNotes.length > 0 && (
          <div className="space-y-1">
            <p className="text-[9.5px] font-black uppercase tracking-wider text-white/75 flex items-center gap-1">
              <StickyNote className="w-3 h-3 text-[#FFF19A]" />
              <span>Notas reales registradas por usuarios:</span>
            </p>
            <div className="space-y-1">
              {realUserNotes.map((nota, idx) => (
                <div
                  key={`nota_${idx}`}
                  className="px-2 py-1 rounded-lg bg-[#101114]/85 border border-white/10 text-[10px] text-white/90"
                >
                  "{nota}"
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="p-2 rounded-lg bg-[#101114]/80 border border-white/10 text-[10.5px] text-[#FFF19A]/95 leading-snug flex items-start gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#FFF19A] shrink-0 mt-0.5" />
          <span>{effectiveCombinedTip}</span>
        </div>

        {(onRequestSharedAlternative || onOpenTaxis) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {onRequestSharedAlternative && (
              <button
                type="button"
                onClick={onRequestSharedAlternative}
                className="flex-1 min-w-[175px] min-h-[36px] px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#B7F36B] to-emerald-400 text-[#101114] font-black text-[10.5px] flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-105 active:scale-95 transition-all shadow-sm"
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {hasSharedOrWork
                    ? 'Explorar Viaje Compartido (-Tarifa)'
                    : 'Pedir Viaje + Compartido (-Tarifa)'}
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
            {onOpenTaxis && (
              <button
                type="button"
                onClick={onOpenTaxis}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#202329] hover:border-[#FFF19A] border border-white/20 text-white font-bold text-[10.5px] flex items-center justify-center gap-1 cursor-pointer transition-colors"
              >
                <Car className="w-3.5 h-3.5 text-[#FFF19A]" />
                <span>
                  Ver Prestadores ({totalActiveProviders})
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4. HALLAZGOS REALES DETECTADOS EN EL CHAT Y MAPA */}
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
          Nota servicio Gemini: {geminiError}
        </p>
      )}

      <div className="pt-0.5 flex items-center justify-between gap-2">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="text-[10px] font-bold text-[#9299A5] hover:text-white cursor-pointer"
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
            className="px-2.5 py-1 rounded-lg bg-[#FFF19A] text-[#101114] font-black text-[10.5px] flex items-center gap-1 cursor-pointer hover:brightness-95"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Ir al Chat</span>
          </button>
        )}
      </div>
    </div>
  );
};
