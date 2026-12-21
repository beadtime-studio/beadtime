/* 作品存放（IndexedDB）與同步規則。backend 由 cloud.js 提供；沒有 backend 就只存在本機。 */
class Store {
  constructor() { this.all = new Map(); this.db = null; this.backend = null; this.busy = false; this.err = ''; this.synced = false; this.again = false; this.gone = new Map(); this.on = () => {}; this.onConflict = () => {}; this.timers = new Map(); }
  async open(owner) {
    this.close(); this.all = new Map();
    try {
      this.db = await new Promise((ok, no) => { const q = indexedDB.open('beadtime-' + owner, 1); q.onupgradeneeded = () => q.result.createObjectStore('designs', { keyPath: 'id' }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
      const rows = await new Promise((ok, no) => { const q = this.db.transaction('designs').objectStore('designs').getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
      for (const r of rows) this.all.set(r.id, r);
    } catch (e) { this.db = null; this.noDisk = true; }
  }
  close() { this.backend = null; this.err = ''; this.timers.forEach(clearTimeout); this.timers.clear(); this.db?.close(); this.db = null; }
  list(trash) { return [...this.all.values()].filter(d => !!d.deletedAt === !!trash).sort((a, b) => b.updatedAt - a.updatedAt); }
  write(d) { if (!this.db) return Promise.resolve(false); return new Promise(ok => { try { const t = this.db.transaction('designs', 'readwrite'); t.objectStore('designs').put(d); t.oncomplete = () => ok(true); t.onerror = t.onabort = () => { this.noDisk = true; this.on(); ok(false); }; } catch (e) { this.noDisk = true; ok(false); } }); }
  add(p) { const d = { ...p, id: Core.uid(), base: 0, dirty: true, rev: 1 }; this.all.set(d.id, d); this.write(d); this.later(d.id); return d; }
  /* 使用者改了作品：先寫本機，3 秒後上傳 */
  touch(d) { d.updatedAt = Date.now(); d.dirty = true; d.rev++; const k = 'w' + d.id; clearTimeout(this.timers.get(k)); this.timers.set(k, setTimeout(() => this.write(d), 300)); this.later(d.id); this.on(); }
  flush(d) { clearTimeout(this.timers.get('w' + d.id)); return this.write(d); }
  later(id) { if (!this.backend) return; clearTimeout(this.timers.get(id)); this.timers.set(id, setTimeout(() => this.push(), 3000)); }
  connect(backend) { this.backend = backend; this.synced = false; this.gone = new Map(); return this.push(); }
  fail(e) { this.err = e?.code || 'net'; if (!['auth', 'net'].includes(this.err)) console.warn('同步：', e.message); this.on(); }
  accept(r) { const n = { ...Core.fromPlain(r), id: r.id, base: r.version, dirty: false, rev: (this.all.get(r.id)?.rev || 0) + 1 }; this.all.set(r.id, n); this.write(n); return r.id; }
  same(a, b) { const k = x => JSON.stringify([x.name, x.weave, x.w, x.h, x.bw, x.bh, x.palette.map(p => [p.name, p.hex, p.fin, p.sku || '']), x.data, x.deletedAt || null]); return k(a) === k(b); }
  /* 上傳本機的修改，再看雲端有沒有新的 */
  async push() {
    if (!this.backend) return; if (this.busy) { this.again = true; return; } const be = this.backend, hit = []; this.busy = true; this.on();
    try {
      for (const d of [...this.all.values()]) { if (!d.dirty) continue;
        const rev = d.rev, plain = Core.toPlain(d), res = await be.push(d.id, d.base, plain); if (be !== this.backend) return;
        const now = this.all.get(d.id); if (!now) continue;
        if (res.ok || this.same(res.remote, plain)) { now.base = res.ok ? res.version : res.remote.version; /* 只有製作進度不同時不算衝突，保留 dirty 讓下一輪上傳 */ if (now.rev === rev && (res.ok || (res.remote.prog || 0) === plain.prog)) now.dirty = false; await this.write(now); }
        else { /* 兩邊都改過：兩份都留 */
          const copy = { ...now, id: Core.uid(), name: now.name.slice(0, 52) + '（衝突副本）', base: 0, dirty: true, rev: 1, cells: now.cells.slice(), palette: now.palette.map(p => ({ ...p })) };
          this.all.set(copy.id, copy); await this.write(copy); this.accept(res.remote); this.onConflict(d.id, copy.id); }
      }
      const L = await be.list(); if (be !== this.backend) return; const ids = new Set(L.map(f => f.id));
      for (const f of L) { let d = this.all.get(f.id);
        if (f.del) { if (d && !d.dirty) { this.forget(f.id); hit.push(f.id); } continue; }
        if (d && (d.dirty || d.base === f.version)) continue;
        const r = await be.get(f); if (be !== this.backend) return; d = this.all.get(f.id); if (!r || d?.dirty) continue;
        try { hit.push(this.accept(r)); } catch (e) { console.warn('略過無法讀取的作品', f.id); } }
      /* 雲端連續兩次都找不到（例如使用者解除過連結）：把本機這份重新上傳，不刪除 */
      for (const d of this.all.values()) { if (d.dirty || ids.has(d.id)) { this.gone.delete(d.id); continue; } const n = (this.gone.get(d.id) || 0) + 1; this.gone.set(d.id, n); if (n > 1) { d.dirty = true; d.base = 0; this.write(d); } }
      this.err = ''; if (!this.synced) { this.synced = true; setTimeout(() => this.purge()); }
    } catch (e) { if (be === this.backend) this.fail(e); } finally { this.busy = false; this.on(hit); }
    if (this.again || !this.err && [...this.all.values()].some(d => d.dirty)) { this.again = false; this.later('retry'); }
  }
  forget(id) { this.all.delete(id); if (this.db) { try { this.db.transaction('designs', 'readwrite').objectStore('designs').delete(id); } catch (e) {} } }
  async destroy(id) { const d = this.all.get(id); if (!d) return; if (this.backend && d.base) { try { await this.backend.remove(id); } catch (e) { this.fail(e); return false; } } this.forget(id); this.on(); return true; }
  purge() { if (window.GOOGLE_CLIENT_ID && !this.synced) return; const t = Date.now() - 30 * 864e5; for (const d of this.list(true)) if (d.deletedAt < t) this.destroy(d.id); }
  status() {
    if (this.noDisk) return ['warn', '無法存檔，請先下載備份'];
    if (!window.GOOGLE_CLIENT_ID) return ['off', '試用版，存在本機'];
    if (!navigator.onLine) return ['off', '離線，已存在本機'];
    if (this.err === 'auth') return ['auth', '重新連線'];
    if (this.err === 'scope') return ['auth', '需要雲端權限'];
    if (this.err === 'full') return ['warn', 'Google 空間已滿，已存在本機'];
    if (this.err) return ['off', '暫時連不上，已存在本機'];
    return !this.synced || [...this.all.values()].some(d => d.dirty) ? ['busy', '同步中'] : ['ok', '已同步'];
  }
}
