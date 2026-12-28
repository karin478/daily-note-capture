// The request is serialized once here. Lua cannot preserve empty array/object
// distinctions if nested JS objects go directly through WKScriptMessage.
export function channel(post) {
  let seq = 0;
  const pending = new Map();
  function reply(id, result) {
    const job = pending.get(id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(id);
    if (!result || result.error) job.reject(new Error(result?.error || '没有收到画布数据'));
    else job.resolve(result);
  }
  function send(msg) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => reply(id, { error: '画布请求超时，请检查本机文件' }), 35000);
      pending.set(id, { resolve, reject, timer });
      try {
        post({ ...msg, id });
      } catch (e) {
        reply(id, { error: e.message });
      }
    });
  }
  return {
    reply,
    request: (q) => send({ action: 'canvas', payload: JSON.stringify(q) }),
    attach: (name, ext, data) => send({ action: 'canvasAttach', name, ext, data }),
  };
}

export class CanvasSession {
  constructor(request, snapshot, onMerged = () => {}, onWarning = () => {}) {
    this.request = request;
    this.snapshot = snapshot;
    this.onMerged = onMerged;
    this.onWarning = onWarning;
    this.revision = 0;
  }
  open({ path, name, doc, version }) {
    this.revision++;
    Object.assign(this, { path, name, base: doc, version, dirty: false });
  }
  changed() {
    this.revision++;
    this.dirty = true;
  }
  async poll(accept = () => true) {
    if (!this.path || this.dirty || this.writing) return;
    const revision = this.revision;
    const data = await this.request({ op: 'read', path: this.path, version: this.version, watch: true });
    if (data.unchanged || revision !== this.revision || !accept()) return;
    return data;
  }
  async flush() {
    if (this.writing) return this.writing;
    if (!this.dirty) return;
    this.writing = this.drain();
    try {
      await this.writing;
    } finally {
      this.writing = null;
    }
  }
  async drain() {
    while (this.dirty) {
      if (this.prepare) await this.prepare();
      const revision = this.revision;
      const doc = this.snapshot();
      const saved = await this.request(
        this.path ? { op: 'save', path: this.path, base: this.base, doc } : { op: 'create', name: this.name, doc }
      );
      if (saved.conflict)
        throw Object.assign(new Error('同一处也在 Obsidian 改过，原文件保持不变'), { conflict: true });
      this.path = saved.path;
      this.version = saved.version;
      if (saved.warning) this.onWarning(saved.warning);
      // An edit made during a merge is based on the submitted snapshot.
      // Rebase it against the new file on the next iteration.
      if (revision !== this.revision) {
        this.base = doc;
        continue;
      }
      if (saved.merged) this.onMerged(saved.doc);
      this.base = saved.doc;
      this.dirty = false;
    }
  }
}
