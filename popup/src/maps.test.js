import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState, EditorSelection } from '@codemirror/state';
import { imeKey, insertEmbed, mapKinds, newMapRequest } from './maps.js';

const at = (doc, pos = doc.length) => EditorState.create({ doc, selection: EditorSelection.cursor(pos) });
const apply = (state, spec) => {
  const s = state.update(spec).state;
  return { doc: s.doc.toString(), cursor: s.selection.main.head };
};

test('on an empty line the embed goes right there', () => {
  const s = at('a\n\nb', 2);
  assert.deepEqual(apply(s, insertEmbed(s, 'M/x.md')), { doc: 'a\n![[M/x.md]]\nb', cursor: 13 });
});

test('on a line with text it goes on its own line below, without splitting the line', () => {
  const s = at('- 09:00 想法', 4);
  assert.deepEqual(apply(s, insertEmbed(s, 'C/y.canvas')), { doc: '- 09:00 想法\n![[C/y.canvas]]', cursor: 26 });
});

test('in an empty note it is the whole note', () => {
  const s = at('');
  assert.deepEqual(apply(s, insertEmbed(s, 'x.md')), { doc: '![[x.md]]', cursor: 9 });
});

test('the menu offers the kinds the vault has plugins for, in order; Canvas at least', () => {
  assert.deepEqual(mapKinds({ mapKinds: ['mindmap', 'canvas', 'excalidraw'] }).map((k) => k.label),
    ['🧠 思维导图', '🎨 Canvas', '✏️ Excalidraw']);
  assert.deepEqual(mapKinds({ mapKinds: ['canvas'] }).map((k) => k.kind), ['canvas']);
  assert.deepEqual(mapKinds({}).map((k) => k.kind), ['canvas']);
  assert.deepEqual(mapKinds(null).map((k) => k.kind), ['canvas']);
});

test('the name box asks for the typed name, or none for the default', () => {
  assert.deepEqual(newMapRequest({ kind: 'canvas', date: '2026-11-07' }, '  我的计划 '),
    { action: 'newMap', kind: 'canvas', date: '2026-11-07', name: '我的计划' });
  assert.deepEqual(newMapRequest({ kind: 'mindmap', date: '2026' }, '   '),
    { action: 'newMap', kind: 'mindmap', date: '2026', name: '' });
});

test('keys that belong to the 中文 input method are left to it', () => {
  assert.equal(imeKey({ key: 'Escape', isComposing: true, keyCode: 27 }), true);
  assert.equal(imeKey({ key: 'Escape', isComposing: false, keyCode: 229 }), true); // WebKit, just after composing
  assert.equal(imeKey({ key: 'Escape', isComposing: false, keyCode: 27 }), false);
});
