import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeCanvas, encodeCanvas, decodeNote, encodeNote } from './canvas-model.js';

const clone = (obj) => JSON.parse(JSON.stringify(obj));
const box = { x: -204, y: 18, width: 290, height: 145 };
function example() {
  return {
    metadata: { plugin: 'test', options: [true, 2] },
    nodes: [
      { ...box, id: '1', type: 'group', background: '照片/蓝天.png', backgroundStyle: 'ratio', color: '2' },
      { ...box, id: 'n]"><', type: 'text', text: '# 一\r\n\r\n- [X] 讨论  \r\n', color: 4, zIndex: 22 },
      { ...box, id: '__proto__', type: 'file', file: '阅读/专题.canvas', subpath: '#标题', ext: [1] },
      { ...box, id: 'file', type: 'file', file: '日记/周一.md' },
      { ...box, id: 'deadbeef87654321', type: 'link', url: 'https://example.org/a?p=2#hello', color: '#12CAaD' },
    ],
    edges: [
      { id: 'link', fromNode: 'n]"><', toNode: '__proto__', extra: { path: true } },
      { id: 'link2', fromNode: '1', toNode: 'file', fromEnd: 'arrow', fromSide: 'top', label: '连线', color: '6' },
    ],
  };
}

test('arbitrary ids, unknown fields, absent fields, order and raw text survive a serialized history state', () => {
  for (const raw of [example(), {}, { nodes: [] }, { edges: [], extra: 5 }]) {
    const board = decodeCanvas(raw);
    assert.deepEqual(encodeCanvas(clone(board)), raw);
    for (const item of [...board.nodes, ...board.edges]) assert.match(item.id, /^[0-9a-f]{16}$/);
    assert.deepEqual(decodeCanvas(raw), board);
  }
  const b = decodeCanvas(example());
  assert.equal(b.nodes[2].kind, 'topic');
  assert.equal(b.nodes[2].topic, '阅读/专题.canvas');
  assert.equal(b.nodes[3].kind, 'file');
  assert.equal(b.nodes[4].id, 'deadbeef87654321');
  assert.equal(b.nodes[4].url, 'https://example.org/a?p=2#hello');
  assert.equal(b.edges[0].a, b.nodes[1].id);
  assert.equal(b.edges[1].dir, 'both');
  assert.ok(b.edges[0].as && b.edges[0].bs);
});

test('moving, coloring and changing an edge write only edited fields', () => {
  const doc = example(),
    expected = clone(doc),
    b = decodeCanvas(doc);
  b.nodes[1].x = 304;
  b.nodes[2].color = 'amber';
  b.nodes[3].w = 550;
  b.nodes[3].body = 'file preview is not on the canvas';
  b.nodes[3].media = 'data:image/png;base64,aaa';
  b.edges[1].label = '展开';
  b.edges[0].dir = 'none';
  expected.nodes[1].x = 304;
  expected.nodes[2].color = '3';
  expected.nodes[3].width = 550;
  expected.edges[1].label = '展开';
  expected.edges[0].toEnd = 'none';
  assert.deepEqual(encodeCanvas(b), expected);
  assert.deepEqual(doc, example());
});

test('copy has its own external id and converts to a standard file node without leaked text', () => {
  const b = decodeCanvas(example());
  const copied = { ...clone(b.nodes[1]), id: '1234567890abcdef', kind: 'file', file: 'Panel Cards/一.md' };
  b.nodes.push(copied);
  b.edges.push({
    id: 'abcdef0123456789',
    a: b.nodes[1].id,
    b: copied.id,
    dir: 'back',
    as: 'left',
    bs: 'right',
    color: 'blue',
  });
  const doc = encodeCanvas(b);
  assert.deepEqual(doc.nodes.at(-1), {
    ...box,
    id: copied.id,
    type: 'file',
    file: copied.file,
    color: 4,
    zIndex: 22,
  });
  const link = doc.edges.at(-1);
  assert.equal(link.fromNode, 'n]"><');
  assert.equal(link.toNode, copied.id);
  assert.equal(link.fromEnd, 'arrow');
  assert.equal(link.toEnd, 'none');
  assert.equal(link.color, '5');
  assert.deepEqual(encodeCanvas(decodeCanvas(doc)), doc);
});

test('unsafe links stay inert but are not lost on an unrelated save; invalid ids cannot silently corrupt an edge', () => {
  for (const url of ['JavaScript:alert(1)', 'file:///tmp/x', 'data:text/plain,x', 'https://a:b@site.example']) {
    const doc = { nodes: [{ ...box, id: 'a', type: 'link', url }] };
    const b = decodeCanvas(doc);
    assert.ok(!b.nodes[0].url);
    assert.deepEqual(encodeCanvas(b), doc);
  }
  const b = decodeCanvas(example());
  b.nodes.splice(1, 1);
  assert.throws(() => encodeCanvas(b));
  const doc = example();
  doc.nodes[1].id = '1';
  assert.throws(() => decodeCanvas(doc));
});

test('frontmatter, trailing whitespace and newline style survive comments and checkbox toggles', () => {
  const raw =
    '---\r\ntype: note\r\ncustom: true\r\n---\r\n\r\n# 读书\r\n\r\n  内容  \r\n\r\n- [X] 第一条\r\n- [ ] 第二条   \r\n';
  const n = decodeNote(raw);
  assert.equal(n.title, '读书');
  assert.equal(n.tasks.length, 2);
  assert.equal(encodeNote(n), raw);
  n.comments.push('第一次讨论\n第二行');
  const withComment = encodeNote(n);
  assert.ok(withComment.startsWith(raw));
  const later = decodeNote(withComment);
  assert.deepEqual(later.comments, n.comments);
  later.tasks[1].done = true;
  assert.equal(encodeNote(later), withComment.replace('[ ]', '[x]'));
  later.title = '散步';
  assert.ok(encodeNote(later).startsWith(raw.split('#')[0] + '# 散步'));
});

test('new notes use readable Markdown and retain the source, sticky style and comments', () => {
  const src = { day: '2026-12-27', week: '2026-W52', month: '2026-12', year: '2026' };
  for (const [period, label] of Object.entries(src)) {
    const n = {
      kind: 'sticky',
      title: '问题',
      body: '散步好吗？\n\n想看看海。',
      tasks: [{ t: '出发', done: false }],
      source: { label, date: '2026-12-27', period, path: 'Notes/Diary/' + label + '.md' },
      comments: ['下次试试。', '两行\n想法'],
    };
    const text = encodeNote(n);
    assert.match(text, /^# 问题/);
    assert.ok(text.includes('[[Notes/Diary/'));
    assert.ok(text.includes('- [ ] 出发'));
    const decoded = decodeNote(text);
    for (const [k, v] of Object.entries(n)) assert.deepEqual(decoded[k], v);
    assert.equal(encodeNote(decoded), text);
  }
});

test('ordinary Obsidian content is never parsed as Panel discussion and no edit loses the original', () => {
  for (const raw of [
    '',
    '# Hello',
    '  # Heading\n\n',
    '### 讨论\n- 世界\n',
    '正文\n- [ ] 计划\n尾注',
    'x  \n\n\n',
  ]) {
    const n = decodeNote(raw);
    assert.deepEqual(n.comments, []);
    assert.equal(encodeNote(n), raw);
    n.comments.push('我同意');
    const appended = encodeNote(n);
    assert.ok(appended.startsWith(raw));
    assert.deepEqual(decodeNote(appended).comments, ['我同意']);
  }
});

test('edge and node id namespaces remain distinct even when another tool reused a name', () => {
  const doc = example();
  doc.edges[0].id = doc.nodes[0].id;
  const b = decodeCanvas(doc);
  assert.notEqual(b.nodes[0].id, b.edges[0].id);
  assert.deepEqual(encodeCanvas(b), doc);
});

test('editing note text preserves even empty YAML headers', () => {
  const original = '---\n---\n\n# Title\n\nA';
  const n = decodeNote(original);
  n.body = 'B';
  assert.equal(encodeNote(n), original.slice(0, -1) + 'B');
});

import { cardSource } from './canvas-model.js';
test('inline editor edits Markdown while retaining shared properties, task spacing and Panel metadata', () => {
  const prefix = '---\r\ntags: [canvas]\r\n---\r\n\r\n';
  const text = '# 笔记\r\n\r\n正文\r\n- [X]  读完';
  const suffix =
    '\r\n\r\n%%panel:sticky%%\r\n\r\n%%panel:source 2026-10-11 day%%\r\n来源 [[日记.md|当天]]\r\n\r\n%%panel:discussion%%\r\n### 讨论\r\n- 补充\r\n';
  const note = decodeNote(prefix + text + suffix);
  const s = cardSource(note);
  assert.equal(s.text, text.replace(/\r/g, ''));
  assert.equal(s.write(s.text.replace('正文', '修改')), prefix + text.replace('正文', '修改') + suffix);
  const only = cardSource(decodeNote('没有标题\n\n'));
  assert.equal(only.text, '没有标题\n\n');
  assert.equal(only.write('原样  \n\n'), '原样  \n\n');
  const blank = cardSource(decodeNote('%%panel:sticky%%'));
  assert.equal(blank.text, '');
  assert.equal(blank.write('第一行'), '第一行\n\n%%panel:sticky%%');
});
