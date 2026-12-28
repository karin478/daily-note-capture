import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeCanvas, encodeCanvas, decodeNote, encodeNote } from './canvas-model.js';
import {
  titleOf,
  topicSource,
  topicDone,
  withStatus,
  shownCards,
  asFile,
  boardGroups,
  tickTask,
  sourceOffset,
} from './canvas-topics.js';

test('new managed file title is a path label, Markdown headings are still body content', () => {
  const head = '---\r\nstatus: 未完成\r\nother: [a, b]\r\n---\r\n\r\n';
  const md = head + '# 第一章\r\n\r\n读书笔记\r\n- [ ] 实践\r\n';
  const node = { ...decodeNote(md), file: 'Canvas/Panel Cards/去巴黎.md', kind: 'file', shared: true };
  assert.equal(titleOf(node), '去巴黎');
  const src = topicSource(node);
  assert.equal(src.text, '# 第一章\n\n读书笔记\n- [ ] 实践\n');
  assert.equal(src.write('新内容'), head + '新内容');
  assert.equal(src.write(src.text), md);
  assert.equal(topicDone(node, {}), false);
  const marked = withStatus(md, true);
  assert.equal(marked, md.replace('status: 未完成', 'status: 已完成'));
  assert.equal(withStatus(marked, false), md);
  assert.equal(topicDone({ ...node, _markdown: marked }, {}), true);
});
test('custom YAML and literal status lines in text are never repurposed', () => {
  for (const note of [
    'status: 已完成\n正文',
    '---\nstatus: blocked\n---\n内容',
    '---\nproperty:\n  status: 已完成\n---\n内容',
  ]) {
    const before = { ...decodeNote(note), kind: 'file', shared: true, file: 't.md' };
    assert.equal(topicDone(before, {}), false);
    const done = withStatus(note, true);
    assert.equal(topicDone({ ...before, _markdown: done }, {}), true);
    if (note.includes('blocked')) assert.ok(done.includes('status: blocked'));
    if (note.startsWith('status')) assert.ok(done.endsWith(note));
    if (note.includes('property')) assert.ok(done.includes('  status: 已完成'));
  }
});
test('native text node title is fixed while editing body, metadata and discussion preserved', () => {
  const text = '# 计划\n\n正文\n\n%%panel:discussion%%\n### 讨论\n- 想法';
  const note = decodeNote(text, true),
    source = topicSource(note);
  assert.equal(titleOf(note), '计划');
  assert.equal(source.text, '正文');
  assert.equal(source.write('修改'), text.replace('正文', '修改'));
  assert.equal(source.write(''), text.replace('正文\n\n', ''));
});
test('status never depends on task checkboxes, parent state or child topic count', () => {
  const text = { id: 'a', type: 'text', text: '- [x] 勾选', x: 0, y: 0, width: 320, height: 185 };
  const doc = {
    nodes: [
      text,
      { ...text, id: 'b', type: 'file', file: 'Canvas/散步.canvas' },
      { ...text, id: 'c', type: 'group' },
    ],
  };
  const board = decodeCanvas(doc),
    children = { 'Canvas/散步.canvas': { done: true } };
  assert.deepEqual(encodeCanvas(board), doc);
  const [note, sub] = board.nodes;
  assert.equal(topicDone(note, children), false);
  assert.equal(topicDone(sub, children), true);
  assert.deepEqual(shownCards(board, 'done', children), [sub]);
  assert.deepEqual(shownCards(board, 'todo', children), [note]);
  assert.equal(shownCards(board, 'all', children).length, 3);
  note.panelDone = true;
  assert.equal(encodeCanvas(board).nodes[0].panelDone, true);
  assert.equal(topicDone(decodeCanvas(encodeCanvas(board)).nodes[0], {}), true);
  assert.equal(topicDone(sub, { 'Canvas/散步.canvas': { done: false } }), false);
  assert.equal(encodeCanvas(board).nodes[1].panelDone, undefined);
});
test('the sidebar groups only boards, independent of card filters and containing titles', () => {
  const groups = boardGroups({
    home: { title: '总览', nodes: [{ title: '卡一' }] },
    child: { title: '旅行', done: true, nodes: [] },
    other: { title: '其他', nodes: [{ title: '不该在左侧' }] },
  });
  assert.deepEqual(
    groups.todo.map((x) => x[0]),
    ['home', 'other']
  );
  assert.deepEqual(
    groups.done.map((x) => x[0]),
    ['child']
  );
});
test('a newly created file absorbs typing in flight, without storing an extra first-level title', () => {
  const node = {
    ...decodeNote('最初的正文', true),
    id: 'a',
    x: 12,
    y: 12,
    w: 300,
    h: 160,
    _newTopic: '标题',
    comments: ['后加的讨论'],
    body: '后面输入的内容',
  };
  const file = { path: 'Canvas/Panel Cards/标题 2.md', body: '---\nstatus: 未完成\n---\n\n最初的正文' };
  const out = asFile(node, file, '最初的正文');
  assert.equal(titleOf(out), '标题 2');
  assert.ok(out.shared && !out._newTopic);
  assert.equal(
    encodeNote(out),
    '---\nstatus: 未完成\n---\n\n后面输入的内容\n\n%%panel:discussion%%\n### 讨论\n- 后加的讨论'
  );
  assert.equal(encodeCanvas({ nodes: [out], edges: [] }).nodes[0].file, file.path);
});

test('a linked external note keeps its status on the node and never rewrites the source', () => {
  const raw = { nodes: [{ id: 'x', type: 'file', file: '资料/外部.md', x: 1, y: 2, width: 280, height: 220 }] };
  const board = decodeCanvas(raw);
  const n = board.nodes[0];
  Object.assign(n, decodeNote('内容'), { shared: true, external: true, kind: 'file' });
  for (const state of [true, false]) {
    n.panelDone = state;
    const out = encodeCanvas(board);
    assert.equal(out.nodes[0].panelDone, state);
    assert.equal(topicDone(decodeCanvas(out).nodes[0], {}), state);
    assert.equal(encodeNote(n), '内容');
  }
});
test('conflict copies retain the topic filename, body, discussion and state without exposing YAML', async () => {
  const { standaloneTopic } = await import('./canvas-topics.js');
  const raw = {
    nodes: [
      {
        id: 'x',
        type: 'file',
        file: 'Canvas/Panel Cards/主题.md',
        x: 1,
        y: 2,
        width: 280,
        height: 220,
        other: 42,
      },
    ],
  };
  const n = decodeCanvas(raw).nodes[0];
  const body = '## 漫步\n\n正文\n\n%%panel:discussion%%\n### 讨论\n- 记忆';
  Object.assign(n, decodeNote('---\nstatus: 已完成\n---\n\n' + body), { shared: true, kind: 'file' });
  const draft = { id: 'draft', x: 3, y: 2, w: 280, h: 228, ...decodeNote('稿', true), _newTopic: '新的标题' };
  const doc = encodeCanvas({ nodes: [n, draft].map((node) => standaloneTopic(node, {})), edges: [] });
  const [a, b] = doc.nodes;
  assert.equal(a.type, 'text');
  assert.ok(!('file' in a));
  assert.equal(a.other, 42);
  assert.equal(a.text, '# 主题\n\n' + body);
  assert.equal(a.panelDone, true);
  assert.equal(b.text, '# 新的标题\n\n稿');
  assert.equal(b.panelDone, false);
  assert.deepEqual(decodeCanvas(doc).nodes[0].comments, ['记忆']);
  assert.ok(n.shared && n.file);
});

test('file-backed sticky notes keep their appearance and content after allocation', () => {
  const draft = { ...decodeNote('便签内容\n\n%%panel:sticky%%', true), id: 's', _newTopic: '一件小事' };
  const saved = {
    path: 'Canvas/Panel Cards/一件小事.md',
    body: '---\nstatus: 未完成\n---\n\n' + encodeNote(draft),
  };
  const out = asFile(draft, saved, encodeNote(draft));
  assert.equal(out.kind, 'file');
  assert.equal(out.sticky, true);
  assert.equal(encodeNote(out), saved.body);
});

test('ticking a nested task changes one character of the source', () => {
  const text = '# 去巴黎\r\n\r\n- [ ] book\r\n\t- [X] 打印\r\n\r\n尾巴\r\n- [ ] 最后';
  const card = decodeNote(text, true);
  assert.equal(tickTask(card, card.body.indexOf('X')), text.replace('[X]', '[ ]'));
  const shared = { ...decodeNote('---\nstatus: 未完成\n---\n\n- [ ] a\n  - [ ] a'), kind: 'file', shared: true, file: 'x/a.md' };
  assert.equal(tickTask(shared, shared.body.lastIndexOf('[ ]') + 1), '---\nstatus: 未完成\n---\n\n- [ ] a\n  - [x] a');
  assert.equal(tickTask(card, 0), null);
});

test('a click on drawn text finds the same character in the source', () => {
  const source = '# 标题\n\n- [ ] 打印 **打印** \\*x\\* @2026-12-29 完\n\n打印';
  const pieces = ['标题', '打印 ', '打印', ' ', '*', 'x', '*', ' ', '明天 周二', ' 完', '打印'];
  const at = (i, n) => sourceOffset(source, pieces, i, n);
  assert.equal(at(1, 1), source.indexOf('打印') + 1);
  assert.equal(at(2, 2), source.indexOf('**打印') + 4);
  assert.equal(at(9, 2), source.indexOf(' 完') + 2);
  assert.equal(at(10, 0), source.lastIndexOf('打印'));
  assert.equal(at(8, 3), source.indexOf(' @2026') + 1); // a chip is not in the source: stay just before it
});
