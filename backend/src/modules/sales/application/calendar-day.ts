import { BadRequestException } from '@nestjs/common';

export const CALENDAR_DAY = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Date saisie sans heure (AAAA-MM-JJ). Le Sénégal est à l’heure UTC : aucun décalage à appliquer. */
export function calendarDay(value: string, time: 'morning' | 'evening'): Date {
  const date = new Date(`${value}T${time === 'morning' ? '08:00:00.000' : '23:59:59.999'}Z`);
  if (!CALENDAR_DAY.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new BadRequestException('Date invalide.');
  return date;
}
