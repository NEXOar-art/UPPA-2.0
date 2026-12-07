export type LatLngTuple = [number, number];

export type ColectoraTrafficStage = 'fluido' | 'moderado' | 'denso' | 'severa';

export interface ColectoraTrafficTheme {
  stage: ColectoraTrafficStage;
  label: string;
  shortLabel: string;
  color: string;
  glowColor: string;
  flowColor: string;
  badgeTextColor: string;
  badgeBgCss: string;
  badgeBorderCss: string;
  tailwindDotClass: string;
  tailwindPillClass: string;
  flowClassName: string;
  description: string;
}

export const COLECTORA_CIRCUIT_ID = 'circuito-colectora';
export const COLECTORA_CIRCUIT_NAME = 'Circuito Colectora';

/**
 * Coordenadas exactas del Circuito del Recorrido de la Colectora (17 vértices en orden).
 */
export const COLECTORA_CIRCUIT_COORDINATES: LatLngTuple[] = [
  [-34.190116, -58.944084],
  [-34.190400, -58.944642],
  [-34.190460, -58.945097],
  [-34.190679, -58.945212],
  [-34.190858, -58.945611],
  [-34.191013, -58.945882],
  [-34.191085, -58.945848],
  [-34.190923, -58.945521],
  [-34.190783, -58.945210],
  [-34.190771, -58.945020],
  [-34.190840, -58.944919],
  [-34.191130, -58.944702],
  [-34.191100, -58.944660],
  [-34.190797, -58.944890],
  [-34.190677, -58.944744],
  [-34.190474, -58.944592],
  [-34.190170, -58.944040],
];

export const COLECTORA_CIRCUIT_CENTROID: LatLngTuple = [
  COLECTORA_CIRCUIT_COORDINATES.reduce((acc, [lat]) => acc + lat, 0) /
    COLECTORA_CIRCUIT_COORDINATES.length,
  COLECTORA_CIRCUIT_COORDINATES.reduce((acc, [, lng]) => acc + lng, 0) /
    COLECTORA_CIRCUIT_COORDINATES.length,
];

export const COLECTORA_CIRCUIT_INDICATOR_ANCHOR: LatLngTuple = [
  Math.max(...COLECTORA_CIRCUIT_COORDINATES.map(([lat]) => lat)),
  COLECTORA_CIRCUIT_CENTROID[1],
];

export const COLECTORA_TRAFFIC_THEMES: Record<ColectoraTrafficStage, ColectoraTrafficTheme> = {
  fluido: {
    stage: 'fluido',
    label: 'Tránsito Fluido',
    shortLabel: 'Fluido',
    color: '#22c55e', // Verde
    glowColor: '#16a34a',
    flowColor: '#dcfce7',
    badgeTextColor: '#86efac',
    badgeBgCss: 'rgba(34, 197, 94, 0.20)',
    badgeBorderCss: 'rgba(34, 197, 94, 0.70)',
    tailwindDotClass: 'bg-green-500',
    tailwindPillClass: 'bg-green-500/20 text-green-300 border-green-400/60',
    flowClassName: 'leaflet-route-flow-fluido',
    description: 'Circulación ágil y sin demoras sobre la colectora.',
  },
  moderado: {
    stage: 'moderado',
    label: 'Tránsito Moderado',
    shortLabel: 'Moderado',
    color: '#eab308', // Amarillo
    glowColor: '#ca8a04',
    flowColor: '#fef9c3',
    badgeTextColor: '#fde047',
    badgeBgCss: 'rgba(234, 179, 8, 0.22)',
    badgeBorderCss: 'rgba(234, 179, 8, 0.75)',
    tailwindDotClass: 'bg-yellow-400',
    tailwindPillClass: 'bg-yellow-500/20 text-yellow-200 border-yellow-400/65',
    flowClassName: 'leaflet-route-flow-moderado',
    description: 'Flujo cargado con pequeñas detenciones en accesos.',
  },
  denso: {
    stage: 'denso',
    label: 'Tránsito Denso',
    shortLabel: 'Denso',
    color: '#f97316', // Naranja
    glowColor: '#ea580c',
    flowColor: '#ffedd5',
    badgeTextColor: '#fdba74',
    badgeBgCss: 'rgba(249, 115, 22, 0.22)',
    badgeBorderCss: 'rgba(249, 115, 22, 0.75)',
    tailwindDotClass: 'bg-orange-500',
    tailwindPillClass: 'bg-orange-500/20 text-orange-200 border-orange-400/65',
    flowClassName: 'leaflet-route-flow-denso',
    description: 'Marcha lenta con demoras sostenidas en el circuito.',
  },
  severa: {
    stage: 'severa',
    label: 'Congestión Severa',
    shortLabel: 'Severo',
    color: '#ef4444', // Rojo
    glowColor: '#dc2626',
    flowColor: '#fee2e2',
    badgeTextColor: '#fca5a5',
    badgeBgCss: 'rgba(239, 68, 68, 0.24)',
    badgeBorderCss: 'rgba(239, 68, 68, 0.80)',
    tailwindDotClass: 'bg-red-500',
    tailwindPillClass: 'bg-red-500/20 text-red-200 border-red-400/70',
    flowClassName: 'leaflet-route-flow-severa',
    description: 'Tránsito detenido, corte o siniestro afectando la colectora.',
  },
};

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Devuelve la distancia mínima en metros desde un punto GPS al Circuito Colectora.
 */
export function getMinDistanceMetersToColectora(lat: number, lng: number): number {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Infinity;
  let minDist = Infinity;
  for (let i = 0; i < COLECTORA_CIRCUIT_COORDINATES.length; i++) {
    const [pLat, pLng] = COLECTORA_CIRCUIT_COORDINATES[i];
    const d = haversineMeters(lat, lng, pLat, pLng);
    if (d < minDist) minDist = d;
  }
  return minDist;
}
