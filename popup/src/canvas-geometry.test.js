import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, moveBy, resizeBox } from './canvas-geometry.js';

const box = (x, y, w = 200, h = 120) => ({ x, y, w, h });
const origin = Object.freeze(box(7, -34));
const pair = Object.freeze([origin, Object.freeze(box(235, -10))]);

test('drag moves the selection together, even off grid or with one axis locked', () => {
  assert.deepEqual(moveBy(pair, 16.2, -8.9), { dx: 16, dy: -9, guides: [] });
  assert.deepEqual(moveBy(pair, 16.2, -8.9, { grid: 20 }), { dx: 13, dy: -6, guides: [] });
  assert.deepEqual(moveBy(pair, 16, -9, { grid: 20, axis: true }), { dx: 13, dy: 0, guides: [] });
  assert.deepEqual(moveBy(pair, 1, -12, { axis: true, targets: [box(8, -350)] }), {
    dx: 0,
    dy: -12,
    guides: [],
  });
});

test('snap to the nearest object edge within five units and show a guide over the whole span', () => {
  const targets = [box(479, 320), box(475, 301)];
  assert.deepEqual(moveBy(pair, 41, 0, { grid: 20, targets }), {
    dx: 40,
    dy: -6,
    guides: [{ axis: 'x', at: 475, from: -40, to: 421 }],
  });
  assert.equal(moveBy(pair, 35, 0, { targets }).dx, 40);
  assert.equal(moveBy(pair, 34, 0, { targets }).dx, 34);
});

test('snap to card centers and keep the integer movement on both axes', () => {
  assert.deepEqual(moveBy([box(0, 0)], 1, 100, { targets: [box(-57, 71, 320, 180)] }), {
    dx: 3,
    dy: 101,
    guides: [
      { axis: 'x', at: 103, from: 71, to: 251 },
      { axis: 'y', at: 161, from: -57, to: 263 },
    ],
  });
});

test('all eight resize handles keep opposite edges fixed', () => {
  for (const handle of ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']) {
    const x = handle.includes('w') ? 12 : 0;
    const y = handle.includes('n') ? -7 : 0;
    assert.deepEqual(
      resizeBox(origin, handle, 12, -7),
      box(
        origin.x + x,
        origin.y + y,
        origin.w - x + (handle.includes('e') ? 12 : 0),
        origin.h - y - (handle.includes('s') ? 7 : 0)
      )
    );
  }
});

test('resize snaps moving edges to world grid and protects against inversion', () => {
  assert.deepEqual(resizeBox(origin, 'nw', 11, -10, { grid: 20 }), box(20, -40, 187, 126));
  const b = resizeBox(origin, 'nw', 400, 500);
  assert.ok(b.w >= 80 && b.h >= 40);
  assert.equal(b.x + b.w, 207);
  assert.equal(b.y + b.h, 86);
  const small = box(4, 8, 62, 30);
  assert.deepEqual(resizeBox(small, 'e', 1, 0), box(4, 8, 63, 30));
});

test('proportional scaling anchors the far corner or opposite edge center', () => {
  assert.deepEqual(resizeBox(origin, 'nw', -1, -60, { ratio: true }), box(-93, -94, 300, 180));
  assert.deepEqual(resizeBox(origin, 'e', 100, 900, { ratio: true }), box(7, -64, 300, 180));
  assert.deepEqual(resizeBox(origin, 's', 500, 60, { ratio: true }), box(-43, -34, 300, 180));
  const tiny = resizeBox(origin, 'sw', 1000, 0, { ratio: true });
  assert.ok(tiny.w > 0 && tiny.h > 0 && Math.abs(tiny.w * 0.6 - tiny.h) <= 1);
  assert.equal(tiny.x + tiny.w, 207);
});

const items = Object.freeze(
  [box(500, 400, 140, 90), box(25, -40, 230, 120), box(280, 25, 130, 130)].map(Object.freeze)
);
test('align against the bounding box without mutating the selection or changing node order', () => {
  for (const [mode, axis, values] of [
    ['left', 'x', [25, 25, 25]],
    ['center', 'x', [263, 218, 268]],
    ['right', 'x', [500, 410, 510]],
    ['top', 'y', [-40, -40, -40]],
    ['middle', 'y', [180, 165, 160]],
    ['bottom', 'y', [400, 370, 360]],
  ]) {
    const result = arrange(items, mode);
    assert.deepEqual(
      result,
      items.map((n, i) => ({ ...n, [axis]: values[i] }))
    );
  }
});

test('spacing preserves outside cards and equalizes gaps between unequal cards', () => {
  assert.deepEqual(arrange(items, 'spaceX'), [items[0], items[1], box(313, 25, 130, 130)]);
  assert.deepEqual(arrange(items, 'spaceY'), [items[0], items[1], box(280, 175, 130, 130)]);
});

test('row, column and grid follow spatial order while keeping each card size and a gutter', () => {
  const [r, l, m] = arrange(items, 'row');
  assert.ok(l.x + l.w < m.x && m.x + m.w < r.x);
  assert.ok(l.y === -40 && m.y === l.y && r.y === l.y);
  const [d, u, c] = arrange(items, 'column');
  assert.ok(u.y + u.h < c.y && c.y + c.h < d.y);
  assert.ok(u.x === 25 && d.x === u.x && c.x === u.x);
  const [last, first, next] = arrange(items, 'grid');
  assert.ok(first.x === last.x && first.y === next.y);
  assert.ok(first.x + first.w < next.x && first.y + Math.max(first.h, next.h) < last.y);
  assert.deepEqual(
    [last, first, next].map(({ w, h }) => [w, h]),
    items.map(({ w, h }) => [w, h])
  );
});

test('justify fills the entire selection width or height, keeping the other axis unchanged', () => {
  assert.deepEqual(
    arrange(items, 'sameWidth'),
    items.map((n) => ({ ...n, x: 25, w: 615 }))
  );
  assert.deepEqual(
    arrange(items, 'sameHeight'),
    items.map((n) => ({ ...n, y: -40, h: 530 }))
  );
});

test('degenerate selections and unknown actions are safe', () => {
  assert.deepEqual(moveBy([], 10, 20, { grid: 20 }), { dx: 0, dy: 0, guides: [] });
  assert.deepEqual(arrange([], 'grid'), []);
  assert.deepEqual(arrange([origin], 'spaceY'), [origin]);
  assert.deepEqual(arrange(pair, 'spaceX'), pair);
  assert.deepEqual(arrange(items, 'doesNotExist'), items);
});
