export function nowUtcIso(): string {
  return new Date().toISOString();
}

export function formatInTimezone(
  utcDate: Date | string,
  timeZone: string,
  locale = 'en-US',
): string {
  const date = typeof utcDate === 'string' ? new Date(utcDate) : utcDate;
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}
