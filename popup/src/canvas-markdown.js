import { parser, Strikethrough, Autolink, TaskList } from '@lezer/markdown';
import { describeWhen, findWhens } from './when.js';

// Treat Obsidian syntax as tokens, so it never runs over generated HTML or inside code.
const highlight = { resolve: 'Highlight', mark: 'HighlightMark' };
const markdown = parser.configure([
  Strikethrough,
  Autolink,
  TaskList,
  {
    defineNodes: ['When', 'WikiLink', 'Highlight', 'HighlightMark'],
    parseInline: [
      {
        name: 'When',
        parse(cx, char, pos) {
          if (char !== 64) return -1;
          // One character before the @ tells a tag from an email address.
          const start = Math.max(cx.offset, pos - 1);
          const tag = findWhens(cx.slice(start, Math.min(pos + 20, cx.end)))[0];
          return tag && start + tag.from === pos ? cx.addElement(cx.elt('When', pos, start + tag.to)) : -1;
        },
      },
      {
        name: 'Obsidian',
        before: 'Link',
        parse(cx, char, pos) {
          if (char === 61 && cx.char(pos + 1) === 61) {
            return cx.addDelimiter(highlight, pos, pos + 2, true, true);
          }
          if (char !== 91 || cx.char(pos + 1) !== 91) return -1;
          const match = /^\[\[[^\[\]|\n]+(?:\|[^\[\]\n]*)?\]\]/.exec(cx.slice(pos, Math.min(pos + 2048, cx.end)));
          return match ? cx.addElement(cx.elt('WikiLink', pos, pos + match[0].length)) : -1;
        },
      },
    ],
  },
]);

const escape = (s) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const plain = (s) => escape(s).replace(/\n/g, '<br>');
const block = { Document: '', Blockquote: 'blockquote', BulletList: 'ul', OrderedList: 'ol', ListItem: 'li' };
const inline = {
  Paragraph: 'p',
  StrongEmphasis: 'strong',
  Emphasis: 'em',
  Strikethrough: 'del',
  Highlight: 'mark',
};
const wrap = (tag, html) => (tag ? '<' + tag + '>' + html + '</' + tag + '>' : html);

function button(type, target, label) {
  return (
    '<button class="md-link" data-act="mdLink" data-' +
    type +
    '="' +
    escape(target) +
    '">' +
    escape(label || target) +
    '</button>'
  );
}

function webLink(target, label, fallback) {
  if (/^https?:\/\//i.test(target) && !/[\\\x00-\x1f]/.test(target)) {
    try {
      const url = new URL(target);
      if (!url.username && !url.password) return button('href', url.href, label || target);
    } catch {
      /* An invalid link remains readable Markdown. */
    }
  }
  return plain(fallback);
}

// data-at on a checkbox is the position of its mark in `text` (with LF line ends).
function renderer(source, { now, locked } = {}) {
  const raw = (n) => source.slice(n.from, n.to);

  // One blank line between blocks is what the styles leave; mark any other number.
  function spacing(gap) {
    const blank = gap.split('\n').length - 2;
    return blank > 0 ? '<br>'.repeat(blank - 1) : '<i class="tight"></i>';
  }

  // Blocks own all of their content. In inline spans Lezer leaves ordinary text
  // in the gaps between syntax nodes. Emit only our own tags and escaped source.
  function children(node, gaps) {
    let html = '',
      start = node.from;
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (gaps && start < c.from) html += plain(source.slice(start, c.from));
      if (!gaps && c.prevSibling && node.name === 'Document') html += spacing(source.slice(start, c.from));
      html += render(c);
      start = c.to;
      if (c.name === 'QuoteMark' && source[start] === ' ') start++;
    }
    return html + (gaps ? plain(source.slice(start, node.to)) : '');
  }

  function render(n) {
    const name = n.name;
    if (name === 'ListItem' && n.getChild('Task')) return '<li class="task-item">' + children(n, false) + '</li>';
    if (Object.hasOwn(block, name)) return wrap(block[name], children(n, false));
    if (Object.hasOwn(inline, name)) return wrap(inline[name], children(n, true));
    const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name);
    if (heading) return wrap('h' + heading[1], children(n, true).trim().replace(/<br>$/, ''));
    switch (name) {
      case 'Task': {
        const at = n.firstChild.from + 1,
          done = source[at] !== ' ';
        return (
          '<div class="md-task' +
          (done ? ' done' : '') +
          '"><input type="checkbox" data-at="' +
          at +
          '"' +
          (done ? ' checked' : '') +
          (locked ? ' disabled' : '') +
          ' aria-label="' +
          escape(source.slice(at + 2, n.to).trim()) +
          '"><span>' +
          children(n, true).trim() +
          '</span></div>'
        );
      }
      case 'When': {
        const tag = findWhens(raw(n))[0],
          { label, state } = describeWhen(tag, now);
        return (
          '<time class="md-when' +
          (state && ' ' + state) +
          '" datetime="' +
          (tag.date + ' ' + tag.time).trim() +
          '">' +
          label +
          '</time>'
        );
      }
      case 'TaskMarker':
      case 'QuoteMark':
      case 'ListMark':
      case 'HeaderMark':
      case 'EmphasisMark':
      case 'StrikethroughMark':
      case 'HighlightMark':
        return '';
      case 'HorizontalRule':
        return '<hr>';
      case 'HardBreak':
        return '<br>';
      case 'Escape':
        return escape(raw(n).slice(1));
      case 'InlineCode':
        return wrap('code', escape(source.slice(n.firstChild.to, n.lastChild.from)));
      case 'FencedCode':
      case 'CodeBlock':
        return wrap('pre', wrap('code', escape(n.getChildren('CodeText').map(raw).join(''))));
      case 'WikiLink': {
        const body = raw(n).slice(2, -2);
        const bar = body.indexOf('|');
        const target = (bar < 0 ? body : body.slice(0, bar)).trim();
        if (!target || /^[a-z][a-z\d+.-]*:|^\/|(?:^|\/)\.\.(?:\/|$)|[\\\x00-\x1f]/i.test(target))
          return plain(raw(n));
        return button('wiki', target, bar < 0 ? '' : body.slice(bar + 1));
      }
      case 'URL':
        return webLink(raw(n), '', raw(n));
      case 'Link':
      case 'Autolink': {
        const url = n.getChild('URL'),
          marks = n.getChildren('LinkMark');
        if (!url || marks.length < 2) return plain(raw(n));
        const target = raw(url).replace(/^<(.*)>$/, '$1');
        return webLink(target, source.slice(marks[0].to, marks[1].from), raw(n));
      }
      default:
        return plain(raw(n));
    }
  }
  return { render, children, top: markdown.parse(source).topNode };
}

export function renderMarkdown(text, options) {
  const { render, top } = renderer(text.replace(/\r\n?/g, '\n'), options);
  return render(top);
}

// One line of text, such as a task: inline markup only, never a list or heading.
export function renderInline(text, options) {
  const { children, top } = renderer('- [ ] ' + text, options);
  const task = top.firstChild?.firstChild?.getChild('Task');
  return task ? children(task, true).trim() : plain(text);
}
