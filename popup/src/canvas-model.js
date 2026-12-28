// JSON Canvas 1.0 adapters. _item, _canvas and _markdown are serializable so
// undo/redo can restore the *original* file, including fields only plugins know.
const check = (ok, message) => {
  if (!ok) throw new Error('画布格式错误，' + message);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const colors = ['gray', 'rose', '#F39643', 'amber', 'green', 'blue', 'violet'];
const sides = ['top', 'right', 'bottom', 'left'];
const directions = ['none', 'back', 'forward', 'both'];

// Display ids are used as DOM attributes. Keep Obsidian's ids and allocate
// predictable private ids for foreign ones; references always use the originals.
function idsFor(items, reserved = new Set()) {
  const used = new Set([...reserved, ...items.map((item) => item.id)]);
  const ids = new Map();
  for (const { id } of items) {
    check(typeof id === 'string' && id, '缺少节点或连线标识');
    check(!ids.has(id), '节点或连线标识重复');
    let safe = id;
    if (reserved.has(id) || !/^[a-f0-9]{16}$/.test(id)) {
      let v = 0;
      for (let i = 0; i < id.length; i++) v = (Math.imul(v, 31) + id.charCodeAt(i)) >>> 0;
      do {
        safe = (v++).toString(16).padStart(16, '0');
      } while (used.has(safe));
      used.add(safe);
    }
    ids.set(id, safe);
  }
  return ids;
}

function colorFor(c) {
  if (/^#[a-f0-9]{6}$/i.test(c)) return c;
  return /^[1-6]$/.test(c) ? colors[Number(c)] : 'gray';
}

function webURL(url) {
  try {
    const target = new URL(url);
    if (/^https?:\/\//i.test(url) && !target.username && !target.password) return target;
  } catch {
    /* non-web URI, keep the original but do not make it clickable */
  }
}

function decodeNode(raw, ids) {
  const { x, y, width: w, height: h } = raw;
  check([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0, '节点尺寸不正确');
  const id = ids.get(raw.id);
  const item = { id, x, y, w, h, color: colorFor(raw.color), comments: [], body: '', _item: { id, raw } };
  if (typeof raw.panelDone === 'boolean') item.panelDone = raw.panelDone;
  if (raw.type === 'text') return { ...item, ...decodeNote(raw.text ?? '', true) };
  if (raw.type === 'file') {
    const file = raw.file;
    check(typeof file === 'string' && file, '缺少文件路径');
    const title = file
      .split('/')
      .pop()
      .replace(/\.(canvas|md)$/i, '');
    const ref = /\.canvas$/i.test(file) ? { kind: 'topic', topic: file } : { kind: 'file' };
    return { ...item, ...ref, title, file, subpath: raw.subpath };
  }
  if (raw.type === 'link') {
    const link = webURL(raw.url);
    return {
      ...item,
      kind: 'link',
      title: link?.hostname || '外部链接',
      url: link ? raw.url : '',
      body: raw.url || '',
    };
  }
  if (raw.type === 'group')
    return {
      ...item,
      kind: 'group',
      title: raw.label || '',
      background: raw.background,
      backgroundStyle: raw.backgroundStyle,
    };
  return { ...item, kind: 'unknown', title: '其他节点' };
}

function decodeEdge(raw, id, ids, byId) {
  const a = ids.get(raw.fromNode),
    b = ids.get(raw.toNode);
  const start = byId.get(a),
    end = byId.get(b);
  check(start && end, '连线找不到对应的卡片');
  const x = end.x + end.w / 2 - start.x - start.w / 2;
  const y = end.y + end.h / 2 - start.y - start.h / 2;
  const side = Math.abs(x) >= Math.abs(y) ? (x < 0 ? 3 : 1) : y < 0 ? 0 : 2;
  const as = sides.includes(raw.fromSide) ? raw.fromSide : sides[side];
  const bs = sides.includes(raw.toSide) ? raw.toSide : sides[(side + 2) % 4];
  const dir = directions[(raw.fromEnd === 'arrow' ? 1 : 0) + (raw.toEnd === 'none' ? 0 : 2)];
  return { id, a, b, as, bs, dir, label: raw.label || '', color: colorFor(raw.color), _item: { id, raw, as, bs } };
}

export function decodeCanvas(doc) {
  check(doc && typeof doc === 'object' && !Array.isArray(doc), '不能识别这个文件');
  const { nodes: cards = [], edges: wires = [], ...extra } = doc;
  check(Array.isArray(cards) && Array.isArray(wires), '节点和连线应为数组');
  const ids = idsFor(cards);
  const edgeIds = idsFor(wires, new Set(ids.values()));
  const nodes = cards.map((n) => decodeNode(n, ids));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = wires.map((e) => decodeEdge(e, edgeIds.get(e.id), ids, byId));
  return { nodes, edges, _canvas: { extra, nodes: !!doc.nodes, edges: !!doc.edges } };
}

function baseItem(item) {
  const previous = item._item;
  const raw = previous?.raw || {};
  const result = { ...raw, id: previous?.id === item.id ? raw.id : item.id };
  if ((item.color || 'gray') !== colorFor(raw.color)) {
    const index = colors.indexOf(item.color);
    if (!item.color || item.color === 'gray') delete result.color;
    else if (index > 0) result.color = String(index);
    else if (/^#[a-f0-9]{6}$/i.test(item.color)) result.color = item.color;
  }
  return result;
}

function encodeNode(n) {
  const out = baseItem(n);
  if (typeof n.panelDone === 'boolean' && (!n.shared || n.external) && !n.topic) out.panelDone = n.panelDone;
  for (const [key, value] of Object.entries({ x: n.x, y: n.y, width: n.w, height: n.h })) {
    check(Number.isFinite(value), '缺少节点坐标或尺寸');
    if (value !== out[key]) out[key] = Math.round(value);
  }
  if (n.file || n.kind === 'file' || n.kind === 'topic') {
    if (out.type === 'text') delete out.text;
    if (out.type === 'link') delete out.url;
    out.type = 'file';
    out.file = n.file || n.topic;
    check(typeof out.file === 'string' && out.file, '缺少文件路径');
    if (n.subpath !== undefined) out.subpath = n.subpath;
  } else if (n.kind === 'group') {
    out.type = 'group';
    if (n.title !== (out.label || '')) out.label = n.title;
    if (n.background !== undefined) out.background = n.background;
    if (n.backgroundStyle !== undefined) out.backgroundStyle = n.backgroundStyle;
  } else if (n.kind === 'link') {
    out.type = 'link';
    if (n.url && n.url !== out.url) {
      check(webURL(n.url), '请输入完整的 HTTP 或 HTTPS 地址');
      out.url = n.url;
    }
    check(typeof out.url === 'string', '缺少网址');
  } else if (n.kind !== 'unknown') {
    const text = encodeNote(n);
    if (out.type !== 'text' || text !== (out.text ?? '')) out.text = text;
    out.type = 'text';
  }
  return out;
}

function encodeEdge(e, ids) {
  const out = baseItem(e);
  out.fromNode = ids.get(e.a);
  out.toNode = ids.get(e.b);
  check(out.fromNode && out.toNode, '连线找不到对应的卡片');
  if (e.as !== e._item?.as) out.fromSide = e.as;
  if (e.bs !== e._item?.bs) out.toSide = e.bs;
  if (e.label !== (out.label || '') && e.label !== undefined) out.label = e.label;
  const d = directions.indexOf(e.dir || 'forward');
  check(d >= 0, '连线方向不正确');
  const from = d & 1 ? 'arrow' : 'none',
    to = d & 2 ? 'arrow' : 'none';
  if (from !== (out.fromEnd ?? 'none')) out.fromEnd = from;
  if (to !== (out.toEnd ?? 'arrow')) out.toEnd = to;
  return out;
}

export function encodeCanvas(board) {
  const metadata = board._canvas;
  const out = { ...metadata?.extra };
  const nodes = board.nodes.map(encodeNode);
  const ids = new Map(board.nodes.map((n, i) => [n.id, nodes[i].id]));
  const edges = board.edges.map((e) => encodeEdge(e, ids));
  for (const items of [nodes, edges])
    check(new Set(items.map((item) => item.id)).size === items.length, '标识重复');
  if (!metadata || metadata.nodes || nodes.length) out.nodes = nodes;
  if (!metadata || metadata.edges || edges.length) out.edges = edges;
  return out;
}

// Only Panel's tagged *trailing* sections have special meaning. Obsidian sees
// plain Markdown, clickable source links and checkboxes. All other body text,
// including unmarked "### 讨论" headings, stays part of the note.
const discussion = '%%panel:discussion%%';
const sticky = '%%panel:sticky%%';
const sourceRE =
  /^%%panel:source (\d{4}-\d{2}-\d{2}) (day|week|month|year)%%\n来源 (?:\[\[([^\n|]+)\|([^\n]+)\]\]|([^\n]+))$/m;
const checkRE = /^- \[([ xX])\][ \t]+(.+)$/;
const toLF = (s) => s.replace(/\r\n/g, '\n');

function parseNote(text, embedded = false) {
  check(typeof text === 'string', '卡片正文应为文字');
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const prefix = embedded
    ? ''
    : text.match(/^\uFEFF?---[ \t]*\r?\n(?:[^\n]*\n)*?---[ \t]*(?:\r?\n|$)(?:\r?\n)*/)?.[0] || '';
  let main = text,
    comments = [];
  const at = text.lastIndexOf(discussion);
  if (at >= prefix.length && (!at || text[at - 1] === '\n')) {
    const tail = toLF(text.slice(at)).replace(/\n+$/, '').split('\n');
    if (
      tail[0] === discussion &&
      tail[1] === '### 讨论' &&
      tail[2]?.startsWith('- ') &&
      tail.slice(2).every((line) => line.startsWith('- ') || line.startsWith('  '))
    ) {
      main = text.slice(0, at);
      for (const line of tail.slice(2)) {
        if (line.startsWith('- ')) comments.push(line.slice(2));
        else comments[comments.length - 1] += '\n' + line.slice(2);
      }
    }
  }

  let body = toLF(main.slice(prefix.length)).replace(/\n+$/, '');
  const n = { kind: 'note', title: '', comments };
  const title = /^# ([^\n]+)(?:\n\n?|\n?$)/.exec(body);
  if (title) {
    n.title = title[1];
    body = body.slice(title[0].length);
  }
  const source = body.match(sourceRE);
  if (source && source.index + source[0].length === body.length) {
    n.source = { date: source[1], period: source[2], label: source[4] || source[5] };
    if (source[3]) n.source.path = source[3];
    body = body.slice(0, source.index).replace(/\n+$/, '');
  }
  if (body === sticky || body.endsWith('\n' + sticky)) {
    n.kind = 'sticky';
    body = body.slice(0, -sticky.length).replace(/\n+$/, '');
  }
  const lines = body.split('\n');
  let start = lines.length;
  while (start > 0 && checkRE.test(lines[start - 1])) start--;
  if (start < lines.length) {
    n.tasks = lines.splice(start).map((line) => {
      const [, done, t] = line.match(checkRE);
      return { done: done !== ' ', t };
    });
    body = lines.join('\n').replace(/\n+$/, '');
  }
  n.body = body;
  return { n, nl, prefix, main };
}

export function decodeNote(text, embedded = false) {
  return { ...parseNote(text, embedded).n, _markdown: text, _embedded: embedded };
}

function sameSource(a, b) {
  return ['date', 'period', 'label', 'path'].every((k) => a?.[k] === b?.[k]);
}

function addSection(main, text, nl) {
  if (!text) return main;
  const gap = !main || main.endsWith(nl + nl) ? '' : main.endsWith(nl) ? nl : nl + nl;
  return main + gap + text;
}

export function encodeNote(n) {
  const original = n._markdown || '';
  const { n: before, nl, prefix, main } = parseNote(original, n._embedded);
  const title = n.title || '',
    body = toLF(n.body || '');
  const tasks = n.tasks || [],
    comments = n.comments || [];
  const isSticky = n.kind === 'sticky' || (n.kind === 'file' && before.kind === 'sticky');
  const unchanged =
    title === before.title &&
    body === before.body &&
    sameSource(n.source, before.source) &&
    isSticky === (before.kind === 'sticky') &&
    same(
      tasks.map((t) => t.t),
      (before.tasks || []).map((t) => t.t)
    );
  let text;
  if (unchanged) {
    text = main;
    if (tasks.some((task, i) => task.done !== before.tasks[i].done)) {
      // Toggle just the selected boxes, retaining upper-case X and task spacing elsewhere.
      const matches = [...main.matchAll(/^- \[([ xX])\][ \t]+.+/gm)].slice(-tasks.length);
      for (const [i, m] of matches.entries()) {
        if (tasks[i].done !== before.tasks[i].done) {
          const at = m.index + 3;
          text = text.slice(0, at) + (tasks[i].done ? 'x' : ' ') + text.slice(at + 1);
        }
      }
    }
    if (same(comments, before.comments)) return text + original.slice(main.length);
  } else {
    const sections = [title && '# ' + title, body];
    if (tasks.length)
      sections.push(tasks.map((task) => '- [' + (task.done ? 'x' : ' ') + '] ' + task.t).join('\n'));
    if (isSticky) sections.push(sticky);
    if (n.source) {
      const { date, period, path, label } = n.source;
      sections.push(
        '%%panel:source ' + date + ' ' + period + '%%\n来源 ' + (path ? '[[' + path + '|' + label + ']]' : label)
      );
    }
    text = prefix + sections.filter(Boolean).join('\n\n').replace(/\n/g, nl);
  }
  if (comments.length) {
    const tail = [discussion, '### 讨论', ...comments.map((c) => '- ' + toLF(c).replace(/\n/g, '\n  '))];
    text = addSection(text, tail.join('\n').replace(/\n/g, nl), nl);
  }
  return text;
}

// Only the user's Markdown is editable here. Keep the original bytes of the
// YAML header and of trailing Panel sections (source, sticky type and discussion).
export function cardSource(card) {
  const original = encodeNote(card);
  const { n, main, prefix, nl } = parseNote(original, card._embedded);
  let end = main.length;
  if (n.source) end = main.lastIndexOf('%%panel:source ');
  if (n.kind === 'sticky') end = main.lastIndexOf(sticky, end);
  if (end < original.length) {
    end = prefix.length + original.slice(prefix.length, end).replace(/(?:\r?\n){1,2}$/, '').length;
  }
  const tail = original.slice(end);
  const text = toLF(original.slice(prefix.length, end));
  return {
    text,
    write(value) {
      if (value === text) return original;
      const body = value.replace(/\n/g, nl);
      const sep = body && tail && !tail.startsWith(nl) ? nl + nl : '';
      const head = prefix && !prefix.endsWith('\n') && body ? prefix + nl : prefix;
      return head + body + sep + tail;
    },
  };
}
