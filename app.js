{
const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const store = new Store(), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pref = { greet: true, words: '', mode: 'auto', solid: false, spare: 10 };
try { Object.assign(pref, JSON.parse(localStorage.getItem('beadtime-pref') || '{}')); } catch (e) {}
const savePref = () => { try { localStorage.setItem('beadtime-pref', JSON.stringify(pref)); } catch (e) {} };
let d = null, tool = 'pen', prev = 'pen', col = 1, mir = false, undo = [], redo = [], view = { s: 10, x: 0, y: 0 }, trash = false, user = null, rot = false, mirKind = 'lr', sel = null, flt = null, mk = false;

/* ---------- 共用 ---------- */
let tt; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 3200); };
const applyMode = () => document.documentElement.style.colorScheme = pref.mode === 'auto' ? '' : pref.mode;
const dlg = $('dlg');
/* 對話框：內容、按下確定時做的事（回傳 false 代表先不關閉） */
function ask(html, ok, okText = '確定', init) {
  dlg.oninput = null;
  dlg.innerHTML = `<form>${html}<p id="err" role="alert" style="color:var(--brick)"></p><div class="end"><button type="button" class="btn" data-x>${ok ? '取消' : '關閉'}</button>${ok ? `<button class="btn p">${okText}</button>` : ''}</div></form>`;
  const f = dlg.querySelector('form'); dlg.querySelector('[data-x]').onclick = () => dlg.close();
  f.onsubmit = async e => { e.preventDefault(); if (!ok) return dlg.close(); if (await ok(f.elements, m => $('err').textContent = m) !== false) dlg.close(); };
  if (!dlg.open) dlg.showModal(); init?.(f.elements, dlg);
}
async function saveFile(filename, data) {
  try {
    if (window.claude?.use) { const dl = await window.claude.use('downloads'); if (!dl) return toast('這個檢視畫面不能下載檔案'); await dl.save({ filename, data }); return; }
    const file = new File([data], filename, { type: data.type });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) { if (e?.name !== 'AbortError') toast('檔案沒有存成功，請再試一次'); }
}
const fname = (n, ext) => (n.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Beadtime') + '.' + ext;
const chip = (c, w = 32, h = 38) => { const k = document.createElement('canvas'), r = 2; k.width = w * r; k.height = h * r; Core.bead(k.getContext('2d'), 0, 0, w * r, h * r, c, d?.weave === 'fuse', pref.solid); return k; };
const isDark = () => { const c = getComputedStyle($('stage')).backgroundColor.match(/\d+/g); return c && +c[0] < 170; };
const emptyHex = () => isDark() ? '#868685' : '#C2C2C0';

/* ---------- 作品列表 ---------- */
function thumb(k, x) { const W = k.width = 360, H = k.height = 340, g = k.getContext('2d'), [mw, mh] = Core.size(x), s = Math.min((W - 40) / mw, (H - 40) / mh, 60 / x.bw); Core.draw(g, x, s, (W - mw * s) / 2, (H - mh * s) / 2, { solid: pref.solid, empty: emptyHex() }); }
function renderLib() {
  const L = store.list(trash); $('bTrash').textContent = trash ? '回作品列表' : '垃圾桶'; $('bNew').hidden = $('bImp').hidden = trash;
  $('libnote').textContent = trash ? '刪除的作品會保留 30 天。' : window.GOOGLE_CLIENT_ID ? '' : '試用版的作品只存在這台裝置的瀏覽器裡，不會同步。重要的圖請先下載備份。';
  $('cards').replaceChildren(...L.map(x => {
    const e = document.createElement('article'); e.className = 'cardd';
    e.innerHTML = `<button class="o"><canvas></canvas><b>${esc(x.name)}</b><small>${esc(Core.WEAVES[x.weave].name)}・${x.w} × ${x.h}</small></button><div class="acts">${trash ? '<button data-a="back">復原</button><button data-a="kill">永久刪除</button>' : '<button data-a="copy">複製</button><button data-a="save">備份</button><button data-a="del">刪除</button>'}</div>`;
    thumb(e.querySelector('canvas'), x); e.querySelector('.o').onclick = () => trash ? toast('先復原才能編輯') : openD(x.id);
    e.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { const a = b.dataset.a;
      if (a === 'copy') { store.add({ ...Core.fromPlain(Core.toPlain(x)), name: x.name.slice(0, 55) + ' 複本', createdAt: Date.now(), updatedAt: Date.now() }); renderLib(); }
      if (a === 'save') saveFile(fname(x.name, 'json'), new Blob([JSON.stringify({ app: 'beadtime', v: 1, designs: [Core.toPlain(x)] })], { type: 'application/json' }));
      if (a === 'del') { x.deletedAt = Date.now(); store.touch(x); renderLib(); toast('已移到垃圾桶'); }
      if (a === 'back') { x.deletedAt = null; store.touch(x); renderLib(); }
      if (a === 'kill') ask(`<h2>永久刪除</h2><p>「${esc(x.name)}」刪除後無法復原。</p>`, async () => { if (await store.destroy(x.id) === false) toast('需要連線才能永久刪除'); renderLib(); }, '永久刪除'); });
    return e; }));
  if (!L.length) $('cards').innerHTML = `<p class="note">${trash ? '垃圾桶是空的。' : '還沒有作品，按「新增作品」開始。'}</p>`;
}
$('bTrash').onclick = () => { trash = !trash; renderLib(); };
$('bImp').onclick = () => $('fImp').click();
$('fImp').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const o = JSON.parse(await f.text()), L = o.designs.map(Core.fromPlain); L.forEach(x => store.add({ ...x, deletedAt: null })); renderLib(); toast(`已匯入 ${L.length} 件作品`); } catch (x) { toast('這個檔案不是 Beadtime 的備份'); } };

/* 編法選擇 */
const weaveHtml = cur => `<div class="wv" role="radiogroup" aria-label="編法">${Object.entries(Core.WEAVES).map(([k, w]) => `<label><input type="radio" name="weave" value="${k}"${k === cur ? ' checked' : ''}><canvas width="144" height="120" data-w="${k}"></canvas>${w.name}</label>`).join('')}</div>`;
const weavePics = r => r.querySelectorAll('[data-w]').forEach(k => { const w = Core.WEAVES[k.dataset.w], x = { weave: k.dataset.w, w: 5, h: 4, bw: w.bw, bh: w.bh, palette: [{ hex: '#8FA396', fin: 'gloss' }], cells: new Uint8Array(20).fill(1) }, [mw, mh] = Core.size(x), s = Math.min(136 / mw, 112 / mh); Core.draw(k.getContext('2d'), x, s, (144 - mw * s) / 2, (120 - mh * s) / 2); });
const beadHtml = (bw, bh) => `<div class="two"><label class="f"><span>一顆珠子的寬（mm）</span><input name="bw" type="number" step="0.05" min="0.3" max="30" value="${bw}" required></label><label class="f"><span>一顆珠子的高（mm）</span><input name="bh" type="number" step="0.05" min="0.3" max="30" value="${bh}" required></label></div>`;
$('bNew').onclick = () => ask(`<h2>新增作品</h2><label class="f"><span>名稱</span><input name="nm" maxlength="60" placeholder="未命名"></label>${weaveHtml('loom')}<div class="two"><label class="f"><span>幾顆寬（2–200）</span><input name="w" type="number" min="2" max="200" value="15" inputmode="numeric" required></label><label class="f"><span>幾顆高（1–400）</span><input name="h" type="number" min="1" max="400" value="30" inputmode="numeric" required></label></div>${beadHtml(1.3, 1.6)}<p class="note" id="est"></p>`,
  f => { const w = +f.w.value, h = +f.h.value, now = Date.now(); const x = store.add({ name: f.nm.value.trim() || '未命名', weave: f.weave.value, w, h, bw: +f.bw.value, bh: +f.bh.value, palette: Core.DEFAULT_PALETTE.map(p => ({ ...p })), cells: new Uint8Array(w * h), createdAt: now, updatedAt: now, deletedAt: null }); dlg.close(); openD(x.id); }, '開始設計',
  (f, r) => { weavePics(r); const est = () => $('est').textContent = `成品約 ${Core.cm({ weave: f.weave.value, w: +f.w.value, h: +f.h.value, bw: +f.bw.value, bh: +f.bh.value })}（估算，會受線的鬆緊影響）`; r.oninput = e => { if (e.target.name === 'weave') { const W = Core.WEAVES[f.weave.value]; f.bw.value = W.bw; f.bh.value = W.bh; } est(); }; est(); });

/* ---------- 照片轉圖：全程在這台裝置處理 ---------- */
$('bPho').onclick = () => $('fPho').click();
$('fPho').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return; const u = URL.createObjectURL(file), img = new Image(); img.src = u; try { await img.decode(); } catch (x) { return toast('這張照片打不開，請換 JPG 或 PNG'); } finally { URL.revokeObjectURL(u); }
  const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), src = document.createElement('canvas'); src.width = Math.max(1, Math.round(img.naturalWidth * k)); src.height = Math.max(1, Math.round(img.naturalHeight * k)); src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
  let crop = { x: 0, y: 0, w: src.width, h: src.height }, res = null, t;
  ask(`<h2>照片轉圖</h2><p class="note">照片只在這台裝置處理，不會上傳。在照片上拖曳可以框出要用的範圍。</p><div class="two"><canvas id="pc" width="${src.width}" height="${src.height}" style="width:100%;border-radius:10px;touch-action:none;cursor:crosshair"></canvas><canvas id="pr" width="440" height="440" style="width:100%;border-radius:10px;background:#D3D3D1"></canvas></div><p id="ps" class="note" role="status"></p>${weaveHtml('loom')}<div class="two"><label class="f"><span>幾顆寬（2–200）</span><input name="w" type="number" min="2" max="200" value="40" inputmode="numeric" required></label><label class="f"><span>最多幾種顏色（2–24）</span><input name="n" type="number" min="2" max="24" value="10" inputmode="numeric" required></label></div><label class="f"><span>顏色</span><select name="own"><option value="">從照片取色</option><option value="1">用內建的珠子顏色</option></select></label>`,
    (f, err) => { calc(f); if (!res) { err('請先調整範圍或寬度。'); return false; } const now = Date.now(), x = store.add({ ...res, name: (file.name.replace(/\.[^.]+$/, '') || '照片').slice(0, 60), createdAt: now, updatedAt: now, deletedAt: null, prog: 0 }); dlg.close(); openD(x.id); }, '開始修圖',
    (f, r) => {
      weavePics(r); const pc = $('pc'), q = pc.getContext('2d'), soon = () => { clearTimeout(t); t = setTimeout(() => dlg.open && calc(f), 180); };
      const show = () => { q.clearRect(0, 0, pc.width, pc.height); q.drawImage(src, 0, 0); q.fillStyle = '#000A'; q.beginPath(); q.rect(0, 0, pc.width, pc.height); q.rect(crop.x, crop.y, crop.w, crop.h); q.fill('evenodd'); }; show(); r.oninput = soon; calc(f);
      let a = null; const at = e => { const b = pc.getBoundingClientRect(); return [clamp((e.clientX - b.left) / b.width, 0, 1) * pc.width, clamp((e.clientY - b.top) / b.height, 0, 1) * pc.height]; };
      pc.onpointerdown = e => { pc.setPointerCapture(e.pointerId); a = at(e); }; pc.onpointermove = e => { if (!a) return; const b = at(e); crop = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) }; show(); };
      pc.onpointerup = pc.onpointercancel = () => { a = null; if (crop.w < 8 || crop.h < 8) crop = { x: 0, y: 0, w: src.width, h: src.height }; show(); soon(); };
    });
  function calc(f) {
    const weave = f.weave.value, W = Core.WEAVES[weave], w = Math.round(+f.w.value), n = Math.round(+f.n.value); res = null; if (!(w >= 2 && w <= Core.MAXW && n >= 2 && n <= 24)) return;
    const h = Math.max(1, Math.round(w * W.bw * crop.h / crop.w / W.bh)); if (h > Core.MAXH) { $('ps').textContent = `這樣會有 ${h} 顆高，超過 ${Core.MAXH}。請減少寬度或重新框選。`; return; }
    const c = document.createElement('canvas'); c.width = w * 4 + 2; c.height = h * 4 + 2; const g = c.getContext('2d', { willReadFrequently: true });
    /* 分段縮小，避免只取到零星像素而產生雜點 */
    let s = src, r = crop; while (r.w > c.width * 2 && r.h > c.height * 2) { const z = document.createElement('canvas'); z.width = Math.ceil(r.w / 2); z.height = Math.ceil(r.h / 2); z.getContext('2d').drawImage(s, r.x, r.y, r.w, r.h, 0, 0, z.width, z.height); s = z; r = { x: 0, y: 0, w: z.width, h: z.height }; }
    g.imageSmoothingQuality = 'high'; g.drawImage(s, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    const shape = { weave, w, h, bw: W.bw, bh: W.bh }; res = { ...shape, ...Core.fromPhoto(shape, g.getImageData(0, 0, c.width, c.height).data, n, !!f.own.value) };
    const p = $('pr'), [mw, mh] = Core.size(res), q = p.getContext('2d'), z = Math.min(p.width / mw, p.height / mh); q.clearRect(0, 0, p.width, p.height); Core.draw(q, res, z, (p.width - mw * z) / 2, (p.height - mh * z) / 2, { solid: true }); $('ps').textContent = `${w} × ${h} 顆，用到 ${Core.legend(res, 0).length} 種顏色，約 ${Core.cm(res)}`;
  }
};

/* ---------- 編輯器開關 ---------- */
function show() { const e = !!d; document.body.classList.toggle('ed', e); $('lib').hidden = e; $('ed').hidden = !e; $('back').hidden = $('bMk').hidden = $('bAdj').hidden = $('bExp').hidden = !e; $('title').textContent = e ? d.name : 'Beadtime'; $('title').setAttribute('aria-label', e ? '改名：' + d.name : 'Beadtime'); }
function openD(id) { if (mk) endMake(); sel = flt = null; d = store.all.get(id); if (!d) return; undo = []; redo = []; col = 1; tool = 'pen'; mir = false; rot = (pref.rot || []).includes(id); show(); size(); fit(); ui(); try { localStorage.setItem('beadtime-open', id); } catch (e) {} }
function closeD() { if (mk) endMake(); drop(); sel = null; if (d) store.flush(d); d = null; $('panel').classList.remove('open'); show(); renderLib(); try { localStorage.removeItem('beadtime-open'); } catch (e) {} }
$('back').onclick = closeD;
$('title').onclick = () => d && ask(`<h2>改名</h2><label class="f"><span>名稱</span><input name="nm" maxlength="60" value="${esc(d.name)}" required></label>`, f => { d.name = f.nm.value.trim() || '未命名'; store.touch(d); show(); });

/* ---------- 畫布 ---------- */
const cv = $('cv'), g = cv.getContext('2d'); let dpr = 1, CW = 0, CH = 0, dirty = false, full = true; const pend = new Set();
const tick = () => { if (!dirty) { dirty = true; requestAnimationFrame(render); } }, paint = () => { full = true; tick(); };
function size() { const r = $('cw').getBoundingClientRect(); if (!r.width) return; dpr = Math.min(window.devicePixelRatio || 1, 3); CW = r.width; CH = r.height; cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr); paint(); }
const whole = () => { const [w, h] = dims(); return view.x >= 0 && view.y >= 0 && view.x + w * view.s <= CW + 1 && view.y + h * view.s <= CH + 1; };
/* 本來看得到整張圖，畫布大小變了也維持看得到整張 */
new ResizeObserver(() => { const f = !CW || d && !mk && whole(); size(); if (d && f) fit(); }).observe($('cw'));
const dims = () => { const [w, h] = Core.size(d); return rot ? [h, w] : [w, h]; };
/* 螢幕座標換成圖上的 mm；橫放時第 1 列在左邊 */
const local = p => rot ? [(view.y + Core.size(d)[0] * view.s - p[1]) / view.s, (p[0] - view.x) / view.s] : [(p[0] - view.x) / view.s, (p[1] - view.y) / view.s];
/* 全圖：盡量放大。先用滿畫面，會被右下角按鈕蓋到時才讓出右邊 */
function fit() {
  const [w, h] = dims(), L = 30, T = 22, B = 8, go = R => { view.s = clamp(Math.min((CW - L - R) / w, (CH - T - B) / h), .2, 90 / Math.min(d.bw, d.bh)); view.x = L + (CW - L - R - w * view.s) / 2; view.y = T + (CH - T - B - h * view.s) / 2; };
  go(8); if (view.x + w * view.s > CW - 58 && view.y + h * view.s > CH - 258) go(60); paint();
}
function zoom(k, x = CW / 2, y = CH / 2) { const m = Math.min(d.bw, d.bh), s = clamp(view.s * k, 1 / m, 90 / m); view.x = x - (x - view.x) * s / view.s; view.y = y - (y - view.y) * s / view.s; view.s = s; keep(); paint(); }
function keep() { const [w, h] = dims(); view.x = clamp(view.x, 60 - w * view.s, CW - 60); view.y = clamp(view.y, 60 - h * view.s, CH - 60); }
function turn() { rot = !rot; pref.rot = (pref.rot || []).filter(i => i !== d.id); if (rot) pref.rot.push(d.id); savePref(); btns(); size(); fit(); }
function render() {
  dirty = false; if (!d) return; const all = full, bg = getComputedStyle($('stage')).backgroundColor; full = false; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = bg; if (all) g.fillRect(0, 0, cv.width, cv.height);
  const s = view.s * dpr, X0 = Math.round(view.x * dpr), Y0 = Math.round(view.y * dpr), bw = d.bw * s, bh = d.bh * s, [mw, mh] = Core.size(d), W = Math.round(mw * s), E = emptyHex();
  const lx = rot ? Y0 + W - cv.height : -X0, ly = rot ? -X0 : -Y0, lw = rot ? cv.height : cv.width, lh = rot ? cv.width : cv.height;
  const r0 = clamp(Math.floor(ly / bh) - 1, 0, d.h), r1 = clamp(Math.ceil((ly + lh) / bh) + 1, 0, d.h), c0 = clamp(Math.floor(lx / bw) - 1, 0, d.w), c1 = clamp(Math.ceil((lx + lw) / bw) + 1, 0, d.w);
  rot ? g.setTransform(0, -1, 1, 0, X0, Y0 + W) : g.setTransform(1, 0, 0, 1, X0, Y0);
  const dv = flt ? { ...d, cells: preview() } : d;
  if (all) Core.draw(g, dv, s, 0, 0, { range: [r0, r1, c0, c1], solid: pref.solid, empty: E });
  else for (const i of pend) { const r = Math.floor(i / d.w), c = i % d.w, [px, py] = Core.pos(d, r, c), x = Math.round(px * s), y = Math.round(py * s); g.fillStyle = bg; g.fillRect(x, y, Math.round((px + d.bw) * s) - x, Math.round((py + d.bh) * s) - y); Core.draw(g, d, s, 0, 0, { range: [r, r + 1, c, c + 1], solid: pref.solid, empty: E }); }
  pend.clear();
  const dash = path => { g.setLineDash([7 * dpr, 5 * dpr]); g.beginPath(); path(); g.lineWidth = 4 * dpr; g.strokeStyle = '#fffb'; g.stroke(); g.lineWidth = 2 * dpr; g.strokeStyle = '#8A4B3C'; g.stroke(); g.setLineDash([]); };
  if (mir && !mk) dash(() => { if (mirKind !== 'tb') { const x = Math.round(W / 2); g.moveTo(x, -6 * dpr); g.lineTo(x, mh * s + 6 * dpr); } if (mirKind !== 'lr') { const y = Math.round(d.h * bh / 2); g.moveTo(-6 * dpr, y); g.lineTo(W + 6 * dpr, y); } });
  const box = flt ? bounds(flt.beads) : sel; if (box && !mk) dash(() => g.rect(box.c * bw, box.r * bh, (box.w + (d.weave === 'brick' ? .5 : 0)) * bw, (box.h + (d.weave === 'peyote' && box.w > 1 ? .5 : 0)) * bh));
  if (mk) { g.lineWidth = Math.max(2, 2 * dpr); g.strokeStyle = '#8A4B3C'; for (let r = r0; r < r1; r++) for (let c = c0; c < Math.min(c1, Core.rowLen(d, r)); c++) { const k = Core.stepOf(d, r, c), [px, py] = Core.pos(d, r, c); if (k === mkAt()) g.strokeRect(px * s + dpr, py * s + dpr, bw - 2 * dpr, bh - 2 * dpr); else { g.globalAlpha = k < mkAt() ? .82 : .5; g.fillStyle = bg; g.fillRect(px * s, py * s, bw + 1, bh + 1); g.globalAlpha = 1; } } }
  /* 編號固定在畫面邊緣 */
  g.setTransform(1, 0, 0, 1, 0, 0); g.font = `${11 * dpr}px sans-serif`; g.lineWidth = 4 * dpr; g.strokeStyle = bg; g.fillStyle = isDark() ? '#F4F4F2' : '#3A3A38'; g.lineJoin = 'round';
  const X = Math.max(X0 - 6 * dpr, 24 * dpr), Y = Math.max(Y0 - 4 * dpr, 14 * dpr), num = (n, step, x, y) => { if (n % step && !(n === 1 && step > 1)) return; g.strokeText(n, x, y); g.fillText(n, x, y); }, nice = p => [1, 2, 5, 10, 20, 50, 100].find(n => n * p > 26 * dpr) || 100;
  const sx = nice(bw), sy = nice(bh), top = () => { g.textAlign = 'center'; g.textBaseline = 'bottom'; }, side = () => { g.textAlign = 'right'; g.textBaseline = 'middle'; };
  rot ? side() : top(); for (let c = c0; c < c1; c++) { const p = (c + .5) * bw; rot ? num(c + 1, sx, X, Y0 + W - p) : num(c + 1, sx, X0 + p, Y); }
  rot ? top() : side(); for (let r = r0; r < r1; r++) { const p = (r + .5) * bh; rot ? num(r + 1, sy, X0 + p, Y) : num(r + 1, sy, X, Y0 + p); }
}

/* ---------- 修改與復原 ---------- */
let stroke = null, statT;
const later = () => { clearTimeout(statT); statT = setTimeout(stats, 80); };
function set1(i, v) { if (i < 0 || d.cells[i] === v) return; if (!stroke.has(i)) stroke.set(i, d.cells[i]); d.cells[i] = v; pend.add(i); }
function put(i, v) { if (i < 0) return; set1(i, v); if (!mir) return; if (mirKind !== 'tb') set1(Core.mirror(d, i), v); if (mirKind !== 'lr') { const k = Core.mirrorV(d, i); set1(k, v); if (mirKind === 'both' && k >= 0) set1(Core.mirror(d, k), v); } }
const pushU = u => { undo.push(u); if (undo.length > 200) undo.shift(); redo = []; };
function commit() { const S = stroke; stroke = null; if (!S) return; const i = [...S.keys()].filter(k => d.cells[k] !== S.get(k)); if (i.length) { pushU({ i, a: i.map(k => S.get(k)), b: i.map(k => d.cells[k]) }); store.touch(d); } btns(); later(); }
function cancel() { if (stroke) { for (const [i, v] of stroke) d.cells[i] = v; stroke = null; paint(); } }
const snap = () => ({ w: d.w, h: d.h, bw: d.bw, bh: d.bh, cells: d.cells.slice(), palette: d.palette.map(p => ({ ...p })) });
function change(fn) { drop(); sel = null; const a = snap(); fn(); pushU({ sa: a, sb: snap() }); store.touch(d); ui(); }
function apply(u, back) { sel = null; if (u.i) u.i.forEach((k, n) => d.cells[k] = (back ? u.a : u.b)[n]); else { const s = back ? u.sa : u.sb, rs = s.w !== d.w || s.h !== d.h; Object.assign(d, { ...s, cells: s.cells.slice(), palette: s.palette.map(p => ({ ...p })) }); col = clamp(col, 1, d.palette.length); if (rs) fit(); } store.touch(d); ui(); }
const doUndo = () => { if (stroke) return; if (flt) return cancelF(); const u = undo.pop(); if (u) { redo.push(u); apply(u, true); } }, doRedo = () => { if (stroke || flt) return; const u = redo.pop(); if (u) { undo.push(u); apply(u, false); } };

/* ---------- 指標：滑鼠、單指上色、雙指縮放 ---------- */
const pts = new Map(); let tapAt = null, drag = null, pan = null, pinch = null, lastP = null, space = false;
const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, cell = p => Core.hit(d, ...local(p));
function line(a, b) { const st = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (Math.min(d.bw, d.bh) * view.s * .4))); for (let k = 0; k <= st; k++) put(cell([a[0] + (b[0] - a[0]) * k / st, a[1] + (b[1] - a[1]) * k / st]), tool === 'erase' ? 0 : col); }
cv.onpointerdown = e => {
  if (!d) return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {} const p = at(e); pts.set(e.pointerId, p);
  if (pts.size === 2) { cancel(); lastP = null; pan = null; if (drag) { if (drag.base) flt.beads = drag.base; drag = null; } const [a, b] = [...pts.values()]; pinch = { l: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
  if (pts.size > 2) return; if (e.button === 1 || space) { pan = p; return; } if (e.button) return;
  if (mk) { pan = p; tapAt = p; return; }
  if (tool === 'sel') { const q = lat(p); drag = flt ? { q, base: flt.beads } : { q, a: q }; if (!flt) { sel = null; bars(); } paint(); return; }
  const i = cell(p);
  if (tool === 'pick') { if (i >= 0 && d.cells[i]) { col = d.cells[i]; tool = prev === 'erase' ? 'pen' : prev; ui(); } return; }
  stroke = new Map(); if (tool === 'fill') { if (i >= 0 && !(d.cells[i] === col)) Core.flood(d, i).forEach(k => put(k, col)); } else { lastP = p; line(p, p); } tick();
};
cv.onpointermove = e => {
  if (!pts.has(e.pointerId)) return; const p = at(e); pts.set(e.pointerId, p);
  if (pinch) { if (pts.size < 2) return; const [a, b] = [...pts.values()], l = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; view.x += m[0] - pinch.m[0]; view.y += m[1] - pinch.m[1]; zoom(l / Math.max(pinch.l, 1), m[0], m[1]); pinch = { l, m }; return; }
  if (pan) { view.x += p[0] - pan[0]; view.y += p[1] - pan[1]; pan = p; keep(); paint(); return; }
  if (drag) { const q = lat(p); if (drag.base) { let dr = q[0] - drag.q[0], dc = q[1] - drag.q[1]; if (d.weave === 'peyote') dc = Math.round(dc / 2) * 2; if (d.weave === 'brick') dr = Math.round(dr / 2) * 2; flt.beads = drag.base.map(([r, c, v]) => [r + dr, c + dc, v]); } else { const a = clampL(drag.a), b = clampL(q); sel = { r: Math.min(a[0], b[0]), c: Math.min(a[1], b[1]), h: Math.abs(a[0] - b[0]) + 1, w: Math.abs(a[1] - b[1]) + 1 }; } paint(); return; }
  if (lastP && stroke) { for (const q of (e.getCoalescedEvents?.() || [e])) { const z = at(q); line(lastP, z); lastP = z; } tick(); }
};
const up = e => { if (!pts.delete(e.pointerId)) return; if (e.type === 'pointercancel') cancel(); else if (!pinch) commit(); if (mk && tapAt && !pinch && e.type === 'pointerup') { const q = at(e), i = cell(q); if (i >= 0 && Math.hypot(q[0] - tapAt[0], q[1] - tapAt[1]) < 6) goStep(Core.stepOf(d, Math.floor(i / d.w), i % d.w)); } tapAt = null; if (drag) { drag = null; bars(); } if (!pts.size) pinch = null; pan = null; lastP = null; };
cv.onpointerup = cv.onpointercancel = up; for (const t of ['touchstart', 'touchmove']) cv.addEventListener(t, e => e.preventDefault(), { passive: false }); /* 不讓瀏覽器把筆畫當成滑動，下一次點擊才不會被吃掉 */ cv.oncontextmenu = e => e.preventDefault();
cv.addEventListener('wheel', e => { e.preventDefault(); if (d) zoom(Math.exp(-clamp(e.deltaY, -120, 120) * .0022), ...at(e)); }, { passive: false });
$('zi').onclick = () => zoom(1.35); $('zo').onclick = () => zoom(1 / 1.35); $('zf').onclick = fit; $('zr').onclick = turn; $('zl').onclick = longer;
addEventListener('keydown', e => {
  if (!d || dlg.open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const k = e.key.toLowerCase();
  if (mk) { if ((k === ' ' || k === 'enter') && e.target.tagName === 'BUTTON') return; if ([' ', 'enter', 'arrowdown', 'arrowright'].includes(k)) { e.preventDefault(); goStep(mkAt() + 1); } if (['arrowup', 'arrowleft'].includes(k)) { e.preventDefault(); goStep(mkAt() - 1); } if (k === 'escape') endMake(); return; }
  if (k === 'escape') { if (flt) cancelF(); else { sel = null; bars(); paint(); } } if (k === 'enter' && flt) { e.preventDefault(); drop(); } if (k === 'delete' && sel && !flt) wipe();
  if (e.ctrlKey || e.metaKey) { if (k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); } if (k === 'y') { e.preventDefault(); doRedo(); } return; }
  if (k === ' ' && e.target.tagName !== 'BUTTON') { space = true; cv.style.cursor = 'grab'; e.preventDefault(); }
  const T = { b: 'pen', e: 'erase', g: 'fill', i: 'pick', s: 'sel' }[k]; if (T) pickTool(T); if (k === 'm') toggleM();
});
addEventListener('keyup', e => { if (e.key === ' ') { space = false; cv.style.cursor = ''; } });

/* ---------- 工具列、色盤、統計 ---------- */
const I = { pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>', erase: '<path d="M9 20h11M4 14L14 4l6 6-10 10H8z"/>', fill: '<path d="M4 12l8-8 8 8-8 8zM5 12h14"/>', pick: '<path d="M4 20l2-6 7-7 4 4-7 7zM12 6l2-2 6 6-2 2"/>', sel: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M11 4h2M11 20h2M4 11v2M20 11v2"/>', mir: '<path d="M12 3v18M8 7l-5 10h5zM16 7l5 10h-5z"/>', un: '<path d="M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3"/>', re: '<path d="M16 5l4 4-4 4M20 9H10a5 5 0 000 10h3"/>' };
$('tools').innerHTML = [['tPen', 'pen', '畫筆'], ['tErase', 'erase', '橡皮擦'], ['tFill', 'fill', '填滿'], ['tPick', 'pick', '吸管'], ['tSel', 'sel', '選取'], ['tMir', 'mir', '鏡像'], ['tUn', 'un', '復原'], ['tRe', 're', '重做']].map(([id, k, n]) => `<button id="${id}" data-t="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>${n}</button>`).join('');
const pickTool = t => { if (t !== 'sel') { drop(); if (sel) { sel = null; paint(); } } if (t === 'pick' && tool !== 'pick') prev = tool; tool = t; btns(); };
['pen', 'erase', 'fill', 'pick', 'sel'].forEach(t => $('t' + t[0].toUpperCase() + t.slice(1)).onclick = () => pickTool(t));
$('tUn').onclick = doUndo; $('tRe').onclick = doRedo;
function toggleM() { mir = !mir; if (mir && tool === 'sel') pickTool('pen'); btns(); paint(); } $('tMir').onclick = toggleM;
/* 把一半複製到另一半。first：左到右／上到下；否則反過來 */
function copyHalf(kind, first) { for (let r = 0; r < d.h; r++) for (let c = 0; c < Core.rowLen(d, r); c++) { const i = r * d.w + c, j = kind === 'lr' ? Core.mirror(d, i) : Core.mirrorV(d, i); if (j > i) first ? set1(j, d.cells[i]) : set1(i, d.cells[j]); } }
function copySide(kind, first) { stroke = new Map(); if (kind === 'both') { copyHalf('lr', !rot); copyHalf('tb', true); } else copyHalf(kind, first); commit(); paint(); }
function btns() {
  ['pen', 'erase', 'fill', 'pick', 'sel'].forEach(t => $('t' + t[0].toUpperCase() + t.slice(1)).setAttribute('aria-pressed', tool === t)); $('tMir').setAttribute('aria-pressed', mir); $('tUn').disabled = !undo.length && !flt; $('tRe').disabled = !redo.length;
  $('zr').textContent = rot ? '直放' : '橫放'; bars();
}
/* 畫布上方的操作列：選取工具用選取列，其他時候是鏡像列。按鈕文字以畫面方向為準 */
function bars() {
  const m = $('mbar'), B = (id, t, on) => `<button id="${id}"${on === undefined ? '' : ` aria-pressed="${on}"`}>${t}</button>`, sq = d.weave === 'loom' || d.weave === 'fuse'; m.hidden = mk || !(tool === 'sel' || mir); if (m.hidden) return;
  if (tool === 'sel') {
    const F = B('sH', '左右翻') + B('sV', '上下翻') + B('sR', sq ? '轉 90°' : '轉 180°');
    m.innerHTML = flt ? `<span>拖曳移動</span>${F}${B('sOk', '放下')}${B('sNo', '取消')}` : sel ? B('sC', '複製') + B('sX', '移動') + F + B('sRep', '重複排列') + B('sDel', '清空') : `<span>拖曳框出一塊圖案</span>${B('sAll', '全選')}`;
    const on = (id, f) => { if ($(id)) $(id).onclick = f; }, t = k => () => { if (!flt) lift(true); for (const x of k) flt.beads = Core.flip(d, flt.beads, x); bars(); paint(); };
    on('sH', t(rot ? 'v' : 'h')); on('sV', t(rot ? 'h' : 'v')); on('sR', t(sq ? 'r' : 'hv')); on('sC', () => { lift(false); toast('拖到想放的位置，再按「放下」'); }); on('sX', () => lift(true)); on('sOk', drop); on('sNo', cancelF); on('sDel', wipe); on('sRep', () => repeatDlg()); on('sAll', () => { sel = { r: 0, c: 0, h: d.h, w: d.w }; bars(); paint(); }); return;
  }
  const K = rot ? [['tb', '左右'], ['lr', '上下'], ['both', '四方']] : [['lr', '左右'], ['tb', '上下'], ['both', '四方']], badW = mirKind !== 'tb' && !Core.mirrorExact(d), badH = mirKind !== 'lr' && !Core.mirrorVExact(d);
  m.innerHTML = K.map(([k, n]) => B('k' + k, n, k === mirKind)).join('') + (badW ? '<span>Peyote 要奇數寬才對稱</span>' : badH ? '<span>磚編要奇數排才對稱</span>' : '') + (badW && d.w < Core.MAXW || badH && d.h < Core.MAXH ? B('mAdd', '加一排') : '') + (mirKind === 'both' ? B('m1', '左上複製到四角') : (mirKind === 'lr') !== rot ? B('m1', '左邊複製到右邊') + B('m2', '右邊複製到左邊') : B('m1', '上面複製到下面') + B('m2', '下面複製到上面'));
  for (const [k] of K) $('k' + k).onclick = () => { mirKind = k; bars(); paint(); };
  /* 橫放時畫面上方是最後一行 */
  const f = !(rot && mirKind === 'lr'); $('m1').onclick = () => copySide(mirKind, f); if ($('m2')) $('m2').onclick = () => copySide(mirKind, !f);
  if ($('mAdd')) $('mAdd').onclick = () => { change(() => Object.assign(d, pickR(Core.resize(d, 0, badW ? 1 : 0, 0, badW ? 0 : 1)))); fit(); };
}
/* ---------- 選取與浮動圖塊 ---------- */
const lat = p => { const [x, y] = local(p); let r = Math.floor(y / d.bh), c = Math.floor(x / d.bw); if (d.weave === 'peyote' && (c & 1)) r = Math.floor(y / d.bh - .5); if (d.weave === 'brick' && (r & 1)) c = Math.floor(x / d.bw - .5); return [r, c]; }, clampL = ([r, c]) => [clamp(r, 0, d.h - 1), clamp(c, 0, d.w - 1)];
const bounds = b => { if (!b.length) return null; let a = 1e9, z = -1e9, l = 1e9, r = -1e9; for (const [y, x] of b) { a = Math.min(a, y); z = Math.max(z, y); l = Math.min(l, x); r = Math.max(r, x); } return { r: a, c: l, h: z - a + 1, w: r - l + 1 }; };
function lift(cut) { const beads = [], holes = []; for (let r = sel.r; r < sel.r + sel.h; r++) for (let c = sel.c; c < sel.c + sel.w; c++) { if (!Core.valid(d, r, c)) continue; const i = r * d.w + c, v = d.cells[i]; if (v) { beads.push([r, c, v]); if (cut) holes.push(i); } } flt = { beads, holes }; sel = null; btns(); paint(); }
function preview() { const u = d.cells.slice(); flt.holes.forEach(i => u[i] = 0); for (const [r, c, v] of flt.beads) if (Core.valid(d, r, c)) u[r * d.w + c] = v; return u; }
function drop() { if (!flt || !d) return; const u = preview(), b = bounds(flt.beads); flt = null; drag = null; stroke = new Map(); u.forEach((v, i) => { if (v !== d.cells[i]) set1(i, v); }); if (b && tool === 'sel') { const [r, c] = clampL([b.r, b.c]), [r2, c2] = clampL([b.r + b.h - 1, b.c + b.w - 1]); sel = { r, c, h: r2 - r + 1, w: c2 - c + 1 }; } commit(); paint(); }
function cancelF() { flt = null; drag = null; btns(); paint(); }
function wipe() { stroke = new Map(); for (let r = sel.r; r < sel.r + sel.h; r++) for (let c = sel.c; c < sel.c + sel.w; c++) if (Core.valid(d, r, c)) set1(r * d.w + c, 0); commit(); paint(); }
function longer() {
  drop(); ask(`<h2>加長</h2><p>現在是 ${d.w} 顆寬 × ${d.h} 顆高，約 ${Core.cm(d)}。</p><label class="f"><span>在最後面加幾排空白（最多到 ${Core.MAXH} 排）</span><input name="n" type="number" min="1" max="${Math.max(1, Core.MAXH - d.h)}" value="${clamp(Core.MAXH - d.h, 1, 10)}" inputmode="numeric" required></label><p class="note" id="lp"></p><button type="button" class="btn" id="lr">改成重複整張圖案</button>`,
    (f, err) => { const n = Math.round(+f.n.value); if (d.h + n > Core.MAXH) { err('已經到最長了。'); return false; } change(() => Object.assign(d, pickR(Core.resize(d, 0, 0, 0, n)))); fit(); toast(`加長了，現在是 ${d.w} × ${d.h} 顆`); }, '加長',
    (f, r) => { const h = () => $('lp').textContent = `加完約 ${Core.cm({ ...d, h: d.h + (+f.n.value || 0) })}`; r.oninput = h; h(); $('lr').onclick = () => repeatDlg({ r: 0, c: 0, h: d.h, w: d.w }); });
}
function repeatDlg(s = sel) {
  const odd = (dir, g) => dir === 'right' && d.weave === 'peyote' && (s.w + g) % 2 || dir === 'down' && d.weave === 'brick' && (s.h + g) % 2;
  ask(`<h2>重複排列</h2><p class="note">選取的 ${s.w} × ${s.h} 顆會照順序重複，蓋過那裡原本的圖；畫布不夠大會自動加大。</p><label class="f"><span>方向</span><select name="dir"><option value="down">${rot ? '往右' : '往下'}</option><option value="right">${rot ? '往上' : '往右'}</option></select></label><div class="two"><label class="f"><span>總共幾次</span><input name="n" type="number" min="2" max="400" value="4" inputmode="numeric" required></label><label class="f"><span>中間空幾排</span><input name="g" type="number" min="0" max="50" value="0" inputmode="numeric" required></label></div>`,
    (f, err) => { const n = +f.n.value, gp = +f.g.value, dir = f.dir.value; if (odd(dir, gp)) { err('這個編法會錯開半顆，間隔要加 1 或減 1 才接得起來。'); return false; } const z = Core.repeat(d, s, dir, n, gp); if (!z) { err(`超過上限（${Core.MAXW} × ${Core.MAXH} 顆），請減少次數。`); return false; } change(() => Object.assign(d, z)); fit(); toast(`完成，現在是 ${d.w} × ${d.h} 顆`); }, '排列',
    (f, r) => { const h = () => { if (odd(f.dir.value, +f.g.value)) f.g.value = +f.g.value + 1; }; f.dir.onchange = h; h(); });
}
/* ---------- 逐排製作 ---------- */
let lock = null; const mkAt = () => clamp(d.prog || 0, 0, Core.stepCount(d)), backOn = () => d.id in (pref.back || {}) ? pref.back[d.id] : d.weave === 'peyote' || d.weave === 'brick';
function goStep(k) { k = clamp(k, 0, Core.stepCount(d)); if (k === mkAt()) return; d.prog = k; store.touch(d); step(); }
function step() {
  const n = Core.stepCount(d), k = mkAt(), end = k >= n, back = backOn() && k % 2 === 1; $('mkP').firstChild.style.width = k / n * 100 + '%'; $('mkB').checked = backOn(); $('mkPrev').disabled = !k; $('mkNext').textContent = end ? '從頭再做一條' : '完成這排';
  $('mkT').textContent = end ? '全部完成了，可以睡了。' : `第 ${k + 1} / ${n} 排${d.weave === 'peyote' ? (k % 2 ? '（低的珠子）' : '（高的珠子）') : ''}　${rot ? (back ? '由上到下' : '由下到上') : back ? '由右到左' : '由左到右'}`;
  $('mkR').replaceChildren(...(end ? [] : Core.runs(d, k, back)).map(({ v, n }) => { const e = document.createElement('span'), p = d.palette[v - 1]; if (v) e.append(chip(p, 22, 27)); e.append(v ? p.name : '空格'); const b = document.createElement('b'); b.textContent = n; e.append(b); return e; }));
  if (!end) { const p = ((d.weave === 'peyote' ? k / 2 : k) + .5) * d.bh * view.s, [A, S] = rot ? ['x', CW] : ['y', CH]; view[A] = S / 2 - p; }
  paint();
}
function startMake() { drop(); sel = null; mk = true; $('panel').classList.remove('open'); $('ed').classList.add('mk'); $('bMk').textContent = '設計'; bars(); size(); step(); size();
  /* 製作時以一排的寬度放大 */ const [w] = Core.size(d); view.s = clamp(((rot ? CH - 40 : CW - 100)) / w, 6 / Math.min(d.bw, d.bh), 46 / Math.min(d.bw, d.bh)); if (rot) view.y = (CH + 14 - w * view.s) / 2; else view.x = 34 + (CW - 100 - w * view.s) / 2; step(); navigator.wakeLock?.request('screen').then(l => mk ? lock = l : l.release()).catch(() => {}); }
function endMake() { mk = false; $('ed').classList.remove('mk'); $('bMk').textContent = '製作'; lock?.release?.(); lock = null; if (d) { btns(); size(); fit(); } }
$('bMk').onclick = () => mk ? endMake() : startMake(); $('mkEnd').onclick = endMake; $('mkPrev').onclick = () => goStep(mkAt() - 1); $('mkNext').onclick = () => goStep(mkAt() >= Core.stepCount(d) ? 0 : mkAt() + 1); $('mkB').onchange = e => { pref.back = { ...pref.back, [d.id]: e.target.checked }; savePref(); step(); };
const pickR = r => ({ w: r.w, h: r.h, cells: r.cells });
function pal() {
  for (const id of ['palD', 'palM']) { const x = $(id).scrollLeft; $(id).replaceChildren(...d.palette.map((p, i) => { const b = document.createElement('button'); b.className = 's'; b.setAttribute('aria-pressed', col === i + 1); b.setAttribute('aria-label', p.name + ' ' + Core.FINISH[p.fin]); b.title = p.name; b.append(chip(p)); b.onclick = () => { col = i + 1; if (tool === 'erase' || tool === 'pick') tool = 'pen'; pal(); btns(); }; return b; })); $(id).scrollLeft = x; }
  const p = d.palette[col - 1]; $('cur').textContent = `${Core.code(col - 1)}　${Core.label(p)}`;
}
function stats() { if (!d) return; const L = Core.legend(d, pref.spare), sum = k => L.reduce((a, b) => a + b[k], 0); $('statT').textContent = `珠子統計：${sum('n')} 顆`; $('stat').replaceChildren(...L.sort((a, b) => b.n - a.n).map(p => { const li = document.createElement('li'); li.innerHTML = `<i>${Core.code(p.i)}</i><span>${esc(Core.label(p))}</span><b>${p.n}</b>${pref.spare ? `<small class="note">買 ${p.buy}</small>` : ''}`; li.prepend(chip(p, 20, 25)); return li; })); if (!L.length) $('stat').innerHTML = '<li class="note">上色後，這裡會列出每色要幾顆。</li>'; }
function ui() { if (!d) return; $('title').textContent = d.name; pal(); btns(); stats(); paint(); }
$('spare').value = pref.spare; $('spare').oninput = e => { pref.spare = clamp(Math.round(+e.target.value) || 0, 0, 100); savePref(); stats(); };
$('pOpen').onclick = () => { $('panel').classList.add('open'); side(false); }; $('pClose').onclick = () => { $('panel').classList.remove('open'); side(true); };
/* 電腦上收起側欄，畫布會變寬 */
function side(hide) { $('ed').classList.toggle('wide', hide); if (d && innerWidth > 800) { size(); fit(); } } $('stage').addEventListener('pointerdown', () => $('panel').classList.remove('open'), true);

/* ---------- 顏色編輯與照實物調色 ---------- */
function colorDlg(p, isNew) {
  const used = !isNew && Core.counts(d)[col];
  ask(`<h2>${isNew ? '新增顏色' : '編輯顏色'}</h2><div class="row"><span id="pv"></span><p class="note" style="flex:1">螢幕顏色會因裝置而異，買珠子前以實物為準。</p></div><label class="f"><span>名稱</span><input name="nm" maxlength="30" value="${esc(p.name)}" required></label><label class="f"><span>顏色</span><input type="color" name="hx" value="${p.hex}"></label><label class="f"><span>材質</span><select name="fin">${Object.entries(Core.FINISH).map(([k, n]) => `<option value="${k}"${k === p.fin ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label class="f"><span>品牌色號（選填，會印在圖上）</span><input name="sku" maxlength="20" value="${esc(p.sku || '')}"></label>
   <button type="button" class="btn" id="ph">照實物調色</button><input type="file" id="phf" accept="image/*" hidden><div id="phb" hidden><p id="phm" role="status"></p><canvas id="phc" style="width:100%;border-radius:10px;touch-action:manipulation;cursor:crosshair"></canvas><button type="button" class="btn" id="phr">重新點選</button></div>${!isNew && !used && d.palette.length > 1 ? '<p><button type="button" class="btn d" id="rm">從色盤移除</button></p>' : ''}`,
    f => { const n = { name: f.nm.value.trim() || '未命名', hex: f.hx.value.toUpperCase(), fin: f.fin.value, sku: f.sku.value.trim() }; change(() => { if (isNew) { d.palette.push(n); col = d.palette.length; tool = 'pen'; } else d.palette[col - 1] = n; }); }, isNew ? '加入色盤' : '儲存',
    (f, r) => {
      const pv = () => { const c = chip({ hex: f.hx.value, fin: f.fin.value }, 48, 58); c.style.cssText = 'width:48px;height:58px'; $('pv').replaceChildren(c); }; r.oninput = pv; pv();
      if ($('rm')) $('rm').onclick = () => { change(() => { const k = col; d.palette.splice(k - 1, 1); for (let i = 0; i < d.cells.length; i++) if (d.cells[i] > k) d.cells[i]--; col = clamp(col, 1, d.palette.length); }); dlg.close(); };
      let img, white; const c = $('phc'), q = c.getContext('2d', { willReadFrequently: true }), step = m => $('phm').textContent = m, reset = () => { white = null; q.drawImage(img, 0, 0, c.width, c.height); step('先點照片裡的白紙。'); };
      $('ph').onclick = () => $('phf').click(); $('phr').onclick = reset;
      $('phf').onchange = async e => { const file = e.target.files[0]; if (!file) return; const u = URL.createObjectURL(file); img = new Image(); img.src = u; try { await img.decode(); } catch (x) { return $('err').textContent = '這張照片打不開，請換 JPG 或 PNG。'; } finally { URL.revokeObjectURL(u); } const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight)); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); $('err').textContent = ''; $('phb').hidden = false; reset(); };
      c.onclick = e => { const b = c.getBoundingClientRect(), x = Math.round((e.clientX - b.left) * c.width / b.width), y = Math.round((e.clientY - b.top) * c.height / b.height), R = Math.max(2, Math.round(c.width / 160)), X = clamp(x - R, 0, c.width - 1), Y = clamp(y - R, 0, c.height - 1), a = q.getImageData(X, Y, Math.min(2 * R + 1, c.width - X), Math.min(2 * R + 1, c.height - Y)).data;
        const med = [0, 1, 2].map(k => { const v = []; for (let i = k; i < a.length; i += 4) v.push(a[i]); v.sort((m, n) => m - n); return v[v.length >> 1]; });
        if (!white) { if (Math.min(...med) < 70) return step('這裡太暗了，請點白紙上沒有陰影的地方。'); if (Math.max(...med) >= 253) step('白紙有點過曝，顏色可能不準。接著點珠子，避開反光。'); else step('接著點珠子，避開反光的地方。'); white = med; }
        else { f.hx.value = Core.calibrate(white, med).toLowerCase(); pv(); step('取好了，可以和實物比對後再微調。想換位置就直接再點一次珠子。'); q.drawImage(img, 0, 0, c.width, c.height); }
        q.lineWidth = 3; q.strokeStyle = '#fff'; q.strokeRect(x - R - 3, y - R - 3, 2 * R + 6, 2 * R + 6); q.lineWidth = 1; q.strokeStyle = '#000'; q.strokeRect(x - R - 5, y - R - 5, 2 * R + 10, 2 * R + 10); };
    });
}
$('cNew').onclick = () => d.palette.length >= Core.MAXCOL ? toast('色盤已滿') : colorDlg({ ...d.palette[col - 1], name: '新顏色', sku: '' }, true); $('cEdit').onclick = () => colorDlg(d.palette[col - 1], false);
$('cSwap').onclick = () => { const n = Core.counts(d), us = d.palette.map((p, i) => [p, i + 1]).filter(x => n[x[1]]); if (!us.length) return toast('圖上還沒有顏色'); const op = (L, s) => L.map(([p, i]) => `<option value="${i}"${i === s ? ' selected' : ''}>${Core.code(i - 1)}　${esc(p.name)}</option>`).join('');
  ask(`<h2>整張換色</h2><label class="f"><span>把這個顏色</span><select name="a">${op(us, col)}</select></label><label class="f"><span>全部換成</span><select name="b">${op(d.palette.map((p, i) => [p, i + 1]), col)}</select></label>`, (f, err) => { const a = +f.a.value, b = +f.b.value; if (a === b) { err('請選兩個不同的顏色。'); return false; } stroke = new Map(); d.cells.forEach((v, i) => { if (v === a) set1(i, b); }); commit(); paint(); toast('已換色'); }, '換色'); };

/* ---------- 調整：大小、珠子尺寸、編法 ---------- */
$('bAdj').onclick = () => {
  drop(); if (mk) endMake();
  const D = { l: 0, r: 0, t: 0, b: 0 }, st = { l: d.weave === 'peyote' ? 2 : 1, t: d.weave === 'brick' ? 2 : 1, r: 1, b: 1 }, N = { t: '上方', b: '下方', l: '左邊', r: '右邊' };
  ask(`<h2>調整</h2><p id="sz"></p>${rot ? '<p class="note">上下左右以直放時的方向為準。</p>' : ''}${Object.keys(N).map(k => `<div class="pm"><span>${N[k]}</span><span class="note">${st[k] > 1 ? '一次兩排，錯位才不會亂' : ''}</span><button type="button" class="btn" data-k="${k}" data-v="-1" aria-label="${N[k]}減少">−</button><b id="n${k}" style="min-width:2.2em;text-align:center">0</b><button type="button" class="btn" data-k="${k}" data-v="1" aria-label="${N[k]}增加">＋</button></div>`).join('')}${beadHtml(d.bw, d.bh)}<h2 style="margin-top:20px">換編法</h2><p class="note">會另存一份，原圖不變。</p>${weaveHtml(d.weave)}`,
    (f, err) => { const wv = f.weave.value, bw = +f.bw.value, bh = +f.bh.value, z = D.l || D.r || D.t || D.b, go = () => { if (z || bw !== d.bw || bh !== d.bh) { change(() => Object.assign(d, pickR(Core.resize(d, D.l, D.r, D.t, D.b)), { bw, bh })); fit(); }
        if (wv !== d.weave) { const { design, lost } = Core.convert(d, wv); const x = store.add({ ...design, name: `${d.name.slice(0, 48)}（${Core.WEAVES[wv].name}）`, createdAt: Date.now(), updatedAt: Date.now() }); store.flush(d); openD(x.id); toast('已另存成' + Core.WEAVES[wv].name + (lost ? `，邊緣少了 ${lost} 顆` : '')); } };
      const lost = z ? Core.resize(d, D.l, D.r, D.t, D.b).lost : 0; if (lost && !f.sure?.checked) { err(''); $('err').innerHTML = `<label class="ck"><input type="checkbox" name="sure">會切掉 ${lost} 顆已上色的珠子，勾選後再按一次套用</label>`; return false; } go(); }, '套用',
    (f, r) => { weavePics(r); const sz = () => { $('sz').textContent = `${d.w + D.l + D.r} 顆寬 × ${d.h + D.t + D.b} 顆高，約 ${Core.cm({ ...d, w: d.w + D.l + D.r, h: d.h + D.t + D.b, bw: +f.bw.value, bh: +f.bh.value })}`; }; sz(); r.oninput = e => { if (e.target.name !== 'sure') sz(); };
      r.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const k = b.dataset.k, v = +b.dataset.v * st[k], w = d.w + D.l + D.r + (/[lr]/.test(k) ? v : 0), h = d.h + D.t + D.b + (/[tb]/.test(k) ? v : 0); if (w < 2 || w > Core.MAXW || h < 1 || h > Core.MAXH) return; D[k] += v; $('n' + k).textContent = (D[k] > 0 ? '+' : '') + D[k]; $('err').textContent = ''; sz(); }); });
};

/* ---------- 匯出 ---------- */
const blobOf = (c, t, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('圖太大')), t, q));
$('bExp').onclick = () => { drop(); ask(`<h2>匯出</h2><p class="note">圖上會有行列編號、顏色代號和珠子統計。</p><div style="display:grid;gap:10px"><button type="button" class="btn p" id="xPdf">列印用 PDF（A4）</button><button type="button" class="btn" id="xPng">PNG 圖片</button><button type="button" class="btn" id="xJs">備份檔（可再匯入）</button></div><p id="xm" role="status"></p>`, null, '', () => {
  const run = fn => async () => { dlg.querySelectorAll('.btn').forEach(b => b.disabled = true); try { await fn(); dlg.close(); } catch (e) { $('xm').textContent = '匯出失敗，請再試一次。'; dlg.querySelectorAll('.btn').forEach(b => b.disabled = false); } };
  $('xPng').onclick = run(async () => saveFile(fname(d.name, 'png'), await blobOf(Core.png(d, pref.spare, pref.solid), 'image/png')));
  $('xPdf').onclick = run(async () => { const { n, page } = Core.pdfPages(d, pref.spare), J = []; for (let k = 0; k < n; k++) { $('xm').textContent = `正在製作第 ${k + 1} / ${n} 頁`; const c = page(k), b = await blobOf(c, 'image/jpeg', .8); J.push({ bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height }); c.width = 0; await new Promise(r => setTimeout(r)); } await saveFile(fname(d.name, 'pdf'), Core.pdfFile(J)); });
  $('xJs').onclick = run(async () => saveFile(fname(d.name, 'json'), new Blob([JSON.stringify({ app: 'beadtime', v: 1, designs: [Core.toPlain(d)] })], { type: 'application/json' }))); }); };

/* ---------- 設定 ---------- */
$('bSet').onclick = () => ask(`<h2>設定</h2><label class="f"><span>畫面</span><select name="mode">${[['auto', '跟著裝置'], ['light', '淺色'], ['dark', '深色']].map(([k, n]) => `<option value="${k}"${pref.mode === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label class="f"><span>珠子顯示</span><select name="solid"><option value="">實體感（有光澤）</option><option value="1"${pref.solid ? ' selected' : ''}>純色（看圖案較清楚）</option></select></label><label class="ck"><input type="checkbox" name="greet"${pref.greet ? ' checked' : ''}>開啟時顯示小語</label><label class="f"><span>自訂小語（留空就隨機出現）</span><input name="words" maxlength="40" value="${esc(pref.words)}" placeholder="再串一排就睡。"></label>${store.all.size ? '<button type="button" class="btn" id="sAll">下載全部作品的備份</button>' : ''}${user ? `<p class="note">登入帳號：${esc(user.email)}<br>作品存在你自己的 Google 雲端硬碟，只有你看得到。如果在雲端硬碟的設定裡移除 Beadtime，雲端的作品會一起刪除，移除前請先下載備份。</p><button type="button" class="btn d" id="sOut">登出</button>` : ''}`,
  f => { Object.assign(pref, { mode: f.mode.value, solid: !!f.solid.value, greet: f.greet.checked, words: f.words.value.trim() }); savePref(); applyMode(); d ? ui() : renderLib(); }, '儲存', () => {
    if ($('sAll')) $('sAll').onclick = () => saveFile('Beadtime備份.json', new Blob([JSON.stringify({ app: 'beadtime', v: 1, designs: store.list(false).map(Core.toPlain) })], { type: 'application/json' }));
    if ($('sOut')) $('sOut').onclick = () => { if ([...store.all.values()].some(x => x.dirty)) return $('err').textContent = '還有作品沒同步完，同步後再登出。'; dlg.close(); Cloud.signOut(); }; });

/* ---------- 啟動與同步 ---------- */
store.on = hit => { const [k, t] = store.status(); $('st').className = k; $('st').textContent = t; $('st').title = t; if (hit?.length !== undefined) { if (d && !store.all.has(d.id)) { cancel(); d = null; closeD(); toast('這件作品在別台裝置刪除了'); } else if (d && hit.includes(d.id)) { cancel(); d = store.all.get(d.id); if (d.deletedAt) { toast('這件作品在別台裝置刪除了'); closeD(); return; } undo = []; redo = []; sel = flt = null; col = clamp(col, 1, d.palette.length); ui(); if (mk) step(); } if (!d && hit.length) renderLib(); } };
store.onConflict = (id, copy) => { if (d?.id === id) { stroke = null; openD(copy); } else if (!d) renderLib(); toast('兩台裝置都改過這張圖，兩份都幫你留著'); };
async function boot(owner) {
  if (d) closeD(); await store.open(owner); store.purge(); try { navigator.storage?.persist?.(); } catch (e) {}
  if (!window.GOOGLE_CLIENT_ID && !store.all.size && !store.noDisk) sample();
  store.on(); let last; try { last = localStorage.getItem('beadtime-open'); } catch (e) {} const x = store.all.get(last); x && !x.deletedAt ? openD(last) : renderLib();
}
function sample() { const art = ['....a....', '...aba...', '..abcba..', '.abcdcba.', 'abcd.dcba', '.abcdcba.', '..abcba..', '...aba...'], w = 13, h = 34, M = { a: 1, b: 6, c: 9, d: 14 }, cells = new Uint8Array(w * h).fill(8); for (let r = 1; r < 33; r++) [...art[(r - 1) % 8]].forEach((ch, c) => { if (M[ch]) cells[r * w + c + 2] = M[ch]; }); const n = Date.now(); store.add({ name: '範例：菱形手鍊', weave: 'loom', w, h, bw: 1.3, bh: 1.6, palette: Core.DEFAULT_PALETTE.map(p => ({ ...p })), cells, createdAt: n, updatedAt: n, deletedAt: null }); }
applyMode(); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => d ? ui() : renderLib()); new MutationObserver(() => d ? ui() : renderLib()).observe(document.documentElement, { attributeFilter: ['data-theme'] });
if (pref.greet) { const W = ['再串一排就睡。', '手別抖。', '掉的那顆，在沙發底下。']; $('hello').textContent = pref.words || W[Math.floor(Math.random() * W.length)]; const off = () => $('splash').hidden = true; $('splash').onclick = off; setTimeout(off, 1900); } else $('splash').hidden = true;
addEventListener('online', () => { store.on(); store.push(); }); addEventListener('offline', () => store.on());
document.addEventListener('visibilitychange', () => { if (document.hidden && d) store.flush(d); store.push(); });
if (window.GOOGLE_CLIENT_ID) {
  const why = { popup_closed: '', access_denied: '沒有同意授權，所以沒辦法登入。', scope: '請在 Google 的畫面勾選雲端硬碟的權限，作品才能同步。', popup_failed_to_open: '登入視窗被瀏覽器擋住了，請允許彈出式視窗後再試一次。' };
  const msg = e => e.code in why ? why[e.code] : '登入沒有成功，請確認網路後再試一次。';
  const s = document.createElement('script'); s.src = 'cloud.js'; s.onload = () => Cloud.init(window.GOOGLE_CLIENT_ID, async u => { user = u; $('login').hidden = !!u; if (u) { await boot(u.uid); store.connect(Cloud.backend); } else { if (d) closeD(); store.close(); store.all.clear(); renderLib(); } }); document.body.append(s);
  $('gIn').onclick = async () => { $('gMsg').textContent = ''; try { await Cloud.signIn(); } catch (e) { $('gMsg').textContent = msg(e); } };
  $('st').onclick = async () => { if ($('st').className !== 'auth') return toast($('st').title); try { if (await Cloud.signIn() === 'same') store.push(); } catch (e) { const m = msg(e); if (m) toast(m); } };
  setInterval(() => { if (!document.hidden) store.push(); }, 20000);
} else { $('st').onclick = () => toast('試用版的作品只存在這台裝置'); boot('local'); }
if ('serviceWorker' in navigator && !window.claude && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__bt = { store, get d() { return d; }, view }; // 測試用
}
