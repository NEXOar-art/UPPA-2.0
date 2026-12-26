import { useState, useEffect, useMemo } from 'react';
import { MitreOfficialLiveState, MitreOfficialNoticeData } from '../types';
import {
  evaluateMitreServiceInterruption,
  fetchMitreOfficialNotice,
  getCachedMitreOfficialNotice,
} from '../services/mitreOfficialService';

const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export function useMitreOfficialInfo(): MitreOfficialLiveState {
  const [notice, setNotice] = useState<MitreOfficialNoticeData | null>(() =>
    getCachedMitreOfficialNotice()
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [nowDate, setNowDate] = useState<Date>(() => new Date());

  useEffect(() => {
    let active = true;
    let lastFetchMs = 0;

    const load = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastFetchMs < 45000) return;
      lastFetchMs = now;
      setLoading(true);
      const data = await fetchMitreOfficialNotice(force);
      if (active && data) {
        setNotice(data);
      }
      if (active) {
        setLoading(false);
      }
    };

    load(false);

    const fetchInterval = window.setInterval(() => {
      load(false);
    }, REFRESH_INTERVAL_MS);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        load(false);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    // Re-evaluación automática cada 10s para reactivar animaciones apenas finalice la franja horaria
    const clockInterval = window.setInterval(() => {
      if (active) setNowDate(new Date());
    }, 10000);

    return () => {
      active = false;
      window.clearInterval(fetchInterval);
      window.clearInterval(clockInterval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, []);

  const evaluation = useMemo(
    () => evaluateMitreServiceInterruption(notice, nowDate),
    [notice, nowDate]
  );

  return {
    notice,
    loading,
    isServiceInterruptedNow: evaluation.isInterruptedNow,
    pauseReasonLabel: evaluation.reasonLabel,
  };
}
