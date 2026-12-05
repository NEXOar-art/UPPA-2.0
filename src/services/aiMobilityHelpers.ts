export function getMessageTimestampSafe(enviadoEn: any): number {
  if (typeof enviadoEn === 'number' && Number.isFinite(enviadoEn)) return enviadoEn;
  if (enviadoEn && typeof enviadoEn.seconds === 'number') {
    return enviadoEn.seconds * 1000;
  }
  return Date.now();
}

export function formatRelativeAgeLabel(timestampMs: number, nowTs: number): string {
  const diffSec = Math.max(0, Math.floor((nowTs - timestampMs) / 1000));
  if (diffSec < 45) return 'ahora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin}m`;
  const diffHrs = Math.floor(diffMin / 60);
  return `hace ${diffHrs}h`;
}
