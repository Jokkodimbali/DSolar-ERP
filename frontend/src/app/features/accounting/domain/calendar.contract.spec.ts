import { describe, expect, it } from 'vitest';
import { calendarDate } from './calendar.contract';

describe('Date comptable sans heure', () => {
  it('accepte une date ISO et son équivalent UTC à minuit', () => {
    expect(calendarDate('2026-02-28')).toBe('2026-02-28');
    expect(calendarDate('2026-02-28T00:00:00.000Z')).toBe('2026-02-28');
  });

  it('refuse les dates calendaires impossibles et les formats ambigus', () => {
    expect(() => calendarDate('2026-02-29')).toThrow();
    expect(() => calendarDate('28/02/2026')).toThrow();
    expect(() => calendarDate(null)).toThrow();
  });
});
