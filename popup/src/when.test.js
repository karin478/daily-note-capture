import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describeWhen, findWhens, stampNow, whenCompletions, whenOptions } from './when.js';

const now = new Date(2026, 11, 28, 16, 7); // Monday
const first = (q) => whenOptions(q, now)[0]?.value;

test('finds real dates and times, not emails or impossible ones', () => {
  assert.deepEqual(findWhens('打印@2026-12-29 15:00 和 @2026-12-30。'), [
    { from: 2, to: 19, date: '2026-12-29', time: '15:00' },
    { from: 22, to: 33, date: '2026-12-30', time: '' },
  ]);
  assert.deepEqual(findWhens('a@2026-12-29 @2026-02-31 @2026-13-01 @周二'), []);
  assert.deepEqual(findWhens('@2026-12-29 25:00'), [{ from: 0, to: 11, date: '2026-12-29', time: '' }]);
});

test('labels a tag by how far away it is', () => {
  const d = (date, time = '') => describeWhen({ date, time }, now);
  assert.deepEqual(d('2026-12-29', '15:00'), { label: '明天 周二 15:00', state: '' });
  assert.deepEqual(d('2026-12-28'), { label: '今天', state: 'today' });
  assert.deepEqual(d('2026-12-28', '16:00'), { label: '今天 16:00', state: 'late' });
  assert.deepEqual(d('2026-12-28', '18:00'), { label: '今天 18:00', state: 'today' });
  assert.deepEqual(d('2026-12-25'), { label: '12月25日 周五', state: 'late' });
  assert.deepEqual(d('2027-01-05'), { label: '2027年1月5日 周二', state: '' });
});

test('understands the ways a day and time are typed', () => {
  assert.equal(first('周二'), '2026-12-29');
  assert.equal(first('周一'), '2026-12-28');
  assert.equal(first('下周二'), '2027-01-05');
  assert.equal(first('明天 15:00'), '2026-12-29 15:00');
  assert.equal(first('周二下午3点半'), '2026-12-29 15:30');
  assert.equal(first('9:05'), '2026-12-28 09:05');
  assert.equal(first('12/30'), '2026-12-30');
  assert.equal(first('1月5日'), '2027-01-05'); // already past this year
  assert.equal(first('2027-02-03 8点'), '2027-02-03 08:00');
  assert.deepEqual(whenOptions('张三', now), []);
  assert.deepEqual(whenOptions('2/31', now), []);
});

test('a bare @ offers now and the coming week; a prefix narrows it', () => {
  assert.deepEqual(
    whenOptions('', now).map((o) => o.label),
    ['现在', '今天', '明天', '后天', '周四', '周五', '周六', '周日', '下周一']
  );
  assert.deepEqual(whenOptions('周', now).map((o) => o.value).slice(0, 2), ['2026-12-28', '2026-12-29']);
  assert.equal(stampNow(now), '@2026-12-28 16:07 ');
});

test('completes after @ in text but not inside an email', () => {
  const at = (doc) => whenCompletions(new CompletionContext(EditorState.create({ doc }), doc.length, false), now);
  const hit = at('去打印@周二 15:00');
  assert.equal(hit.from, 3);
  assert.equal(hit.options[0].detail, '12月29日 15:00');
  assert.equal(hit.options[0].apply, '@2026-12-29 15:00 ');
  assert.equal(at('name@'), null);
  assert.equal(at('没有'), null);
});
