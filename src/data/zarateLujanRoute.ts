import { BusStop } from '../types';

export interface ZarateLujanStop extends BusStop {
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

export const ZARATE_LUJAN_ROUTE_ID = 'route-zarate-lujan';
export const ZARATE_LUJAN_ROUTE_COLOR = '#e879f9';
export const ZARATE_LUJAN_ROUTE_GLOW_COLOR = '#a21caf';

export function isZarateLujanEvent(ev: {
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
}): boolean {
  return (
    ev.routeId === ZARATE_LUJAN_ROUTE_ID ||
    ev.ruta === 'zarate-lujan' ||
    ev.direction === 'hacia_lujan' ||
    ev.sentido === 'hacia_lujan'
  );
}

export const ZARATE_LUJAN_STOPS: ZarateLujanStop[] = [
  {
    id: 'zl-zarate-terminal',
    sequence: 1,
    name: 'Zárate Terminal',
    shortName: 'Zárate Terminal',
    lat: -34.097511,
    lng: -59.037037,
    zone: 'Zárate',
    description: 'Terminal de Ómnibus Zárate · Cabecera Norte corredor Zárate – Luján',
    isTerminal: true,
  },
  {
    id: 'zl-campana-las-acacias',
    sequence: 2,
    name: 'Campana Las Acacias',
    shortName: 'Las Acacias',
    lat: -34.197458,
    lng: -58.960362,
    zone: 'Campana',
    description: 'Parada Campana Las Acacias · Acceso Ruta Provincial 6',
  },
  {
    id: 'zl-los-pioneros',
    sequence: 3,
    name: 'Los Pioneros',
    shortName: 'Los Pioneros',
    lat: -34.249091,
    lng: -58.965126,
    zone: 'Campana / Ruta 6',
    description: 'Parada Los Pioneros · Corredor Ruta Provincial 6',
  },
  {
    id: 'zl-cardales',
    sequence: 4,
    name: 'Cardales',
    shortName: 'Cardales',
    lat: -34.324743,
    lng: -58.990136,
    zone: 'Exaltación de la Cruz',
    description: 'Parada Los Cardales · Corredor Ruta Provincial 6',
  },
  {
    id: 'zl-open-door',
    sequence: 5,
    name: 'Open Door',
    shortName: 'Open Door',
    lat: -34.486057,
    lng: -59.081136,
    zone: 'Luján',
    description: 'Parada Open Door · Corredor Ruta Provincial 6',
  },
  {
    id: 'zl-lujan',
    sequence: 6,
    name: 'Luján',
    shortName: 'Luján',
    lat: -34.560195,
    lng: -59.120343,
    zone: 'Luján',
    description: 'Terminal / Estación Luján · Cabecera Sur corredor Zárate – Luján',
    isTerminal: true,
  },
];

export const ZARATE_LUJAN_COORDINATES: [number, number][] = ZARATE_LUJAN_STOPS.map(
  (stop) => [stop.lat, stop.lng]
);
