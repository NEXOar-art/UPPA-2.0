import { SolicitudTransporteFirestore, ViajeProgramadoFirestore } from '../types';
import { getExactDistanceKm } from './geolocation';

const SPANISH_DAYS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const STOP_WORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'a',
  'al',
  'en',
  'por',
  'para',
  'con',
  'sin',
  'y',
  'o',
  'hacia',
  'desde',
  'hasta',
  'av',
  'avenida',
  'calle',
  'ruta',
  'km',
  'parada',
  'estacion',
]);

// Puntos de referencia reales del corredor Zárate - Campana - Parque Industrial - Escobar - Luján para estimar geometría si no hay coords de destino
const KNOWN_CORRIDOR_ANCHORS: { keywords: string[]; lat: number; lng: number; label: string }[] = [
  { keywords: ['plaza eduardo costa', 'eduardo costa', 'catedral campana', 'municipalidad campana', 'palacio municipal campana'], lat: -34.1674, lng: -58.9589, label: 'Plaza Eduardo Costa · Campana' },
  { keywords: ['rocca', 'av rocca', 'boulevard sarmiento', 'varela', '25 de mayo campana', 'rivadavia campana', 'mitre campana', 'terminal campana'], lat: -34.1683, lng: -58.9592, label: 'Campana Centro' },
  { keywords: ['centro de campana', 'campana centro', 'centro campana', 'ciudad de campana', 'centro de la ciudad de campana', 'campana'], lat: -34.1686, lng: -58.9596, label: 'Campana Centro' },
  { keywords: ['hospital san jose', 'san jose campana', 'clinica campana'], lat: -34.1736, lng: -58.9541, label: 'Hospital San José · Campana' },
  { keywords: ['tenaris', 'siderca', 'tenaris siderca'], lat: -34.1562, lng: -58.9478, label: 'Tenaris / Siderca · Campana' },
  { keywords: ['axion', 'esso', 'refineria campana', 'panamericana axion'], lat: -34.1782, lng: -58.9425, label: 'Axion Energy · Campana' },
  { keywords: ['parque industrial campana', 'parque industrial', 'ruta 6 industrial', 'ruta 6 campana'], lat: -34.2125, lng: -58.9455, label: 'Parque Industrial Campana' },
  { keywords: ['toyota', 'planta toyota', 'ruta 9 toyota', 'zarate toyota'], lat: -34.1328, lng: -59.0195, label: 'Toyota Argentina · Zárate' },
  { keywords: ['bayer', 'monsanto', 'holcim', 'minetti', 'nucleoelectrica', 'atucha', 'parque industrial zarate', 'industrial zarate'], lat: -34.1195, lng: -59.0485, label: 'Zona Industrial Zárate' },
  { keywords: ['terminal zarate', 'zarate terminal', 'terminal de zarate'], lat: -34.097511, lng: -59.037037, label: 'Terminal Zárate' },
  { keywords: ['plaza mitre', 'costanera zarate', 'centro zarate', 'zarate centro', 'ciudad de zarate', 'justa lima', 'bingo zarate', 'lavalle', 'mitre', 'zarate'], lat: -34.0985, lng: -59.028, label: 'Zárate Centro' },
  { keywords: ['malvinas', 'vigalondo'], lat: -34.2096, lng: -58.9426, label: 'Barrio Malvinas' },
  { keywords: ['mcdonald', 'panamericana', 'colectora'], lat: -34.1914, lng: -58.9447, label: 'Panamericana / Colectora Sur' },
  { keywords: ['las acacias', 'acacias'], lat: -34.197458, lng: -58.960362, label: 'Las Acacias Campana' },
  { keywords: ['los cardales', 'cardales', 'alto los cardales'], lat: -34.324743, lng: -58.990136, label: 'Cardales' },
  { keywords: ['pioneros', 'los pioneros'], lat: -34.249091, lng: -58.965126, label: 'Los Pioneros' },
  { keywords: ['open door'], lat: -34.486057, lng: -59.081136, label: 'Open Door' },
  { keywords: ['lujan', 'basilica', 'terminal lujan'], lat: -34.560195, lng: -59.120343, label: 'Luján' },
  { keywords: ['maschwitz', 'ingeniero maschwitz'], lat: -34.384, lng: -58.742, label: 'Ing. Maschwitz' },
  { keywords: ['garin'], lat: -34.418, lng: -58.738, label: 'Garín' },
  { keywords: ['escobar', 'tapia de cruz', 'belen de escobar'], lat: -34.349842, lng: -58.795861, label: 'Escobar' },
  { keywords: ['retiro', 'capital', 'caba', 'buenos aires', 'obelisco'], lat: -34.591, lng: -58.374, label: 'CABA / Retiro' },
  { keywords: ['pilar', 'parque industrial pilar'], lat: -34.458, lng: -58.914, label: 'Pilar' },
];

export function normalizeTextForMatch(text?: string | null): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeLocation(text?: string | null): string[] {
  const norm = normalizeTextForMatch(text);
  if (!norm) return [];
  return Array.from(
    new Set(norm.split(' ').filter((w) => w.length >= 2 && !STOP_WORDS.has(w)))
  );
}

export function computeTextSimilarity(a?: string | null, b?: string | null): number {
  const normA = normalizeTextForMatch(a);
  const normB = normalizeTextForMatch(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.includes(normB) || normB.includes(normA)) return 0.9;

  const tokensA = tokenizeLocation(a);
  const tokensB = tokenizeLocation(b);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  let matches = 0;
  for (const ta of tokensA) {
    if (
      tokensB.some(
        (tb) => tb === ta || (ta.length >= 4 && tb.length >= 4 && (tb.includes(ta) || ta.includes(tb)))
      )
    ) {
      matches += 1;
    }
  }
  const unionSize = new Set([...tokensA, ...tokensB]).size;
  return unionSize > 0 ? Math.min(1, (matches * 1.25) / unionSize) : 0;
}

export function inferCoordsFromLocationText(
  text?: string | null
): { lat: number; lng: number } | null {
  const norm = normalizeTextForMatch(text);
  if (!norm) return null;
  for (const anchor of KNOWN_CORRIDOR_ANCHORS) {
    if (anchor.keywords.some((kw) => norm.includes(kw))) {
      return { lat: anchor.lat, lng: anchor.lng };
    }
  }
  return null;
}

const forwardGeocodeCache = new Map<string, { lat: number; lng: number }>();

/**
 * Resuelve coordenadas GPS reales a partir de texto de destino/dirección.
 * Usa anclas locales instantáneas del corredor Zárate-Campana y consulta rápida Photon como respaldo.
 */
export async function resolveCoordsFromLocationText(
  text?: string | null
): Promise<{ lat: number; lng: number } | null> {
  const clean = (text || '').trim();
  if (!clean || clean.length < 3) return null;

  const anchorCoords = inferCoordsFromLocationText(clean);
  if (anchorCoords) return anchorCoords;

  const cacheKey = normalizeTextForMatch(clean);
  if (forwardGeocodeCache.has(cacheKey)) {
    return forwardGeocodeCache.get(cacheKey) || null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    const query = encodeURIComponent(`${clean}, Buenos Aires, Argentina`);
    const resp = await fetch(
      `https://photon.komoot.io/api/?q=${query}&lat=-34.145&lon=-58.985&limit=1`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    const coords = data?.features?.[0]?.geometry?.coordinates;
    if (
      Array.isArray(coords) &&
      coords.length >= 2 &&
      typeof coords[0] === 'number' &&
      typeof coords[1] === 'number'
    ) {
      const resolved = { lat: coords[1], lng: coords[0] };
      forwardGeocodeCache.set(cacheKey, resolved);
      return resolved;
    }
  } catch {
    // Fallback silencioso si no hay red o expira timeout
  }
  return null;
}

export function getSpanishDayOfWeek(dateStr?: string | null): string {
  if (!dateStr) return SPANISH_DAYS[new Date().getDay()];
  const parts = dateStr.trim().split('-').map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    const dt = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    if (!Number.isNaN(dt.getTime())) {
      return SPANISH_DAYS[dt.getDay()];
    }
  }
  return SPANISH_DAYS[new Date().getDay()];
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentHHmm(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function parseMinutesFromHHmm(hora?: string | null): number | null {
  if (!hora) return null;
  const [hStr, mStr] = hora.trim().split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function resolveSolicitudTimestampMs(sol: SolicitudTransporteFirestore): number {
  const raw = sol.fechaSolicitud;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (raw && typeof raw === 'object') {
    if (typeof raw.seconds === 'number') return raw.seconds * 1000;
    if (typeof raw.toMillis === 'function') {
      try {
        return raw.toMillis();
      } catch {}
    }
  }
  return Date.now();
}

export interface SharedRideMatchResult {
  score: number; // 0..100
  nivel: 'alta' | 'media' | 'baja';
  razones: string[];
  origenSimilitud: number;
  destinoSimilitud: number;
  distanciaEntreOrigenesKm: number | null;
  coincidenciaHorario: string;
}

/**
 * Calcula similitud real entre una publicación "Viaje Compartido" de un Pasajero
 * y un Viaje Programado en segundo plano de un Viajante.
 */
export function computeSharedRideMatch(
  solicitud: SolicitudTransporteFirestore,
  viajeProgramado: ViajeProgramadoFirestore
): SharedRideMatchResult {
  const razones: string[] = [];

  // 1. Similitud de Destino (peso 45 pts)
  const destSim = computeTextSimilarity(solicitud.destino, viajeProgramado.destino);
  let destPts = Math.round(destSim * 45);
  const solDestCoords = solicitud.destinoCoords || inferCoordsFromLocationText(solicitud.destino);
  const vpDestCoords = viajeProgramado.destinoCoords || inferCoordsFromLocationText(viajeProgramado.destino);
  if (solDestCoords && vpDestCoords) {
    const destDistKm = getExactDistanceKm(solDestCoords.lat, solDestCoords.lng, vpDestCoords.lat, vpDestCoords.lng);
    if (destDistKm <= 2) destPts = Math.max(destPts, 42);
    else if (destDistKm <= 5) destPts = Math.max(destPts, 32);
    else if (destDistKm <= 10) destPts = Math.max(destPts, 20);
  }
  if (destPts >= 32) {
    razones.push('Destino altamente compatible');
  } else if (destPts >= 18) {
    razones.push('Destino en corredor similar');
  }

  // 2. Similitud / Cercanía de Origen (peso 30 pts)
  const origSim = computeTextSimilarity(solicitud.origen, viajeProgramado.origen);
  let origPts = Math.round(origSim * 25);
  let distanciaEntreOrigenesKm: number | null = null;
  const solOrigCoords = solicitud.origenCoords || inferCoordsFromLocationText(solicitud.origen);
  const vpOrigCoords = viajeProgramado.origenCoords || inferCoordsFromLocationText(viajeProgramado.origen);

  if (solOrigCoords && vpOrigCoords) {
    distanciaEntreOrigenesKm = Number(
      getExactDistanceKm(solOrigCoords.lat, solOrigCoords.lng, vpOrigCoords.lat, vpOrigCoords.lng).toFixed(2)
    );
    if (distanciaEntreOrigenesKm <= 1.2) {
      origPts = Math.max(origPts, 30);
      razones.push(`Orígenes muy cercanos (${distanciaEntreOrigenesKm < 1 ? `${Math.round(distanciaEntreOrigenesKm * 1000)} m` : `${distanciaEntreOrigenesKm} km`})`);
    } else if (distanciaEntreOrigenesKm <= 3.5) {
      origPts = Math.max(origPts, 23);
      razones.push(`Orígenes a ${distanciaEntreOrigenesKm} km`);
    } else if (distanciaEntreOrigenesKm <= 8) {
      origPts = Math.max(origPts, 15);
    }
  } else if (origSim >= 0.5) {
    razones.push('Zona de partida coincidente');
  }

  // 3. Similitud de Fecha, Día y Hora (peso 25 pts)
  const solDateObj = new Date(resolveSolicitudTimestampMs(solicitud));
  const solFecha =
    solicitud.viajeCompartidoFecha ||
    `${solDateObj.getFullYear()}-${String(solDateObj.getMonth() + 1).padStart(2, '0')}-${String(
      solDateObj.getDate()
    ).padStart(2, '0')}`;
  const solHora =
    solicitud.viajeCompartidoHora ||
    `${String(solDateObj.getHours()).padStart(2, '0')}:${String(solDateObj.getMinutes()).padStart(2, '0')}`;
  const solDia = getSpanishDayOfWeek(solFecha);

  let schedulePts = 0;
  let coincidenciaHorario = 'Horario distinto';

  const sameDate = Boolean(viajeProgramado.fecha && solFecha === viajeProgramado.fecha);
  const sameDayOfWeek =
    Boolean(viajeProgramado.diaSemana) &&
    viajeProgramado.diaSemana.toLowerCase() === solDia.toLowerCase();

  if (sameDate) {
    schedulePts += 13;
    coincidenciaHorario = `Mismo día (${viajeProgramado.diaSemana} ${viajeProgramado.fecha})`;
    razones.push(`Coincide fecha (${viajeProgramado.fecha})`);
  } else if (sameDayOfWeek) {
    schedulePts += 8;
    coincidenciaHorario = `Mismo día de semana (${viajeProgramado.diaSemana})`;
    razones.push(`Mismo día (${viajeProgramado.diaSemana})`);
  }

  const vpMins = parseMinutesFromHHmm(viajeProgramado.hora);
  const solMins = parseMinutesFromHHmm(solHora);
  if (vpMins !== null && solMins !== null) {
    const diffMins = Math.abs(vpMins - solMins);
    if (diffMins <= 30) {
      schedulePts += 12;
      razones.push(`Franja horaria exacta (${viajeProgramado.hora})`);
    } else if (diffMins <= 90) {
      schedulePts += 8;
      razones.push(`Horario cercano (±${diffMins} min)`);
    } else if (diffMins <= 180) {
      schedulePts += 4;
    }
  }

  const rawScore = Math.max(0, Math.min(100, destPts + origPts + schedulePts));
  const nivel: 'alta' | 'media' | 'baja' =
    rawScore >= 65 ? 'alta' : rawScore >= 38 ? 'media' : 'baja';

  if (razones.length === 0) {
    razones.push('Posible tramo compartido en zona Zárate ↔ Campana');
  }

  return {
    score: rawScore,
    nivel,
    razones,
    origenSimilitud: Math.round(origSim * 100),
    destinoSimilitud: Math.round(destSim * 100),
    distanciaEntreOrigenesKm,
    coincidenciaHorario,
  };
}

export interface PickupOrderAnalysis {
  ordenSugerido: 'pasajero_primero' | 'viajante_primero';
  primerPunto: {
    rol: 'pasajero' | 'viajante';
    nombre: string;
    origen: string;
  };
  segundoPunto: {
    rol: 'pasajero' | 'viajante';
    nombre: string;
    origen: string;
  };
  distanciaEntrePuntosKm: number | null;
  ahorroEstimadoKm: number;
  usandoGpsChofer: boolean;
  razon: string;
}

/**
 * Analiza ubicaciones reales (Pasajero, Viajante, Destino y GPS del Chofer si existe)
 * para determinar a quién ir a buscar primero y minimizar desvíos/km del vehículo.
 */
export function analyzeOptimalPickupOrder(params: {
  pasajeroNombre: string;
  pasajeroOrigen: string;
  pasajeroCoords?: { lat: number; lng: number } | null;
  viajanteNombre: string;
  viajanteOrigen: string;
  viajanteCoords?: { lat: number; lng: number } | null;
  destino: string;
  destinoCoords?: { lat: number; lng: number } | null;
  driverCoords?: { lat: number; lng: number } | null;
}): PickupOrderAnalysis {
  const pCoords = params.pasajeroCoords || inferCoordsFromLocationText(params.pasajeroOrigen);
  const vCoords = params.viajanteCoords || inferCoordsFromLocationText(params.viajanteOrigen);
  const dCoords = params.destinoCoords || inferCoordsFromLocationText(params.destino);
  const choferCoords = params.driverCoords || null;

  const distanciaEntrePuntosKm =
    pCoords && vCoords
      ? Number(getExactDistanceKm(pCoords.lat, pCoords.lng, vCoords.lat, vCoords.lng).toFixed(2))
      : null;

  // Caso 1: Tenemos coordenadas del chofer + ambos pasajeros (cálculo exacto de ruta total)
  if (choferCoords && pCoords && vCoords) {
    const legCtoP = getExactDistanceKm(choferCoords.lat, choferCoords.lng, pCoords.lat, pCoords.lng);
    const legCtoV = getExactDistanceKm(choferCoords.lat, choferCoords.lng, vCoords.lat, vCoords.lng);
    const legPtoV = getExactDistanceKm(pCoords.lat, pCoords.lng, vCoords.lat, vCoords.lng);
    const legPtoD = dCoords ? getExactDistanceKm(pCoords.lat, pCoords.lng, dCoords.lat, dCoords.lng) : 0;
    const legVtoD = dCoords ? getExactDistanceKm(vCoords.lat, vCoords.lng, dCoords.lat, dCoords.lng) : 0;

    // Opción A: Chofer -> Pasajero -> Viajante (-> Destino)
    const totalPasajeroPrimero = legCtoP + legPtoV + legVtoD;
    // Opción B: Chofer -> Viajante -> Pasajero (-> Destino)
    const totalViajantePrimero = legCtoV + legPtoV + legPtoD;

    const ordenSugerido: 'pasajero_primero' | 'viajante_primero' =
      totalPasajeroPrimero <= totalViajantePrimero ? 'pasajero_primero' : 'viajante_primero';
    const ahorroKm = Number(Math.abs(totalPasajeroPrimero - totalViajantePrimero).toFixed(2));

    const primer =
      ordenSugerido === 'pasajero_primero'
        ? { rol: 'pasajero' as const, nombre: params.pasajeroNombre, origen: params.pasajeroOrigen }
        : { rol: 'viajante' as const, nombre: params.viajanteNombre, origen: params.viajanteOrigen };
    const segundo =
      ordenSugerido === 'pasajero_primero'
        ? { rol: 'viajante' as const, nombre: params.viajanteNombre, origen: params.viajanteOrigen }
        : { rol: 'pasajero' as const, nombre: params.pasajeroNombre, origen: params.pasajeroOrigen };

    return {
      ordenSugerido,
      primerPunto: primer,
      segundoPunto: segundo,
      distanciaEntrePuntosKm,
      ahorroEstimadoKm: ahorroKm,
      usandoGpsChofer: true,
      razon: `Según el GPS del móvil y el rumbo hacia ${params.destino}, conviene buscar primero a ${primer.nombre} (${primer.origen}) y luego pasar por ${segundo.nombre} (${segundo.origen})${ahorroKm > 0 ? `, ahorrando ${ahorroKm} km de recorrido` : ''}.`,
    };
  }

  // Caso 2: Tenemos coordenadas de ambos y del destino (o inferido de corredor):
  // Quien esté más lejos del destino va primero, recogiendo al segundo de paso hacia el destino.
  if (pCoords && vCoords && dCoords) {
    const pToDest = getExactDistanceKm(pCoords.lat, pCoords.lng, dCoords.lat, dCoords.lng);
    const vToDest = getExactDistanceKm(vCoords.lat, vCoords.lng, dCoords.lat, dCoords.lng);
    const pToV = getExactDistanceKm(pCoords.lat, pCoords.lng, vCoords.lat, vCoords.lng);

    const routePasajeroPrimero = pToV + vToDest;
    const routeViajantePrimero = pToV + pToDest;

    const ordenSugerido: 'pasajero_primero' | 'viajante_primero' =
      routePasajeroPrimero <= routeViajantePrimero ? 'pasajero_primero' : 'viajante_primero';
    const ahorroKm = Number(Math.abs(routePasajeroPrimero - routeViajantePrimero).toFixed(2));

    const primer =
      ordenSugerido === 'pasajero_primero'
        ? { rol: 'pasajero' as const, nombre: params.pasajeroNombre, origen: params.pasajeroOrigen }
        : { rol: 'viajante' as const, nombre: params.viajanteNombre, origen: params.viajanteOrigen };
    const segundo =
      ordenSugerido === 'pasajero_primero'
        ? { rol: 'viajante' as const, nombre: params.viajanteNombre, origen: params.viajanteOrigen }
        : { rol: 'pasajero' as const, nombre: params.pasajeroNombre, origen: params.pasajeroOrigen };

    return {
      ordenSugerido,
      primerPunto: primer,
      segundoPunto: segundo,
      distanciaEntrePuntosKm,
      ahorroEstimadoKm: ahorroKm,
      usandoGpsChofer: false,
      razon: `${primer.nombre} se encuentra en un punto previo hacia ${params.destino} (${Math.max(pToDest, vToDest).toFixed(1)} km del destino vs ${Math.min(pToDest, vToDest).toFixed(1)} km). Buscarlo primero permite levantar a ${segundo.nombre} de paso y evitar ${ahorroKm > 0 ? `${ahorroKm} km de desvío` : 'retrocesos'}.`,
    };
  }

  // Caso 3: Coordenadas parciales o solo direcciones textuales -> comparar distancia a punto de origen principal
  // Si solo el viajante tiene coords y están en ruta previa o mismo origen, priorizamos al pasajero titular del código salvo ventaja clara
  const primer = {
    rol: 'pasajero' as const,
    nombre: params.pasajeroNombre,
    origen: params.pasajeroOrigen,
  };
  const segundo = {
    rol: 'viajante' as const,
    nombre: params.viajanteNombre,
    origen: params.viajanteOrigen,
  };

  return {
    ordenSugerido: 'pasajero_primero',
    primerPunto: primer,
    segundoPunto: segundo,
    distanciaEntrePuntosKm,
    ahorroEstimadoKm: 0,
    usandoGpsChofer: false,
    razon: `Conviene buscar primero a ${params.pasajeroNombre} (titular de la solicitud y del código de abordaje) en ${params.pasajeroOrigen} y luego sumar a ${params.viajanteNombre} en ${params.viajanteOrigen} rumbo a ${params.destino}.`,
  };
}

export interface ViajanteToViajanteMatchResult {
  score: number; // 0..100
  nivel: 'alta' | 'media' | 'baja';
  razones: string[];
  distanciaEntreDestinosKm: number | null;
  distanciaEntreOrigenesKm: number | null;
  mismaEmpresa: boolean;
  coincidenciaHorario: string;
}

/**
 * Calcula compatibilidad GPS real entre dos usuarios con rol "Viajante" (e.g.
 * uno va al Centro de Campana y otro a Plaza Eduardo Costa -> cercanos por GPS,
 * o ambos tienen Viajes Laborales hacia la misma empresa de destino).
 */
export function computeViajanteToViajanteMatch(
  vpA: ViajeProgramadoFirestore,
  vpB: ViajeProgramadoFirestore
): ViajanteToViajanteMatchResult {
  const razones: string[] = [];

  if (vpA.viajeCompartido === false || vpB.viajeCompartido === false) {
    return {
      score: 0,
      nivel: 'baja',
      razones: ['Viaje compartido desactivado en una de las agendas'],
      distanciaEntreDestinosKm: null,
      distanciaEntreOrigenesKm: null,
      mismaEmpresa: false,
      coincidenciaHorario: 'Sin coincidencia',
    };
  }

  // 1. Compatibilidad por GPS y texto del destino (hasta 55 pts)
  const destSim = computeTextSimilarity(vpA.destino, vpB.destino);
  let destPts = Math.round(destSim * 50);
  let distanciaEntreDestinosKm: number | null = null;
  const coordsDestA = vpA.destinoCoords || inferCoordsFromLocationText(vpA.destino);
  const coordsDestB = vpB.destinoCoords || inferCoordsFromLocationText(vpB.destino);

  if (coordsDestA && coordsDestB) {
    distanciaEntreDestinosKm = Number(
      getExactDistanceKm(coordsDestA.lat, coordsDestA.lng, coordsDestB.lat, coordsDestB.lng).toFixed(2)
    );
    if (distanciaEntreDestinosKm <= 1.0) {
      destPts = Math.max(destPts, 55);
      const distLabel =
        distanciaEntreDestinosKm < 1
          ? `${Math.max(50, Math.round(distanciaEntreDestinosKm * 1000))} m`
          : `${distanciaEntreDestinosKm} km`;
      razones.push(`Destinos GPS muy cercanos (${distLabel})`);
    } else if (distanciaEntreDestinosKm <= 2.5) {
      destPts = Math.max(destPts, 48);
      razones.push(`Destinos GPS compatibles (${distanciaEntreDestinosKm} km)`);
    } else if (distanciaEntreDestinosKm <= 5.0) {
      destPts = Math.max(destPts, 34);
      razones.push(`Destinos en la misma zona GPS (${distanciaEntreDestinosKm} km)`);
    } else if (distanciaEntreDestinosKm <= 10.0) {
      destPts = Math.max(destPts, 18);
    }
  } else if (destSim >= 0.5) {
    razones.push('Destino altamente compatible');
  }

  // 2. Coincidencia Laboral / Empresa de destino (hasta +22 pts bonus)
  let laboralPts = 0;
  let mismaEmpresa = false;
  const empA = (vpA.empresaDestino || '').trim();
  const empB = (vpB.empresaDestino || '').trim();
  if (empA && empB) {
    const empSim = computeTextSimilarity(empA, empB);
    if (empSim >= 0.55) {
      mismaEmpresa = true;
      laboralPts = 22;
      razones.push(`Viaje Laboral compatible (${empA})`);
    }
  } else if (empA && computeTextSimilarity(empA, vpB.destino) >= 0.5) {
    mismaEmpresa = true;
    laboralPts = 15;
    razones.push(`Destino laboral compatible (${empA})`);
  } else if (empB && computeTextSimilarity(empB, vpA.destino) >= 0.5) {
    mismaEmpresa = true;
    laboralPts = 15;
    razones.push(`Destino laboral compatible (${empB})`);
  }

  // 3. Cercanía de punto de partida / origen (hasta 25 pts)
  const origSim = computeTextSimilarity(vpA.origen, vpB.origen);
  let origPts = Math.round(origSim * 20);
  let distanciaEntreOrigenesKm: number | null = null;
  const coordsOrigA = vpA.origenCoords || inferCoordsFromLocationText(vpA.origen);
  const coordsOrigB = vpB.origenCoords || inferCoordsFromLocationText(vpB.origen);

  if (coordsOrigA && coordsOrigB) {
    distanciaEntreOrigenesKm = Number(
      getExactDistanceKm(coordsOrigA.lat, coordsOrigA.lng, coordsOrigB.lat, coordsOrigB.lng).toFixed(2)
    );
    if (distanciaEntreOrigenesKm <= 1.5) {
      origPts = Math.max(origPts, 25);
      razones.push(
        `Puntos de partida cercanos (${
          distanciaEntreOrigenesKm < 1
            ? `${Math.round(distanciaEntreOrigenesKm * 1000)} m`
            : `${distanciaEntreOrigenesKm} km`
        })`
      );
    } else if (distanciaEntreOrigenesKm <= 4.0) {
      origPts = Math.max(origPts, 18);
      razones.push(`Partida en corredor (${distanciaEntreOrigenesKm} km)`);
    } else if (distanciaEntreOrigenesKm <= 9.0) {
      origPts = Math.max(origPts, 10);
    }
  }

  // 4. Coincidencia de fecha y franja horaria (hasta 20 pts)
  let schedulePts = 0;
  let coincidenciaHorario = 'Horario flexible';
  const sameDate = Boolean(vpA.fecha && vpB.fecha && vpA.fecha === vpB.fecha);
  const sameDay = Boolean(
    vpA.diaSemana && vpB.diaSemana && vpA.diaSemana.toLowerCase() === vpB.diaSemana.toLowerCase()
  );
  if (sameDate) {
    schedulePts += 10;
    coincidenciaHorario = `Mismo día (${vpA.diaSemana} ${vpA.fecha})`;
  } else if (sameDay) {
    schedulePts += 6;
    coincidenciaHorario = `Mismo día (${vpA.diaSemana})`;
  }

  const minsA = parseMinutesFromHHmm(vpA.hora);
  const minsB = parseMinutesFromHHmm(vpB.hora);
  if (minsA !== null && minsB !== null) {
    const diff = Math.abs(minsA - minsB);
    if (diff <= 30) {
      schedulePts += 10;
      razones.push(`Horario casi idéntico (${vpB.hora} hs)`);
    } else if (diff <= 90) {
      schedulePts += 7;
      razones.push(`Horario compatible (±${diff} min)`);
    } else if (diff <= 180) {
      schedulePts += 3;
    }
  }

  const rawScore = Math.max(0, Math.min(100, destPts + laboralPts + origPts + schedulePts));
  const nivel: 'alta' | 'media' | 'baja' =
    rawScore >= 70 ? 'alta' : rawScore >= 42 ? 'media' : 'baja';

  if (razones.length === 0) {
    razones.push('Corredor Zárate ↔ Campana');
  }

  return {
    score: rawScore,
    nivel,
    razones,
    distanciaEntreDestinosKm,
    distanciaEntreOrigenesKm,
    mismaEmpresa,
    coincidenciaHorario,
  };
}

export type ViajanteCompatibilityMode = 'none' | 'waiting' | 'compatible' | 'emparejado';

export interface ViajanteScheduledMatchInfo {
  vp: ViajeProgramadoFirestore;
  sol: SolicitudTransporteFirestore;
  score: number;
  nivel: 'alta' | 'media' | 'baja';
  razones: string[];
}

export interface ViajanteToViajanteMatchInfo {
  myVp: ViajeProgramadoFirestore;
  peerVp: ViajeProgramadoFirestore;
  match: ViajanteToViajanteMatchResult;
}

export interface PerViajeCompatibilityStatus {
  status: 'esperando' | 'compatible' | 'emparejado';
  score?: number;
  pasajeroNombre?: string;
  pasajeroOrigen?: string;
  pasajeroDestino?: string;
  solicitudId?: string;
  razones?: string[];
  hasIncomingProposal?: boolean;
  peerViajanteNombre?: string;
  peerDestino?: string;
  peerDistanciaDestKm?: number | null;
  empresaDestino?: string | null;
}

export interface ViajanteCompatibilityEvaluation {
  mode: ViajanteCompatibilityMode;
  bestCompatible: ViajanteScheduledMatchInfo | null;
  compatibleMatches: ViajanteScheduledMatchInfo[];
  peerCompatibleMatches: ViajanteToViajanteMatchInfo[];
  bestPeerCompatible: ViajanteToViajanteMatchInfo | null;
  incomingProposals: ViajeProgramadoFirestore[];
  bestIncomingProposal: ViajeProgramadoFirestore | null;
  emparejadoTrips: { vp: ViajeProgramadoFirestore; sol: SolicitudTransporteFirestore | null }[];
  perViaje: Record<string, PerViajeCompatibilityStatus>;
  alertKey: string;
}

/**
 * Evalúa en tiempo real si los Viajes Programados de un Viajante tienen:
 * - Propuestas mutuas pendientes de otros Viajantes
 * - Compatibilidad GPS de destino / empresa laboral con otros Viajantes
 * - Compatibilidad con pedidos de Pasajeros que aceptaron Viaje Compartido
 * - O si ya fueron emparejados/vinculados.
 */
export function evaluateViajanteScheduledCompatibility(params: {
  myViajesProgramados: ViajeProgramadoFirestore[];
  allViajesProgramados?: ViajeProgramadoFirestore[];
  currentUserId?: string;
  currentUserName?: string;
  solicitudes: SolicitudTransporteFirestore[];
  myLinkedSharedRides?: SolicitudTransporteFirestore[];
  hasActiveAutoProviders?: boolean;
  minScore?: number;
}): ViajanteCompatibilityEvaluation {
  const {
    myViajesProgramados,
    allViajesProgramados = [],
    currentUserId = '',
    currentUserName = '',
    solicitudes,
    myLinkedSharedRides = [],
    hasActiveAutoProviders = true,
    minScore = 30,
  } = params;

  const perViaje: Record<string, PerViajeCompatibilityStatus> = {};
  const compatibleMatches: ViajanteScheduledMatchInfo[] = [];
  const peerCompatibleMatches: ViajanteToViajanteMatchInfo[] = [];
  const incomingProposals: ViajeProgramadoFirestore[] = [];
  const emparejadoTrips: { vp: ViajeProgramadoFirestore; sol: SolicitudTransporteFirestore | null }[] = [];

  if (myViajesProgramados.length === 0 && myLinkedSharedRides.length === 0) {
    return {
      mode: 'none',
      bestCompatible: null,
      compatibleMatches: [],
      peerCompatibleMatches: [],
      bestPeerCompatible: null,
      incomingProposals: [],
      bestIncomingProposal: null,
      emparejadoTrips: [],
      perViaje,
      alertKey: '',
    };
  }

  const openSharedRequests = hasActiveAutoProviders
    ? solicitudes.filter(
        (sol) =>
          Boolean(sol.viajeCompartido) &&
          sol.tipoVehiculoRequerido === 'auto' &&
          !sol.viajanteId &&
          !sol.esEntreViajantes &&
          sol.estado !== 'completado' &&
          sol.estado !== 'cancelado' &&
          sol.estado !== 'anulado' &&
          sol.estado !== 'expirada'
      )
    : [];

  const cleanMe = currentUserName.trim().toLowerCase();
  const peerActiveViajes = allViajesProgramados.filter((otherVp) => {
    if (otherVp.estado !== 'activo') return false;
    if (otherVp.viajeCompartido === false || otherVp.publicadoSegundoPlano === false) return false;
    const sameId = Boolean(currentUserId && otherVp.viajanteId === currentUserId);
    const sameName = Boolean(cleanMe && otherVp.viajanteNombre.trim().toLowerCase() === cleanMe);
    if (sameId || sameName) return false;
    return !myViajesProgramados.some((m) => m.id === otherVp.id);
  });

  for (const vp of myViajesProgramados) {
    const linkedSol =
      myLinkedSharedRides.find(
        (s) =>
          s.viajeProgramadoId === vp.id ||
          (vp.solicitudVinculadaId && s.id === vp.solicitudVinculadaId)
      ) ||
      (vp.solicitudVinculadaId
        ? solicitudes.find((s) => s.id === vp.solicitudVinculadaId) || null
        : null);

    if (vp.estado === 'emparejado' || linkedSol) {
      const companionName =
        linkedSol && linkedSol.esEntreViajantes
          ? currentUserId && linkedSol.pasajeroId === currentUserId
            ? linkedSol.viajanteNombre || vp.pasajeroVinculadoNombre || 'Viajante'
            : linkedSol.nombrePasajero
          : linkedSol?.nombrePasajero || vp.pasajeroVinculadoNombre || 'Pasajero';
      perViaje[vp.id] = {
        status: 'emparejado',
        pasajeroNombre: companionName,
        pasajeroOrigen: linkedSol?.origen,
        pasajeroDestino: linkedSol?.destino || vp.destino,
        solicitudId: linkedSol?.id || vp.solicitudVinculadaId || undefined,
        empresaDestino: linkedSol?.empresaDestino || vp.empresaDestino || null,
      };
      emparejadoTrips.push({ vp, sol: linkedSol || null });
      continue;
    }

    // 1. Verificar propuesta entrante de otro Viajante pendiente de aceptación mutua
    if (vp.propuestaEstado === 'pendiente' && vp.propuestaViajanteNombre) {
      incomingProposals.push(vp);
      perViaje[vp.id] = {
        status: 'compatible',
        score: vp.propuestaScore || 88,
        pasajeroNombre: vp.propuestaViajanteNombre,
        pasajeroOrigen: vp.propuestaViajanteOrigen || '',
        pasajeroDestino: vp.propuestaViajanteDestino || vp.destino,
        hasIncomingProposal: true,
        peerViajanteNombre: vp.propuestaViajanteNombre,
        peerDestino: vp.propuestaViajanteDestino || vp.destino,
        peerDistanciaDestKm: vp.propuestaDistanciaDestinoKm ?? null,
        empresaDestino: vp.propuestaEmpresaDestino || vp.empresaDestino || null,
        razones: [
          `Otro Viajante (${vp.propuestaViajanteNombre}) quiere compartir Auto Taxi`,
        ],
      };
      continue;
    }

    // 2. Buscar compatibilidad con otro Viajante por destino GPS (si Viaje Compartido está activo)
    let bestPeerForVp: ViajanteToViajanteMatchInfo | null = null;
    if (vp.viajeCompartido !== false) {
      for (const peerVp of peerActiveViajes) {
        const peerMatch = computeViajanteToViajanteMatch(vp, peerVp);
        const isCompatibleDest =
          peerMatch.score >= 42 ||
          (peerMatch.distanciaEntreDestinosKm !== null && peerMatch.distanciaEntreDestinosKm <= 3.0) ||
          peerMatch.mismaEmpresa;
        if (isCompatibleDest && peerMatch.score >= 38) {
          if (!bestPeerForVp || peerMatch.score > bestPeerForVp.match.score) {
            bestPeerForVp = { myVp: vp, peerVp, match: peerMatch };
          }
        }
      }
      if (bestPeerForVp) {
        peerCompatibleMatches.push(bestPeerForVp);
      }
    }

    // 3. Buscar compatibilidad con pedidos de Pasajeros (Auto Taxi compartido)
    let bestForVp: ViajanteScheduledMatchInfo | null = null;
    if (vp.viajeCompartido !== false) {
      for (const sol of openSharedRequests) {
        const baseMatch = computeSharedRideMatch(sol, vp);
        const isDirectTag = Boolean(sol.matchedViajeProgramadoId && sol.matchedViajeProgramadoId === vp.id);
        const effectiveScore = isDirectTag
          ? Math.max(baseMatch.score, sol.matchedViajeProgramadoScore || 78)
          : baseMatch.score;

        if (effectiveScore >= minScore) {
          const razones = isDirectTag && !baseMatch.razones.some((r) => r.includes('Pasajero'))
            ? ['Pasajero aceptó Viaje Compartido compatible', ...baseMatch.razones]
            : baseMatch.razones;
          if (!bestForVp || effectiveScore > bestForVp.score) {
            bestForVp = {
              vp,
              sol,
              score: effectiveScore,
              nivel: effectiveScore >= 65 ? 'alta' : effectiveScore >= 38 ? 'media' : 'baja',
              razones,
            };
          }
        }
      }
    }

    if (bestForVp && (!bestPeerForVp || bestForVp.score >= bestPeerForVp.match.score)) {
      perViaje[vp.id] = {
        status: 'compatible',
        score: bestForVp.score,
        pasajeroNombre: bestForVp.sol.nombrePasajero,
        pasajeroOrigen: bestForVp.sol.origen,
        pasajeroDestino: bestForVp.sol.destino,
        solicitudId: bestForVp.sol.id,
        razones: bestForVp.razones,
      };
      compatibleMatches.push(bestForVp);
    } else if (bestPeerForVp) {
      perViaje[vp.id] = {
        status: 'compatible',
        score: bestPeerForVp.match.score,
        peerViajanteNombre: bestPeerForVp.peerVp.viajanteNombre,
        peerDestino: bestPeerForVp.peerVp.destino,
        peerDistanciaDestKm: bestPeerForVp.match.distanciaEntreDestinosKm,
        empresaDestino: bestPeerForVp.peerVp.empresaDestino || vp.empresaDestino || null,
        razones: bestPeerForVp.match.razones,
      };
    } else {
      perViaje[vp.id] = { status: 'esperando' };
    }
  }

  compatibleMatches.sort((a, b) => b.score - a.score);
  peerCompatibleMatches.sort((a, b) => b.match.score - a.match.score);
  const bestCompatible = compatibleMatches[0] || null;
  const bestPeerCompatible = peerCompatibleMatches[0] || null;
  const bestIncomingProposal = incomingProposals[0] || null;

  let mode: ViajanteCompatibilityMode = 'waiting';
  if (
    incomingProposals.length > 0 ||
    compatibleMatches.length > 0 ||
    peerCompatibleMatches.length > 0
  ) {
    mode = 'compatible';
  } else if (emparejadoTrips.length > 0 || myLinkedSharedRides.length > 0) {
    mode = 'emparejado';
  } else if (myViajesProgramados.length === 0) {
    mode = 'none';
  }

  const compatSig = compatibleMatches.map((m) => `${m.vp.id}:${m.sol.id}`).join('|');
  const peerSig = peerCompatibleMatches.map((p) => `${p.myVp.id}:${p.peerVp.id}`).join('|');
  const propSig = incomingProposals.map((p) => `${p.id}:${p.propuestaViajanteId || ''}`).join('|');
  const empSig = emparejadoTrips.map((e) => `${e.vp.id}:${e.sol?.id || ''}`).join('|');
  const alertKey = `${mode}__${compatSig}__${peerSig}__${propSig}__${empSig}`;

  return {
    mode,
    bestCompatible,
    compatibleMatches,
    peerCompatibleMatches,
    bestPeerCompatible,
    incomingProposals,
    bestIncomingProposal,
    emparejadoTrips,
    perViaje,
    alertKey,
  };
}

