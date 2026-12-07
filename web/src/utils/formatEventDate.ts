const timeZone = 'Europe/Amsterdam';
const dayFormat = new Intl.DateTimeFormat('nl-NL', { timeZone, day: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('nl-NL', { timeZone, month: 'short' });
const yearFormat = new Intl.DateTimeFormat('nl-NL', { timeZone, year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('nl-NL', {
  timeZone,
  hour: 'numeric',
  minute: 'numeric',
});

export function formatEventDate(value: string) {
  const date = new Date(value);

  return {
    date: {
      year: yearFormat.format(date),
      month: monthFormat.format(date).replace('.', '').toUpperCase(),
      day: dayFormat.format(date),
    },
    time: timeFormat.format(date),
  };
}
