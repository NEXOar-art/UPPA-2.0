export type TrainDayType = 'lunes_viernes' | 'sabados' | 'domingos_feriados';
export type TrainDirection = 'hacia_zarate' | 'hacia_ballester';

export interface TrainStationMeta {
  id: string;
  name: string;
  shortName: string;
  kmOrder: number; // 0 (Villa Ballester) -> 10 (Zárate)
  isHighlightedCity?: boolean;
  zoneLabel: string;
}

export const TRAIN_STATIONS_ORDER_ASC: TrainStationMeta[] = [
  { id: 'villa_ballester', name: 'Villa Ballester', shortName: 'V. Ballester', kmOrder: 0, zoneLabel: 'Combinación a Retiro' },
  { id: 'bancalari', name: 'Bancalari', shortName: 'Bancalari', kmOrder: 1, zoneLabel: 'GBA Norte' },
  { id: 'pacheco', name: 'Pacheco', shortName: 'Pacheco', kmOrder: 2, zoneLabel: 'Tigre' },
  { id: 'benavidez', name: 'Benavídez', shortName: 'Benavídez', kmOrder: 3, zoneLabel: 'Tigre' },
  { id: 'maschwitz', name: 'Maschwitz', shortName: 'Maschwitz', kmOrder: 4, zoneLabel: 'Escobar' },
  { id: 'escobar', name: 'Escobar', shortName: 'Escobar', kmOrder: 5, isHighlightedCity: true, zoneLabel: 'Cabecera Intermedia' },
  { id: 'rio_lujan', name: 'Río Luján', shortName: 'Río Luján', kmOrder: 6, zoneLabel: 'Campana Sur' },
  { id: 'otamendi', name: 'Otamendi', shortName: 'Otamendi', kmOrder: 7, zoneLabel: 'Campana' },
  { id: 'campana', name: 'Campana', shortName: 'Campana', kmOrder: 8, isHighlightedCity: true, zoneLabel: 'Estación Campana' },
  { id: 'km83', name: 'Km. 83', shortName: 'Km. 83', kmOrder: 9, zoneLabel: 'Zárate Acceso' },
  { id: 'zarate', name: 'Zárate', shortName: 'Zárate', kmOrder: 10, isHighlightedCity: true, zoneLabel: 'Terminal Zárate' },
];

export const TRAIN_DAY_LABELS: Record<TrainDayType, { label: string; shortLabel: string }> = {
  lunes_viernes: { label: 'Lunes a viernes', shortLabel: 'Lun a Vie' },
  sabados: { label: 'Sábados', shortLabel: 'Sábados' },
  domingos_feriados: { label: 'Domingos y feriados', shortLabel: 'Dom y Fer.' },
};

export const TRAIN_DIRECTION_LABELS: Record<
  TrainDirection,
  { label: string; routeSubtitle: string; retiroActionLabel: string }
> = {
  hacia_zarate: {
    label: 'Trenes a Escobar / Zárate',
    routeSubtitle: 'Villa Ballester → Campana → Zárate',
    retiroActionLabel: 'Sale de Retiro para combinar en V. Ballester',
  },
  hacia_ballester: {
    label: 'Trenes a Villa Ballester',
    routeSubtitle: 'Zárate → Campana → Villa Ballester',
    retiroActionLabel: 'Combinación en V. Ballester hacia Retiro',
  },
};

export interface TrainServiceEntry {
  id: string;
  trainNo: string;
  dayType: TrainDayType;
  direction: TrainDirection;
  retiroTime: string | null; // "Desde Retiro" (hacia_zarate) o "a Retiro" (hacia_ballester)
  stops: Record<string, string | null>; // stationId -> "HH:MM" | null
  isPartialEscobar: boolean;
}

type RawRowAsc = [
  retiroTime: string | null,
  trainNo: string,
  villa_ballester: string | null,
  bancalari: string | null,
  pacheco: string | null,
  benavidez: string | null,
  maschwitz: string | null,
  escobar: string | null,
  rio_lujan: string | null,
  otamendi: string | null,
  campana: string | null,
  km83: string | null,
  zarate: string | null
];

type RawRowDesc = [
  trainNo: string,
  zarate: string | null,
  km83: string | null,
  campana: string | null,
  otamendi: string | null,
  rio_lujan: string | null,
  escobar: string | null,
  maschwitz: string | null,
  benavidez: string | null,
  pacheco: string | null,
  bancalari: string | null,
  villa_ballester: string | null,
  retiroTime: string | null
];

function buildAscEntries(dayType: TrainDayType, rows: RawRowAsc[]): TrainServiceEntry[] {
  return rows.map((r) => {
    const [
      retiroTime,
      trainNo,
      villa_ballester,
      bancalari,
      pacheco,
      benavidez,
      maschwitz,
      escobar,
      rio_lujan,
      otamendi,
      campana,
      km83,
      zarate,
    ] = r;
    const isPartialEscobar = zarate === null || campana === null;
    return {
      id: `${dayType}-hacia_zarate-${trainNo}`,
      trainNo,
      dayType,
      direction: 'hacia_zarate',
      retiroTime,
      isPartialEscobar,
      stops: {
        villa_ballester,
        bancalari,
        pacheco,
        benavidez,
        maschwitz,
        escobar,
        rio_lujan,
        otamendi,
        campana,
        km83,
        zarate,
      },
    };
  });
}

function buildDescEntries(dayType: TrainDayType, rows: RawRowDesc[]): TrainServiceEntry[] {
  return rows.map((r) => {
    const [
      trainNo,
      zarate,
      km83,
      campana,
      otamendi,
      rio_lujan,
      escobar,
      maschwitz,
      benavidez,
      pacheco,
      bancalari,
      villa_ballester,
      retiroTime,
    ] = r;
    const isPartialEscobar = zarate === null || campana === null;
    return {
      id: `${dayType}-hacia_ballester-${trainNo}`,
      trainNo,
      dayType,
      direction: 'hacia_ballester',
      retiroTime,
      isPartialEscobar,
      stops: {
        villa_ballester,
        bancalari,
        pacheco,
        benavidez,
        maschwitz,
        escobar,
        rio_lujan,
        otamendi,
        campana,
        km83,
        zarate,
      },
    };
  });
}

// ============================================================================
// DATOS TRANSCRITOS EXACTOS · SERVICIO VILLA BALLESTER - ZÁRATE (14/09/26)
// ============================================================================

const LUNES_VIERNES_HACIA_ZARATE: RawRowAsc[] = [
  [null, '2501', '02:00', '02:12', '02:17', '02:26', '02:33', '02:46', '03:01', '03:09', '03:20', '03:26', '03:38'],
  [null, '2505', '04:05', '04:17', '04:22', '04:31', '04:38', '04:51', '05:06', '05:14', '05:25', '05:31', '05:43'],
  [null, '2509', '05:55', '06:07', '06:12', '06:21', '06:28', '06:41', '06:56', '07:04', '07:15', '07:21', '07:33'],
  ['07:25', '2513', '08:16', '08:28', '08:33', '08:42', '08:49', '09:02', '09:17', '09:25', '09:36', '09:42', '09:54'],
  ['09:13', '2517', '10:05', '10:17', '10:22', '10:31', '10:38', '10:51', '11:06', '11:14', '11:25', '11:31', '11:43'],
  ['11:37', '2521', '12:29', '12:41', '12:46', '12:55', '13:02', '13:15', '13:30', '13:38', '13:49', '13:55', '14:07'],
  ['13:25', '2523', '14:17', '14:29', '14:34', '14:43', '14:50', '15:03', '15:18', '15:26', '15:37', '15:43', '15:55'],
  ['15:49', '2527', '16:40', '16:52', '16:57', '17:06', '17:13', '17:26', '17:41', '17:49', '18:00', '18:06', '18:18'],
  ['17:55', '2531', '18:46', '18:58', '19:03', '19:12', '19:19', '19:32', '19:47', '19:55', '20:06', '20:12', '20:24'],
  ['20:19', '2535', '21:10', '21:22', '21:27', '21:36', '21:43', '21:56', '22:11', '22:19', '22:30', '22:36', '22:48'],
];

const LUNES_VIERNES_HACIA_BALLESTER: RawRowDesc[] = [
  ['2504', '03:54', '04:06', '04:12', '04:23', '04:31', '04:44', '04:57', '05:05', '05:15', '05:20', '05:32', '05:42'],
  ['2508', '06:06', '06:18', '06:24', '06:35', '06:43', '06:56', '07:09', '07:17', '07:27', '07:32', '07:44', '07:52'],
  ['2512', '08:12', '08:24', '08:30', '08:41', '08:49', '09:02', '09:15', '09:23', '09:33', '09:38', '09:50', '09:58'],
  ['2516', '10:36', '10:48', '10:54', '11:05', '11:13', '11:26', '11:39', '11:47', '11:57', '12:02', '12:14', '12:22'],
  ['2518', '12:06', '12:18', '12:24', '12:35', '12:43', '12:56', '13:09', '13:17', '13:27', '13:32', '13:44', '13:52'],
  ['2522', '14:30', '14:42', '14:48', '14:59', '15:07', '15:20', '15:33', '15:41', '15:51', '15:56', '16:08', '16:16'],
  ['2526', '16:36', '16:48', '16:54', '17:05', '17:13', '17:26', '17:39', '17:47', '17:57', '18:02', '18:14', '18:22'],
  ['2530', '18:42', '18:54', '19:00', '19:11', '19:19', '19:32', '19:45', '19:53', '20:03', '20:08', '20:20', '20:28'],
  ['2534', '20:55', '21:07', '21:13', '21:24', '21:32', '21:45', '21:58', '22:06', '22:16', '22:21', '22:33', null],
  ['2538', '23:10', '23:22', '23:28', '23:39', '23:47', '00:00', '00:13', '00:21', '00:31', '00:36', '00:48', null],
];

const SABADOS_HACIA_ZARATE: RawRowAsc[] = [
  [null, '2501', '02:05', '02:17', '02:22', '02:31', '02:38', '02:51', '03:06', '03:14', '03:25', '03:31', '03:43'],
  [null, '2503', '04:05', '04:17', '04:22', '04:31', '04:38', '04:51', '05:06', '05:14', '05:25', '05:31', '05:43'],
  [null, '2507', '06:15', '06:27', '06:32', '06:41', '06:48', '07:01', '07:16', '07:24', '07:35', '07:41', '07:53'],
  ['07:30', '2511', '08:23', '08:35', '08:40', '08:49', '08:56', '09:09', '09:24', '09:32', '09:43', '09:49', '10:01'],
  ['09:34', '2513', '10:30', '10:42', '10:47', '10:56', '11:03', '11:16', '11:31', '11:39', '11:50', '11:56', '12:08'],
  ['11:36', '2515', '12:45', '12:57', '13:02', '13:11', '13:18', '13:31', '13:46', '13:54', '14:05', '14:11', '14:23'],
  ['14:10', '2517', '15:01', '15:13', '15:18', '15:27', '15:34', '15:47', '16:02', '16:10', '16:21', '16:27', '16:39'],
  ['16:10', '2519', '17:01', '17:13', '17:18', '17:27', '17:34', '17:47', '18:02', '18:10', '18:21', '18:27', '18:39'],
  ['18:22', '2523', '19:13', '19:25', '19:30', '19:39', '19:46', '19:59', '20:14', '20:22', '20:33', '20:39', '20:51'],
  ['20:00', '2525', '21:05', '21:17', '21:22', '21:31', '21:38', '21:51', '22:06', '22:14', '22:25', '22:31', '22:43'],
];

const SABADOS_HACIA_BALLESTER: RawRowDesc[] = [
  ['2502', '04:00', '04:12', '04:18', '04:29', '04:37', '04:50', '05:03', '05:11', '05:21', '05:26', '05:38', null],
  ['2506', '06:00', '06:12', '06:18', '06:29', '06:37', '06:50', '07:03', '07:11', '07:21', '07:26', '07:38', '07:46'],
  ['2510', '08:28', '08:40', '08:46', '08:57', '09:05', '09:18', '09:31', '09:39', '09:49', '09:54', '10:06', '10:16'],
  ['2512', '10:32', '10:44', '10:50', '11:01', '11:09', '11:22', '11:35', '11:43', '11:53', '11:58', '12:10', '12:21'],
  ['2514', '12:45', '12:57', '13:03', '13:14', '13:22', '13:35', '13:48', '13:56', '14:06', '14:11', '14:23', '14:33'],
  ['2516', '14:46', '14:58', '15:04', '15:15', '15:23', '15:36', '15:49', '15:57', '16:07', '16:12', '16:24', '16:35'],
  ['2518', '17:13', '17:25', '17:31', '17:42', '17:50', '18:03', '18:16', '18:24', '18:34', '18:39', '18:51', '19:00'],
  ['2522', '18:58', '19:10', '19:16', '19:27', '19:35', '19:48', '20:01', '20:09', '20:19', '20:24', '20:36', '20:46'],
  ['2524', '21:17', '21:29', '21:35', '21:46', '21:54', '22:07', '22:20', '22:28', '22:38', '22:43', '22:55', null],
  ['2528', '23:10', '23:22', '23:28', '23:39', '23:47', '00:00', '00:13', '00:21', '00:31', '00:36', '00:48', null],
];

const DOMINGOS_HACIA_ZARATE: RawRowAsc[] = [
  [null, '2501', '02:05', '02:17', '02:22', '02:31', '02:38', '02:51', '03:06', '03:14', '03:25', '03:31', '03:43'],
  [null, '2503', '04:10', '04:22', '04:27', '04:36', '04:43', '04:56', '05:11', '05:19', '05:30', '05:36', '05:48'],
  [null, '2505', '06:15', '06:27', '06:32', '06:41', '06:48', '07:01', '07:16', '07:24', '07:35', '07:41', '07:53'],
  ['07:30', '2507', '08:22', '08:34', '08:39', '08:48', '08:55', '09:08', '09:23', '09:31', '09:42', '09:48', '10:00'],
  ['09:34', '2509', '10:27', '10:39', '10:44', '10:53', '11:00', '11:13', '11:28', '11:36', '11:47', '11:53', '12:05'],
  ['11:42', '2511', '12:33', '12:45', '12:50', '12:59', '13:06', '13:19', '13:34', '13:42', '13:53', '13:59', '14:11'],
  ['13:46', '2513', '14:38', '14:50', '14:55', '15:04', '15:11', '15:24', '15:39', '15:47', '15:58', '16:04', '16:16'],
  ['15:50', '2515', '16:42', '16:54', '16:59', '17:08', '17:15', '17:28', '17:43', '17:51', '18:02', '18:08', '18:20'],
  ['17:55', '2517', '18:47', '18:59', '19:04', '19:13', '19:20', '19:33', '19:48', '19:56', '20:07', '20:13', '20:25'],
  ['20:26', '2519', '21:17', '21:29', '21:34', '21:43', '21:50', '22:03', '22:18', '22:26', '22:37', '22:43', '22:55'],
  ['21:38', '2721', '22:40', '22:52', '22:57', '23:06', '23:13', '23:25', null, null, null, null, null],
];

const DOMINGOS_HACIA_BALLESTER: RawRowDesc[] = [
  ['2502', '04:00', '04:12', '04:18', '04:29', '04:37', '04:50', '05:03', '05:11', '05:21', '05:26', '05:38', null],
  ['2504', '06:12', '06:24', '06:30', '06:41', '06:49', '07:02', '07:15', '07:23', '07:33', '07:38', '07:50', '08:00'],
  ['2506', '08:28', '08:40', '08:46', '08:57', '09:05', '09:18', '09:31', '09:39', '09:49', '09:54', '10:06', '10:16'],
  ['2508', '10:32', '10:44', '10:50', '11:01', '11:09', '11:22', '11:35', '11:43', '11:53', '11:58', '12:10', '12:24'],
  ['2510', '12:40', '12:52', '12:58', '13:09', '13:17', '13:30', '13:43', '13:51', '14:01', '14:06', '14:18', '14:33'],
  ['2512', '14:43', '14:55', '15:01', '15:12', '15:20', '15:33', '15:46', '15:54', '16:04', '16:09', '16:21', '16:35'],
  ['2514', '16:48', '17:00', '17:06', '17:17', '17:25', '17:38', '17:51', '17:59', '18:09', '18:14', '18:26', '18:38'],
  ['2516', '18:51', '19:03', '19:09', '19:20', '19:28', '19:41', '19:54', '20:02', '20:12', '20:17', '20:29', '20:45'],
  ['2518', '20:43', '20:55', '21:01', '21:12', '21:20', '21:33', '21:46', '21:54', '22:04', '22:09', '22:21', null],
  ['2720', null, null, null, null, null, '23:40', '23:52', '00:00', '00:10', '00:15', '00:27', null],
  ['2522', '23:20', '23:32', '23:38', '23:49', '23:57', '00:10', '00:23', '00:31', '00:41', '00:46', '00:58', null],
];

export const ALL_MITRE_TRAIN_SERVICES: TrainServiceEntry[] = [
  ...buildAscEntries('lunes_viernes', LUNES_VIERNES_HACIA_ZARATE),
  ...buildDescEntries('lunes_viernes', LUNES_VIERNES_HACIA_BALLESTER),
  ...buildAscEntries('sabados', SABADOS_HACIA_ZARATE),
  ...buildDescEntries('sabados', SABADOS_HACIA_BALLESTER),
  ...buildAscEntries('domingos_feriados', DOMINGOS_HACIA_ZARATE),
  ...buildDescEntries('domingos_feriados', DOMINGOS_HACIA_BALLESTER),
];

export function getDefaultTrainDayType(date: Date = new Date()): TrainDayType {
  const day = date.getDay();
  if (day === 0) return 'domingos_feriados';
  if (day === 6) return 'sabados';
  return 'lunes_viernes';
}

/**
 * Convierte "HH:MM" a minutos desde medianoche.
 * Si un tren parte tarde (>= 18:00) y llega pasada la medianoche ("00:xx"),
 * suma +1440 para ordenar cronológicamente en gráficos y cálculos de duración.
 */
export function parseTrainMinutes(timeStr: string | null | undefined, serviceFirstHourHint?: number): number | null {
  if (!timeStr) return null;
  const parts = timeStr.split(':');
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  let mins = h * 60 + m;
  if (serviceFirstHourHint !== undefined && serviceFirstHourHint >= 18 && h < 4) {
    mins += 1440;
  }
  return mins;
}

export function getServiceStartHourHint(service: TrainServiceEntry): number {
  const ordered =
    service.direction === 'hacia_zarate'
      ? TRAIN_STATIONS_ORDER_ASC
      : [...TRAIN_STATIONS_ORDER_ASC].reverse();
  for (const st of ordered) {
    const t = service.stops[st.id];
    if (t) {
      return Number(t.split(':')[0]) || 0;
    }
  }
  return 0;
}

export interface RetiroComboSuggestion {
  hasCombo: boolean;
  retiroTime: string | null;
  ballesterTime: string | null;
  waitMinutes: number | null;
  summary: string;
  detail: string;
}

export function getRetiroComboSuggestion(service: TrainServiceEntry): RetiroComboSuggestion {
  const ballesterTime = service.stops.villa_ballester ?? null;
  if (!service.retiroTime || !ballesterTime) {
    return {
      hasCombo: false,
      retiroTime: null,
      ballesterTime,
      waitMinutes: null,
      summary: 'Sin combinación directa a Retiro',
      detail:
        service.direction === 'hacia_zarate'
          ? `Servicio nocturno/madrugada: sale directo desde Villa Ballester (${ballesterTime ?? '—'}).`
          : `Finaliza en Villa Ballester (${ballesterTime ?? '—'}) sin conexión programada hacia Retiro.`,
    };
  }

  const hint = getServiceStartHourHint(service);
  const bMin = parseTrainMinutes(ballesterTime, hint);
  const rMin = parseTrainMinutes(service.retiroTime, hint);
  let waitMinutes: number | null = null;
  if (bMin !== null && rMin !== null) {
    waitMinutes = Math.abs(bMin - rMin);
  }

  if (service.direction === 'hacia_zarate') {
    return {
      hasCombo: true,
      retiroTime: service.retiroTime,
      ballesterTime,
      waitMinutes,
      summary: `Desde Retiro ${service.retiroTime} hs`,
      detail: `Sugerido: abordá en Retiro a las ${service.retiroTime} hs y combiná en Villa Ballester para tomar el Tren N° ${service.trainNo} (${ballesterTime} hs).`,
    };
  }

  return {
    hasCombo: true,
    retiroTime: service.retiroTime,
    ballesterTime,
    waitMinutes,
    summary: `Combina a Retiro ${service.retiroTime} hs`,
    detail: `Sugerido: al llegar a Villa Ballester (${ballesterTime} hs), combiná en ${
      waitMinutes !== null ? `${waitMinutes} min` : 'andén'
    } hacia Retiro (sale ${service.retiroTime} hs).`,
  };
}

export interface UpcomingTrainMatch {
  service: TrainServiceEntry;
  stationTime: string;
  minutesUntil: number;
  combo: RetiroComboSuggestion;
}

export function findNextTrainForStation(
  dayType: TrainDayType,
  direction: TrainDirection,
  stationId: string,
  now: Date = new Date()
): UpcomingTrainMatch | null {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const candidates = ALL_MITRE_TRAIN_SERVICES.filter(
    (s) => s.dayType === dayType && s.direction === direction && Boolean(s.stops[stationId])
  );

  let best: UpcomingTrainMatch | null = null;
  for (const s of candidates) {
    const tStr = s.stops[stationId];
    if (!tStr) continue;
    const hint = getServiceStartHourHint(s);
    const tMins = parseTrainMinutes(tStr, hint);
    if (tMins === null) continue;
    const diff = tMins - nowMinutes;
    if (diff >= 0 && (!best || diff < best.minutesUntil)) {
      best = {
        service: s,
        stationTime: tStr,
        minutesUntil: diff,
        combo: getRetiroComboSuggestion(s),
      };
    }
  }

  // Si ya pasaron todos los trenes de hoy, mostrar el primero del día siguiente
  if (!best && candidates.length > 0) {
    const first = candidates[0];
    const tStr = first.stops[stationId]!;
    const tMins = parseTrainMinutes(tStr, getServiceStartHourHint(first)) ?? 0;
    return {
      service: first,
      stationTime: tStr,
      minutesUntil: 1440 - nowMinutes + tMins,
      combo: getRetiroComboSuggestion(first),
    };
  }

  return best;
}

export function formatMinutesDelta(minutesUntil: number): string {
  if (minutesUntil <= 0) return 'Saliendo ahora';
  if (minutesUntil < 60) return `en ${minutesUntil} min`;
  const h = Math.floor(minutesUntil / 60);
  const m = minutesUntil % 60;
  return m === 0 ? `en ${h} h` : `en ${h} h ${m} min`;
}

export interface MitreRouteStationCoord {
  id: string;
  name: string;
  shortName: string;
  lat: number;
  lng: number;
  zone: string;
  categoryName: string;
  details: string;
  isMainHub?: boolean;
  isRetiroCombo?: boolean;
}

/**
 * Trazado completo de 12 estaciones: Zárate -> V. Ballester -> Comb. a Retiro
 * con coordenadas exactas.
 */
export const MITRE_FULL_ROUTE_STATIONS: MitreRouteStationCoord[] = [
  {
    id: 'zarate',
    name: 'Estación de Trenes Zárate',
    shortName: 'Zárate',
    lat: -34.097614,
    lng: -59.038284,
    zone: 'Zárate',
    categoryName: 'Terminal Ferroviaria · Línea Mitre',
    details: 'Cabecera Norte · Ramal Villa Ballester – Zárate (Línea Mitre)',
    isMainHub: true,
  },
  {
    id: 'km83',
    name: 'Estación Km. 83',
    shortName: 'Km. 83',
    lat: -34.160245,
    lng: -58.977271,
    zone: 'Zárate / Acceso',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Parada intermedia Km. 83 entre Zárate y Campana',
  },
  {
    id: 'campana',
    name: 'Estación de Trenes de Campana',
    shortName: 'Campana',
    lat: -34.156839,
    lng: -58.958484,
    zone: 'Campana',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Ferrocarril Mitre (Ramal Villa Ballester – Zárate) · Conexión directa con Línea 228',
    isMainHub: true,
  },
  {
    id: 'otamendi',
    name: 'Estación Otamendi',
    shortName: 'Otamendi',
    lat: -34.222221,
    lng: -58.896640,
    zone: 'Campana Sur / Otamendi',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Estación Ing. Rómulo Otamendi · Reserva Natural Ciervo de los Pantanos',
  },
  {
    id: 'rio_lujan',
    name: 'Estación Río Luján',
    shortName: 'Río Luján',
    lat: -34.278834,
    lng: -58.890382,
    zone: 'Campana / Río Luján',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Parada Río Luján · Ramal Villa Ballester – Zárate',
  },
  {
    id: 'escobar',
    name: 'Estación Escobar',
    shortName: 'Escobar',
    lat: -34.349756,
    lng: -58.794817,
    zone: 'Belén de Escobar',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Cabecera intermedia (servicios cortos y directos Zárate – V. Ballester)',
    isMainHub: true,
  },
  {
    id: 'maschwitz',
    name: 'Estación Maschwitz',
    shortName: 'Maschwitz',
    lat: -34.383197,
    lng: -58.736030,
    zone: 'Ingeniero Maschwitz',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Estación Ing. Maschwitz · Partido de Escobar',
  },
  {
    id: 'benavidez',
    name: 'Estación Benavídez',
    shortName: 'Benavídez',
    lat: -34.409506,
    lng: -58.684462,
    zone: 'Benavídez / Tigre',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Estación Benavídez · Partido de Tigre',
  },
  {
    id: 'pacheco',
    name: 'Estación Pacheco',
    shortName: 'Pacheco',
    lat: -34.456271,
    lng: -58.619559,
    zone: 'General Pacheco',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Estación General Pacheco · Partido de Tigre',
  },
  {
    id: 'bancalari',
    name: 'Estación Bancalari',
    shortName: 'Bancalari',
    lat: -34.479750,
    lng: -58.603198,
    zone: 'Bancalari / Don Torcuato',
    categoryName: 'Estación Ferroviaria · Línea Mitre',
    details: 'Estación Bancalari · Empalme ferroviario GBA Norte',
  },
  {
    id: 'villa_ballester',
    name: 'Estación V. Ballester',
    shortName: 'V. Ballester',
    lat: -34.550483,
    lng: -58.556211,
    zone: 'Villa Ballester',
    categoryName: 'Estación Combinación · Línea Mitre',
    details: 'Cabecera Sur del ramal a Zárate y nodo de combinación eléctrica hacia Retiro',
    isMainHub: true,
  },
  {
    id: 'retiro',
    name: 'Comb. a Retiro',
    shortName: 'Comb. a Retiro',
    lat: -34.590522,
    lng: -58.374638,
    zone: 'Retiro · CABA',
    categoryName: 'Terminal Retiro · Combinación Mitre',
    details: 'Combinación en Villa Ballester desde/hacia Estación Terminal Retiro',
    isMainHub: true,
    isRetiroCombo: true,
  },
];

export type TrainStationProximityTier =
  | 'arrived_now'
  | 'imminent'
  | 'approaching'
  | 'upcoming'
  | 'passed'
  | 'idle';

export function getStopDiffMinutes(
  timeStr: string | null | undefined,
  serviceHintHour: number,
  now: Date = new Date()
): number | null {
  if (!timeStr) return null;
  const stopMins = parseTrainMinutes(timeStr, serviceHintHour);
  if (stopMins === null) return null;
  const rawNowMins = now.getHours() * 60 + now.getMinutes();
  const effectiveNowMins =
    now.getHours() < 4 && serviceHintHour >= 18 ? rawNowMins + 1440 : rawNowMins;
  return stopMins - effectiveNowMins;
}

export function getProximityTier(
  diffMins: number | null,
  isLiveTodaySchedule: boolean = true
): TrainStationProximityTier {
  if (!isLiveTodaySchedule || diffMins === null) return 'idle';
  if (diffMins >= -1 && diffMins <= 0) return 'arrived_now'; // Verde titilando (tren en estación)
  if (diffMins >= 1 && diffMins <= 5) return 'imminent'; // Amarillo titilando (1-5 min)
  if (diffMins >= 6 && diffMins <= 15) return 'approaching'; // Naranja titilando (6-15 min)
  if (diffMins >= 16 && diffMins <= 30) return 'upcoming'; // Celeste titilando (16-30 min)
  if (diffMins < -1 && diffMins >= -120) return 'passed';
  return 'idle';
}

export function isServiceInTransitNow(service: TrainServiceEntry, now: Date = new Date()): boolean {
  const hint = getServiceStartHourHint(service);
  let minM: number | null = null;
  let maxM: number | null = null;
  for (const st of TRAIN_STATIONS_ORDER_ASC) {
    const t = service.stops[st.id];
    if (!t) continue;
    const m = parseTrainMinutes(t, hint);
    if (m === null) continue;
    if (minM === null || m < minM) minM = m;
    if (maxM === null || m > maxM) maxM = m;
  }
  if (minM === null || maxM === null) return false;
  const rawNow = now.getHours() * 60 + now.getMinutes();
  const effNow = now.getHours() < 4 && hint >= 18 ? rawNow + 1440 : rawNow;
  return effNow >= minM - 2 && effNow <= maxM + 2;
}

export interface StationLiveTrigger {
  service: TrainServiceEntry;
  timeStr: string;
  diffMins: number;
  tier: TrainStationProximityTier;
}

export interface StationLiveStatus {
  dayType: TrainDayType;
  tier: TrainStationProximityTier;
  activeTrigger: StationLiveTrigger | null;
  nextHaciaZarate: UpcomingTrainMatch | null;
  nextHaciaBallester: UpcomingTrainMatch | null;
}

const TIER_URGENCY_RANK: Record<TrainStationProximityTier, number> = {
  arrived_now: 5,
  imminent: 4,
  approaching: 3,
  upcoming: 2,
  passed: 1,
  idle: 0,
};

function findNextRetiroCombo(
  dayType: TrainDayType,
  direction: TrainDirection,
  now: Date
): UpcomingTrainMatch | null {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const candidates = ALL_MITRE_TRAIN_SERVICES.filter(
    (s) => s.dayType === dayType && s.direction === direction && Boolean(s.retiroTime)
  );
  let best: UpcomingTrainMatch | null = null;
  for (const s of candidates) {
    const tStr = s.retiroTime;
    if (!tStr) continue;
    const hint = getServiceStartHourHint(s);
    const tMins = parseTrainMinutes(tStr, hint);
    if (tMins === null) continue;
    const diff = tMins - nowMinutes;
    if (diff >= 0 && (!best || diff < best.minutesUntil)) {
      best = {
        service: s,
        stationTime: tStr,
        minutesUntil: diff,
        combo: getRetiroComboSuggestion(s),
      };
    }
  }
  if (!best && candidates.length > 0) {
    const first = candidates[0];
    const tStr = first.retiroTime!;
    const tMins = parseTrainMinutes(tStr, getServiceStartHourHint(first)) ?? 0;
    return {
      service: first,
      stationTime: tStr,
      minutesUntil: 1440 - nowMinutes + tMins,
      combo: getRetiroComboSuggestion(first),
    };
  }
  return best;
}

export function getStationLiveStatus(
  stationId: string,
  now: Date = new Date()
): StationLiveStatus {
  const dayType = getDefaultTrainDayType(now);
  const todaysServices = ALL_MITRE_TRAIN_SERVICES.filter((s) => s.dayType === dayType);

  let bestTrigger: StationLiveTrigger | null = null;

  for (const service of todaysServices) {
    const timeStr = stationId === 'retiro' ? service.retiroTime : service.stops[stationId];
    if (!timeStr) continue;
    const hint = getServiceStartHourHint(service);
    const diffMins = getStopDiffMinutes(timeStr, hint, now);
    const tier = getProximityTier(diffMins, true);
    if (tier === 'idle' || tier === 'passed' || diffMins === null) continue;

    if (
      !bestTrigger ||
      TIER_URGENCY_RANK[tier] > TIER_URGENCY_RANK[bestTrigger.tier] ||
      (TIER_URGENCY_RANK[tier] === TIER_URGENCY_RANK[bestTrigger.tier] &&
        Math.abs(diffMins) < Math.abs(bestTrigger.diffMins))
    ) {
      bestTrigger = { service, timeStr, diffMins, tier };
    }
  }

  const nextHaciaZarate =
    stationId === 'retiro'
      ? findNextRetiroCombo(dayType, 'hacia_zarate', now)
      : findNextTrainForStation(dayType, 'hacia_zarate', stationId, now);

  const nextHaciaBallester =
    stationId === 'retiro'
      ? findNextRetiroCombo(dayType, 'hacia_ballester', now)
      : findNextTrainForStation(dayType, 'hacia_ballester', stationId, now);

  return {
    dayType,
    tier: bestTrigger ? bestTrigger.tier : 'idle',
    activeTrigger: bestTrigger,
    nextHaciaZarate,
    nextHaciaBallester,
  };
}

export interface ActiveInTransitTrain {
  service: TrainServiceEntry;
  fromStation: MitreRouteStationCoord;
  toStation: MitreRouteStationCoord;
  lat: number;
  lng: number;
  progress: number;
  fromTime: string;
  toTime: string;
}

export function getActiveInTransitTrainsOnTrack(
  now: Date = new Date()
): ActiveInTransitTrain[] {
  const dayType = getDefaultTrainDayType(now);
  const todaysServices = ALL_MITRE_TRAIN_SERVICES.filter((s) => s.dayType === dayType);
  const stationById = new Map(MITRE_FULL_ROUTE_STATIONS.map((st) => [st.id, st]));
  const result: ActiveInTransitTrain[] = [];

  for (const service of todaysServices) {
    const orderedStops =
      service.direction === 'hacia_zarate'
        ? TRAIN_STATIONS_ORDER_ASC
        : [...TRAIN_STATIONS_ORDER_ASC].reverse();
    const hint = getServiceStartHourHint(service);
    const rawNow = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    const effNow = now.getHours() < 4 && hint >= 18 ? rawNow + 1440 : rawNow;

    const scheduled: Array<{ station: MitreRouteStationCoord; mins: number; timeStr: string }> = [];

    if (service.direction === 'hacia_zarate' && service.retiroTime) {
      const retiroCoord = stationById.get('retiro');
      const rMins = parseTrainMinutes(service.retiroTime, hint);
      if (retiroCoord && rMins !== null) {
        scheduled.push({ station: retiroCoord, mins: rMins, timeStr: service.retiroTime });
      }
    }

    for (const meta of orderedStops) {
      const tStr = service.stops[meta.id];
      const coord = stationById.get(meta.id);
      if (!tStr || !coord) continue;
      const mins = parseTrainMinutes(tStr, hint);
      if (mins === null) continue;
      scheduled.push({ station: coord, mins, timeStr: tStr });
    }

    if (scheduled.length < 2) continue;

    for (let i = 0; i < scheduled.length - 1; i++) {
      const a = scheduled[i];
      const b = scheduled[i + 1];
      if (effNow >= a.mins && effNow <= b.mins) {
        const span = Math.max(1, b.mins - a.mins);
        const progress = Math.max(0, Math.min(1, (effNow - a.mins) / span));
        result.push({
          service,
          fromStation: a.station,
          toStation: b.station,
          lat: a.station.lat + (b.station.lat - a.station.lat) * progress,
          lng: a.station.lng + (b.station.lng - a.station.lng) * progress,
          progress,
          fromTime: a.timeStr,
          toTime: b.timeStr,
        });
        break;
      }
    }
  }

  return result;
}

export interface MitreTrainLookupMatch {
  service: TrainServiceEntry;
  dayType: TrainDayType;
  dayLabel: string;
  direction: TrainDirection;
  directionLabel: string;
  formationLabel: string;
  isPartialEscobar: boolean;
  originStationName: string;
  originTime: string;
  destinationStationName: string;
  destinationTime: string;
  orderedStops: Array<{ stationId: string; stationName: string; shortName: string; time: string }>;
  retiroCombo: RetiroComboSuggestion;
  isRunningToday: boolean;
  isInTransitNow: boolean;
  liveStatusLabel: string;
}

export interface MitreTrainSuggestion {
  trainNo: string;
  dayLabels: string[];
  direction: TrainDirection;
  directionLabel: string;
  originStationName: string;
  originTime: string;
  destinationStationName: string;
  destinationTime: string;
  isPartialEscobar: boolean;
}

export interface MitreTrainLookupResult {
  queriedTrainNo: string;
  found: boolean;
  parityHint: string;
  numberingRule: string;
  matches: MitreTrainLookupMatch[];
  closestSuggestions: MitreTrainSuggestion[];
}

export const MITRE_NUMBERING_RULE =
  'En el ramal Villa Ballester – Zárate de la Línea Mitre, los trenes 25xx son servicios completos (Villa Ballester ↔ Zárate) y los 27xx son cortos (Villa Ballester ↔ Escobar, domingos y feriados: 2721 y 2720). Los números impares circulan hacia Escobar/Zárate y los pares hacia Villa Ballester.';

function buildOrderedStopsForService(
  service: TrainServiceEntry
): Array<{ stationId: string; stationName: string; shortName: string; time: string }> {
  const ordered =
    service.direction === 'hacia_zarate'
      ? TRAIN_STATIONS_ORDER_ASC
      : [...TRAIN_STATIONS_ORDER_ASC].reverse();
  const list: Array<{ stationId: string; stationName: string; shortName: string; time: string }> = [];
  for (const st of ordered) {
    const t = service.stops[st.id];
    if (t) {
      list.push({
        stationId: st.id,
        stationName: st.name,
        shortName: st.shortName,
        time: t,
      });
    }
  }
  return list;
}

function getStringDigitDistance(a: string, b: string): number {
  const len = Math.max(a.length, b.length);
  let diff = 0;
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) diff += 1;
  }
  return diff;
}

export function lookupMitreTrainByNumber(
  rawTrainNo: string,
  now: Date = new Date()
): MitreTrainLookupResult {
  const queriedTrainNo = String(rawTrainNo || '').replace(/\D/g, '').trim();
  const todayDayType = getDefaultTrainDayType(now);
  const numericVal = Number(queriedTrainNo);
  const isOdd = Number.isFinite(numericVal) && numericVal % 2 === 1;
  const parityHint = Number.isFinite(numericVal)
    ? isOdd
      ? 'Por ser número impar, en este ramal correspondería a un sentido ascendente (hacia Escobar/Zárate).'
      : 'Por ser número par, en este ramal correspondería a un sentido descendente (hacia Villa Ballester).'
    : '';

  const rawMatches = ALL_MITRE_TRAIN_SERVICES.filter((s) => s.trainNo === queriedTrainNo);
  const activeOnTrack = getActiveInTransitTrainsOnTrack(now);

  // Priorizar coincidencias del día actual
  const dayOrder: Record<TrainDayType, number> = {
    [todayDayType]: 0,
    lunes_viernes: todayDayType === 'lunes_viernes' ? 0 : 1,
    sabados: todayDayType === 'sabados' ? 0 : 2,
    domingos_feriados: todayDayType === 'domingos_feriados' ? 0 : 3,
  } as Record<TrainDayType, number>;

  const sortedMatches = [...rawMatches].sort(
    (a, b) => (dayOrder[a.dayType] ?? 9) - (dayOrder[b.dayType] ?? 9)
  );

  const matches: MitreTrainLookupMatch[] = sortedMatches.map((service) => {
    const orderedStops = buildOrderedStopsForService(service);
    const first = orderedStops[0];
    const last = orderedStops[orderedStops.length - 1];
    const isRunningToday = service.dayType === todayDayType;
    const transitEntry = isRunningToday
      ? activeOnTrack.find((tr) => tr.service.id === service.id) || null
      : null;

    let liveStatusLabel = `No opera hoy (grilla ${TRAIN_DAY_LABELS[service.dayType].label.toLowerCase()}).`;
    if (isRunningToday) {
      if (transitEntry) {
        liveStatusLabel = `En circulación ahora entre ${transitEntry.fromStation.name} (${transitEntry.fromTime}) y ${transitEntry.toStation.name} (${transitEntry.toTime}).`;
      } else if (first && last) {
        const hint = getServiceStartHourHint(service);
        const startMins = parseTrainMinutes(first.time, hint);
        const endMins = parseTrainMinutes(last.time, hint);
        const rawNow = now.getHours() * 60 + now.getMinutes();
        const effNow = now.getHours() < 4 && hint >= 18 ? rawNow + 1440 : rawNow;
        if (startMins !== null && effNow < startMins) {
          liveStatusLabel = `Próximo a salir hoy desde ${first.stationName} a las ${first.time} (${formatMinutesDelta(startMins - effNow)}).`;
        } else if (endMins !== null && effNow > endMins) {
          liveStatusLabel = `Ya finalizó su recorrido de hoy en ${last.stationName} a las ${last.time}.`;
        } else {
          liveStatusLabel = 'Programado en la grilla de hoy.';
        }
      }
    }

    return {
      service,
      dayType: service.dayType,
      dayLabel: TRAIN_DAY_LABELS[service.dayType].label,
      direction: service.direction,
      directionLabel:
        service.direction === 'hacia_zarate'
          ? 'hacia Zárate (vía Escobar y Campana)'
          : service.isPartialEscobar
          ? 'hacia Villa Ballester (desde Escobar)'
          : 'hacia Villa Ballester (desde Zárate y Campana)',
      formationLabel: service.isPartialEscobar
        ? 'Servicio corto / parcial (Villa Ballester ↔ Escobar, no llega a Campana ni Zárate)'
        : 'Servicio directo completo (Villa Ballester ↔ Zárate)',
      isPartialEscobar: service.isPartialEscobar,
      originStationName: first?.stationName || '',
      originTime: first?.time || '',
      destinationStationName: last?.stationName || '',
      destinationTime: last?.time || '',
      orderedStops,
      retiroCombo: getRetiroComboSuggestion(service),
      isRunningToday,
      isInTransitNow: Boolean(transitEntry),
      liveStatusLabel,
    };
  });

  // Si no existe ese número, sugerir los números más cercanos (priorizando misma terminación / distancia de dígitos)
  const closestSuggestions: MitreTrainSuggestion[] = [];
  if (matches.length === 0 && queriedTrainNo.length > 0) {
    const uniqueByNo = new Map<string, TrainServiceEntry[]>();
    for (const s of ALL_MITRE_TRAIN_SERVICES) {
      const arr = uniqueByNo.get(s.trainNo) || [];
      arr.push(s);
      uniqueByNo.set(s.trainNo, arr);
    }

    const candidates = Array.from(uniqueByNo.entries())
      .map(([trainNo, entries]) => {
        const digitDist = getStringDigitDistance(queriedTrainNo, trainNo);
        const sameSuffix2 =
          queriedTrainNo.length >= 2 && trainNo.endsWith(queriedTrainNo.slice(-2)) ? 0 : 1;
        const absDiff = Math.abs((Number(trainNo) || 0) - (numericVal || 0));
        return { trainNo, entries, digitDist, sameSuffix2, absDiff };
      })
      .sort((a, b) => {
        if (a.sameSuffix2 !== b.sameSuffix2) return a.sameSuffix2 - b.sameSuffix2;
        if (a.digitDist !== b.digitDist) return a.digitDist - b.digitDist;
        return a.absDiff - b.absDiff;
      })
      .slice(0, 3);

    for (const c of candidates) {
      const rep = c.entries.find((e) => e.dayType === todayDayType) || c.entries[0];
      const stops = buildOrderedStopsForService(rep);
      const first = stops[0];
      const last = stops[stops.length - 1];
      closestSuggestions.push({
        trainNo: c.trainNo,
        dayLabels: c.entries.map((e) => TRAIN_DAY_LABELS[e.dayType].shortLabel),
        direction: rep.direction,
        directionLabel:
          rep.direction === 'hacia_zarate'
            ? rep.isPartialEscobar
              ? 'Villa Ballester → Escobar'
              : 'Villa Ballester → Zárate'
            : rep.isPartialEscobar
            ? 'Escobar → Villa Ballester'
            : 'Zárate → Villa Ballester',
        originStationName: first?.stationName || '',
        originTime: first?.time || '',
        destinationStationName: last?.stationName || '',
        destinationTime: last?.time || '',
        isPartialEscobar: rep.isPartialEscobar,
      });
    }
  }

  return {
    queriedTrainNo,
    found: matches.length > 0,
    parityHint,
    numberingRule: MITRE_NUMBERING_RULE,
    matches,
    closestSuggestions,
  };
}

export interface MitreGridDaySummary {
  dayType: TrainDayType;
  dayLabel: string;
  totalServices: number;
  haciaZarateCount: number;
  haciaBallesterCount: number;
  firstToZarate: { trainNo: string; origin: string; time: string } | null;
  lastToZarate: { trainNo: string; origin: string; time: string } | null;
  firstToBallester: { trainNo: string; origin: string; time: string } | null;
  lastToBallester: { trainNo: string; origin: string; time: string } | null;
  partialEscobarTrains: string[];
  retiroComboCount: number;
}

export interface MitreGridOverview {
  branchName: string;
  todayDayType: TrainDayType;
  todayDayLabel: string;
  stations: string[];
  numberingRule: string;
  approxFrequencyLabel: string;
  daySummaries: MitreGridDaySummary[];
  validTrainNumbers: string[];
  inTransitNow: Array<{
    trainNo: string;
    direction: TrainDirection;
    fromStation: string;
    toStation: string;
    fromTime: string;
    toTime: string;
    isPartialEscobar: boolean;
    retiroTime: string | null;
  }>;
  smartServiceFeatures: string[];
}

export function getMitreGridOverview(now: Date = new Date()): MitreGridOverview {
  const todayDayType = getDefaultTrainDayType(now);
  const dayTypes: TrainDayType[] = ['lunes_viernes', 'sabados', 'domingos_feriados'];

  const daySummaries: MitreGridDaySummary[] = dayTypes.map((dt) => {
    const dayServices = ALL_MITRE_TRAIN_SERVICES.filter((s) => s.dayType === dt);
    const toZarate = dayServices.filter((s) => s.direction === 'hacia_zarate');
    const toBallester = dayServices.filter((s) => s.direction === 'hacia_ballester');
    const pickEdge = (list: TrainServiceEntry[], which: 'first' | 'last') => {
      if (list.length === 0) return null;
      const target = which === 'first' ? list[0] : list[list.length - 1];
      const stops = buildOrderedStopsForService(target);
      const first = stops[0];
      return first ? { trainNo: target.trainNo, origin: first.stationName, time: first.time } : null;
    };
    return {
      dayType: dt,
      dayLabel: TRAIN_DAY_LABELS[dt].label,
      totalServices: dayServices.length,
      haciaZarateCount: toZarate.length,
      haciaBallesterCount: toBallester.length,
      firstToZarate: pickEdge(toZarate, 'first'),
      lastToZarate: pickEdge(toZarate, 'last'),
      firstToBallester: pickEdge(toBallester, 'first'),
      lastToBallester: pickEdge(toBallester, 'last'),
      partialEscobarTrains: dayServices.filter((s) => s.isPartialEscobar).map((s) => s.trainNo),
      retiroComboCount: dayServices.filter((s) => Boolean(s.retiroTime)).length,
    };
  });

  const validTrainNumbers = Array.from(new Set(ALL_MITRE_TRAIN_SERVICES.map((s) => s.trainNo))).sort(
    (a, b) => Number(a) - Number(b)
  );

  const inTransitNow = getActiveInTransitTrainsOnTrack(now).map((tr) => ({
    trainNo: tr.service.trainNo,
    direction: tr.service.direction,
    fromStation: tr.fromStation.name,
    toStation: tr.toStation.name,
    fromTime: tr.fromTime,
    toTime: tr.toTime,
    isPartialEscobar: tr.service.isPartialEscobar,
    retiroTime: tr.service.retiroTime,
  }));

  return {
    branchName: 'Línea Mitre · Ramal Villa Ballester – Zárate',
    todayDayType,
    todayDayLabel: TRAIN_DAY_LABELS[todayDayType].label,
    stations: TRAIN_STATIONS_ORDER_ASC.map((st) => st.name),
    numberingRule: MITRE_NUMBERING_RULE,
    approxFrequencyLabel: 'aprox. cada 2 horas en cada sentido (con combinación a Retiro en horarios diurnos)',
    daySummaries,
    validTrainNumbers,
    inTransitNow,
    smartServiceFeatures: [
      'Tablero inteligente en vivo por estación con próximos trenes en ambos sentidos',
      'Buscador multicriterio por número de tren (ej. 2534, 2721), ciudad, horario o combinación a Retiro',
      'Semáforo de proximidad en tiempo real: verde (en estación), amarillo (1 a 5 min), naranja (6 a 15 min) y celeste (16 a 30 min)',
      'Gráfico interactivo horario (Marey) con línea "Ahora" y seguimiento de trenes en vía',
      'Mapa del ramal completo Villa Ballester ↔ Zárate con alertas oficiales y pausa automática ante interrupciones',
    ],
  };
}


