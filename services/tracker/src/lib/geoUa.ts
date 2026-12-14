export type DeviceType = 'pc' | 'android' | 'ios' | 'tablet';

export function parseDevice(ua: string): { device: DeviceType; os: string; browser: string } {
  let device: DeviceType = 'pc';
  if (/iPad|Tablet|Nexus 7|Nexus 10/i.test(ua)) device = 'tablet';
  else if (/iPhone|iPod/i.test(ua)) device = 'ios';
  else if (/Android/i.test(ua)) device = 'android';

  let os = 'Windows';
  if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Chrome';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';

  return { device, os, browser };
}

export function getOfferTimeParts(now: Date, timeZone: string): {
  weekday: string;
  dayKey: string;
  weekKey: string;
  monthKey: string;
} {
  const weekdayFmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
  });
  const weekday = weekdayFmt.format(now).toLowerCase().slice(0, 3);

  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dayKey = dateFmt.format(now); // YYYY-MM-DD
  const monthKey = dayKey.slice(0, 7); // YYYY-MM

  // ISO week approximation in offer timezone
  const localMidnight = new Date(`${dayKey}T00:00:00Z`);
  const dayNum = localMidnight.getUTCDay() || 7;
  localMidnight.setUTCDate(localMidnight.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(localMidnight.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((localMidnight.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const weekKey = `${localMidnight.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return { weekday, dayKey, weekKey, monthKey };
}
