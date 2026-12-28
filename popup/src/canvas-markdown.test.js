import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderInline, renderMarkdown } from './canvas-markdown.js';

test('card preview preserves paragraphs, line breaks, headings and separators', () => {
  assert.equal(renderMarkdown(''), '');
  assert.equal(
    renderMarkdown('# 旅行\r\n\r\n第一天\r\n第二天  \r\n第三天\r\n\r\n---\n\n## 清单 ##'),
    '<h1>旅行</h1><p>第一天<br>第二天<br>第三天</p><hr><h2>清单</h2>'
  );
  assert.equal(renderMarkdown('事项\n---'), '<h2>事项</h2>');
});

test('emphasis and highlights can contain other markup; escaped delimiters stay literal', () => {
  assert.equal(
    renderMarkdown('**粗** *斜* ~~删除~~ ==**重点**== \\*原文\\*'),
    '<p><strong>粗</strong> <em>斜</em> <del>删除</del> <mark><strong>重点</strong></mark> *原文*</p>'
  );
});

test('renders lists, nested lists and multiline blockquotes without marker text', () => {
  assert.equal(
    renderMarkdown('- 书\n  - 历史\n- 音乐\n\n1. 读\n2. 写\n\n> 这周\n> 下周'),
    '<ul><li><p>书</p><ul><li><p>历史</p></li></ul></li><li><p>音乐</p></li></ul>' +
      '<ol><li><p>读</p></li><li><p>写</p></li></ol><blockquote><p>这周<br>下周</p></blockquote>'
  );
});

test('code is inert, preserves whitespace, and never becomes a link', () => {
  assert.equal(
    renderMarkdown('`[[书]] ==测试==`\n\n~~~html\n<img src=x>\n  **粗** &\n~~~\n\n    a\n    b'),
    '<p><code>[[书]] ==测试==</code></p><pre><code>&lt;img src=x&gt;\n  **粗** &amp;</code></pre><pre><code>a\nb</code></pre>'
  );
});

test('network links are inert buttons with an escaped URL and label', () => {
  assert.equal(
    renderMarkdown('[读 & 写](https://example.org/a?b=1&c=2 "提示")'),
    '<p><button class="md-link" data-act="mdLink" data-href="https://example.org/a?b=1&amp;c=2">读 &amp; 写</button></p>'
  );
  assert.match(renderMarkdown('<http://example.org>'), /data-href="http:\/\/example.org\/"/);
  assert.match(renderMarkdown('https://example.org/a.'), /data-href="https:\/\/example.org\/a"/);
});

test('wiki aliases render as internal links, including inside emphasis', () => {
  assert.equal(
    renderMarkdown('**[[书/随笔#散步|散步 & 观察]]** [[出门]]'),
    '<p><strong><button class="md-link" data-act="mdLink" data-wiki="书/随笔#散步">散步 &amp; 观察</button></strong> ' +
      '<button class="md-link" data-act="mdLink" data-wiki="出门">出门</button></p>'
  );
});

test('HTML, images, unsafe schemes, credentials and path traversal never become interactive', () => {
  for (const text of [
    '<script>alert(1)</script>',
    '![x](https://example.com/a.png)',
    '[x](javascript:alert(1))',
    '[x](data:text/html,evil)',
    '[x](file:///tmp/note)',
    '[x](https://user:pw@example.com)',
    '[[../secret|x]]',
    '[[javascript:alert(1)|x]]',
    '[[/absolute|x]]',
    '<img src=x onerror=alert(1)>',
  ]) {
    assert.doesNotMatch(renderMarkdown(text), /<(?:script|button|img|iframe|a)\b/i, text);
  }
  const html = renderMarkdown('[[a" onfocus="bad|</button><script>x</script>]]');
  assert.doesNotMatch(html, /<script| onfocus="|<img/i);
  assert.match(html, /&lt;script&gt;/);
});

test('tasks at any depth become checkboxes that know where their mark is', () => {
  const text = '- [ ] book\n  - [x] transport周二去取票\n- 普通';
  assert.equal(
    renderMarkdown(text),
    '<ul><li class="task-item"><div class="md-task"><input type="checkbox" data-at="3" aria-label="book"><span>book</span></div>' +
      '<ul><li class="task-item"><div class="md-task done"><input type="checkbox" data-at="16" checked aria-label="transport周二去取票"><span>transport周二去取票</span></div></li></ul></li>' +
      '<li><p>普通</p></li></ul>'
  );
  assert.equal(text[3], ' ');
  assert.equal(text[16], 'x');
  assert.match(renderMarkdown('- [ ] a', { locked: true }), /<input [^>]*disabled/);
});

test('time tags become chips, in paragraphs, tasks and single lines', () => {
  const now = new Date(2026, 11, 28, 16);
  const chip = '<time class="md-when" datetime="2026-12-29 15:00">明天 周二 15:00</time>';
  assert.equal(renderMarkdown('去@2026-12-29 15:00 打印', { now }), '<p>去' + chip + ' 打印</p>');
  assert.equal(renderInline('**去** @2026-12-29 15:00', { now }), '<strong>去</strong> ' + chip);
  assert.equal(renderInline('1. 不是列表', { now }), '1. 不是列表');
  assert.match(renderMarkdown('@2026-12-01', { now }), /class="md-when late"/);
  assert.doesNotMatch(renderMarkdown('`@2026-12-29` a@2026-12-29', { now }), /<time/);
});

test('blank lines keep their number, so a card reads as it is typed', () => {
  assert.equal(renderMarkdown('甲\n\n乙'), '<p>甲</p><p>乙</p>');
  assert.equal(renderMarkdown('# 甲\n乙'), '<h1>甲</h1><i class="tight"></i><p>乙</p>');
  assert.equal(renderMarkdown('甲\n\n\n\n乙'), '<p>甲</p><br><br><p>乙</p>');
});
