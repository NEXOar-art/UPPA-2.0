import { BusStop, CorridorId } from '../types';

export interface LimaZarateStop extends BusStop {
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

export const LIMA_ZARATE_ROUTE_ID = 'route-lima-zarate';
export const LIMA_ZARATE_ROUTE_COLOR = '#f43f5e';
export const LIMA_ZARATE_ROUTE_GLOW_COLOR = '#be123c';
export const LIMA_ZARATE_FLOW_COLOR = '#ffe4e6';

export function isLimaZarateEvent(ev: {
  corridor?: CorridorId;
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
}): boolean {
  return (
    ev.corridor === 'lima-zarate' ||
    ev.routeId === LIMA_ZARATE_ROUTE_ID ||
    ev.ruta === 'lima-zarate' ||
    ev.direction === 'hacia_lima' ||
    ev.sentido === 'hacia_lima'
  );
}

export const LIMA_ZARATE_STOPS: LimaZarateStop[] = [
  {
    id: 'lz-estacion-lima',
    sequence: 1,
    name: 'Estación Lima',
    shortName: 'Estación Lima',
    lat: -34.043081,
    lng: -59.192207,
    zone: 'Lima Centro',
    description: 'Cabecera Norte · Estación de Lima (Lima ↔ Zárate)',
    isTerminal: true,
  },
  {
    id: 'lz-calle-8-489',
    sequence: 2,
    name: 'Calle 8, 489',
    shortName: 'Calle 8, 489',
    lat: -34.044026,
    lng: -59.196402,
    zone: 'Lima',
    description: 'Parada Calle 8 al 489 · Lima',
  },
  {
    id: 'lz-calle-13-620',
    sequence: 3,
    name: 'Calle 13, 620',
    shortName: 'Calle 13, 620',
    lat: -34.047416,
    lng: -59.196170,
    zone: 'Lima',
    description: 'Parada Calle 13 al 620 · Lima',
  },
  {
    id: 'lz-calle-18-595',
    sequence: 4,
    name: 'Calle 18, 595',
    shortName: 'Calle 18, 595',
    lat: -34.048842,
    lng: -59.197898,
    zone: 'Lima',
    description: 'Parada Calle 18 al 595 · Lima',
  },
  {
    id: 'lz-calle-20-av-11',
    sequence: 5,
    name: 'Calle 20 Y Avenida 11',
    shortName: 'Calle 20 y Av. 11',
    lat: -34.050423,
    lng: -59.197437,
    zone: 'Lima',
    description: 'Cruce Calle 20 y Avenida 11 · Lima',
  },
  {
    id: 'lz-calle-7-1100',
    sequence: 6,
    name: 'Calle 7, 1100',
    shortName: 'Calle 7, 1100',
    lat: -34.052126,
    lng: -59.196672,
    zone: 'Lima',
    description: 'Parada Calle 7 al 1100 · Salida Lima',
  },
  {
    id: 'lz-acceso-lima-rotonda',
    sequence: 7,
    name: 'Acceso A Lima Y Rotonda Lima',
    shortName: 'Rotonda Lima',
    lat: -34.078197,
    lng: -59.204,
    zone: 'Acceso Lima / RN 9',
    description: 'Acceso a Lima y Rotonda de Lima · Ruta 9',
  },
  {
    id: 'lz-colectora-los-naranjos',
    sequence: 8,
    name: 'Colectora Norte Y Acceso Los Naranjos',
    shortName: 'Los Naranjos',
    lat: -34.080999,
    lng: -59.205464,
    zone: 'Colectora Norte',
    description: 'Colectora Norte y Acceso Los Naranjos',
  },
  {
    id: 'lz-colectora-escuela-18',
    sequence: 9,
    name: 'Colectora Norte Y Escuela 18',
    shortName: 'Escuela 18',
    lat: -34.092077,
    lng: -59.174801,
    zone: 'Colectora Norte',
    description: 'Colectora Norte y Escuela N° 18',
  },
  {
    id: 'lz-acc-las-palmas',
    sequence: 10,
    name: 'Acc. Las Palmas',
    shortName: 'Acc. Las Palmas',
    lat: -34.095087,
    lng: -59.162186,
    zone: 'Las Palmas / RN 9',
    description: 'Acceso Las Palmas · Corredor Lima ↔ Zárate',
  },
  {
    id: 'lz-colectora-coarasa',
    sequence: 11,
    name: 'Colectora Norte Y Coarasa',
    shortName: 'Colectora y Coarasa',
    lat: -34.098968,
    lng: -59.155246,
    zone: 'Colectora Norte',
    description: 'Colectora Norte y Coarasa',
  },
  {
    id: 'lz-colectora-peaje-lima',
    sequence: 12,
    name: 'Colectora Norte Y Peaje Lima',
    shortName: 'Peaje Lima',
    lat: -34.098968,
    lng: -59.155246,
    zone: 'Peaje Lima',
    description: 'Colectora Norte y Peaje de Lima · RN 9',
  },
  {
    id: 'lz-colectora-fabrica-quilmes',
    sequence: 13,
    name: 'Colectora Norte Y Fabrica Quilmes',
    shortName: 'Fábrica Quilmes',
    lat: -34.102948,
    lng: -59.144736,
    zone: 'Corredor Industrial',
    description: 'Colectora Norte y Fábrica Quilmes',
  },
  {
    id: 'lz-colectora-shell',
    sequence: 14,
    name: 'Colectora Norte Y Est Servicio Shell',
    shortName: 'Shell Colectora',
    lat: -34.110271,
    lng: -59.123238,
    zone: 'Colectora Norte',
    description: 'Colectora Norte y Estación de Servicio Shell',
  },
  {
    id: 'lz-colectora-tres-arroyos',
    sequence: 15,
    name: 'Colectora Norte Y Granja 3 Arroyos',
    shortName: 'Granja 3 Arroyos',
    lat: -34.111531,
    lng: -59.118885,
    zone: 'Corredor Industrial',
    description: 'Colectora Norte y Granja Tres Arroyos',
  },
  {
    id: 'lz-colectora-parque-industrial',
    sequence: 16,
    name: 'Colectora Norte Y Acceso Parque Industrial',
    shortName: 'Parque Industrial',
    lat: -34.113987,
    lng: -59.112359,
    zone: 'Parque Industrial Zárate',
    description: 'Colectora Norte y Acceso Parque Industrial',
  },
  {
    id: 'lz-colectora-isenbeck',
    sequence: 17,
    name: 'Colectora Norte Y Fabrica Isenbeck',
    shortName: 'Fábrica Isenbeck',
    lat: -34.118946,
    lng: -59.098010,
    zone: 'Corredor Industrial',
    description: 'Colectora Norte y Fábrica Isenbeck',
  },
  {
    id: 'lz-colectora-espana',
    sequence: 18,
    name: 'Colectora Norte Y España',
    shortName: 'Colectora y España',
    lat: -34.120184,
    lng: -59.094697,
    zone: 'Acceso Zárate',
    description: 'Colectora Norte y Calle España',
  },
  {
    id: 'lz-antartida-el-trebol',
    sequence: 19,
    name: 'Avenida Antártida Argentina Y El Trebol',
    shortName: 'Antártida y El Trébol',
    lat: -34.123613,
    lng: -59.081404,
    zone: 'Av. Antártida Argentina',
    description: 'Av. Antártida Argentina y El Trébol · Zárate',
  },
  {
    id: 'lz-antartida-6600',
    sequence: 20,
    name: 'Avenida Antártida Argentina, 6600',
    shortName: 'Antártida 6600',
    lat: -34.122679,
    lng: -59.079245,
    zone: 'Av. Antártida Argentina',
    description: 'Av. Antártida Argentina al 6600 · Zárate',
  },
  {
    id: 'lz-antartida-6540',
    sequence: 21,
    name: 'Avenida Antártida Argentina, 6540',
    shortName: 'Antártida 6540',
    lat: -34.120808,
    lng: -59.076044,
    zone: 'Av. Antártida Argentina',
    description: 'Av. Antártida Argentina al 6540 · Zárate',
  },
  {
    id: 'lz-antartida-eguia',
    sequence: 22,
    name: 'Avenida Antártida Argentina Y Manuel Eguía',
    shortName: 'Antártida y M. Eguía',
    lat: -34.117691,
    lng: -59.070239,
    zone: 'Av. Antártida Argentina',
    description: 'Av. Antártida Argentina y Manuel Eguía',
  },
  {
    id: 'lz-suipacha-4776',
    sequence: 23,
    name: 'Suipacha, 4776',
    shortName: 'Suipacha 4776',
    lat: -34.115036,
    lng: -59.064063,
    zone: 'Zárate',
    description: 'Parada Suipacha al 4776 · Zárate',
  },
  {
    id: 'lz-antartida-lintridis',
    sequence: 24,
    name: 'Avenida Antártida Argentina Y Lintridis',
    shortName: 'Antártida y Lintridis',
    lat: -34.112280,
    lng: -59.058673,
    zone: 'Av. Antártida Argentina',
    description: 'Av. Antártida Argentina y Lintridis',
  },
  {
    id: 'lz-hospital-favaloro',
    sequence: 25,
    name: 'Hospital René Favaloro',
    shortName: 'Hospital Favaloro',
    lat: -34.110646,
    lng: -59.056013,
    zone: 'Zárate / Hospital',
    description: 'Parada Hospital Intermedio René Favaloro · Zárate',
  },
  {
    id: 'lz-antartida-calle-32',
    sequence: 26,
    name: 'Avenida Antártida Argentina Y Calle 32',
    shortName: 'Antártida y Calle 32',
    lat: -34.106279,
    lng: -59.048480,
    zone: 'Zárate',
    description: 'Av. Antártida Argentina y Calle 32',
  },
  {
    id: 'lz-marcos-sastre-90',
    sequence: 27,
    name: 'Marcos Sastre, 90',
    shortName: 'Marcos Sastre 90',
    lat: -34.104579,
    lng: -59.039410,
    zone: 'Zárate Centro',
    description: 'Parada Marcos Sastre al 90 · Zárate',
  },
  {
    id: 'lz-terminal-transferencia-zarate',
    sequence: 28,
    name: 'Terminal de Transferencia: Zárate',
    shortName: 'Terminal Zárate',
    lat: -34.097596,
    lng: -59.037090,
    zone: 'Zárate Centro',
    description: 'Cabecera Sur · Terminal de Transferencia de Zárate',
    isTerminal: true,
  },
];

export const LIMA_ZARATE_COORDINATES: [number, number][] = LIMA_ZARATE_STOPS.map(
  (stop) => [stop.lat, stop.lng]
);
