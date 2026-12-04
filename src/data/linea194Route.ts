import { BusStop, CorridorId } from '../types';

export interface Linea194Stop extends BusStop {
  id: string;
  sequence: number;
  name: string;
  shortName: string;
  lat: number;
  lng: number;
  zone: string;
  description: string;
  isTerminal?: boolean;
}

export const LINEA_194_ROUTE_ID = 'route-linea-194-zarate-once';
export const LINEA_194_ROUTE_COLOR = '#f97316';
export const LINEA_194_ROUTE_GLOW_COLOR = '#c2410c';

export function isLinea194Event(ev: {
  corridor?: CorridorId;
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
}): boolean {
  return (
    ev.corridor === 'linea-194' ||
    ev.routeId === LINEA_194_ROUTE_ID ||
    ev.ruta === 'linea-194' ||
    ev.direction === 'hacia_once' ||
    ev.sentido === 'hacia_once'
  );
}

export const LINEA_194_STOPS: Linea194Stop[] = [
  {
    id: 'l194-terminal-zarate',
    sequence: 1,
    name: 'Terminal Zárate',
    shortName: 'Terminal Zárate',
    lat: -34.097786,
    lng: -59.037148,
    zone: 'Zárate Centro',
    description: 'Terminal de Ómnibus Zárate · Cabecera Norte Línea 194 (Zárate ↔ Once)',
    isTerminal: true,
  },
  {
    id: 'l194-san-martin-jean-jaures',
    sequence: 2,
    name: 'San Martín y Jean Jaurés',
    shortName: 'San Martín y J. Jaurés',
    lat: -34.164798,
    lng: -58.960569,
    zone: 'Campana Centro',
    description: 'Cruce San Martín y Jean Jaurés · Línea 194',
  },
  {
    id: 'l194-av-varela-salmini',
    sequence: 3,
    name: 'Av. Varela y Salmini',
    shortName: 'Varela y Salmini',
    lat: -34.177151,
    lng: -58.960786,
    zone: 'Campana Centro',
    description: 'Cruce Av. Varela y Salmini · Línea 194',
  },
  {
    id: 'l194-terminal-campana',
    sequence: 4,
    name: 'Terminal Campana',
    shortName: 'Terminal Campana',
    lat: -34.179385,
    lng: -58.962212,
    zone: 'Campana',
    description: 'Terminal de Ómnibus de Campana · Línea 194',
    isTerminal: true,
  },
  {
    id: 'l194-carmela',
    sequence: 5,
    name: 'Carmela',
    shortName: 'Carmela',
    lat: -34.190705,
    lng: -58.945838,
    zone: 'Campana / Panamericana',
    description: 'Parada Carmela · Acceso Panamericana RN 9',
  },
  {
    id: 'l194-belen-de-escobar',
    sequence: 6,
    name: 'Belén de Escobar',
    shortName: 'Belén de Escobar',
    lat: -34.355421,
    lng: -58.801923,
    zone: 'Escobar',
    description: 'Parada Belén de Escobar · Panamericana Ramal Escobar',
  },
  {
    id: 'l194-terminal-once',
    sequence: 7,
    name: 'Terminal Once',
    shortName: 'Terminal Once',
    lat: -34.609675,
    lng: -58.406873,
    zone: 'Once / Plaza Miserere (CABA)',
    description: 'Cabecera Sur Línea 194 · Plaza Miserere / Estación Once (CABA)',
    isTerminal: true,
  },
];

// Trazado siguiendo RP 6, Panamericana RN 9, Acceso Norte, Av. Gral. Paz y Av. Rivadavia hasta Terminal Once
export const LINEA_194_COORDINATES: [number, number][] = [
  [-34.097786, -59.037148], // Terminal Zárate
  [-34.118283, -59.019845], // Av. Lavalle y Perito Moreno
  [-34.123923, -59.016605], // Acceso RP 6
  [-34.152605, -58.997094], // Autovía RP 6
  [-34.162375, -58.977013], // Ingreso Campana
  [-34.164798, -58.960569], // San Martín y Jean Jaurés
  [-34.177151, -58.960786], // Av. Varela y Salmini
  [-34.179385, -58.962212], // Terminal Campana
  [-34.184169, -58.949635], // Colectora Sur
  [-34.190705, -58.945838], // Carmela
  [-34.245000, -58.910000], // Panamericana RN 9
  [-34.281746, -58.893953], // Río Luján / Maschwitz Norte
  [-34.355421, -58.801923], // Belén de Escobar
  [-34.395000, -58.758000], // Panamericana Ramal Escobar / Maschwitz
  [-34.432000, -58.722000], // Panamericana altura Garín
  [-34.472000, -58.658000], // Panamericana altura El Talar / Pacheco
  [-34.502000, -58.590000], // Panamericana altura Don Torcuato / Boulogne
  [-34.525000, -58.532000], // Panamericana / Av. Márquez / Munro
  [-34.544000, -58.497000], // Acceso Norte y Av. Gral. Paz
  [-34.578000, -58.508000], // Av. Gral. Paz altura San Martín
  [-34.614000, -58.529000], // Av. Gral. Paz altura Devoto / Versalles
  [-34.638500, -58.526000], // Av. Gral. Paz y Av. Rivadavia (Liniers)
  [-34.629000, -58.463000], // Av. Rivadavia (Flores)
  [-34.618500, -58.436000], // Av. Rivadavia (Caballito)
  [-34.611500, -58.416000], // Av. Rivadavia (Almagro)
  [-34.609675, -58.406873], // Terminal Once (Plaza Miserere)
];
