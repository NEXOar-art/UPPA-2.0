export type RotondaVehicleKind = 'car' | 'bus' | 'moto';

export interface RotondaVehicleSpec {
  id: string;
  kind: RotondaVehicleKind;
  color: string;
  accentColor: string;
  baseFraction: number;
  laneOffsetDeg: number;
  phaseOffset: number;
  speedJitter: number;
}

const CAR_PALETTE = [
  { body: '#F8FAFC', accent: '#334155' }, // Blanco
  { body: '#FACC15', accent: '#1E293B' }, // Taxi amarillo
  { body: '#38BDF8', accent: '#0C4A6E' }, // Celeste
  { body: '#CBD5E1', accent: '#334155' }, // Plata
  { body: '#F87171', accent: '#7F1D1D' }, // Rojo suave
  { body: '#34D399', accent: '#064E3B' }, // Verde menta
];

const BUS_PALETTE = [
  { body: '#FFFFFF', accent: '#16A34A' }, // Colectivo verde/blanco
  { body: '#FEF08A', accent: '#1E293B' }, // Línea amarilla
  { body: '#E0F2FE', accent: '#0284C7' }, // Línea azul
];

const MOTO_PALETTE = [
  { body: '#22C55E', accent: '#FFFFFF' }, // Casco verde
  { body: '#F59E0B', accent: '#111827' }, // Casco ámbar
  { body: '#EF4444', accent: '#FFFFFF' }, // Casco rojo
  { body: '#06B6D4', accent: '#0F172A' }, // Casco cyan
];

/**
 * Construye una flota equilibrada de autitos, colectivos y motos distribuida
 * alrededor de la traza cerrada de la Rotonda Macdonald según la densidad real.
 */
export function buildRotondaVehicleRoster(
  vehicleMix: { cars: number; buses: number; motos: number },
  densityFactor: number
): RotondaVehicleSpec[] {
  const total = vehicleMix.cars + vehicleMix.buses + vehicleMix.motos;
  if (total <= 0) return [];

  // Intercalar tipos para que se vean variados alrededor de toda la rotonda
  const kinds: RotondaVehicleKind[] = [];
  let cLeft = vehicleMix.cars;
  let bLeft = vehicleMix.buses;
  let mLeft = vehicleMix.motos;

  while (kinds.length < total) {
    if (cLeft > 0) {
      kinds.push('car');
      cLeft--;
    }
    if (mLeft > 0) {
      kinds.push('moto');
      mLeft--;
    }
    if (cLeft > 0) {
      kinds.push('car');
      cLeft--;
    }
    if (bLeft > 0) {
      kinds.push('bus');
      bLeft--;
    }
  }

  let carIdx = 0;
  let busIdx = 0;
  let motoIdx = 0;

  return kinds.map((kind, i) => {
    const baseFraction = i / total;
    const isHeavy = densityFactor >= 0.52;
    const laneOffsetDeg =
      kind === 'moto'
        ? (i % 2 === 0 ? 1 : -1) * (isHeavy ? 0.000032 : 0.000024)
        : kind === 'bus'
        ? -0.000012
        : (i % 2 === 0 ? 1 : -1) * 0.000016;

    const palette =
      kind === 'bus'
        ? BUS_PALETTE[busIdx++ % BUS_PALETTE.length]
        : kind === 'moto'
        ? MOTO_PALETTE[motoIdx++ % MOTO_PALETTE.length]
        : CAR_PALETTE[carIdx++ % CAR_PALETTE.length];

    return {
      id: `rotonda-v-${kind}-${i}`,
      kind,
      color: palette.body,
      accentColor: palette.accent,
      baseFraction,
      laneOffsetDeg,
      phaseOffset: i * 1.17,
      speedJitter: kind === 'moto' ? 1.06 : kind === 'bus' ? 0.96 : 1.0,
    };
  });
}

/**
 * Genera el SVG cenital limpio orientado hacia arriba (0° = Norte) para que
 * la rotación coincida con el bearing geográfico real del circuito.
 */
export function buildRotondaVehicleSvg(
  spec: RotondaVehicleSpec,
  braking: boolean
): string {
  const brakeCls = braking ? ' class="uppa-rotonda-brake-light"' : '';
  const brakeFill = braking ? '#FF2E2E' : '#991B1B';

  if (spec.kind === 'bus') {
    return `
      <svg width="13" height="24" viewBox="0 0 13 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="1.2" y="1.2" width="10.6" height="21.6" rx="2.6" fill="${spec.color}" stroke="#0F172A" stroke-width="1.2"/>
        <rect x="2.4" y="2.6" width="8.2" height="3.2" rx="1" fill="#0F172A"/>
        <rect x="2.8" y="6.8" width="7.4" height="2.4" rx="0.8" fill="${spec.accentColor}"/>
        <rect x="3.5" y="10.2" width="6" height="4.2" rx="1" fill="#CBD5E1"/>
        <rect x="3.5" y="15.4" width="6" height="3.8" rx="1" fill="#CBD5E1"/>
        <rect x="2.5" y="20.1" width="8" height="1.6" rx="0.6" fill="#0F172A"/>
        <circle cx="3.2" cy="1.8" r="0.9" fill="#FEF9C3"/>
        <circle cx="9.8" cy="1.8" r="0.9" fill="#FEF9C3"/>
        <rect x="2.1" y="22.1" width="2.5" height="1.2" rx="0.5" fill="${brakeFill}"${brakeCls}/>
        <rect x="8.4" y="22.1" width="2.5" height="1.2" rx="0.5" fill="${brakeFill}"${brakeCls}/>
      </svg>
    `;
  }

  if (spec.kind === 'moto') {
    return `
      <svg width="9" height="16" viewBox="0 0 9 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="3.3" y="1.5" width="2.4" height="13" rx="1.2" fill="#1E293B"/>
        <path d="M1.2 4.6H7.8" stroke="#0F172A" stroke-width="1.3" stroke-linecap="round"/>
        <circle cx="4.5" cy="7.4" r="2.7" fill="${spec.color}" stroke="#0F172A" stroke-width="1"/>
        <path d="M3.1 6.2C3.7 5.5 5.3 5.5 5.9 6.2" stroke="${spec.accentColor}" stroke-width="0.9" stroke-linecap="round"/>
        <circle cx="4.5" cy="1.6" r="1" fill="#FEF08A"/>
        <circle cx="4.5" cy="14.3" r="0.9" fill="${brakeFill}"${brakeCls}/>
      </svg>
    `;
  }

  // Auto compacto cenital
  return `
    <svg width="12" height="19" viewBox="0 0 12 19" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="1.2" y="1.2" width="9.6" height="16.6" rx="2.9" fill="${spec.color}" stroke="#0F172A" stroke-width="1.15"/>
      <path d="M2.6 5.8C3.2 4.6 8.8 4.6 9.4 5.8L9 7.8H3L2.6 5.8Z" fill="${spec.accentColor}"/>
      <rect x="2.9" y="8.1" width="6.2" height="4.8" rx="1.1" fill="${spec.color}" stroke="#0F172A" stroke-width="0.7" opacity="0.95"/>
      <path d="M3 13.4H9L8.5 15.1C8.2 15.6 3.8 15.6 3.5 15.1L3 13.4Z" fill="${spec.accentColor}"/>
      <circle cx="3.1" cy="1.8" r="0.85" fill="#FEF9C3"/>
      <circle cx="8.9" cy="1.8" r="0.85" fill="#FEF9C3"/>
      <rect x="2.2" y="17.1" width="2.3" height="1.1" rx="0.45" fill="${brakeFill}"${brakeCls}/>
      <rect x="7.5" y="17.1" width="2.3" height="1.1" rx="0.45" fill="${brakeFill}"${brakeCls}/>
    </svg>
  `;
}
