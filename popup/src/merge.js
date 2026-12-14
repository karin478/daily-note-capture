// When a save finds the note changed elsewhere (reading-capture added a backlink, an agent appended, iCloud
// synced an edit from another device), keep both: a line-by-line three-way merge. Nothing you typed is dropped.

const split = (text) => text.split('\n');

// The changes that turn lines `a` into lines `b`: [{ s, e, lines }] means a[s:e] becomes `lines`.
function diff(a, b) {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const n = a.length - pre - suf, m = b.length - pre - suf;
  // longest common subsequence of the middle, filled from the end so the walk below goes forward
  const w = m + 1, lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[pre + i] === b[pre + j] ? lcs[(i + 1) * w + j + 1] + 1
        : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }
  const hunks = [];
  let i = 0, j = 0, hunk = null;
  const close = () => { if (hunk) { hunk.e = pre + i; hunks.push(hunk); hunk = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[pre + i] === b[pre + j]) { close(); i++; j++; continue; }
    hunk ??= { s: pre + i, lines: [] };
    if (j < m && (i === n || lcs[i * w + j + 1] >= lcs[(i + 1) * w + j])) hunk.lines.push(b[pre + j++]);
    else i++;
  }
  close();
  return hunks;
}

// base[s:e] with one side's changes inside that stretch applied.
function applyHunks(base, s, e, hunks) {
  const out = [];
  let p = s;
  for (const h of hunks) {
    out.push(...base.slice(p, h.s), ...h.lines);
    p = h.e;
  }
  out.push(...base.slice(p, e));
  return out;
}

// Frontmatter properties both sides changed: one line per key, the file's value winning; keys only you added
// stay. (Two copies of a key would break Obsidian's properties.)
const key = (line) => /^([^\s:#-][^:]*):/.exec(line)?.[1].trim();
function mergeProperties(mine, theirs) {
  const keys = new Set(theirs.map(key).filter(Boolean));
  return [...theirs, ...mine.filter((line) => (key(line) ? !keys.has(key(line)) : !theirs.includes(line)))];
}

// base: the note as the panel last loaded or saved it; local: the editor now; current: the file now.
// Changes on one side only are taken as they are. Where both sides changed the same lines differently, both
// are kept, yours first, and `conflict` says so.
export function merge3(base, local, current) {
  const B = split(base);
  const hunks = [...diff(B, split(local)).map((h) => ({ ...h, side: 'local' })),
    ...diff(B, split(current)).map((h) => ({ ...h, side: 'current' }))].sort((x, y) => x.s - y.s || x.e - y.e);
  const close = B[0] === '---' ? B.indexOf('---', 1) : -1; // the frontmatter is lines 1 .. close-1
  const out = [];
  let pos = 0, conflict = false;
  for (let k = 0; k < hunks.length;) {
    const group = [hunks[k++]];
    const s = group[0].s;
    let e = group[0].e;
    // overlapping lines, or two insertions at the same spot (whose order nobody can tell)
    while (k < hunks.length && (hunks[k].s < e || (hunks[k].s === e && hunks[k].e === e && s === e))) {
      e = Math.max(e, hunks[k].e);
      group.push(hunks[k++]);
    }
    out.push(...B.slice(pos, s));
    const version = (side) => applyHunks(B, s, e, group.filter((h) => h.side === side));
    const sides = new Set(group.map((h) => h.side));
    if (sides.size === 1) out.push(...version([...sides][0]));
    else {
      const mine = version('local'), theirs = version('current');
      if (mine.join('\n') === theirs.join('\n')) out.push(...mine);
      else if (s >= 1 && e <= close) out.push(...mergeProperties(mine, theirs));
      else {
        conflict = true;
        out.push(...mine, ...theirs);
      }
    }
    pos = e;
  }
  out.push(...B.slice(pos));
  return { body: out.join('\n'), conflict };
}

// CodeMirror changes that turn `from` into `to` line by line, so the cursor in unchanged lines stays put.
export function lineChanges(from, to) {
  const a = split(from);
  const starts = [0];
  for (const line of a) starts.push(starts[starts.length - 1] + line.length + 1);
  const end = from.length;
  return diff(a, split(to)).map(({ s, e, lines }) => {
    const text = lines.join('\n');
    if (e > s && lines.length) return { from: starts[s], to: starts[e] - 1, insert: text };
    if (e > s) { // whole lines go, with one of the line breaks around them
      if (e < a.length) return { from: starts[s], to: starts[e], insert: '' };
      return { from: s > 0 ? starts[s] - 1 : 0, to: end, insert: '' };
    }
    if (s < a.length) return { from: starts[s], insert: text + '\n' };
    return { from: end, insert: '\n' + text };
  });
}
