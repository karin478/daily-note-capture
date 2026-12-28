// Run after npm run build: node tests/canvas_workspace.cjs. No OS automation or live vault.
const { chromium } = require('playwright');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { pathToFileURL } = require('node:url');
const run = promisify(execFile);
const repo = process.env.PANEL_TEST_REPO || path.resolve(__dirname, '..');
const python = path.join(repo, '.venv/bin/python');
const fixtures = require('node:os').tmpdir();
fs.mkdirSync(fixtures, { recursive: true });
const root = fs.mkdtempSync(path.join(fixtures, '独立测试库 '));
const vault = path.join(root, '笔记 库');
const folder = 'Notes/Canvas',
  diary = 'Notes/Diary',
  home = folder + '/主题总览.canvas';
const config = path.join(root, 'config.json');
const json = (p, x) => fs.writeFileSync(p, JSON.stringify(x, null, 2), 'utf8');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const file = (r) => path.join(vault, r);
const mapPath = file(home);
for (const r of [folder, diary, '资料', '附件', '.obsidian']) fs.mkdirSync(file(r), { recursive: true });
json(config, {
  vault,
  canvas_folder: folder,
  folder: diary,
  week_folder: 'Notes/Weekly',
  month_folder: 'Notes/Monthly',
  year_folder: 'Notes/Yearly',
});
json(file('.obsidian/app.json'), { attachmentFolderPath: '附件' });
const day = new Date(),
  date = [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-');
const diaryFile = file(diary + '/' + date + '.md');
const excerpt = '在半山腰停下来看云。';
const journal = '第一段只留在日记。\n\n' + excerpt + '\n\n最后一段不要摘录。';
fs.writeFileSync(diaryFile, journal);
fs.writeFileSync(file('资料/旅行 资料.md'), '# 读书与旅行\n\n有两条路线可供参考。');
fs.writeFileSync(
  file('附件/样图.png'),
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  )
);
const child = folder + '/出去玩.canvas',
  deep = folder + '/徒步路线.canvas',
  standalone = folder + '/工作.canvas';
const nativeFile = (id, file, x = 0, y = 0) => ({ id, type: 'file', file, x, y, width: 326, height: 248 });
const files = folder + '/Panel Cards/';
fs.mkdirSync(file(files), { recursive: true });
const managed = (name, body, done = false) => {
  const p = files + name + '.md';
  fs.writeFileSync(file(p), '---\nstatus: ' + (done ? '已完成' : '未完成') + '\norigin: kept\n---\n\n' + body);
  return p;
};
const trip = managed('去巴黎', '留一天沿塞纳河散步。\n- [x] 确认车票\n- [ ] 预约博物馆');
json(file(standalone), { nodes: [], edges: [] });
json(file(deep), { nodes: [nativeFile('a', managed('海边散步', '沿着海岸线一直走。'))], edges: [] });
json(file(child), { nodes: [nativeFile('b', deep), nativeFile('c', trip, 430)], edges: [] });
const original = {
  metadata: { version: 'fixture', nested: [{ extra: [] }] },
  nodes: [
    {
      id: '6000000000000000',
      type: 'group',
      label: '旅行灵感',
      x: -40,
      y: -40,
      width: 780,
      height: 530,
      backgroundStyle: 'cover',
      color: '4',
    },
    {
      id: '1000000000000001',
      type: 'text',
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      text: '# 双向测试卡\n\n  在 Obsidian 写下的文字。  \n\n- [ ] 留下足迹\n',
      color: '6',
      arbitrary: { label: '插件属性' },
    },
    {
      id: '2000000000000002',
      type: 'file',
      x: 400,
      y: 0,
      width: 300,
      height: 200,
      file: '资料/旅行 资料.md',
      custom: [],
    },
    { id: '3000000000000003', type: 'file', x: 0, y: 265, width: 300, height: 190, file: '附件/样图.png' },
    {
      id: '4000000000000004',
      type: 'link',
      x: 400,
      y: 265,
      width: 300,
      height: 190,
      url: 'https://example.com/search?id=1',
    },
  ],
  edges: [
    {
      id: '5000000000000005',
      fromNode: '1000000000000001',
      toNode: '2000000000000002',
      fromSide: 'right',
      toSide: 'left',
      label: '延伸',
      customEdgeStyle: { width: 3 },
    },
  ],
};
original.nodes = [
  {
    ...original.nodes[1],
    x: -418,
    y: 0,
    width: 326,
    height: 230,
    text: '# 思考\n\n离开熟悉的环境，会更容易想清楚问题吗？',
  },
  nativeFile('france', trip, 0, 70),
  nativeFile('board', child, 418, 0),
  nativeFile('done', managed('看书', '试着只带一本书。', true), 418, 336),
  nativeFile('play', managed('游戏计划', '每天一小时，通关后写下感受。'), -418, 336),
];
original.edges = [
  ['1000000000000001', 'france'],
  ['france', 'board'],
  ['france', 'done'],
  ['play', 'france'],
].map(([fromNode, toNode], i) => ({ id: 'edge' + i, fromNode, toNode, fromSide: 'right', toSide: 'left' }));
json(mapPath, original);
const emptyStart = process.argv.includes('--first-edit');
if (emptyStart) fs.renameSync(mapPath, path.join(root, 'initial-overview.json'));
let n = 0;
const pyCode = [
  'import sys, settings, capture, pathlib, io',
  's = settings.load(sys.argv[1],sys.argv[1]+".not-found")',
  'assert s.vault == pathlib.Path(sys.argv[2])',
  'sys.stdin=io.StringIO(pathlib.Path(sys.argv[3]).read_text(encoding="utf-8"))',
  'capture.run(s,sys.argv[4:])',
].join('\n');
async function backend(m) {
  const req = path.join(root, 'request-' + ++n + '.json'),
    res = path.join(root, 'response-' + n + '.json');
  let args,
    input = '';
  if (m.action === 'canvas') {
    args = ['--canvas', req, res];
    input = m.payload;
    assert.equal(typeof input, 'string');
  } else if (m.action === 'load') args = ['--get', m.date];
  else if (m.action === 'save') {
    args = ['--set', m.date];
    input = JSON.stringify({ base: m.base, body: m.body });
  } else if (m.action === 'canvasAttach') {
    args = ['--attach', m.name || '', m.ext || 'png'];
    input = m.data;
  } else throw Error('unexpected message ' + m.action);
  fs.writeFileSync(req, input);
  const { stdout } = await run(python, ['-c', pyCode, config, vault, req, ...args], {
    cwd: repo,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 20000,
  });
  return m.action === 'canvas' ? read(res) : JSON.parse(stdout);
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, label, ms = 11000) {
  const end = Date.now() + ms;
  do {
    if (await test()) return;
    await delay(100);
  } while (Date.now() < end);
  throw Error('Timed out waiting for ' + label);
}
function preserve(doc, baseline) {
  assert.deepEqual(doc.metadata, baseline.metadata);
  for (const prev of baseline.nodes)
    assert.deepEqual(
      doc.nodes.find((x) => x.id === prev.id),
      prev,
      'lost original node data: ' + prev.id
    );
  for (const prev of baseline.edges)
    assert.deepEqual(
      doc.edges.find((x) => x.id === prev.id),
      prev,
      'lost edge metadata'
    );
}
(async () => {
  console.log('Isolated fixture', root);
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--no-first-run'] });
  const p = await browser.newPage({ viewport: { width: 560, height: 680 }, colorScheme: 'dark' });
  const frames = [],
    errors = [],
    messages = [];
  let held,
    release,
    loseReply = false,
    failJournal = false,
    moveOnWatch,
    holdJournal,
    releaseJournal;
  const hold = () =>
    new Promise((resolve) => {
      held = resolve;
    });
  const q = (s) => p.locator(s).first(),
    click = (s) => q(s).click(),
    act = (s) => click('[data-act="' + s + '"]:visible');
  const shot = async (name) => {
    await delay(160);
    await p.screenshot({
      path: path.join(process.env.PANEL_SCREENSHOTS || root, 'workspace-' + name + '.png'),
    });
  };
  p.setDefaultTimeout(7000);
  p.on('pageerror', (e) => {
    console.error('page error:', e);
    errors.push(e.message);
  });
  p.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log('browser', m.type(), m.text());
  });
  try {
    await p.exposeFunction('__nativePost', async (m) => {
      const a = m.action;
      if (a === 'canvasFrame') {
        frames.push(m.wide);
        await p.setViewportSize(m.wide ? { width: 1160, height: 790 } : { width: 560, height: 680 });
        return;
      }
      if (!['load', 'save', 'canvas', 'canvasAttach'].includes(a)) return;
      const op = a === 'canvas' ? JSON.parse(m.payload).op : a;
      messages.push(op);
      let data;
      let cb = a === 'load' ? 'loadNote' : a === 'save' ? 'saved' : 'canvasReply';
      try {
        if (op === 'read' && moveOnWatch) {
          const observed = JSON.parse(m.payload);
          if (observed.path === standalone && observed.version) {
            fs.renameSync(file(standalone), file(moveOnWatch));
            moveOnWatch = null;
          }
        }
        data = await backend(m);
        if (a === 'load' && failJournal) {
          cb = 'loadFailed';
          data = '临时读取失败';
          failJournal = false;
        }
        if (a === 'load' && holdJournal) {
          const call = holdJournal;
          holdJournal = null;
          await new Promise((resolve) => {
            releaseJournal = resolve;
            call();
          });
        }
        if (data.error) throw Error(data.error);
        if (op === 'noteCreate' && held) {
          const next = held;
          held = null;
          await new Promise((resolve) => {
            release = resolve;
            next();
          });
        }
        if (op === 'noteCreate' && loseReply) {
          loseReply = false;
          data = { error: '请求超时' };
        }

        if (!data.unchanged) console.log('bridge', op, data.path || data.date || '');
      } catch (e) {
        if (a === 'save' && e.code === 3) {
          cb = 'conflict';
          data = JSON.parse(e.stdout);
        } else {
          console.error('bridge failed:', op, e);
          errors.push(e.message);
          if (cb === 'canvasReply') data = { error: e.message };
          else {
            cb = a === 'save' ? 'saveFailed' : 'loadFailed';
            data = e.message;
          }
        }
      }
      if (!p.isClosed())
        await p.evaluate(
          ({ cb, id, data }) => {
            if (cb === 'canvasReply') window.canvasReply(id, data);
            else window[cb](data);
          },
          { cb, id: m.id, data }
        );
    });
    await p.addInitScript(() => {
      window.webkit = {
        messageHandlers: {
          note: {
            postMessage: (m) => {
              void window.__nativePost(m);
            },
          },
        },
      };
    });
    await p.goto(pathToFileURL(path.join(repo, 'popup/index.html')).href);
    await p.evaluate(
      (idx) => {
        window.setIndex(idx);
        window.reopen();
        window.focusEditor();
      },
      {
        notes: [{ name: '旅行 资料', folder: '资料' }],
        files: { '旅行 资料.md': file('资料/旅行 资料.md'), '样图.png': file('附件/样图.png') },
        tags: [],
        vault,
        vaultName: path.basename(vault),
        mapKinds: ['canvas'],
      }
    );
    await p.waitForFunction((txt) => window.__view.state.doc.toString() === txt, journal);
    assert.match(await q('#canvasMode').getAttribute('title'), /自由画布/);
    await shot('note');
    await click('#canvasMode');
    await q(emptyStart ? '.blankBoard' : '[data-id="1000000000000001"]').waitFor({ state: 'visible' });
    await until(() => frames.includes(true), 'wide canvas frame');
    const key = (k) => p.keyboard.press(k),
      type = (s) => p.keyboard.insertText(s),
      count = (s) => p.locator(s).count();
    const ready = () => until(() => p.evaluate(() => window.panelCanReload()), 'clear save queue');
    const row = (path) => '.boardRow[data-key="' + path + '"]';
    const card = (name) => p.locator('.node').filter({ hasText: name }).first();
    const filter = (f) => click('[data-filter="' + f + '"]');
    const picked = () => p.locator('.node.selected').first();
    const backToBoard = () => click('.side [data-act=workspace]');
    const editTitle = async (name) => {
      const input = q('.topicInput');
      await input.waitFor({ state: 'visible' });
      await input.fill(name);
      await key('Enter');
    };
    const open = async (name) => {
      await click(row(name) + ' [data-board]');
      await ready();
    };
    const title = () => q('header .title').innerText();
    const readMD = (name) => fs.readFileSync(file(files + name + '.md'), 'utf8');
    const status = (name) => card(name).locator('[data-act=toggleCard]');
    const setWindow = async (width, height) => {
      await p.setViewportSize({ width, height });
      await delay(200);
    };
    if (emptyStart) {
      assert.ok(!fs.existsSync(mapPath), 'opening the virtual overview is read-only');
      await act('add');
      await q('.topicInput').waitFor({ state: 'visible' });
      // Simulate another app creating the default filename just before the first save.
      json(mapPath, original);
      await editTitle('第一张卡片');
      await type('第一个想法');
      await key('Escape');
      await ready();
      const second = folder + '/主题总览 2.canvas';
      assert.deepEqual(read(mapPath), original);
      assert.equal(read(file(second)).nodes.length, 1);
      assert.equal(await title(), '主题总览 2');
      assert.equal(await count('.boardRow.active' + '[data-key="' + second + '"]'), 1);
      assert.equal(await count(row('home')), 1);
      assert.equal(await count('.node'), 1);
      assert.match(readMD('第一张卡片'), /第一个想法/);
      console.log('PASS external creation during first edit keeps both boards separate and displays the actual filename');
      await filter('todo');
      await card('第一张卡片').locator('.discuss').click();
      await q('#reply').fill('未发送的第一段讨论');
      await act('closeInspect');
      fs.renameSync(mapPath, file(folder + '/总览备份.canvas'));
      await q(row(second)).hover();
      await click(row(second) + ' [data-act=boardOptions]');
      await act('renameBoard');
      await editTitle('主题总览');
      await until(() => title().then((t) => t === '主题总览'), 'restored canonical name');
      assert.equal(await count('.boardRow.active[data-key=home]'), 1);
      assert.equal(await q('[data-filter=todo]').getAttribute('aria-pressed'), 'true');
      await card('第一张卡片').locator('.discuss').click();
      assert.equal(await q('#reply').inputValue(), '未发送的第一段讨论');
      await act('send');
      await ready();
      assert.match(readMD('第一张卡片'), /未发送的第一段讨论/);
      assert.deepEqual(read(file(folder + '/总览备份.canvas')), original);
      assert.deepEqual(errors, []);
      console.log('PASS first-edit rename and re-key preserve filter and unsent discussion');
      return;
    }
    if (process.argv.includes('--roundtrip')) {
      const rename = async (id, name) => {
        await q(row(id)).hover();
        await click(row(id) + ' [data-act=boardOptions]');
        await act('renameBoard');
        await editTitle(name);
        await ready();
      };
      const resume = async () => {
        const previous = messages.filter((m) => m === 'list').length;
        await p.evaluate(() => window.reopen());
        await until(() => messages.filter((m) => m === 'list').length > previous, 'catalog refresh');
        await delay(380);
        await ready();
      };
      await click(row('home') + ' [data-act=toggleBoard]');
      await ready();
      await rename('home', '临时总览');
      await rename(folder + '/临时总览.canvas', '主题总览');
      await resume();
      assert.equal(await count('.node'), original.nodes.length, 'reopening a renamed overview must keep all cards');
      assert.equal(await count('.boardRow'), 4);
      assert.equal(await count('.done ' + row('home')), 1);
      await act('add');
      await editTitle('改名后新增');
      await type('保留原始画布');
      await key('Escape');
      await ready();
      preserve(read(mapPath), original);
      assert.equal(read(mapPath).nodes.length, original.nodes.length + 1);
      console.log('PASS home rename back, active catalog refresh and edit preserve every original node and edge');
      await card('出去玩').locator('.nbody').dblclick();
      await ready();
      await card('徒步路线').locator('.nbody').dblclick();
      await ready();
      assert.equal(await count('.parentCrumb button'), 2);
      await p.evaluate(({ path, date, vault }) => window.mapCreated({ path, date, vault }), {
        path: standalone, date, vault: path.basename(vault),
      });
      await until(() => title().then((t) => t === '工作'), 'explicit navigation');
      await ready();
      assert.equal(await count('.parentCrumb'), 0);
      console.log('PASS explicit open clears unrelated ancestor path');
      for (const mode of ['week', 'month', 'year', 'day']) {
        await open(standalone);
        await click('[data-period="' + mode + '"]');
        await until(() => p.evaluate(() => !window.__view.state.readOnly), 'period load ' + mode);
        await p.evaluate(() => window.__view.contentDOM.blur());
        const before = await q('.journalPage .journalNav').innerText();
        const replacement = folder + '/' + mode + '.canvas';
        if (mode === 'week') moveOnWatch = replacement;
        else fs.renameSync(file(standalone), file(replacement));
        await resume();
        await until(() => count(row(replacement)).then((n) => n === 1), 'followed externally moved board');
        await ready();
        assert.ok(!moveOnWatch);
        assert.equal(await q('.journalPage').isVisible(), true);
        assert.equal(await q('.journalPage .journalNav').innerText(), before);
        await backToBoard();
        assert.match(await title(), new RegExp('主题总览|' + mode));
        fs.renameSync(file(replacement), file(standalone));
        await resume();
      }
      assert.deepEqual(errors, []);
      console.log('PASS all four open journals survive an external move of the underlying board');
      return;
    }
    if (process.argv.includes('--continuity')) {
      const counts = async (name) => (await card(name).locator('.childCount').allTextContents()).join('');
      // A child may be edited directly in Obsidian while its parent remains open.
      const childDoc = read(file(child));
      assert.match(await counts('出去玩'), /1 个主题.*1 个子画布/);
      const extra = nativeFile('new-remote', managed('新看的书', '只应该在子画布里读到'), 430, 300);
      childDoc.nodes.push(extra);
      json(file(child), childDoc);
      await until(() => counts('出去玩').then((v) => /2 个主题.*1 个子画布/.test(v)), 'updated child count', 12500);
      assert.doesNotMatch(await q('.topicNav').innerText(), /新看的书|去巴黎/);
      assert.equal(await count('.node'), 5);
      assert.deepEqual(read(mapPath), original);
      console.log('PASS external child edit refreshes the parent preview without exposing Topic names');

      await open(standalone);
      await act('attachBoard');
      await click('[data-act=ref][data-val="' + child + '"]');
      await ready();
      await until(() => counts('出去玩').then((v) => /2 个主题.*1 个子画布/.test(v)), 'new reference preview', 3800);
      await status('出去玩').click();
      await ready();
      assert.equal(await count('.topicNav .done ' + row(child)), 1);
      await card('出去玩').locator('.nbody').dblclick();
      await ready();
      assert.equal(await count('.node'), 3);
      await card('徒步路线').locator('.nbody').dblclick();
      await ready();
      await act('plus');
      const camera = await q('#world').evaluate((e) => e.style.transform);
      await click('[data-period="month"]');
      await backToBoard();
      assert.equal(await title(), '徒步路线');
      assert.equal(await q('#world').evaluate((e) => e.style.transform), camera);
      await act('home');
      await ready();
      assert.equal(await title(), '出去玩');
      await act('home');
      await ready();
      assert.equal(await title(), '工作');
      assert.equal(await status('出去玩').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors, []);
      console.log('PASS attached board, parent path, camera, journal and state across three levels');
      return;
    }
    if (process.argv.includes('--recovery')) {
      const sourcePath = '资料/旅行 资料.md';
      const returnToCanvas = async () => {
        await act('exit');
        await q('#canvasMode').waitFor({ state: 'visible' });
        await click('#canvasMode');
        await q('.topicNav .boardRow').waitFor({ state: 'visible' });
        await ready();
      };
      const boardName = '画布新名称',
        renamed = folder + '/' + boardName + '.canvas';
      const previous = read(file(standalone));
      previous.nodes.push(nativeFile('ext', sourcePath));
      json(file(standalone), previous);
      await open(standalone);
      await card('旅行 资料').locator('.nbody').dblclick();
      await q('.node .cm-content').waitFor({ state: 'visible' });
      await key('Escape');
      await ready();
      await status('旅行 资料').click();
      await ready();
      assert.equal(read(file(standalone)).nodes[0].panelDone, true);
      await card('旅行 资料').locator('.topicTitle').click();
      await key('Backspace');
      await ready();
      assert.equal(read(file(standalone)).nodes.length, 0);
      const start = messages.length;
      await key('ControlOrMeta+z');
      await card('旅行 资料').locator('.nbody').dblclick();
      await key('ControlOrMeta+a');
      await type('恢复引用后立即编辑');
      await key('Escape');
      await ready();
      assert.equal(fs.readFileSync(file(sourcePath), 'utf8'), '恢复引用后立即编辑');
      const actions = messages.slice(start).filter((a) => a === 'save' || a === 'linkedSave');
      assert.equal(actions[0], 'save');
      assert.ok(actions.includes('linkedSave'));
      console.log('PASS linked note restore-before-save');
      await card('旅行 资料').locator('.discuss').click();
      await q('#reply').fill('讨论还没写完');
      await act('closeInspect');
      await q(row(standalone)).hover();
      await click(row(standalone) + ' [data-act=boardOptions]');
      await act('renameBoard');
      await editTitle(boardName);
      await until(() => title().then((t) => t === boardName), 'renamed active board');
      await card('旅行 资料').locator('.discuss').click();
      assert.equal(await q('#reply').inputValue(), '讨论还没写完');
      await act('send');
      await ready();
      await act('closeInspect');
      assert.match(fs.readFileSync(file(sourcePath), 'utf8'), /讨论还没写完/);
      console.log('PASS topic draft follows renamed board');
      fs.renameSync(file(renamed), file(folder + '/从外部改名.canvas'));
      await returnToCanvas();
      assert.equal(await count(row(renamed)), 0);
      assert.ok(await count(row(folder + '/从外部改名.canvas')));
      assert.match(await title(), /主题总览|从外部改名/);
      await open('home');
      fs.renameSync(file(home), file(folder + '/总览另存.canvas'));
      await returnToCanvas();
      assert.ok(await count(row(folder + '/总览另存.canvas')));
      assert.equal(fs.existsSync(file(home)), false);
      await open(folder + '/总览另存.canvas');
      assert.equal(await count('.node'), 5);
      console.log('PASS external board rename and relocated home recover without recreating old files');
      await setWindow(560, 720);
      await card('去巴黎').locator('.nbody').dblclick();
      assert.ok((await card('去巴黎').boundingBox()).width > 265, 'editor legible when zoomed out');
      await key('Escape');
      await ready();
      await setWindow(1160, 790);
      await q(row(folder + '/总览另存.canvas') + ' .boardItem span').dblclick();
      await editTitle('双击改名');
      await ready();
      assert.equal(await count(row(folder + '/双击改名.canvas')), 1);
      await q(row(child) + ' .boardItem span').dblclick();
      await editTitle('旅行手账');
      await ready();
      assert.equal(await count(row(folder + '/旅行手账.canvas')), 1);
      assert.equal(await title(), '旅行手账');
      console.log('PASS inline sidebar rename on both selected and other boards and legible editor');
      await key('s');
      await editTitle('便签标题');
      await type('短便签');
      await key('Escape');
      await ready();
      await open('home');
      await open(folder + '/旅行手账.canvas');
      assert.equal(await count('.node.sticky'), 1);
      assert.match(readMD('便签标题'), /%%panel:sticky%%/);
      console.log('PASS sticky style survives filename conversion');
      return;
    }
    await shot('start');
    assert.deepEqual(read(mapPath), original);
    assert.equal(await count('.modes'), 0);
    assert.equal(await count('.topicNav .boardRow'), 4);
    assert.doesNotMatch(await q('.topicNav').innerText(), /思考|去巴黎|看书|游戏计划/);
    assert.match(await q('.topicNav').innerText(), /出去玩/);
    assert.equal(await count('.node'), 5);
    assert.equal(await count('.node .nhead .topicTitle'), 5);
    assert.equal(await count('.wire'), 4);
    await until(() => count('.canvasPreview svg').then((x) => x > 0), 'geometry preview');
    await setWindow(1440, 900);
    await shot('main');
    await filter('done');
    assert.equal(await count('.node'), 1);
    assert.equal(await count('.wire'), 0);
    await filter('todo');
    assert.equal(await count('.node'), 4);
    assert.equal(await count('.wire'), 3);
    await filter('all');
    await status('去巴黎').click();
    await ready();
    assert.match(readMD('去巴黎'), /status: 已完成/);
    assert.match(readMD('去巴黎'), /- \[ \] 预约/);
    assert.equal(await count('.topicNav .done .boardRow'), 0);
    await click(row(child) + ' [data-act=toggleBoard]');
    await ready();
    assert.equal(await count('.topicNav .done .boardRow'), 1);
    assert.match(await status('出去玩').innerText(), /已完成/);
    await open(child);
    assert.equal(await count('.node'), 2);
    assert.match(await title(), /出去玩/);
    assert.match(await status('去巴黎').innerText(), /已完成/);
    await status('去巴黎').click();
    await ready();
    assert.match(readMD('去巴黎'), /status: 未完成/);
    assert.equal(await count('.topicNav .done .boardRow'), 1);
    await card('徒步路线').locator('.nbody').dblclick();
    await ready();
    assert.match(await title(), /徒步路线/);
    await shot('deep');
    console.log('PASS board-only sidebar, files, independent status, preview and nesting');
    const transform = () => q('#world').evaluate((w) => w.style.transform);
    await act('plus');
    const originalView = await transform();
    await click('.node .topicTitle');
    for (const [mode, name] of Object.entries({ day: '日记', week: '周记', month: '月记', year: '年记' })) {
      await click('[data-period="' + mode + '"]');
      assert.equal(await q('#stage').isVisible(), false);
      assert.equal(await q('.journalPage').isVisible(), true);
      assert.ok((await q('#editor').boundingBox()).width > 450);
      assert.ok((await q('.journalPage').innerText()).includes(name));
      await until(() => p.evaluate(() => !window.__view.state.readOnly), 'journal loaded');
      if (mode === 'day') {
        // A clipboard event from the slotted journal must not reach the board.
        const intercepted = await q('.journalPage').evaluate((el) => {
          const clip = new DataTransfer();
          const ev = new ClipboardEvent('cut', {
            cancelable: true,
            bubbles: true,
            composed: true,
            clipboardData: clip,
          });
          el.dispatchEvent(ev);
          return ev.defaultPrevented;
        });
        assert.equal(intercepted, false);
        assert.equal(await count('.node'), 1);
        await p.evaluate(() => {
          const view = window.__view;
          view.dispatch({ changes: { from: view.state.doc.length, insert: '\\n临时日记编辑' } });
        });
      }
      if (mode === 'week') {
        await until(
          () => fs.readFileSync(diaryFile, 'utf8').includes('临时日记编辑'),
          'daily edit persisted independently'
        );
        await shot('week');
      }
    }
    const block = new Promise((resolve) => {
      holdJournal = resolve;
    });
    await click('[data-period="week"]');
    await block;
    assert.equal(await q('#editor').isVisible(), false);
    await p.evaluate((day) => window.loadNote({ date: day, body: '迟到的年记' }), String(day.getFullYear()));
    assert.ok(await p.evaluate(() => window.__view.state.readOnly));
    assert.equal(await q('#editor').isVisible(), false);
    releaseJournal();
    await q('#editor').waitFor({ state: 'visible' });
    assert.doesNotMatch(await q('#editor').innerText(), /迟到的年记/);
    failJournal = true;
    await click('[data-period="month"]');
    await q('.journalPage [data-act=retryJournal]').waitFor({ state: 'visible' });
    assert.equal(await q('#editor').isVisible(), false);
    assert.equal(await q('.journalPage [data-act=extract]').isEnabled(), false);
    await act('retryJournal');
    await q('#editor').waitFor({ state: 'visible' });
    assert.ok(await q('.journalPage [data-act=extract]').isEnabled());
    await backToBoard();
    assert.equal(await transform(), originalView);
    assert.match(await title(), /徒步路线/);
    await act('home');
    await ready();
    assert.match(await title(), /出去玩/);
    await click(row('home') + ' [data-board]');
    await ready();
    await status('出去玩').click();
    await ready();
    assert.equal(await count('.topicNav .done .boardRow'), 0);
    console.log('PASS full-size period editor and camera restoration');
    await card('去巴黎').locator('.topicTitle').dblclick();
    await editTitle('巴黎散步');
    await until(() => fs.existsSync(file(files + '巴黎散步.md')), 'file renamed');
    await ready();
    assert.equal(read(file(child)).nodes[1].file, files + '巴黎散步.md');
    assert.equal(read(mapPath).nodes[1].file, files + '巴黎散步.md');
    await card('巴黎散步').locator('.nbody').dblclick();
    assert.ok(await card('巴黎散步').locator('.nhead').isVisible());
    await key('ControlOrMeta+a');
    await type('第一天去书店。\n- [ ] 带一本书');
    await key('Escape');
    await ready();
    assert.match(readMD('巴黎散步'), /origin: kept/);
    assert.match(readMD('巴黎散步'), /第一天去书店/);
    const md = readMD('巴黎散步')
      .replace('第一天去书店', 'Obsidian 改了正文')
      .replace('status: 未完成', 'status: 已完成');
    fs.writeFileSync(file(files + '巴黎散步.md'), md);
    await until(
      () =>
        card('巴黎散步')
          .innerText()
          .then((s) => s.includes('Obsidian 改了正文')),
      'external sync'
    );
    assert.match(await status('巴黎散步').innerText(), /已完成/);
    await card('思考').locator('.nbody').dblclick();
    await key('ControlOrMeta+a');
    await type('旧卡原地改');
    await key('Escape');
    await ready();
    assert.equal(read(mapPath).nodes[0].text, '# 思考\n\n旧卡原地改');
    await card('思考').locator('.topicTitle').dblclick();
    await editTitle('思考笔记');
    await ready();
    assert.match(readMD('思考笔记'), /旧卡原地改/);
    assert.equal(read(mapPath).nodes[0].file, files + '思考笔记.md');
    console.log('PASS title and body split, rename propagation, legacy text and external updates');
    await open(standalone);
    await p.mouse.dblclick(705, 235);
    await editTitle('新日程');
    await type('快速输入正文');
    await shot('entry');
    await key('Escape');
    await ready();
    assert.match(readMD('新日程'), /快速输入正文/);
    const parent = read(file(standalone));
    assert.equal(parent.nodes.length, 1);
    assert.equal(parent.nodes[0].type, 'file');
    assert.equal(parent.nodes[0].file, files + '新日程.md');
    assert.equal(await count('.topicNav .boardRow'), 4);
    await act('add');
    await editTitle('新日程');
    await type('重复标题自动编号');
    await key('Escape');
    await ready();
    assert.match(readMD('新日程 2'), /重复标题自动编号/);
    await card('新日程 2').locator('.nbody').dblclick();
    await type('x');
    await status('新日程 2').click();
    await ready();
    assert.match(readMD('新日程 2'), /status: 已完成/);
    await click(row(standalone) + ' [data-act=toggleBoard]');
    await ready();
    await key('ControlOrMeta+z');
    await ready();
    assert.equal(await q(row(standalone) + ' .boardCheck').getAttribute('aria-pressed'), 'true');
    await click(row(standalone) + ' [data-act=toggleBoard]');
    await ready();
    assert.equal(await q(row(standalone) + ' .boardCheck').getAttribute('aria-pressed'), 'false');
    for (const timing of ['before', 'after']) {
      const created = hold();
      await act('add');
      await editTitle('临时文件' + timing);
      await type('保存中的内容');
      await key('Escape');
      await created;
      await card('临时文件' + timing)
        .locator('.topicTitle')
        .dblclick();
      if (timing === 'after') {
        release();
        await delay(480);
      }
      await editTitle('即时改名' + timing);
      if (timing === 'before') release();
      await ready();
      await until(
        () => read(file(standalone)).nodes.some((n) => n.file === files + '即时改名' + timing + '.md'),
        'rename in flight ' + timing
      );
      assert.match(readMD('即时改名' + timing), /保存中的内容/);
    }
    loseReply = true;
    await act('add');
    await editTitle('只创建一次');
    await type('超时后重试');
    await key('Escape');
    await until(
      () => read(file(standalone)).nodes.some((n) => n.file === files + '只创建一次.md'),
      'idempotent creation'
    );
    await ready();
    assert.equal(fs.readdirSync(file(files)).filter((f) => f.startsWith('只创建一次')).length, 1);
    console.log(
      'PASS click from body to status, undo, in-flight rename, timed-out allocation and journal isolation'
    );
    await act('addChild');
    await q('#topicTitle').fill('小画布');
    await key('Enter');
    await ready();
    assert.ok(read(file(standalone)).nodes.some((n) => n.file === folder + '/小画布.canvas'));
    assert.match(await title(), /小画布/);
    await act('addChild');
    await q('#topicTitle').fill('更深一层');
    await key('Enter');
    await ready();
    assert.match(await title(), /更深一层/);
    await act('home');
    await ready();
    assert.match(await title(), /小画布/);
    await click('.side [data-act=newBoard]');
    await q('#topicTitle').fill('独立');
    await key('Enter');
    await ready();
    assert.match(await title(), /独立/);
    assert.equal(read(file(folder + '/小画布.canvas')).nodes.length, 1);
    await click(row(folder + '/独立.canvas') + ' [data-act=toggleBoard]');
    await ready();
    await q(row(folder + '/独立.canvas')).hover();
    await click(row(folder + '/独立.canvas') + ' [data-act=boardOptions]');
    await act('renameBoard');
    await editTitle('独立改名');
    await ready();
    assert.equal(await count('.topicNav .done ' + row(folder + '/独立改名.canvas')), 1);
    assert.match(await title(), /独立改名/);
    await open('home');
    await setWindow(1160, 790);
    await shot('ready');
    await setWindow(940, 680);
    await shot('small');
    await setWindow(560, 720);
    await shot('narrow');
    await act('side');
    await click('[data-period="day"]');
    await shot('narrowJournal');
    await click('.journalPage [data-act=side]');
    await backToBoard();
    assert.ok(await q('#stage').isVisible());
    await setWindow(1250, 792);
    await ready();
    await p.reload();
    await p.evaluate(() => window.reopen());
    await click('#canvasMode');
    await q('.topicNav .boardRow').waitFor({ state: 'visible' });
    assert.equal(await count('.topicNav .done .boardRow'), 1);
    assert.doesNotMatch(await q('.topicNav').innerText(), /思考笔记|巴黎散步|看书|新日程/);
    assert.deepEqual(errors, []);
    console.log(
      'PASS immediate input, unique names, add board vs add child, persisted states and responsive layouts'
    );
    await ready();
    // A clean, isolated second fixture. Never move or edit a real vault.
    assert.ok(vault.startsWith(root + path.sep));
    fs.renameSync(file(folder), path.join(root, 'completed-fixture'));
    fs.mkdirSync(file(folder), { recursive: true });
    await p.reload();
    await p.evaluate(() => window.reopen());
    await click('#canvasMode');
    await q('.blankBoard').waitFor();
    assert.deepEqual(fs.readdirSync(file(folder)), []);
    await act('starter');
    assert.match(await q('#overlay').innerText(), /9 (?:个|张)主题/);
    await act('createStarter');
    await ready();
    await until(() => count('.node').then((n) => n === 6), 'example ready');
    await setWindow(1440, 900);
    await p.mouse.move(4, 4);
    await shot('example');
    const graph = read(mapPath);
    assert.equal(graph.nodes.filter((n) => n.type === 'file' && n.file.endsWith('.md')).length, 5);
    assert.ok(graph.nodes.find((n) => n.file === child));
    assert.equal(graph.edges.length, 5);
    assert.equal(fs.readdirSync(file(files)).filter((p) => p.endsWith('.md')).length, 9);
    assert.equal(await count('.topicNav .boardRow'), 3);
    assert.equal(await count('.topicNav .done .boardRow'), 1);
    assert.equal(await count('.node .artwork'), 3);
    assert.equal(await count('.node .dailySteps input:checked'), 6);
    await q('.node .dailySteps input:not(:checked)').click();
    await ready();
    assert.match(readMD('游戏计划'), /- \[x\] 第 7 天/);
    assert.equal(await count('.node .dailySteps input:checked'), 7);
    await setWindow(1160, 790);
    await shot('exampleNative');
    await p.emulateMedia({ colorScheme: 'light' });
    await shot('exampleLight');
    await p.emulateMedia({ colorScheme: 'dark' });
    await open(child);
    assert.equal(await count('.node'), 3);
    await card('徒步路线').locator('.nbody').dblclick();
    await ready();
    assert.equal(await count('.node'), 2);
    await shot('exampleDeep');
    await open('home');
    assert.equal(await count('.node .dailySteps input:checked'), 7);
    await ready();
    assert.deepEqual(errors, []);
    console.log('PASS explicit example only, nine topics, two sub-boards, board status and 16-day progress');
  } catch (e) {
    await shot('failed').catch(() => {});
    console.error('Last messages', messages.slice(-15));
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
