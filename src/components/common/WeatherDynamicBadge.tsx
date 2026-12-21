import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  Eye,
  Gauge,
  Moon,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import { GpsWeatherData, WeatherConditionKey } from '../../types';

interface WeatherDynamicBadgeProps {
  weather: GpsWeatherData | null;
  tooltipPlacement?: 'top' | 'bottom';
  tooltipAlign?: 'left' | 'center' | 'right';
  variant?: 'header' | 'banner';
  showExtendedMetrics?: boolean;
}

type WeatherMetricKey = 'temp' | 'rain' | 'wind' | 'humidity' | 'visibility' | 'pressure';

function getTempColorClass(tempC: number): string {
  if (tempC >= 31) return 'text-amber-300';
  if (tempC >= 22) return 'text-[#FFF19A]';
  if (tempC >= 14) return 'text-white';
  return 'text-sky-300';
}

const DynamicConditionIcon: React.FC<{
  conditionKey: WeatherConditionKey;
  isHighRainRisk: boolean;
}> = ({ conditionKey, isHighRainRisk }) => {
  switch (conditionKey) {
    case 'sunny':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-[#FFF19A]"
          animate={{ rotate: [0, 12, 0], scale: [1, 1.07, 1] }}
          transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow-[0_0_6px_rgba(255,241,154,0.55)]" />
        </motion.span>
      );
    case 'night_clear':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-sky-200"
          animate={{ rotate: [-6, 6, -6], opacity: [0.88, 1, 0.88] }}
          transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow-[0_0_5px_rgba(147,197,253,0.45)]" />
        </motion.span>
      );
    case 'partly_cloudy':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-[#FFF19A]"
          animate={{ x: [-1, 1.5, -1], y: [0, -1, 0] }}
          transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
        >
          <CloudSun className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow-[0_0_5px_rgba(255,241,154,0.35)]" />
        </motion.span>
      );
    case 'cloudy':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-slate-200"
          animate={{ x: [-1.5, 1.5, -1.5] }}
          transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Cloud className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </motion.span>
      );
    case 'fog':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-slate-300"
          animate={{ opacity: [0.65, 1, 0.65] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
        >
          <CloudFog className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </motion.span>
      );
    case 'drizzle':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-sky-300"
          animate={{ y: [0, 1.2, 0], opacity: [0.85, 1, 0.85] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        >
          <CloudDrizzle className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow-[0_0_6px_rgba(56,189,248,0.5)]" />
        </motion.span>
      );
    case 'rain':
      return (
        <motion.span
          className={`inline-flex items-center justify-center ${
            isHighRainRisk ? 'text-sky-300' : 'text-sky-200'
          }`}
          animate={{ y: [0, 1.6, 0], scale: [1, 1.08, 1] }}
          transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
        >
          <CloudRain className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow-[0_0_7px_rgba(56,189,248,0.65)]" />
        </motion.span>
      );
    case 'storm':
      return (
        <motion.span
          className="inline-flex items-center justify-center text-amber-300"
          animate={{ scale: [1, 1.1, 1], opacity: [0.82, 1, 0.82] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
        >
          <CloudLightning className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow-[0_0_8px_rgba(251,191,36,0.7)]" />
        </motion.span>
      );
    default:
      return <CloudSun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFF19A]" />;
  }
};

export const WeatherDynamicBadge: React.FC<WeatherDynamicBadgeProps> = ({
  weather,
  tooltipPlacement = 'bottom',
  tooltipAlign = 'right',
  variant = 'header',
  showExtendedMetrics = false,
}) => {
  const [hoveredPart, setHoveredPart] = useState<WeatherMetricKey | null>(null);
  const [pinnedPart, setPinnedPart] = useState<WeatherMetricKey | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pinnedPart) return;
    const handleOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPinnedPart(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [pinnedPart]);

  if (!weather) {
    return null;
  }

  const activePart = hoveredPart || pinnedPart;
  const tempHoverText = `Temperatura actual: ${weather.temperatureC}°C · Sensación ${weather.apparentTemperatureC}°C (${
    weather.source === 'gps' ? 'GPS móvil' : 'Zona actual'
  })`;
  const rainHoverText = `Probabilidad de lluvia: ${weather.rainProbability}% · ${weather.conditionLabel}${
    weather.isHighRainRisk
      ? ' · Recomendado evaluar Transporte Alternativo'
      : weather.willRainSoon
      ? ' · Posible lluvia próxima'
      : ''
  }`;
  const windValueText =
    typeof weather.windSpeedKmh === 'number' ? `${weather.windSpeedKmh} km/h` : '—';
  const humidityValueText =
    typeof weather.humidityPercent === 'number' ? `${weather.humidityPercent}%` : '—';
  const visibilityValueText =
    typeof weather.visibilityKm === 'number'
      ? weather.visibilityKm >= 10
        ? `${Math.round(weather.visibilityKm)} km`
        : `${weather.visibilityKm} km`
      : '—';
  const pressureValueText =
    typeof weather.pressureHpa === 'number' ? `${weather.pressureHpa} hPa` : '—';

  const windHoverText = `Velocidad del viento: ${windValueText}`;
  const humidityHoverText = `Humedad relativa: ${humidityValueText}`;
  const visibilityHoverText =
    typeof weather.visibilityKm === 'number'
      ? `Visibilidad: ${weather.visibilityKm} km (${
          weather.visibilityKm >= 10
            ? 'Óptima'
            : weather.visibilityKm >= 4
            ? 'Moderada'
            : 'Reducida'
        })`
      : 'Visibilidad: Sin dato disponible';
  const pressureHoverText = `Presión atmosférica: ${pressureValueText}`;

  const tooltipPositionClass =
    tooltipPlacement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2';
  const tooltipAlignClass =
    tooltipAlign === 'left'
      ? 'left-0'
      : tooltipAlign === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'right-0';

  if (showExtendedMetrics) {
    const metricTiles: Array<{
      key: WeatherMetricKey;
      label: string;
      hoverText: string;
      value: string;
      valueClass: string;
      tooltipAlignForTile: string;
      tooltipTitle: string;
      tooltipBody: string;
      icon: React.ReactNode;
    }> = [
      {
        key: 'temp',
        label: 'Temp.',
        hoverText: tempHoverText,
        value: `${weather.temperatureC}°C`,
        valueClass: getTempColorClass(weather.temperatureC),
        tooltipAlignForTile: 'left-0',
        tooltipTitle: `Temperatura actual: ${weather.temperatureC}°C`,
        tooltipBody: `Sensación térmica: ${weather.apparentTemperatureC}°C · ${
          weather.source === 'gps' ? 'GPS del móvil' : 'Zona del recorrido'
        }`,
        icon: <Thermometer className={`w-3.5 h-3.5 shrink-0 ${getTempColorClass(weather.temperatureC)}`} />,
      },
      {
        key: 'rain',
        label: 'Lluvia',
        hoverText: rainHoverText,
        value: `${weather.rainProbability}%`,
        valueClass: weather.isHighRainRisk ? 'text-sky-300' : 'text-sky-200',
        tooltipAlignForTile: 'left-0',
        tooltipTitle: `Probabilidad de lluvia: ${weather.rainProbability}%`,
        tooltipBody: `${weather.conditionLabel}${
          weather.precipitationMm > 0 ? ` (${weather.precipitationMm} mm)` : ''
        }`,
        icon: (
          <DynamicConditionIcon
            conditionKey={weather.conditionKey}
            isHighRainRisk={weather.isHighRainRisk}
          />
        ),
      },
      {
        key: 'wind',
        label: 'Viento',
        hoverText: windHoverText,
        value: windValueText,
        valueClass: 'text-cyan-200',
        tooltipAlignForTile: 'left-1/2 -translate-x-1/2',
        tooltipTitle: `Velocidad del viento: ${windValueText}`,
        tooltipBody: 'Viento medido a 10 m de altura sobre el corredor actual.',
        icon: <Wind className="w-3.5 h-3.5 shrink-0 text-cyan-300" />,
      },
      {
        key: 'humidity',
        label: 'Humedad',
        hoverText: humidityHoverText,
        value: humidityValueText,
        valueClass: 'text-sky-200',
        tooltipAlignForTile: 'left-1/2 -translate-x-1/2',
        tooltipTitle: `Humedad relativa: ${humidityValueText}`,
        tooltipBody: 'Nivel de humedad ambiente en tu ubicación o corredor.',
        icon: <Droplets className="w-3.5 h-3.5 shrink-0 text-sky-300" />,
      },
      {
        key: 'visibility',
        label: 'Visib.',
        hoverText: visibilityHoverText,
        value: visibilityValueText,
        valueClass:
          typeof weather.visibilityKm === 'number' && weather.visibilityKm < 4
            ? 'text-amber-300'
            : 'text-[#B7F36B]',
        tooltipAlignForTile: 'right-0',
        tooltipTitle: visibilityHoverText,
        tooltipBody: 'Alcance visual estimado para circulación en ruta y calle.',
        icon: (
          <Eye
            className={`w-3.5 h-3.5 shrink-0 ${
              typeof weather.visibilityKm === 'number' && weather.visibilityKm < 4
                ? 'text-amber-300'
                : 'text-[#B7F36B]'
            }`}
          />
        ),
      },
      {
        key: 'pressure',
        label: 'Presión',
        hoverText: pressureHoverText,
        value: pressureValueText,
        valueClass: 'text-amber-200',
        tooltipAlignForTile: 'right-0',
        tooltipTitle: `Presión atmosférica: ${pressureValueText}`,
        tooltipBody: 'Presión barométrica a nivel del mar en tiempo real.',
        icon: <Gauge className="w-3.5 h-3.5 shrink-0 text-amber-300" />,
      },
    ];

    return (
      <div
        ref={containerRef}
        className="grid grid-cols-6 gap-1 w-full px-1.5 py-1 rounded-xl bg-[#101114]/80 border border-white/12"
      >
        {metricTiles.map((tile) => (
          <div
            key={tile.key}
            className="relative min-w-0"
            onMouseEnter={() => setHoveredPart(tile.key)}
            onMouseLeave={() => setHoveredPart((prev) => (prev === tile.key ? null : prev))}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPinnedPart((prev) => (prev === tile.key ? null : tile.key));
              }}
              onFocus={() => setHoveredPart(tile.key)}
              onBlur={() => setHoveredPart((prev) => (prev === tile.key ? null : prev))}
              title={tile.hoverText}
              aria-label={tile.hoverText}
              className="w-full py-1 px-0.5 rounded-lg hover:bg-white/10 active:scale-95 transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5"
            >
              <span className="h-4 flex items-center justify-center">{tile.icon}</span>
              <span
                className={`font-mono font-black text-[8.5px] sm:text-[9.5px] tabular-nums leading-none whitespace-nowrap ${tile.valueClass}`}
              >
                {tile.value}
              </span>
            </button>

            {activePart === tile.key && (
              <div
                role="tooltip"
                className={`absolute ${tooltipPositionClass} ${tile.tooltipAlignForTile} z-[90] w-48 px-2.5 py-2 rounded-xl bg-[#101114]/95 backdrop-blur-xl border border-[#FFF19A]/45 shadow-[0_10px_28px_rgba(0,0,0,0.85)] text-left pointer-events-none uppa-blur-pop`}
              >
                <p className="text-[11px] font-black text-[#FFF19A] tabular-nums leading-tight">
                  {tile.tooltipTitle}
                </p>
                <p className="text-[10px] text-white/85 mt-0.5 leading-snug">
                  {tile.tooltipBody}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  const wrapperClass =
    variant === 'banner'
      ? 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#101114]/90 border border-white/15 shrink-0'
      : 'inline-flex items-center gap-0.5 sm:gap-1 h-8 sm:h-10 px-1 sm:px-2 rounded-xl bg-white/[0.06] backdrop-blur-md border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] shrink-0';

  return (
    <div ref={containerRef} className={`relative ${wrapperClass}`}>
      {/* Temperatura actual solo en números con hover detallado */}
      <div
        className="relative"
        onMouseEnter={() => setHoveredPart('temp')}
        onMouseLeave={() => setHoveredPart((prev) => (prev === 'temp' ? null : prev))}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setPinnedPart((prev) => (prev === 'temp' ? null : 'temp'));
          }}
          onFocus={() => setHoveredPart('temp')}
          onBlur={() => setHoveredPart((prev) => (prev === 'temp' ? null : prev))}
          title={tempHoverText}
          aria-label={tempHoverText}
          className={`px-1 py-0.5 rounded-md font-mono font-black text-[11px] sm:text-xs tabular-nums leading-none cursor-pointer hover:bg-white/10 transition-colors flex items-center justify-center ${getTempColorClass(
            weather.temperatureC
          )}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={weather.temperatureC}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.2 }}
            >
              {weather.temperatureC}°
            </motion.span>
          </AnimatePresence>
        </button>

        {activePart === 'temp' && (
          <div
            role="tooltip"
            className={`absolute ${tooltipPositionClass} ${tooltipAlignClass} z-[90] w-48 px-2.5 py-2 rounded-xl bg-[#101114]/95 backdrop-blur-xl border border-[#FFF19A]/45 shadow-[0_10px_28px_rgba(0,0,0,0.85)] text-left pointer-events-none uppa-blur-pop`}
          >
            <p className="text-[11px] font-black text-[#FFF19A] tabular-nums leading-tight">
              Temperatura actual: {weather.temperatureC}°C
            </p>
            <p className="text-[10px] text-white/85 mt-0.5 leading-snug">
              Sensación térmica: {weather.apparentTemperatureC}°C ·{' '}
              {weather.source === 'gps' ? 'GPS del móvil' : 'Zona del recorrido'}
            </p>
          </div>
        )}
      </div>

      <span className="h-3.5 w-px bg-white/15 shrink-0" aria-hidden="true" />

      {/* Probabilidad de lluvia y estado del cielo SOLO como icono dinámico animado */}
      <div
        className="relative"
        onMouseEnter={() => setHoveredPart('rain')}
        onMouseLeave={() => setHoveredPart((prev) => (prev === 'rain' ? null : prev))}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setPinnedPart((prev) => (prev === 'rain' ? null : 'rain'));
          }}
          onFocus={() => setHoveredPart('rain')}
          onBlur={() => setHoveredPart((prev) => (prev === 'rain' ? null : prev))}
          title={rainHoverText}
          aria-label={rainHoverText}
          className={`w-5 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
            weather.isHighRainRisk
              ? 'bg-sky-500/20 hover:bg-sky-500/30'
              : 'hover:bg-white/10'
          }`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={weather.conditionKey}
              initial={{ opacity: 0, scale: 0.65, rotate: -18, filter: 'blur(3px)' }}
              animate={{ opacity: 1, scale: 1, rotate: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.65, rotate: 18, filter: 'blur(3px)' }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="inline-flex items-center justify-center"
            >
              <DynamicConditionIcon
                conditionKey={weather.conditionKey}
                isHighRainRisk={weather.isHighRainRisk}
              />
            </motion.span>
          </AnimatePresence>
        </button>

        {activePart === 'rain' && (
          <div
            role="tooltip"
            className={`absolute ${tooltipPositionClass} ${tooltipAlignClass} z-[90] w-56 px-2.5 py-2 rounded-xl bg-[#101114]/95 backdrop-blur-xl border ${
              weather.isHighRainRisk ? 'border-sky-400/60' : 'border-white/25'
            } shadow-[0_10px_28px_rgba(0,0,0,0.85)] text-left pointer-events-none uppa-blur-pop`}
          >
            <p className="text-[11px] font-black text-sky-300 tabular-nums leading-tight">
              Probabilidad de lluvia: {weather.rainProbability}%
            </p>
            <p className="text-[10px] text-white/90 mt-0.5 leading-snug">
              Estado actual: {weather.conditionLabel}
              {weather.precipitationMm > 0 ? ` (${weather.precipitationMm} mm)` : ''}
            </p>
            {(weather.isHighRainRisk || weather.willRainSoon) && (
              <p className="text-[10px] font-bold text-[#FFF19A] mt-1 leading-snug">
                {weather.isHighRainRisk
                  ? 'Lluvia activa o alta: considerá Transporte Alternativo.'
                  : 'Posible lluvia próxima: prevení tu viaje.'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
