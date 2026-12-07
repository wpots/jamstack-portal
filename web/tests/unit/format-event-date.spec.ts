import { formatEventDate } from '@/utils/formatEventDate';

describe('formatEventDate', () => {
  it.each([
    ['2026-12-11T23:00:00Z', '2026', 'DEC', '12', '00:00'],
    ['2027-07-02T22:00:00Z', '2027', 'JUL', '3', '00:00'],
    ['2026-12-31T23:15:00Z', '2027', 'JAN', '1', '00:15'],
  ])('uses the Amsterdam date and time for %s', (value, year, month, day, time) => {
    expect(formatEventDate(value)).toEqual({ date: { year, month, day }, time });
  });
});
