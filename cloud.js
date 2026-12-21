/* Google 登入，以及把作品存進「使用者自己的」Google 雲端硬碟（appDataFolder）。
   沒有任何中央資料庫：App 的管理者看不到使用者的作品。
   每次存檔都新增一個檔案、再刪掉舊的，兩台裝置剛好同時存檔也不會互相蓋掉。
   檔案標記：did = 作品編號，prev = 它取代了哪個檔案，del = 已永久刪除，cp = 衝突副本 */
window.Cloud = (() => {
  const DRIVE = 'https://www.googleapis.com/auth/drive.appdata', SCOPE = 'openid email ' + DRIVE, API = 'https://www.googleapis.com/';
  const err = (code, m) => Object.assign(Error(m || code), { code });
  const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, save = (k, v) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch (e) {} };
  let id = '', user = null, token = null, onUser = () => {}, lib = null;
  const library = () => lib ||= new Promise((ok, no) => { if (window.google?.accounts?.oauth2) return ok(); const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = () => { lib = null; s.remove(); no(err('net')); }; document.head.append(s); });
  async function api(path, o = {}) {
    if (!token || token.exp < Date.now() + 15000) throw err('auth');
    const r = await fetch(API + path, { ...o, cache: 'no-store', headers: { ...o.headers, Authorization: 'Bearer ' + token.t } });
    if (r.ok) return r; if (r.status === 404) return null;
    if (r.status === 401) { token = null; save('beadtime-token'); throw err('auth'); }
    const why = await r.json().then(j => j.error?.errors?.[0]?.reason || '').catch(() => '');
    throw err(why === 'storageQuotaExceeded' ? 'full' : /insufficient/i.test(why) ? 'scope' : 'net', r.status + ' ' + why);
  }
  /* 一定要由使用者按按鈕觸發，否則瀏覽器會擋掉登入視窗 */
  async function signIn() {
    if (!window.google?.accounts?.oauth2) await library();
    const res = await new Promise((ok, no) => google.accounts.oauth2.initTokenClient({ client_id: id, scope: SCOPE, callback: r => r.error ? no(err(r.error)) : ok(r), error_callback: e => no(err(e.type)) }).requestAccessToken(user ? { prompt: '', login_hint: user.email } : { prompt: 'select_account' }));
    if (!String(res.scope).split(' ').includes(DRIVE)) throw err('scope');
    token = { t: res.access_token, exp: Date.now() + res.expires_in * 1000 };
    const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + token.t } }); if (!r.ok) throw err('net');
    const u = await r.json(), next = { uid: 'g' + u.sub, email: u.email || '' }; save('beadtime-token', { ...token, uid: next.uid });
    if (next.uid !== user?.uid) { user = next; save('beadtime-user', user); await onUser(user); return 'new'; } return 'same';
  }
  function init(clientId, cb) { id = clientId; onUser = cb; user = load('beadtime-user'); const t = load('beadtime-token'); token = t && user && t.uid === user.uid ? t : null; library().catch(() => {}); addEventListener('online', () => library().catch(() => {})); cb(user); }
  function signOut() { user = token = null; save('beadtime-user'); save('beadtime-token'); onUser(null); }

  const del = f => api('drive/v3/files/' + f, { method: 'DELETE' });
  async function create(props, data) {
    const b = 'bt' + Math.random().toString(36).slice(2) + Date.now(), body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: props.did + '.json', parents: ['appDataFolder'], appProperties: props })}\r\n--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(data)}\r\n--${b}--`;
    const r = await api('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body }); if (!r) throw err('net'); return (await r.json()).id;
  }
  async function scan() {
    const all = []; let next = '';
    do { const r = await api('drive/v3/files?spaces=appDataFolder&pageSize=1000&fields=nextPageToken,files(id,createdTime,appProperties)' + (next && '&pageToken=' + encodeURIComponent(next))); if (!r) throw err('net'); const j = await r.json(); all.push(...j.files); next = j.nextPageToken; } while (next);
    const old = new Set(all.map(f => f.appProperties?.prev).filter(Boolean)), by = new Map();
    for (const f of all) { const p = f.appProperties || {}; if (!p.did) continue; if (old.has(f.id)) { del(f.id).catch(() => {}); continue; } by.has(p.did) ? by.get(p.did).push(f) : by.set(p.did, [f]); }
    const out = [];
    for (const [did, L] of by) {
      L.sort((a, b) => !!a.appProperties.del - !!b.appProperties.del || (a.createdTime < b.createdTime ? -1 : a.createdTime > b.createdTime ? 1 : a.id < b.id ? -1 : 1));
      const add = (f, n) => out.push({ id: n, version: f.id, del: !!f.appProperties.del, cp: !!f.appProperties.cp }); add(L[0], did);
      /* 同時存檔留下的第二份：改成獨立的衝突副本 */
      for (const f of L.slice(1)) { if (f.appProperties.del) { await del(f.id); continue; } const n = did.slice(0, 40) + '-' + f.id.slice(-8); await api('drive/v3/files/' + f.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appProperties: { did: n, cp: '1' } }) }); f.appProperties.cp = '1'; add(f, n); }
    }
    return out;
  }
  async function get(f) { const r = await api(`drive/v3/files/${f.version}?alt=media`); if (!r) return null; const j = await r.json(), T = '（衝突副本）'; if (f.cp && !String(j.name).endsWith(T)) j.name = String(j.name).slice(0, 52) + T; return { ...j, id: f.id, version: f.version }; }
  const backend = {
    list: scan, get,
    async push(did, base, data) {
      const cur = (await scan()).find(f => f.id === did);
      if (cur && !cur.del && cur.version !== base) { const remote = await get(cur); if (!remote) throw err('net'); return { ok: false, remote }; }
      const version = await create({ did, ...(cur ? { prev: cur.version } : {}) }, data); if (cur) await del(cur.version).catch(() => {}); return { ok: true, version };
    },
    /* 留一個不含內容的刪除記號，其他裝置才知道要一起刪掉 */
    async remove(did) { const cur = (await scan()).find(f => f.id === did); if (cur?.del) return; await create({ did, del: '1', ...(cur ? { prev: cur.version } : {}) }, {}); if (cur) await del(cur.version); }
  };
  return { init, signIn, signOut, backend };
})();
