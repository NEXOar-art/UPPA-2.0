import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CarTaxiFront,
  CloudSun,
  Newspaper,
  ShieldCheck,
  Truck,
} from 'lucide-react';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface BranchHub {
  id: string;
  pos: Vec3;
  color: string;
}

interface SuggestionNode {
  id: string;
  label: string;
  query: string;
  branchId: string;
  pos: Vec3;
  color: string;
  textColor: string;
  borderColor: string;
  glowColor: string;
  glowStrong: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const BRANCH_HUBS: BranchHub[] = [
  { id: 'top', pos: { x: 0, y: -0.44, z: 0.24 }, color: '#0284c7' },
  { id: 'left', pos: { x: -0.54, y: 0.02, z: 0.26 }, color: '#059669' },
  { id: 'right', pos: { x: 0.54, y: -0.02, z: -0.26 }, color: '#ea580c' },
  { id: 'bottom', pos: { x: 0, y: 0.44, z: -0.22 }, color: '#4f46e5' },
];

const SUGGESTION_NODES: SuggestionNode[] = [
  {
    id: 'clima',
    label: 'Resumen del clima',
    query: 'Resumen del clima',
    branchId: 'top',
    pos: { x: -0.56, y: -0.78, z: 0.48 },
    color: '#0284c7',
    textColor: 'text-sky-950',
    borderColor: 'border-sky-300/90',
    glowColor: 'rgba(2,132,199,0.24)',
    glowStrong: 'rgba(14,165,233,0.58)',
    Icon: CloudSun,
  },
  {
    id: 'taxi',
    label: '¿Hay servicio de taxi?',
    query: '¿Hay servicio de taxi?',
    branchId: 'top',
    pos: { x: 0.56, y: -0.76, z: -0.44 },
    color: '#d97706',
    textColor: 'text-amber-950',
    borderColor: 'border-amber-300/90',
    glowColor: 'rgba(217,119,6,0.24)',
    glowStrong: 'rgba(245,158,11,0.58)',
    Icon: CarTaxiFront,
  },
  {
    id: 'flete_delivery',
    label: 'Flete, Delivery',
    query: '¿Hay servicio de flete o delivery?',
    branchId: 'top',
    pos: { x: 0.02, y: -0.94, z: 0.14 },
    color: '#e11d48',
    textColor: 'text-rose-950',
    borderColor: 'border-rose-300/90',
    glowColor: 'rgba(225,29,72,0.24)',
    glowStrong: 'rgba(244,63,94,0.58)',
    Icon: Truck,
  },
  {
    id: 'campana360',
    label: 'Diario Campana 360',
    query: 'Resumen de noticias de Campana 360',
    branchId: 'left',
    pos: { x: -0.96, y: -0.24, z: 0.44 },
    color: '#059669',
    textColor: 'text-emerald-950',
    borderColor: 'border-emerald-300/90',
    glowColor: 'rgba(5,150,105,0.24)',
    glowStrong: 'rgba(16,185,129,0.58)',
    Icon: Newspaper,
  },
  {
    id: 'escobar',
    label: 'Diario de Escobar',
    query: '¿Qué dice el diario de Escobar?',
    branchId: 'left',
    pos: { x: -0.92, y: 0.34, z: -0.54 },
    color: '#0d9488',
    textColor: 'text-teal-950',
    borderColor: 'border-teal-300/90',
    glowColor: 'rgba(13,148,136,0.24)',
    glowStrong: 'rgba(20,184,166,0.58)',
    Icon: Newspaper,
  },
  {
    id: 'zarate',
    label: 'Diario de Zárate',
    query: '¿Qué dice el diario de Zárate?',
    branchId: 'right',
    pos: { x: 0.96, y: -0.24, z: -0.44 },
    color: '#ea580c',
    textColor: 'text-orange-950',
    borderColor: 'border-orange-300/90',
    glowColor: 'rgba(234,88,12,0.24)',
    glowStrong: 'rgba(249,115,22,0.58)',
    Icon: Newspaper,
  },
  {
    id: 'lujan',
    label: 'Diario de Luján',
    query: '¿Qué dice el diario de Luján?',
    branchId: 'right',
    pos: { x: 0.92, y: 0.34, z: 0.54 },
    color: '#0891b2',
    textColor: 'text-cyan-950',
    borderColor: 'border-cyan-300/90',
    glowColor: 'rgba(8,145,178,0.24)',
    glowStrong: 'rgba(6,182,212,0.58)',
    Icon: Newspaper,
  },
  {
    id: 'infobae',
    label: 'Infobae',
    query: 'Resumen de información de Infobae',
    branchId: 'bottom',
    pos: { x: -0.52, y: 0.80, z: 0.46 },
    color: '#4f46e5',
    textColor: 'text-indigo-950',
    borderColor: 'border-indigo-300/90',
    glowColor: 'rgba(79,70,229,0.24)',
    glowStrong: 'rgba(99,102,241,0.58)',
    Icon: Newspaper,
  },
  {
    id: 'politicas',
    label: 'Políticas y descargos',
    query: 'Políticas y descargos',
    branchId: 'bottom',
    pos: { x: 0.56, y: 0.78, z: -0.48 },
    color: '#475569',
    textColor: 'text-slate-900',
    borderColor: 'border-slate-300/95',
    glowColor: 'rgba(51,65,85,0.20)',
    glowStrong: 'rgba(100,116,139,0.55)',
    Icon: ShieldCheck,
  },
];

const CROSS_EDGES: Array<[string, string]> = [
  ['clima', 'flete_delivery'],
  ['flete_delivery', 'taxi'],
  ['clima', 'campana360'],
  ['taxi', 'zarate'],
  ['campana360', 'escobar'],
  ['zarate', 'lujan'],
  ['escobar', 'infobae'],
  ['lujan', 'politicas'],
  ['infobae', 'politicas'],
  ['campana360', 'lujan'],
  ['zarate', 'infobae'],
];

interface ProjectedPoint {
  sx: number;
  sy: number;
  sz: number;
  scale: number;
  opacity: number;
  zIndex: number;
}

interface ProjectionFrame {
  hubs: Record<string, ProjectedPoint>;
  nodes: Record<string, ProjectedPoint>;
  root: ProjectedPoint;
  pulseTime: number;
}

const MAGNETIC_RADIUS = 148;
const MAGNETIC_MAX_PULL = 18;

function projectPoint(
  p: Vec3,
  yaw: number,
  pitch: number,
  zoom: number,
  width: number,
  height: number
): ProjectedPoint {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const x1 = p.x * cosY + p.z * sinY;
  const z1 = -p.x * sinY + p.z * cosY;
  const y2 = p.y * cosP - z1 * sinP;
  const z2 = p.y * sinP + z1 * cosP;

  const focal = 3.15;
  const depthFactor = focal / Math.max(1.2, focal - z2 * 0.92 * zoom);

  const radiusX = Math.min(width * 0.36, 260) * zoom;
  const radiusY = Math.min(height * 0.40, 92) * zoom;

  const sx = width / 2 + x1 * radiusX * depthFactor;
  const sy = height / 2 + y2 * radiusY * depthFactor;

  const normDepth = Math.max(-1, Math.min(1, z2));
  const scale = 0.78 + ((normDepth + 1) / 2) * 0.34;
  const opacity = 0.56 + ((normDepth + 1) / 2) * 0.44;
  const zIndex = Math.round(100 + normDepth * 90);

  return { sx, sy, sz: normDepth, scale, opacity, zIndex };
}

function computeFrame(
  yaw: number,
  pitch: number,
  zoom: number,
  width: number,
  height: number,
  magnetOffsets: Record<string, { dx: number; dy: number }>,
  pulseTime: number
): ProjectionFrame {
  const hubs: Record<string, ProjectedPoint> = {};
  for (const h of BRANCH_HUBS) {
    hubs[h.id] = projectPoint(h.pos, yaw, pitch, zoom, width, height);
  }
  const nodes: Record<string, ProjectedPoint> = {};
  for (const n of SUGGESTION_NODES) {
    const base = projectPoint(n.pos, yaw, pitch, zoom, width, height);
    const off = magnetOffsets[n.id];
    nodes[n.id] = off
      ? { ...base, sx: base.sx + off.dx, sy: base.sy + off.dy }
      : base;
  }
  const root = projectPoint({ x: 0, y: 0, z: 0 }, yaw, pitch, zoom, width, height);
  return { hubs, nodes, root, pulseTime };
}

interface AssistantSuggestionGraph3DProps {
  dimmed?: boolean;
  onSelectQuery: (query: string) => void;
}

export const AssistantSuggestionGraph3D: React.FC<AssistantSuggestionGraph3DProps> = ({
  dimmed = false,
  onSelectQuery,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number }>({ w: 640, h: 234 });
  const yawRef = useRef<number>(0);
  const pitchRef = useRef<number>(0.14);
  const velYawRef = useRef<number>(0);
  const velPitchRef = useRef<number>(0);
  const zoomRef = useRef<number>(1);
  const targetZoomRef = useRef<number>(1);
  const hoveredIdRef = useRef<string | null>(null);
  const pointerLocalRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const magnetOffsetsRef = useRef<Record<string, { dx: number; dy: number }>>({});
  const draggingRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: number;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: 0,
  });
  const activePulseTimerRef = useRef<number | null>(null);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [activePulseId, setActivePulseId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 640, h: 234 });
  const [frame, setFrame] = useState<ProjectionFrame>(() =>
    computeFrame(0, 0.14, 1, 640, 234, {}, 0)
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(280, Math.round(rect.width));
      const h = Math.max(190, Math.round(rect.height));
      sizeRef.current = { w, h };
      setDims({ w, h });
      setFrame(
        computeFrame(
          yawRef.current,
          pitchRef.current,
          zoomRef.current,
          w,
          h,
          magnetOffsetsRef.current,
          0
        )
      );
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Animación continua 360°, efecto magnético por proximidad del cursor y pulsos de luz
  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastTs = performance.now();
    let pulseClock = 0;

    const tick = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      if (!reducedMotion) {
        pulseClock += dt;
      }

      if (!draggingRef.current.active) {
        if (Math.abs(velYawRef.current) > 0.0005 || Math.abs(velPitchRef.current) > 0.0005) {
          yawRef.current += velYawRef.current * dt * 60;
          pitchRef.current = Math.max(
            -1.08,
            Math.min(1.08, pitchRef.current + velPitchRef.current * dt * 60)
          );
          velYawRef.current *= Math.pow(0.92, dt * 60);
          velPitchRef.current *= Math.pow(0.9, dt * 60);
        } else if (!reducedMotion && !hoveredIdRef.current) {
          yawRef.current += dt * 0.22;
          pitchRef.current += (Math.sin(ts * 0.00055) * 0.17 - pitchRef.current) * dt * 0.9;
        }
      }

      zoomRef.current += (targetZoomRef.current - zoomRef.current) * Math.min(1, dt * 8);

      // Efecto magnético suave: los nodos cercanos son atraídos hacia el cursor
      const ptr = pointerLocalRef.current;
      const damp = Math.min(1, dt * 11);
      for (const n of SUGGESTION_NODES) {
        const base = projectPoint(
          n.pos,
          yawRef.current,
          pitchRef.current,
          zoomRef.current,
          sizeRef.current.w,
          sizeRef.current.h
        );
        let tx = 0;
        let ty = 0;
        if (ptr.active && !draggingRef.current.active) {
          const dx = ptr.x - base.sx;
          const dy = ptr.y - base.sy;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < MAGNETIC_RADIUS) {
            const strength = Math.pow(1 - dist / MAGNETIC_RADIUS, 1.65) * MAGNETIC_MAX_PULL;
            tx = (dx / dist) * strength;
            ty = (dy / dist) * strength;
          }
        }
        const cur = magnetOffsetsRef.current[n.id] || { dx: 0, dy: 0 };
        cur.dx += (tx - cur.dx) * damp;
        cur.dy += (ty - cur.dy) * damp;
        if (Math.abs(cur.dx) < 0.05) cur.dx = 0;
        if (Math.abs(cur.dy) < 0.05) cur.dy = 0;
        magnetOffsetsRef.current[n.id] = cur;
      }

      setFrame(
        computeFrame(
          yawRef.current,
          pitchRef.current,
          zoomRef.current,
          sizeRef.current.w,
          sizeRef.current.h,
          magnetOffsetsRef.current,
          pulseClock
        )
      );

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (activePulseTimerRef.current) {
        window.clearTimeout(activePulseTimerRef.current);
      }
    };
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: 0,
    };
    velYawRef.current = 0;
    velPitchRef.current = 0;
    setIsDragging(true);
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      pointerLocalRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        active: e.pointerType === 'mouse' || draggingRef.current.active,
      };
    }

    const drag = draggingRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    drag.moved += Math.hypot(dx, dy);

    if (drag.moved > 5) {
      const yawDelta = dx * 0.0085;
      const pitchDelta = dy * 0.0065;
      yawRef.current += yawDelta;
      pitchRef.current = Math.max(-1.08, Math.min(1.08, pitchRef.current + pitchDelta));
      velYawRef.current = yawDelta * 0.9;
      velPitchRef.current = pitchDelta * 0.85;
    }
  }, []);

  const endDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current.pointerId === e.pointerId) {
      draggingRef.current.active = false;
      setIsDragging(false);
    }
  }, []);

  const handleStageLeave = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    endDrag(e);
    pointerLocalRef.current.active = false;
    hoveredIdRef.current = null;
    setHoveredId(null);
  }, [endDrag]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const next = targetZoomRef.current - e.deltaY * 0.0012;
    targetZoomRef.current = Math.max(0.84, Math.min(1.32, next));
  }, []);

  const handleNodeClick = useCallback(
    (node: SuggestionNode, e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (draggingRef.current.moved >= 8) {
        draggingRef.current.moved = 0;
        return;
      }
      setActivePulseId(node.id);
      if (activePulseTimerRef.current) {
        window.clearTimeout(activePulseTimerRef.current);
      }
      activePulseTimerRef.current = window.setTimeout(() => {
        setActivePulseId(null);
      }, 1100);
      onSelectQuery(node.query);
    },
    [onSelectQuery]
  );

  const highlightId = activePulseId || hoveredId;
  const highlightNode = highlightId
    ? SUGGESTION_NODES.find((n) => n.id === highlightId) || null
    : null;

  return (
    <div
      ref={stageRef}
      role="region"
      aria-label="Árbol 3D giratorio de sugerencias"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={handleStageLeave}
      onWheel={handleWheel}
      style={{ touchAction: 'none' }}
      className={`relative w-full max-w-4xl h-[204px] sm:h-[238px] mx-auto select-none overflow-visible transition-opacity duration-300 ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      } ${dimmed ? 'opacity-65' : 'opacity-100'}`}
    >
      {/* Aristas 3D proyectadas + pulsos de luz viajando entre nodos conectados */}
      <svg
        aria-hidden="true"
        width={dims.w}
        height={dims.h}
        viewBox={`0 0 ${dims.w} ${dims.h}`}
        className="pointer-events-none absolute inset-0 overflow-visible"
      >
        {/* Conexiones cruzadas y pulsos viajando entre nodos vecinos */}
        {CROSS_EDGES.map(([aId, bId], idx) => {
          const a = frame.nodes[aId];
          const b = frame.nodes[bId];
          if (!a || !b) return null;
          const avgZ = (a.sz + b.sz) / 2;
          const isLit = highlightId === aId || highlightId === bId;
          const speed = isLit ? 0.85 : 0.28 + (idx % 3) * 0.05;
          const t = (frame.pulseTime * speed + idx * 0.37) % 1;
          const px = a.sx + (b.sx - a.sx) * t;
          const py = a.sy + (b.sy - a.sy) * t;
          const pulseColor = highlightNode && isLit ? highlightNode.color : '#38bdf8';

          return (
            <g key={`${aId}-${bId}`}>
              <line
                x1={a.sx}
                y1={a.sy}
                x2={b.sx}
                y2={b.sy}
                stroke={pulseColor}
                strokeWidth={isLit ? 1.9 : 0.9}
                strokeOpacity={isLit ? 0.78 : 0.2 + ((avgZ + 1) / 2) * 0.22}
                strokeDasharray="4 4"
                className={isLit ? 'uppa-edge-flow' : ''}
              />
              {/* Pulso de luz viajero entre nodos conectados */}
              <circle
                cx={px}
                cy={py}
                r={isLit ? 5.2 : 3.2}
                fill={pulseColor}
                opacity={isLit ? 0.36 : 0.22}
              />
              <circle
                cx={px}
                cy={py}
                r={isLit ? 2.4 : 1.5}
                fill={isLit ? '#ffffff' : pulseColor}
                opacity={isLit ? 0.98 : 0.65}
              />
            </g>
          );
        })}

        {/* Ramas principales desde UPPA hacia cada nodo puente + pulsos de luz */}
        {BRANCH_HUBS.map((hub, idx) => {
          const hp = frame.hubs[hub.id];
          const avgZ = (hp.sz + frame.root.sz) / 2;
          const isLit = highlightNode?.branchId === hub.id;
          const speed = isLit ? 1.05 : 0.42 + idx * 0.06;
          const t = (frame.pulseTime * speed + idx * 0.25) % 1;
          const px = frame.root.sx + (hp.sx - frame.root.sx) * t;
          const py = frame.root.sy + (hp.sy - frame.root.sy) * t;
          return (
            <g key={`root-${hub.id}`}>
              <line
                x1={frame.root.sx}
                y1={frame.root.sy}
                x2={hp.sx}
                y2={hp.sy}
                stroke={hub.color}
                strokeWidth={isLit ? 2.8 : 1.5}
                strokeOpacity={isLit ? 0.95 : 0.34 + ((avgZ + 1) / 2) * 0.36}
                strokeLinecap="round"
              />
              <line
                x1={frame.root.sx}
                y1={frame.root.sy}
                x2={hp.sx}
                y2={hp.sy}
                stroke={hub.color}
                strokeWidth={isLit ? 2.8 : 1.4}
                strokeOpacity={0.55}
                strokeDasharray="5 7"
                strokeLinecap="round"
                className="uppa-edge-flow-slow"
              />
              {/* Pulso de transmisión desde el núcleo central */}
              <circle
                cx={px}
                cy={py}
                r={isLit ? 6.5 : 4.2}
                fill={hub.color}
                opacity={isLit ? 0.45 : 0.28}
              />
              <circle
                cx={px}
                cy={py}
                r={isLit ? 2.8 : 1.9}
                fill="#ffffff"
                opacity={isLit ? 1 : 0.9}
              />
            </g>
          );
        })}

        {/* Ramas desde cada nodo puente hacia cada sugerencia + pulsos de ida/vuelta */}
        {SUGGESTION_NODES.map((node, idx) => {
          const hp = frame.hubs[node.branchId];
          const np = frame.nodes[node.id];
          const avgZ = (hp.sz + np.sz) / 2;
          const isLit = highlightId === node.id;
          const speed = isLit ? 1.18 : 0.46 + (idx % 4) * 0.06;
          const rawT = (frame.pulseTime * speed + idx * 0.19) % 1;
          const t = idx % 2 === 0 ? rawT : 1 - rawT;
          const px = hp.sx + (np.sx - hp.sx) * t;
          const py = hp.sy + (np.sy - hp.sy) * t;
          return (
            <g key={`edge-${node.id}`}>
              <line
                x1={hp.sx}
                y1={hp.sy}
                x2={np.sx}
                y2={np.sy}
                stroke={node.color}
                strokeWidth={isLit ? 2.9 : 1.4}
                strokeOpacity={isLit ? 0.98 : 0.36 + ((avgZ + 1) / 2) * 0.38}
                strokeLinecap="round"
              />
              <line
                x1={hp.sx}
                y1={hp.sy}
                x2={np.sx}
                y2={np.sy}
                stroke={node.color}
                strokeWidth={isLit ? 3 : 1.5}
                strokeOpacity={isLit ? 1 : 0.5}
                strokeDasharray="4 8"
                strokeLinecap="round"
                className="uppa-edge-flow"
              />
              {/* Pulso luminoso de datos viajando hacia/desde el nodo */}
              <circle
                cx={px}
                cy={py}
                r={isLit ? 6.8 : 4.1}
                fill={node.color}
                opacity={isLit ? 0.48 : 0.28}
              />
              <circle
                cx={px}
                cy={py}
                r={isLit ? 2.9 : 1.85}
                fill="#ffffff"
                opacity={isLit ? 1 : 0.9}
              />
            </g>
          );
        })}
      </svg>

      {/* Nodos puente flotantes del árbol */}
      {BRANCH_HUBS.map((hub) => {
        const hp = frame.hubs[hub.id];
        const isLit = highlightNode?.branchId === hub.id;
        return (
          <span
            key={hub.id}
            aria-hidden="true"
            style={{
              left: hp.sx,
              top: hp.sy,
              zIndex: hp.zIndex - 5,
              opacity: isLit ? 1 : hp.opacity,
              backgroundColor: hub.color,
              boxShadow: isLit ? `0 0 14px ${hub.color}` : undefined,
              transform: `translate(-50%, -50%) scale(${isLit ? hp.scale * 1.35 : hp.scale})`,
            }}
            className="pointer-events-none absolute w-2.5 h-2.5 rounded-full ring-2 ring-white/90 shadow-sm transition-shadow duration-200"
          />
        );
      })}

      {/* Núcleo central 3D UPPA */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (draggingRef.current.moved >= 8) {
            draggingRef.current.moved = 0;
            return;
          }
          yawRef.current = 0;
          pitchRef.current = 0.14;
          velYawRef.current = 0;
          velPitchRef.current = 0;
          targetZoomRef.current = 1;
        }}
        aria-label="Centrar árbol 3D de sugerencias"
        style={{
          left: frame.root.sx,
          top: frame.root.sy,
          zIndex: frame.root.zIndex,
          transform: `translate(-50%, -50%) scale(${frame.root.scale})`,
        }}
        className="absolute w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-slate-900 text-white text-[10px] sm:text-[11px] font-bold tracking-tight flex items-center justify-center border border-sky-300/60 shadow-[0_10px_28px_rgba(14,165,233,0.28)] cursor-pointer transition-shadow hover:shadow-[0_0_24px_rgba(56,189,248,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        UPPA
      </button>

      {/* 9 Nodos orbitando en 360° con efecto magnético, hover iluminado/agrandado y 1-click directo */}
      {SUGGESTION_NODES.map((node) => {
        const np = frame.nodes[node.id];
        const isHovered = hoveredId === node.id;
        const isPulsing = activePulseId === node.id;
        const isLit = isHovered || isPulsing;
        const isDimmedByOther = Boolean(highlightId && !isLit);
        const NodeIcon = node.Icon;
        const finalScale = isPulsing
          ? Math.max(np.scale * 1.24, 1.26)
          : isHovered
          ? Math.max(np.scale * 1.2, 1.2)
          : np.scale;

        return (
          <button
            key={node.id}
            type="button"
            onPointerEnter={() => {
              hoveredIdRef.current = node.id;
              setHoveredId(node.id);
            }}
            onPointerLeave={() => {
              if (hoveredIdRef.current === node.id) {
                hoveredIdRef.current = null;
                setHoveredId(null);
              }
            }}
            onClick={(e) => handleNodeClick(node, e)}
            style={{
              left: np.sx,
              top: np.sy,
              zIndex: isLit ? 320 : np.zIndex,
              opacity: isLit ? 1 : isDimmedByOther ? Math.max(0.45, np.opacity * 0.72) : np.opacity,
              transform: `translate(-50%, -50%) scale(${finalScale})`,
              borderColor: isLit ? node.color : undefined,
              boxShadow: isLit
                ? `0 0 0 2px ${node.color}, 0 0 26px ${node.glowStrong}, 0 10px 28px ${node.glowColor}`
                : `0 6px 18px ${node.glowColor}`,
            }}
            className={`absolute inline-flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 rounded-xl backdrop-blur-sm border text-[10.5px] sm:text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-[background-color,box-shadow,border-color,opacity] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              isLit ? 'bg-white' : `bg-white/95 ${node.borderColor}`
            } ${node.textColor}`}
          >
            <NodeIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{node.label}</span>
          </button>
        );
      })}
    </div>
  );
};
