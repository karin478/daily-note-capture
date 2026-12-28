// Desktop smoke tests for the built UI. Requires Playwright. Everything lives in memory.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const file = pathToFileURL(path.resolve(__dirname, '../popup/index.html')).href;
const first = '1000000000000001',
  second = '1000000000000002',
  wire = '2000000000000001';
const sample = {
  nodes: [first, second].map((id, i) => ({
    id,
    type: 'text',
    x: i * 470,
    y: 0,
    width: 270,
    height: 166,
    text: i ? '另一张卡' : '# 旅行\n\n写下**第一步**。',
    extra: [],
  })),
  edges: [{ id: wire, fromNode: first, toNode: second, fromSide: 'right', toSide: 'left', label: '然后' }],
};
const cases = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function test(browser, name, run) {
  const p = await browser.newPage({ viewport: { width: 1260, height: 784 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(3000);
  const loc = (s) => p.locator(s).first(),
    key = (k) => p.keyboard.press(k),
    type = (s) => p.keyboard.insertText(s);
  const node = (id) => loc('.node[data-id="' + id + '"]'),
    act = (a) => loc('[data-act="' + a + '"]:visible').click();
  const edit = '.node .cm-content[contenteditable=true]',
    active = async () =>
      p.evaluate(() => document.querySelector('#panels').shadowRoot.activeElement?.className);
  const doc = () => p.evaluate(() => window.disk),
    count = (s) => p.locator(s).count();
  const point = async (el, fx = 0.5, fy = 0.5) => {
    const b = await el.boundingBox();
    return [b.x + b.width * fx, b.y + b.height * fy];
  };
  const drag = async (a, b) => {
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(...b, { steps: 12 });
    await p.mouse.up();
  };
  const load = async (data = sample) => {
    await p.addInitScript((initial) => {
      window.disk = initial;
      window.files = {};
      window.writes = 0;
      window.other = [];
      window.webkit = {
        messageHandlers: {
          note: {
            postMessage: (m) => {
              if (m.action !== 'canvas') {
                window.other.push(m.action);
                return;
              }
              const q = JSON.parse(m.payload),
                path = 'Canvas/主题总览.canvas';
              let r;
              if (q.op === 'list') r = { paths: window.disk ? [path] : [], folder: 'Canvas', vault: 'Memory' };
              else if (q.op === 'noteCreate') {
                let key = 'Canvas/Panel Cards/' + q.name + '.md';
                const head = '---\nstatus: 未完成\n---\n\n';
                r = window.files[key] = { path: key, body: head + q.body, version: 1 };
              } else if (q.op === 'noteSave') {
                r = window.files[q.path] = {
                  path: q.path,
                  body: q.body,
                  version: window.files[q.path].version + 1,
                };
              } else if (q.op === 'notes')
                r = {
                  items: q.items.map((i) =>
                    window.files[i.path].version === i.version
                      ? { path: i.path, unchanged: true }
                      : window.files[i.path]
                  ),
                };
              else if (q.op === 'read')
                r =
                  q.version === String(window.writes)
                    ? { unchanged: true }
                    : { path, doc: window.disk, version: String(window.writes) };
              else if (['save', 'create'].includes(q.op)) {
                if (window.failNext) {
                  window.failNext = false;
                  setTimeout(() => window.canvasReply(m.id, { error: '磁盘繁忙' }), 10);
                  return;
                }
                const merge =
                  q.base &&
                  q.base.nodes[1] &&
                  q.base.nodes[1].text !== window.disk.nodes[1]?.text &&
                  q.doc.nodes[1]?.text === q.base.nodes[1].text;
                if (merge) q.doc.nodes[1].text = window.disk.nodes[1].text;
                window.disk = q.doc;
                window.writes++;
                r = { path, doc: window.disk, merged: merge, version: String(window.writes) };
                if (window.mergeNext) {
                  window.mergeNext = false;
                  r.merged = true;
                  window.disk.nodes[1].text = '外部先改';
                  setTimeout(() => window.canvasReply(m.id, structuredClone(r)), 300);
                  return;
                }
              } else r = { error: 'unexpected op ' + q.op };
              setTimeout(() => window.canvasReply(m.id, structuredClone(r)), 10);
            },
          },
        },
      };
    }, data);
    await p.goto(file);
    await loc('#canvasMode').click();
    await loc('#stage').waitFor();
    await wait(150);
  };
  try {
    await run({ p, loc, key, type, node, act, edit, active, doc, count, point, drag, load });
    assert.deepEqual(errors, []);
    console.log('OK', name);
  } catch (e) {
    console.error('FAIL', name, errors, e);
    process.exitCode = 1;
  } finally {
    await p.close();
  }
}
cases.direct = async ({ p, load, loc, key, type, active, edit, doc, count }) => {
  await load(null);
  await p.mouse.dblclick(552, 270);
  assert.equal(await count('[role=dialog]'), 0, 'no card form');
  assert.match(await active(), /topicInput/);
  await type('我的计划');
  await key('Enter');
  const body = () => p.evaluate(() => window.files['Canvas/Panel Cards/我的计划.md'].body.split('---\n\n')[1]);
  assert.equal(await count(edit), 1);
  assert.match(await active(), /cm-content/);
  await type('旅行计划');
  await key('Enter');
  await type('去哪里？');
  await wait(590);
  assert.equal((await doc()).nodes[0].file, 'Canvas/Panel Cards/我的计划.md');
  assert.equal(await body(), '旅行计划\n去哪里？');
  assert.match(await active(), /cm-content/);
  await p.setViewportSize({ width: 1140, height: 735 });
  await wait(120);
  assert.match(await active(), /cm-content/);
  await key('Escape');
  assert.equal(await count(edit), 0);
  assert.equal(await count('.node.selected'), 1);
  await key('Enter');
  assert.match(await active(), /cm-content/);
  await key('ControlOrMeta+a');
  await type('直接改写');
  await p.mouse.click(997, 151);
  await wait(520);
  assert.equal(await body(), '直接改写');
  assert.equal(await count(edit), 0);
  await key('ControlOrMeta+z');
  await wait(500);
  assert.equal((await doc()).nodes[0].file, 'Canvas/Panel Cards/我的计划.md');
  assert.equal(await body(), '旅行计划\n去哪里？');
};
cases.original = async ({ p, load, node, key, type, active, doc, count, edit, loc }) => {
  await load();
  await node(first).dblclick();
  assert.equal(await count(edit), 1);
  assert.match(await active(), /cm-content/);
  assert.match(await node(first).locator('.nhead').innerText(), /旅行/);
  assert.match(await loc(edit).innerText(), /第一步/);
  await key('Escape');
  assert.equal(await p.evaluate(() => window.writes), 0);
  await node(first).dblclick();
  await key('ControlOrMeta+a');
  await type('**新的内容**');
  await key('Enter');
  await type('- [ ] 安排时间');
  await node(second).dblclick();
  assert.equal(await count('[data-id="' + second + '"] .cm-content'), 1);
  await key('Escape');
  await wait(600);
  const d = await doc();
  assert.equal(d.nodes[0].text, '# 旅行\n\n**新的内容**\n- [ ] 安排时间');
  assert.deepEqual(d.nodes[0].extra, []);
  assert.equal(await count('.node strong'), 1);
  assert.equal(await count('.node [data-task]'), 1);
  await node(first).dblclick();
  await p.evaluate(() => window.flush());
  await wait(60);
  await p.evaluate(() => {
    window.disk.nodes[0].text = '隐藏时写入';
    window.writes++;
    window.reopen();
  });
  await wait(190);
  assert.match(await node(first).innerText(), /隐藏时写入/);
};
cases.selection = async ({ p, load, drag, loc, node, count, key, point, doc }) => {
  await load();
  const orig = await node(first).boundingBox();
  await drag([orig.x - 20, orig.y - 50], [orig.x + orig.width + 20, orig.y + 50]);
  assert.equal(await count('.node.selected'), 1);
  assert.deepEqual(await node(first).boundingBox(), orig);
  await p.keyboard.down('Alt');
  const start = await point(node(first));
  await drag(start, [start[0] + 60, start[1] + 160]);
  await p.keyboard.up('Alt');
  assert.equal(await count('.node'), 3);
  await key('ControlOrMeta+z');
  assert.equal(await count('.node'), 2);
  await p.keyboard.down('Space');
  await drag([565, 181], [584, 248]);
  await p.keyboard.up('Space');
  assert.ok(Math.abs((await node(first).boundingBox()).y - orig.y - 67) < 2);
  await p.mouse.move(780, 193);
  const z = await loc('.percent').innerText();
  await p.mouse.wheel(0, 120);
  await wait(90);
  assert.equal(await loc('.percent').innerText(), z);
  assert.ok((await node(first).boundingBox()).y < orig.y);
};
cases.edge = async ({ p, load, loc, count, doc, key, type }) => {
  await load();
  const target = loc('.wire text');
  await target.dblclick();
  assert.equal(await count('[role=dialog]'), 0);
  assert.equal(await count('#stage input'), 1);
  await key('ControlOrMeta+a');
  await type('延伸');
  await key('Escape');
  await wait(590);
  assert.equal((await doc()).edges[0].label, '延伸');
};
cases.precise = async ({ p, load, node, loc, drag, point, doc, key, count, act }) => {
  await load();
  await node(first).locator('.topicTitle').click();
  const a = await node(first).boundingBox();
  assert.equal(await count('[data-id="' + first + '"] [data-handle]'), 8);
  const grip = await point(loc('[data-id="' + first + '"] [data-handle=nw]'));
  await p.keyboard.down('Shift');
  await drag(grip, [grip[0] - 35, grip[1] - 12]);
  await p.keyboard.up('Shift');
  const resized = await node(first).boundingBox();
  assert.ok(resized.width > a.width);
  assert.ok(Math.abs(resized.width / resized.height - a.width / a.height) < 0.01);
  const start = await point(node(first));
  await p.keyboard.down('Shift');
  await drag(start, [start[0] + 12, start[1] + 64]);
  await p.keyboard.up('Shift');
  const moved = await node(first).boundingBox();
  assert.ok(Math.abs(moved.x - resized.x) < 1);
  assert.ok(moved.y > resized.y + 50);
  await node(second).click({ modifiers: ['Shift'] });
  assert.equal(await count('.node.selected'), 2);
  await act('arrange');
  await loc('[data-act=arrangeTo][data-val=top]').click();
  await wait(480);
  const d = await doc();
  assert.equal(d.nodes[0].y, d.nodes[1].y);
  await key('ControlOrMeta+d');
  assert.equal(await count('.node'), 4);
  assert.equal(await count('.wire'), 2);
  await key('ControlOrMeta+z');
  assert.equal(await count('.node'), 2);
};
cases.connections = async ({ p, load, node, loc, drag, point, doc, key, count, type, act, active }) => {
  await load();
  const src = loc('[data-id="' + first + '"] .port.bottom');
  await node(first).hover();
  await drag(await point(src), [612, 587]);
  assert.match(await active(), /topicInput/);
  await key('Enter');
  assert.match(await active(), /cm-content/);
  await type('第三张');
  await key('Escape');
  await wait(500);
  const third = (await doc()).nodes.at(-1).id;
  assert.equal(await count('.wire'), 2);
  await loc('.wire text').click();
  const end = loc('[data-wire="' + wire + '"] [data-end=b]');
  assert.equal((await count('[data-end=b]')) >= 1, true);
  await drag(await point(end), await point(node(third)));
  await wait(540);
  assert.equal((await doc()).edges[0].toNode, third);
  await key('ControlOrMeta+z');
  await wait(510);
  assert.equal((await doc()).edges[0].toNode, second);
};
cases.protect = async ({ p, load, node, loc, act, key, type, edit, active, doc, count }) => {
  await load();
  await node(first).dblclick();
  await loc(edit).dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  assert.match(await active(), /cm-content/);
  await key('ControlOrMeta+a');
  await p.keyboard.type('gshlv n');
  await act('add');
  assert.match(await active(), /topicInput/);
  await key('Enter');
  assert.equal(await count(edit), 1);
  assert.match(await active(), /cm-content/);
  await type('第二步');
  await key('Escape');
  await wait(600);
  const d = await doc();
  assert.equal(d.nodes[0].text, '# 旅行\n\ngshlv n');
  assert.ok(d.nodes.at(-1).file.endsWith('.md'));
  assert.equal(
    await p.evaluate(() => window.files[window.disk.nodes.at(-1).file].body.endsWith('第二步')),
    true
  );
  assert.equal(d.nodes.length, 3);
  await act('more');
  await act('lock');
  await node(first).dblclick();
  await p.mouse.dblclick(363, 124);
  assert.equal(await count(edit), 0);
  assert.equal(await count('.node'), 3);
};
cases.group = async ({ load, loc, node, act, key, type, doc, count }) => {
  await load();
  await node(first).locator('.topicTitle').click();
  await key('ControlOrMeta+a');
  await key('g');
  const t = loc('.groupTitle');
  await t.dblclick();
  assert.equal(await count('.groupTitle input'), 1);
  await type('第一组');
  await key('Enter');
  await wait(480);
  assert.equal((await doc()).nodes[0].label, '第一组');
};

cases.merge = async ({ load, p, node, key, type, loc, doc, edit }) => {
  await load();
  await p.evaluate(() => (window.mergeNext = true));
  await node(first).dblclick();
  await key('ControlOrMeta+a');
  await type('第一张写入');
  await node(second).dblclick();
  await wait(530);
  assert.match(await loc(edit).innerText(), /外部先改/);
  await key('ControlOrMeta+End');
  await type('接着写');
  await key('Escape');
  await wait(500);
  assert.match((await doc()).nodes[1].text, /外部先改/);
};
cases.ime = async ({ load, p, node, loc, doc, key, type }) => {
  await load();
  await loc('.wire text').dblclick();
  const label = loc('.edgeInput');
  await label.dispatchEvent('compositionstart', { bubbles: true });
  await label.fill('nihao');
  await wait(540);
  assert.equal((await doc()).edges[0].label, '然后');
  await label.fill('你好');
  await label.dispatchEvent('compositionend', { bubbles: true, data: '你好' });
  await wait(530);
  assert.equal((await doc()).edges[0].label, '你好');
  await key('Escape');
  await node(first).dblclick();
  await key('ControlOrMeta+a');
  await type('---\n内容\n---\n新的内容');
  await key('Escape');
  await node(first).dblclick();
  assert.match(await loc('.node .cm-content').innerText(), /---/);
};
cases.retry = async ({ p, load, node, key, type, doc }) => {
  await load();
  await p.evaluate(() => (window.failNext = true));
  await node(first).dblclick();
  await key('ControlOrMeta+a');
  await type('重试');
  await key('Escape');
  await wait(1700);
  assert.equal((await doc()).nodes[0].text, '# 旅行\n\n重试');
};
cases.clip = async ({ p, load, node, key, doc, count }) => {
  await load();
  await node(first).locator('.topicTitle').click();
  await key('ControlOrMeta+a');
  await p.evaluate(() => {
    const stage = document.querySelector('#panels').shadowRoot.querySelector('#stage'),
      data = new DataTransfer();
    for (const type of ['copy', 'paste'])
      stage.dispatchEvent(new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await wait(500);
  assert.equal((await doc()).nodes.length, 4);
  assert.equal((await doc()).edges.length, 2);
  await key('ControlOrMeta+z');
  assert.equal(await count('.node'), 2);
};
cases.dock = async ({ p, load, act, key, type, loc, point, drag, active, count }) => {
  await load();
  await drag(await point(loc('.dock [data-act=add]')), [647, 195]);
  assert.match(await active(), /topicInput/);
  await key('Enter');
  assert.match(await active(), /cm-content/);
  assert.equal(await count('.node'), 3);
  const box = await loc('.node.editing').boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - 647) < 3);
  await type('拖入一张卡');
  await key('Escape');
};

cases.capture = async ({ load, p, node, point, doc }) => {
  await load();
  const a = await point(node(first));
  await p.mouse.move(...a);
  await p.mouse.down();
  await p.mouse.move(a[0] + 30, a[1] + 30);
  const captured = await p.evaluate(() => {
    const root = document.getElementById('panels').shadowRoot;
    return [...root.querySelectorAll('*')].some((el) => el.hasPointerCapture(1));
  });
  await p.mouse.move(105, 172);
  await p.mouse.up();
  assert.equal(captured, true);
  const b = await node(first).boundingBox();
  await p.mouse.move(670, 222);
  assert.deepEqual(await node(first).boundingBox(), b);
};
cases.bodyKeys = async ({ load, p, count }) => {
  await load();
  assert.equal(
    await p.evaluate(() => {
      document.activeElement?.blur();
      return document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', metaKey: true, cancelable: true, bubbles: true })
      );
    }),
    true
  );
};
cases.twoEdges = async ({ load, p, loc, key, type, count }) => {
  const d = structuredClone(sample);
  d.nodes.push({ ...d.nodes[1], id: '1000000000000003', y: 350 });
  d.edges.push({ ...d.edges[0], id: '2000000000000002', toNode: d.nodes[2].id, label: '换线' });
  await load(d);
  await loc('.wire text').dblclick();
  await type('第一条');
  await p.locator('.wire text').nth(1).click();
  assert.equal(await count('.wire.sel[data-wire="2000000000000002"]'), 1);
};
cases.imeMerge = async ({ load, p, node, loc, doc, type, key }) => {
  await load();
  await p.evaluate(() => (window.mergeNext = true));
  await node(first).dblclick();
  await key('ControlOrMeta+a');
  await type('以前的记录');
  await key('Escape');
  await loc('.wire text').dblclick();
  const label = loc('.edgeInput');
  await label.dispatchEvent('compositionstart', { bubbles: true });
  await label.fill('nihao');
  await wait(480);
  await label.fill('你好');
  await label.dispatchEvent('compositionend', { bubbles: true, data: '你好' });
  await wait(680);
  assert.equal((await doc()).edges[0].label, '你好');
  assert.equal((await doc()).nodes[1].text, '外部先改');
};

const todo = structuredClone(sample);
todo.nodes[0].text =
  '# 去巴黎\n\n- [ ] book\n\t- [ ] transport周二去取票\n- [ ] 准备行李\n\t- [ ] 带雨衣\n\t- [ ] 带相机';
cases.tasks = async ({ p, load, node, loc, key, type, count, doc, edit }) => {
  await load(todo);
  assert.equal(await count('.node input[type=checkbox]'), 5);
  assert.doesNotMatch(await node(first).innerText(), /\[ \]/);
  await node(first).locator('input[type=checkbox]').nth(1).click();
  await wait(500);
  assert.equal((await doc()).nodes[0].text, todo.nodes[0].text.replace('[ ] trans', '[x] trans'));
  await key('ControlOrMeta+z');
  await wait(500);
  assert.equal((await doc()).nodes[0].text, todo.nodes[0].text);
  // Double-clicking the words edits; every line is drawn, also the one being typed on.
  await node(first).locator('.md-task span').first().dblclick();
  assert.equal(await count(edit + ' .cm-task'), 5);
  const box = await loc(edit + ' .cm-task').boundingBox();
  assert.ok(box.width > 10 && box.width < 20, 'checkbox is styled inside the canvas');
  await key('ControlOrMeta+ArrowDown');
  await key('ControlOrMeta+End');
  await key('End');
  await key('Enter');
  await type('**护照**');
  await key('Enter');
  await type('再来');
  assert.doesNotMatch(await loc(edit).innerText(), /\*\*|\[ \]/);
  await loc(edit + ' .cm-task').click();
  await key('Escape');
  await wait(500);
  assert.match((await doc()).nodes[0].text, /- \[x\] book/);
  assert.equal(await count('.node strong'), 1);
};
cases.when = async ({ p, load, node, loc, key, type, count, doc, edit }) => {
  await load();
  await node(first).dblclick();
  await key('ControlOrMeta+a');
  await p.keyboard.type('- [ ] 打印 @明天 15:00');
  await loc('.cm-tooltip-autocomplete li').waitFor();
  await wait(120);
  const menu = await loc('.cm-tooltip-autocomplete').evaluate((e) => {
    const r = e.getBoundingClientRect(),
      hit = e.getRootNode().elementFromPoint(r.x + r.width / 2, r.bottom - 4);
    return { seen: e.contains(hit), font: getComputedStyle(e.firstChild).fontFamily };
  });
  assert.ok(menu.seen, 'the menu is not cut off by the card');
  assert.doesNotMatch(menu.font, /mono/i);
  await key('Enter');
  await p.keyboard.type('带护照');
  assert.equal(await count(edit + ' .cm-when'), 1);
  await key('ControlOrMeta+t');
  await key('Escape');
  await wait(500);
  assert.match((await doc()).nodes[0].text, /- \[ \] 打印 @\d{4}-\d\d-\d\d 15:00 带护照 ?@\d{4}-\d\d-\d\d \d\d:\d\d/);
  assert.match(await loc('.node time').innerText(), /^明天 周. 15:00$/);
  assert.equal(await count('.node time'), 2);
};
cases.steady = async ({ p, load, node, loc, key, edit }) => {
  const d = structuredClone(sample);
  d.nodes[0].width = 460;
  d.nodes[0].height = 420;
  d.nodes[0].text = '# 去巴黎\n\n第一段\n\n## 小标题\n- [ ] 车票\n\t- [ ] 座位\n- 护照\n\n第二段\n\n- [ ] 收尾';
  await load(d);
  const words = ['第一段', '小标题', '车票', '座位', '护照', '第二段', '收尾'];
  const spots = () =>
    p.evaluate((words) => {
      const out = {}, R = document.querySelector('#panels').shadowRoot;
      const walk = document.createTreeWalker(R.querySelector('.node .nbody'), NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const w = words.find((w) => walk.currentNode.data.includes(w));
        if (!w) continue;
        const r = document.createRange();
        r.setStart(walk.currentNode, walk.currentNode.data.indexOf(w));
        r.setEnd(walk.currentNode, walk.currentNode.data.indexOf(w) + 1);
        const b = r.getBoundingClientRect();
        out[w] = [b.x, b.y];
      }
      return out;
    }, words);
  const drawn = await spots();
  await node(first).locator('.md-task span').first().click();
  await wait(80);
  const typed = await spots();
  for (const w of words)
    for (const i of [0, 1])
      assert.ok(Math.abs(drawn[w][i] - typed[w][i]) < 2.5, w + ' moved ' + JSON.stringify([drawn, typed]));
};
cases.chipClick = async ({ p, load, node, loc, key, doc }) => {
  const d = structuredClone(sample);
  d.nodes[0].text = '# 旅行\n\n甲 @2026-12-29 乙 @2026-12-30';
  await load(d);
  const body = await node(first).locator('.nbody').boundingBox();
  await p.mouse.click(body.x + 40, body.y + body.height - 6); // empty space under the text
  await p.keyboard.type('末');
  await key('Escape');
  const chip = await loc('.node time').boundingBox();
  await p.mouse.click(chip.x + chip.width - 3, chip.y + chip.height / 2);
  await p.keyboard.type('中');
  await key('Escape');
  await wait(500);
  assert.equal((await doc()).nodes[0].text, '# 旅行\n\n甲 @2026-12-29中 乙 @2026-12-30末');
};
cases.click = async ({ p, load, node, loc, key, type, count, doc, edit, drag, point, act }) => {
  await load(todo);
  // One click in the text types there; a drag from the same place still moves the card.
  const words = node(first).locator('.md-task span').first();
  const b = await words.boundingBox();
  await p.mouse.click(b.x + b.width - 1, b.y + b.height / 2);
  assert.equal(await count(edit), 1);
  await p.keyboard.type('!');
  // The toolbar stays while typing, and its buttons work on the first click.
  await act('color');
  const menu = await loc('.menu').boundingBox(),
    bar = await loc('#floating').boundingBox();
  assert.ok(menu.y + menu.height <= bar.y, 'the palette opens upwards, off the card');
  assert.equal(await count(edit), 0);
  await key('Escape');
  await wait(450);
  assert.match((await doc()).nodes[0].text, /- \[ \] book!\n/);
  const before = await node(first).boundingBox(),
    from = await point(words);
  await drag(from, [from[0] + 70, from[1] + 90]);
  assert.equal(await count(edit), 0);
  assert.ok((await node(first).boundingBox()).y > before.y + 50);
  // Shift-click picks, and the title bar selects without typing.
  await node(second).locator('.nbody').click({ modifiers: ['Shift'] });
  assert.equal(await count('.node.selected'), 2);
  assert.equal(await count(edit), 0);
  await node(second).locator('.topicTitle').click();
  assert.equal(await count(edit), 0);
  await key('Delete');
  assert.equal(await count('.node'), 1);
};
cases.focus = async ({ p, load, node, loc, key, type, count, act, doc, edit, point }) => {
  await load(todo);
  const before = await node(first).boundingBox(),
    zoom = await loc('.percent').innerText();
  const back = async () => {
    assert.equal(await count('#reader'), 0);
    assert.deepEqual(await node(first).boundingBox(), before);
    assert.equal(await loc('.percent').innerText(), zoom);
  };
  const sent = () => p.evaluate(() => window.sent.filter((m) => m.action === 'canvasFull').map((m) => m.full));
  await p.evaluate(() => {
    window.sent = [];
    const h = window.webkit.messageHandlers.note, post = h.postMessage;
    h.postMessage = (m) => (window.sent.push(m), post(m));
  });
  // The button on the card enlarges it; Esc leaves in one press.
  await node(first).hover();
  await node(first).locator('.cardFocus').click();
  const big = await node(first).boundingBox();
  assert.ok(big.width > before.width * 2 && big.height > before.height * 2);
  assert.equal(await count('.node'), 2, 'the card is moved, not copied');
  assert.equal(await count('#reader ' + edit), 1, 'ready to type');
  await key('Escape');
  await back();
  // Clicking beside it leaves too, and a double click there does not add a card.
  await key('Shift+Digit2');
  await p.mouse.dblclick(12, 400);
  await back();
  assert.equal(await count('.node'), 2);
  // F focuses, ⌘⇧F fills the screen, typing and ticking go on, one Esc restores everything.
  await key('f');
  await key('ControlOrMeta+Shift+f');
  await p.setViewportSize({ width: 1600, height: 950 });
  await wait(150);
  const full = await node(first).boundingBox();
  assert.ok(full.width > 1590 && full.height > 940);
  assert.equal(await count('#reader ' + edit), 1, 'still typing after the window grew');
  await type('读');
  await node(first).locator('input[type=checkbox]').first().click();
  // Clicking the title bar ends typing; canvas shortcuts stay off, and a click in the text types again.
  await node(first).locator('.nhead .picto').click();
  assert.equal(await count('#reader ' + edit), 0);
  await key('Backspace');
  await key('n');
  assert.equal(await count('.node'), 2, 'canvas shortcuts are off while reading');
  await node(first).locator('.md-task span').nth(1).click();
  assert.equal(await count('#reader ' + edit), 1);
  const size = () => loc('#reader .cm-content').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const normal = await size();
  await key('ControlOrMeta+=');
  assert.ok((await size()) > normal);
  await key('Escape');
  await p.setViewportSize({ width: 1260, height: 784 });
  await wait(150);
  await back();
  assert.deepEqual(await sent(), [true, false]);
  await wait(400);
  assert.match((await doc()).nodes[0].text, /- \[x\] book[^]*读/);
  // Hiding the panel gives the window back its size.
  await key('f');
  await loc('[data-act=focusFull]').click();
  assert.equal(await count('#reader ' + edit), 1);
  await p.evaluate(() => window.flush());
  assert.deepEqual(await sent(), [true, false, true, false]);
};

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    for (const [n, run] of Object.entries(cases))
      if (!process.argv[2] || process.argv.slice(2).includes(n)) await test(browser, n, run);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
