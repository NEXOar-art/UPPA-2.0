import { BusStop, CorridorId } from '../types';

export interface ZarateEscobarStop extends BusStop {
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

export const ZARATE_ESCOBAR_ROUTE_ID = 'route-zarate-escobar';
export const ZARATE_ESCOBAR_ROUTE_COLOR = '#10b981';
export const ZARATE_ESCOBAR_ROUTE_GLOW_COLOR = '#047857';

export function isZarateEscobarEvent(ev: {
  corridor?: CorridorId;
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
}): boolean {
  return (
    ev.corridor === 'zarate-escobar' ||
    ev.routeId === ZARATE_ESCOBAR_ROUTE_ID ||
    ev.ruta === 'zarate-escobar' ||
    ev.direction === 'hacia_escobar' ||
    ev.sentido === 'hacia_escobar'
  );
}

export const ZARATE_ESCOBAR_STOPS: ZarateEscobarStop[] = [
  {
    id: 'ze-terminal-zarate',
    sequence: 1,
    name: 'Terminal Zárate',
    shortName: 'Terminal Zárate',
    lat: -34.097513,
    lng: -59.037069,
    zone: 'Zárate Centro',
    description: 'Terminal de Ómnibus Zárate · Cabecera Norte corredor Zárate – Escobar',
    isTerminal: true,
  },
  {
    id: 'ze-alsina-alem',
    sequence: 2,
    name: 'Valentina Alsina y Alem',
    shortName: 'Alsina y Alem',
    lat: -34.092885,
    lng: -59.029850,
    zone: 'Zárate Centro',
    description: 'Cruce Valentina Alsina y Leandro N. Alem',
  },
  {
    id: 'ze-alem-mitre',
    sequence: 3,
    name: 'Alem y Av. Mitre',
    shortName: 'Alem y Mitre',
    lat: -34.103528,
    lng: -59.021718,
    zone: 'Zárate Centro',
    description: 'Cruce Leandro N. Alem y Av. Mitre',
  },
  {
    id: 'ze-bingo-zarate',
    sequence: 4,
    name: 'Bingo Zárate',
    shortName: 'Bingo Zárate',
    lat: -34.109271,
    lng: -59.021007,
    zone: 'Zárate Centro',
    description: 'Parada frente a Bingo Zárate',
  },
  {
    id: 'ze-lavalle-laprida',
    sequence: 5,
    name: 'Av. Lavalle y Laprida',
    shortName: 'Lavalle y Laprida',
    lat: -34.113320,
    lng: -59.020502,
    zone: 'Zárate',
    description: 'Cruce Av. Lavalle y Laprida',
  },
  {
    id: 'ze-lavalle-perito-moreno',
    sequence: 6,
    name: 'Av. Lavalle y Perito Moreno',
    shortName: 'Lavalle y P. Moreno',
    lat: -34.118283,
    lng: -59.019845,
    zone: 'Zárate',
    description: 'Cruce Av. Lavalle y Perito Moreno',
  },
  {
    id: 'ze-rp6',
    sequence: 7,
    name: 'RP 6',
    shortName: 'RP 6',
    lat: -34.123923,
    lng: -59.016605,
    zone: 'Zárate / RP 6',
    description: 'Acceso Ruta Provincial 6',
  },
  {
    id: 'ze-mitre-santa-fe',
    sequence: 8,
    name: 'Av. Mitre y Santa Fe',
    shortName: 'Mitre y Santa Fe',
    lat: -34.162543,
    lng: -58.974287,
    zone: 'Campana',
    description: 'Cruce Av. Mitre y Santa Fe · Campana',
  },
  {
    id: 'ze-varela-peron',
    sequence: 9,
    name: 'Av. Varela y Av. Perón',
    shortName: 'Varela y Perón',
    lat: -34.175150,
    lng: -58.960476,
    zone: 'Campana',
    description: 'Cruce Av. Varela y Av. Perón · Campana',
  },
  {
    id: 'ze-colectora-sur',
    sequence: 10,
    name: 'Colectora Sur',
    shortName: 'Colectora Sur',
    lat: -34.184169,
    lng: -58.949635,
    zone: 'Colectora Panamericana',
    description: 'Parada Colectora Sur Panamericana',
  },
  {
    id: 'ze-mcdonalds',
    sequence: 11,
    name: "McDonald's",
    shortName: "McDonald's",
    lat: -34.191363,
    lng: -58.944565,
    zone: 'Colectora Panamericana',
    description: "Parada frente a McDonald's · Panamericana",
  },
  {
    id: 'ze-colectora-demarco',
    sequence: 12,
    name: 'Colectora Sur y De Marco',
    shortName: 'Colectora y De Marco',
    lat: -34.208406,
    lng: -58.931700,
    zone: 'Colectora Panamericana',
    description: 'Cruce Colectora Sur Panamericana y De Marco',
  },
  {
    id: 'ze-av-san-martin',
    sequence: 13,
    name: 'Av. San Martín',
    shortName: 'Av. San Martín',
    lat: -34.281746,
    lng: -58.893953,
    zone: 'Río Luján / Ingeniero Maschwitz',
    description: 'Parada Av. San Martín · Corredor Panamericana',
  },
  {
    id: 'ze-eugenia-tapia-cruz',
    sequence: 14,
    name: 'Eugenia Tapia de Cruz',
    shortName: 'E. Tapia de Cruz',
    lat: -34.353771,
    lng: -58.801667,
    zone: 'Escobar Centro',
    description: 'Parada Eugenia Tapia de Cruz · Belén de Escobar',
  },
  {
    id: 'ze-terminal-escobar',
    sequence: 15,
    name: 'Terminal de Escobar',
    shortName: 'Terminal Escobar',
    lat: -34.349842,
    lng: -58.795861,
    zone: 'Escobar Centro',
    description: 'Terminal de Ómnibus de Escobar · Cabecera Sur corredor Zárate – Escobar',
    isTerminal: true,
  },
];

export const ZARATE_ESCOBAR_COORDINATES: [number, number][] = ZARATE_ESCOBAR_STOPS.map(
  (stop) => [stop.lat, stop.lng]
);
