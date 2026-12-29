import { calendarDay } from './calendar-day';

describe('Dates sans heure', () => {
  it('place une relance au matin et une échéance en fin de journée', () => {
    expect(calendarDay('2027-01-15', 'morning').toISOString()).toBe('2027-01-15T08:00:00.000Z');
    expect(calendarDay('2027-01-15', 'evening').toISOString()).toBe('2027-01-15T23:59:59.999Z');
  });

  it.each(['2027-02-30', '15/01/2027', '2027-13-01', ''])('refuse « %s »', (value) => {
    expect(() => calendarDay(value, 'morning')).toThrow('Date invalide.');
  });
});
