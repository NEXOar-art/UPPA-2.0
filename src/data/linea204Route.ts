import { BusStop, CorridorId } from '../types';

export interface Linea204Stop extends BusStop {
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

export const LINEA_204_ROUTE_ID = 'route-linea-204-zarate-escobar';
export const LINEA_204_ROUTE_COLOR = '#6366f1';
export const LINEA_204_ROUTE_GLOW_COLOR = '#4338ca';
export const LINEA_204_FLOW_COLOR = '#e0e7ff';

export function isLinea204Event(ev: {
  corridor?: CorridorId;
  routeId?: string;
  ruta?: string;
  direction?: string;
  sentido?: string;
}): boolean {
  return (
    ev.corridor === 'linea-204' ||
    ev.routeId === LINEA_204_ROUTE_ID ||
    ev.ruta === 'linea-204' ||
    ev.direction === 'hacia_escobar_204' ||
    ev.sentido === 'hacia_escobar_204'
  );
}

export const LINEA_204_STOPS: Linea204Stop[] = [
  {
    id: 'l204-terminal-zarate',
    sequence: 1,
    name: 'Terminal de Zárate',
    shortName: 'Terminal Zárate',
    lat: -34.106950,
    lng: -59.029460,
    zone: 'Zárate Centro',
    description: 'Cabecera Norte Línea 204 · Terminal de Zárate (Zárate ↔ Escobar)',
    isTerminal: true,
  },
  {
    id: 'l204-dorrego',
    sequence: 2,
    name: 'Dorrego',
    shortName: 'Dorrego',
    lat: -34.109224,
    lng: -59.020540,
    zone: 'Zárate',
    description: 'Parada Dorrego · Corredor Línea 204',
  },
  {
    id: 'l204-lavalle-laprida',
    sequence: 3,
    name: 'Av. Lavalle y Laprida',
    shortName: 'Lavalle y Laprida',
    lat: -34.113346,
    lng: -59.020433,
    zone: 'Zárate',
    description: 'Cruce Av. Lavalle y Laprida · Línea 204',
  },
  {
    id: 'l204-rotonda-zarate',
    sequence: 4,
    name: 'Rotonda Zárate',
    shortName: 'Rotonda Zárate',
    lat: -34.124043,
    lng: -59.016687,
    zone: 'Zárate / RP 6',
    description: 'Rotonda de Acceso Zárate · Ruta Provincial 6',
  },
  {
    id: 'l204-rp6-ochoa',
    sequence: 5,
    name: 'RP 6 y Ochoa',
    shortName: 'RP 6 y Ochoa',
    lat: -34.145249,
    lng: -59.004401,
    zone: 'RP 6 / El Tatú',
    description: 'Cruce Ruta Provincial 6 y Fernando Ochoa',
  },
  {
    id: 'l204-rp6-bidegain',
    sequence: 6,
    name: 'RP 6 y Bidegain',
    shortName: 'RP 6 y Bidegain',
    lat: -34.152292,
    lng: -58.998289,
    zone: 'RP 6 / Parque Industrial',
    description: 'Cruce Ruta Provincial 6 y Bidegain (Badegain)',
  },
  {
    id: 'l204-rotonda-siderca',
    sequence: 7,
    name: 'Rotonda Siderca',
    shortName: 'Rotonda Siderca',
    lat: -34.162681,
    lng: -58.979649,
    zone: 'Campana / Siderca',
    description: 'Rotonda Tenaris Siderca · Ingreso Campana',
  },
  {
    id: 'l204-rp6-jacob',
    sequence: 8,
    name: 'RP 6 y Jacob',
    shortName: 'RP 6 y Jacob',
    lat: -34.166481,
    lng: -58.975693,
    zone: 'Campana',
    description: 'Cruce Ruta Provincial 6 y Jacob',
  },
  {
    id: 'l204-ameghino-chiclana',
    sequence: 9,
    name: 'Av. Ameghino y Chiclana',
    shortName: 'Ameghino y Chiclana',
    lat: -34.169451,
    lng: -58.968504,
    zone: 'Campana Centro',
    description: 'Cruce Av. Ameghino y Chiclana',
  },
  {
    id: 'l204-ameghino-sarmiento',
    sequence: 10,
    name: 'Av. Ameghino y Sarmiento',
    shortName: 'Ameghino y Sarmiento',
    lat: -34.170644,
    lng: -58.951372,
    zone: 'Campana Centro',
    description: 'Cruce Av. Ameghino y Sarmiento',
  },
  {
    id: 'l204-sarmiento-sivori',
    sequence: 11,
    name: 'Sarmiento y Sívori',
    shortName: 'Sarmiento y Sívori',
    lat: -34.172179,
    lng: -58.950323,
    zone: 'Campana Centro',
    description: 'Cruce Sarmiento y Sívori',
  },
  {
    id: 'l204-sarmiento-bertolini',
    sequence: 12,
    name: 'Sarmiento y Bertolini',
    shortName: 'Sarmiento y Bertolini',
    lat: -34.174774,
    lng: -58.947628,
    zone: 'Campana',
    description: 'Cruce Sarmiento y Bertolini',
  },
  {
    id: 'l204-peron-falucho',
    sequence: 13,
    name: 'Av. Perón y Falucho',
    shortName: 'Perón y Falucho',
    lat: -34.176711,
    lng: -58.944592,
    zone: 'Campana',
    description: 'Cruce Av. Perón y Falucho',
  },
  {
    id: 'l204-6-de-julio-del-pino',
    sequence: 14,
    name: '6 de Julio y Del Pino',
    shortName: '6 de Julio y Del Pino',
    lat: -34.180341,
    lng: -58.942877,
    zone: 'Campana',
    description: 'Cruce Av. 6 de Julio y Del Pino',
  },
  {
    id: 'l204-6-de-julio-uruguay',
    sequence: 15,
    name: '6 de Julio y Uruguay',
    shortName: '6 de Julio y Uruguay',
    lat: -34.183481,
    lng: -58.943126,
    zone: 'Campana',
    description: 'Cruce Av. 6 de Julio y Uruguay',
  },
  {
    id: 'l204-mcdonalds',
    sequence: 16,
    name: "McDonald's",
    shortName: "McDonald's",
    lat: -34.192843,
    lng: -58.943456,
    zone: 'Campana / Panamericana',
    description: "Parada McDonald's · Colectora Sur / Panamericana",
  },
  {
    id: 'l204-colectora-sur-fremi',
    sequence: 17,
    name: 'Colectora Sur y Fremi',
    shortName: 'Colectora y Fremi',
    lat: -34.205408,
    lng: -58.933947,
    zone: 'Colectora Sur',
    description: 'Cruce Colectora Sur y Fremi',
  },
  {
    id: 'l204-colectora-sur-demarco',
    sequence: 18,
    name: 'Colectora Sur y De Marco',
    shortName: 'Colectora y De Marco',
    lat: -34.208406,
    lng: -58.931700,
    zone: 'Colectora Sur',
    description: 'Cruce Colectora Sur y De Marco',
  },
  {
    id: 'l204-colectora-sur-harrichabalet',
    sequence: 19,
    name: 'Colectora Sur y Harrichabalet',
    shortName: 'Colectora y Harrichabalet',
    lat: -34.247223,
    lng: -58.908447,
    zone: 'Otamendi / Panamericana',
    description: 'Cruce Colectora Sur y Harrichabalet',
  },
  {
    id: 'l204-country-el-bosque',
    sequence: 20,
    name: 'Country El Bosque',
    shortName: 'Country El Bosque',
    lat: -34.250953,
    lng: -58.907890,
    zone: 'Panamericana RN 9',
    description: 'Parada Country El Bosque · Panamericana',
  },
  {
    id: 'l204-sofitel',
    sequence: 21,
    name: 'Sofitel',
    shortName: 'Sofitel',
    lat: -34.275804,
    lng: -58.896858,
    zone: 'Los Cardales / Río Luján',
    description: 'Parada Sofitel La Reserva Cardales · Panamericana',
  },
  {
    id: 'l204-colectora-oeste-laureles',
    sequence: 22,
    name: 'Colectora Oeste y Los Laureles',
    shortName: 'Colectora y Laureles',
    lat: -34.326158,
    lng: -58.847195,
    zone: 'Loma Verde / Escobar',
    description: 'Cruce Colectora Oeste y Los Laureles',
  },
  {
    id: 'l204-colectora-oeste-cerros',
    sequence: 23,
    name: 'Colectora Oeste y Los Cerros',
    shortName: 'Colectora y Los Cerros',
    lat: -34.332354,
    lng: -58.831724,
    zone: 'Loma Verde / Escobar',
    description: 'Cruce Colectora Oeste y Los Cerros',
  },
  {
    id: 'l204-colectora-oeste-inmigrantes',
    sequence: 24,
    name: 'Colectora Oeste y Av. Los Inmigrantes',
    shortName: 'Colectora e Inmigrantes',
    lat: -34.347985,
    lng: -58.808885,
    zone: 'Belén de Escobar',
    description: 'Cruce Colectora Oeste y Av. Los Inmigrantes',
  },
  {
    id: 'l204-colectora-oeste-corrientes',
    sequence: 25,
    name: 'Colectora Oeste y Corrientes',
    shortName: 'Colectora y Corrientes',
    lat: -34.350256,
    lng: -58.806213,
    zone: 'Belén de Escobar',
    description: 'Cruce Colectora Oeste y Corrientes',
  },
  {
    id: 'l204-eugenia-tapia-cruz',
    sequence: 26,
    name: 'Eugenia Tapia de Cruz',
    shortName: 'E. Tapia de Cruz',
    lat: -34.353771,
    lng: -58.801667,
    zone: 'Belén de Escobar Centro',
    description: 'Parada Eugenia Tapia de Cruz · Belén de Escobar',
  },
  {
    id: 'l204-25-de-mayo-mcdonalds',
    sequence: 27,
    name: "Av. 25 de Mayo y McDonald's",
    shortName: "25 de Mayo y McDonald's",
    lat: -34.350750,
    lng: -58.798900,
    zone: 'Belén de Escobar Centro',
    description: "Parada Av. 25 de Mayo y McDonald's · Escobar Centro",
  },
  {
    id: 'l204-terminal-escobar',
    sequence: 28,
    name: 'Terminal Escobar',
    shortName: 'Terminal Escobar',
    lat: -34.349677,
    lng: -58.794732,
    zone: 'Escobar Centro',
    description: 'Cabecera Sur Línea 204 · Terminal de Ómnibus de Escobar',
    isTerminal: true,
  },
];

export const LINEA_204_COORDINATES: [number, number][] = LINEA_204_STOPS.map(
  (stop) => [stop.lat, stop.lng]
);
