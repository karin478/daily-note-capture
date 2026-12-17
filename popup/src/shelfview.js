// The book shelf: a search box over a grid of covers. Covers are fetched as they scroll into view, and
// Douban's suggestions join the results once you stop typing.
import { arrange, doubanUrl, fileUrl, mergeDouban, normalizeQuery, pickPeriod, placeholderHue, planBooks, withOpened } from './shelf.js';

const BATCH = 60; // cards rendered at a time, more as you scroll
const COVER_BATCH = 20; // covers asked for at a time
const DOUBAN_DELAY = 400;

export function createShelf(root, { post, onOpen }) {
  const search = root.querySelector('#shelf-search');
  const list = root.querySelector('#shelf-list');
  let catalog = [], books = [], recents = {}, doubanOn = true;
  // The reading plan above the shelf: the period looked at, and whether an action is on its way.
  let plan = null, viewing = null, planBusy = false, planMsg = null, lastPlanAction = null, armed = null;
  const fromDouban = new Map(); // books opened from Douban's results this session
  let douban = null; // { q, items } or { q, error: true } for the current query
  let doubanTimer = null;
  let entries = [], rendered = 0, grid = null, first = null;

  // ---- covers: ask for the ones on screen, one request at a time ----
  const asked = new Set();
  const wanted = new Map(); // key -> url
  let coverTimer = null, coverInFlight = false;
  const sendCovers = () => {
    if (coverInFlight || !wanted.size) return;
    const items = [...wanted].slice(0, COVER_BATCH).map(([key, url]) => ({ key, url }));
    for (const { key } of items) wanted.delete(key);
    coverInFlight = true;
    post({ action: 'covers', items });
  };
  const seen = new IntersectionObserver((hits) => {
    for (const hit of hits) {
      if (!hit.isIntersecting) continue;
      const { key, url } = hit.target.dataset;
      seen.unobserve(hit.target);
      if (asked.has(key)) continue;
      asked.add(key);
      wanted.set(key, url);
    }
    clearTimeout(coverTimer);
    coverTimer = setTimeout(sendCovers, 100);
  }, { root: list, rootMargin: '200px' });

  function cover(book) {
    if (book.cover) {
      const img = document.createElement('img');
      img.className = 'shelf-cover';
      img.src = fileUrl(book.cover);
      img.alt = '';
      return img;
    }
    const hue = placeholderHue(book.title);
    const box = document.createElement('div');
    box.className = 'shelf-cover shelf-placeholder';
    box.style.background = `linear-gradient(160deg, hsl(${hue} 45% 70%), hsl(${hue} 45% 52%))`;
    box.textContent = book.title;
    if (book.coverUrl && !asked.has(book.key)) {
      box.dataset.key = book.key;
      box.dataset.url = book.coverUrl;
      seen.observe(box);
    }
    return box;
  }

  const div = (className, text) => {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    return el;
  };

  const small = (text, onClick, title) => {
    const el = div('shelf-act', text);
    if (title) el.title = title;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!planBusy) onClick();
    });
    return el;
  };

  function planAct(args) {
    planBusy = true;
    planMsg = null;
    lastPlanAction = args[0];
    post({ action: 'plan', args: args.map(String) });
    render();
  }

  // pin: { badge, status, line } for a book of the plan; it also gets a link to its Douban page, and in a draft
  // period buttons to swap it.
  function card(book, pin, period) {
    const el = document.createElement('button');
    el.className = 'shelf-book';
    el.dataset.key = book.key;
    el.title = book.author ? `${book.title} · ${book.author}` : book.title;
    const face = document.createElement('div');
    face.className = 'shelf-face';
    face.append(cover(book));
    if (pin?.badge) face.append(div('shelf-badge', pin.badge));
    const url = pin && doubanUrl(book);
    if (url) {
      const link = div('shelf-douban', '豆瓣');
      link.title = '在豆瓣打开';
      link.addEventListener('click', (e) => {
        e.stopPropagation();
        post({ action: 'open', url });
      });
      face.append(link);
    }
    el.append(face, div('shelf-title', book.title));
    if (pin?.status) el.append(div('shelf-status', pin.status));
    const acts = period?.bookActions ?? [];
    if (pin && acts.length) {
      const row = div('shelf-acts', '');
      if (acts.includes('swap')) row.append(small('换一本', () => planAct(['swap', period.no, pin.line]), '从这条线随机换一本'));
      if (acts.includes('unavailable')) {
        row.append(small('没资源', () => planAct(['swap', period.no, pin.line, '--unavailable']),
          '找不到电子版也没有纸质书：以后不再抽到它，并换一本'));
      }
      el.append(row);
    }
    el.addEventListener('click', () => onOpen(book));
    return el;
  }

  // ---- rendering: a flat list of headings, notes and books, drawn in batches ----
  const more = new IntersectionObserver((hits) => { if (hits.some((h) => h.isIntersecting)) renderMore(); }, { root: list });
  const sentinel = document.createElement('div');
  sentinel.className = 'shelf-end';

  // ‹ 第 N 期 · 状态 › and, for a draft, 🎲 再摇 and 开始这一期 (asked twice: a started period is locked).
  function planHead(period) {
    const head = div('plan-head', '');
    const at = plan.periods.findIndex((p) => p.no === period.no);
    const nav = (text, step, title) => {
      const b = document.createElement('button');
      b.className = 'plan-nav';
      b.textContent = text;
      b.title = title;
      const to = plan.periods[at + step];
      b.disabled = !to;
      b.addEventListener('click', () => {
        viewing = to.no;
        armed = null;
        render();
      });
      return b;
    };
    head.append(nav('‹', -1, '上一期'), div('plan-label', period.label), nav('›', 1, '下一期'));
    const button = (text, title, onClick) => {
      const b = document.createElement('button');
      b.className = 'plan-btn';
      b.textContent = text;
      b.title = title;
      b.disabled = planBusy;
      b.addEventListener('click', onClick);
      return b;
    };
    if (period.actions?.includes('roll')) {
      head.append(button('🎲 再摇', '整组重新随机抽', () => planAct(['roll', period.no])));
    }
    if (period.actions?.includes('start')) {
      const sure = armed === period.no;
      head.append(button(sure ? '确定开始？开始后不能换书' : '开始这一期', '开始后这一期锁定', () => {
        if (!sure) {
          armed = period.no;
          render();
          setTimeout(() => { if (armed === period.no) { armed = null; render(); } }, 4000);
          return;
        }
        armed = null;
        planAct(['start', period.no]);
      }));
    }
    return head;
  }

  function renderMore() {
    let drawn = 0;
    while (rendered < entries.length && drawn < BATCH) {
      const e = entries[rendered++];
      if (e.period) {
        list.insertBefore(planHead(e.period), sentinel);
        grid = null;
        continue;
      }
      if (e.heading !== undefined || e.message !== undefined) {
        const head = document.createElement('div');
        head.className = e.message !== undefined ? 'shelf-message' : 'shelf-heading';
        head.textContent = e.message ?? e.heading;
        list.insertBefore(head, sentinel);
        grid = null;
        continue;
      }
      if (!grid) {
        grid = document.createElement('div');
        grid.className = e.pin ? 'shelf-grid shelf-pinned' : 'shelf-grid';
        list.insertBefore(grid, sentinel);
      }
      grid.append(card(e.book, e.pin, e.inPeriod));
      drawn++;
    }
  }

  function render() {
    const q = search.value;
    const period = pickPeriod(plan, viewing);
    const cards = planBooks(period, books);
    const { recent, all } = arrange(books, q, recents, cards.map((c) => c.book.key));
    entries = [];
    const add = (heading, items) => {
      if (!items.length) return;
      if (heading) entries.push({ heading });
      for (const book of items) entries.push({ book });
    };
    let found = [];
    if (!normalizeQuery(q)) {
      if (period) {
        entries.push({ period });
        if (planMsg) entries.push({ message: planMsg });
        for (const c of cards) entries.push({ book: c.book, pin: c.pin, inPeriod: period });
        if (!cards.length) entries.push({ message: '这一期没有书' });
      }
      add('最近', recent);
      add(recent.length || period ? '全部' : '', all);
    } else {
      add('', all);
      if (!all.length) entries.push({ message: '本地没有找到' });
      if (douban?.q === q.trim()) {
        found = douban.error ? [] : mergeDouban(books, douban.items);
        if (douban.error) entries.push({ heading: '豆瓣搜索' }, { message: '豆瓣搜索不可用' });
        else add('豆瓣搜索', found);
      }
    }
    first = all[0] ?? found[0] ?? null;
    list.replaceChildren(sentinel);
    rendered = 0;
    grid = null;
    renderMore();
    list.scrollTop = 0;
  }

  function askDouban() {
    clearTimeout(doubanTimer);
    const q = search.value.trim();
    if (!doubanOn || !normalizeQuery(q)) return;
    doubanTimer = setTimeout(() => post({ action: 'doubanSearch', q }), DOUBAN_DELAY);
  }

  search.addEventListener('input', (e) => {
    render();
    if (!e.isComposing) askDouban();
  });
  search.addEventListener('compositionend', askDouban);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && first) {
      e.preventDefault();
      onOpen(first);
    }
  });
  more.observe(sentinel);

  return {
    setPlan(next) {
      plan = next && Array.isArray(next.periods) ? next : null;
      if (lastPlanAction === 'start') viewing = null; // follow the period just started
      planBusy = false;
      planMsg = null;
      lastPlanAction = null;
      render();
    },
    planError(message) {
      planBusy = false;
      planMsg = message || '阅读计划出错了';
      render();
    },
    setBooks(next, searchOn) {
      catalog = next;
      books = withOpened(catalog, [...fromDouban.values()]);
      doubanOn = searchOn !== false;
      render();
    },
    setRecents(next) {
      recents = next || {};
      render();
    },
    opened(book) {
      recents = { ...recents, [book.key]: Date.now() / 1000 };
      if (book.source === '豆瓣搜索') fromDouban.set(book.key, book);
      books = withOpened(catalog, [...fromDouban.values()]);
    },
    coversLoaded(paths) {
      coverInFlight = false;
      for (const [key, path] of Object.entries(paths || {})) {
        if (!path) continue;
        for (const book of [...books, ...(douban?.items ?? [])]) if (book.key === key) book.cover = path;
        for (const el of list.querySelectorAll(`.shelf-placeholder[data-key="${CSS.escape(key)}"]`)) {
          const img = document.createElement('img');
          img.className = 'shelf-cover';
          img.src = fileUrl(path);
          img.alt = '';
          el.replaceWith(img);
        }
      }
      sendCovers();
    },
    doubanResults(result) {
      if (!result || result.q !== search.value.trim()) return;
      douban = result;
      render();
    },
    reset() {
      search.value = '';
      douban = null;
      render();
    },
    focus() {
      search.focus();
    },
  };
}
