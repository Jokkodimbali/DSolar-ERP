export function calendarDate(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 24)
    throw new Error('Date calendrier invalide.');
  const day = value.slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day ||
    (value !== day && value !== day + 'T00:00:00.000Z')
  )
    throw new Error('Date calendrier invalide.');
  return day;
}
