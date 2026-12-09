import { MitreOfficialNoticeData } from '../types';

const MITRE_STORAGE_KEY = 'uppa_mitre_official_notice_v1';

export async function fetchMitreOfficialNotice(
  force = false
): Promise<MitreOfficialNoticeData | null> {
  try {
    const endpoint = force
      ? '/api/tren-mitre/official-info?force=1'
      : '/api/tren-mitre/official-info';
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const res = await fetch(endpoint, { signal: controller.signal, cache: 'no-store' });
    window.clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    if (json?.ok && json?.data) {
      const data = json.data as MitreOfficialNoticeData;
      try {
        localStorage.setItem(MITRE_STORAGE_KEY, JSON.stringify(data));
      } catch {
        // Ignorar errores de almacenamiento local
      }
      return data;
    }
  } catch {
    // Fallback al último aviso oficial persistido hasta que se pueda actualizar
  }

  return getCachedMitreOfficialNotice();
}

export function getCachedMitreOfficialNotice(): MitreOfficialNoticeData | null {
  try {
    const raw = localStorage.getItem(MITRE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MitreOfficialNoticeData;
    if (parsed && typeof parsed.fetchedAt === 'number') {
      return parsed;
    }
  } catch {
    // Ignorar JSON inválido
  }
  return null;
}

export function evaluateMitreServiceInterruption(
  notice: MitreOfficialNoticeData | null,
  nowDate: Date = new Date()
): { isInterruptedNow: boolean; reasonLabel: string | null } {
  if (!notice || !notice.hasNotice || !notice.isTotalInterruptionKeyword) {
    return { isInterruptedNow: false, reasonLabel: null };
  }

  const win = notice.timeWindow;
  if (!win) {
    return {
      isInterruptedNow: true,
      reasonLabel: notice.primaryTitle || 'Servicio interrumpido',
    };
  }

  if (Array.isArray(win.dateHints) && win.dateHints.length > 0) {
    const todayDay = nowDate.getDate();
    const todayMonth = nowDate.getMonth() + 1;
    const matchesToday = win.dateHints.some(
      (d) => d.day === todayDay && d.month === todayMonth
    );
    if (!matchesToday) {
      return { isInterruptedNow: false, reasonLabel: null };
    }
  }

  const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
  const inWindow =
    win.startMinutes <= win.endMinutes
      ? nowMins >= win.startMinutes && nowMins < win.endMinutes
      : nowMins >= win.startMinutes || nowMins < win.endMinutes;

  if (!inWindow) {
    return { isInterruptedNow: false, reasonLabel: null };
  }

  return {
    isInterruptedNow: true,
    reasonLabel: `${notice.primaryTitle || 'Servicio interrumpido'} (${win.startLabel}–${win.endLabel} hs)`,
  };
}
