import { getExactDistanceKm, UserLocation } from './geolocation';

export interface KnownCityAnchor {
  name: string;
  keywords: string[];
  lat: number;
  lng: number;
}

export const KNOWN_UPPA_CITIES: KnownCityAnchor[] = [
  {
    name: 'Campana',
    keywords: ['campana', 'plaza eduardo costa', 'barrio malvinas', 'las acacias', 'otamendi', 'rio lujan'],
    lat: -34.1683,
    lng: -58.9592,
  },
  {
    name: 'Zárate',
    keywords: ['zarate', 'justa lima', 'km 83', 'villa fox'],
    lat: -34.0985,
    lng: -59.028,
  },
  {
    name: 'Lima',
    keywords: ['lima', 'ciudad de lima'],
    lat: -34.0439,
    lng: -59.1944,
  },
  {
    name: 'Escobar',
    keywords: ['escobar', 'belen de escobar', 'tapia de cruz'],
    lat: -34.3498,
    lng: -58.7959,
  },
  {
    name: 'Ing. Maschwitz',
    keywords: ['maschwitz', 'ingeniero maschwitz'],
    lat: -34.384,
    lng: -58.742,
  },
  {
    name: 'Garín',
    keywords: ['garin'],
    lat: -34.418,
    lng: -58.738,
  },
  {
    name: 'Benavídez',
    keywords: ['benavidez'],
    lat: -34.411,
    lng: -58.695,
  },
  {
    name: 'Gral. Pacheco',
    keywords: ['pacheco', 'general pacheco'],
    lat: -34.455,
    lng: -58.636,
  },
  {
    name: 'Tigre',
    keywords: ['tigre'],
    lat: -34.426,
    lng: -58.579,
  },
  {
    name: 'Los Cardales',
    keywords: ['cardales', 'los cardales', 'los pioneros'],
    lat: -34.3247,
    lng: -58.9901,
  },
  {
    name: 'Capilla del Señor',
    keywords: ['capilla del senor', 'exaltacion de la cruz'],
    lat: -34.2916,
    lng: -59.1011,
  },
  {
    name: 'Luján',
    keywords: ['lujan', 'open door'],
    lat: -34.5602,
    lng: -59.1203,
  },
  {
    name: 'Pilar',
    keywords: ['pilar', 'fatima'],
    lat: -34.458,
    lng: -58.914,
  },
  {
    name: 'San Pedro',
    keywords: ['san pedro'],
    lat: -33.6795,
    lng: -59.6669,
  },
  {
    name: 'Baradero',
    keywords: ['baradero'],
    lat: -33.8126,
    lng: -59.5059,
  },
  {
    name: 'Villa Ballester',
    keywords: ['villa ballester', 'ballester'],
    lat: -34.549,
    lng: -58.556,
  },
  {
    name: 'CABA / Retiro',
    keywords: ['caba', 'retiro', 'capital federal', 'ciudad autonoma'],
    lat: -34.591,
    lng: -58.374,
  },
];

export const UPPA_SUGGESTED_CITIES: string[] = [
  'Campana',
  'Zárate',
  'Escobar',
  'Lima',
  'Los Cardales',
  'Ing. Maschwitz',
  'Pilar',
  'Luján',
];

function normalizeCityToken(value?: string | null): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCityName(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const norm = normalizeCityToken(trimmed);
  for (const city of KNOWN_UPPA_CITIES) {
    const canonicalNorm = normalizeCityToken(city.name);
    if (norm === canonicalNorm || city.keywords.some((kw) => norm === kw)) {
      return city.name;
    }
  }
  return trimmed.replace(/\s+/g, ' ');
}

export function isSameCity(a?: string | null, b?: string | null): boolean {
  const normA = normalizeCityToken(normalizeCityName(a));
  const normB = normalizeCityToken(normalizeCityName(b));
  if (!normA || !normB) return false;
  return normA === normB || normA.includes(normB) || normB.includes(normA);
}

export function inferCityFromText(text?: string | null): string | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;

  // Ignorar etiquetas genéricas de corredor o coordenadas puras
  if (/^\s*-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?\s*$/.test(trimmed)) {
    return null;
  }
  if (/zarate\s*[↔\-/]\s*campana/i.test(trimmed)) {
    return null;
  }

  const norm = normalizeCityToken(trimmed);
  if (!norm) return null;

  // Buscar coincidencia explícita con ciudades del corredor (priorizar ciudad mencionada al final en "Calle 123, Campana")
  const commaParts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = commaParts.length - 1; i >= 0; i--) {
    const partNorm = normalizeCityToken(commaParts[i]);
    for (const city of KNOWN_UPPA_CITIES) {
      if (
        partNorm === normalizeCityToken(city.name) ||
        city.keywords.some((kw) => partNorm.includes(kw))
      ) {
        return city.name;
      }
    }
  }

  for (const city of KNOWN_UPPA_CITIES) {
    if (
      norm.includes(normalizeCityToken(city.name)) ||
      city.keywords.some((kw) => norm.includes(kw))
    ) {
      return city.name;
    }
  }

  return null;
}

export function inferCityFromCoords(lat?: number, lng?: number): string | null {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }

  let bestCity: string | null = null;
  let bestDistKm = Infinity;

  for (const city of KNOWN_UPPA_CITIES) {
    const dist = getExactDistanceKm(lat, lng, city.lat, city.lng);
    if (dist < bestDistKm) {
      bestDistKm = dist;
      bestCity = city.name;
    }
  }

  return bestDistKm <= 18 ? bestCity : null;
}

export function resolveServiceCity(input: {
  ciudad?: string | null;
  zone?: string | null;
  lat?: number;
  lng?: number;
}): string {
  const explicit = normalizeCityName(input.ciudad);
  if (explicit) return explicit;

  const fromZone = inferCityFromText(input.zone);
  if (fromZone) return fromZone;

  const fromCoords = inferCityFromCoords(input.lat, input.lng);
  if (fromCoords) return fromCoords;

  const cleanZone = (input.zone || '').trim();
  if (
    cleanZone &&
    !/^\s*-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?\s*$/.test(cleanZone)
  ) {
    return cleanZone;
  }

  return 'Zárate / Campana';
}

export function resolvePassengerCity(userLocation?: UserLocation | null): string | null {
  if (!userLocation) return null;
  const fromAddr = inferCityFromText(userLocation.address);
  if (fromAddr) return fromAddr;
  return inferCityFromCoords(userLocation.lat, userLocation.lng);
}
