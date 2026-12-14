import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, EditorSelection } from '@codemirror/state';
import { lineChanges, merge3 } from './merge.js';

// A book's note as the panel opened it, what you typed, and reading-capture's backlink added meanwhile.
const BASE = '## 边读边想\n\n### 2026-10-26\n\n\n## 我的原子笔记\n- [[康威定律]]\n';
const LOCAL = '## 边读边想\n\n### 2026-10-26\n加人反而更慢。\n\n## 我的原子笔记\n- [[康威定律]]\n';

test('typing and a backlink added at the top of the list right below both stay', () => {
  const current = BASE.replace('## 我的原子笔记\n', '## 我的原子笔记\n- [[布鲁克斯定律]]\n');
  assert.deepEqual(merge3(BASE, LOCAL, current), {
    body: LOCAL.replace('## 我的原子笔记\n', '## 我的原子笔记\n- [[布鲁克斯定律]]\n'), conflict: false });
});

test('a second sentence on a day already saved, with a backlink added meanwhile', () => {
  const saved = BASE.replace('### 2026-10-26\n\n', '### 2026-10-26\n第一句。\n');
  const typed = saved.replace('第一句。\n', '第一句。\n第二句。\n');
  const current = saved.replace('## 我的原子笔记\n', '## 我的原子笔记\n- [[新的]]\n');
  assert.equal(merge3(saved, typed, current).body, typed.replace('## 我的原子笔记\n', '## 我的原子笔记\n- [[新的]]\n'));
});

test('changes far apart: frontmatter elsewhere, appended at the end', () => {
  const current = '---\nupdated: x\n---\n' + BASE + '- [[外部追加]]\n';
  assert.equal(merge3(BASE, LOCAL, current).body, '---\nupdated: x\n---\n' + LOCAL + '- [[外部追加]]\n');
});

test('the same line changed on both sides keeps both, yours first, and says so', () => {
  const current = BASE.replace('### 2026-10-26\n\n', '### 2026-10-26\n别处写的\n');
  assert.deepEqual(merge3(BASE, LOCAL, current), {
    body: BASE.replace('### 2026-10-26\n\n', '### 2026-10-26\n加人反而更慢。\n别处写的\n'), conflict: true });
});

test('typing at the end while an agent appended at the end keeps both, yours above', () => {
  const base = '- [ ] \n\n- \n';
  const local = '- [ ] \n\n- 15:02 想法\n';
  const current = base + '\n---\n\n## 📥 Agent Push\n\ndraft\n';
  const merged = merge3(base, local, current);
  assert.ok(merged.body.includes('- 15:02 想法') && merged.body.includes('## 📥 Agent Push'));
  assert.ok(merged.body.indexOf('15:02') < merged.body.indexOf('Agent Push'));
});

test('the same change made on both sides is kept once', () => {
  assert.deepEqual(merge3(BASE, LOCAL, LOCAL), { body: LOCAL, conflict: false });
});

test('nothing changed elsewhere: yours as is; nothing typed: theirs as is', () => {
  assert.equal(merge3(BASE, LOCAL, BASE).body, LOCAL);
  assert.equal(merge3(BASE, BASE, LOCAL).body, LOCAL);
});

test('deleting lines on one side and adding elsewhere on the other', () => {
  const base = 'a\nb\nc\nd\ne';
  assert.equal(merge3(base, 'a\nc\nd\ne', 'a\nb\nc\nd\ne\nf').body, 'a\nc\nd\ne\nf');
  assert.equal(merge3(base, 'a\nb\nc\nd', 'x\na\nb\nc\nd\ne').body, 'x\na\nb\nc\nd');
});

// ---- applying the merge to the editor without moving the cursor ----

const applied = (from, to, cursor) => {
  const s = EditorState.create({ doc: from, selection: EditorSelection.cursor(cursor) });
  const next = s.update({ changes: lineChanges(from, to) }).state;
  return { doc: next.doc.toString(), cursor: next.selection.main.head };
};

test('the merged note replaces the editor through line changes, so the cursor stays in your words', () => {
  const merged = '---\nupdated: x\n---\n' + LOCAL + '- [[外部追加]]\n';
  const cursor = LOCAL.indexOf('更慢') + 2;
  assert.deepEqual(applied(LOCAL, merged, cursor), { doc: merged, cursor: cursor + '---\nupdated: x\n---\n'.length });
});

test('line changes cover inserts, deletes and edits at the start, middle and end', () => {
  for (const [from, to] of [['a\nb\nc', 'x\na\nb\nc'], ['a\nb\nc', 'a\nb\nc\nx'], ['a\nb\nc', 'b\nc'], ['a\nb\nc', 'a\nb'],
    ['a\nb\nc', 'a\nX\nc'], ['a\nb\nc', ''], ['', 'a\nb'], ['a\nb\n', 'a\nb\nc\n'], ['a', 'a']]) {
    assert.equal(applied(from, to, 0).doc, to, JSON.stringify([from, to]));
  }
});

// ---- frontmatter: both sides touching the same properties must never repeat a key ----

const FM = '---\ntitle: 书\nupdated: 2026-11-06\n---\n正文\n';

test('the same property changed on both sides, plus one added elsewhere: one of each key', () => {
  const local = FM.replace('updated: 2026-11-06', 'updated: 2026-11-07');
  const current = FM.replace('updated: 2026-11-06', 'updated: 2026-11-07\ntags: [a]');
  assert.deepEqual(merge3(FM, local, current), { body: current, conflict: false });
});

test('a property set differently on both sides takes the file\'s value; keys only you added stay', () => {
  const local = FM.replace('updated: 2026-11-06', 'updated: 2026-11-08\nrating: 5');
  const current = FM.replace('updated: 2026-11-06', 'updated: 2026-11-07\ntags: [a]');
  const merged = merge3(FM, local, current);
  assert.equal(merged.body, FM.replace('updated: 2026-11-06', 'updated: 2026-11-07\ntags: [a]\nrating: 5'));
  assert.equal(merged.conflict, false);
});
