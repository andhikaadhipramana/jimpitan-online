export const WEEKLY_AMOUNT = 500 * 7;
const DAY = 86400000;
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
});

const iso = date => date.toISOString().slice(0, 10);
const fromIso = value => new Date(`${value}T00:00:00Z`);

export function latestSunday(now = new Date()) {
  const parts = Object.fromEntries(formatter.formatToParts(now).map(({ type, value }) => [type, value]));
  const day = fromIso(`${parts.year}-${parts.month}-${parts.day}`);
  return iso(new Date(+day - day.getUTCDay() * DAY));
}

export function isPeriod(value) {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = fromIso(value);
  return !Number.isNaN(+date) && iso(date) === value && date.getUTCDay() === 0;
}

export function sundaysBetween(first, last) {
  if (!isPeriod(first) || !isPeriod(last)) return [];
  const result = [];
  for (let time = +fromIso(last); time >= +fromIso(first); time -= 7 * DAY) {
    result.push(iso(new Date(time)));
  }
  return result;
}