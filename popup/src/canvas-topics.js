import { decodeNote, encodeNote, cardSource } from './canvas-model.js';

export function titleOf(n) {
  if (n._newTopic) return n._newTopic;
  if (n.file)
    return n.file
      .split('/')
      .pop()
      .replace(/\.(md|canvas)$/i, '');
  return n.title || (n.kind === 'sticky' ? '便签' : '未命名主题');
}

// Legacy embedded text has no file. Keep its # heading separate from body
// edits without touching existing whitespace, CRLF, source or discussions.
export function topicSource(n) {
  const raw = cardSource(n);
  if (n.file || n._newTopic || !n.title) return raw;
  const heading = /^# [^\n]+(?:\n\n?|\n?$)/.exec(raw.text)?.[0];
  if (!heading) return raw;
  const text = raw.text.slice(heading.length);
  return {
    text,
    write(value) {
      const head = value && !heading.endsWith('\n') ? heading + '\n\n' : heading;
      if (!value && text) return raw.write(heading.trimEnd());
      return raw.write(head + value);
    },
  };
}

// The card's Markdown with the task whose mark is at `at` in n.body ticked or unticked.
export function tickTask(n, at) {
  if (!/^\[[ xX]\]$/.test(n.body.slice(at - 1, at + 2))) return null;
  const { text, write } = topicSource(n);
  const start = text.startsWith('# ' + n.title + '\n') && n.title ? text.indexOf('\n') : 0;
  const i = text.indexOf(n.body, start) + at;
  return write(text.slice(0, i) + (text[i] === ' ' ? 'x' : ' ') + text.slice(i + 1));
}

// Where in the source is the `offset`-th character of the `index`-th drawn piece of text? Pieces are
// verbatim runs of the source in order, apart from a few the panel words itself (time chips).
export function sourceOffset(source, pieces, index, offset) {
  let at = 0;
  for (let i = 0; i <= index; i++) {
    const found = source.indexOf(pieces[i], at);
    if (i === index) return found < 0 ? at : found + offset;
    if (found >= 0) at = found + pieces[i].length;
  }
  return at;
}

const frontMatter = /^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)/;
const field = /^(panel_status|status):[ \t]*(['"]?)(未完成|已完成)\2([ \t]*(?:#[^\r\n]*)?)\r?$/gm;
function statusProperty(header) {
  const entries = [...header.matchAll(field)];
  return entries.find((m) => m[1] === 'panel_status') || entries[0];
}
export function topicDone(n, boards) {
  if (n.topic && boards[n.topic]) return !!boards[n.topic].done;
  if (n.shared && !n.external) {
    const match = statusProperty(frontMatter.exec(n._markdown || '')?.[0] || '');
    if (match) return match[3] === '已完成';
  }
  return n.panelDone === true;
}
export function withStatus(markdown, done) {
  const header = frontMatter.exec(markdown)?.[0],
    value = done ? '已完成' : '未完成';
  const nl = markdown.includes('\r\n') ? '\r\n' : '\n';
  if (!header) return ['---', 'status: ' + value, '---', '', markdown].join(nl);
  const match = statusProperty(header);
  if (match) {
    const i = match.index + match[0].indexOf(match[3]);
    return markdown.slice(0, i) + value + markdown.slice(i + match[3].length);
  }
  const key = /^status:/m.test(header) ? 'panel_status' : 'status';
  if (/^panel_status:/m.test(header)) throw Error('笔记中的 panel_status 有自定义取值，请先在 Obsidian 确认');
  const i = header.lastIndexOf('---');
  return markdown.slice(0, i) + key + ': ' + value + nl + markdown.slice(i);
}
export function shownCards(board, filter, boards) {
  if (filter === 'all') return board.nodes;
  return board.nodes.filter((n) => n.kind !== 'group' && topicDone(n, boards) === (filter === 'done'));
}
export function boardGroups(boards, sort = 'default') {
  const groups = { todo: [], done: [] };
  const entries = Object.entries(boards);
  if (sort === 'az') entries.sort((a, b) => a[1].title.localeCompare(b[1].title, 'zh-Hans-CN'));
  for (const pair of entries) groups[pair[1].done ? 'done' : 'todo'].push(pair);
  return groups;
}

// Swap a provisional Topic for its native file node. Rebase typing that
// occurred while the local bridge allocated a unique filename.
export function asFile(n, result, submitted) {
  const prefix = result.body.slice(0, result.body.length - submitted.length);
  const { _newTopic, tasks, source, ...rest } = n;
  let body = prefix + encodeNote(n);
  if (!!n.panelDone !== topicDone({ shared: true, _markdown: result.body }, {}))
    body = withStatus(body, !!n.panelDone);
  const note = decodeNote(body),
    sticky = note.kind === 'sticky';
  return {
    ...rest,
    ...note,
    kind: 'file',
    shared: true,
    sticky,
    file: result.path,
    icon: sticky ? 'sticky-note' : 'file-text',
  };
}

// Local recovery copies must not keep a live reference to the conflicting
// Markdown file. Retain the display name, body and discussion as native text.
export function standaloneTopic(n, boards) {
  if (!n.shared && !n._newTopic) return n;
  const { file, subpath, shared, external, _newTopic, _item, ...rest } = n;
  const text = encodeNote(n);
  const body = n.shared ? text.replace(frontMatter, '').replace(/^(?:\r?\n)+/, '') : text;
  if (_item) {
    const { file, subpath, ...raw } = _item.raw;
    rest._item = { ..._item, raw };
  }
  return {
    ...rest,
    ...decodeNote('# ' + titleOf(n) + (body ? '\n\n' + body : ''), true),
    panelDone: topicDone(n, boards),
  };
}
