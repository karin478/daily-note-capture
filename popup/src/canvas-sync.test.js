import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channel, CanvasSession } from './canvas-sync.js';

test('the pipe matches callbacks even when requests finish out of order', async () => {
  const messages = [],
    api = channel((m) => messages.push(m));
  const a = api.request({ op: 'read', path: 'A' }),
    b = api.request({ op: 'list' });
  assert.deepEqual(JSON.parse(messages[0].payload), { op: 'read', path: 'A' });
  api.reply(messages[1].id, { paths: [] });
  api.reply(messages[0].id, { error: '已移动' });
  await assert.rejects(a, /已移动/);
  assert.deepEqual(await b, { paths: [] });
});
test('writes serialize and edits during a save are flushed before leaving', async () => {
  let value = 1,
    requests = [];
  const s = new CanvasSession(
    async (q) => {
      requests.push(q);
      if (requests.length === 1) {
        value = 2;
        s.changed();
      }
      return { doc: q.doc, version: String(q.doc.x), path: q.path };
    },
    () => ({ x: value })
  );
  s.open({ path: '笔记.canvas', doc: { x: 0 }, version: '0' });
  s.changed();
  await Promise.all([s.flush(), s.flush()]);
  assert.deepEqual(
    requests.map((q) => [q.base.x, q.doc.x]),
    [
      [0, 1],
      [1, 2],
    ]
  );
  assert.equal(s.dirty, false);
});
test('read-only viewing never creates a file and the first edit is written once', async () => {
  let writes = 0;
  const s = new CanvasSession(
    async (q) => {
      writes++;
      assert.equal(q.op, 'create');
      return { path: 'a.canvas', doc: q.doc, version: 'v' };
    },
    () => ({ nodes: [] })
  );
  s.open({ path: null, name: 'a', doc: {} });
  await s.flush();
  assert.equal(writes, 0);
  s.changed();
  await s.flush();
  assert.equal(writes, 1);
  assert.equal(s.path, 'a.canvas');
});
test('conflict and I/O failure keep changes unsaved', async () => {
  for (const result of [{ conflict: true, doc: {} }, null]) {
    const s = new CanvasSession(
      async () => {
        if (result) return result;
        throw Error('unavailable');
      },
      () => ({ nodes: [1] })
    );
    s.open({ path: 'a.canvas', doc: {} });
    s.changed();
    await assert.rejects(s.flush());
    assert.equal(s.dirty, true);
    assert.deepEqual(s.base, {});
  }
});
test('a late external read cannot replace unsaved edits or a new view', async () => {
  let resolve;
  const s = new CanvasSession(
    () => new Promise((r) => (resolve = r)),
    () => ({})
  );
  s.open({ path: 'a.canvas', doc: {}, version: '1' });
  const p = s.poll();
  s.changed();
  resolve({ path: 'a.canvas', doc: { y: 2 }, version: '2' });
  assert.equal(await p, undefined);
  assert.deepEqual(s.base, {});
});

test('a missing file during a background check signals a catalog refresh, never an empty document', async () => {
  const stored = { nodes: [{ id: 'draft' }] };
  const s = new CanvasSession(
    async (q) => {
      assert.equal(q.watch, true);
      return { path: q.path, missing: true };
    },
    () => stored
  );
  s.open({ path: 'record.canvas', doc: stored, version: '1' });
  assert.equal((await s.poll()).missing, true);
  assert.equal(s.base, stored);
  assert.equal(s.dirty, false);
});
test('a merge comes back during the next edit without losing changes from either side', async () => {
  let local = { x: 1, y: 0 },
    merged,
    calls = 0;
  const s = new CanvasSession(
    async (q) => {
      if (++calls === 1) {
        local = { x: 2, y: 0 };
        s.changed();
      } else assert.deepEqual(q.base, { x: 1, y: 0 });
      return { doc: { x: q.doc.x, y: 9 }, version: String(calls), path: q.path, merged: true };
    },
    () => local,
    (doc) => (merged = doc)
  );
  s.open({ path: 'p.canvas', doc: { x: 0, y: 0 }, version: '0' });
  s.changed();
  await s.flush();
  assert.deepEqual(merged, { x: 2, y: 9 });
  assert.deepEqual(s.base, merged);
});

test('a file-backed topic is created before snapshots, including edits during a pending save', async () => {
  let sent = 0,
    pending = true;
  const s = new CanvasSession(
    async (q) => {
      sent++;
      assert.equal(q.doc.waiting, false);
      if (sent === 1) {
        pending = true;
        s.changed();
      }
      return { path: 'a.canvas', doc: q.doc, version: String(sent) };
    },
    () => ({ waiting: pending })
  );
  s.open({ path: 'a.canvas', doc: {} });
  s.prepare = async () => {
    await Promise.resolve();
    pending = false;
  };
  s.changed();
  await s.flush();
  assert.equal(sent, 2);
});

test('successful saves can warn about an independent status error without replaying the board write', async () => {
  const warnings = [];
  let calls = 0;
  const s = new CanvasSession(
    async (q) => {
      calls++;
      return { path: q.path, doc: q.doc, version: '2', warning: '检查画布状态' };
    },
    () => ({ nodes: [1] }),
    undefined,
    (message) => warnings.push(message)
  );
  s.open({ path: 'p.canvas', doc: { nodes: [] }, version: '1' });
  s.changed();
  await s.flush();
  await s.flush();
  assert.equal(calls, 1);
  assert.equal(s.dirty, false);
  assert.deepEqual(warnings, ['检查画布状态']);
});
