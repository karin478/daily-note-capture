// The panel edits five kinds of note, named by key: a day's (YYYY-MM-DD), a week's (YYYY-Www, weeks from
// Monday numbered as in ISO 8601), a month's (YYYY-MM), a year's (YYYY) and a book's (book: + its path).
import { isoDay, shiftDay, weekday } from './timeline.js';

export const isYear = (key) => /^\d{4}$/.test(key);
export const isWeek = (key) => /^\d{4}-W\d{2}$/.test(key);
export const isMonth = (key) => /^\d{4}-\d{2}$/.test(key);
export const isBook = (key) => key.startsWith('book:');
export const yearOf = (key) => key.slice(0, 4);

export const kindOf = (key) =>
  isBook(key) ? 'book' : isYear(key) ? 'year' : isWeek(key) ? 'week' : isMonth(key) ? 'month' : 'day';

const pad = (n) => String(n).padStart(2, '0');
const parseDay = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

// ISO weeks: a week belongs to the year its Thursday is in, and week 1 holds 4 January.
function isoWeek(d) {
  const thursday = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const jan4 = new Date(thursday.getFullYear(), 0, 4);
  const week = 1 + Math.round((thursday - jan4) / 864e5 / 7 - 3 / 7 + ((jan4.getDay() + 6) % 7) / 7);
  return { year: thursday.getFullYear(), week };
}

// The Monday a week key starts on.
function mondayOf(key) {
  const year = Number(key.slice(0, 4)), week = Number(key.slice(6));
  const jan4 = new Date(year, 0, 4);
  return new Date(year, 0, 4 - ((jan4.getDay() + 6) % 7) + (week - 1) * 7);
}

export const weekOf = (day) => {
  const { year, week } = isoWeek(parseDay(day));
  return `${year}-W${pad(week)}`;
};
export const monthOf = (day) => day.slice(0, 7);

const shiftWeek = (key, delta) => {
  const monday = mondayOf(key);
  return weekOf(isoDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7 * delta)));
};
const shiftMonth = (key, delta) => {
  const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5)) - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const shift = (key, delta) => {
  switch (kindOf(key)) {
    case 'book': return key;
    case 'year': return String(Number(key) + delta);
    case 'week': return shiftWeek(key, delta);
    case 'month': return shiftMonth(key, delta);
    default: return shiftDay(key, delta);
  }
};

// Today's note, or this week's / month's / year's: the same kind as `key`. A book is always itself.
export const current = (key, now = new Date()) => {
  switch (kindOf(key)) {
    case 'book': return key;
    case 'year': return String(now.getFullYear());
    case 'week': return weekOf(isoDay(now));
    case 'month': return monthOf(isoDay(now));
    default: return isoDay(now);
  }
};

const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
const bookName = (key) => key.slice(key.lastIndexOf('/') + 1).replace(/\.md$/, '');
export const title = (key) => {
  switch (kindOf(key)) {
    case 'book': return bookName(key);
    case 'year': return `${key} 年`;
    case 'week': {
      const monday = mondayOf(key);
      const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
      return `${key.slice(0, 4)} 第 ${Number(key.slice(6))} 周 · ${md(monday)}–${md(sunday)}`;
    }
    case 'month': return `${key.slice(0, 4)} 年 ${Number(key.slice(5))} 月`;
    default: return `${key} ${weekday(key)}`;
  }
};
