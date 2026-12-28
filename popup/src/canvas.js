import {
  titleOf,
  topicSource,
  topicDone,
  withStatus,
  shownCards,
  asFile,
  boardGroups,
  standaloneTopic,
  tickTask,
  sourceOffset,
} from './canvas-topics.js';
import { subjects, exampleCanvas } from './canvas-starter.js';
import { renderInline, renderMarkdown } from './canvas-markdown.js';
import { cardSource } from './canvas-model.js';
import { moveBy, resizeBox, arrange } from './canvas-geometry.js';
import css from './canvas.css';
import shapes from './canvas-icons.json';
import { decodeCanvas, encodeCanvas, decodeNote, encodeNote } from './canvas-model.js';
import { CanvasSession } from './canvas-sync.js';
export function createCanvas(host, api) {
  const document = host.attachShadow({ mode: 'open' });
  document.innerHTML =
    '<style>' +
    css +
    '</style><main id="app"><slot name="journal"></slot></main><div id="overlay"></div><div id="popover"></div><div id="toast" role="status"></div><div id="warning" hidden></div><input type="file" id="file" hidden>';
  function listen(kind, fn, options) {
    document.addEventListener(
      kind,
      (ev) => {
        if (!opened) return;
        const release = drag && (kind === 'pointerup' || kind === 'pointercancel');
        if (!release && ev.target.closest?.('.box,.inlineEditor')) return;
        if (busy && !release) {
          if (ev.cancelable) ev.preventDefault();
          return;
        }
        fn(ev);
      },
      options
    );
  }
  const $ = (s) => document.querySelector(s),
    $$ = (s) => Array.from(document.querySelectorAll(s)),
    app = $('#app'),
    overlay = $('#overlay'),
    pop = $('#popover');
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const ic = (name, size = 18) =>
    '<svg class="ico" aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24">' +
    (shapes[name] || '') +
    '</svg>';
  const btn = (a, i, t, cl = '', label = '', more = '') =>
    '<button class="' +
    cl +
    '" title="' +
    esc(t) +
    '" aria-label="' +
    esc(t) +
    '" data-act="' +
    a +
    '" ' +
    more +
    '>' +
    (i ? ic(i) : '') +
    (label ? '<span>' + label + '</span>' : '') +
    '</button>';
  const uid = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('');
  const palette = {
    violet: '#7856d6',
    blue: '#387fc0',
    amber: '#c78824',
    green: '#138b74',
    rose: '#d26481',
    gray: '#717483',
  };
  const tint = (c) => palette[c] || (/^#[a-f0-9]{6}$/i.test(c) ? c : palette.gray);
  const names = { day: '日', week: '周', month: '月', year: '年' },
    periodNames = { day: '日记', week: '周记', month: '月记', year: '年记' },
    icons = { day: 'calendar-1', week: 'calendar-range', month: 'calendar-days', year: 'calendar-fold' };

  const pad = (n) => String(n).padStart(2, '0'),
    dateStr = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-'),
    now = () => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      return d;
    };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12),
    mon = (d) => addDays(d, -((d.getDay() + 6) % 7));
  const wk = (d) => {
    let thu = addDays(mon(d), 3),
      y = thu.getFullYear(),
      i =
        1 +
        Math.round(
          (thu - new Date(y, 0, 4, 12) + ((new Date(y, 0, 4, 12).getDay() + 6) % 7) * 86400000 - 259200000) /
            604800000
        );
    return [y, i];
  };
  const stamp = (d, t) =>
    t === 'day'
      ? dateStr(d)
      : t === 'week'
        ? wk(d)[0] + '-W' + pad(wk(d)[1])
        : t === 'month'
          ? dateStr(d).slice(0, 7)
          : String(d.getFullYear());
  const shortDate = (d) => d.getMonth() + 1 + '月' + d.getDate() + '日';

  let db = { boards: Object.create(null) },
    folder = '',
    vault = '',
    catalog = [],
    homePath = '',
    opened = false,
    visible = false,
    busy = false,
    refreshing = false;
  let active = 'home',
    date = now(),
    period = 'day',
    sidebar = true,
    drawer = false,
    journalOpen = false,
    inspecting = '',
    boardSort = 'default';
  const boardFold = { todo: false, done: false },
    cardFilters = Object.create(null),
    periodDates = {};
  let previews = Object.create(null),
    previewVersion,
    previewEpoch = 0,
    previewTime = 0;
  let selection = [],
    edgeSel = '',
    cam = { x: 0, y: 0, z: 1 },
    tool = 'pointer',
    historyBack = [],
    historyNext = [],
    snapObjects = true,
    snap = false,
    lock = false,
    drag = null,
    pending = '',
    space = false,
    timer,
    form = null,
    cameras = {},
    pinch = null;
  // Focus mode: the card being read, whether it fills the screen, its text size, and the view to go back to.
  let reading = '',
    readingFull = false,
    readingScale = 1,
    readingTop = 0,
    readingCam = null,
    leftReading = 0,
    drawnDay = '';
  let saveTimer,
    writePromise,
    saveError = null,
    status = '载入中…',
    loading = false,
    pollTimer,
    shownNote = '',
    notes = new Map(),
    media = new Map(),
    trail = [];
  const board = () => db.boards[active],
    node = (id) => board()?.nodes.find((n) => n.id === id),
    edge = (id) => board()?.edges.find((e) => e.id === id);
  const filter = () => cardFilters[active] || 'all';
  const isDone = (n) => topicDone(n, db.boards);
  const displayed = () => shownCards(board(), filter(), db.boards);
  const small = () => innerWidth <= 820,
    compact = () => innerWidth <= 650,
    toKey = () => active;
  const pathKey = (path) => (path === homePath ? 'home' : path);
  const pathTitle = (path) =>
    path
      .split('/')
      .pop()
      .replace(/\.canvas$/i, '');
  const managed = (n) =>
    n.kind === 'file' && !n.subpath && n.file?.startsWith(folder + '/Panel Cards/') && /\.md$/i.test(n.file);
  const textCard = (n) => n && (['note', 'sticky'].includes(n.kind) || n.shared);
  const makeEntry = (path, root = false) => ({
    title: root ? '主题总览' : pathTitle(path),
    path,
    icon: root ? 'layout-dashboard' : 'layers',
    color: 'violet',
    nodes: [],
    edges: [],
  });
  const changed = () => session.dirty || [...notes.values()].some((r) => r.body !== r.base);
  function clearSelection() {
    selection = [];
    edgeSel = '';
    pending = '';
  }
  function toast(s) {
    clearTimeout(timer);
    $('#toast').textContent = s;
    $('#toast').classList.add('show');
    timer = setTimeout(() => $('#toast').classList.remove('show'), 3200);
  }
  function updateStatus(s) {
    status = s;
    if ($('#stored')) $('#stored').innerHTML = statusText();
    const warn = $('#warning');
    warn.hidden = !saveError;
    if (saveError)
      warn.innerHTML =
        ic('info', 17) +
        '<span>' +
        esc(saveError.message) +
        '</span>' +
        btn('recover', '', '查看处理方式', 'plain', '处理');
  }
  function statusText() {
    return ic(saveError ? 'info' : 'check-check', 15) + esc(status);
  }
  function record() {
    const { nodes, edges, _canvas } = board();
    return JSON.stringify({ nodes, edges, _canvas });
  }
  function clearHistory() {
    historyBack = [];
    historyNext = [];
  }
  function mark() {
    historyBack.push(record());
    if (historyBack.length > 45) historyBack.shift();
    historyNext = [];
  }
  function undo(reverse = false) {
    const from = reverse ? historyNext : historyBack,
      to = reverse ? historyBack : historyNext;
    if (!from.length) return;
    to.push(record());
    Object.assign(board(), JSON.parse(from.pop()));
    clearSelection();
    inspecting = '';
    for (const n of board().nodes) if (n.shared) syncCard(n);
    commit();
  }
  // A catalog refresh can replace an entry even if the pathname is unchanged.
  // A write must always use the graph that was loaded into this exact session.
  let loadedEntry = null;
  function assertLoaded() {
    if (!loadedEntry || loadedEntry !== board())
      throw Object.assign(Error('画布已切换，请重新载入后再编辑'), { conflict: true });
  }
  const session = new CanvasSession(
    api.request,
    () => {
      assertLoaded();
      return encodeCanvas(board());
    },
    (doc) => {
      // The server merged independent edits. Never apply a stale undo snapshot over them.
      const current = editing?.type === 'name' ? null : editing;

      const previous = current && (current.type === 'edge' ? edge(current.id) : node(current.id));
      const readValue = (item) =>
        current?.type === 'edge'
          ? item?.label
          : current?.type === 'group'
            ? item?.title
            : textCard(item)
              ? encodeNote(item)
              : null;
      const was = readValue(previous);
      if (current?.composing && !previous?.shared) {
        const merged = decodeCanvas(doc);
        const incoming = (current.type === 'edge' ? merged.edges : merged.nodes).find(
          (n) => n.id === current.id
        );
        if (!incoming || readValue(incoming) !== was)
          throw Object.assign(new Error('组字时同一处也在外部修改，请保留本地副本'), { conflict: true });
      }
      setBoardData(board(), doc);
      clearHistory();
      if (current) {
        const next = current.type === 'edge' ? edge(current.id) : node(current.id);
        current.marked = false;
        if (!next || readValue(next) !== was || previous?.kind !== next.kind) {
          // A pending write to A picked up a remote edit to B before the first
          // keystroke on B. Drain's revision check protects edits already typed.
          endEdit();
          if (next && (current.type !== 'text' || textCard(next))) resumeMerged = current;
          else {
            clearSelection();
            toast('此卡片已在外部移除或转换');
          }
        } else if (current.type === 'text') current.source = topicSource(next);
      } else if (!drag) clearSelection();
      deferRender = true;
    },
    toast
  );
  session.prepare = prepareTopics;
  let deferRender = false,
    resumeMerged = null,
    retries = 0,
    retryTimer;
  function setBoardData(entry, doc) {
    const data = decodeCanvas(doc);
    for (const n of data.nodes) {
      if (n._item.raw.panelStyle === 'hub') {
        n.featured = true;
        n.icon = 'sparkles';
      }
      if (n.kind === 'topic') {
        n.topic = pathKey(n.file);
        n.icon = db.boards[n.topic]?.icon || 'layers';
        const style = subjects.find((s) => s.key === n._item?.raw.panelStyle);
        n.body = style?.prompt || n.file;
        if (style) {
          n.icon = style.icon;
          const b = db.boards[n.topic];
          if (b) {
            b.icon = style.icon;
            b.color = n.color;
          }
        }
      } else if (n.kind === 'file') {
        n.body = n.file + (n.subpath || '');
        const ref = notes.get(n.file);
        if (ref && (managed(n) || (ref.linked && !n.subpath))) hydrate(n, ref.body);
      }
    }
    Object.assign(entry, data);
  }
  function hydrate(n, body) {
    delete n.tasks;
    delete n.source;
    const note = decodeNote(body);
    Object.assign(n, note, {
      kind: 'file',
      shared: true,
      external: !managed(n),
      sticky: note.kind === 'sticky',
      icon: note.kind === 'sticky' ? 'sticky-note' : 'file-text',
    });
  }
  function syncCard(n) {
    if (!n?.shared) return;
    const ref = notes.get(n.file);
    if (!ref) return;
    ref.body = encodeNote(n);
    for (const o of board().nodes) if (o !== n && o.file === n.file && !o.subpath) hydrate(o, ref.body);
  }
  function persist() {
    session.changed();
    updateStatus(saveError ? '未保存' : '待保存');
    clearTimeout(saveTimer);
    if (!saveError) saveTimer = setTimeout(() => flush().catch(() => {}), 320);
  }
  function hasSavedReference(path) {
    return session.base?.nodes?.some((n) => n.type === 'file' && n.file === path && !n.subpath);
  }
  function moveBoardState(from, to) {
    if (from === to) return;
    if (drafts.has(from)) {
      const combined = new Map(drafts.get(to));
      for (const [id, text] of drafts.get(from)) {
        const retained = combined.get(id);
        combined.set(id, retained && retained !== text ? retained + '\n\n' + text : text);
      }
      drafts.set(to, combined);
      drafts.delete(from);
    }
    if (active === from) active = to;
    trail = trail.map((k) => (k === from ? to : k));
    cardFilters[to] = cardFilters[from];
    delete cardFilters[from];
    if (cameras[from]) {
      cameras[to] = cameras[from];
      delete cameras[from];
    }
  }
  function registerFirstSave() {
    const entry = board();
    entry.path = session.path;
    if (!catalog.includes(entry.path)) catalog.unshift(entry.path);
    if (entry.path === homePath) return;
    // An external editor claimed the default filename while we were writing.
    // The allocated, numbered file is a distinct board, never a second home.
    entry.title = pathTitle(entry.path);
    db.boards[entry.path] = entry;
    db.boards.home = makeEntry(homePath, true);
    moveBoardState('home', entry.path);
    lastList = 0;
    if (!editing && !drag) render();
    else {
      const title = $('header .title');
      if (title) {
        title.title = entry.path;
        title.querySelector('strong').textContent = entry.title;
      }
      const side = $('.topicNav');
      if (side) {
        side.querySelectorAll('.boardGroup').forEach((el) => el.remove());
        side.insertAdjacentHTML('beforeend', boardList());
      }
    }
  }
  async function write() {
    assertLoaded();
    updateStatus('保存中…');
    do {
      for (const [path, ref] of notes) {
        if (ref.body === ref.base) continue;
        if (ref.linked && !hasSavedReference(path)) {
          // Undo may have just restored the only reference to this file.
          // Commit the graph first so the backend can verify that reference.
          if (session.dirty) continue;
          throw Object.assign(Error('原引用已移除，请另存副本以保留本地正文'), { conflict: true });
        }
        const body = ref.body;
        const result = await api.request({
          op: ref.linked ? 'linkedSave' : 'noteSave',
          canvas: session.path,
          path,
          base: ref.base,
          body,
        });
        if (result.conflict)
          throw Object.assign(new Error('共享卡片也在 Obsidian 改过，未覆盖原文'), { conflict: true });
        ref.base = result.body;
        ref.version = result.version;
      }
      await session.flush();
      if (!board().path && session.path) registerFirstSave();
    } while (changed());
    saveError = null;
    retries = 0;
    clearTimeout(retryTimer);
    if (deferRender) {
      deferRender = false;
      const pendingEdit = resumeMerged;
      resumeMerged = null;
      if (!editing && !drag && !overlay.firstChild) {
        render();
        if (pendingEdit && opened && visible && !busy) {
          const { type, id } = pendingEdit;
          if (type === 'text' && textCard(node(id))) startText(node(id), false);
          else if (type !== 'text') startLabel(type === 'group' ? node(id) : edge(id), type);
        }
      } else needsRefresh = true;
      toast('已合并 Obsidian 的改动');
    }
    updateStatus('已保存');
    if (!busy && board().nodes.some((n) => n.topic && !previews[n.file])) refreshPreviews(true);
  }
  function retrySave() {
    if (!saveError || saveError.conflict || !session.path || !changed() || writePromise) return;
    saveError = null;
    flush().catch(() => {});
  }
  async function flush() {
    clearTimeout(saveTimer);
    if (writePromise) return writePromise;
    if (saveError) throw saveError;
    if (!changed()) return;
    writePromise = write()
      .catch((e) => {
        saveError = e;
        clearTimeout(retryTimer);
        // A create timeout may already have produced a new file. Never replay it automatically.
        if (!e.conflict && session.path && retries < 3)
          retryTimer = setTimeout(retrySave, 850 * 2 ** retries++);
        updateStatus('未保存');
        throw e;
      })
      .finally(() => {
        writePromise = null;
      });
    return writePromise;
  }
  async function exclusive(fn) {
    if (busy) return;
    busy = true;
    host.setAttribute('aria-busy', 'true');
    try {
      return await fn();
    } catch (e) {
      toast(e.message || '操作未完成');
      if (!board()) showFailure(e);
    } finally {
      busy = false;
      host.removeAttribute('aria-busy');
    }
  }
  let lastList = 0,
    listEpoch = 0;
  const listSignature = () =>
    JSON.stringify(Object.entries(db.boards).map(([key, b]) => [key, b.path, !!b.done]));
  async function list(accept = () => true) {
    const epoch = ++listEpoch;
    const data = await api.request({ op: 'list' });
    if (epoch !== listEpoch || !accept()) return false;
    const before = listSignature();
    lastList = Date.now();
    folder = data.folder;
    vault = data.vault;
    catalog = data.paths;
    const paths = new Set(catalog),
      oldHome = db.boards.home;
    const preserve = changed() || saveError || writePromise;
    homePath =
      oldHome?.path && (paths.has(oldHome.path) || (active === 'home' && preserve))
        ? oldHome.path
        : folder + '/主题总览.canvas';
    const entries = Object.create(null);
    if (oldHome && (!oldHome.path || paths.has(oldHome.path) || (active === 'home' && preserve)))
      entries.home = oldHome;
    else {
      entries.home = makeEntry(null, true);
      delete cameras.home;
      delete cardFilters.home;
    }
    if (!entries.home.path && paths.has(homePath) && !preserve) entries.home.path = homePath;
    for (const path of catalog) if (path !== homePath) entries[path] = db.boards[path] || makeEntry(path);
    if (!entries[active]) {
      if (board() && preserve) entries[active] = board();
      else {
        active = 'home';
        trail = [];
      }
    }
    for (const b of Object.values(entries)) b.done = !!data.states?.[b.path];
    db.boards = entries;
    trail = trail.filter((key) => entries[key]);
    return before !== listSignature();
  }
  async function refreshCatalog(valid) {
    const previous = active;
    const diff = await list(valid);
    if (!valid()) return true;
    if (previous !== active || loadedEntry !== board() || (session.path || null) !== (board().path || null)) {
      await exclusive(() => loadBoard(active, null, { fit: true, keepJournal: true }));
      return true;
    }
    if (diff) render();
    return false;
  }
  async function readRefs(target, prev = new Map()) {
    let paths = [
        ...new Set(
          target.nodes.filter((n) => managed(n) || (!n.subpath && prev.get(n.file)?.linked)).map((n) => n.file)
        ),
      ],
      refs = new Map(),
      diff = false;
    if (paths.length) {
      const res = await api.request({
        op: 'notes',
        items: paths.map((path) => ({ path, version: prev.get(path)?.version })),
      });
      for (const r of res.items) {
        if (r.error) {
          if (prev.has(r.path)) diff = true;
          continue;
        }
        if (r.unchanged) {
          refs.set(r.path, prev.get(r.path));
          continue;
        }
        refs.set(r.path, { body: r.body, base: r.body, version: r.version, linked: prev.get(r.path)?.linked });
        diff = true;
      }
    }
    return { refs, diff };
  }
  let needsRefresh = false;
  async function loadBoard(key, focusId, options = {}) {
    const target = db.boards[key];
    if (!target) throw Error('画布不在列表中，请先刷新');
    const data =
      options.data ||
      (target.path
        ? await api.request({ op: 'read', path: target.path })
        : { name: '主题总览', path: null, doc: { nodes: [], edges: [] } });
    const next = decodeCanvas(data.doc);
    const { refs } = await readRefs(next, options.keepRefs ? notes : new Map());
    if (key !== active) leaveReading();
    if (board() && loadedEntry === board() && $('#stage')) cameras[toKey()] = { ...cam };
    if (journalOpen && !options.keepJournal) api.flushNote();
    let previewData;
    if (target.path && next.nodes.some((n) => n.topic)) {
      try {
        previewData = await api.request({ op: 'previews', canvas: target.path });
      } catch {}
    }
    previewEpoch++;
    previews = previewData?.items || Object.create(null);
    previewVersion = previewData?.version;
    previewTime = Date.now();
    active = key;
    creating.clear();
    notes = refs;
    media = new Map();
    setBoardData(target, data.doc);
    session.open(data);
    loadedEntry = target;
    clearHistory();
    clearSelection();
    saveError = null;
    clearTimeout(retryTimer);
    retries = 0;
    needsRefresh = false;
    tool = 'pointer';
    inspecting = '';
    drawer = false;
    if (!options.keepJournal) journalOpen = false;
    if (focusId && node(focusId)) {
      selection = [focusId];
      if (!displayed().includes(node(focusId))) cardFilters[active] = 'all';
    }
    cam = cameras[toKey()] || cam;
    dismiss();
    render(!cameras[toKey()] || options.fit);
    if (selection.length) fit([node(focusId)], true);
    updateStatus(target.path ? '已载入' : '首次编辑时创建');
    loadImages();
  }
  async function refreshPreviews(force = false) {
    if (!opened || !visible || !session.path || !board()?.nodes.some((n) => n.topic)) return;
    if (!force && Date.now() - previewTime < 4800) return;
    const epoch = ++previewEpoch, parent = board(), path = session.path;
    previewTime = Date.now();
    try {
      const data = await api.request({ op: 'previews', canvas: path, version: previewVersion });
      if (epoch !== previewEpoch || parent !== board() || path !== session.path || !opened) return;
      if (data.unchanged || drag || editing || changed()) return;
      previews = data.items || Object.create(null);
      previewVersion = data.version;
      // Only replace thumbnail interiors. Rebuilding the whole workspace
      // would take focus from notes and reset the selection or undo history.
      for (const el of $$('.node.canvasChild')) {
        const child = node(el.dataset.id), body = el.querySelector('.nbody');
        if (child?.topic && body) body.innerHTML = previewHTML(child);
      }
    } catch {
      // A temporarily missing preview cannot block opening or editing a board.
    }
  }
  async function loadImages() {
    const current = board(),
      cache = media;
    const paths = new Set(
      current.nodes.map((n) => n.file || n.background).filter((p) => /\.(png|jpe?g|webp|gif)$/i.test(p || ''))
    );
    for (const path of paths) {
      if (cache !== media || current !== board()) return;
      if (cache.has(path)) continue;
      try {
        const { data } = await api.request({ op: 'media', path });
        if (cache !== media || current !== board()) return;
        cache.set(path, data);
        if (!drag && !editing) {
          drawNodes();
          paint();
        } else needsRefresh = true;
      } catch {
        /* Unavailable attachments keep their native path and can be opened in Obsidian. */
      }
    }
  }
  const idle = () =>
    opened &&
    visible &&
    !busy &&
    !drag &&
    !pinch &&
    !editing &&
    !overlay.firstChild &&
    !pop.firstChild &&
    !writePromise &&
    !changed() &&
    !saveError &&
    document.activeElement?.tagName !== 'TEXTAREA' &&
    !api.noteFocused();
  async function refresh(force = false) {
    if (!idle() || refreshing || !board()) return;
    refreshing = true;
    let rev = session.revision;
    const valid = () => idle() && session.revision === rev;
    try {
      if ((force || Date.now() - lastList > 20000) && (await refreshCatalog(valid))) return;
      const data = await session.poll(valid);
      if (!valid()) return;
      if (data?.missing) {
        // Renames between the folder scan and this read are expected. Never
        // substitute a blank graph for a file that is no longer at this path.
        await refreshCatalog(valid);
        return;
      }
      let doc = data?.doc || session.base;
      const res = await readRefs(data ? decodeCanvas(doc) : board(), notes);
      if (!valid()) return;
      if (data || res.diff || needsRefresh) {
        if (data) session.open(data);
        notes = res.refs;
        setBoardData(board(), doc);
        clearHistory();
        clearSelection();
        needsRefresh = false;
        if (data) media = new Map();
        const r = size();
        const nothingVisible = !board().nodes.some(
          (n) =>
            n.kind !== 'group' &&
            n.x * cam.z + cam.x < r.w &&
            (n.x + n.w) * cam.z + cam.x > 0 &&
            n.y * cam.z + cam.y < r.h &&
            (n.y + n.h) * cam.z + cam.y > 0
        );
        render(nothingVisible);
        loadImages();
        updateStatus('已同步外部修改');
      } else if (force) updateStatus(session.path ? '与磁盘一致' : '首次编辑时创建');
      refreshPreviews(!!data || (force && Date.now() - previewTime > 500));
    } catch (e) {
      if (valid() && /不存在|已移动/.test(e.message)) {
        try {
          if (await refreshCatalog(valid)) return;
        } catch {}
      }
      if (valid()) {
        updateStatus('读取失败');
        if (force) toast(e.message);
      }
    } finally {
      refreshing = false;
    }
  }
  let lastRow = null,
    switchingTo = '',
    renameAfterLoad = '';
  // The first click can trigger asynchronous file I/O and replace the row.
  // Match two clicks on the same board even across that render.
  document.addEventListener(
    'click',
    (ev) => {
      const key = ev.target.closest?.('.boardItem')?.dataset.board;
      if (!opened || !key || lock || !ev.detail) {
        lastRow = null;
        return;
      }
      const time = performance.now();
      if (lastRow?.key === key && time - lastRow.time < 420) {
        lastRow = null;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        if (!db.boards[key]?.path) {
          toast('总览首次保存后可以改名');
          return;
        }
        if (busy && switchingTo === key) renameAfterLoad = key;
        else if (!busy) startName(db.boards[key], false, key);
        return;
      }
      lastRow = { key, time };
    },
    true
  );
  function switchBoard(key, focusId, back = false, direct = false) {
    endEdit();
    return exclusive(async () => {
      await flush();
      if (!db.boards[key]) await list();
      const prev = active,
        savedTrail = [...trail];
      if (direct) trail = [];
      else if (back) trail.pop();
      else if (prev !== key) {
        if (trail.includes(key)) trail = trail.slice(0, trail.indexOf(key));
        else if (key === 'home') trail = [];
        else trail.push(prev);
      }
      try {
        switchingTo = key;
        await loadBoard(key, focusId);
        if (renameAfterLoad === key) {
          if (small()) {
            drawer = true;
            render();
          }
          startName(db.boards[key], false, key);
        }
      } catch (e) {
        trail = savedTrail;
        throw e;
      } finally {
        switchingTo = renameAfterLoad = '';
      }
    });
  }
  function showFailure(e) {
    app.innerHTML =
      '<div class="startFailure"><h2>无法打开画布</h2><p>' +
      esc(e.message) +
      '</p>' +
      btn('exit', 'arrow-left', '返回笔记', 'plain', '返回笔记') +
      btn('retry', 'rotate-ccw', '重新载入', 'primary', '重新载入') +
      '</div>';
  }
  async function start(path) {
    if (opened && !path) {
      resume();
      return;
    }
    endEdit();
    host.classList.add('canvas');
    opened = visible = true;
    api.post({ action: 'canvasFrame', wide: true });
    if (!$('#stage')) app.innerHTML = '<div class="startFailure">正在读取画布…</div>';
    const day = api.noteKey();
    if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) date = new Date(day + 'T12:00:00');
    await exclusive(async () => {
      try {
        await flush();
        await list();
        let key = path ? pathKey(path) : active;
        if (path && !db.boards[key]) {
          const hits = catalog.filter((p) => p.split('/').pop() === path);
          if (hits.length === 1) key = pathKey(hits[0]);
        }
        const previousTrail = trail;
        if (path) trail = [];
        try {
          await loadBoard(db.boards[key] ? key : 'home');
        } catch (e) {
          trail = previousTrail;
          throw e;
        }
        if (path && !db.boards[key]) toast('未找到对应的画布，请从列表选择');
      } catch (e) {
        if (!$('#stage')) showFailure(e);
        else toast(e.message);
      }
    });
    resume();
  }
  function resume() {
    if (!opened) return;
    visible = true;
    retrySave();
    clearInterval(pollTimer);
    pollTimer = setInterval(() => refresh(), 2700);
    if ($('#stage')) {
      if (drawnDay !== dateStr(new Date())) render(); // 今天 and 明天 on time tags have moved on
      if (writePromise)
        writePromise.then(
          () => refresh(true),
          () => {}
        );
      else refresh(true);
      if (shownNote && !editing) api.loadNote(shownNote);
    }
  }
  function pause() {
    visible = false;
    endEdit();
    if (readingFull) setReadingFull(false);
    retrySave();
    clearInterval(pollTimer);
    flush().catch(() => {});
  }
  function exit() {
    endEdit();
    if (overlay.firstChild) {
      if (form) toast('请先保存或取消这张卡片');
      else dismiss();
      return;
    }
    return exclusive(async () => {
      if (changed() || writePromise || saveError) await flush();
      leaveReading();
      api.flushNote();
      pause();
      opened = false;
      host.classList.remove('canvas');
      app.innerHTML = '<slot name="journal"></slot>';
      api.post({ action: 'canvasFrame', wide: false });
      api.returnToEditor();
    });
  }
  function recover() {
    dialog(
      '保留未保存的修改',
      '<p class="summary">' +
        esc(saveError?.message) +
        '</p><p class="formHint">可将当前画布另存为独立副本。共享卡会转成副本中的文字卡，磁盘上的原件将保留。</p><div class="dlgFoot">' +
        btn('dismiss', '', '继续编辑', 'plain', '继续编辑') +
        btn('retrySave', '', '重试保存', 'plain', '重试保存') +
        btn('fork', 'copy', '另存为副本', 'primary', '另存为副本') +
        '</div>'
    );
  }
  async function fork() {
    let copy = JSON.parse(record());
    for (const [file, ref] of notes) {
      if (!ref.linked || ref.body === ref.base || copy.nodes.some((n) => n.file === file && !n.subpath))
        continue;
      const rect = bounds(copy.nodes);
      copy.nodes.push({
        ...decodeNote(ref.body),
        id: uid(),
        shared: true,
        external: true,
        file,
        kind: 'file',
        x: rect.x + rect.w + 60,
        y: rect.y,
        w: 326,
        h: 224,
      });
    }
    copy.nodes = copy.nodes.map((n) => standaloneTopic(n, db.boards));
    const data = await api.request({
      op: 'create',
      name: board().title + ' · Panel 副本',
      doc: encodeCanvas(copy),
    });
    db.boards[data.path] = makeEntry(data.path);
    await loadBoard(data.path, null, { data, fit: true });
    toast('已另存为独立副本，原文件未覆盖');
  }
  function openObsidian(n) {
    return exclusive(async () => {
      await flush();
      const path = n?.file || session.path;
      if (!path) return toast('先添加一张卡片，再打开画布');
      api.flushNote();
      api.post({ action: 'open', target: path, vault, fresh: true });
    });
  }

  const scopedVal = (v) => 'data-val="' + esc(v) + '"';
  const logo =
    '<svg class="logo" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="2" y="8" width="18" height="21" rx="4.2" transform="rotate(-8 2 8)" fill="#b5a4f5"/><rect x="10" y="3" width="19" height="23" rx="4.5" transform="rotate(9 10 3)" stroke="#faf9fd" stroke-width="1.6" fill="#7353d9"/><path d="m14 10 9 1.4M13 14.5l6.4 1" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>';

  function filtersHTML() {
    const cards = board().nodes.filter((n) => n.kind !== 'group'),
      done = cards.filter(isDone).length;
    return (
      '<div class="filters" role="group" aria-label="筛选当前画布中的卡片">' +
      [
        ['all', '全部', cards.length],
        ['todo', '未完成', cards.length - done],
        ['done', '已完成', done],
      ]
        .map(
          ([key, label, count]) =>
            '<button data-filter="' +
            key +
            '" aria-pressed="' +
            (filter() === key) +
            '">' +
            label +
            '<small>' +
            count +
            '</small></button>'
        )
        .join('') +
      '</div>'
    );
  }
  function controls() {
    const path = trail.filter((k) => db.boards[k]);
    let parent = path.length ? path.at(-1) : null;
    const upward = parent !== null ? btn('home', 'chevron-left', '返回 ' + db.boards[parent].title) : '';
    const crumbs =
      parent !== null
        ? '<span class="parentCrumb">' +
          (path.length > 1
            ? btn(
                'depth',
                '',
                db.boards[path[0]].title,
                'plainCrumb',
                esc(db.boards[path[0]].title),
                scopedVal('0')
              ) + ic('chevron-right', 13)
            : '') +
          btn(
            'depth',
            '',
            db.boards[parent].title,
            'plainCrumb',
            esc(db.boards[parent].title),
            scopedVal(String(path.length - 1))
          ) +
          ic('chevron-right', 13) +
          '</span>'
        : '';
    return (
      '<header><div class="crumb">' +
      btn('exit', 'arrow-left', '返回小窗笔记', 'exit', '笔记') +
      (small() || !sidebar ? btn('side', 'panel-left', '展开侧栏') : '') +
      upward +
      crumbs +
      '<button class="title" data-act="boards" title="' +
      esc(board().path || board().title) +
      '"><strong>' +
      esc(board().title) +
      '</strong>' +
      ic('chevron-down', 13) +
      '</button>' +
      (parent === null
        ? '<div class="history">' +
          btn('undo', 'undo-2', '撤销 ⌘Z', '', '', historyBack.length ? '' : 'disabled') +
          btn('redo', 'redo-2', '重做 ⇧⌘Z', '', '', historyNext.length ? '' : 'disabled') +
          '</div>'
        : '') +
      '</div>' +
      filtersHTML() +
      '<div class="actions">' +
      btn('obsidian', 'external-link', '在 Obsidian 中打开当前画布', 'openNative') +
      btn('more', 'ellipsis', '画布菜单') +
      btn('addChild', 'canvas-plus', '在当前画布添加子画布', 'addChild', '添加子画布') +
      btn('add', 'plus', '新建主题', 'primary', '新建主题') +
      '</div></header>'
    );
  }
  function journal() {
    const ref = stamp(date, period);
    const title =
      period === 'day'
        ? date.getFullYear() + ' 年 ' + shortDate(date) + ' · 周' + '日一二三四五六'[date.getDay()]
        : period === 'week'
          ? shortDate(mon(date)) + ' – ' + shortDate(addDays(mon(date), 6))
          : period === 'month'
            ? date.getFullYear() + ' 年 ' + (date.getMonth() + 1) + ' 月'
            : date.getFullYear() + ' 年';
    return (
      '<section class="journalPage"><header><div class="crumb">' +
      (small() || !sidebar ? btn('side', 'panel-left', '展开侧栏') : '') +
      ic(icons[period], 17) +
      '<strong>' +
      periodNames[period] +
      '</strong></div>' +
      '<div class="journalNav">' +
      btn('prev', 'chevron-left', '前一篇') +
      btn(
        'today',
        '',
        '回到当前周期',
        'nowButton',
        { day: '今天', week: '本周', month: '本月', year: '今年' }[period]
      ) +
      btn('next', 'chevron-right', '后一篇') +
      '</div>' +
      btn('workspace', 'layout-dashboard', '回到 ' + board().title, 'returnCanvas', '主题画布') +
      '</header>' +
      '<div class="journalSheet"><div class="journalCaption">' +
      esc(ref) +
      ' · ' +
      periodNames[period] +
      '</div><h2>' +
      esc(title) +
      '</h2>' +
      '<div class="noteSlot"><slot name="journal"></slot></div>' +
      '<div class="journalMessage" role="status" hidden><span></span>' +
      btn('retryJournal', 'rotate-ccw', '重新加载笔记', '', '重试') +
      '</div>' +
      '<div class="journalFoot"><span>自动保存 · 选中文字或当前行</span>' +
      btn('extract', 'square-plus', '摘录到 ' + board().title, 'extractButton', '摘为主题') +
      '</div></div></section>'
    );
  }
  function updateJournal() {
    if (!journalOpen || !shownNote || !$('.journalPage')) return;
    const { ready, waiting, status } = api.journalState(shownNote);
    const slot = $('.noteSlot'),
      message = $('.journalMessage');
    slot.style.visibility = ready ? '' : 'hidden';
    slot.inert = !ready;
    $('.extractButton').disabled = !ready;
    message.hidden = ready;
    message.querySelector('button').hidden = waiting;
    message.querySelector('span').textContent = waiting
      ? '正在载入' + periodNames[period] + '…'
      : status || '尚未载入这篇笔记';
    $('.journalFoot span').textContent = ready && status ? status : '自动保存 · 选中文字或当前行';
  }
  function boardList() {
    const groups = boardGroups(db.boards, boardSort);
    return Object.entries(groups)
      .map(([group, items]) => {
        const label = group === 'done' ? '已完成' : '未完成';
        const folded = boardFold[group];
        return (
          '<section class="boardGroup ' +
          group +
          '">' +
          '<button class="boardGroupHead" data-fold="' +
          group +
          '" aria-expanded="' +
          !folded +
          '">' +
          ic(folded ? 'chevron-right' : 'chevron-down', 14) +
          label +
          '<small>' +
          items.length +
          '</small></button>' +
          (!folded
            ? items
                .map(([key, b]) => {
                  const name = esc(b.title),
                    done = !!b.done;
                  return (
                    '<div class="boardRow ' +
                    (active === key && !journalOpen ? 'active' : '') +
                    '" data-key="' +
                    esc(key) +
                    '" style="--tone:' +
                    tint(b.color) +
                    '">' +
                    '<button class="boardItem" data-board="' +
                    esc(key) +
                    '" title="' +
                    esc(b.path || b.title) +
                    '" aria-current="' +
                    (active === key && !journalOpen ? 'page' : 'false') +
                    '">' +
                    ic('layout-dashboard', 17) +
                    '<span>' +
                    name +
                    '</span></button>' +
                    btn('boardOptions', 'ellipsis', '管理画布 ' + b.title, 'boardMenu', '', scopedVal(key)) +
                    btn(
                      'toggleBoard',
                      done ? 'done' : 'circle',
                      (done ? '将画布改为未完成 ' : '完成画布 ') + b.title,
                      'boardCheck',
                      '',
                      scopedVal(key) + ' aria-pressed="' + done + '"'
                    ) +
                    '</div>'
                  );
                })
                .join('')
            : '') +
          '</section>'
        );
      })
      .join('');
  }
  function statusBar(n) {
    if (n.topic)
      return (
        '<div class="cardFoot childFoot">' +
        '<span class="filename" title="' +
        esc(n.file) +
        '">' +
        ic('layers', 14) +
        esc(n.file.split('/').pop()) +
        '</span>' +
        '<button data-board="' +
        esc(n.topic) +
        '" class="into">进入画布' +
        ic('arrow-up-right', 15) +
        '</button></div>'
      );
    if (n.file && !n.shared)
      return (
        '<div class="cardFoot">' +
        btn('openFile', 'external-link', '在 Obsidian 打开文件', '', '打开原文件', scopedVal(n.id)) +
        '</div>'
      );
    if (!textCard(n)) return '';
    const filename = n.file?.split('/').pop() || (n._newTopic ? n._newTopic + '.md' : '');
    return (
      '<div class="cardFoot">' +
      (filename
        ? '<span class="filename" title="' +
          esc(n.file || filename) +
          '">' +
          ic('file-text', 14) +
          esc(filename) +
          '</span>'
        : '') +
      (n.source
        ? btn('source', 'calendar', '打开来源笔记', 'source', esc(n.source.label), scopedVal(n.id))
        : '') +
      btn(
        'discuss',
        'message-circle',
        '查看或继续讨论',
        'discuss' + (n.comments?.length ? ' hasComments' : ''),
        n.comments?.length ? String(n.comments.length) : '讨论',
        scopedVal(n.id)
      ) +
      '</div>'
    );
  }
  function stateButton(n) {
    const done = isDone(n);
    return btn(
      'toggleCard',
      done ? 'done' : 'circle',
      (done ? '重新打开' : '标记完成') + ' · ' + titleOf(n),
      'cardState',
      done ? '已完成' : '未完成',
      scopedVal(n.id) + ' aria-pressed="' + done + '"'
    );
  }
  function previewHTML(n) {
    const p = previews[n.file];
    if (!p)
      return '<div class="canvasPreview">' + ic('layout-dashboard', 30) + '<span>双击进入子画布</span></div>';
    const boxes = p.nodes.map(({ x, y, width: w, height: h, color }) => ({ x, y, w, h, color }));
    if (!boxes.length)
      return '<div class="canvasPreview">' + ic('canvas-plus', 24) + '<span>双击进入空画布</span></div>';
    const b = bounds(boxes),
      padding = Math.max(b.w, b.h) * 0.06,
      weight = Math.max(b.w, b.h) * 0.009;
    const view = [b.x - padding, b.y - padding, b.w + padding * 2, b.h + padding * 2].join(' ');
    const lines = p.edges
      .map(([i, j]) => {
        const a = boxes[i],
          b = boxes[j];
        return (
          '<line x1="' +
          (a.x + a.w / 2) +
          '" y1="' +
          (a.y + a.h / 2) +
          '" x2="' +
          (b.x + b.w / 2) +
          '" y2="' +
          (b.y + b.h / 2) +
          '" stroke="#9a8dcb" stroke-width="' +
          weight * 0.92 +
          '"/>'
        );
      })
      .join('');
    const tiles = boxes
      .map(({ x, y, w, h, color }, i) => {
        const c = /^#[\da-f]{6}$/i.test(color)
          ? color
          : ['#70ccb7', '#b597ff', '#f5bd70', '#76c7a0', '#80b7fc', '#c19cfa'][Number(color) - 1] ||
            ['#68cdb0', '#af94f7', '#dbab5a'][i % 3];
        return (
          '<g transform="translate(' +
          x +
          ' ' +
          y +
          ')"><rect width="' +
          w +
          '" height="' +
          h +
          '" rx="' +
          Math.min(w, h) * 0.09 +
          '" fill="var(--miniBg)" stroke="' +
          c +
          '" stroke-width="' +
          weight * 0.54 +
          '"/>' +
          [0.53, 0.8, 0.7, 0.45]
            .map(
              (f, j) =>
                '<rect x="' +
                w * 0.09 +
                '" y="' +
                h * (0.15 + j * 0.18) +
                '" width="' +
                w * f +
                '" height="' +
                (j ? h * 0.054 : h * 0.086) +
                '" rx="' +
                weight * 0.4 +
                '" fill="' +
                (j ? '#888a9b' : c) +
                '"/>'
            )
            .join('') +
          '</g>'
        );
      })
      .join('');
    return (
      '<div class="canvasPreview"><svg viewBox="' +
      view +
      '" aria-hidden="true">' +
      lines +
      tiles +
      '</svg></div><div class="childCount">' +
      p.topics +
      ' 个主题' +
      (p.children ? ' · ' + p.children + ' 个子画布' : '') +
      '</div>'
    );
  }

  function starter() {
    const illustration = (key) => esc(subjects.find((s) => s.key === key).cover);
    dialog(
      '添加自由画布示例',
      '<div class="starterPreview"><img alt="" src="' +
        illustration('paris') +
        '"><img alt="" src="' +
        illustration('games') +
        '"></div><p class="summary">在「' +
        esc(folder) +
        '」创建 9 个主题笔记和 2 张子画布，在总览连好入口。同名文件会保留，新文件自动编号。</p>' +
        '<p class="summary">「去巴黎」「看书」等主题留在画布里。左侧会增加「出去玩」和「徒步路线」两张画布。</p>' +
        footer('createStarter', '添加示例')
    );
  }
  async function createStarter() {
    if (active !== 'home' || board().nodes.length || lock) return;
    await flush();
    const doc = await exampleCanvas(api.request, uid);
    await list();
    if (!session.path && board().path) throw Error('总览已在别处创建，请先刷新');
    const refs = await readRefs(decodeCanvas(doc));
    notes = refs.refs;
    mark();
    setBoardData(board(), { ...session.base, ...doc });
    dismiss();
    clearSelection();
    persist();
    await flush();
    await loadBoard(active, null, { fit: true });
    toast('示例已保存。点正文直接写，双击缩略图进入子画布');
  }

  // Blank lines between the text and the tasks that end it.
  function blanksBefore(n) {
    if (!n.body) return 0;
    const { text } = topicSource(n),
      rest = text.slice(text.lastIndexOf(n.body) + n.body.length);
    return Math.max(0, /^\n*/.exec(rest)[0].length - 1);
  }
  function taskList(n, style) {
    if (!n.tasks?.length) return '';
    const steps =
      style?.key === 'games' &&
      n.tasks.length === 16 &&
      n.tasks.every((t, i) => t.t === '第 ' + (i + 1) + ' 天');
    const check = (t, i) =>
      '<input type="checkbox" data-task="' +
      n.id +
      '" data-index="' +
      i +
      '" ' +
      (t.done ? 'checked' : '') +
      ' ' +
      (lock ? 'disabled' : '') +
      ' title="' +
      esc(t.t) +
      '" aria-label="' +
      esc(t.t) +
      '">';
    if (steps)
      return (
        '<div class="dailyHead">游戏进度<span>' +
        n.tasks.filter((t) => t.done).length +
        ' / 16 天</span></div><div class="dailySteps">' +
        n.tasks.map(check).join('') +
        '</div>'
      );
    return (
      '<div class="tasks" style="--gap:' +
      blanksBefore(n) +
      '">' +
      n.tasks
        .map(
          (t, i) =>
            '<div class="md-task' + (t.done ? ' done' : '') + '">' + check(t, i) + '<span>' + renderInline(t.t) + '</span></div>'
        )
        .join('') +
      '</div>'
    );
  }

  function drawNodes() {
    const ns = displayed();
    drawnDay = dateStr(new Date());
    $('#cards').innerHTML = ns.map(nodeHTML).join('');
    placeReader();
    if (!ns.length && filter() !== 'all') {
      $('#cards').innerHTML =
        '<div class="blankBoard">' +
        ic('layout-dashboard', 33) +
        '<h3>' +
        (filter() === 'done' ? '还没有已完成的主题' : '当前没有未完成的主题') +
        '</h3><div>' +
        btn('showAll', '', '显示全部', 'plain', '显示全部') +
        '</div></div>';
      return;
    }
    if (!ns.length)
      $('#cards').innerHTML =
        '<div class="blankBoard">' +
        ic('workflow', 42) +
        '<h3>' +
        esc(board().title) +
        '</h3><p>双击空白处写下第一张卡片，或从已有画布开始。</p><div>' +
        btn('add', 'plus', '新建主题', 'primary', '新建主题') +
        btn('attachBoard', 'layers', '关联已有画布', 'plain', '关联已有画布') +
        '</div>' +
        (active === 'home' ? btn('starter', 'sparkles', '添加自由画布示例', 'starter', '添加示例画布') : '') +
        '</div>';
  }
  // Focus mode moves the card itself, not a copy, into a layer over the canvas, so ticking,
  // editing and saving work there exactly as on the board.
  const readable = (n) => n && !n.topic && !['group', 'unknown'].includes(n.kind);
  function placeReader() {
    // A redraw puts the new card on the board, ahead of an old one still in the layer.
    const card = reading && $('.node[data-id="' + reading + '"]');
    const top = $('#reader .nbody')?.scrollTop ?? readingTop;
    $('#reader')?.remove();
    if (reading && !card) leaveReading();
    app.classList.toggle('focusing', !!reading);
    if (!reading) return;
    const layer = host.ownerDocument.createElement('div');
    layer.id = 'reader';
    layer.className = readingFull ? 'full' : '';
    layer.style.setProperty('--readScale', readingScale);
    layer.innerHTML =
      '<div class="readerBar">' +
      btn(
        'focusFull',
        readingFull ? 'minimize-2' : 'maximize-2',
        readingFull ? '缩回放大窗口 ⇧⌘F' : '全屏 ⇧⌘F',
        '',
        readingFull ? '缩回' : '全屏'
      ) +
      btn('leaveFocus', 'x', '退出聚焦 Esc', '', '退出') +
      '</div>';
    layer.append(card);
    $('#stage').append(layer);
    card.querySelector('.nbody').scrollTop = readingTop = top;
  }
  function startReading(n) {
    endEdit();
    clearSelection();
    selection = [n.id];
    tool = 'pointer';
    reading = n.id;
    readingScale = 1;
    readingTop = 0;
    readingCam = { ...cam };
    render();
    $('#stage').focus({ preventScroll: true });
    editReading();
  }
  // Text you can type into here: cards, and whole Markdown notes from the vault.
  const editable = (n) =>
    n && !lock && (textCard(n) || (n.kind === 'file' && !n.subpath && /\.md$/i.test(n.file || '')));
  function editReading(point) {
    if (editable(node(reading))) openCard(node(reading), 'note', null, {}, point);
  }
  // The window itself grows to the whole screen; without the native side the card still fills the panel.
  function setReadingFull(full) {
    endEdit();
    readingFull = full;
    leftReading = Date.now();
    api.post({ action: 'canvasFull', full });
    placeReader();
    if (visible) editReading();
  }
  // Forget focus mode without drawing. Callers draw next.
  function leaveReading() {
    if (!reading) return;
    reading = '';
    if (readingCam) cam = readingCam;
    readingCam = null;
    leftReading = Date.now();
    if (readingFull) {
      readingFull = false;
      api.post({ action: 'canvasFull', full: false });
    }
  }
  function stopReading() {
    endEdit();
    leaveReading();
    render();
    $('#stage').focus({ preventScroll: true });
  }
  const readingKeys = { '=': 1.12, '+': 1.12, '-': 1 / 1.12, 0: 0 };
  function scaleReading(by) {
    const top = $('#reader .nbody').scrollTop;
    readingScale = by ? limit(readingScale * by, 0.7, 2.6) : 1;
    $('#reader').style.setProperty('--readScale', readingScale);
    $('#reader .nbody').scrollTop = top;
    editing?.view?.requestMeasure();
  }
  function help() {
    dialog(
      '画布操作指南',
      '<div class="guide">' +
        [
          [
            '开始',
            '双击空白处或按 N 输入主题名，回车写正文。双击标题改文件名，点正文直接编辑。点标题栏选中卡片，按住拖动移动。点外部或按 Esc 结束。新主题保存为独立的 Markdown 文件。',
          ],
          ['连接', '从卡片边缘圆点拖出连线，松在空白处可接新卡。双击线写标签，拖端点改接或拉到空白处断开。'],
          [
            '层级',
            '左栏只列画布。左侧加号创建独立画布，右上角添加子画布，双击缩略图进入。画布与主题分别标记完成。顶部仅筛选当前画布的卡片。',
          ],
          [
            '整理',
            '拖空白处框选，Shift 点选增减，G 分组。⌥ 拖动复制，Shift 拖动锁轴或等比缩放。按住空格暂时取消吸附。Delete 移除，⌘ Z 撤销，⇧ ⌘ Z 重做。',
          ],
          [
            '移动视野',
            '滚动平移，Shift 滚动横移，空格加拖动或中键拖动平移。⌘ 加滚轮缩放，⇧1 查看全部，⇧2 查看所选。',
          ],
          [
            '聚焦阅读',
            '编辑时按 ⇧⌘F，选中卡片时按 F，或点卡片右上角的放大按钮，打开就能写。再按 ⇧⌘F 全屏。⌘ + 和 ⌘ − 调字号。按 Esc 或点卡片外面退出，回到原来的视野。',
          ],
          ['时间标签', '编辑时输入 @，再输入「周二」「明天 15:00」「12/30」等，回车插入。⌘T 插入现在的时间。未完成的待办过期后标红。'],
          [
            '原文',
            '点整篇 Markdown 引用的正文直接修改源文件。旧文字卡改名后会转成独立主题，外部引用请在 Obsidian 改名。局部引用和媒体可在 Obsidian 打开。',
          ],
          [
            '周期笔记',
            '左侧日、周、月、年会在右边打开对应笔记。点主题画布回到原位置。可将选中文字或当前行摘为主题。',
          ],
          [
            '讨论与待办',
            '选择文字卡进入讨论。讨论和任务用 Markdown 保存在卡内。在正文末尾写 - [ ] 加空格和任务内容，即可勾选。',
          ],
          [
            '跨主题引用',
            '文字卡的「…」里选「引用到其他画布」。两边引用同一份 Markdown，移除一处不影响其他画布。',
          ],
          [
            '双向编辑',
            'Panel 与 Obsidian 使用同一份 .canvas。请等另一边保存后再改同一张卡。发生冲突时，点「处理」另存副本。列表里的文件来自当前库。',
          ],
        ]
          .map(([k, v]) => '<div><strong>' + k + '</strong><p>' + v + '</p></div>')
          .join('') +
        '</div>' +
        btn('dismiss', '', '知道了', 'primary wide', '知道了'),
      'helpdlg'
    );
  }
  function moreMenu(el) {
    menu(
      el,
      entries([
        ['newBoard', 'folder-plus', '新建独立画布'],
        ['addChild', 'canvas-plus', '添加子画布'],
        [
          'toggleBoard',
          board().done ? 'rotate-ccw' : 'done',
          board().done ? '画布改为未完成' : '标记画布完成',
          active,
        ],
        ['attachBoard', 'layers', '关联已有画布'],
        ['addFile', 'file-text', '引用库中笔记'],
        ['search', 'search', '搜索画布和卡片'],
        ['sync', 'rotate-ccw', '重新读取磁盘'],
        ['obsidian', 'external-link', '在 Obsidian 打开'],
        null,
        ['undo', 'undo-2', '撤销'],
        ['redo', 'redo-2', '重做'],
        ['snap', 'grid-3x3', snap ? '关闭网格吸附' : '开启网格吸附'],
        ['snapObjects', 'move', snapObjects ? '关闭卡片吸附' : '开启卡片吸附'],
        ['lock', lock ? 'lock-open' : 'lock', lock ? '退出只读' : '设为只读'],
        null,
        ['help', 'circle-help', '操作指南'],
      ])
    );
  }
  function nodeMenu(el, n, p) {
    menu(
      el,
      entries([
        ...(n.topic ? [['enter', 'arrow-up-right', '进入子画布', n.id]] : []),
        ...(n.kind !== 'group'
          ? [['toggleCard', isDone(n) ? 'rotate-ccw' : 'done', isDone(n) ? '改为未完成' : '标为已完成', n.id]]
          : []),
        ...(n.topic || (textCard(n) && !n.external) ? [['renameCard', 'pencil', '重命名文件', n.id]] : []),
        ...(n.file ? [['openFile', 'external-link', '在 Obsidian 打开', n.id]] : []),
        ...(textCard(n) || n.file?.toLowerCase().endsWith('.md') || ['group', 'link'].includes(n.kind)
          ? [['edit', 'pencil', '编辑卡片', n.id]]
          : []),
        ...(textCard(n)
          ? [
              ['discuss', 'message-circle', '打开讨论', n.id],
              ['share', 'layers-2', '引用到其他画布', n.id],
            ]
          : []),
        ['connect', 'spline', '连接卡片', n.id],
        ['color', 'palette', '更改颜色', n.id],
        ['focus', 'maximize-2', readable(n) ? '聚焦阅读' : '聚焦卡片', n.id],
        n.kind === 'group' ? ['ungroup', 'ungroup', '取消分组', n.id] : ['duplicate', 'copy', '复制卡片', n.id],
        null,
        ['delete', 'trash-2', n.file ? '仅移除引用' : '移除卡片', n.id],
      ]),
      p
    );
  }
  let filePoint = null;
  function findFile(kind, pos) {
    filePoint = pos;
    const isBoard = kind === 'canvas';
    const paths = isBoard
      ? Object.values(db.boards)
          .map((b) => b.path)
          .filter((p) => p && p !== board().path)
      : api.files();
    dialog(
      isBoard ? '关联已有画布' : '引用库中笔记',
      '<input type="text" id="lookup" placeholder="按名称或文件夹搜索…"><div id="results"></div>'
    );
    const run = () => {
      const q = $('#lookup').value.trim().toLowerCase();
      $('#results').innerHTML =
        paths
          .filter((p) => p.toLowerCase().includes(q))
          .slice(0, 80)
          .map((p) => btn('ref', isBoard ? 'layers' : 'file-text', p, '', esc(p), scopedVal(p)))
          .join('') || '<p class="emptytip">没有匹配的文件</p>';
    };
    $('#lookup').oninput = run;
    run();
  }
  function addFile(path, pos) {
    const isTopic = /\.canvas$/i.test(path);
    mark();
    let n = addNode(
      {
        kind: isTopic ? 'topic' : 'file',
        file: path,
        title: pathTitle(path).replace(/\.md$/i, ''),
        body: path,
        icon: isTopic ? 'layers' : 'file-text',
        ...(isTopic ? { topic: pathKey(path) } : {}),
        w: 316,
        h: isTopic ? 236 : 198,
      },
      pos
    );
    made(n);
    loadImages();
  }
  let boardForm = null;
  function createBoard(nested = false, pos = null) {
    boardForm = { nested, pos };
    dialog(
      nested ? '添加子画布' : '新建独立画布',
      '<input id="topicTitle" type="text" maxlength="68" placeholder="画布名称" aria-label="画布名称">' +
        '<p class="formHint">' +
        (nested ? '在「' + esc(board().title) + '」中放入子画布入口。' : '出现在左侧画布列表中。') +
        '文件保存在 ' +
        esc(folder) +
        '，重名时会自动编号。</p>' +
        footer('saveTopic', '创建并进入')
    );
  }
  async function saveTopic() {
    if (!boardForm || !$('#topicTitle') || lock) return;
    const { nested, pos } = boardForm;
    const title = $('#topicTitle').value.trim();
    if (!title) return toast('请填写画布名称');
    await flush();
    if (!db.boards.home.path && title.replace(/\.canvas$/i, '') === '主题总览')
      return toast('当前总览使用此名称，请换一个名称');
    const created = await api.request({ op: 'create', name: title });
    db.boards[created.path] = makeEntry(created.path);
    catalog.push(created.path);
    boardFold.todo = false;
    boardForm = null;
    if (nested) {
      addFile(created.path, pos);
      await flush();
      trail.push(active);
    } else trail = [];
    await loadBoard(created.path, null, { data: created });
  }
  function setFilter(next) {
    if (!['todo', 'all', 'done'].includes(next)) return;
    endEdit();
    clearSelection();
    tool = 'pointer';
    inspecting = '';
    cardFilters[active] = next;
    render(true);
  }
  function toggleCard(n) {
    if (!n || n.kind === 'group' || lock) return;
    if (n.topic) return toggleBoard(n.topic);
    const value = !isDone(n);
    let body;
    if (n.shared && managed(n)) {
      try {
        body = withStatus(encodeNote(n), value);
      } catch (e) {
        return toast(e.message);
      }
    }
    mark();
    if (body !== undefined) {
      hydrate(n, body);
      syncCard(n);
    } else n.panelDone = value;
    commit(filter() !== 'all');
  }
  function toggleBoard(key) {
    return exclusive(async () => {
      const b = db.boards[key];
      if (!b) throw Error('请先刷新画布列表');
      if (!b.path) {
        if (key !== active) throw Error('先打开这张画布再切换状态');
        persist();
      }
      await flush();
      const done = !b.done;
      const result = await api.request({ op: 'boardStatus', path: b.path, expected: !!b.done, done });
      listEpoch++;
      b.done = result.done;
      boardFold[b.done ? 'done' : 'todo'] = false;
      render(filter() !== 'all' && board().nodes.some((n) => n.topic === key));
    });
  }
  function boardOptions(key, el) {
    const b = db.boards[key];
    if (!b) return;
    menu(
      el,
      entries([
        ['toggleBoard', b.done ? 'rotate-ccw' : 'done', b.done ? '改为未完成' : '标为已完成', key],
        ...(b.path
          ? [
              ['renameBoard', 'pencil', '重命名画布', key],
              ['openBoard', 'external-link', '在 Obsidian 打开', key],
            ]
          : []),
      ])
    );
  }
  async function renameFile(old, name, n) {
    await flush();
    const markdown = /\.md$/i.test(old);
    if (markdown && (!n || !managed(n) || n.subpath))
      throw Error('外部引用请在 Obsidian 中改名，Panel 会跟随更新');
    if (!markdown && !old.startsWith(folder + '/')) throw Error('其他目录的画布请在 Obsidian 中改名');
    const version = markdown
      ? notes.get(old)?.version
      : old === session.path
        ? session.version
        : (await api.request({ op: 'read', path: old })).version;
    if (!version) throw Error('先读取文件再改名');
    let result;
    try {
      result = await api.request({ op: 'rename', path: old, version, name, canvas: session.path });
    } catch (error) {
      if (!markdown) {
        await list();
        if (loadedEntry !== board() || (session.path || null) !== (board().path || null))
          await loadBoard(active, null, { keepJournal: true });
        else render();
      }
      throw error;
    }
    listEpoch++;
    const path = result.path;
    if (path === old) return;
    const oldKey = pathKey(old);
    if (oldKey === 'home') homePath = folder + '/主题总览.canvas';
    const newKey = pathKey(path);
    const wasCurrent = old === session.path;
    const savedCamera = { ...cam };
    const nextTitle = pathTitle(path).replace(/\.md$/i, '');
    for (const b of Object.values(db.boards)) {
      for (const item of b.nodes)
        if (item.file === old) {
          item.file = path;
          if (item.topic) {
            item.topic = newKey;
            item.title = nextTitle;
          }
        }
    }
    if (!markdown) {
      const b = db.boards[oldKey];
      delete db.boards[oldKey];
      if (oldKey === 'home') db.boards.home = makeEntry(null, true);
      // Reclaim the virtual overview slot when renaming back to the default
      // filename. Never create a second entry for the same native document.
      db.boards[newKey] = { ...b, path, title: nextTitle };
      moveBoardState(oldKey, newKey);
      catalog = catalog.map((k) => (k === old ? path : k));
    }
    clearHistory();
    if (!session.path && !wasCurrent && loadedEntry === board()) {
      render();
      return;
    }
    const keepView = wasCurrent || loadedEntry === board();
    await loadBoard(active, null, { keepRefs: true, keepJournal: true, fit: !keepView });
    if (keepView) cam = savedCamera;
    render();
    if (n && node(n.id) && !journalOpen) choose(n.id);
    toast(result.warning || '已更名为「' + nextTitle + '」');
  }
  function startName(item, fresh = false, boardKey = null, wire = null) {
    if (lock) return;
    endEdit();
    if (boardKey === null && !fresh && item.file && !item.topic && !managed(item))
      return toast('外部引用请在 Obsidian 中改名');
    const root =
      boardKey !== null
        ? $$('.side .boardRow').find((e) => e.dataset.key === boardKey)
        : $('.node[data-id="' + item.id + '"]');
    if (!root) return;
    const target = root.querySelector(boardKey !== null ? '.boardItem span' : '.titleText');
    if (!target) return;
    if (boardKey === null && cam.z < 0.7) reveal(item);
    const input = host.ownerDocument.createElement('input');
    const title = boardKey !== null ? item.title : titleOf(item);
    input.type = 'text';
    input.className = 'inlineEditor topicInput';
    input.maxLength = 68;
    input.setAttribute('aria-label', boardKey !== null ? '画布文件名' : '主题文件名');
    input.value = title;
    input.spellcheck = false;
    const current = (editing = {
      type: 'name',
      id: item.id,
      boardKey,
      fresh,
      input,
      wire,
      item,
      target,
      title,
    });
    if (boardKey !== null) {
      root.classList.add('naming');
      root.prepend(input);
    } else {
      root.classList.add('editing', 'naming');
      target.replaceChildren(input);
    }
    floating();
    input.focus({ preventScroll: true });
    input.select();
    input.addEventListener('blur', () => {
      if (editing === current) endEdit();
    });
  }
  function finishName(current, action) {
    const { input, fresh, boardKey, target, wire, title } = current;
    const item = fresh ? current.item : boardKey !== null ? db.boards[boardKey] : node(current.id);
    let value = input.value.trim();
    const isBoard = boardKey !== null || item?.topic;
    value = value.replace(isBoard ? /\.canvas$/i : /\.md$/i, '').trim();
    const cancel = action === 'cancel' || (!value && !fresh);
    input.closest('.naming')?.classList.remove('naming', 'editing');
    input.remove();
    target.textContent = item?.file ? titleOf(item) : title;
    if (!item) return;
    if (fresh) {
      if (cancel || (!value && action !== 'enter')) {
        clearSelection();
        drawNodes();
        paint();
        return;
      }
      item._newTopic = value || '新主题';
      mark();
      board().nodes.push(item);
      if (wire && node(wire.id)) connect(node(wire.id), item, wire.side);
      selection = [item.id];
      persist();
      const el = $('.node[data-id="' + item.id + '"]');
      if (el) {
        el.querySelector('.titleText').textContent = titleOf(item);
        const label = el.querySelector('.filename');
        if (label)
          label.outerHTML = '<span class="filename">' + ic('file-text', 14) + esc(titleOf(item)) + '.md</span>';
      }
      const f = $('.filters');
      if (f) f.outerHTML = filtersHTML();
      paint();
      if (action === 'enter') startText(item, true);
      return;
    }
    if (cancel || value === title) {
      floating();
      return;
    }
    if (item._newTopic && creating.has(item.id)) {
      // Don't mutate the provisional object after its name is on the wire.
      // Wait for the native file node to be on disk, then rename the real file.
      exclusive(async () => {
        await flush();
        const live = node(item.id);
        if (live?.file) await renameFile(live.file, value, live);
      });
      return;
    }
    if (isBoard || item.file) {
      const old = boardKey !== null ? item.path : item.file;
      if (old) exclusive(() => renameFile(old, value, boardKey !== null ? null : item));
      return;
    }
    if (!textCard(item)) return;
    // The first deliberate rename promotes an embedded Obsidian text card.
    mark();
    item._newTopic = value;
    item.title = '';
    target.textContent = value;
    persist();
    floating();
    flush().catch(() => {});
  }
  function newTopic(pos, props, wire) {
    if (filter() === 'done') cardFilters[active] = 'all';
    if (journalOpen) api.flushNote();
    journalOpen = drawer = false;
    inspecting = '';
    tool = 'pointer';
    clearSelection();
    dismiss();
    render();
    const item = addNode({ kind: 'note', _embedded: true, _newTopic: '新主题', w: 326, h: 224, ...props }, pos);
    board().nodes.pop();
    $('#cards .blankBoard')?.remove();
    $('#cards').insertAdjacentHTML('beforeend', nodeHTML(item));
    reveal(item);
    startName(item, true, null, wire);
  }
  const creating = new Map();
  async function prepareTopics() {
    // The inline editor is usable while the bridge allocates a filename.
    // Do not commit a transient filename or text placeholder to a canvas.
    let draft;
    while ((draft = board().nodes.find((n) => n._newTopic))) {
      const id = draft.id;
      const request = creating.get(id) || {
        op: 'noteCreate',
        createId: uid(),
        name: draft._newTopic,
        topic: true,
        done: isDone(draft),
        body: encodeNote(draft),
      };
      creating.set(id, request);
      const submitted = request.body;
      const result = await api.request(request);
      creating.delete(id);
      const ref = { base: result.body, body: result.body, version: result.version };
      notes.set(result.path, ref);
      for (const stack of [historyBack, historyNext]) {
        for (let i = 0; i < stack.length; i++) {
          if (!stack[i].includes('"_newTopic"')) continue;
          const saved = JSON.parse(stack[i]);
          saved.nodes = saved.nodes.map((n) => (n.id === id && n._newTopic ? asFile(n, result, submitted) : n));
          stack[i] = JSON.stringify(saved);
        }
      }
      const current = node(id);
      if (!current?._newTopic) continue;
      const ready = asFile(current, result, submitted);
      board().nodes[board().nodes.indexOf(current)] = ready;
      ref.body = encodeNote(ready);
      if (editing?.type === 'text' && editing.id === id) editing.source = topicSource(ready);
      const el = $('.node[data-id="' + id + '"]');
      if (el) {
        if (!editing && !drag) el.outerHTML = nodeHTML(ready);
        else {
          const title = el.querySelector('.titleText'),
            foot = el.querySelector('.cardFoot');
          if (title && !title.querySelector('input')) title.textContent = titleOf(ready);
          if (foot) foot.outerHTML = statusBar(ready);
        }
      }
    }
  }

  function shareDialog(n) {
    if (!textCard(n)) return;
    selection = [n.id];
    edgeSel = '';
    const rows = Object.entries(db.boards)
      .filter(([id, b]) => id !== active && b.path)
      .map(
        ([id, b]) =>
          '<button data-act="shareTo" ' +
          scopedVal(id) +
          ' style="--tone:' +
          tint(b.color) +
          '" title="' +
          esc(b.path) +
          '">' +
          ic(b.icon) +
          '<span>' +
          esc(b.title) +
          '</span>' +
          ic('arrow-up-right', 16) +
          '</button>'
      );
    dialog(
      '引用到其他画布',
      '<p class="summary">首次引用会把这张卡存成 ' +
        esc(folder) +
        '/Panel Cards 里的 Markdown 笔记。两处都能改正文和讨论，位置分别保存。</p><div class="shareList">' +
        (rows.join('') || '<p class="emptytip">请先创建另一张画布</p>') +
        '</div>'
    );
  }
  async function shareTo(n, id) {
    const target = db.boards[id];
    if (!textCard(n) || !target?.path) return;
    await flush();
    n = node(n.id);
    if (!textCard(n)) {
      dismiss();
      return toast('请重新选择要引用的卡片');
    }
    const data = await api.request({ op: 'read', path: target.path });
    const dest = decodeCanvas(data.doc);
    if (!n.shared) {
      const file = await api.request({
        op: 'noteCreate',
        name: titleOf(n),
        body: encodeNote(n),
        topic: true,
        done: isDone(n),
      });
      notes.set(file.path, { base: file.body, body: file.body, version: file.version });
      n.file = file.path;
      hydrate(n, file.body);
      clearHistory();
      persist();
      await flush();
    }
    let found = dest.nodes.find((t) => t.file === n.file);
    if (!found) {
      const rect = bounds(dest.nodes);
      found = {
        id: uid(),
        kind: 'file',
        file: n.file,
        x: rect.x + rect.w + 60,
        y: rect.y,
        w: n.w,
        h: n.h,
        color: n.color,
      };
      dest.nodes.push(found);
      const result = await api.request({
        op: 'save',
        path: target.path,
        base: data.doc,
        doc: encodeCanvas(dest),
      });
      if (result.conflict) throw Error('目标画布也在修改，请重新引用');
      Object.assign(data, result);
    }
    trail.push(active);
    await loadBoard(id, found.id, { data });
    toast(data.warning || '两张画布已引用同一份笔记');
  }
  function extract() {
    const ref = stamp(date, period),
      body = api.selection(ref);
    if (!body) return toast('请在当前笔记中选取文字，或将光标移到有字的一行');
    return exclusive(async () => {
      const data = await api.request({ op: 'periodic', date: ref });
      openCard(null, 'note', null, {
        title: ref + ' · ' + periodNames[period] + '摘录',
        body,
        source: { date: dateStr(date), label: ref, period, path: data.path },
      });
    });
  }
  function pickFile() {
    const f = $('#file');
    f.value = '';
    f.click();
  }
  async function loadFile(f, pos) {
    if (!f || lock || busy) return;
    if (f.size > 20 * 1024 * 1024) return toast('附件需小于 20 MB');
    if (/\.canvas$/i.test(f.name)) return toast('请在「关联已有画布」中选取库内的 .canvas');
    return exclusive(async () => {
      const data = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(Error('读取附件失败'));
        r.onload = () => resolve(r.result.split(',')[1]);
        r.readAsDataURL(f);
      });
      const result = await api.attach(f.name || '', 'png', data);
      if (!result.vaultPath) throw Error('附件未保存在笔记库内');
      addFile(result.vaultPath, pos);
    });
  }

  function periodTabs() {
    return (
      '<div class="periods">' +
      Object.entries(names)
        .map(
          ([k, v]) =>
            '<button data-period="' +
            esc(k) +
            '" aria-pressed="' +
            (journalOpen && k === period) +
            '" title="' +
            periodNames[k] +
            '">' +
            v +
            '</button>'
        )
        .join('') +
      '</div>'
    );
  }
  function sidebarHTML() {
    const t = journalOpen ? period : 'day';
    const d = journalOpen ? date : now();
    const label = { day: '今日日记', week: '本周记录', month: '本月记录', year: '今年记录' }[t];
    const caption = stamp(d, t) === stamp(now(), t) ? label : periodNames[t];
    return (
      '<aside class="side"><div class="brand">' +
      logo +
      'Panel' +
      btn('side', 'panel-left-close', '收起侧栏') +
      '</div>' +
      '<div class="sideScroll"><button data-act="search" class="search">' +
      ic('search', 16) +
      '搜索画布或主题<kbd>⌘ K</kbd></button>' +
      '<section class="calendar"><div class="sectionlabel">周期笔记</div>' +
      periodTabs() +
      '<button class="journalShortcut" data-act="journal">' +
      ic('calendar-days', 16) +
      caption +
      '<small>' +
      esc(t === 'day' ? shortDate(d) : stamp(d, t)) +
      '</small>' +
      ic('chevron-right', 13) +
      '</button></section>' +
      '<section class="topicNav"><div class="boardsLabel">' +
      btn('workspace', 'layout-dashboard', '回到主题画布', journalOpen ? '' : 'on', '主题画布') +
      btn('sortBoards', 'sort', '画布排序') +
      btn('newBoard', 'plus', '新建独立画布') +
      '</div>' +
      boardList() +
      '</section></div>' +
      bottom() +
      '</aside>'
    );
  }

  function bottom() {
    return (
      '<div class="sideFoot"><span id="stored">' +
      statusText() +
      '</span>' +
      btn('help', 'circle-help', '操作指南') +
      '</div>'
    );
  }

  function inspector() {
    const n = node(inspecting);
    if (!n) return '';
    return (
      '<section class="inspector"><div class="insHead">' +
      ic('messages-square') +
      '卡片讨论' +
      btn('closeInspect', 'x', '收起讨论') +
      '</div><div class="contextCard" style="--tone:' +
      tint(n.color) +
      '"><div><strong>' +
      esc(titleOf(n)) +
      '</strong>' +
      btn('edit', 'pencil', '编辑卡片', '', '', scopedVal(n.id)) +
      '</div><p>' +
      esc(n.body || n.file || n.url || '') +
      '</p></div>' +
      '<div class="discussion"><div class="label">讨论记录 <small>' +
      (n.comments || []).length +
      '</small></div>' +
      ((n.comments || [])
        .map(
          (c, i) =>
            '<div class="comment"><span class="avatar">' + (i + 1) + '</span><div>' + esc(c) + '</div></div>'
        )
        .join('') || '<p class="emptytip">还没有讨论，记下第一个问题吧。</p>') +
      '</div><div class="composer"><textarea id="reply" rows="3" placeholder="继续这张卡片的讨论…" aria-label="讨论内容">' +
      esc(drafts.get(active)?.get(inspecting) || '') +
      '</textarea><div><small>⌘ ↵ 记下</small>' +
      btn('send', 'arrow-up', '记下讨论', 'primary') +
      '</div></div></section>'
    );
  }
  function toolbox() {
    const toolBtns = [
      ['pointer', 'mouse-pointer-2', '选择与移动 V'],
      ['pan', 'hand', '抓手 H'],
      ['connect', 'spline', '连接两张卡片 L'],
      ['group', 'group', '分组 G'],
      ['add', 'square-plus', '新建主题 N'],
      ['sticky', 'sticky-note', '新建便签 S'],
      ['addFile', 'file-text', '添加库内笔记'],
      ['image', 'image', '添加图片或文件'],
      ['link', 'link-2', '添加网页'],
    ];
    return (
      '<div class="dock">' +
      toolBtns
        .map(([a, i, t], k) => ([2, 4].includes(k) ? '<i></i>' : '') + btn(a, i, t, a === tool ? 'on' : ''))
        .join('') +
      '</div>' +
      '<div class="zoomBox">' +
      btn('minus', 'minus', '缩小') +
      btn('resetZoom', '', '重置缩放', 'percent', '100%') +
      btn('plus', 'plus', '放大') +
      '<i></i>' +
      btn('fit', 'scan', '适应画布 ⇧1') +
      '</div><div id="mini" title="点击小地图定位"></div>' +
      '<div id="hint"></div><div id="floating"></div>' +
      (lock ? btn('lock', 'lock', '取消只读', 'lock', '只读') : '')
    );
  }

  const drafts = new Map();
  function setDraft(text) {
    if (!text) {
      const bucket = drafts.get(active);
      if (bucket) {
        bucket.delete(inspecting);
        if (!bucket.size) drafts.delete(active);
      }
    } else {
      if (!drafts.has(active)) drafts.set(active, new Map());
      drafts.get(active).set(inspecting, text);
    }
  }
  function render(fitNow = false) {
    if (editing) {
      needsRefresh = true;
      return;
    }
    if (!opened || !board()) return;
    const sideY = $('.sideScroll')?.scrollTop || 0;
    readingTop = $('#reader .nbody')?.scrollTop ?? readingTop;
    closePop();
    const visibleIds = new Set(displayed().map((n) => n.id));
    selection = selection.filter((id) => visibleIds.has(id));
    if (!visibleIds.has(inspecting) || !textCard(node(inspecting))) inspecting = '';
    if (edgeSel && (!visibleIds.has(edge(edgeSel)?.a) || !visibleIds.has(edge(edgeSel)?.b))) edgeSel = '';
    if (pending && !visibleIds.has(pending)) pending = '';
    const hasSide = sidebar && !small(),
      showInspect = !!inspecting && !journalOpen;
    app.className =
      'freeCanvas' +
      (hasSide ? ' withside' : '') +
      (showInspect ? ' withInspect' : '') +
      (journalOpen ? ' reading' : '');
    app.innerHTML =
      (hasSide ? sidebarHTML() : '') +
      '<div class="shell">' +
      controls() +
      '<div class="workspace"><div id="stage" tabindex="0" aria-label="自由画布"><div id="world"><svg id="wires" xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg><div id="cards"></div><svg id="guides" width="1" height="1"></svg></div><div id="rubber"></div></div>' +
      toolbox() +
      '</div>' +
      (journalOpen ? journal() : '') +
      '</div>' +
      (showInspect ? inspector() : '') +
      (drawer && small()
        ? '<div class="scrim" data-act="closeDrawer"></div><div class="flyleft">' + sidebarHTML() + '</div>'
        : '');
    if ($('.sideScroll')) $('.sideScroll').scrollTop = sideY;
    if (journalOpen) {
      const ref = stamp(date, period);
      if (shownNote !== ref) {
        shownNote = ref;
        api.loadNote(ref);
      }
      updateJournal();
      api.measure();
    } else if (shownNote) {
      api.flushNote();
      shownNote = '';
    }
    drawNodes();
    if (fitNow) fit();
    else paint();
    if ($('.discussion')) $('.discussion').scrollTop = $('.discussion').scrollHeight;
  }
  function nodeHTML(n) {
    const kind = n.kind,
      topic = !!n.topic,
      st = kind === 'sticky' || n.sticky,
      group = kind === 'group';
    const style = subjects.find((s) => s.key === n._item?.raw.panelStyle);
    const cover = media.get(n.file);
    const art =
      style?.cover && textCard(n)
        ? '<img draggable="false" alt="" class="artwork" src="' + esc(style.cover) + '">'
        : '';
    const color = tint(n.color);
    const cl = [
      kind,
      n.sticky ? 'sticky' : '',
      n._newTopic ? 'draftTopic' : '',
      topic ? 'canvasChild' : '',
      style?.key || '',
      cover ? 'picture' : '',
      isDone(n) ? 'completed' : '',
      selection.includes(n.id) ? 'selected' : '',
      pending === n.id ? 'connecting' : '',
      n.id === inspecting ? 'focused' : '',
    ].join(' ');
    const more =
      (readable(n) ? btn('focus', 'maximize-2', '聚焦阅读 F', 'cardFocus', '', scopedVal(n.id)) : '') +
      btn('cardMenu', 'ellipsis', '卡片菜单', 'cardMenu', '', scopedVal(n.id));
    let content = '';
    if (group)
      content = '<div class="groupTitle">' + ic('group', 16) + esc(n.title || '分组') + more + '</div>';
    else {
      const icon = topic
        ? 'layout-dashboard'
        : style?.icon ||
          n.icon ||
          (st ? 'sticky-note' : kind === 'link' ? 'globe' : kind === 'file' ? 'file-text' : 'notebook-text');
      const header =
        '<div class="nhead"><div class="topicTitle" title="' +
        esc(titleOf(n)) +
        ' · 双击改名">' +
        '<span class="picto">' +
        ic(icon, 19) +
        '</span><span class="titleText">' +
        esc(titleOf(n)) +
        '</span></div>' +
        stateButton(n) +
        more +
        '</div>';
      const banner = cover ? '<img draggable="false" alt="" class="banner" src="' + esc(cover) + '">' : '';
      const body = topic
        ? cover
          ? banner
          : previewHTML(n)
        : n.url
          ? btn('url', 'link', n.url, 'webLink', esc(n.url), scopedVal(n.id))
          : textCard(n)
            ? art +
              '<div class="md-preview">' +
              (n.shared && n.title ? '<h3>' + esc(n.title) + '</h3>' : '') +
              (renderMarkdown(n.body || '', { locked: lock }) ||
                (!n.tasks?.length && !n.title ? '<span class="placeholder">点这里写下内容…</span>' : '')) +
              '</div>'
            : banner || '<div class="maintext">' + esc(n.body) + '</div>';
      const tasks = taskList(n, style);
      content =
        '<div class="paper"><div class="ninner">' +
        header +
        '<div class="nbody">' +
        body +
        tasks +
        '</div>' +
        statusBar(n) +
        '</div></div>';
    }

    const ports = ['left', 'right', 'top', 'bottom']
      .map(
        (p) =>
          '<span class="port ' + p + '" data-port="' + p + '" title="拖动连线，松开在空白处新建卡片"></span>'
      )
      .join('');
    return (
      '<article class="node ' +
      cl +
      '" data-id="' +
      n.id +
      '" tabindex="0" aria-label="' +
      esc(titleOf(n)) +
      '" style="--tone:' +
      color +
      ';left:' +
      n.x +
      'px;top:' +
      n.y +
      'px;width:' +
      n.w +
      'px;height:' +
      n.h +
      'px">' +
      content +
      ports +
      resizeHandles() +
      '</article>'
    );
  }
  const sideVector = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
  function anchor(n, s) {
    const [dx, dy] = sideVector[s];
    return [n.x + (n.w * (1 + dx)) / 2, n.y + (n.h * (1 + dy)) / 2];
  }
  function bezier(a, b, as, bs) {
    let v = sideVector[as],
      u = sideVector[bs],
      dx = Math.abs(a[0] - b[0]),
      dy = Math.abs(a[1] - b[1]);
    const arm = (d) => Math.max(34, Math.min(280, d * 0.51 + Math.min(42, (dx + dy - d) * 0.15)));
    let p = [a[0] + v[0] * arm(dx), a[1] + v[1] * arm(dy)],
      q = [b[0] + u[0] * arm(dx), b[1] + u[1] * arm(dy)];
    return {
      path: 'M' + a + ' C' + p + ' ' + q + ' ' + b,
      mid: a.map((x, i) => (x + 3 * p[i] + 3 * q[i] + b[i]) / 8),
    };
  }
  function wires(only) {
    const lookup = new Map(displayed().map((n) => [n.id, n]));
    let svg = board()
      .edges.map((e) => {
        if (drag?.relink === e.id && drag.moved) return '';
        let f = lookup.get(e.a),
          t = lookup.get(e.b);
        if (!f || !t) return '';
        let a = anchor(f, e.as),
          b = anchor(t, e.bs),
          { path, mid } = bezier(a, b, e.as, e.bs);
        let sel = edgeSel === e.id,
          c = sel ? '#693cda' : tint(e.color);
        let svgEnd = (pt, side, arrow) => {
          if (!arrow) return '<circle cx="' + pt[0] + '" cy="' + pt[1] + '" r="3.3" fill="' + c + '"/>';
          return (
            '<path transform="translate(' +
            pt +
            ') rotate(' +
            { left: 0, right: 180, top: 90, bottom: 270 }[side] +
            ')" d="M-9 -4.7 -1 0 -9 4.7" fill="none" stroke="' +
            c +
            '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
          );
        };
        const label = e.label.length > 15 ? e.label.slice(0, 14) + '…' : e.label,
          lw = label.length * 13 + 16;
        return (
          '<g data-wire="' +
          e.id +
          '" class="wire ' +
          (sel ? 'sel' : '') +
          '"><path d="' +
          path +
          '" fill="none" stroke="transparent" stroke-width="18" /><path d="' +
          path +
          '" stroke="' +
          c +
          '" fill="none" stroke-width="' +
          (sel ? 3 : 1.85) +
          '" ' +
          (e.dashed ? 'stroke-dasharray="5 5"' : '') +
          '/>' +
          (lock
            ? ''
            : [
                [a, e.as, 'a'],
                [b, e.bs, 'b'],
              ]
                .map(([pt, side, k]) => {
                  const v = sideVector[side];
                  return (
                    '<circle class="wireEnd" data-end="' +
                    k +
                    '" cx="' +
                    (pt[0] + v[0] * 21) +
                    '" cy="' +
                    (pt[1] + v[1] * 21) +
                    '" r="6.3" stroke="' +
                    c +
                    '" stroke-width="2"/>'
                  );
                })
                .join('')) +
          svgEnd(a, e.as, ['back', 'both'].includes(e.dir)) +
          svgEnd(b, e.bs, ['forward', 'both'].includes(e.dir)) +
          (label
            ? '<g transform="translate(' +
              mid +
              ')"><rect x="' +
              -lw / 2 +
              '" y="-11" width="' +
              lw +
              '" height="22" rx="6" fill="#fdfdfe"/><text text-anchor="middle" y="4.6" font-size="13" fill="' +
              c +
              '">' +
              esc(label) +
              '</text></g>'
            : '') +
          '</g>'
        );
      })
      .join('');
    if (drag?.type === 'wire' && drag.end) {
      const a = anchor(node(drag.id), drag.side),
        d = bezier(a, drag.end, drag.side, opp(drag.side));
      svg +=
        '<path d="' + d.path + '" stroke="#805be1" stroke-width="2.3" fill="none" stroke-dasharray="7 4"/>';
    }
    if (only) {
      const patch = host.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
      patch.innerHTML = svg;
      const sel = '[data-wire="' + only + '"]';
      const fresh = patch.querySelector(sel);
      if (fresh) $('#wires').querySelector(sel)?.replaceWith(fresh);
    } else $('#wires').innerHTML = svg;
  }
  function bounds(ns) {
    if (!ns.length) return { x: 0, y: 0, w: 0, h: 0 };
    let x = Math.min(...ns.map((n) => n.x)),
      y = Math.min(...ns.map((n) => n.y));
    return { x, y, w: Math.max(...ns.map((n) => n.x + n.w)) - x, h: Math.max(...ns.map((n) => n.y + n.h)) - y };
  }
  function size() {
    let r = $('#stage').getBoundingClientRect();
    return { w: r.width, h: r.height, l: r.left, t: r.top };
  }
  const limit = (v, l, h) => Math.max(l, Math.min(h, v));
  function fit(ns = displayed(), focus = false) {
    const r = size(),
      b = bounds(ns),
      top = innerWidth <= 975 || ns.some((n) => n.kind === 'group') ? 55 : 25,
      bottom = compact() ? 70 : 88,
      gap = compact() ? 28 : Math.min(96, r.w * 0.082);
    let z = limit(
      Math.min((r.w - gap) / (b.w || 1), (r.h - bottom - top) / (b.h || 1)),
      0.025,
      focus ? 1.3 : 1.13
    );

    if (!ns.length) z = 1;
    cam = { z, x: r.w / 2 - (b.x + b.w / 2) * z, y: (r.h - bottom + top) / 2 - (b.y + b.h / 2) * z };
    paint();
  }
  let miniData;
  function minimap() {
    let target = $('#mini');
    if (!target?.offsetWidth) return;
    const r = size(),
      v = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: r.w / cam.z, h: r.h / cam.z },
      b = bounds([...displayed(), v]);
    const scale = Math.min(122 / b.w, 70 / b.h),
      ox = 69 - (b.x + b.w / 2) * scale,
      oy = 43 - (b.y + b.h / 2) * scale;
    miniData = { scale, ox, oy };
    const rect = (n, s) =>
      '<rect x="' +
      (ox + n.x * scale) +
      '" y="' +
      (oy + n.y * scale) +
      '" width="' +
      n.w * scale +
      '" height="' +
      n.h * scale +
      '" rx="2" ' +
      s +
      '/>';
    target.innerHTML =
      '<svg viewBox="0 0 138 86">' +
      displayed()
        .map((n) => rect(n, 'fill="' + tint(n.color) + '" opacity=".42"'))
        .join('') +
      rect(v, 'fill="#7959da" stroke="#977ce0" stroke-width="1" fill-opacity=".035"') +
      '</svg>';
  }
  function floating() {
    let t = $('#floating'),
      n = node(selection[0]),
      e = edge(edgeSel);
    const typing = editing && editing.type !== 'text';
    if (journalOpen || typing || reading || (!n && !e) || drag || lock || tool !== 'pointer') {
      t.innerHTML = '';
      return;
    }
    let f = n ? bounds(selection.map(node).filter(Boolean)) : null;
    let p = n ? [f.x + f.w / 2, f.y] : bezier(anchor(node(e.a), e.as), anchor(node(e.b), e.bs), e.as, e.bs).mid;
    const row =
      selection.length > 1
        ? [
            ['arrange', 'grid-3x3', '对齐和排列'],
            ['color', 'palette', '颜色'],
            ['duplicate', 'copy', '复制所选'],
            ['group', 'group', '编组'],
            ['focus', 'focus', '聚焦所选'],
            ['delete', 'trash-2', '移除所选'],
          ]
        : n
          ? [
              ...(n.topic ? [['enter', 'arrow-up-right', '进入子画布']] : []),
              ...(textCard(n) ? [] : [['edit', 'pencil', '编辑卡片']]),
              ...(readable(n) ? [['focus', 'maximize-2', '聚焦阅读 F']] : []),
              ['color', 'palette', '颜色'],
              ['connect', 'spline', '从此卡连线'],
              ...(n.kind === 'group'
                ? [['ungroup', 'ungroup', '取消分组']]
                : [
                    ['discuss', 'message-circle', '继续讨论'],
                    ['duplicate', 'copy', '复制卡片'],
                  ]),
              ['delete', 'trash-2', '移除卡片'],
            ]
          : [
              ['editEdge', 'pencil', '编辑连线文字'],
              ...(e.label ? [['clearLabel', 'x', '移除标签']] : []),
              ['direction', 'arrow-right-left', '切换方向'],
              ['color', 'palette', '连线颜色'],
              ['delete', 'trash-2', '移除连线'],
            ];
    const html = row
      .filter(([a]) => a !== 'discuss' || textCard(n))
      .map(([a, i, s]) => btn(a, i, s))
      .join('');
    // Pressing a button ends typing, which draws this again: keep the button for its click.
    if (t.dataset.row !== html || !t.firstChild) {
      t.innerHTML = html;
      t.dataset.row = html;
    }
    let r = size();
    t.style.left = limit(cam.x + p[0] * cam.z - t.offsetWidth / 2, 6, r.w - t.offsetWidth - 6) + 'px';
    t.style.top = limit(cam.y + p[1] * cam.z - (n?.kind === 'group' ? 83 : 52), 5, r.h - 50) + 'px';
  }
  function paint() {
    let { z, x, y } = cam;
    $('#world').style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')';
    let st = $('#stage');
    st.style.backgroundPosition = x + 'px ' + y + 'px';
    let pitch = 24 * z;
    while (pitch < 13) pitch *= 2;
    while (pitch > 34) pitch /= 2;
    st.style.backgroundSize = pitch + 'px ' + pitch + 'px';
    st.dataset.tool = tool;
    st.classList.toggle('locked', lock);
    $('.percent span').textContent = Math.round(z * 100) + '%';
    $('#hint').textContent =
      tool === 'connect'
        ? pending
          ? '选择另一张卡片，或点空白处新建'
          : '依次点两张卡片来连接'
        : tool === 'group'
          ? '拖动框选卡片来分组'
          : tool === 'pan'
            ? '拖动画布 · 按 V 恢复选择'
            : '';
    $$('.dock button').forEach((b) => b.classList.toggle('on', b.dataset.act === tool));
    $$('.history button').forEach(
      (b) => (b.disabled = !(b.dataset.act === 'undo' ? historyBack : historyNext).length)
    );
    wires();
    minimap();
    floating();
  }
  function zoom(k, cx, cy) {
    const r = size();
    cx ??= r.w / 2;
    cy ??= r.h / 2;
    let z = limit(cam.z * k, 0.025, 4);
    cam.x = cx - ((cx - cam.x) * z) / cam.z;
    cam.y = cy - ((cy - cam.y) * z) / cam.z;
    cam.z = z;
    paint();
  }
  function worldPos(x, y) {
    const r = size();
    return [(x - r.l - cam.x) / cam.z, (y - r.t - cam.y) / cam.z];
  }
  function centerPos() {
    let r = size();
    return worldPos(r.l + r.w / 2, r.t + r.h / 2);
  }
  function closePop() {
    pop.innerHTML = '';
  }
  function dismiss() {
    overlay.innerHTML = '';
    form = null;
  }
  function dialog(title, content, cls = '') {
    closePop();
    overlay.innerHTML =
      '<div class="veil"><div role="dialog" aria-modal="true" aria-label="' +
      esc(title) +
      '" class="dialog ' +
      cls +
      '"><div class="dlgTitle"><h2>' +
      esc(title) +
      '</h2>' +
      btn('dismiss', 'x', '关闭') +
      '</div>' +
      content +
      '</div></div>';
    const input = $('.dialog input:not([type=hidden]),.dialog textarea');
    if (input) {
      input.focus();
      input.select();
    } else $('.dialog button')?.focus();
  }
  function footer(act, label = '保存') {
    return (
      '<div class="dlgFoot">' +
      btn('dismiss', '', '取消', 'plain', '取消') +
      btn(act, '', '' + label, 'primary', label) +
      '</div>'
    );
  }
  function searchDialog() {
    dialog(
      '搜索全部主题',
      '<input type="text" id="query" placeholder="输入主题、卡片或讨论中的关键词…" autocomplete="off"><div id="results"></div>'
    );
    searchResults('');
  }
  function searchResults(v) {
    const term = v.toLowerCase().trim();
    let rows = [];
    for (let [k, b] of Object.entries(db.boards)) {
      if (b.title.toLowerCase().includes(term))
        rows.push(
          '<button data-board="' +
            esc(k) +
            '">' +
            ic(b.icon) +
            '<strong>' +
            esc(b.title) +
            '</strong><small>画布</small></button>'
        );
      for (let n of b.nodes) {
        let hay = [
          titleOf(n),
          n.title,
          n.body,
          n.detail,
          n.source?.label,
          ...(n.comments || []),
          ...(n.tasks || []).map((t) => t.t),
        ]
          .join(' ')
          .toLowerCase();
        if (hay.includes(term) && (!n.topic || term))
          rows.push(
            '<button data-find="' +
              n.id +
              '" data-in="' +
              esc(k) +
              '">' +
              ic('sticky-note', 16) +
              '<span>' +
              esc(titleOf(n)) +
              '</span><small>' +
              esc(b.title) +
              '</small></button>'
          );
      }
    }
    $('#results').innerHTML = rows.slice(0, 60).join('') || '<p class="emptytip">没有找到相关卡片</p>';
  }
  function menu(el, html, point) {
    const r = el?.getBoundingClientRect() || {
      left: point[0],
      top: point[1],
      bottom: point[1],
      right: point[0],
    };
    pop.innerHTML = '<div class="menu">' + html + '</div>';
    let m = pop.firstChild,
      ww = m.offsetWidth,
      hh = m.offsetHeight;
    m.style.left = limit(r.left, 8, innerWidth - ww - 8) + 'px';
    // From a card's toolbar it opens upwards, so it does not cover the card.
    const up = r.bottom + 7 + hh > innerHeight || (el?.closest('#floating') && r.top - hh - 7 >= 8);
    m.style.top =
      limit(up ? r.top - hh - 7 : r.bottom + 7, 8, innerHeight - hh - 8) + 'px';
  }
  const entries = (a) =>
    a
      .map((row) => (row ? btn(row[0], row[1], row[2], '', esc(row[2]), scopedVal(row[3] || '')) : '<hr>'))
      .join('');
  function colors(el) {
    menu(
      el,
      '<div class="colors">' +
        Object.entries(palette)
          .map(
            ([k, v], i) =>
              '<button title="' +
              ['紫', '蓝', '黄', '绿', '粉', '灰'][i] +
              '" data-act="applyColor" ' +
              scopedVal(k) +
              ' style="background:' +
              v +
              '"></button>'
          )
          .join('') +
        '</div>'
    );
  }
  // A single edit session owns the focus and one board undo step. Each edit
  // updates the model synchronously; autosave never needs to unmount the editor.
  let editing = null,
    lastCursor = null; // where typing just stopped, to carry on there when the card moves to focus mode
  function changeInline(session, text) {
    if (session.type === 'name' || editing !== session || session.composing || lock || session.value === text)
      return;
    const item = session.type === 'edge' ? edge(session.id) : node(session.id);
    if (!item) return;
    if (!session.marked) {
      mark();
      session.marked = true;
    }
    session.value = text;
    if (session.type === 'edge') item.label = text;
    else if (session.type === 'group') item.title = text;
    else {
      setSource(item, session.source.write(text));
    }
    persist();
  }
  function setSource(item, raw) {
    if (item.shared) {
      hydrate(item, raw);
      syncCard(item);
    } else {
      delete item.tasks;
      delete item.source;
      Object.assign(item, decodeNote(raw, true));
    }
  }
  function endEdit(focus = false, action = 'blur') {
    const current = editing;
    if (!current) return;
    if (current.type === 'name') {
      editing = null;
      finishName(current, action);
      if (focus && !editing) $('#stage')?.focus({ preventScroll: true });
      return;
    }
    current.composing = false;
    changeInline(current, current.view?.state.doc.toString() ?? current.input.value);
    editing = null;
    if (current.view)
      lastCursor = { id: current.id, at: current.view.state.selection.main.head, time: Date.now() };
    current.view?.destroy();
    current.input?.remove();
    const n = node(current.id);
    // Only replace the card that owned the editor. A click on another node
    // or on a toolbar must finish its pointerdown -> click sequence.
    if (n) {
      const el = $('.node[data-id="' + n.id + '"]');
      if (el) {
        const holder = host.ownerDocument.createElement('template');
        holder.innerHTML = nodeHTML(n);
        const next = holder.content.firstElementChild;
        const part = current.type === 'group' ? '.groupTitle' : '.nbody';
        el.className = next.className;
        el.querySelector(part)?.replaceWith(next.querySelector(part));
      }
      for (const peer of board().nodes)
        if (peer.shared && peer.file === n.file && peer !== n) {
          const other = $('.node[data-id="' + peer.id + '"]');
          if (other) {
            const holder = host.ownerDocument.createElement('template');
            holder.innerHTML = nodeHTML(peer);
            for (const key of ['.nbody', '.topicTitle']) {
              const old = other.querySelector(key),
                updated = holder.content.querySelector(key);
              if (old && updated) {
                old.innerHTML = updated.innerHTML;
              }
            }
          }
        }
      if (inspecting === n.id && $('.inspector')) {
        const pane = $('.inspector');
        // Preserve the discussion composer if the click was in the side pane.
        const summary = pane.querySelector('.contextCard');
        if (summary) {
          const tmp = host.ownerDocument.createElement('div');
          tmp.innerHTML = inspector();
          const next = tmp.querySelector('.contextCard');
          if (next) summary.replaceWith(next);
        }
      }
    }
    if (current.type === 'edge') wires(current.id);
    floating();
    if (focus) $('#stage')?.focus({ preventScroll: true });
    if (changed() && !saveError) flush().catch(() => {});
  }
  // The source position of the drawn character nearest to a point, or null when no text is drawn.
  function drawnOffset(body, source, point) {
    const texts = [],
      walk = host.ownerDocument.createTreeWalker(body, 4), // text nodes
      range = host.ownerDocument.createRange();
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('.placeholder,.dailyHead')) texts.push(walk.currentNode);
    // Prefer the line under the point, then the nearest character on it.
    const away = (r) =>
      Math.max(r.top - point.y, point.y - r.bottom, 0) * 1000 + Math.max(r.left - point.x, point.x - r.right, 0);
    let best = null;
    texts.forEach((text, index) => {
      range.selectNodeContents(text);
      const near = Math.min(...Array.from(range.getClientRects(), away));
      if (!best || near < best.near) best = { near, index };
    });
    const bottom = (t) => (range.selectNodeContents(t), range.getBoundingClientRect().bottom);
    if (!best || point.y > Math.max(...texts.map(bottom)))
      return null; // below everything: carry on at the end
    const text = texts[best.index];
    let offset = 0,
      least = Infinity;
    for (let i = 0; i < text.length; i++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      for (const r of range.getClientRects()) {
        const d = away(r);
        if (d >= least) continue;
        least = d;
        offset = i + (point.x > (r.left + r.right) / 2 ? 1 : 0);
      }
    }
    // A time chip words its tag differently; go to the nearer end of the tag.
    const tag = (t) => t.parentElement.closest('time')?.dateTime;
    const pieces = texts.map((t) => (tag(t) ? '@' + tag(t) : t.data));
    if (tag(text)) offset = offset > text.length / 2 ? pieces[best.index].length : 0;
    return sourceOffset(source, pieces, best.index, offset);
  }
  function startText(n, fresh, point) {
    const source = topicSource(n);
    if (cam.z < 0.7 && !reading) {
      const clicked = point && worldPos(point.x, point.y);
      reveal(n);
      if (clicked) {
        const r = size();
        point = { x: r.l + cam.x + clicked[0] * cam.z, y: r.t + cam.y + clicked[1] * cam.z };
      }
    }
    const box = $('.node[data-id="' + n.id + '"]');
    if (!box) return;
    const scroll = box.querySelector('.nbody')?.scrollTop || 0;
    const editor = host.ownerDocument.createElement('div');
    editor.className = 'inlineEditor';
    const drawn = point && drawnOffset(box.querySelector('.nbody'), source.text, point);
    box.classList.add('editing');
    box.querySelector('.nbody').replaceChildren(editor);
    const session = (editing = { type: 'text', id: n.id, source, value: source.text, marked: fresh });
    floating();
    const view = (session.view = api.cardEditor(editor, source.text, (text) => changeInline(session, text)));
    view.scrollDOM.scrollTop = scroll;
    const end = view.state.doc.length,
      kept = reading && lastCursor?.id === n.id && Date.now() - lastCursor.time < 600;
    const at = point ? drawn ?? end : kept ? Math.min(lastCursor.at, end) : end;
    // Opening a long note to read starts at its top, though typing goes to the end.
    if (at != null) view.dispatch({ selection: { anchor: at }, scrollIntoView: !point && (!reading || kept) });
    view.focus();
    // WebKit sometimes finishes the double click's native selection afterwards.
    requestAnimationFrame(() => {
      if (editing === session && !view.hasFocus) view.focus();
    });
  }
  function startLabel(item, type, fresh = false) {
    if (!item || lock) return;
    endEdit();
    const input = host.ownerDocument.createElement('input');
    input.type = 'text';
    input.className = 'inlineEditor ' + type + 'Input';
    input.spellcheck = false;
    const wire = type === 'edge';
    input.placeholder = wire ? '连线标签' : '分组名称';
    input.setAttribute('aria-label', input.placeholder);
    input.value = (wire ? item.label : item.title) || '';
    const current = (editing = { type, id: item.id, value: input.value, input, marked: fresh });
    if (wire) {
      const mid = bezier(anchor(node(item.a), item.as), anchor(node(item.b), item.bs), item.as, item.bs).mid;
      input.style.left = mid[0] + 'px';
      input.style.top = mid[1] + 'px';
      $('#world').append(input);
    } else {
      const heading = $('.node[data-id="' + item.id + '"] .groupTitle');
      heading.replaceChildren(input);
    }
    input.addEventListener('input', () => changeInline(current, input.value));
    floating();
    input.focus({ preventScroll: true });
    input.select();
  }
  document.addEventListener(
    'compositionstart',
    (ev) => {
      if (editing && ev.target.closest?.('.inlineEditor')) editing.composing = true;
    },
    true
  );
  document.addEventListener(
    'compositionend',
    (ev) => {
      const current = editing;
      if (!current || !ev.target.closest?.('.inlineEditor')) return;
      current.composing = false;
      queueMicrotask(() => {
        if (editing === current)
          changeInline(current, current.view?.state.doc.toString() ?? current.input.value);
      });
    },
    true
  );
  // This listener also sees the slotted CodeMirror journal.
  document.addEventListener(
    'pointerdown',
    (ev) => {
      if (editing && !ev.target.closest?.('.inlineEditor')) endEdit();
    },
    true
  );
  document.addEventListener(
    'keydown',
    (ev) => {
      if (
        !editing ||
        editing.composing ||
        !ev.target.closest?.('.inlineEditor') ||
        ev.isComposing ||
        ev.keyCode === 229
      )
        return;
      const mod = ev.metaKey || ev.ctrlKey,
        text = editing.type === 'text';
      if (text && mod && ev.shiftKey && ev.code === 'KeyF') {
        ev.preventDefault();
        ev.stopPropagation();
        if (reading) setReadingFull(!readingFull);
        else startReading(node(editing.id));
        return;
      }
      if (text && reading && mod && ev.key in readingKeys) {
        ev.preventDefault();
        ev.stopPropagation();
        scaleReading(readingKeys[ev.key]);
        return;
      }
      if (
        ev.key === 'Escape' ||
        (ev.key === 'Enter' && (editing.type !== 'text' || ev.metaKey || ev.ctrlKey))
      ) {
        if (ev.key === 'Escape' && $('.inlineEditor .cm-tooltip-autocomplete')) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (text && reading && ev.key === 'Escape') stopReading();
        else endEdit(true, ev.key === 'Escape' ? 'cancel' : 'enter');
      } else if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        retrySave();
        flush().catch(() => {});
      }
    },
    true
  );
  function openCard(n = null, kind = 'note', pos, extra = {}, point) {
    endEdit();
    if (n?.topic) return switchBoard(n.topic);
    if (lock) return toast('画布处于只读模式');
    if (n?.file && !n.shared) {
      if (n.subpath || !n.file.toLowerCase().endsWith('.md')) return openObsidian(n);
      const id = n.id;
      return exclusive(async () => {
        await flush();
        const target = node(id);
        if (!target || target.file !== n.file) return;
        const result = await api.request({ op: 'linkedRead', path: target.file, canvas: session.path });
        if (!visible || !opened) return;
        const ref = { body: result.body, base: result.body, version: result.version, linked: true };
        notes.set(target.file, ref);
        for (const item of board().nodes)
          if (item.file === target.file && !item.subpath) hydrate(item, ref.body);
        clearSelection();
        selection = [id];
        tool = 'pointer';
        drawNodes();
        paint();
        startText(target, false, point);
      });
    }
    if (n?.kind === 'unknown') return toast('该节点请在 Obsidian 编辑');
    if (n?.kind === 'group') return startLabel(n, 'group');
    if ((n?.kind || kind) === 'link') {
      form = { id: n?.id, pos };
      dialog(
        n ? '更改网址' : '添加网页',
        '<input type="url" id="cardBody" aria-label="网址" placeholder="https://…" value="' +
          esc(n?.url || extra.url || '') +
          '">' +
          footer('saveCard', n ? '更新' : '添加')
      );
      return;
    }
    if (!n) {
      const { wire, title, ...props } = extra;
      return newTopic(
        pos,
        {
          kind,
          color: kind === 'sticky' ? 'amber' : 'violet',
          _newTopic: title || (kind === 'sticky' ? '新便签' : '新主题'),
          ...props,
        },
        wire
      );
    }
    clearSelection();
    selection = [n.id];
    tool = 'pointer';
    refreshSel();
    startText(n, false, point);
  }
  function saveLink() {
    if (!form || lock) return;
    const url = $('#cardBody').value.trim();
    let title;
    try {
      const u = new URL(url);
      if (!/^https?:\/\//i.test(url) || u.username || u.password || /[\s<>"\\]/.test(url)) throw Error();
      title = u.hostname;
    } catch {
      return toast('请输入完整的 http 或 https 网址');
    }
    const n = node(form.id);
    mark();
    const props = { title, url, kind: 'link', body: url };
    made(n ? Object.assign(n, props) : addNode({ ...props, w: 292, h: 168 }, form.pos));
  }
  function freePos(w, h, pos) {
    if (pos) return [pos[0] - w / 2, pos[1] - h / 2];
    let [x, y] = centerPos(),
      nodes = board().nodes;
    function fits(a, b) {
      return !nodes.some(
        (n) =>
          n.kind !== 'group' && n.x < a + w + 25 && n.y < b + h + 25 && n.x + n.w > a - 25 && n.y + n.h > b - 25
      );
    }
    x -= w / 2;
    y -= h / 2;
    if (fits(x, y)) return [x, y];
    for (let i = 1; i < 16; i++)
      for (let j = 0; j < i * 10; j++) {
        let angle = (j * Math.PI * 2) / (i * 10) - Math.PI / 2,
          a = Math.round(x + Math.cos(angle) * i * 60),
          b = Math.round(y + Math.sin(angle) * i * 60);
        if (fits(a, b)) return [a, b];
      }
    return [x + 45, y + 45];
  }
  function addNode(values, pos) {
    let w = values.w || 285,
      h = values.h || 192,
      [x, y] = freePos(w, h, pos);
    const n = {
      kind: 'note',
      id: uid(),
      x: Math.round(x),
      y: Math.round(y),
      w,
      h,
      title: '',
      body: '',
      color: 'violet',
      comments: [],
      ...values,
    };
    board().nodes.push(n);
    return n;
  }
  function reveal(n) {
    const { w, h } = size();
    let z = cam.z;
    if (z < 0.72 || z * n.w > w - 40 || z * n.h > h - 150) {
      z = cam.z = Math.max(0.08, Math.min(1, (w - 42) / n.w, (h - 150) / n.h));
    }
    cam.x = limit(cam.x, 22 - n.x * z, w - 22 - (n.x + n.w) * z);
    cam.y = limit(cam.y, 55 - n.y * z, h - 95 - (n.y + n.h) * z);
    paint();
  }
  function commit(fitNow = false) {
    persist();
    render(fitNow);
  }
  function made(n) {
    syncCard(n);
    dismiss();
    clearSelection();
    tool = 'pointer';
    selection = [n.id];
    if (filter() !== 'all' && !displayed().includes(n)) cardFilters[active] = 'all';
    drawer = false;
    journalOpen = false;
    commit();
    reveal(n);
  }
  function showJournal() {
    endEdit();
    clearSelection();
    drawer = false;
    inspecting = '';
    journalOpen = true;
    space = false;
    tool = 'pointer';
    periodDates[period] = date;
    render();
  }
  function returnCanvas() {
    drawer = false;
    journalOpen = false;
    render();
    $('#stage')?.focus({ preventScroll: true });
  }
  function movePeriod(by, grid = false) {
    let t = grid ? (['day', 'week'].includes(period) ? 'month' : 'year') : period;
    let d = date;
    if (grid && period === 'year') by *= 12;
    if (['week', 'day'].includes(t)) date = addDays(d, (t === 'day' ? 1 : 7) * by);
    else {
      let a = new Date(
        d.getFullYear() + (t === 'year' ? by : 0),
        d.getMonth() + (t === 'month' ? by : 0),
        1,
        12
      );
      a.setDate(Math.min(d.getDate(), new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate()));
      date = a;
    }
    periodDates[period] = date;
    render();
  }
  function removeSel() {
    if (lock || (!selection.length && !edgeSel)) return;
    const restored = selection.map(node).some((n) => {
      const ref = notes.get(n?.file);
      return ref?.linked && ref.body !== ref.base && !hasSavedReference(n.file);
    });
    if (restored)
      return exclusive(async () => {
        await flush();
        removeSel();
      });
    mark();
    let b = board(),
      gone = new Set(selection);
    b.nodes = b.nodes.filter((n) => !gone.has(n.id));
    b.edges = b.edges.filter((e) => !gone.has(e.a) && !gone.has(e.b) && edgeSel !== e.id);
    clearSelection();
    commit();
    toast('已从画布移除，可撤销');
  }
  function groupSel() {
    const nodes = selection.map(node).filter((n) => n && n.kind !== 'group');
    if (!nodes.length) {
      setTool('group');
      return;
    }
    mark();
    const b = bounds(nodes);
    let n = addNode(
      { kind: 'group', title: '新分组', x: b.x - 26, y: b.y - 25, w: b.w + 52, h: b.h + 50 },
      [0, 0]
    );
    board().nodes.unshift(board().nodes.pop());
    made(n);
  }
  const opp = (s) => ({ right: 'left', left: 'right', top: 'bottom', bottom: 'top' })[s];
  function bestSide(a, b) {
    const dx = b.x + b.w / 2 - a.x - a.w / 2,
      dy = b.y + b.h / 2 - a.y - a.h / 2;
    return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'top' : 'bottom';
  }
  function connect(a, b, as, bs) {
    if (!a || !b || a === b) return;
    as = as || bestSide(a, b);
    bs = bs || opp(as);
    let edge = { id: uid(), a: a.id, b: b.id, as, bs, dir: 'forward', color: a.color || 'violet', label: '' };
    board().edges.push(edge);
    return edge;
  }
  function linkNow(a, b, s, t) {
    if (a === b || !node(a) || !node(b) || lock) return;
    mark();
    let e = connect(node(a), node(b), s, t);
    clearSelection();
    edgeSel = e.id;
    tool = 'pointer';
    commit();
  }
  function setTool(t, id) {
    tool = t;
    clearSelection();
    pending = t === 'connect' ? id || '' : '';
    drawNodes();
    paint();
  }
  function discuss(id) {
    if (!textCard(node(id))) return;
    inspecting = id;
    clearSelection();
    drawer = journalOpen = false;
    render(!small());
    $('#reply')?.focus();
  }
  function send() {
    const n = node(inspecting),
      v = $('#reply').value.trim();
    if (!v || !textCard(n)) return;
    mark();
    (n.comments ??= []).push(v);
    syncCard(n);
    setDraft('');
    commit();
    $('#reply')?.focus();
  }
  let contextPos = null;
  function act(a, el) {
    const v = el?.dataset.val || '',
      id = v || selection[0],
      n = node(id),
      e = edge(edgeSel),
      pos = contextPos;
    contextPos = null;
    const unsafe = [
      'share',
      'shareTo',
      'ref',
      'attachBoard',
      'addFile',
      'edit',
      'add',
      'addChild',
      'newBoard',
      'saveTopic',
      'renameCard',
      'renameBoard',
      'toggleCard',
      'toggleBoard',
      'sticky',
      'image',
      'link',
      'group',
      'ungroup',
      'connect',
      'delete',
      'duplicate',
      'arrange',
      'arrangeTo',
      'clearLabel',
      'color',
      'applyColor',
      'direction',
      'editEdge',
      'send',
      'progress',
      'createStarter',
      'undo',
      'redo',
      'import',
      'extract',
    ];
    if (lock && unsafe.includes(a)) return toast('画布为只读，请从菜单取消只读');
    switch (a) {
      case 'starter':
        starter();
        break;
      case 'createStarter':
        exclusive(createStarter);
        break;
      case 'exit':
        exit();
        break;
      case 'retry':
        opened = false;
        start();
        break;
      case 'sync':
        exclusive(async () => {
          await flush();
          await list();
          await loadBoard(active);
        });
        break;
      case 'recover':
        recover();
        break;
      case 'retrySave':
        dismiss();
        saveError = null;
        exclusive(flush);
        break;
      case 'fork':
        exclusive(fork);
        break;
      case 'obsidian':
        openObsidian();
        break;
      case 'openFile':
        openObsidian(n);
        break;
      case 'attachBoard':
        findFile('canvas');
        break;
      case 'ref':
        addFile(v, filePoint);
        filePoint = null;
        break;
      case 'addFile':
        findFile('note', pos);
        break;
      case 'mdLink':
        exclusive(async () => {
          await flush();
          if (el.dataset.href) api.post({ action: 'open', url: el.dataset.href });
          else if (el.dataset.wiki) api.post({ action: 'open', target: el.dataset.wiki, vault });
        });
        break;
      case 'url':
        if (n?.url && /^https?:\/\//i.test(n.url))
          exclusive(async () => {
            await flush();
            api.post({ action: 'open', url: n.url });
          });
        break;
      case 'help':
        help();
        break;
      case 'dismiss':
        dismiss();
        break;
      case 'search':
        drawer = false;
        searchDialog();
        break;
      case 'side':
        if (small()) {
          drawer = !drawer;
          if (drawer) inspecting = '';
        } else sidebar = !sidebar;
        render(!journalOpen && !small());
        break;
      case 'closeDrawer':
        drawer = false;
        render();
        break;
      case 'workspace':
        returnCanvas();
        break;
      case 'retryJournal':
        api.loadNote(shownNote);
        updateJournal();
        break;
      case 'showAll':
        setFilter('all');
        break;
      case 'boardOptions':
        boardOptions(v, el);
        break;
      case 'openBoard':
        openObsidian({ file: db.boards[v].path });
        break;
      case 'sortBoards':
        menu(
          el,
          entries([
            ['sortBy', 'list', '默认顺序', 'default'],
            ['sortBy', 'sort', '按名称排序', 'az'],
          ])
        );
        break;
      case 'sortBy':
        boardSort = v;
        render();
        break;
      case 'toggleCard':
        toggleCard(n);
        break;
      case 'toggleBoard':
        toggleBoard(v || active);
        break;
      case 'renameBoard':
        if (db.boards[v]) startName(db.boards[v], false, v);
        break;
      case 'renameCard':
        if (n) startName(n);
        break;
      case 'depth': {
        const index = Number(v),
          target = trail[index];
        if (target) switchBoard(target);
        break;
      }
      case 'boards':
        menu(
          el,
          '<div class="menuBoards">' +
            boardList() +
            '</div><hr>' +
            entries([['newBoard', 'plus', '新建独立画布']])
        );
        break;
      case 'home':
        switchBoard(trail.at(-1) || 'home', null, true);
        break;
      case 'enter':
        if (n?.topic) switchBoard(n.topic);
        break;
      case 'more':
        moreMenu(el);
        break;
      case 'cardMenu':
        if (n) {
          selection = [id];
          edgeSel = '';
          nodeMenu(el, n);
          refreshSel();
        }
        break;
      case 'journal':
        if (!journalOpen) {
          period = 'day';
          date = now();
        }
        showJournal();
        break;
      case 'closeJournal':
        returnCanvas();
        break;
      case 'today':
        date = now();
        periodDates[period] = date;
        render();
        break;
      case 'prevGrid':
      case 'nextGrid':
      case 'prev':
      case 'next':
        movePeriod(a.startsWith('prev') ? -1 : 1, a.endsWith('Grid'));
        break;
      case 'extract':
        extract();
        break;
      case 'source':
        if (n?.source) {
          date = new Date(n.source.date + 'T12:00:00');
          period = n.source.period;
          showJournal();
        }
        break;
      case 'add':
      case 'sticky':
      case 'link':
        openCard(null, a === 'add' ? 'note' : a, pos);
        break;
      case 'edit':
        if (n) openCard(n);
        break;
      case 'saveCard':
        saveLink();
        break;
      case 'newBoard':
      case 'addChild':
        createBoard(a === 'addChild', pos);
        break;
      case 'saveTopic':
        exclusive(saveTopic);
        break;
      case 'delete':
      case 'ungroup':
        removeSel();
        break;
      case 'duplicate':
        if (!selection.length) return;
        mark();
        copyItems(movingItems(selection), 38, 42);
        commit();
        break;
      case 'arrange':
        arrangeMenu(el);
        break;
      case 'arrangeTo': {
        const items = selection.map(node).filter(Boolean);
        if (items.length < 2) return;
        const rects = arrange(items, v);
        mark();
        items.forEach((n, i) => Object.assign(n, rects[i]));
        commit();
        break;
      }
      case 'clearLabel':
        if (e) {
          mark();
          e.label = '';
          commit();
        }
        break;
      case 'follow':
        if (n) {
          choose(n.id);
          fit([n], true);
        }
        break;
      case 'share':
        shareDialog(n);
        break;
      case 'shareTo':
        exclusive(() => shareTo(node(selection[0]), v));
        break;
      case 'color':
        colors(el.isConnected ? el : $('#floating [data-act=color]'));
        break;
      case 'applyColor':
        if (n || e) {
          mark();
          if (e) e.color = v;
          else
            for (let k of selection) {
              let item = node(k);
              item.color = v;
              if (item.topic && db.boards[item.topic]) db.boards[item.topic].color = v;
            }
          commit();
        }
        break;
      case 'editEdge':
        startLabel(e, 'edge');
        break;
      case 'direction':
        if (e) {
          mark();
          e.dir = { forward: 'both', both: 'back', back: 'none', none: 'forward' }[e.dir];
          commit();
        }
        break;
      case 'group':
        if (pos && !selection.length) {
          mark();
          const item = addNode({ kind: 'group', title: '新分组', w: 380, h: 265 }, pos);
          board().nodes.unshift(board().nodes.pop());
          made(item);
          startLabel(item, 'group', true);
        } else groupSel();
        break;
      case 'pointer':
      case 'pan':
      case 'connect':
        setTool(a, id);
        break;
      case 'discuss':
        discuss(id);
        break;
      case 'closeInspect':
        inspecting = '';
        render(!small());
        break;
      case 'send':
        send();
        break;
      case 'focus':
        if (reading) stopReading();
        else if (readable(n) && (v || selection.length === 1)) startReading(n);
        else if (n) fit(selection.map(node).filter(Boolean), true);
        break;
      case 'focusFull':
        setReadingFull(!readingFull);
        break;
      case 'leaveFocus':
        stopReading();
        break;
      case 'fit':
        fit();
        break;
      case 'minus':
        zoom(1 / 1.2);
        break;
      case 'plus':
        zoom(1.2);
        break;
      case 'resetZoom':
        zoom(1 / cam.z);
        break;
      case 'undo':
        undo();
        break;
      case 'redo':
        undo(true);
        break;
      case 'snap':
        snap = !snap;
        toast(snap ? '移卡和调整大小时吸附到 24 像素网格' : '已关闭吸附');
        break;
      case 'snapObjects':
        snapObjects = !snapObjects;
        break;
      case 'lock':
        lock = !lock;
        tool = 'pointer';
        clearSelection();
        render();
        break;
      case 'image':
        filePoint = pos;
        pickFile();
        break;
    }
  }
  function refreshSel() {
    $$('.node').forEach((el) => {
      el.classList.toggle('selected', selection.includes(el.dataset.id));
      el.classList.toggle('connecting', el.dataset.id === pending);
    });
    paint();
  }
  function cyclePeriod(t) {
    period = t;
    date = periodDates[t] || now();
    showJournal();
  }
  listen('click', (ev) => {
    const el = ev.target.closest('button,[data-act]');
    if (ev.target.classList.contains('veil')) {
      if (!form) dismiss();
      return;
    }
    if (ev.target.id === 'reader' && besideReader) return stopReading();
    if (reading && !editing && !el && ev.target.closest('#reader .nbody') && !ev.target.closest('input,a'))
      return editReading({ x: ev.clientX, y: ev.clientY });
    if (!el || el.disabled) return;
    if (el.closest('.node') && tool === 'connect') return;
    const d = el.dataset;
    closePop();
    if (d.filter) {
      setFilter(d.filter);
      return;
    }
    if (d.fold) {
      boardFold[d.fold] = !boardFold[d.fold];
      render();
      return;
    }
    if (d.board) {
      dismiss();
      const direct = !el.closest('.node');
      if (d.board === active) {
        if (journalOpen || drawer) returnCanvas();
      } else switchBoard(d.board, null, false, direct);
      return;
    }
    if (d.period) {
      cyclePeriod(d.period);
      return;
    }
    if (d.date) {
      date = new Date(d.date + 'T12:00:00');
      showJournal();
      return;
    }
    if (d.find) {
      dismiss();
      switchBoard(d.in, d.find);
      return;
    }
    if (d.act) act(d.act, el);
  });
  listen('input', (ev) => {
    if (ev.target.id === 'reply') setDraft(ev.target.value);
    if (ev.target.id === 'query') searchResults(ev.target.value);
  });
  listen('change', (ev) => {
    const el = ev.target;
    if (el.dataset.task && !lock) {
      mark();
      node(el.dataset.task).tasks[Number(el.dataset.index)].done = el.checked;
      syncCard(node(el.dataset.task));
      commit();
    }
    if (el.dataset.at && !lock) {
      const n = node(el.closest('.node').dataset.id),
        raw = tickTask(n, Number(el.dataset.at));
      if (raw === null) return;
      mark();
      setSource(n, raw);
      commit();
    }
    if (el.id === 'file') {
      loadFile(el.files[0], filePoint);
      filePoint = null;
    }
  });

  function movingItems(ids) {
    let picked = ids.map(node).filter(Boolean);
    const groups = picked.filter((n) => n.kind === 'group');
    if (groups.length)
      picked = [
        ...new Set([
          ...picked,
          ...board().nodes.filter((n) =>
            groups.some((g) => n.x >= g.x && n.y >= g.y && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h)
          ),
        ]),
      ];
    return picked.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  }
  function copyItems(items, dx, dy) {
    const ids = new Map(items.map(({ id }) => [id, uid()]));
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const nodes = board()
      .nodes.filter((n) => ids.has(n.id))
      .map((n) => ({ ...clone(n), id: ids.get(n.id), x: n.x + dx, y: n.y + dy }));
    const edges = board()
      .edges.filter((e) => ids.has(e.a) && ids.has(e.b))
      .map((e) => ({ ...clone(e), id: uid(), a: ids.get(e.a), b: ids.get(e.b) }));
    board().nodes.push(...nodes);
    board().edges.push(...edges);
    selection = selection.map((id) => ids.get(id)).filter(Boolean);
    return nodes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  }
  function arrangeMenu(el) {
    const modes = {
      left: '左对齐',
      center: '水平居中',
      right: '右对齐',
      top: '顶端对齐',
      middle: '垂直居中',
      bottom: '底端对齐',
      row: '排成一行',
      column: '排成一列',
      grid: '网格排列',
      spaceX: '横向等间距',
      spaceY: '纵向等间距',
      sameWidth: '水平撑满',
      sameHeight: '垂直撑满',
    };
    menu(el, entries(Object.entries(modes).map(([k, label]) => ['arrangeTo', '', label, k])));
  }
  function drawGuides(guides = []) {
    $('#guides').innerHTML = guides
      .map(({ axis, at, from, to }) => {
        let coords = axis === 'x' ? [at, from, at, to] : [from, at, to, at];
        return (
          '<line x1="' + coords[0] + '" y1="' + coords[1] + '" x2="' + coords[2] + '" y2="' + coords[3] + '"/>'
        );
      })
      .join('');
  }
  function resizeHandles() {
    return ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']
      .map((h) => '<b class="sizeGrip ' + h + '" data-handle="' + h + '" title="调整大小"></b>')
      .join('');
  }

  function choose(id, extend = false) {
    if (extend) {
      selection = selection.includes(id) ? selection.filter((k) => k !== id) : [...selection, id];
    } else selection = id ? [id] : [];
    edgeSel = '';
    refreshSel();
  }
  const touches = new Map();
  function selectIn(rect) {
    let a = worldPos(rect.x, rect.y),
      b = worldPos(rect.x + rect.w, rect.y + rect.h);
    return displayed()
      .filter((n) => n.kind !== 'group' && n.x < b[0] && n.y < b[1] && n.x + n.w > a[0] && n.y + n.h > a[1])
      .map((n) => n.id);
  }
  let besideReader = false;
  function pointerDown(ev) {
    if (!ev.target.closest('#popover')) {
      closePop();
      contextPos = null;
    }
    const dock = ev.target.closest(
      '.dock [data-act=add],.dock [data-act=sticky],.dock [data-act=addFile],.dock [data-act=image]'
    );
    if (dock && !lock && ev.button === 0) {
      drag = { pointer: ev.pointerId, type: 'dock', what: dock.dataset.act, x: ev.clientX, y: ev.clientY };
      return;
    }
    if (ev.target.closest('#mini') && miniData) {
      let r = $('#mini').getBoundingClientRect(),
        { scale, ox, oy } = miniData,
        { w, h } = size();
      cam.x = w / 2 - ((((ev.clientX - r.left) * 138) / r.width - ox) / scale) * cam.z;
      cam.y = h / 2 - ((((ev.clientY - r.top) * 86) / r.height - oy) / scale) * cam.z;
      paint();
      return;
    }
    const stage = ev.target.closest('#stage');
    besideReader = ev.target.id === 'reader';
    if (!stage || ev.button === 2) return;
    if (!ev.target.closest('button,input,textarea,a,label')) stage.focus({ preventScroll: true });
    if (reading) return;
    if (ev.button === 1) ev.preventDefault();
    if (ev.target.closest('.node button,.node a,.node label') && tool === 'connect') {
      ev.preventDefault();
      return;
    }
    const x = ev.clientX,
      y = ev.clientY,
      id = ev.target.closest('.node')?.dataset.id,
      side = ev.target.dataset.port,
      wire = ev.target.closest('.wire')?.dataset.wire;
    if (ev.pointerType === 'touch') {
      touches.set(ev.pointerId, [x, y]);
      if (touches.size === 2) {
        const [p, q] = [...touches.values()];
        pinch = { d: Math.hypot(q[0] - p[0], q[1] - p[1]), cx: (p[0] + q[0]) / 2, cy: (p[1] + q[1]) / 2 };
        if (drag?.marked) persist();
        drag = null;
        return;
      }
    }
    if (ev.target.closest('button,a,label,input') && !space) return;
    closePop();
    const origin = { x, y, id, pointer: ev.pointerId, moved: false };
    if (tool === 'pan' || space || ev.button === 1) {
      drag = { ...origin, type: 'moveCam', cx: cam.x, cy: cam.y };
      return;
    }
    if (tool === 'connect' && !lock) {
      if (pending) {
        if (id) {
          if (id === pending) setTool('pointer');
          else linkNow(pending, id);
        } else {
          const pos = worldPos(x, y);
          const src = pending;
          setTool('pointer');
          openCard(null, 'note', pos, { wire: { id: src } });
        }
      } else if (id) {
        pending = id;
        refreshSel();
      }
      ev.preventDefault();
      return;
    }
    if (wire) {
      const end = ev.target.dataset.end;
      if (end && !lock) {
        const e = edge(wire),
          other = end === 'a' ? 'b' : 'a';
        ev.preventDefault();
        drag = {
          ...origin,
          type: 'wire',
          relink: wire,
          endKey: end,
          id: e[other],
          side: e[other + 's'],
          end: worldPos(x, y),
        };
        return;
      }
      clearSelection();
      edgeSel = wire;
      $$('.wire').forEach((el) => el.classList.toggle('sel', el.dataset.wire === wire));
      $$('.node.selected').forEach((el) => el.classList.remove('selected'));
      floating();
      return;
    }
    if (side && id && !lock) {
      ev.preventDefault();
      drag = { ...origin, type: 'wire', side, end: worldPos(x, y) };
      return;
    }
    if (id && tool !== 'group') {
      const handle = ev.target.dataset.handle;
      const wasSelected = selection.includes(id);
      const toggle = (ev.shiftKey || ev.metaKey) && !handle;
      if (!wasSelected) choose(id, toggle);
      if (lock) {
        return;
      }
      drag = {
        ...origin,
        type: handle ? 'resize' : 'move',
        handle,
        toggle: toggle && wasSelected,
        extend: toggle,
        copy: ev.altKey && !handle,
        types: !handle && !toggle && !ev.altKey && !!ev.target.closest('.nbody') && editable(node(id)),
        items: movingItems(handle ? [id] : selection),
      };
    } else if (ev.pointerType === 'touch' && tool !== 'group') {
      choose('');
      drag = { ...origin, type: 'moveCam', cx: cam.x, cy: cam.y };
    } else {
      const base = ev.shiftKey ? [...selection] : [];
      drag = { ...origin, type: 'box', base };
      if (!base.length) clearSelection();
      refreshSel();
    }
  }

  function movePointer(ev) {
    let x = ev.clientX,
      y = ev.clientY;
    if (touches.has(ev.pointerId)) touches.set(ev.pointerId, [x, y]);
    if (pinch && touches.size === 2) {
      const [p, q] = [...touches.values()],
        d = Math.hypot(q[0] - p[0], q[1] - p[1]),
        cx = (p[0] + q[0]) / 2,
        cy = (p[1] + q[1]) / 2,
        s = size();
      cam.x += cx - pinch.cx;
      cam.y += cy - pinch.cy;
      zoom(d / Math.max(pinch.d, 1), cx - s.l, cy - s.t);
      pinch = { cx, cy, d };
      return;
    }
    if (!drag || ev.pointerId !== drag.pointer) return;
    let dx = x - drag.x,
      dy = y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) {
      try {
        $('#stage').setPointerCapture(ev.pointerId);
      } catch {
        /* WebKit may have already released the pointer. */
      }
    }
    drag.moved = true;
    if (drag.type === 'dock') {
      const r = size(),
        box = $('#rubber');
      Object.assign(box.style, {
        display: 'block',
        width: 280 * cam.z + 'px',
        height: 168 * cam.z + 'px',
        left: x - r.l - 140 * cam.z + 'px',
        top: y - r.t - 84 * cam.z + 'px',
      });
      return;
    }
    if (drag.type === 'moveCam') {
      cam.x = drag.cx + dx;
      cam.y = drag.cy + dy;
      paint();
      return;
    }
    if (drag.type === 'wire') {
      drag.end = worldPos(x, y);
      wires();
      floating();
      const target = document.elementFromPoint(x, y)?.closest('.node');
      $$('.targeted').forEach((e) => e.classList.remove('targeted'));
      if (target && target.dataset.id !== drag.id) target.classList.add('targeted');
      return;
    }
    if (drag.type === 'box') {
      let r = size(),
        a = (drag.rect = { x: Math.min(x, drag.x), y: Math.min(y, drag.y), w: Math.abs(dx), h: Math.abs(dy) });
      $('#rubber').style.cssText =
        'display:block;left:' +
        (a.x - r.l) +
        'px;top:' +
        (a.y - r.t) +
        'px;width:' +
        a.w +
        'px;height:' +
        a.h +
        'px';
      selection = [...new Set([...drag.base, ...selectIn(a)])];
      refreshSel();
      return;
    }
    if (!drag.marked) {
      mark();
      drag.marked = true;
      if (drag.copy) {
        drag.items = copyItems(drag.items, 0, 0);
        drawNodes();
      }
    }
    const grid = snap && !space ? 24 : 0;
    let changes;
    if (drag.type === 'resize') {
      const item = drag.items.find((i) => i.id === drag.id);
      changes = [
        { id: drag.id, ...resizeBox(item, drag.handle, dx / cam.z, dy / cam.z, { ratio: ev.shiftKey, grid }) },
      ];
    } else {
      const targets =
        !snapObjects || space ? [] : board().nodes.filter((n) => !drag.items.some((i) => i.id === n.id));
      const move = moveBy(drag.items, dx / cam.z, dy / cam.z, { axis: ev.shiftKey, grid, targets });
      drawGuides(move.guides);
      changes = drag.items.map((i) => ({ ...i, x: i.x + move.dx, y: i.y + move.dy }));
    }
    for (const item of changes) {
      const n = node(item.id);
      if (!n) continue;
      Object.assign(n, item);
      const el = $('.node[data-id="' + item.id + '"]');
      if (el)
        Object.assign(el.style, { left: n.x + 'px', top: n.y + 'px', width: n.w + 'px', height: n.h + 'px' });
    }
    session.changed();
    paint();
  }

  function pointerUp(ev) {
    touches.delete(ev.pointerId);
    if (touches.size < 2) pinch = null;
    if (!drag || ev.pointerId !== drag.pointer) return;
    const old = drag;
    drag = null;
    drawGuides();
    if (old.type === 'dock') {
      $('#rubber').style.display = 'none';
      if (old.moved && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#stage')) {
        contextPos = worldPos(ev.clientX, ev.clientY);
        act(old.what);
      }
      return;
    }
    if (old.type === 'wire') {
      $$('.targeted').forEach((e) => e.classList.remove('targeted'));
      paint();
      const el = document.elementFromPoint(ev.clientX, ev.clientY),
        b = el?.closest('.node')?.dataset.id;
      if (old.relink) {
        const e = edge(old.relink);
        if (!e || !old.moved) return;
        if (b && b !== old.id) {
          mark();
          e[old.endKey] = b;
          e[old.endKey + 's'] = el.dataset.port || bestSide(node(b), node(old.id));
          clearSelection();
          edgeSel = e.id;
          commit();
        } else if (el?.closest('#stage')) {
          mark();
          board().edges = board().edges.filter((t) => t !== e);
          clearSelection();
          commit();
        }
        return;
      }
      if (b && b !== old.id) linkNow(old.id, b, old.side, el.dataset.port || bestSide(node(b), node(old.id)));
      else if (!old.moved) setTool('connect', old.id);
      else if (!b && el?.closest('#stage'))
        openCard(null, 'note', worldPos(ev.clientX, ev.clientY), { wire: { id: old.id, side: old.side } });
      return;
    }
    if (old.type === 'box') {
      $('#rubber').style.display = 'none';
      const insert = tool === 'group';
      tool = 'pointer';
      refreshSel();
      if (insert && selection.length) groupSel();
      else if (insert && old.rect?.w > 40) {
        let [x, y] = worldPos(old.rect.x, old.rect.y);
        mark();
        let n = addNode(
          {
            kind: 'group',
            title: '新分组',
            x,
            y,
            w: Math.max(180, old.rect.w / cam.z),
            h: Math.max(110, old.rect.h / cam.z),
          },
          [0, 0]
        );
        board().nodes.unshift(board().nodes.pop());
        made(n);
      }
      return;
    }
    if (old.marked) persist();
    if (!old.moved && old.type === 'move') {
      if (old.toggle) choose(old.id, true);
      else if (!old.extend) choose(old.id);
    }
    paint();
    // A click in the text types there. Cards are drawn as text only so that they can be dragged.
    if (!old.moved && old.types) openCard(node(old.id), 'note', null, {}, { x: old.x, y: old.y });
  }
  listen('pointerdown', pointerDown);
  listen('pointermove', movePointer);
  listen('pointerup', pointerUp);
  listen('pointercancel', (ev) => {
    touches.delete(ev.pointerId);
    pinch = null;
    if (drag?.marked) persist();
    drag = null;
    $('#rubber').style.display = 'none';
    drawGuides();
    paint();
  });
  listen('dblclick', (ev) => {
    if (!ev.target.closest('#stage') || ev.target.closest('button,input,label,a') || tool !== 'pointer') return;
    const n = node(ev.target.closest('.node')?.dataset.id),
      e = ev.target.closest('.wire');
    ev.preventDefault();
    // The second click of a double click beside the card lands on the canvas underneath.
    if (!n && (reading || Date.now() - leftReading < 500)) return;
    if (lock && !n?.topic) return;
    if (n && ev.target.closest('.topicTitle,.filename') && (textCard(n) || n.topic)) startName(n);
    else if (n) openCard(n, 'note', null, {}, { x: ev.clientX, y: ev.clientY });
    else if (e) {
      edgeSel = e.dataset.wire;
      startLabel(edge(edgeSel), 'edge');
    } else openCard(null, 'note', worldPos(ev.clientX, ev.clientY));
  });
  listen('contextmenu', (ev) => {
    if (!ev.target.closest('#stage') || lock) return;
    ev.preventDefault();
    if (reading) return;
    drag = null;
    let p = [ev.clientX, ev.clientY],
      n = node(ev.target.closest('.node')?.dataset.id);
    const e = edge(ev.target.closest('.wire')?.dataset.wire);
    if (e) {
      clearSelection();
      edgeSel = e.id;
      refreshSel();
      const a = anchor(node(e.a), e.as),
        b = anchor(node(e.b), e.bs),
        [x, y] = worldPos(...p);
      const to = Math.hypot(x - a[0], y - a[1]) < Math.hypot(x - b[0], y - b[1]) ? e.b : e.a;
      menu(
        null,
        entries([
          ['editEdge', 'pencil', '编辑标签'],
          ...(e.label ? [['clearLabel', 'x', '移除标签']] : []),
          ['follow', 'arrow-up-right', '跳到另一端', to],
          ['direction', 'arrow-right-left', '切换方向'],
          ['color', 'palette', '连线颜色'],
          ['delete', 'trash-2', '移除连线'],
        ]),
        p
      );
      return;
    }
    if (n && selection.includes(n.id) && selection.length > 1) {
      menu(
        null,
        entries([
          ['group', 'group', '创建分组'],
          ['arrange', 'grid-3x3', '对齐和排列'],
          ['focus', 'focus', '聚焦所选'],
          ['duplicate', 'copy', '复制所选'],
          ['delete', 'trash-2', '移除所选'],
        ]),
        p
      );
      return;
    }
    if (n) {
      choose(n.id);
      nodeMenu(null, n, p);
    } else {
      contextPos = worldPos(...p);
      menu(
        null,
        entries([
          ['add', 'square-plus', '新建卡片'],
          ['sticky', 'sticky-note', '新建便签'],
          ['addFile', 'file-text', '添加库内笔记'],
          ['addChild', 'canvas-plus', '添加子画布'],
          ['link', 'link', '添加网页'],
          ['image', 'image', '添加图片或文件'],
          ['group', 'group', '创建分组'],
          ['fit', 'scan', '显示全部'],
        ]),
        p
      );
    }
  });
  listen(
    'wheel',
    (ev) => {
      if (!ev.target.closest('#stage')) return;
      const magnify = space || ev.ctrlKey || ev.metaKey;
      if (reading) {
        if (magnify) ev.preventDefault();
        return;
      }
      const scroller = ev.target.closest('.node.selected .nbody');
      if (!magnify && scroller && scroller.scrollHeight > scroller.clientHeight) return;
      ev.preventDefault();
      const r = size(),
        scale = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? r.h : 1;
      if (magnify)
        zoom(Math.exp(-ev.deltaY * scale * (ev.ctrlKey ? 0.01 : 0.0025)), ev.clientX - r.l, ev.clientY - r.t);
      else {
        cam.x -= (ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX) * scale;
        cam.y -= (ev.shiftKey ? 0 : ev.deltaY) * scale;
        paint();
      }
    },
    { passive: false }
  );
  listen('dragover', (ev) => {
    if (ev.target.closest('#stage')) ev.preventDefault();
  });
  listen('drop', (ev) => {
    if (!ev.target.closest('#stage')) return;
    ev.preventDefault();
    if (lock || reading) return;
    const pos = worldPos(ev.clientX, ev.clientY),
      f = ev.dataTransfer.files[0],
      body = ev.dataTransfer.getData('text/plain');
    if (f) loadFile(f, pos);
    else if (body) openCard(null, 'note', pos, { body });
  });

  // Keep raw nodes inside this WebView. Other editors receive readable Markdown.
  let copied = null;
  function copyCards(ev) {
    if (journalOpen || !ev.target.closest?.('#stage')) return;
    if (
      editing ||
      overlay.firstChild ||
      ev.target.closest('input,textarea,select') ||
      !selection.length ||
      !ev.clipboardData
    )
      return;
    if (lock && ev.type === 'cut') return;
    const ids = new Set(movingItems(selection).map((n) => n.id));
    const items = board().nodes.filter((n) => ids.has(n.id));
    const edges = board().edges.filter((e) => ids.has(e.a) && ids.has(e.b));
    const plain = items
      .map((n) => (n.file ? '![[' + n.file + ']]' : textCard(n) ? cardSource(n).text : n.url || n.title))
      .join('\n\n');
    const token = uid();
    copied = { token, plain, doc: encodeCanvas({ nodes: items, edges }) };
    ev.clipboardData.setData('text/plain', plain);
    try {
      ev.clipboardData.setData('application/x-panel-canvas', token);
    } catch {
      /* Plain text remains available. */
    }
    ev.preventDefault();
    if (ev.type === 'cut') {
      selection = [...ids];
      removeSel();
    }
  }
  listen('copy', copyCards);
  listen('cut', copyCards);
  function pasteCards() {
    const clip = decodeCanvas(copied.doc);
    const rect = bounds(clip.nodes),
      [x, y] = centerPos();
    const ids = new Map(clip.nodes.map((n) => [n.id, uid()]));
    const sameBoard = clip.nodes.some((n) => node(n.id));
    const dx = sameBoard ? 36 : Math.round(x - rect.x - rect.w / 2),
      dy = sameBoard ? 36 : Math.round(y - rect.y - rect.h / 2);
    mark();
    for (const n of clip.nodes) {
      n.id = ids.get(n.id);
      n.x += dx;
      n.y += dy;
      if (n.kind === 'topic') n.topic = pathKey(n.file);
      if (n.kind === 'file') {
        n.body = n.file;
        if (managed(n) && notes.has(n.file)) hydrate(n, notes.get(n.file).body);
      }
      board().nodes.push(n);
    }
    for (const e of clip.edges) board().edges.push({ ...e, id: uid(), a: ids.get(e.a), b: ids.get(e.b) });
    clearSelection();
    selection = [...ids.values()];
    commit();
    loadImages();
  }

  listen('paste', (ev) => {
    if (journalOpen || reading || ev.target.closest('textarea,input') || lock || overlay.children.length) return;
    if (copied && ev.clipboardData.getData('application/x-panel-canvas') === copied.token) {
      ev.preventDefault();
      pasteCards();
      return;
    }
    const file = ev.clipboardData.files[0],
      body = ev.clipboardData.getData('text/plain');
    if (file) {
      ev.preventDefault();
      loadFile(file);
    } else if (body) {
      ev.preventDefault();
      if (/^https?:\/\/[^\s]+$/i.test(body)) openCard(null, 'link', null, { url: body });
      else openCard(null, 'note', null, { body });
    }
  });
  listen('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return;
    let k = ev.key.toLowerCase(),
      mod = ev.metaKey || ev.ctrlKey;
    if (k === 'escape') {
      if (pop.firstChild) closePop();
      else if (overlay.firstChild) dismiss();
      else if (reading) stopReading();
      else if (drawer) act('closeDrawer');
      else if (journalOpen) returnCanvas();
      else if (drag) {
        drawGuides();
        if (drag.marked) persist();
        drag = null;
        $('#rubber').style.display = 'none';
        setTool('pointer');
      } else if (selection.length || edgeSel || tool !== 'pointer') setTool('pointer');
      else if (inspecting) act('closeInspect');
      else api.post({ action: 'hide' });
      return;
    }
    if (overlay.firstChild) {
      if (k === 'enter' && (mod || ev.target.tagName === 'INPUT')) {
        if ($('#query') || $('#lookup')) $('#results button')?.click();
        else if ($('#topicTitle')) exclusive(saveTopic);
        else if (form) saveLink();
        ev.preventDefault();
      }
      return;
    }
    if (mod && k === 'enter' && ev.target.id === 'reply') {
      ev.preventDefault();
      act('send');
      return;
    }
    if (reading) {
      if (ev.target.closest('textarea,select')) return;
      const does =
        mod && k in readingKeys
          ? () => scaleReading(readingKeys[k])
          : mod && k === 'z'
            ? () => act(ev.shiftKey ? 'redo' : 'undo')
            : mod && k === 's'
              ? () => (retrySave(), flush().catch(() => {}))
              : k === 'f' && (!mod || ev.shiftKey)
                ? () => act('focusFull')
                : ev.shiftKey && ev.code === 'Digit2'
                  ? stopReading
                  : !mod && k === 'enter' && !ev.target.closest('button,input')
                    ? () => editReading()
                    : null;
      const scroller = $('#reader .nbody'),
        page = scroller.clientHeight * 0.85;
      const by = mod ? 0 : { arrowdown: 60, arrowup: -60, pagedown: page, pageup: -page, ' ': ev.shiftKey ? -page : page }[k];
      if (does || (by && !ev.target.closest('button,input'))) {
        ev.preventDefault();
        if (does) does();
        else scroller.scrollTop += by;
      }
      return;
    }
    if (ev.target.closest('textarea,input,select')) return;
    if (mod && ['[', ']'].includes(k)) {
      ev.preventDefault();
      movePeriod(k === '[' ? -1 : 1);
      if (!$('slot')) showJournal();
      return;
    }
    if (journalOpen) return;
    if (mod && k === 's') {
      ev.preventDefault();
      retrySave();
      flush().catch(() => {});
      return;
    }
    let a = mod
      ? {
          z: ev.shiftKey ? 'redo' : 'undo',
          y: 'redo',
          k: 'search',
          d: 'duplicate',
          '=': 'plus',
          '+': 'plus',
          '-': 'minus',
          0: 'resetZoom',
          f: ev.shiftKey ? 'focus' : null,
        }[k]
      : {
          v: 'pointer',
          h: 'pan',
          l: 'connect',
          g: 'group',
          n: 'add',
          s: 'sticky',
          f: 'focus',
          delete: 'delete',
          backspace: 'delete',
          '?': 'help',
          enter: selection.length ? 'edit' : edgeSel ? 'editEdge' : null,
        }[k];
    if (ev.shiftKey && ev.code === 'Digit1') a = 'fit';
    if (ev.shiftKey && ev.code === 'Digit2') a = 'focus';
    if (mod && k === 'a') {
      ev.preventDefault();
      selection = displayed().map((n) => n.id);
      edgeSel = '';
      refreshSel();
      return;
    }
    if (k === ' ' && (!ev.target.closest('button') || drag)) {
      ev.preventDefault();
      space = true;
      if (!drag) $('#stage').dataset.tool = 'pan';
    }
    if (a) {
      ev.preventDefault();
      act(a);
    }
  });
  listen('keyup', (e) => {
    if (e.key === ' ') {
      space = false;
      $('#stage').dataset.tool = tool;
    }
  });
  window.addEventListener('blur', () => {
    space = false;
    touches.clear();
    pinch = null;
    if (drag?.marked) persist();
    drag = null;
    if (opened && $('#stage')) {
      drawGuides();
      $('#rubber').style.display = 'none';
      paint();
    }
  });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (
        !opened ||
        editing ||
        !$('#stage') ||
        !board() ||
        busy ||
        (document.activeElement?.closest('input,textarea') && compact())
      )
        return;
      // Entering or leaving full screen resizes the window; keep the view it started from.
      render(!reading && Date.now() - leftReading > 1000);
    }, 70);
  });
  listen('mousedown', (e) => {
    if (
      opened &&
      !busy &&
      e.button === 0 &&
      e.target.closest('header,.brand,.sideFoot') &&
      !e.target.closest('button,input,textarea')
    ) {
      e.preventDefault();
      api.post({ action: 'drag' });
    }
  });
  return {
    start,
    pause,
    updateJournal,
    resume,
    exit,
    step: (delta) => {
      movePeriod(delta);
      if (!$('slot')) showJournal();
    },
    get active() {
      return opened;
    },
    focus() {
      if (journalOpen) return;
      if (editing) {
        if (editing.view) editing.view.focus();
        else editing.input.focus();
        return;
      }
      if (opened && !document.activeElement && !api.noteFocused()) $('#stage')?.focus();
    },
    canReload() {
      return !editing && !drag && !busy && !changed() && !writePromise && !overlay.firstChild && !drafts.size;
    },
  };
}
