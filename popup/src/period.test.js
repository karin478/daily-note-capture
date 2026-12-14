import { test } from 'node:test';
import assert from 'node:assert/strict';
import { current, isBook, isYear, shift, title, yearOf } from './period.js';

const now = new Date(2026, 9, 19);

test('a note key is a day (YYYY-MM-DD) or a year (YYYY)', () => {
  assert.equal(isYear('2026'), true);
  assert.equal(isYear('2026-10-19'), false);
  assert.equal(yearOf('2026-10-19'), '2026');
});

test('stepping moves by a day for day notes and by a year for year notes', () => {
  assert.equal(shift('2026-12-31', 1), '2027-01-01');
  assert.equal(shift('2026', -1), '2025');
  assert.equal(shift('2026', 1), '2027');
});

test('the current note of each kind is today or this year', () => {
  assert.equal(current('2025-01-01', now), '2026-10-19');
  assert.equal(current('2025', now), '2026');
});

test('the header names the day with its weekday, or the year', () => {
  assert.equal(title('2026-10-19'), '2026-10-19 周一');
  assert.equal(title('2026'), '2026 年');
});

test('a book key names a book note by its vault path; it never steps', () => {
  const key = 'book:Reading/Books/茶馆：成都.md';
  assert.equal(isBook(key), true);
  assert.equal(isBook('2026'), false);
  assert.equal(isYear(key), false);
  assert.equal(title(key), '茶馆：成都');
  assert.equal(shift(key, 1), key);
  assert.equal(current(key, now), key);
});

// ---- weeks (YYYY-Www, ISO: from Monday) and months (YYYY-MM) ----
import { isMonth, isWeek, kindOf, monthOf, weekOf } from './period.js';

test('a week key is YYYY-Www and a month key YYYY-MM', () => {
  assert.equal(isWeek('2026-W51'), true);
  assert.equal(isMonth('2026-12'), true);
  assert.equal(isWeek('2026-12'), false);
  assert.equal(isMonth('2026-12-14'), false);
  assert.equal(isYear('2026-W51'), false);
  assert.deepEqual(['2026-12-14', '2026-W51', '2026-12', '2026', 'book:a.md'].map(kindOf),
    ['day', 'week', 'month', 'year', 'book']);
});

test('the week and month of a day: weeks start on Monday, numbered as in ISO', () => {
  assert.equal(weekOf('2026-12-14'), '2026-W51'); // a Monday
  assert.equal(weekOf('2026-02-15'), '2026-W07'); // a Sunday ends its week
  assert.equal(weekOf('2027-01-01'), '2026-W53'); // early January can be last year's week
  assert.equal(weekOf('2026-01-01'), '2026-W01');
  assert.equal(monthOf('2026-12-14'), '2026-12');
});

test('stepping moves by a week or a month, across years', () => {
  assert.equal(shift('2026-W51', 1), '2026-W52');
  assert.equal(shift('2026-W53', 1), '2027-W01');
  assert.equal(shift('2027-W01', -1), '2026-W53');
  assert.equal(shift('2026-12', 1), '2027-01');
  assert.equal(shift('2026-01', -1), '2025-12');
});

test('the current week or month, and their headers', () => {
  const monday = new Date(2026, 11, 14);
  assert.equal(current('2025-W03', monday), '2026-W51');
  assert.equal(current('2025-03', monday), '2026-12');
  assert.equal(title('2026-W51'), '2026 第 51 周 · 12/14–12/20');
  assert.equal(title('2026-W53'), '2026 第 53 周 · 12/28–1/3');
  assert.equal(title('2026-12'), '2026 年 12 月');
});

test('a week or month note is in the year it is numbered in', () => {
  assert.equal(yearOf('2026-W53'), '2026');
  assert.equal(yearOf('2026-12'), '2026');
});
