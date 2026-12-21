/* Beadtime 核心：格子幾何、鏡像、填滿、顏色、繪圖、PDF。不碰介面，方便測試。 */
const Core = (() => {
  const WEAVES = {
    loom:   { name: '織布機編', bw: 1.3, bh: 1.6, note: '上下左右都對齊' },
    peyote: { name: 'Peyote',   bw: 1.3, bh: 1.6, note: '相鄰直排錯開半顆' },
    brick:  { name: '磚編',     bw: 1.6, bh: 1.3, note: '相鄰橫排錯開半顆' },
    fuse:   { name: '拼豆',     bw: 5,   bh: 5,   note: '圓珠，方格對齊' }
  };
  const FINISH = { gloss: '亮面', matte: '霧面', clear: '透明', metal: '金屬', pearl: '珠光' };
  const MAXW = 200, MAXH = 400, MAXCOL = 200;
  const P = (name, hex, fin) => ({ name, hex, fin });
  const DEFAULT_PALETTE = [
    P('朱紅', '#B5262B', 'gloss'), P('酒紅', '#6B1A2A', 'clear'), P('珊瑚', '#DB6B55', 'matte'), P('橘', '#D9691E', 'gloss'),
    P('芥黃', '#D9A21B', 'gloss'), P('金', '#B8892F', 'metal'), P('草綠', '#5E8C31', 'gloss'), P('墨綠', '#1F4D3A', 'matte'),
    P('湖藍', '#1F8A94', 'clear'), P('天藍', '#6FA8CF', 'gloss'), P('鈷藍', '#1F3F9A', 'gloss'), P('深紫', '#4B2A6B', 'clear'),
    P('藕粉', '#DDA6AE', 'pearl'), P('象牙', '#EFE6D0', 'pearl'), P('白', '#F7F7F4', 'gloss'), P('銀', '#A9ABAD', 'metal'),
    P('咖啡', '#5A3422', 'matte'), P('黑', '#17171A', 'gloss')
  ];
  const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const rowLen = (d, r) => d.weave === 'brick' && (r & 1) ? d.w - 1 : d.w;
  const valid = (d, r, c) => r >= 0 && r < d.h && c >= 0 && c < rowLen(d, r);
  /* 珠子左上角（mm） */
  const pos = (d, r, c) => d.weave === 'peyote' ? [c * d.bw, (r + (c & 1 ? .5 : 0)) * d.bh]
    : d.weave === 'brick' ? [(c + (r & 1 ? .5 : 0)) * d.bw, r * d.bh] : [c * d.bw, r * d.bh];
  const size = d => [d.w * d.bw, (d.h + (d.weave === 'peyote' && d.w > 1 ? .5 : 0)) * d.bh];
  function hit(d, x, y) {
    let r, c;
    if (d.weave === 'peyote') { c = Math.floor(x / d.bw); r = Math.floor(y / d.bh - (c & 1 ? .5 : 0)); }
    else { r = Math.floor(y / d.bh); c = Math.floor(x / d.bw - (d.weave === 'brick' && (r & 1) ? .5 : 0)); }
    return valid(d, r, c) ? r * d.w + c : -1;
  }
  const mirror = (d, i) => { const r = Math.floor(i / d.w), c = i % d.w; return r * d.w + rowLen(d, r) - 1 - c; };
  const mirrorExact = d => d.weave !== 'peyote' || d.w % 2 === 1;
  /* 上下鏡像；找不到對應的珠子時回傳 -1 */
  const mirrorV = (d, i) => { const r = Math.floor(i / d.w), c = i % d.w, q = d.h - 1 - r - (d.weave === 'peyote' && (c & 1) ? 1 : 0); return valid(d, q, c) ? q * d.w + c : -1; };
  const mirrorVExact = d => d.weave !== 'brick' || d.h % 2 === 1;
  /* 浮動圖塊：beads = [[列, 行, 色]]，翻轉後仍落在該編法的格子上 */
  function flip(d, beads, dir) {
    if (!beads.length) return beads; const R = beads.map(b => b[0]), C = beads.map(b => b[1]), mm = a => a.reduce((m, v) => [Math.min(m[0], v), Math.max(m[1], v)], [1e9, -1e9]), [r0, r1] = mm(R), [c0, c1] = mm(C), odd = v => ((v % 2) + 2) % 2;
    if (dir === 'h') { let S = c0 + c1; if (d.weave === 'peyote' && odd(S)) S++; return beads.map(([r, c, v]) => [r, S - c - (d.weave === 'brick' && odd(r) ? 1 : 0), v]); }
    if (dir === 'v') { let S = r0 + r1; if (d.weave === 'brick' && odd(S)) S++; return beads.map(([r, c, v]) => [S - r - (d.weave === 'peyote' && odd(c) ? 1 : 0), c, v]); }
    return beads.map(([r, c, v]) => [r0 + c - c0, c0 + r1 - r, v]);
  }
  /* 把選取範圍重複 n 次；畫布不夠大就加大 */
  function repeat(d, s, dir, n, gap) {
    const down = dir === 'down', uh = s.h + (down ? gap : 0), uw = s.w + (down ? 0 : gap);
    const h = Math.max(d.h, down ? s.r + n * uh - gap : 0), w = Math.max(d.w, down ? 0 : s.c + n * uw - gap); if (w > MAXW || h > MAXH) return null;
    const z = resize(d, 0, w - d.w, 0, h - d.h), nd = { ...d, w, h };
    for (let k = 1; k < n; k++) for (let r = s.r; r < s.r + s.h; r++) for (let c = s.c; c < s.c + s.w; c++) { const a = r + (down ? k * uh : 0), b = c + (down ? 0 : k * uw); if (valid(nd, a, b)) z.cells[a * w + b] = valid(d, r, c) ? d.cells[r * d.w + c] : 0; }
    return { w, h, cells: z.cells };
  }
  /* 逐排製作。Peyote 一次只串高的或低的那半排 */
  const stepCount = d => d.weave === 'peyote' ? d.h * 2 : d.h;
  const stepOf = (d, r, c) => d.weave === 'peyote' ? r * 2 + (c & 1) : r;
  function runs(d, k, back) {
    const pey = d.weave === 'peyote', r = pey ? k >> 1 : k, L = [];
    for (let c = pey ? k & 1 : 0; c < rowLen(d, r); c += pey ? 2 : 1) L.push(d.cells[r * d.w + c]); if (back) L.reverse();
    const out = []; for (const v of L) { const q = out[out.length - 1]; q && q.v === v ? q.n++ : out.push({ v, n: 1 }); } return out;
  }
  function neighbours(d, r, c) {
    let n;
    if (d.weave === 'peyote') { const a = c & 1 ? 0 : -1; n = [[r - 1, c], [r + 1, c], [r + a, c - 1], [r + a + 1, c - 1], [r + a, c + 1], [r + a + 1, c + 1]]; }
    else if (d.weave === 'brick') { const a = r & 1 ? 0 : -1; n = [[r, c - 1], [r, c + 1], [r - 1, c + a], [r - 1, c + a + 1], [r + 1, c + a], [r + 1, c + a + 1]]; }
    else n = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
    return n.filter(([a, b]) => valid(d, a, b));
  }
  function flood(d, start) {
    const t = d.cells[start], seen = new Uint8Array(d.cells.length), out = [start], w = d.w; seen[start] = 1;
    for (let k = 0; k < out.length; k++) {
      const i = out[k];
      for (const [r, c] of neighbours(d, Math.floor(i / w), i % w)) { const j = r * w + c; if (!seen[j] && d.cells[j] === t) { seen[j] = 1; out.push(j); } }
    }
    return out;
  }
  function counts(d) {
    const n = new Array(d.palette.length + 1).fill(0);
    for (let r = 0; r < d.h; r++) for (let c = 0, L = rowLen(d, r); c < L; c++) n[d.cells[r * d.w + c]]++;
    return n;
  }
  /* 回傳新的 {w,h,cells,lost} */
  function resize(d, l, r, t, b) {
    const w = d.w + l + r, h = d.h + t + b, cells = new Uint8Array(w * h); let lost = 0;
    const nd = { ...d, w, h };
    for (let y = 0; y < d.h; y++) for (let x = 0; x < rowLen(d, y); x++) {
      const v = d.cells[y * d.w + x]; if (!v) continue;
      if (valid(nd, y + t, x + l)) cells[(y + t) * w + x + l] = v; else lost++;
    }
    return { w, h, cells, lost };
  }
  function convert(d, weave) {
    const W = WEAVES[weave], n = { ...d, weave, bw: W.bw, bh: W.bh, cells: d.cells.slice(), palette: d.palette.map(p => ({ ...p })) };
    let lost = 0;
    for (let r = 0; r < n.h; r++) for (let c = rowLen(n, r); c < n.w; c++) { if (n.cells[r * n.w + c]) lost++; n.cells[r * n.w + c] = 0; }
    return { design: n, lost };
  }
  const code = i => i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + i % 26) + Math.floor(i / 26);
  /* 編碼：雲端與備份檔用 */
  function pack(u8) { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
  function unpack(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function toPlain(d) {
    return { name: d.name, weave: d.weave, w: d.w, h: d.h, bw: d.bw, bh: d.bh, palette: d.palette.map(p => ({ name: p.name, hex: p.hex, fin: p.fin, sku: p.sku || '' })), prog: d.prog || 0,
      data: pack(d.cells), createdAt: d.createdAt, updatedAt: d.updatedAt, deletedAt: d.deletedAt || null };
  }
  /* 匯入的資料一律檢查，不合格就丟出錯誤 */
  function fromPlain(o) {
    const int = (v, a, b) => { if (!Number.isInteger(v) || v < a || v > b) throw Error('檔案內容不正確'); return v; };
    const num = v => { if (typeof v !== 'number' || !(v >= .3 && v <= 30)) throw Error('檔案內容不正確'); return v; };
    if (!o || !Object.hasOwn(WEAVES, o.weave)) throw Error('檔案內容不正確');
    const w = int(o.w, 2, MAXW), h = int(o.h, 1, MAXH), cells = unpack(String(o.data));
    if (cells.length !== w * h || !Array.isArray(o.palette) || !o.palette.length || o.palette.length > MAXCOL) throw Error('檔案內容不正確');
    const palette = o.palette.map(p => { if (!/^#[0-9a-f]{6}$/i.test(p.hex)) throw Error('檔案內容不正確');
      return { name: String(p.name || '').slice(0, 30), hex: p.hex.toUpperCase(), fin: Object.hasOwn(FINISH, p.fin) ? p.fin : 'gloss', sku: String(p.sku || '').slice(0, 20) }; });
    for (const v of cells) if (v > palette.length) throw Error('檔案內容不正確');
    const now = Date.now();
    return { name: String(o.name || '未命名').slice(0, 60), weave: o.weave, w, h, bw: num(o.bw), bh: num(o.bh), palette, cells, prog: Math.max(0, Math.min(MAXH * 2, Math.floor(+o.prog) || 0)),
      createdAt: +o.createdAt || now, updatedAt: +o.updatedAt || now, deletedAt: +o.deletedAt || null };
  }
  /* 顏色 */
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const hex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const gam = v => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);
  const lum = h => { const [r, g, b] = rgb(h).map(lin); return .2126 * r + .7152 * g + .0722 * b; };
  const mix = (h, t, k) => hex(rgb(h).map((v, i) => v + (t[i] - v) * k));
  /* 用白紙校正：白紙反射率約 0.88 */
  const calibrate = (white, bead) => hex(bead.map((v, i) => gam(Math.min(1, lin(v) / Math.max(lin(white[i]), .001) * .88))));

  const label = p => `${p.name}・${FINISH[p.fin]}${p.sku ? '・' + p.sku : ''}`;
  /* 照片轉圖用的 Oklab，距離比較接近肉眼 */
  function lab(r, g, b) { r = lin(r); g = lin(g); b = lin(b); const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; }
  function unlab([L, A, B]) { const l = (L + .3963377774 * A + .2158037573 * B) ** 3, m = (L - .1055613458 * A - .0638541728 * B) ** 3, s = (L - .0894841775 * A - 1.291485548 * B) ** 3;
    return hex([4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(v => gam(Math.max(0, Math.min(1, v))))); }
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const nearest = (p, L) => { let k = 0, m = 1e9; for (let i = 0; i < L.length; i++) { const q = dist(p, L[i]); if (q < m) { m = q; k = i; } } return k; };
  /* px：已縮成 (w*4+2) × (h*4+2) 的 RGBA。回傳 {palette, cells} */
  function fromPhoto(shape, px, n, own) {
    const d = { ...shape }, { w, h } = d, W = w * 4 + 2, cells = new Uint8Array(w * h), id = [], pts = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < rowLen(d, r); c++) { const x0 = c * 4 + (d.weave === 'brick' && r & 1 ? 2 : 0), y0 = r * 4 + (d.weave === 'peyote' && c & 1 ? 2 : 0), s = [0, 0, 0]; let al = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const i = ((y0 + y) * W + x0 + x) * 4, a = px[i + 3] / 255; al += a; for (let k = 0; k < 3; k++) s[k] += px[i + k] * a; }
      if (al < 8) continue; id.push(r * w + c); pts.push(lab(s[0] / al, s[1] / al, s[2] / al)); }
    const base = DEFAULT_PALETTE.map(p => lab(...rgb(p.hex))); let cen, palette;
    if (!pts.length) return { palette: DEFAULT_PALETTE.map(p => ({ ...p })), cells };
    if (own) { const cnt = base.map(() => 0); pts.forEach(p => cnt[nearest(p, base)]++); const use = cnt.map((v, i) => [v, i]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]); cen = use.map(i => base[i]); palette = use.map(i => ({ ...DEFAULT_PALETTE[i] })); }
    else {
      const S = pts.length > 6000 ? pts.filter((_, i) => i % Math.ceil(pts.length / 6000) === 0) : pts, m = [0, 1, 2].map(k => S.reduce((a, p) => a + p[k], 0) / S.length); cen = [S[nearest(m, S)].slice()]; const far = S.map(p => dist(p, cen[0]));
      while (cen.length < n) { let k = 0; far.forEach((v, i) => { if (v > far[k]) k = i; }); if (far[k] < 4e-4) break; cen.push(S[k].slice()); S.forEach((p, i) => far[i] = Math.min(far[i], dist(p, S[k]))); }
      for (let t = 0; t < 14; t++) { const a = cen.map(() => [0, 0, 0, 0]); for (const p of S) { const q = a[nearest(p, cen)]; q[0] += p[0]; q[1] += p[1]; q[2] += p[2]; q[3]++; } cen = cen.map((c, i) => a[i][3] ? a[i].slice(0, 3).map(v => v / a[i][3]) : c); }
      const seen = {}; palette = cen.map(c => { const b = DEFAULT_PALETTE[nearest(c, base)].name; seen[b] = (seen[b] || 0) + 1; return { name: '近' + b + (seen[b] > 1 ? ' ' + seen[b] : ''), hex: unlab(c), fin: 'matte' }; });
    }
    pts.forEach((p, i) => cells[id[i]] = nearest(p, cen) + 1); return { palette, cells };
  }

  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  /* 一顆珠子。實體感：中央保留原色，只在邊緣與反光處變化 */
  function bead(g, x, y, w, h, col, round, solid) {
    const gap = Math.min(w, h) * .05, s = Math.min(w, h);
    const shape = () => { if (round) { g.beginPath(); g.arc(x + w / 2, y + h / 2, s / 2 - gap, 0, 7); } else rr(g, x + gap, y + gap, w - 2 * gap, h - 2 * gap, s * .2); };
    g.save(); shape(); g.fillStyle = col.hex; g.fill();
    if (!solid && s >= 6) {
      g.clip(); const f = col.fin, H = (stops) => { const q = g.createLinearGradient(x, y, x + w, y); stops.forEach(([p, c]) => q.addColorStop(p, c)); g.fillStyle = q; g.fillRect(x, y, w, h); };
      if (f === 'matte') H([[0, 'rgba(0,0,0,.08)'], [.2, 'rgba(0,0,0,0)'], [.8, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.12)']]);
      if (f === 'gloss') H([[0, 'rgba(0,0,0,.12)'], [.2, 'rgba(0,0,0,0)'], [.75, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.22)']]);
      if (f === 'clear') H([[0, 'rgba(0,0,0,.25)'], [.3, 'rgba(0,0,0,0)'], [.6, 'rgba(255,255,255,.1)'], [.85, 'rgba(255,255,255,.22)'], [1, 'rgba(0,0,0,.18)']]);
      if (f === 'metal') H([[0, 'rgba(0,0,0,.35)'], [.24, 'rgba(255,255,255,.5)'], [.42, 'rgba(255,255,255,0)'], [.72, 'rgba(0,0,0,0)'], [.9, 'rgba(0,0,0,.3)'], [1, 'rgba(255,255,255,.15)']]);
      if (f === 'pearl') H([[0, 'rgba(120,90,130,.16)'], [.3, 'rgba(255,255,255,.4)'], [.5, 'rgba(255,255,255,0)'], [.75, 'rgba(120,190,200,.14)'], [1, 'rgba(90,70,110,.18)']]);
      if (f !== 'matte') { g.fillStyle = `rgba(255,255,255,${{ gloss: .5, clear: .4, metal: .55, pearl: .4 }[f]})`; rr(g, x + w * .2, y + h * .16, w * .13, h * .42, w * .07); g.fill(); }
    }
    if (round) { g.beginPath(); g.arc(x + w / 2, y + h / 2, s * .16, 0, 7); g.fillStyle = 'rgba(0,0,0,.28)'; g.fill(); }
    g.restore();
  }
  const sprites = new Map();
  function sprite(col, w, h, round, solid) {
    const k = col.hex + col.fin + w + 'x' + h + round + solid; let s = sprites.get(k);
    if (!s) { if (sprites.size > 600) sprites.clear(); s = document.createElement('canvas'); s.width = w; s.height = h; bead(s.getContext('2d'), 0, 0, w, h, col, round, solid); sprites.set(k, s); }
    return s;
  }
  /* 畫一塊範圍。s = 每 mm 幾像素，(ox,oy) = 原點 */
  function draw(g, d, s, ox, oy, o = {}) {
    const [r0, r1, c0, c1] = o.range || [0, d.h, 0, d.w], round = d.weave === 'fuse', E = { hex: o.empty || '#C2C2C0', fin: 'matte' };
    const small = Math.min(d.bw, d.bh) * s < 5;
    for (let r = r0; r < r1; r++) for (let c = c0, L = Math.min(c1, rowLen(d, r)); c < L; c++) {
      const v = d.cells[r * d.w + c], [px, py] = pos(d, r, c), col = v ? d.palette[v - 1] : E;
      const x = Math.round(ox + px * s), y = Math.round(oy + py * s), w = Math.max(1, Math.round(ox + (px + d.bw) * s) - x), h = Math.max(1, Math.round(oy + (py + d.bh) * s) - y);
      if (small) { g.fillStyle = col.hex; g.fillRect(x, y, w, h); }
      else g.drawImage(sprite(col, w, h, round, !v || !!o.solid), x, y);
      if (o.codes && v) { g.fillStyle = lum(col.hex) > .28 ? '#000' : '#fff'; g.font = `600 ${Math.round(Math.min(w, h) * .5)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        if (round) { g.lineWidth = 3; g.strokeStyle = lum(col.hex) > .28 ? '#fff' : '#000'; g.strokeText(code(v - 1), x + w / 2, y + h / 2); }
        g.fillText(code(v - 1), x + w / 2, y + h / 2 + 1); }
    }
  }
  /* 行列編號 */
  function rulers(g, d, s, ox, oy, range, step, font) {
    const [r0, r1, c0, c1] = range; g.fillStyle = '#444'; g.font = `${font}px sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'bottom'; const top = oy + r0 * d.bh * s - font * .4;
    for (let c = c0; c < c1; c++) if ((c + 1) % step === 0 || c === 0) g.fillText(c + 1, ox + (c + .5) * d.bw * s, top);
    g.textAlign = 'right'; g.textBaseline = 'middle'; const left = ox + c0 * d.bw * s - font * .5;
    for (let r = r0; r < r1; r++) if ((r + 1) % step === 0 || r === 0) g.fillText(r + 1, left, oy + (r + .5) * d.bh * s);
  }
  const legend = (d, spare) => counts(d).slice(1).map((n, i) => ({ i, n, buy: Math.ceil(n * (1 + spare / 100) - 1e-9), ...d.palette[i] })).filter(x => x.n);
  const cm = d => size(d).map(v => (v / 10).toFixed(1)).join(' × ') + ' 公分';
  const info = d => `${WEAVES[d.weave].name}・${d.w} × ${d.h} 顆・約 ${cm(d)}`;
  function drawLegend(g, d, spare, x, y, W, u) {
    const L = legend(d, spare), cols = W > u * 40 ? 3 : 2, cw = W / cols;
    g.fillStyle = '#222'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = `600 ${u * 1.1}px sans-serif`;
    g.fillText(`珠子統計　共 ${L.reduce((a, b) => a + b.n, 0)} 顆` + (spare ? `（含備用 ${spare}%：${L.reduce((a, b) => a + b.buy, 0)} 顆）` : ''), x, y + u);
    L.forEach((p, k) => { const px = x + (k % cols) * cw, py = y + u * 2.6 + Math.floor(k / cols) * u * 2;
      g.fillStyle = p.hex; rr(g, px, py, u * 1.7, u * 1.5, u * .2); g.fill(); g.strokeStyle = '#999'; g.lineWidth = 1; g.stroke();
      g.fillStyle = lum(p.hex) > .28 ? '#000' : '#fff'; g.font = `600 ${u * .85}px sans-serif`; g.textAlign = 'center'; g.fillText(code(p.i), px + u * .85, py + u * .8);
      g.fillStyle = '#222'; g.font = `${u}px sans-serif`; g.textAlign = 'left'; g.fillText(`${spare ? p.buy : p.n} 顆　${label(p)}`, px + u * 2.2, py + u * .8, cw - u * 2.6); });
    return u * 2.6 + Math.ceil(L.length / cols) * u * 2;
  }
  const legendH = (d, spare, W, u) => u * 2.6 + Math.ceil(legend(d, spare).length / (W > u * 40 ? 3 : 2)) * u * 2;
  function png(d, spare, solid) {
    const [mw, mh] = size(d), mn = Math.min(d.bw, d.bh); let s = 30 / mn;
    s = Math.min(s, Math.sqrt(13e6 / (mw * mh)), 7800 / mh, 7800 / mw); if (mw * s < 640) s = Math.min(640 / mw, 60 / mn);
    const m = 60, W = Math.max(700, Math.ceil(mw * s) + m * 2), u = 18, H0 = 90, H = Math.ceil(H0 + 40 + mh * s + 40 + legendH(d, spare, W - 2 * m, u) + 30);
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#222'; g.font = '600 30px sans-serif'; g.textBaseline = 'middle'; g.fillText(d.name, m, 36, W - 2 * m); g.font = '18px sans-serif'; g.fillText(info(d), m, 72, W - 2 * m);
    const ox = (W - mw * s) / 2, oy = H0 + 40, R = [0, d.h, 0, d.w];
    draw(g, d, s, ox, oy, { solid, empty: '#E9E9E7', codes: mn * s >= 14 }); rulers(g, d, s, ox, oy, R, 5, 14);
    drawLegend(g, d, spare, m, oy + mh * s + 36, W - 2 * m, u); return c;
  }
  /* A4 PDF：每頁先畫成圖片，中文才不會缺字 */
  function pdfPages(d, spare) {
    const D = 150 / 25.4, PW = Math.round(210 * D), PH = Math.round(297 * D), M = 14 * D, top = 34 * D, u = 3.6 * D;
    const uw = PW - 2 * M - 6 * D, uh = PH - top - 14 * D, [mw, mh] = size(d), mn = Math.min(d.bw, d.bh);
    let s = Math.min(uw / mw, uh / mh, 8 * D / mn), pc = d.w, pr = d.h;
    if (s * mn < 3.2 * D) { s = 4 * D / mn; pc = Math.max(1, Math.floor(uw / (d.bw * s) - (d.weave === 'brick' ? .5 : 0))); pr = Math.max(1, Math.floor(uh / (d.bh * s) - (d.weave === 'peyote' ? .5 : 0))); if (d.w <= pc + 0) pc = d.w; if (d.h <= pr) pr = d.h; pc = pc >= d.w ? d.w : Math.max(5, Math.floor(pc / 5) * 5); pr = pr >= d.h ? d.h : Math.max(5, Math.floor(pr / 5) * 5); }
    const tiles = []; for (let r = 0; r < d.h; r += pr) for (let c = 0; c < d.w; c += pc) tiles.push([r, Math.min(d.h, r + pr), c, Math.min(d.w, c + pc)]);
    const last = tiles[tiles.length - 1], lh = legendH(d, spare, PW - 2 * M, u), fits = top + (last[1] - last[0] + .5) * d.bh * s + 6 * D + lh < PH - 10 * D, n = tiles.length + (fits ? 0 : 1);
    const page = k => { const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
      g.fillStyle = '#222'; g.textBaseline = 'middle'; g.font = `600 ${5 * D}px sans-serif`; g.fillText(d.name, M, 14 * D, PW - 2 * M - 30 * D); g.textAlign = 'right'; g.font = `${3.4 * D}px sans-serif`; g.fillText(`${k + 1} / ${n}`, PW - M, 14 * D); g.textAlign = 'left';
      const T = tiles[k]; g.fillText(info(d) + (T && tiles.length > 1 ? `　本頁：第 ${T[0] + 1}–${T[1]} 列、第 ${T[2] + 1}–${T[3]} 行` : ''), M, 21 * D, PW - 2 * M);
      let y = 26 * D;
      if (T) { const ox = M + 6 * D - T[2] * d.bw * s, oy = top - T[0] * d.bh * s; draw(g, d, s, ox, oy, { range: T, solid: true, empty: '#EFEFED', codes: true }); rulers(g, d, s, ox, oy, T, 5, 2.8 * D); y = top + (T[1] - T[0] + .5) * d.bh * s + 6 * D; }
      if (k === n - 1) drawLegend(g, d, spare, M, y, PW - 2 * M, u);
      return c; };
    return { n, page };
  }
  function pdfFile(jpegs) { /* jpegs: [{bytes,w,h}] */
    const enc = new TextEncoder(), parts = [], off = []; let len = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, f) => { off[n] = len; put(n + ' 0 obj\n'); f(); put('\nendobj\n'); };
    put('%PDF-1.4\n'); const N = jpegs.length;
    obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'));
    obj(2, () => put(`<</Type/Pages/Count ${N}/Kids[${jpegs.map((_, i) => 3 + i * 3 + ' 0 R').join(' ')}]>>`));
    jpegs.forEach((j, i) => { const a = 3 + i * 3, cs = 'q 595.28 0 0 841.89 0 0 cm /I Do Q';
      obj(a, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${a + 2} 0 R>>>>/Contents ${a + 1} 0 R>>`));
      obj(a + 1, () => put(`<</Length ${cs.length}>>stream\n${cs}\nendstream`));
      obj(a + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${j.w}/Height ${j.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.bytes.length}>>stream\n`); put(j.bytes); put('\nendstream'); }); });
    const x = len, T = 3 + N * 3; put(`xref\n0 ${T}\n0000000000 65535 f \n`); for (let i = 1; i < T; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n');
    put(`trailer\n<</Size ${T}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`); return new Blob(parts, { type: 'application/pdf' });
  }
  return { WEAVES, FINISH, MAXW, MAXH, MAXCOL, DEFAULT_PALETTE, uid, rowLen, valid, pos, size, hit, mirror, mirrorExact, mirrorV, mirrorVExact, flip, repeat, stepCount, stepOf, runs, label, fromPhoto, neighbours, flood, counts, resize, convert, code, pack, unpack, toPlain, fromPlain, rgb, hex, lum, mix, calibrate, bead, draw, rulers, legend, cm, info, png, pdfPages, pdfFile };
})();
if (typeof module !== 'undefined') module.exports = Core;
