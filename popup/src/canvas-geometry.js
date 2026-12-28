// Pointer deltas and rectangles here are in canvas coordinates, before the camera transform.
function bounds(items) {
  const x = Math.min(...items.map((b) => b.x));
  const y = Math.min(...items.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...items.map((b) => b.x + b.w)) - x,
    h: Math.max(...items.map((b) => b.y + b.h)) - y,
  };
}

const snap = (v, grid) => (grid > 0 ? Math.round(v / grid) * grid : Math.round(v));

// Snap the whole selection as a unit. Object guides have priority over the grid.
function shift(b, axis, extent, delta, grid, targets) {
  let best;
  for (const other of targets) {
    for (const fraction of [0, 1, 0.5]) {
      const start = b[axis] + b[extent] * fraction;
      for (const position of [0, 1, 0.5]) {
        const at = other[axis] + other[extent] * position;
        const distance = Math.abs(at - start - delta);
        if (distance <= 5 && (!best || distance < best.distance)) {
          best = { axis, at, distance, other, delta: Math.round(at - start) };
        }
      }
    }
  }
  return best ?? { delta: snap(b[axis] + delta, grid) - b[axis] };
}

export function moveBy(items, dx, dy, { axis = false, grid = 0, targets = [] } = {}) {
  const guides = [];
  if (!items.length) return { dx: 0, dy: 0, guides };
  const b = bounds(items);
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const x = axis && !horizontal ? { delta: 0 } : shift(b, 'x', 'w', dx, grid, targets);
  const y = axis && horizontal ? { delta: 0 } : shift(b, 'y', 'h', dy, grid, targets);
  for (const match of [x, y]) {
    const { axis, at, other } = match;
    if (!other) continue;
    const [p, size, d] = axis === 'x' ? ['y', 'h', y.delta] : ['x', 'w', x.delta];
    const from = Math.min(b[p] + d, other[p]);
    const to = Math.max(b[p] + d + b[size], other[p] + other[size]);
    guides.push({ axis, at, from, to });
  }
  return { dx: x.delta, dy: y.delta, guides };
}

export function resizeBox(b, handle, dx, dy, { ratio = false, grid = 0 } = {}) {
  const west = handle.includes('w'),
    north = handle.includes('n');
  const horizontal = west || handle.includes('e'),
    vertical = north || handle.includes('s');
  const right = b.x + b.w,
    bottom = b.y + b.h;
  // Allow small cards imported from other editors to grow without an initial jump.
  const minW = Math.min(100, b.w),
    minH = Math.min(60, b.h);
  let w = horizontal ? (west ? right - snap(b.x + dx, grid) : snap(right + dx, grid) - b.x) : b.w;
  let h = vertical ? (north ? bottom - snap(b.y + dy, grid) : snap(bottom + dy, grid) - b.y) : b.h;
  if (ratio) {
    const useWidth = horizontal && (!vertical || Math.abs(dx / b.w) >= Math.abs(dy / b.h));
    const scale = Math.max(minW / b.w, minH / b.h, useWidth ? w / b.w : h / b.h);
    w = Math.round(b.w * scale);
    h = Math.round(b.h * scale);
  }
  w = Math.max(minW, w);
  h = Math.max(minH, h);
  const x = west ? right - w : horizontal ? b.x : Math.round(b.x + (b.w - w) / 2);
  const y = north ? bottom - h : vertical ? b.y : Math.round(b.y + (b.h - h) / 2);
  return { x, y, w, h };
}

const gutter = 40;

export function arrange(items, mode) {
  // Sort a second array of references, never the caller's nodes or their z-order.
  const result = items.map(({ x, y, w, h }) => ({ x, y, w, h }));
  if (result.length < 2) return result;
  const b = bounds(result);
  if (mode === 'grid') {
    const cols = Math.ceil(Math.sqrt(result.length));
    const stepX = Math.max(...result.map((n) => n.w)) + gutter;
    const stepY = Math.max(...result.map((n) => n.h)) + gutter;
    const sorted = [...result].sort((a, b) => a.y - b.y || a.x - b.x);
    sorted.forEach((n, i) => {
      n.x = b.x + (i % cols) * stepX;
      n.y = b.y + Math.floor(i / cols) * stepY;
    });
  } else if (['spaceX', 'spaceY', 'row', 'column'].includes(mode)) {
    const distribute = mode === 'spaceX' || mode === 'spaceY';
    if (distribute && items.length <= 2) return result;
    const [p, size, cross] = mode === 'spaceX' || mode === 'row' ? ['x', 'w', 'y'] : ['y', 'h', 'x'];
    const sorted = [...result].sort((a, b) => a[p] - b[p] || a[cross] - b[cross]);
    let cursor = sorted[0][p];
    const end = sorted.at(-1);
    const span = end[p] + end[size] - cursor;
    const gap = distribute ? (span - result.reduce((sum, n) => sum + n[size], 0)) / (result.length - 1) : gutter;
    for (const n of sorted) {
      n[p] = Math.round(cursor);
      if (!distribute) n[cross] = b[cross];
      cursor += n[size] + gap;
    }
  } else {
    for (const n of result) {
      switch (mode) {
        case 'left':
          n.x = b.x;
          break;
        case 'right':
          n.x = b.x + b.w - n.w;
          break;
        case 'center':
          n.x = Math.round(b.x + (b.w - n.w) / 2);
          break;
        case 'top':
          n.y = b.y;
          break;
        case 'bottom':
          n.y = b.y + b.h - n.h;
          break;
        case 'middle':
          n.y = Math.round(b.y + (b.h - n.h) / 2);
          break;
        case 'sameWidth':
          n.x = b.x;
          n.w = b.w;
          break;
        case 'sameHeight':
          n.y = b.y;
          n.h = b.h;
          break;
      }
    }
  }
  return result;
}
