// Time tags: `@2026-12-29` or `@2026-12-29 15:00`. The note keeps that plain text; the panel draws
// it as a chip, and typing @ offers days and times to insert.
import { clock, isoDay } from './timeline.js';

const TAG = /@(\d{4}-\d{2}-\d{2})(?!\d)(?: (\d{1,2}:\d{2})(?!\d))?/g;
const WEEK = '日一二三四五六';
const day = (d, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// null for a day that does not exist, such as February 31.
function realDate(y, m, d) {
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}
const parseDate = (text) => realDate(...text.split('-').map(Number));
const validTime = (text) => {
  const [h, m] = text.split(':').map(Number);
  return h < 24 && m < 60;
};

export function findWhens(text) {
  const out = [];
  for (const m of text.matchAll(TAG)) {
    if (/[\w.]/.test(text[m.index - 1] || '') || !parseDate(m[1])) continue;
    const time = m[2] && validTime(m[2]) ? m[2].padStart(5, '0') : '';
    const to = m.index + (time ? m[0].length : 1 + m[1].length);
    out.push({ from: m.index, to, date: m[1], time });
  }
  return out;
}

export function describeWhen({ date, time }, now = new Date()) {
  const d = parseDate(date),
    today = day(now);
  const away = Math.round((d - today) / 86400000); // rounded: a clock change makes a day 23 or 25 hours
  const near = { '-1': '昨天', 0: '今天', 1: '明天' }[away];
  const year = d.getFullYear() === now.getFullYear() ? '' : d.getFullYear() + '年';
  let label = near || year + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  if (away) label += ' 周' + WEEK[d.getDay()];
  if (time) label += ' ' + time;
  const late = away < 0 || (!away && time && time < clock(now));
  return { label, state: late ? 'late' : away ? '' : 'today' };
}

export const stampNow = (now = new Date()) => '@' + isoDay(now) + ' ' + clock(now) + ' ';

function readTime(text) {
  const m = /^(凌晨|早上|上午|中午|下午|晚上)?(\d{1,2})(?:[:：](\d{2})|[点时](?:(半)|(\d{1,2})分?)?)$/.exec(text);
  if (!m) return null;
  let h = Number(m[2]);
  if (/中午|下午|晚上/.test(m[1] || '') && h < 11) h += 12;
  const time = String(h).padStart(2, '0') + ':' + (m[4] ? '30' : (m[3] || m[5] || '0').padStart(2, '0'));
  return validTime(time) ? time : null;
}

function readDate(text, now) {
  let m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?$/.exec(text);
  if (m) return realDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/月](\d{1,2})[日号]?$/.exec(text);
  if (!m) return null;
  const at = (y) => realDate(y, Number(m[1]), Number(m[2]));
  const d = at(now.getFullYear());
  return d && d < day(now) ? at(now.getFullYear() + 1) : d;
}

// Named days: today to six days on, then all of next week.
function namedDays(now) {
  const named = [0, 1, 2].map((n) => ({ label: ['今天', '明天', '后天'][n], date: day(now, n) }));
  const monday = 7 - ((now.getDay() + 6) % 7);
  const weekdays = Array.from({ length: 7 }, (_, n) => day(now, n)).map((date) => ({
    label: '周' + WEEK[date.getDay()],
    date,
  }));
  const next = Array.from({ length: 7 }, (_, n) => day(now, monday + n)).map((date) => ({
    label: '下周' + WEEK[date.getDay()],
    date,
  }));
  return { named, weekdays, next };
}

// What can follow the @, best first: [{label, value}].
export function whenOptions(query, now = new Date()) {
  const q = query.trim().replace(/^(下?)(?:星期|礼拜)/, '$1周').replace(/^(下?周)天/, '$1日');
  const { named, weekdays, next } = namedDays(now);
  const option = (label, date, time) => ({ label, value: isoDay(date) + (time ? ' ' + time : '') });
  if (!q) {
    const week = [...named, ...weekdays.slice(3)];
    if (now.getDay() === 1) week.push(next[0]); // otherwise next Monday is already among them
    return [option('现在', now, clock(now)), ...week.map((d) => option(d.label, d.date))];
  }
  if ('现在'.startsWith(q)) return [option('现在', now, clock(now))];
  const days = [...named, ...weekdays, ...next];
  const partial = days.filter((d) => d.label.startsWith(q) && d.label !== q);
  if (partial.length) return partial.map((d) => option(d.label, d.date));

  const spaced = q.split(/\s+/);
  const known = days.find((d) => q.startsWith(d.label));
  const rest = known && q.slice(known.label.length).trim();
  if (known) {
    const time = rest && readTime(rest);
    return rest && !time ? [] : [option(q, known.date, time)];
  }
  if (spaced.length > 2) return [];
  const alone = spaced.length === 1 && readTime(q);
  if (alone) return [option(q, now, alone)];
  const date = readDate(spaced[0], now),
    time = spaced[1] && readTime(spaced[1]);
  return !date || (spaced[1] && !time) ? [] : [option(q, date, time)];
}

export function whenCompletions(context, now = new Date()) {
  const m = context.matchBefore(/@[^\s@]*(?: [^\s@]+)?$/);
  if (!m || /[\w.]/.test(context.state.sliceDoc(Math.max(0, m.from - 1), m.from))) return null;
  const options = whenOptions(m.text.slice(1), now).map(({ label, value }) => {
    const [date, time = ''] = value.split(' ');
    return { label, detail: (Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日 ' + time).trim(), apply: '@' + value + ' ', type: 'text' };
  });
  return options.length ? { from: m.from, options, filter: false } : null;
}
