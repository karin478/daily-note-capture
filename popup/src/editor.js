import {createCanvas} from './canvas.js';
import {channel} from './canvas-sync.js';
// The panel's editor: a whole daily, weekly, monthly, yearly or book note as plain markdown, rendered Obsidian-style, autosaved.
// 书 mode adds a shelf of books in front of the editor.
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, Decoration, ViewPlugin, WidgetType, drawSelection, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { autocompletion } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { deleteMarkupBackward } from '@codemirror/lang-markdown';
import { markdownExtension, newlineInList, previewRanges, toggleTask } from './preview.js';
import { clock, isoDay } from './timeline.js';
import { stampNow, whenCompletions } from './when.js';
import { current, isBook, isYear, kindOf, monthOf, shift, title, weekOf, yearOf } from './period.js';
import { prepareBookNote } from './booknote.js';
import { lineChanges, merge3 } from './merge.js';
import { fileUrl } from './shelf.js';
import { createShelf } from './shelfview.js';
import { afterSave } from './autosave.js';
import { tagCompletions, wikilinkCompletions } from './completion.js';
import { attachmentSpot, embedAt, htmlToMarkdown, isImage, linkOverSelection } from './paste.js';
import { stepZoom } from './zoom.js';
import { placeFor } from './place.js';
import { dayStep } from './keys.js';
import { imeKey, insertEmbed, mapKinds, newMapRequest } from './maps.js';

const SAVE_DELAY = 400;
const MAX_ATTACHMENT = 50 * 1024 * 1024;
const post = (msg) => window.webkit?.messageHandlers?.note?.postMessage(msg);
const $ = (id) => document.getElementById(id);
let canvas = null;
const setStatus = (text) => {
  $('status').textContent = text;
  canvas?.updateJournal();
};

// Vault index from Hammerspoon: note names, file paths and tags.
let index = { vault: '', notes: [], files: {}, tags: [] };

function resolveFile(target) {
  if (target.includes('/')) return index.vault && `${index.vault}/${target}`;
  return index.files[target] || null;
}

class Bullet extends WidgetType {
  eq() { return true; }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-bullet';
    span.textContent = '•';
    return span;
  }
}

class Checkbox extends WidgetType {
  constructor(from, checked) { super(); this.from = from; this.checked = checked; }
  eq(other) { return other.from === this.from && other.checked === this.checked; }
  toDOM(view) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-task';
    box.checked = this.checked;
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (!view.state.readOnly) view.dispatch({ changes: toggleTask(view.state, this.from) });
    });
    return box;
  }
  ignoreEvent() { return false; }
}

// `![[file]]`: the picture for images, a clickable chip for anything else.
class Embed extends WidgetType {
  constructor(target, path) { super(); this.target = target; this.path = path; }
  eq(other) { return other.target === this.target && other.path === this.path; }
  toDOM() {
    if (this.path && isImage(this.target)) {
      const img = document.createElement('img');
      img.className = 'cm-embed-image';
      img.src = fileUrl(this.path);
      img.dataset.target = this.target;
      return img;
    }
    const chip = document.createElement('span');
    chip.className = 'cm-embed-file';
    chip.textContent = '📎 ' + this.target;
    chip.dataset.target = this.target;
    return chip;
  }
  ignoreEvent() { return false; }
}

class When extends WidgetType {
  constructor(label, state) { super(); this.label = label; this.state = state; }
  eq(other) { return other.label === this.label && other.state === this.state; }
  toDOM() {
    const chip = document.createElement('span');
    chip.className = 'cm-when ' + this.state;
    chip.textContent = this.label;
    return chip;
  }
  ignoreEvent() { return false; }
}

function decorations(state) {
  const bullet = Decoration.replace({ widget: new Bullet() });
  const decos = previewRanges(state).map((r) => {
    switch (r.type) {
      case 'hide': return Decoration.replace({}).range(r.from, r.to);
      case 'bullet': return bullet.range(r.from, r.to);
      case 'task': return Decoration.replace({ widget: new Checkbox(r.from, r.checked) }).range(r.from, r.to);
      case 'embed': return Decoration.replace({ widget: new Embed(r.target, resolveFile(r.target)) }).range(r.from, r.to);
      case 'link': {
        const attributes = r.url ? { 'data-url': r.url } : { 'data-target': r.target };
        return Decoration.mark({ class: 'cm-wikilink', attributes }).range(r.from, r.to);
      }
      case 'highlight': return Decoration.mark({ class: 'cm-highlight' }).range(r.from, r.to);
      case 'when': return Decoration.replace({ widget: new When(r.label, r.state) }).range(r.from, r.to);
      case 'time': return Decoration.mark({ class: 'cm-time' }).range(r.from, r.to);
      default: return Decoration.line({ class: r.cls }).range(r.from);
    }
  });
  return Decoration.set(decos, true);
}

const livePreview = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = decorations(view.state); }
  update(u) {
    if (u.docChanged || u.selectionSet || u.viewportChanged || u.transactions.some((tr) => tr.isUserEvent('index'))) {
      this.decorations = decorations(u.state);
    }
  }
}, { decorations: (v) => v.decorations });

const markdownStyle = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.6em', fontWeight: '700' },
  { tag: t.heading2, fontSize: '1.35em', fontWeight: '700' },
  { tag: t.heading3, fontSize: '1.15em', fontWeight: '600' },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: '600' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--muted)' },
  { tag: t.monospace, fontFamily: 'var(--mono)', background: 'var(--code)', borderRadius: '4px' },
  { tag: [t.link, t.url], color: 'var(--accent)' },
  { tag: t.quote, color: 'var(--muted)' },
  { tag: t.processingInstruction, color: 'var(--muted)' },
]);

// Autosave: each change is saved after a short pause; one save in flight at a time.
let noteDate = null; // the note's key: YYYY-MM-DD, YYYY-Www / YYYY-MM / YYYY for a week / month / year note, book:PATH for a book's
let base = '';
// A book's note opens with additions (its section, today's date) that are only saved once you type:
// while the editor still shows exactly that, there is nothing to save.
let pristine = null;
// Before any note is on screen there is nothing to save (and nothing can be typed: the editor is locked).
const unsaved = () => {
  if (noteDate === null) return false;
  const body = view.state.doc.toString();
  return body !== base && body !== pristine;
};

// While the panel moves to another note (a day, a year, a book) the editor is read-only: what you type always
// lands in the note you see. It unlocks when the note arrives, or when moving fails.
const lock = new Compartment();
let locked = true;
function setLocked(on) {
  if (on === locked) return;
  locked = on;
  view.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(on)) });
}

// The note on screen was changed elsewhere since `base` (the panel's last load or save): merge the file's
// version with what is in the editor, line by line, keeping both.
// Returns the merge, or null when the file just holds what the panel itself sent (nothing to merge).
function catchUp(body) {
  const local = view.state.doc.toString(), before = base;
  base = body;
  pristine = null;
  if (ours.has(body)) return null;
  const merged = merge3(before, local, body);
  // not undoable: ⌘Z must not take the other side's change back out (autosave would then delete it from the file)
  if (merged.body !== local) {
    view.dispatch({ changes: lineChanges(local, merged.body), annotations: Transaction.addToHistory.of(false) });
  }
  return merged;
}
let notice = null; // a merge's message, shown again once the merged note is saved
const mergedStatus = (m, what) => (notice = m.conflict
  ? `${what}在别处也改了同一处：两份都留着了（你写的在前），请检查`
  : `${what}在别处被改过，已和你刚写的合在一起`);

// Moving to another note failed (a save or a load): stay on the note on screen, and say so.
function stayHere(message) {
  pending = null;
  clearTimeout(stepTimer);
  wantedDay = null;
  loadingKey = null;
  if (noteDate !== null) {
    setLocked(false);
    renderTitle();
  }
  setStatus(message);
}
let timer = null;
let inflight = false;
let sent = null; // the body of the save in flight
let pending = null; // a note to switch to once the current one is saved: { date, create } or { book }
const ours = new Set(); // bodies sent since the last confirmed save: a file holding one of them changed nowhere else
let loadingKey = null; // the note last asked for: answers for any other one were overtaken
let noteGen = 0; // counts note switches, so a pasted file only goes into the note it was pasted in

function requestSave(delay = SAVE_DELAY) {
  clearTimeout(timer);
  timer = setTimeout(flush, delay);
}

function flush() {
  clearTimeout(timer);
  const body = view.state.doc.toString();
  if (inflight || noteDate === null || !unsaved()) return;
  inflight = true;
  sent = body;
  ours.add(body);
  setStatus('保存中…');
  const cover = isBook(noteDate) && book?.coverRel ? { coverSrc: book.coverSrc, coverRel: book.coverRel } : {};
  post({ action: 'save', date: noteDate, base, body, ...cover });
}

function goToDay(day, create = false) {
  if (day !== noteDate) setLocked(true);
  opening = null; // a book still opening must not open after this
  loadingKey = day;
  pending = { date: day, create };
  flush();
  if (!inflight && !unsaved()) {
    pending = null;
    post({ action: 'load', date: day, create });
  }
}

// ---- 书 mode: the shelf, and the book whose note is open ----
let books = { section: '边读边想' }; // from Hammerspoon: the catalog's settings
let onShelf = false;
let book = null; // the open book: { entry, exists, coverSrc, coverRel }
let opening = null; // the catalog entry last asked for: only its note may open

function openBook(entry) {
  setLocked(true);
  pending = { book: entry };
  flush();
  if (!inflight && !unsaved()) {
    pending = null;
    opening = entry;
    shelf.opened(entry);
    setStatus('打开中…');
    post({ action: 'openBook', book: entry });
  }
}

function showShelf() {
  flush();
  onShelf = true;
  renderMode();
  shelf.reset();
  shelf.focus();
}

const shelf = createShelf($('shelf'), { post, onOpen: openBook });
// Quick repeated steps add up: the header follows at once and only the day you stop on loads.
let wantedDay = null, stepTimer = null;
const shown = () => wantedDay ?? noteDate;
const stepDay = (delta) => () => {
  const from = shown();
  if (!from || onShelf || isBook(from)) return true;
  closeAddMenu();
  const day = (wantedDay = shift(from, delta));
  loadingKey = day;
  setLocked(day !== noteDate);
  renderTitle(day);
  clearTimeout(stepTimer);
  stepTimer = setTimeout(() => goToDay(day), 150);
  return true;
};

const run = (fn) => (v) => {
  if (v.state.readOnly) return false;
  const tr = fn(v.state);
  if (tr) v.dispatch(tr);
  return !!tr;
};

// ---- Links: click a rendered link (or ⌘-click any) to open it ----
function openLink(e, v) {
  const el = e.target.closest?.('[data-target], [data-url]');
  if (!el || e.button !== 0) return false;
  const embed = el.classList.contains('cm-embed-image') || el.classList.contains('cm-embed-file');
  const line = v.state.doc.lineAt(v.posAtDOM(el)).number;
  const onCursorLine = v.state.selection.ranges.some((r) => v.state.doc.lineAt(r.head).number === line);
  if (onCursorLine && !e.metaKey && !embed) return false;
  e.preventDefault();
  flush();
  if (!canvas?.active && /\.canvas$/i.test(el.dataset.target || '') && !e.metaKey) { enterCanvas(el.dataset.target); return true; }
  post(el.dataset.url ? { action: 'open', url: el.dataset.url } : { action: 'open', target: el.dataset.target });
  return true;
}

// ---- Paste and drop, the way Obsidian handles them ----
let plainPaste = false; // ⌘⇧V pastes text as-is
const pendingAttachments = new Map();
let attachmentId = 0;

function attachFile(file, at) {
  if (file.size > MAX_ATTACHMENT) { setStatus(`${file.name} 超过 50MB，没有保存`); return; }
  const id = ++attachmentId;
  pendingAttachments.set(id, { at, gen: noteGen });
  setStatus('保存附件中…');
  const reader = new FileReader();
  reader.onload = () => {
    const data = String(reader.result).split(',')[1] || '';
    const pasted = !file.name || /^image\.\w+$/.test(file.name);
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*/, '');
    post({ action: 'attach', id, name: pasted ? '' : file.name, ext, data });
  };
  reader.readAsDataURL(file);
}

function onPaste(e, v) {
  if (v.state.readOnly) { e.preventDefault(); return true; } // moving to another note
  const data = e.clipboardData;
  if (!data) return false;
  const text = data.getData('text/plain');
  if (plainPaste) {
    plainPaste = false;
    v.dispatch(v.state.replaceSelection(text));
    return true;
  }
  const files = [...data.files];
  if (files.length) {
    for (const f of files) attachFile(f, v.state.selection.main.head);
    return true;
  }
  const link = linkOverSelection(v.state, text);
  if (link) { v.dispatch(link); return true; }
  const html = data.getData('text/html');
  if (html && !data.types.includes('vscode-editor-data')) {
    const md = htmlToMarkdown(html).trim();
    if (md) { v.dispatch(v.state.replaceSelection(md)); return true; }
  }
  return false;
}

function onDrop(e, v) {
  if (v.state.readOnly) { e.preventDefault(); return true; }
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return false;
  e.preventDefault();
  const at = v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? v.state.selection.main.head;
  for (const f of files) attachFile(f, at);
  return true;
}

const view = new EditorView({
  parent: $('editor'),
  state: EditorState.create({
    doc: '',
    extensions: [
      markdownExtension(),
      lock.of(EditorState.readOnly.of(true)),
      history(),
      drawSelection(), // WebKit's own caret isn't drawn in the borderless panel
      indentUnit.of('\t'),
      autocompletion({
        override: [
          (c) => wikilinkCompletions(c, index.notes, Object.keys(index.files)),
          (c) => tagCompletions(c, index.tags),
        ],
        icons: false,
      }),
      keymap.of([
        { key: 'Enter', run: run(newlineInList) },
        { key: 'Backspace', run: (v) => !v.state.readOnly && deleteMarkupBackward(v) },
        { key: 'Mod-t', run: run((s) => s.update(s.replaceSelection(clock() + ' '))) },
        indentWithTab, ...defaultKeymap, ...historyKeymap,
      ]),
      syntaxHighlighting(markdownStyle),
      livePreview,
      EditorView.lineWrapping,
      placeholder('写点什么… 支持 markdown'),
      EditorView.updateListener.of((u) => {
        if (!u.docChanged) return;
        for (const p of pendingAttachments.values()) p.at = attachmentSpot(p.at, u.changes);
        requestSave();
      }),
      EditorView.domEventHandlers({ mousedown: openLink, paste: onPaste, drop: onDrop }),
    ],
  }),
});

window.attached = ({ id, name, path }) => {
  const spot = pendingAttachments.get(id);
  pendingAttachments.delete(id);
  index.files[name] = path;
  if (spot && spot.gen !== noteGen) return setStatus(`${name} 已保存，但已经换了笔记，没有插入`);
  view.dispatch(embedAt(view.state, Math.min(spot?.at ?? view.state.selection.main.head, view.state.doc.length), name));
};

// ---- Header: which note, and 日 / 年 / 书 ----
const modeOf = (key) => (onShelf ? 'book' : kindOf(key ?? ''));
// 回到… and the ‹ › tooltips, by the kind of note on screen
const UNIT = { day: ['今天', '一天'], week: ['本周', '一周'], month: ['本月', '一个月'], year: ['今年', '一年'] };

function renderTitle(day = noteDate) {
  const mode = modeOf(day);
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === mode);
  for (const id of ['prev', 'day', 'next']) $(id).hidden = mode === 'book';
  $('back').hidden = $('booktitle').hidden = mode !== 'book' || onShelf;
  $('obsidian').hidden = mode !== 'book' || onShelf || !book?.exists;
  $('add').hidden = mode !== 'day' && mode !== 'year'; // mind maps and canvases go in day and year notes
  if (mode === 'book') closeAddMenu();
  if (mode === 'book') {
    $('today').hidden = true;
    if (!onShelf) $('booktitle').textContent = title(day);
    return;
  }
  const [now, step] = UNIT[mode];
  $('day').textContent = title(day);
  $('today').textContent = '回到' + now;
  $('today').hidden = day === current(day);
  $('prev').title = `前${step} ⌘[`;
  $('next').title = `后${step} ⌘]`;
}

// The shelf or the editor, and the header to match.
function renderMode() {
  $('shelf').hidden = !onShelf;
  $('editor').hidden = onShelf;
  renderTitle();
}

// The header follows at once; a year note is created as soon as you open it (week and month notes, like days, on first save).
function switchTo(key) {
  clearTimeout(stepTimer);
  wantedDay = key;
  renderTitle(key);
  goToDay(key, isYear(key));
}

let lastDay = null; // 日 brings you back to the day you left for a week, month, year or 书; 周 月 年 open the ones holding it
const PERIOD_OF = { week: weekOf, month: monthOf, year: yearOf };
for (const b of document.querySelectorAll('[data-mode]')) {
  b.addEventListener('click', () => {
    const from = shown() ?? isoDay();
    const want = b.dataset.mode;
    if (want === 'book') {
      if (kindOf(from) === 'day') lastDay = from;
      return showShelf();
    }
    if (want === modeOf(from)) return;
    if (kindOf(from) === 'day' && !onShelf) lastDay = from;
    const day = lastDay ?? isoDay();
    switchTo(want === 'day' ? day : PERIOD_OF[want](day));
  });
}
$('back').addEventListener('click', showShelf);
$('obsidian').addEventListener('click', () => {
  flush();
  post({ action: 'open', target: noteDate.slice('book:'.length) });
});

// ---- ＋: a new mind map, canvas or drawing, named in a small box, embedded here and opened in Obsidian ----
const addMenu = $('addmenu');
let naming = null; // the name box's request: { kind, date }
function closeAddMenu(refocus = false) {
  if (addMenu.hidden) return;
  addMenu.hidden = true;
  naming = null;
  if (refocus) window.focusEditor();
}
const canAdd = () => noteDate !== null && shown() === noteDate && !isBook(noteDate) && !onShelf;
$('add').addEventListener('click', () => {
  if (!addMenu.hidden) return closeAddMenu(true);
  addMenu.replaceChildren(...mapKinds(index).map(({ kind, label }) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => {
      if (!canAdd()) return closeAddMenu(true);
      naming = { kind, date: noteDate, label };
      addMenu.replaceChildren(nameBox(naming, ''));
      post({ action: 'mapName', kind, date: noteDate }); // the default name comes back to window.mapName
    });
    return b;
  }));
  addMenu.hidden = false;
});
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.add')) closeAddMenu(); });

function nameBox(request, defaultName) {
  const form = document.createElement('form');
  form.className = 'namebox';
  const label = document.createElement('div');
  label.textContent = `新建 ${request.label.replace(/^\S+\s/, '')}`;
  const input = document.createElement('input');
  input.placeholder = defaultName || '…';
  input.spellcheck = false;
  input.autocomplete = 'off';
  const hint = document.createElement('div');
  hint.className = 'namehint';
  hint.textContent = '留空就用框里的默认名 · 回车创建 · Esc 取消';
  const ok = document.createElement('button');
  ok.type = 'submit';
  ok.textContent = '创建并打开';
  form.append(label, input, hint, ok);
  // Enter that picks a 中文 candidate must not create it: WebKit reports it as keyCode 229
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && imeKey(e)) { e.preventDefault(); e.stopPropagation(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const req = naming;
    closeAddMenu();
    if (!req || !canAdd() || req.date !== noteDate) return setStatus('已经换了笔记，没有新建');
    flush();
    setStatus('新建中…');
    post(newMapRequest(req, input.value));
  });
  setTimeout(() => input.focus(), 0);
  return form;
}

// The default name for the box: what it will be called if you type nothing.
window.mapName = ({ kind, date, name }) => {
  if (naming?.kind !== kind || naming?.date !== date) return;
  const input = addMenu.querySelector('.namebox input');
  if (input) input.placeholder = name;
};

$('prev').addEventListener('click', stepDay(-1));
$('next').addEventListener('click', stepDay(1));
$('today').addEventListener('click', () => switchTo(current(shown() ?? isoDay())));

// Each note's cursor and scroll, so reopening the panel or coming back to a note picks up there.
const places = new Map();
function rememberPlace() {
  if (noteDate === null) return;
  const { anchor, head } = view.state.selection.main;
  places.set(noteDate, { anchor, head, scrollTop: view.scrollDOM.scrollTop });
}

// ---- API called from Hammerspoon ----

// `body` is what the file holds; `shown` what the editor starts with; `cursor` >= 0 puts the cursor there.
function showNote(date, body, shown = body, cursor = -1) {
  if (date !== noteDate) closeAddMenu(); // the name box was for the note that is going away
  if (unsaved() && date === noteDate) { // keep what was typed; take in whatever changed in the file meanwhile
    wantedDay = null;
    setLocked(false);
    renderTitle();
    const merged = body !== base && !inflight ? catchUp(body) : null;
    if (merged) setStatus(mergedStatus(merged, isBook(date) ? '笔记' : '日报'));
    requestSave();
    return;
  }
  rememberPlace();
  if (date !== noteDate) {
    noteGen++;
    ours.clear();
  }
  const place = cursor >= 0 ? { anchor: cursor, head: cursor, scrollTop: null } : placeFor(places.get(date), shown.length);
  noteDate = date;
  wantedDay = null;
  base = body;
  pristine = shown;
  view.dispatch({
    // an unchanged note is left as it is, so nothing on screen moves
    changes: shown === view.state.doc.toString() ? [] : { from: 0, to: view.state.doc.length, insert: shown },
    selection: { anchor: place.anchor, head: place.head },
    scrollIntoView: place.scrollTop === null, // the first time: at the end, ready to keep writing
  });
  if (place.scrollTop !== null) view.scrollDOM.scrollTop = place.scrollTop;
  clearTimeout(timer);
  setLocked(false);
  const fromShelf = onShelf;
  onShelf = false;
  renderMode();
  setStatus('');
  if (fromShelf) window.focusEditor();
}

window.loadNote = ({ date, body }) => {
  // A late response for the old editor must not unlock it under a new date.
  if (date !== (loadingKey ?? noteDate)) return;
  loadingKey = null;
  if (date !== noteDate && unsaved()) { // typed into the note on screen meanwhile: save that first, then come back
    pending = { date };
    return flush();
  }
  if (date !== noteDate) book = null;
  showNote(date, body);
};

window.loadFailed = (message) => stayHere('读取失败：' + message);

// A book's note, or the template for a book that has none yet; prepared with today's date to talk under.
window.loadBook = ({ key, date, body, exists, coverSrc, coverRel }) => {
  if (key !== opening?.key) return; // an earlier click's answer, overtaken by a later click
  if (unsaved() && date === noteDate) { // the book you are in, typed into since: keep it, catch up with the file
    setLocked(false);
    const merged = exists && body !== base && !inflight ? catchUp(body) : null;
    if (merged) setStatus(mergedStatus(merged, '笔记'));
    requestSave();
    return;
  }
  if (unsaved()) { // typed into the note on screen while this one was opening: save that first, then open
    pending = { book: opening };
    return flush();
  }
  rememberPlace(); // reopening the book you are in keeps your place on the same day
  const entry = opening ?? book?.entry;
  const fill = exists && entry ? { author: entry.author, doubanId: entry.doubanId, cover: coverRel && `"[[${coverRel}]]"` } : {};
  const ready = prepareBookNote(body, { section: books.section, day: isoDay(), fill, remembered: places.has(date) });
  book = { entry, exists, coverSrc, coverRel };
  showNote(date, body, ready.body, ready.cursor);
};

window.setBooks = (data) => {
  books = data;
  document.querySelector('[data-mode="book"]').hidden = false;
  shelf.setBooks(data.books, data.doubanSearch);
  if (data.plan) post({ action: 'plan', args: ['show'] }); // the reading plan, if the config names one
};
window.setRecents = (recents) => shelf.setRecents(recents);
window.setPlan = (plan) => shelf.setPlan(plan);
window.planError = (message) => shelf.planError(message);
window.coversLoaded = (paths) => shelf.coversLoaded(paths);
window.doubanResults = (result) => shelf.doubanResults(result);

window.setIndex = (idx) => {
  index = idx;
  view.dispatch({ userEvent: 'index' }); // re-render embeds now that their files resolve
};

window.saved = ({ date, body }) => {
  inflight = false;
  if (date === noteDate) {
    ours.clear(); // the file has confirmed a body: it is the base now
    const next = afterSave({ sent, stored: body, now: view.state.doc.toString() });
    base = next.base;
    pristine = null; // saved: from now on any change is a change
    if (book && isBook(date)) {
      book.exists = true;
      book.coverRel = null; // copied in with this save
      renderTitle();
    }
    setStatus(next.mismatch ? '文件里存下的内容和面板不一致，请在 Obsidian 里检查' : notice ?? '已保存');
    notice = null;
    if (next.again && !pending) return requestSave(0);
  }
  continuePending();
};

// The move to another note that was waiting for the save.
function continuePending() {
  if (pending?.book) openBook(pending.book); // these save anything typed meanwhile first
  else if (pending) goToDay(pending.date, pending.create);
}

// The new file exists: link it where the cursor is (if that note is still on screen), then go draw in Obsidian.
window.mapCreated = ({ path, date, vault }) => {
  setStatus('');
  const open = { action: 'open', target: path, vault, fresh: true };
  if (date !== noteDate) { // you moved to another note meanwhile: the panel hides, so say it with an alert
    return post({ ...open, notice: `已新建 ${path.split('/').pop()}，但没插进日报（已换到别的笔记）` });
  }
  view.dispatch(insertEmbed(view.state, path)); // a conflict on its save merges, so the link stays
  flush();
  if (/\.canvas$/i.test(path)) enterCanvas(path);
  else post(open);
};

window.mapFailed = (message) => setStatus('新建失败：' + message);

window.saveFailed = (message) => { inflight = false; stayHere('保存失败：' + message); };
window.attachFailed = (message) => setStatus(message);

// The save found the file changed elsewhere: merge, keeping both sides, then save the merge.
// (A move to another note waiting on this save goes ahead once the merge is saved.)
window.conflict = (current) => {
  inflight = false;
  if (current.date !== noteDate) return;
  const merged = catchUp(current.body);
  if (merged) setStatus(mergedStatus(merged, isBook(current.date) ? '笔记' : '日报'));
  if (unsaved()) return requestSave(0);
  notice = null; // the file already holds everything: nothing more to save
  continuePending();
};


const bridge = channel(post);
window.canvasReply = bridge.reply;
function cardEditor(parent, doc, onChange) {
  return new EditorView({
    parent, root: parent.getRootNode(), doc,
    extensions: [
      markdownExtension(), history(), drawSelection(), indentUnit.of('\t'), livePreview,
      syntaxHighlighting(markdownStyle), EditorView.lineWrapping,
      EditorView.contentAttributes.of({'aria-label':'卡片 Markdown',spellcheck:'false'}),
      placeholder('写点什么…  @ 加时间'),
      autocompletion({override:[
        (c) => whenCompletions(c),
        (c) => wikilinkCompletions(c, index.notes, Object.keys(index.files)),
        (c) => tagCompletions(c, index.tags),
      ], icons:false}),
      keymap.of([
        {key:'Enter', run:run(newlineInList)},
        {key:'Mod-t', run:run((s) => s.update(s.replaceSelection(stampNow())))},
        {key:'Backspace', run:deleteMarkupBackward},
        indentWithTab, ...defaultKeymap, ...historyKeymap,
      ]),
      EditorView.updateListener.of((u)=>{if (u.docChanged) onChange(u.state.doc.toString());}),
    ],
  });
}
function enterCanvas(path) {
  closeAddMenu();
  flush();
  if (!canvas) canvas = createCanvas($('panels'), {
    post, request:bridge.request, attach:bridge.attach, cardEditor,
    files:() => (index.notes || []).map(n => (n.folder ? n.folder + '/' : '')+n.name+'.md')
      .filter(path=>! /(?:^|\/)(?:_trash|private|私密)\//i.test(path)),
    noteKey:()=>noteDate,
    journalState(key) {
      return { ready: noteDate === key && !locked && !onShelf,
        waiting: !!loadingKey || !!pending || !!wantedDay, status: $('status').textContent };
    },
    loadNote(key) {
      if (key === noteDate && !onShelf && !locked && !wantedDay && !loadingKey) return;
      clearTimeout(stepTimer);
      wantedDay=key; renderTitle(key);
      goToDay(key,false);
    },
    selection(key) {
      if (locked || onShelf || key !== noteDate) return '';
      const {from,to,head}=view.state.selection.main;
      return (from!==to?view.state.sliceDoc(from,to):view.state.doc.lineAt(head).text).trim();
    },
    noteFocused:()=>view.hasFocus,
    measure:()=>requestAnimationFrame(()=>view.requestMeasure()),
    flushNote:flush,
    returnToEditor(){
      view.requestMeasure();
      if (onShelf || noteDate) renderMode();
      window.focusEditor();
      if (!onShelf && noteDate && !isBook(noteDate) && !unsaved() && !inflight) goToDay(noteDate);
    }
  });
  view.contentDOM.blur();
  canvas.start(path);
}
$('canvasMode').title = '打开自由画布 ⌘⇧C';
$('canvasMode').addEventListener('click',()=>enterCanvas());
window.flush = () => { flush(); if(canvas?.active)canvas.pause(); };
window.panelCanReload = () => !unsaved() && !inflight && !naming && !pendingAttachments.size && (!canvas || canvas.canReload());


// Opening the panel shows today's note, or this year's if you left it on a year; in 书 mode the shelf,
// or the book you were in (a new day gets its date).
window.reopen = () => {
  if (canvas?.active) return canvas.resume();
  closeAddMenu();
  if (onShelf) return showShelf();
  if (isBook(noteDate ?? '') && book?.entry) return openBook(book.entry);
  switchTo(current(shown() ?? isoDay()));
};
window.focusEditor = () => {
  if (canvas?.active) return canvas.focus();
  if (onShelf) return shelf.focus();
  view.focus();
  if (!view.hasFocus) setTimeout(() => view.focus(), 30);
};

// ---- Window behaviour ----

// A file dropped outside the editor would otherwise replace the page with that file.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
}

// The header and footer move the window, like a title bar; the edges resize it.
for (const handle of document.querySelectorAll('.head, .foot')) {
  handle.addEventListener('mousedown', (e) => {
    if (e.button === 0 && !e.target.closest('button, input, .add')) { e.preventDefault(); post({ action: 'drag' }); }
  });
}
for (const grip of document.querySelectorAll('[data-edge]')) {
  grip.addEventListener('mousedown', (e) => {
    if (e.button === 0) { e.preventDefault(); post({ action: 'resize', edge: grip.dataset.edge }); }
  });
}

// ⌘= / ⌘- / ⌘0 zoom like a browser, flashing the new percentage; Hammerspoon remembers the level.
let zoom = 1, zoomTimer = null;
const applyZoom = (level) => {
  zoom = level;
  document.querySelector('.box').style.zoom = level;
};
window.setZoom = (level) => { if (level !== zoom) applyZoom(level); };
const ZOOM_KEYS = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1, Digit0: 0, Numpad0: 0 };
function zoomKey(e) {
  const direction = ZOOM_KEYS[e.code];
  if (!e.metaKey || e.ctrlKey || e.altKey || direction === undefined) return false;
  e.preventDefault();
  e.stopPropagation();
  applyZoom(stepZoom(zoom, direction));
  post({ action: 'zoom', level: zoom });
  const badge = $('zoom');
  badge.textContent = `${Math.round(zoom * 100)}%`;
  badge.classList.add('show');
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => badge.classList.remove('show'), 1200);
  return true;
}

// Hammerspoon needs to know whether ⌃Space should close the panel or call it back.
window.addEventListener('focus', () => post({ action: 'focus', focused: true }));
window.addEventListener('blur', () => post({ action: 'focus', focused: false }));

document.addEventListener('keydown', (e) => {
  if (canvas?.active) {
    if (e.metaKey && e.shiftKey && e.code==='KeyC' && !imeKey(e)) {
      e.preventDefault(); e.stopPropagation(); canvas.exit();
    } else if (e.target.closest?.('#editor')) {
      const step = dayStep(e);
      if (step) { e.preventDefault(); e.stopPropagation(); canvas.step(step); return; }
      if (e.key === 'Escape' && !imeKey(e) && !document.querySelector('.cm-tooltip-autocomplete')) {
        e.preventDefault(); flush(); post({action:'hide'});
      }
      if (e.metaKey && e.shiftKey && e.key.toLowerCase()==='v') plainPaste=true;
    } else if (e.target === document.body) {
      const stage = $('panels').shadowRoot?.querySelector('#stage');
      if (stage && !imeKey(e)) {
        stage.focus({preventScroll:true});
        const allowed = stage.dispatchEvent(new KeyboardEvent('keydown', {key:e.key, code:e.code,
          metaKey:e.metaKey,shiftKey:e.shiftKey,ctrlKey:e.ctrlKey,altKey:e.altKey,bubbles:true,cancelable:true}));
        if (!allowed) e.preventDefault();
      }
    }
    return;
  }
  if (e.metaKey && e.shiftKey && e.code==='KeyC' && !imeKey(e)) {
    e.preventDefault(); e.stopPropagation(); enterCanvas(); return;
  }
  if (zoomKey(e)) return;
  const step = dayStep(e);
  if (step) {
    e.preventDefault();
    e.stopPropagation();
    stepDay(step)();
    return;
  }
  if (e.key === 'Escape' && !imeKey(e)) {
    if (document.querySelector('.cm-tooltip-autocomplete')) return; // Esc closes the suggestions first
    if (!addMenu.hidden) { e.preventDefault(); return closeAddMenu(true); } // and the ＋ menu or name box
    e.preventDefault();
    flush();
    post({ action: 'hide' });
  }
  if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 'v') plainPaste = true;
}, true);

window.__view = view;
window.__switchTo = switchTo; // for driving the panel in tests
