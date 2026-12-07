const WEEKDAYS_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export interface LiveDateTimeParts {
  dayName: string;
  dateStr: string;
  timeStr: string;
  fullLabel: string;
}

export function formatLiveDateTimeParts(input: Date | number = Date.now()): LiveDateTimeParts {
  const d = input instanceof Date ? input : new Date(input);
  const dayName = WEEKDAYS_ES[d.getDay()] || 'Hoy';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');

  const dateStr = `${dd}/${mm}/${yyyy}`;
  const timeStr = `${hh}:${min} hs`;
  return {
    dayName,
    dateStr,
    timeStr,
    fullLabel: `${dayName} ${dateStr} · ${timeStr}`,
  };
}
