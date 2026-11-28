import React, { useMemo, useRef, useState } from 'react';
import { BusDirection, CorridorId } from '../../types';
import { isZarateLujanEvent } from '../../data/zarateLujanRoute';
import { isZarateEscobarEvent } from '../../data/zarateEscobarRoute';

export interface BusActivitySample {
  id?: string;
  direction?: BusDirection | string;
  corridor?: CorridorId;
  routeId?: string;
  ruta?: string;
  createdAtMs?: number;
}

interface BusActivityMicroChartProps {
  events: BusActivitySample[];
  nowTs: number;
  activeCorridor?: CorridorId;
}

interface HourBucket {
  hour: number;
  label: string;
  haciaZarate: number; // Origen -> Zárate
  haciaReturn: number; // Zárate -> Malvinas | Zárate -> Luján
}

function buildSmoothSvgPath(points: Array<{ x: number; y: number }>, minY: number, maxY: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  const clampY = (val: number) => Math.max(minY, Math.min(maxY, val));
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = clampY(p2.y - (p3.y - p1.y) / 6);

    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export const BusActivityMicroChart: React.FC<BusActivityMicroChartProps> = ({
  events,
  nowTs,
  activeCorridor = 'zarate-campana',
}) => {
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const [seriesFilter, setSeriesFilter] = useState<'all' | 'zarate' | 'return'>('all');
  const svgRef = useRef<SVGSVGElement | null>(null);

  const isZarateLujan = activeCorridor === 'zarate-lujan';
  const isZarateEscobar = activeCorridor === 'zarate-escobar';
  const currentHour = new Date(nowTs).getHours();

  const zarateColor = isZarateLujan ? '#E879F9' : isZarateEscobar ? '#34D399' : '#FB7185';
  const returnColor = isZarateLujan ? '#A855F7' : isZarateEscobar ? '#2DD4BF' : '#38BDF8';
  const zarateLabel = isZarateLujan
    ? 'Luján→Zárate'
    : isZarateEscobar
    ? 'Escobar→Zárate'
    : 'Malvinas→Zárate';
  const returnLabel = isZarateLujan
    ? 'Zárate→Luján'
    : isZarateEscobar
    ? 'Zárate→Escobar'
    : 'Zárate→Malvinas';
  const returnDestShort = isZarateLujan
    ? 'A Luján'
    : isZarateEscobar
    ? 'A Escobar'
    : 'A Malvinas';

  const { buckets, totalZarate, totalReturn, maxCount, peakHour } = useMemo(() => {
    const hours: HourBucket[] = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      haciaZarate: 0,
      haciaReturn: 0,
    }));

    const cutoffMs = nowTs - 24 * 60 * 60 * 1000;
    const seenKeys = new Set<string>();

    events.forEach((ev, idx) => {
      const ts = ev.createdAtMs;
      if (typeof ts !== 'number' || !Number.isFinite(ts)) return;
      if (ts < cutoffMs || ts > nowTs + 60000) return;

      const evCorridor: CorridorId =
        ev.corridor === 'zarate-lujan' || isZarateLujanEvent(ev)
          ? 'zarate-lujan'
          : ev.corridor === 'zarate-escobar' || isZarateEscobarEvent(ev)
          ? 'zarate-escobar'
          : 'zarate-campana';
      if (evCorridor !== activeCorridor) return;

      const isZarate = ev.direction === 'hacia_zarate';
      const isReturn = isZarateLujan
        ? ev.direction === 'hacia_lujan'
        : isZarateEscobar
        ? ev.direction === 'hacia_escobar'
        : ev.direction === 'hacia_malvinas';
      if (!isZarate && !isReturn) return;

      const dedupKey = ev.id
        ? `${ev.id}_${isZarate ? 'z' : 'r'}`
        : `${Math.floor(ts / 2000)}_${isZarate ? 'z' : 'r'}_${idx}`;
      if (seenKeys.has(dedupKey)) return;
      seenKeys.add(dedupKey);

      const h = new Date(ts).getHours();
      if (h >= 0 && h < 24) {
        if (isZarate) hours[h].haciaZarate += 1;
        if (isReturn) hours[h].haciaReturn += 1;
      }
    });

    let sumZ = 0;
    let sumR = 0;
    let maxVal = 0;
    let bestHour = -1;
    let bestHourTotal = 0;

    hours.forEach((b) => {
      sumZ += b.haciaZarate;
      sumR += b.haciaReturn;
      maxVal = Math.max(maxVal, b.haciaZarate, b.haciaReturn);
      const totalH = b.haciaZarate + b.haciaReturn;
      if (totalH > bestHourTotal) {
        bestHourTotal = totalH;
        bestHour = b.hour;
      }
    });

    return {
      buckets: hours,
      totalZarate: sumZ,
      totalReturn: sumR,
      maxCount: Math.max(2, maxVal),
      peakHour: bestHourTotal > 0 ? bestHour : null,
    };
  }, [events, nowTs, activeCorridor, isZarateLujan, isZarateEscobar]);

  const SVG_W = 360;
  const SVG_H = 72;
  const PAD_L = 4;
  const PAD_R = 4;
  const PAD_T = 7;
  const PAD_B = 5;
  const PLOT_W = SVG_W - PAD_L - PAD_R;
  const PLOT_H = SVG_H - PAD_T - PAD_B;
  const BASELINE_Y = PAD_T + PLOT_H;

  const getX = (hourIdx: number) => PAD_L + (hourIdx / 23) * PLOT_W;
  const getY = (val: number) => BASELINE_Y - (val / maxCount) * PLOT_H;

  const zaratePoints = useMemo(
    () => buckets.map((b) => ({ x: getX(b.hour), y: getY(b.haciaZarate) })),
    [buckets, maxCount]
  );
  const returnPoints = useMemo(
    () => buckets.map((b) => ({ x: getX(b.hour), y: getY(b.haciaReturn) })),
    [buckets, maxCount]
  );

  const zarateLinePath = useMemo(
    () => buildSmoothSvgPath(zaratePoints, PAD_T, BASELINE_Y),
    [zaratePoints]
  );
  const returnLinePath = useMemo(
    () => buildSmoothSvgPath(returnPoints, PAD_T, BASELINE_Y),
    [returnPoints]
  );

  const zarateAreaPath = useMemo(() => {
    if (!zarateLinePath || zaratePoints.length === 0) return '';
    return `${zarateLinePath} L ${zaratePoints[zaratePoints.length - 1].x.toFixed(2)} ${BASELINE_Y.toFixed(2)} L ${zaratePoints[0].x.toFixed(2)} ${BASELINE_Y.toFixed(2)} Z`;
  }, [zarateLinePath, zaratePoints]);

  const returnAreaPath = useMemo(() => {
    if (!returnLinePath || returnPoints.length === 0) return '';
    return `${returnLinePath} L ${returnPoints[returnPoints.length - 1].x.toFixed(2)} ${BASELINE_Y.toFixed(2)} L ${returnPoints[0].x.toFixed(2)} ${BASELINE_Y.toFixed(2)} Z`;
  }, [returnLinePath, returnPoints]);

  const handleScrub = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relX = ((clientX - rect.left) / rect.width) * SVG_W;
    const ratio = Math.max(0, Math.min(1, (relX - PAD_L) / PLOT_W));
    setHoveredHour(Math.round(ratio * 23));
  };

  const activeBucket = hoveredHour !== null ? buckets[hoveredHour] : null;

  const showZarate = seriesFilter === 'all' || seriesFilter === 'zarate';
  const showReturn = seriesFilter === 'all' || seriesFilter === 'return';

  return (
    <div
      className="rounded-xl bg-[#090B10] border border-white/10 px-2.5 pt-2 pb-1.5 select-none"
      aria-label={`Gráfico analítico: Actividad de viajes en colectivo (${zarateLabel} y ${returnLabel}) en 24 horas`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-1">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="text-[10.5px] sm:text-[11px] font-bold tracking-tight text-white truncate">
            {isZarateLujan
              ? 'Actividad Zárate ↔ Luján'
              : isZarateEscobar
              ? 'Actividad Zárate ↔ Escobar'
              : 'Actividad de Viajes en Colectivo'}
          </span>
          <span className="text-[9px] font-mono tabular-nums text-[#7C8594] shrink-0">
            24 hs
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSeriesFilter((prev) => (prev === 'zarate' ? 'all' : 'zarate'))}
            title={`${zarateLabel} · Tocá para destacar`}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold transition-opacity cursor-pointer border ${
              seriesFilter === 'return'
                ? 'opacity-40 border-transparent bg-transparent'
                : isZarateLujan
                ? 'border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-200'
                : isZarateEscobar
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-400/25 bg-rose-500/10 text-rose-200'
            }`}
          >
            <span
              className="w-2 h-0.5 rounded-full shrink-0"
              style={{ backgroundColor: zarateColor }}
            />
            <span className="whitespace-nowrap">{zarateLabel}</span>
            <span
              className={`font-mono tabular-nums font-bold ${
                isZarateLujan
                  ? 'text-fuchsia-300'
                  : isZarateEscobar
                  ? 'text-emerald-300'
                  : 'text-rose-300'
              }`}
            >
              {totalZarate}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSeriesFilter((prev) => (prev === 'return' ? 'all' : 'return'))}
            title={`${returnLabel} · Tocá para destacar`}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold transition-opacity cursor-pointer border ${
              seriesFilter === 'zarate'
                ? 'opacity-40 border-transparent bg-transparent'
                : isZarateLujan
                ? 'border-purple-400/35 bg-purple-500/15 text-purple-200'
                : isZarateEscobar
                ? 'border-teal-400/35 bg-teal-500/15 text-teal-200'
                : 'border-sky-400/25 bg-sky-500/10 text-sky-200'
            }`}
          >
            <span
              className="w-2 h-0.5 rounded-full shrink-0"
              style={{ backgroundColor: returnColor }}
            />
            <span className="whitespace-nowrap">{returnLabel}</span>
            <span
              className={`font-mono tabular-nums font-bold ${
                isZarateLujan
                  ? 'text-purple-300'
                  : isZarateEscobar
                  ? 'text-teal-300'
                  : 'text-sky-300'
              }`}
            >
              {totalReturn}
            </span>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-[#8B93A3] mb-0.5 px-0.5 min-h-[14px]">
        {activeBucket ? (
          <div className="flex items-center gap-2 text-white/90">
            <span className="text-[#FFF19A] font-bold">{activeBucket.label} hs</span>
            <span className="text-white/30">·</span>
            <span
              className={
                isZarateLujan
                  ? 'text-fuchsia-300'
                  : isZarateEscobar
                  ? 'text-emerald-300'
                  : 'text-rose-300'
              }
            >
              A Zárate: <strong>{activeBucket.haciaZarate}</strong>
            </span>
            <span className="text-white/30">·</span>
            <span
              className={
                isZarateLujan
                  ? 'text-purple-300'
                  : isZarateEscobar
                  ? 'text-teal-300'
                  : 'text-sky-300'
              }
            >
              {returnDestShort}: <strong>{activeBucket.haciaReturn}</strong>
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 truncate text-[#7C8594]">
            <span>Tendencia últimas 24 hs · Tocá para inspeccionar</span>
          </div>
        )}

        <span className="shrink-0 text-[8.5px] text-[#7C8594]">
          {peakHour !== null
            ? `Pico ${String(peakHour).padStart(2, '0')}:00 hs`
            : `Ahora ${String(currentHour).padStart(2, '0')}:00`}
        </span>
      </div>

      <div className="relative w-full">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-[68px] sm:h-[74px] overflow-visible touch-pan-y cursor-crosshair"
          onPointerMove={(e) => handleScrub(e.clientX)}
          onPointerDown={(e) => handleScrub(e.clientX)}
          onPointerLeave={() => setHoveredHour(null)}
          role="img"
          aria-label={`Tendencia horaria de reportes (${zarateLabel} y ${returnLabel}) en 24 horas`}
        >
          <defs>
            <linearGradient id={`uppaGradZarate_${activeCorridor}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={zarateColor} stopOpacity="0.30" />
              <stop offset="100%" stopColor={zarateColor} stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={`uppaGradReturn_${activeCorridor}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={returnColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={returnColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          <line
            x1={PAD_L}
            y1={BASELINE_Y}
            x2={SVG_W - PAD_R}
            y2={BASELINE_Y}
            stroke="rgba(255,255,255,0.10)"
            strokeWidth="1"
          />

          {showReturn && returnAreaPath && (
            <path d={returnAreaPath} fill={`url(#uppaGradReturn_${activeCorridor})`} />
          )}
          {showZarate && zarateAreaPath && (
            <path d={zarateAreaPath} fill={`url(#uppaGradZarate_${activeCorridor})`} />
          )}

          {showReturn && returnLinePath && (
            <path
              d={returnLinePath}
              fill="none"
              stroke={returnColor}
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {showZarate && zarateLinePath && (
            <path
              d={zarateLinePath}
              fill="none"
              stroke={zarateColor}
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {buckets.map((b) => (
            <React.Fragment key={b.hour}>
              {showReturn && b.haciaReturn > 0 && (
                <circle
                  cx={getX(b.hour)}
                  cy={getY(b.haciaReturn)}
                  r={hoveredHour === b.hour ? 3.6 : 2.2}
                  fill={returnColor}
                  stroke="#090B10"
                  strokeWidth="1"
                />
              )}
              {showZarate && b.haciaZarate > 0 && (
                <circle
                  cx={getX(b.hour)}
                  cy={getY(b.haciaZarate)}
                  r={hoveredHour === b.hour ? 3.6 : 2.2}
                  fill={zarateColor}
                  stroke="#090B10"
                  strokeWidth="1"
                />
              )}
            </React.Fragment>
          ))}

          {hoveredHour !== null && (
            <g>
              <line
                x1={getX(hoveredHour)}
                y1={PAD_T}
                x2={getX(hoveredHour)}
                y2={BASELINE_Y}
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="1"
              />
              {showReturn && (
                <circle
                  cx={getX(hoveredHour)}
                  cy={getY(buckets[hoveredHour].haciaReturn)}
                  r="3.5"
                  fill={returnColor}
                  stroke="#090B10"
                  strokeWidth="1.2"
                />
              )}
              {showZarate && (
                <circle
                  cx={getX(hoveredHour)}
                  cy={getY(buckets[hoveredHour].haciaZarate)}
                  r="3.5"
                  fill={zarateColor}
                  stroke="#090B10"
                  strokeWidth="1.2"
                />
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
