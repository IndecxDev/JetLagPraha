'use strict';
/* ---------- Výchozí pravidla: tady jde hra změnit i bez nastavení v aplikaci ---------- */
const DEF = {
  zone: 400,                       // poloměr skrýšové zóny (m)
  gap: 60,                         // nejdelší povolený interval spojů u skrýše během hrací doby (min)
  start: '09:00', end: '21:00',    // hrací doba každého dne
  day: 'v',                        // kdy se hraje: v = víkend, p = pracovní dny, a = obojí
  buf: true,                       // počítat s tím, že se schovávač v zóně pohybuje
  radar: [500, 1000, 2000, 4000],  // m
  teplo: [2000, 5000, 10000],      // m vzdušnou čarou
  near: 800,                       // dosah otázky Nejbližší ze čtyř (m)
  shoda: ['obvod', 'cast', 'metro', 'linka', 'prvni', 'pismena', 'most', 'nemocnice', 'kino', 'knihovna', 'vez', 'ulice'],
  okoli: ['sousede', 'pocet', 'druhy', 'spolecna', 'blizka'],
  rew: { shoda: ['2/1', '4/2'], radar: ['2/1', '4/2'], teplo: ['3/1', '5/2'], okoli: ['2/1', '4/2'], blizka: ['4/2', '5/3'], fotoA: ['2/1', ''], fotoB: ['3/1', ''] }
};
const CATS = { shoda: 'Shoda', radar: 'Radar', teplo: 'Teploměr', okoli: 'Okolí', foto: 'Fotky' };
const KIND = { // název, 4. pád, barva
  obvod: ['Správní obvod'], cast: ['Městská část'], linka: ['Linka'], prvni: ['První písmeno zastávky'], pismena: ['Počet písmen zastávky'], ulice: ['Ulice'],
  sousede: ['Sousední zastávky'], pocet: ['Počet linek'], druhy: ['Druhy dopravy'], spolecna: ['Společná linka'], blizka: ['Nejbližší ze čtyř'],
  metro: ['Stanice metra', 'stanici metra', '#17161c', 'M'], most: ['Most přes Vltavu', 'most', '#1268d6', '='], nemocnice: ['Nemocnice', 'nemocnici', '#0b7a53', '+'],
  kino: ['Kino', 'kino', '#7a2fb5', 'K'], knihovna: ['Knihovna', 'knihovnu', '#a85a00', 'B'], muzeum: ['Muzeum', 'muzeum', '#b0126f', 'U'], vez: ['Věž', 'věž', '#4b5a00', 'V']
};
const FOTO = { A: ['Strom', 'Obloha', 'Selfie', 'Ulička v obchodě', 'Kanálový poklop'], B: ['Budova od zastávky', 'Nejvyšší stavba', 'Nejširší ulice', 'Park', 'Dvě budovy', 'Interiér podniku', 'Nejbližší schody'] };
const TABS = { ask: 'Ptám se', reply: 'Odpovídám', log: 'Průběh', lay: 'Vrstvy', set: 'Pravidla' };
const PLACES = ['kino', 'nemocnice', 'knihovna', 'muzeum', 'vez', 'most'];
const DAYS = { v: ['Víkend', [1, 2]], p: ['Pracovní dny', [0]], a: ['Víkend i pracovní dny', [0, 1, 2]] };
const MC = { A: '#00a562', B: '#d99b00', C: '#cf003d' };

const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const clone = o => JSON.parse(JSON.stringify(o));
const pl = (n, a, b, c) => n === 1 ? a : n > 1 && n < 5 ? b : c;
const stopsW = n => n + ' ' + pl(n, 'zastávka', 'zastávky', 'zastávek');
const dist = m => m < 1000 ? Math.round(m) + ' m' : String(+(m / 1000).toFixed(m < 10000 ? 2 : 1)).replace('.', ',') + ' km';
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const first = s => (s.match(/\p{L}/u) || [''])[0].toUpperCase();
const letters = s => (s.match(/\p{L}/gu) || []).length;

/* ---------- Stav ---------- */
const KEY = 'schovka-praha-1';
const fresh = () => ({ v: 1, m: 3, hist: [], cfg: clone(DEF), off: {}, add: [], out: {}, pend: null, th: null, my: null, lay: { stops: 1, metro: 1 } });
let S = fresh(), D, map, tab = 'ask', cat = 'radar', pick = { shoda: 'obvod', radar: 0, teplo: 0, okoli: 'sousede', foto: 'Strom', linka: '' }, inbox = null, stopIx = {};
function load(o) { const f = fresh(); if (o && o.v === 1) { S = { ...f, ...o, cfg: { ...f.cfg, ...o.cfg, rew: { ...f.cfg.rew, ...(o.cfg || {}).rew } } }; if ((o.m || 1) < 2) { for (const [k, x] of [['shoda', 'prvni']]) if (!S.cfg[k].includes(x)) S.cfg[k] = [...S.cfg[k], x]; } if ((o.m || 1) < 3) { if (!S.cfg.shoda.includes('vez')) S.cfg.shoda = [...S.cfg.shoda, 'vez']; if (S.cfg.rew.fotoB[0] === '4/2') S.cfg.rew.fotoB = ['3/1', '']; S.m = 3; } } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
let sayT; function say(t) { $('say').textContent = t; clearTimeout(sayT); sayT = setTimeout(() => $('say').textContent = '', 3200); }

/* ---------- Geometrie v metrech: příčný Mercator na elipsoidu WGS84 se středem v Praze, zkreslení pod 0,001 % ---------- */
const LA0 = 50.08, LO0 = 14.45, RD = Math.PI / 180, EA = 6378137, E2 = .00669437999014, EP = E2 / (1 - E2);
const mer = f => EA * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * f - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * f) + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * f) - 35 * E2 ** 3 / 3072 * Math.sin(6 * f)), M0 = mer(LA0 * RD);
const xy = p => { const f = p[0] * RD, s = Math.sin(f), c = Math.cos(f), T = (s / c) ** 2, C = EP * c * c, A = (p[1] - LO0) * RD * c, n = EA / Math.sqrt(1 - E2 * s * s);
  return [n * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP) * A ** 5 / 120), mer(f) - M0 + n * s / c * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24)]; };
const ll = q => { let f = LA0 * RD + q[1] / 6.37e6; for (let i = 0; i < 3; i++) { const s = Math.sin(f); f += (q[1] + M0 - mer(f)) * (1 - E2 * s * s) ** 1.5 / EA / (1 - E2); }
  const s = Math.sin(f), c = Math.cos(f), T = (s / c) ** 2, C = EP * c * c, n = EA / Math.sqrt(1 - E2 * s * s), r = EA * (1 - E2) / (1 - E2 * s * s) ** 1.5, d = q[0] / n;
  return [(f - n * s / c / r * (d * d / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * EP) * d ** 4 / 24)) / RD, LO0 + (d - (1 + 2 * T + C) * d ** 3 / 6 + (5 - 2 * C + 28 * T) * d ** 5 / 120) / c / RD]; };
const lls = r => r.flatMap((a, i) => { const b = r[(i + 1) % r.length], n = Math.ceil(d2(a, b) / 2000) || 1; return Array.from({ length: n }, (_, k) => ll([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])); }); // dlouhé hrany po 2 km, aby na mapě seděly
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), far = (p, q) => d2(xy(p), xy(q));
const BOX = [[-6e4, -6e4], [6e4, -6e4], [6e4, 6e4], [-6e4, 6e4]];
const circle = (c, r) => Array.from({ length: 360 }, (_, i) => [c[0] + r * Math.cos(i * RD), c[1] + r * Math.sin(i * RD)]);
function closer(poly, a, b) { // část konvexního mnohoúhelníku, která je blíž k a než k b
  const nx = b[0] - a[0], ny = b[1] - a[1], c = (nx * (a[0] + b[0]) + ny * (a[1] + b[1])) / 2, f = p => nx * p[0] + ny * p[1] - c, out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], u = f(p), v = f(q);
    if (u <= 0) out.push(p);
    if (u < 0 && v > 0 || u > 0 && v < 0) { const t = u / (u - v); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
  }); return out;
}
const cell = (start, a, all) => all.reduce((p, b) => p.length && (b[0] !== a[0] || b[1] !== a[1]) ? closer(p, a, b) : p, start);
function inside(p, rings) {
  let k = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
  return k;
}
function edge(p, rings) {
  let m = Infinity; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const x = r[j][0], y = r[j][1], dx = r[i][0] - x, dy = r[i][1] - y, t = Math.max(0, Math.min(1, ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy || 1)));
    const h = (p[0] - x - t * dx) ** 2 + (p[1] - y - t * dy) ** 2; if (h < m) m = h;
  } return Math.sqrt(m);
}

/* ---------- Místa ---------- */
let AREA = {};
function places(k, all) {
  const base = k === 'metro' ? D.metro.map(m => [m[0], m[1], m[2], 1]) : D.poi[k] || [];
  const v = base.concat(S.add.filter(a => a[0] === k).map(a => [a[1], a[2], a[3], 1, 1]))
    .map(p => ({ n: p[0], p: [p[1], p[2]], own: !!p[4], on: (S.off[k + '|' + p[0]] ?? !p[3]) ? false : true }));
  return all ? v : v.filter(p => p.on);
}
const nearest = (list, p) => list.reduce((b, x) => { const d = far(p, x.p); return !b || d < b.d ? { ...x, d } : b; }, null);
function areaOf(k, p) { const q = xy(p); for (const n in AREA[k]) if (inside(q, AREA[k][n])) return n; return null; }
const nearStop = p => nearest(D.stops.map(s => s.o), p);
const poiHash = () => { let h = 7; for (const c of JSON.stringify([D.v, Object.entries(S.off).sort(), S.add, S.cfg.zone, S.cfg.gap, S.cfg.day, S.cfg.start, S.cfg.end, S.cfg.near])) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36); };

// Vlastnosti zastávky pro kategorii Okolí
const TYP = ['metro', 'vlak', 'tramvaj', 'autobus', 'přívoz nebo lanovka'];
const typs = o => TYP.filter((t, i) => o.lines.some(l => i === (/^[ABC]$/.test(l) ? 0 : /^[SR]\d/.test(l) ? 1 : /^\d+$/.test(l) && +l < 50 ? 2 : /^(P\d+|LD)$/.test(l) ? 4 : 3))).join(', ');
let nnKey = '', nnMap = new Map();
function neigh(o) { // počet dalších povolených zastávek v zóně, 3 = tři a víc
  const k = [S.cfg.zone, S.cfg.gap, S.cfg.day, S.cfg.start, S.cfg.end].join(); if (k !== nnKey) { nnKey = k; nnMap = new Map(); }
  if (!nnMap.has(o.n)) nnMap.set(o.n, Math.min(3, D.stops.filter(s => s.o !== o && canHide(s.o) && d2(s.o.q, o.q) <= S.cfg.zone).length)); return nnMap.get(o.n);
}
const VAL = { sousede: neigh, pocet: o => Math.min(6, o.lines.length), druhy: typs };
const valT = (k, v) => k === 'sousede' ? (v === 3 ? '3 nebo víc' : String(v)) : k === 'pocet' ? (v === 6 ? '6 nebo víc' : String(v)) : v;
const stopIs = (o, q) => q.k === 'spolecna' ? !!stopIx[q.ref] && o.lines.some(l => stopIx[q.ref].lines.includes(l)) : VAL[q.k](o) === q.ref;
const named = q => q.c === 'chap' || q.k === 'blizka'; // odpovědí je jméno místa
const optsOf = q => q.k === 'blizka' ? q.t.map(n => stopIx[n]).filter(Boolean) : places(q.k, true).filter(x => q.t.includes(x.n));

/* ---------- Otázky ---------- */
const isPlace = k => k === 'metro' || PLACES.includes(k);
function makeQ(c, key, p) { // sestaví otázku pro polohu hledačů
  const r5 = a => [+a[0].toFixed(6), +a[1].toFixed(6)]; p = r5(p);
  if (c === 'radar') return { c, r: key, p };
  if (c === 'teplo') return S.th ? { c, d: S.th.d, a: S.th.p, b: p } : null;
  if (c === 'foto') return { c, k: key };
  if (c === 'okoli') {
    if (key === 'blizka') return { c, k: key, p, r: S.cfg.near, t: D.stops.filter(s => canHide(s.o)).map(s => ({ n: s.o.n, d: far(s.o.p, p) })).filter(x => x.d <= S.cfg.near).sort((a, b) => a.d - b.d).slice(0, 4).map(x => x.n) };
    const o = nearStop(p); return { c, k: key, p, s: o.n, ref: key === 'spolecna' ? o.n : VAL[key](stopIx[o.n]) };
  }
  const q = { c, k: key, p };
  if (key === 'obvod' || key === 'cast') q.ref = areaOf(key, p);
  else if (key === 'pismena') { const s = nearStop(p); q.ref = letters(s.n); q.s = s.n; }
  else if (key === 'prvni') { const s = nearStop(p); q.ref = first(s.n); q.s = s.n; }
  else if (key === 'linka') q.ref = pick.linka;
  else if (isPlace(key)) q.ref = (nearest(places(key), p) || {}).n;
  return q;
}
function qText(q) {
  if (q.c === 'radar') return `Radar ${dist(q.r)}: jsi do ${dist(rad(q))} od nás?${q.m ? ` (Rušička: ${q.m < 1 ? 'poloviční' : 'dvojnásobný'} poloměr)` : ''}`;
  if (q.c === 'teplo') return `Teploměr ${dist(q.d)}: je to po ${dist(far(q.a, q.b))} tepleji, nebo chladněji?`;
  if (q.k === 'blizka') return `Okolí, nejbližší ze čtyř: která z těchto zastávek je ti nejblíž (do ${dist(q.r)} od nás): ${q.t.join(', ')}?`;
  if (q.k === 'sousede') return `Okolí, sousední zastávky: má tvoje zóna dalších zastávek: ${valT(q.k, q.ref)}?`;
  if (q.k === 'pocet') return `Okolí, počet linek: má tvoje zastávka linek: ${valT(q.k, q.ref)}?`;
  if (q.k === 'druhy') return `Okolí, druhy dopravy: staví u tvé zastávky přesně tohle: ${q.ref}?`;
  if (q.k === 'spolecna') return `Okolí, společná linka: má tvoje zastávka aspoň jednu linku společnou se zastávkou ${q.ref}?`;
  if (q.c === 'chap') return `Chapadla, ${KIND[q.k][0].toLowerCase()}: co z tohohle je ti nejblíž (do ${dist(q.r)} od nás): ${q.t.join(', ')}?`;
  if (q.c === 'foto') return `Fotka: ${q.k}`;
  if (q.k === 'linka') return `Shoda, linka: staví u tvé zastávky linka ${q.ref}?`;
  if (q.k === 'pismena') return `Shoda, písmena: má název tvé zastávky ${q.ref} ${pl(q.ref, 'písmeno', 'písmena', 'písmen')}?`;
  if (q.k === 'prvni') return `Shoda, první písmeno: začíná název tvé zastávky na ${q.ref}?`;
  if (q.k === 'ulice') return 'Shoda, ulice: jsi ve stejné ulici jako my?';
  if (q.k === 'obvod' || q.k === 'cast') return `Shoda, ${KIND[q.k][0].toLowerCase()}: jsi v ${q.k === 'obvod' ? 'obvodu' : 'městské části'} ${q.ref}?`;
  return `Shoda, ${KIND[q.k][0].toLowerCase()}: je ti nejblíž ${q.ref}?`;
}
function aText(q, a) {
  if (a === 'v') return 'Veto'; if (a === 'x') return 'Nemůžu odpovědět';
  if (q.c === 'foto') return 'Splněno'; if (named(q)) return a === 'n' ? 'Mimo dosah' : a;
  if (q.c === 'teplo') return a === 'y' ? 'Tepleji' : 'Chladněji'; return a === 'y' ? 'Ano' : 'Ne';
}
function reward(q, a) {
  if (a === 'v') return ''; const c = q.c === 'foto' ? (FOTO.A.includes(q.k) ? 'fotoA' : 'fotoB') : named(q) ? 'blizka' : q.c;
  return S.cfg.rew[c][a === 'n' ? 1 : 0] || '';
}
const rewT = r => { const [a, b] = r.split('/'); return r ? `lízni ${a}, nech ${b}` : 'bez karet'; };
const rad = q => q.r * (q.m || 1); // Rušička mění poloměr radaru
const qKey = q => q.c + '|' + (q.c === 'radar' ? q.r : q.c === 'teplo' ? q.d : q.k);
function pool(c) { return c === 'radar' ? S.cfg.radar : c === 'teplo' ? S.cfg.teplo : c === 'foto' ? [...FOTO.A, ...FOTO.B] : S.cfg[c]; }
function usedSet(c) { // po vyčerpání celé kategorie se otázky obnoví
  const u = new Set(), all = pool(c).map(x => c + '|' + x);
  for (const h of S.hist) if (h.q.c === c && all.includes(qKey(h.q))) { u.add(qKey(h.q)); if (u.size === all.length) u.clear(); } return u;
}

/* ---------- Co odpověď znamená na mapě ---------- */
function effect(q, a) { // {rings,in} pro oblast, {stop:fn} pro vlastnost zastávky, null = beze změny
  if (a === 'v' || a === 'x' || q.c === 'foto' || q.k === 'ulice') return null;
  const y = a === 'y';
  if (q.c === 'radar') return { rings: [circle(xy(q.p), rad(q))], in: y };
  if (q.c === 'teplo') return { rings: [closer(BOX, xy(q.b), xy(q.a))], in: y };
  if (q.c === 'okoli' && q.k !== 'blizka') return { stop: s => stopIs(s, q) === y };
  if (named(q)) {
    const c = circle(xy(q.p), q.r); if (a === 'n') return { rings: [c], in: false };
    const at = optsOf(q), me = at.find(x => x.n === a);
    return me ? { rings: [cell(c, xy(me.p), at.map(x => xy(x.p)))], in: true } : null;
  }
  if (q.k === 'linka') return { stop: s => s.lines.includes(q.ref) === y };
  if (q.k === 'prvni') return { stop: s => (first(s.n) === q.ref) === y };
  if (q.k === 'pismena') return { stop: s => (letters(s.n) === q.ref) === y };
  if (q.k === 'obvod' || q.k === 'cast') return AREA[q.k][q.ref] ? { rings: AREA[q.k][q.ref], in: y } : null;
  const all = places(q.k), me = places(q.k, true).find(x => x.n === q.ref);
  return me ? { rings: [cell(BOX, xy(me.p), all.map(x => xy(x.p)))], in: y } : null;
}
function fits(e) { // které zastávky zůstávají
  const R = S.cfg.zone, b = S.cfg.buf; if (!e) return null;
  return D.stops.map(s => { if (e.stop) return e.stop(s.o); const i = inside(s.o.q, e.rings) === e.in; return i || b && edge(s.o.q, e.rings) <= R; });
}
const memo = new Map();
function fitsM(h) { const k = JSON.stringify([h.q, h.a, S.cfg.zone, S.cfg.buf, h.q.k ? poiHash() : 0]); if (!memo.has(k)) { if (memo.size > 200) memo.clear(); memo.set(k, fits(effect(h.q, h.a))); } return memo.get(k); }
// Interval: nejdelší doba bez spoje během hrací doby v jednom směru, [pracovní den, sobota, neděle].
// Data nesou mezery aspoň 16 min mezi 5:00 a 24:00 jako [od, do, od, do…] v minutách, zvlášť pro možné směry.
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
const clock = t => t.replace(/^0/, '');
const playT = () => `${clock(S.cfg.start)}–${clock(S.cfg.end)}`;
function gaps(o) {
  const k = S.cfg.start + S.cfg.end; if (o.gk === k) return o.gv; const A = mins(S.cfg.start), B = mins(S.cfg.end); o.gk = k;
  return o.gv = o.gap.map(day => day ? Math.max(15, Math.min(...day.map(v => { let m = 0; for (let i = 0; i < v.length; i += 2) m = Math.max(m, Math.min(v[i + 1], B) - Math.max(v[i], A)); return m; }))) : B - A);
}
const gapOf = o => { const g = gaps(o); return Math.max(...(DAYS[S.cfg.day] || DAYS.v)[1].map(i => g[i])); };
const canHide = o => gapOf(o) <= S.cfg.gap;
const gapT = m => m >= mins(S.cfg.end) - mins(S.cfg.start) ? 'nejede' : m <= 15 ? 'do 15 min' : m + ' min';
const gapInfo = o => { const g = gaps(o); return `Interval ${playT()}: pracovní den ${gapT(g[0])}, sobota ${gapT(g[1])}, neděle ${gapT(g[2])}`; };
let alive = [];
function recompute() {
  alive = D.stops.map(s => !S.out[s.o.n] && canHide(s.o));
  for (const h of S.hist) { const was = alive.filter(Boolean).length; if (h.on) { const f = fitsM(h); if (f) alive = alive.map((v, i) => v && f[i]); } h.cut = was - alive.filter(Boolean).length; }
  const n = alive.filter(Boolean).length; $('count').innerHTML = `<b>${n}</b>${pl(n, 'zastávka', 'zastávky', 'zastávek')} ve hře`;
}
function answerFor(q, p, my) { // výpočet správné odpovědi pro schovávače
  if (q.c === 'foto') return { a: 'y', why: 'Vyfoť zadaný motiv a odpověď zkopíruj po odeslání fotky.' };
  if (q.k === 'ulice') return { ask: 1, why: 'Ulici mapa nepozná. Porovnej název ulice s hledači.' };
  if (q.k === 'linka' || q.k === 'pismena' || q.k === 'prvni' || q.c === 'okoli' && q.k !== 'blizka') {
    if (!my) return { why: 'Nejdřív nahoře vyber svoji zastávku.' };
    if (q.c === 'okoli') return { a: stopIs(my, q) ? 'y' : 'n', why: q.k === 'spolecna' ? `${my.n}: ${my.lines.join(', ')}` : `Tvoje zastávka: ${valT(q.k, VAL[q.k](my))}` };
    if (q.k === 'prvni') return { a: first(my.n) === q.ref ? 'y' : 'n', why: `Tvoje zastávka: ${my.n}` };
    return q.k === 'linka' ? { a: my.lines.includes(q.ref) ? 'y' : 'n', why: `${my.n}: ${my.lines.join(', ')}` } : { a: letters(my.n) === q.ref ? 'y' : 'n', why: `${my.n} má ${letters(my.n)} písmen` };
  }
  if (q.c === 'radar') { const d = far(p, q.p); return { a: d <= rad(q) ? 'y' : 'n', why: `Vzdálenost ${dist(d)}`, m: Math.abs(d - rad(q)) }; }
  if (q.c === 'teplo') { const a = far(p, q.a), b = far(p, q.b); return { a: b < a ? 'y' : 'n', why: `Předtím ${dist(a)}, teď ${dist(b)}`, m: Math.abs(a - b) / 2 }; }
  if (named(q)) {
    const d = far(p, q.p); if (d > q.r) return { a: 'n', why: `Hledači jsou ${dist(d)} daleko`, m: d - q.r };
    const v = optsOf(q).map(x => ({ n: x.n, d: far(p, x.p) })).sort((a, b) => a.d - b.d);
    return v[0] ? { a: v[0].n, why: `Vzdálenost ${dist(v[0].d)}`, m: v[1] ? (v[1].d - v[0].d) / 2 : 999 } : { why: 'V dosahu není žádné takové místo.' };
  }
  if (q.k === 'obvod' || q.k === 'cast') { const n = areaOf(q.k, p); return { a: n === q.ref ? 'y' : 'n', why: `Jsi v: ${n || 'mimo Prahu'}`, m: n ? edge(xy(p), AREA[q.k][n]) : 999 }; }
  const v = places(q.k).map(x => ({ n: x.n, d: far(p, x.p) })).sort((a, b) => a.d - b.d);
  return { a: v[0].n === q.ref ? 'y' : 'n', why: `Nejblíž máš ${v[0].n} (${dist(v[0].d)})`, m: v[1] ? (v[1].d - v[0].d) / 2 : 999 };
}

/* ---------- Zprávy mezi telefony ---------- */
const pack = o => '#SP' + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unpack(t) { const m = /#SP([\w-]{8,})/.exec(t); if (!m) return null; try { const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); return validMsg(o) ? o : null; } catch (e) { return null; } }
const pt = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const validQ = q => q && (CATS[q.c] || q.c === 'chap') && (q.c === 'radar' ? pt(q.p) && q.r > 0 && [undefined, .5, 2].includes(q.m) : q.c === 'teplo' ? pt(q.a) && pt(q.b) : q.c === 'foto' ? typeof q.k === 'string' : q.k === 'blizka' ? pt(q.p) && Array.isArray(q.t) && q.r > 0 : q.c === 'chap' ? pt(q.p) && PLACES.concat('metro').includes(q.k) && Array.isArray(q.t) : !!KIND[q.k]);
const validMsg = o => o && (o.t === 'q' ? validQ(o.q) : o.t === 'a' ? validQ(o.q) && typeof o.a === 'string' : o.t === 's' && o.s && o.s.v === 1 && Array.isArray(o.s.hist) && o.s.hist.every(h => validQ(h.q)));
async function copy(t, ok) {
  try { await navigator.clipboard.writeText(t); say(ok); return; } catch (e) {}
  const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); let k = false; try { k = document.execCommand('copy'); } catch (e) {} a.remove(); say(k ? ok : 'Kopírování se nepovedlo');
}

/* ---------- Mapa ---------- */
const G = {}; let base, live, preR;
const merc = r => lls(r).map(([a, o]) => [(o + 180) / 360, (1 - Math.asinh(Math.tan(a * Math.PI / 180)) / Math.PI) / 2]);
let clips = [];
const Shade = L.GridLayer.extend({ createTile(c) {
  const t = document.createElement('canvas'), k = Math.min(2, devicePixelRatio || 1), s = 256; t.width = t.height = s * k; const g = t.getContext('2d'); g.scale(k, k);
  const z = 256 * 2 ** c.z, ox = c.x * s, oy = c.y * s;
  const path = (m, inv) => { g.beginPath(); if (inv) g.rect(-10, -10, s + 20, s + 20); for (const r of m) { r.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p[0] * z - ox, p[1] * z - oy)); g.closePath(); } };
  g.fillStyle = 'rgba(23,22,28,.55)'; g.fillRect(0, 0, s, s); g.save(); for (const e of clips) { path(e.m, !e.in); g.clip('evenodd'); } g.clearRect(0, 0, s, s); g.restore();
  g.lineWidth = 2.5; g.strokeStyle = '#c8102e'; for (const e of clips) { path(e.m); g.stroke(); } return t;
} });
const pin = (k, n) => L.divIcon({ className: '', html: `<div class="pin" style="background:${KIND[k][2]}">${KIND[k][3]}</div>`, iconSize: [26, 26], iconAnchor: [13, 26] });
function drawLayers() {
  for (const k of PLACES) { G[k].clearLayers(); if (S.lay[k]) places(k).forEach(p => L.marker(p.p, { icon: pin(k), title: p.n }).bindPopup(`<b>${esc(p.n)}</b><br>${KIND[k][0]}`).addTo(G[k])); }
  for (const k of ['obvod', 'cast']) { G[k].clearLayers(); if (S.lay[k]) for (const n in AREA[k]) L.polygon(D[k][n], { color: k === 'obvod' ? '#5b1fa0' : '#0b6fa8', weight: k === 'obvod' ? 2.5 : 1.5, fill: false, interactive: false }).addTo(G[k]); }
  G.metro.clearLayers(); if (S.lay.metro) {
    for (const l in D.metroLines) L.polyline(D.metroLines[l], { color: MC[l], weight: 4, opacity: .85, interactive: false }).addTo(G.metro);
  }
}
function drawStops() {
  const z = map.getZoom(), r = z < 12 ? 2 : z < 13 ? 3 : z < 15 ? 4.5 : 7;
  D.stops.forEach((s, i) => { const o = s.o, ok = canHide(o), on = alive[i] && S.lay.stops, show = on || (ok ? S.lay.dead && S.lay.stops : S.lay.slow);
    if (!show) { if (o.mk._map) o.mk.remove(); return; } o.mk.setStyle({ radius: r, weight: z < 12 ? 0 : 1.5, color: '#fff', fillColor: on ? (o.metro ? '#17161c' : '#c8102e') : ok ? '#8b8794' : '#e08a00', fillOpacity: 1 }); if (!o.mk._map) o.mk.addTo(G.stops); });
  G.lab.clearLayers(); if (z >= 14 && S.lay.stops) { const b = map.getBounds(); let n = 0; D.stops.forEach((s, i) => { if (alive[i] && n < 70 && b.contains(s.o.p)) { n++; L.marker(s.o.p, { icon: L.divIcon({ className: 'lab', html: esc(s.o.n), iconAnchor: [0, 7] }), interactive: false, keyboard: false }).addTo(G.lab); } }); }
}
function drawClips() {
  clips = [{ m: AREA.praha.map(merc), in: true }]; for (const h of S.hist) if (h.on) { const e = effect(h.q, h.a); if (e && e.rings) clips.push({ m: e.rings.map(merc), in: e.in }); } G.shade.redraw();
}
const here = () => { const c = map.getCenter(); return [c.lat, c.lng]; };
function drawPreview() {
  G.pre.clearLayers(); const st = { renderer: preR, color: '#1268d6', weight: 3, dashArray: '7 6', fillOpacity: .08, interactive: false };
  if (S.my && stopIx[S.my] && tab === 'reply') L.polygon(lls(circle(stopIx[S.my].q, S.cfg.zone)), { color: '#17161c', weight: 3, fillOpacity: .08, interactive: false, renderer: preR }).addTo(G.pre);
  if (S.th) { L.circleMarker(S.th.p, { radius: 7, color: '#fff', weight: 2, fillColor: '#1268d6', fillOpacity: 1, interactive: false, renderer: preR }).addTo(G.pre); if (tab === 'ask' && !S.pend) L.polyline([S.th.p, here()], { ...st, dashArray: null, weight: 2 }).addTo(G.pre); }
  let q = tab === 'ask' ? S.pend || draft() : tab === 'reply' && inbox ? inbox.q : null; if (!q) return;
  if (q.c === 'teplo' && far(q.a, q.b) < 1) return;
  if (q.p && (S.pend || tab === 'reply')) L.circleMarker(q.p, { radius: 7, color: '#fff', weight: 2, fillColor: '#1268d6', fillOpacity: 1, interactive: false, renderer: preR }).addTo(G.pre);
  if (named(q)) { const c = circle(xy(q.p), q.r), at = optsOf(q); L.polygon(lls(c), st).addTo(G.pre); at.forEach(x => { L.polygon(lls(cell(c, xy(x.p), at.map(y => xy(y.p)))), { ...st, weight: 1.5 }).addTo(G.pre); if (q.c === 'chap') L.marker(x.p, { icon: pin(q.k), interactive: false }).addTo(G.pre); else L.circleMarker(x.p, { radius: 9, color: '#1268d6', weight: 3, fill: false, interactive: false, renderer: preR }).addTo(G.pre); }); return; }
  const e = effect(q, 'y'); if (e && e.rings) L.polygon(e.rings.map(lls), st).addTo(G.pre);
  if (isPlace(q.k)) { const x = places(q.k, true).find(x => x.n === q.ref); if (x) L.marker(x.p, { icon: pin(q.k), interactive: false }).addTo(G.pre); }
}
function whereAmI() { const p = here(), s = nearStop(p), o = areaOf('obvod', p); $('where').textContent = `${s.n} ${dist(s.d)}, ${o || 'mimo Prahu'}`.replace(/ (?=\d+$|m,|km,)/g, '\u00a0'); }
function draft() { const k = cat === 'radar' || cat === 'teplo' ? pool(cat)[pick[cat]] ?? pool(cat)[0] : pick[cat]; if (cat === 'teplo' && !S.th || k == null) return null; return makeQ(cat, k, here()); }
function refresh() { recompute(); drawClips(); drawStops(); drawPreview(); save(); render(); }
function goTo(p, z) { map.setView(p, Math.max(z || 0, map.getZoom()), { animate: false }); }

/* ---------- Panel ---------- */
const chip = (act, v, t, on, cls = '') => `<button type="button" data-a="${act}" data-v="${esc(v)}" aria-pressed="${!!on}" class="${cls}">${esc(t)}</button>`;
const searchBox = (id, ph) => `<input id="${id}" type="search" autocomplete="off" placeholder="${ph}" aria-label="${ph}"><div class="sug" id="${id}-s"></div>`;
const jam = q => q && q.c === 'radar' ? `<div class="chips"><small style="align-self:center">Rušička</small>${chip('jam', 1, 'ne', !q.m)}${chip('jam', .5, 'poloviční', q.m === .5)}${chip('jam', 2, 'dvojnásobný', q.m === 2)}</div>` : '';
const optT = (c, x) => c === 'radar' || c === 'teplo' ? dist(x) : KIND[x] ? KIND[x][0] : x;
function counts(q, a) { const f = fits(effect(q, a)); return f ? stopsW(f.filter((v, i) => v && alive[i]).length) : ''; }
function answers(q) {
  const b = (a, t) => { const c = counts(q, a), r = reward(q, a); return `<button type="button" class="${a === 'n' ? 'ink' : 'go'}" data-a="ans" data-v="${esc(a)}">${esc(t)}<small>${[c && 'zbude ' + c, r].filter(Boolean).join(', ')}</small></button>`; };
  let h = named(q) ? q.t.map(n => b(n, n)).join('') + b('n', 'Mimo dosah') : q.c === 'foto' ? b('y', 'Splněno') : b('y', aText(q, 'y')) + b('n', aText(q, 'n'));
  return `<div class="ans">${h}<button type="button" data-a="ans" data-v="x">Nemůže odpovědět</button><button type="button" data-a="ans" data-v="v">Veto</button></div>`;
}
function problem(q) {
  if (!q) return ''; if (q.c === 'teplo') { const d = far(q.a, q.b); return d < q.d ? `Zatím ${dist(d)} z ${dist(q.d)} vzdušnou čarou.` : ''; }
  if (named(q) && q.t.length < 2) return `V dosahu ${dist(q.r)} ${q.t.length ? 'je jen ' + q.t[0] : 'nic není'}. Potřebujete aspoň dvě.`;
  if (q.k === 'linka' && !D.stops.some(s => s.o.lines.includes(q.ref))) return 'Zadejte číslo linky, kterou právě jedete.';
  if ((q.k === 'obvod' || q.k === 'cast') && !q.ref) return 'Zaměřovač je mimo Prahu.'; return '';
}
function vAsk() {
  if (S.pend) return `<h2>Čeká se na odpověď</h2><div class="info">${esc(qText(S.pend))}</div><div class="row"><button type="button" data-a="recopy">Zkopírovat znovu</button><button type="button" data-a="cancel">Zrušit otázku</button></div>
    <h2>Co schovávač odpověděl?</h2><input id="paste" placeholder="Vložte jeho zprávu, nebo klepněte níž" aria-label="Zpráva s odpovědí">${jam(S.pend)}${answers(S.pend)}`;
  const q = draft(), used = usedSet(cat), bad = problem(q), idx = cat === 'radar' || cat === 'teplo';
  const opts = pool(cat).map((x, i) => chip('pick', idx ? i : x, optT(cat, x), idx ? (pick[cat] || 0) === i : pick[cat] === x, used.has(cat + '|' + x) ? 'used' : '')).join('');
  let mid = '';
  if (cat === 'teplo' && !S.th) mid = `<button type="button" class="go" data-a="th">Začít teploměr na zaměřovači</button>`;
  else {
    if (cat === 'shoda' && pick.shoda === 'linka') mid += `<input id="linka" value="${esc(pick.linka)}" placeholder="Linka, třeba 22" aria-label="Číslo linky" autocapitalize="characters">`;
    const near = q && isPlace(q.k) && q.c === 'shoda' ? ` Vaše nejbližší: ${dist(nearest(places(q.k), q.p).d)}.` : q && q.s ? ` Počítá se ${q.s}.` : '';
    mid += `<div class="info">${esc(bad || qText(q) + near)}</div>`;
    if (cat === 'teplo') mid += `<button type="button" data-a="thx">Zrušit teploměr</button> `;
    if (!bad) mid += `<button type="button" class="go" data-a="send">Zkopírovat otázku a čekat</button><details><summary>Už znáte odpověď?</summary>${answers(q)}</details>`;
  }
  return `<div class="row"><div class="grow">${searchBox('find', 'Zastávka, místo, souřadnice')}</div><button type="button" data-a="gps">GPS</button></div>
    <div class="cats">${Object.entries(CATS).map(([k, t]) => chip('cat', k, t, cat === k)).join('')}</div><div class="chips">${opts}</div>${mid}`;
}
function vReply() {
  const my = S.my && stopIx[S.my]; let h = `<h2>Moje zastávka</h2>${my ? `<div class="info row"><span class="grow"><b>${esc(my.n)}</b><br><small>${esc(my.lines.join(', '))}<br>${gapInfo(my)}</small>${canHide(my) ? '' : `<br><b>Tady se schovat nesmíš, interval je delší než ${S.cfg.gap} min.</b>`}</span><button type="button" data-a="unmy">Změnit</button></div>` : searchBox('mine', 'U které zastávky se schováváš?')}
    <h2>Zpráva od hledačů</h2><p class="mute">Nastav zaměřovač na svoji přesnou polohu a vlož zkopírovanou zprávu.</p><textarea id="paste" rows="2" placeholder="Sem vlož zprávu" aria-label="Zpráva"></textarea>`;
  if (inbox) {
    const r = answerFor(inbox.q, here(), my), tight = r.m < 60;
    h += `<div class="info">${esc(qText(inbox.q))}${inbox.h !== poiHash() && inbox.q.k ? '<br><b>Máte jiné nastavení mapy.</b> Sjednoťte ho v záložce Pravidla.' : ''}</div>${jam(inbox.q)}`;
    h += r.a ? `<div class="big">${esc(aText(inbox.q, r.a))}</div><p>${esc(r.why)}${tight ? ` <b>Těsné, k hranici zbývá ${dist(r.m)}.</b>` : ''}<br><b>${rewT(reward(inbox.q, r.a))}</b></p><button type="button" class="go" data-a="rep" data-v="${esc(r.a)}">Zkopírovat odpověď</button>`
      : `<p>${esc(r.why)}</p>${r.ask ? `<div class="row"><button type="button" class="go" data-a="rep" data-v="y">Ano, zkopírovat</button><button type="button" class="ink" data-a="rep" data-v="n">Ne, zkopírovat</button></div>` : ''}`;
    h += `<p class="row"><button type="button" data-a="rep" data-v="x">Nemůžu odpovědět</button><button type="button" data-a="rep" data-v="v">Zahrát veto</button></p>`;
  } return h;
}
let arm = 0;
function vLog() {
  const left = D.stops.filter((s, i) => alive[i]).map(s => s.o.n), out = Object.keys(S.out);
  return `<div class="row"><h2 class="grow" style="margin:0">${S.hist.length ? 'Položené otázky' : 'Zatím žádná otázka'}</h2><button type="button" data-a="undo" ${S.hist.length ? '' : 'disabled'}>Vzít zpět</button></div>
    ${S.hist.length ? '' : '<p class="mute">Po každé odpovědi se tu objeví záznam a na mapě ztmavne oblast, kde schovávač není.</p>'}
    <ul class="hist">${S.hist.map((h, i) => `<li class="${h.on ? '' : 'off'}"><input type="checkbox" data-c="hon" data-v="${i}" ${h.on ? 'checked' : ''} aria-label="Započítat"><span>${esc(qText(h.q))}<br><b>${esc(aText(h.q, h.a))}</b> <small>${[reward(h.q, h.a), h.on && effect(h.q, h.a) ? (h.cut ? `vyřadilo ${stopsW(h.cut)}` : 'nevyřadilo nic') : ''].filter(Boolean).join(', ')}</small></span><span class="row">${(h.a === 'y' || h.a === 'n') && ['shoda', 'radar', 'teplo'].includes(h.q.c) ? `<button type="button" data-a="flip" data-v="${i}">Byla to lež</button>` : ''}<button type="button" data-a="del" data-v="${i}">Smazat</button></span></li>`).reverse().join('')}</ul>
    ${left.length <= 40 ? `<h2>Zastávky ve hře</h2><div class="chips">${left.map(n => chip('fly', n, n)).join('') || 'Žádná nezbyla. Některá odpověď nebo zadaná poloha nesedí.'}</div>` : ''}
    ${out.length ? `<h2>Ručně vyřazené</h2><div class="chips">${out.map(n => chip('back', n, 'Vrátit ' + n)).join('')}</div>` : ''}
    <h2>Druhý telefon</h2><p class="mute">Zkopíruje celou hru včetně pravidel. Druhý hledač ji vloží sem.</p><div class="row"><button type="button" data-a="share">Zkopírovat hru</button><div class="grow"><input id="paste" placeholder="Vložit hru" aria-label="Vložit hru"></div></div>
    <h2>Další kolo</h2><button type="button" data-a="new" class="${arm ? 'go' : ''}">${arm ? 'Opravdu smazat otázky?' : 'Začít nové kolo'}</button>`;
}
function vLay() {
  const t = (k, n, c) => `<label class="t"><input type="checkbox" data-c="lay" data-v="${k}" ${S.lay[k] ? 'checked' : ''}>${c ? `<span class="dot" style="background:${c}"></span>` : ''}${n}</label>`;
  return `<h2>Zobrazit</h2>${t('stops', 'Zastávky ve hře', '#c8102e')}${t('dead', 'Vyřazené odpověďmi', '#8b8794')}${t('slow', `S intervalem nad ${S.cfg.gap} min, zakázané (${D.stops.filter(s => !canHide(s.o)).length})`, '#e08a00')}${t('metro', 'Linky metra')}${t('obvod', 'Správní obvody Praha 1–22', '#5b1fa0')}${t('cast', 'Městské části (57)', '#0b6fa8')}
    <h2>Místa pro otázky na shodu</h2><p class="mute">Vypnuté místo se nepočítá jako nejbližší. Změny pak pošlete ostatním tlačítkem Zkopírovat hru v Průběhu.</p>
    ${PLACES.map(k => { const v = places(k, true); return `${t(k, `${KIND[k][0]} (${v.filter(x => x.on).length})`, KIND[k][2])}<details data-k="${k}" ${openK === k ? 'open' : ''}><summary>Seznam</summary>${v.map(x => `<label class="t"><input type="checkbox" data-c="poi" data-v="${esc(k + '|' + x.n)}" ${x.on ? 'checked' : ''}><span style="flex:1">${esc(x.n)}</span>${x.own ? `<button type="button" data-a="rmp" data-v="${esc(k + '|' + x.n)}">Smazat</button>` : ''}</label>`).join('')}<div class="row"><div class="grow"><input id="new-${k}" placeholder="Nové místo na zaměřovači" aria-label="Název nového místa"></div><button type="button" data-a="addp" data-v="${k}">Přidat</button></div></details>`; }).join('')}`;
}
let openK = '';
function vSet() {
  const c = S.cfg, f = (id, t, s, v) => `<label class="f" for="${id}">${t}<small>${s}</small><input id="${id}" data-c="cfg" value="${esc(v)}" inputmode="${Array.isArray(c[id.slice(2)]) ? 'text' : 'numeric'}"></label>`;
  const m = (k, list) => list.map(x => `<label class="t"><input type="checkbox" data-c="${k}" data-v="${x}" ${c[k].includes(x) ? 'checked' : ''}>${KIND[x][0]}</label>`).join('');
  const R = { shoda: 'Shoda', radar: 'Radar', teplo: 'Teploměr', okoli: 'Okolí', blizka: 'Nejbližší ze čtyř', fotoA: 'Fotky A', fotoB: 'Fotky B' };
  return `<h2>Vzdálenosti</h2>${f('c-zone', 'Skrýšová zóna', 'poloměr v metrech', c.zone)}${f('c-radar', 'Radar', 'metry oddělené čárkou', c.radar.join(', '))}${f('c-teplo', 'Teploměr', 'metry oddělené čárkou', c.teplo.join(', '))}${f('c-near', 'Nejbližší ze čtyř', 'dosah v metrech', c.near)}
    <h2>Hrací doba</h2><div class="row"><label class="f grow" for="t-start">Začátek dne<input id="t-start" type="time" data-c="time" data-v="start" min="05:00" max="23:59" value="${c.start}"></label><label class="f grow" for="t-end">Konec dne<input id="t-end" type="time" data-c="time" data-v="end" min="05:00" max="23:59" value="${c.end}"></label></div>${2 * (mins(c.end) - mins(c.start)) < 1350 ? '<p><b>Tři nejdelší kola se do dvou takových dnů nevejdou.</b> Potřebujete aspoň 11 hodin 15 minut denně.</p>' : ''}
    <h2>Spoje u skrýše</h2>${f('c-gap', 'Nejdelší povolený interval', `v minutách, mezi ${clock(c.start)} a ${clock(c.end)}, počítá se v jednom směru`, c.gap)}<label class="f" for="day">Kdy hrajete<small>podle toho se vybere jízdní řád</small><select id="day" data-c="day">${Object.entries(DAYS).map(([k, d]) => `<option value="${k}" ${c.day === k ? 'selected' : ''}>${d[0]}</option>`).join('')}</select></label><p>Schovat se dá u <b>${D.stops.filter(s => canHide(s.o)).length}</b> z ${D.stops.length} zastávek.</p>
    <label class="t" style="margin-top:12px"><input type="checkbox" data-c="buf" ${c.buf ? 'checked' : ''}><span>Počítat s pohybem v zóně<br><small>Zastávka těsně za hranicí zůstane ve hře, protože schovávač mohl odpovídat z druhé strany zóny.</small></span></label>
    <h2>Odměny</h2><p class="mute">Zápis 4/2 znamená: lízni 4 karty, nech si 2.</p><div class="rw"><span></span><small>ano, tepleji</small><small>ne, chladněji</small></div>${Object.entries(R).map(([k, t]) => `<div class="rw"><span>${t}</span><input id="r-${k}-0" data-c="rew" data-v="${k}|0" value="${esc(c.rew[k][0])}" aria-label="${t}, příznivá">${k[0] === 'f' ? '<span></span>' : `<input id="r-${k}-1" data-c="rew" data-v="${k}|1" value="${esc(c.rew[k][1])}" aria-label="${t}, záporná">`}</div>`).join('')}
    <h2>Otázky na shodu</h2>${m('shoda', ['obvod', 'cast', 'metro', 'linka', 'prvni', 'pismena', 'most', 'nemocnice', 'kino', 'knihovna', 'muzeum', 'vez', 'ulice'])}<h2>Otázky na okolí</h2>${m('okoli', ['sousede', 'pocet', 'druhy', 'spolecna', 'blizka'])}
    <h2>Výchozí stav</h2><button type="button" data-a="reset">Obnovit výchozí pravidla</button>
    <p class="mute">Zastávky, linky a intervaly: jízdní řády CIS JŘ platné 16., 19. a 20. prosince 2026. Místa: © přispěvatelé OpenStreetMap, prosinec 2026. Hranice městských částí: IPR Praha, změny do prosince 2026 podle OpenStreetMap. Neoficiální pomůcka pro soukromou hru.</p>`;
}
function render(keep) {
  $('tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button type="button" role="tab" data-a="tab" data-v="${k}" aria-selected="${tab === k}">${t}</button>`).join('');
  const b = $('body'), y = b.scrollTop, op = !!b.querySelector('.ans') && b.querySelector('details[open]:not([data-k])'); b.innerHTML = { ask: vAsk, reply: vReply, log: vLog, lay: vLay, set: vSet }[tab](); b.scrollTop = y;
  if (op && tab === 'ask') { const d = b.querySelector('details'); if (d) d.open = true; }
}
function addAnswer(q, a) { S.hist.push({ q, a, on: true, t: Date.now() }); S.pend = null; if (q.c === 'teplo') S.th = null; refresh(); const h = S.hist[S.hist.length - 1]; say(h.cut ? `Vyřazeno: ${stopsW(h.cut)}` : 'Zapsáno'); }
function qMsg(q) { return `${qText(q)}\n${q.p ? `Jsme na ${q.p.join(', ')}\n` : q.b ? `Start ${q.a.join(', ')}, teď ${q.b.join(', ')}\n` : ''}${pack({ t: 'q', q, h: poiHash() })}`; }
function gotMsg(t) {
  const o = unpack(t); if (!o) { if (t.trim().length > 12) say('Ve zprávě není kód hry (#SP…)'); return; }
  if (o.t === 'q') { inbox = o; tab = 'reply'; $('body').scrollTop = 0; render(); drawPreview(); }
  else if (o.t === 'a') { if (S.hist.some(h => JSON.stringify(h.q) === JSON.stringify(o.q) && h.a === o.a)) { say('Tahle odpověď už je zapsaná'); render(); return; } tab = 'ask'; addAnswer(o.q, o.a); }
  else { const my = S.my, lay = S.lay; load(o.s); S.my = my; S.lay = lay; drawLayers(); refresh(); say('Hra načtena'); }
}
const ACT = {
  tab(v) { tab = v; arm = 0; $('body').scrollTop = 0; render(); drawPreview(); if ($('panel').classList.contains('shut')) fold(); },
  cat(v) { cat = v; const p = pool(v), u = usedSet(v), i = p.findIndex(x => !u.has(v + '|' + x)); if (v === 'radar' || v === 'teplo') pick[v] = Math.max(0, i); else if (!p.includes(pick[v])) pick[v] = p[Math.max(0, i)]; render(); drawPreview(); },
  pick(v) { pick[cat] = cat === 'radar' || cat === 'teplo' ? +v : v; if (cat === 'teplo' && S.th) S.th.d = S.cfg.teplo[v]; if (v === 'linka' && !pick.linka) pick.linka = nearStop(here()).lines[0] || ''; save(); render(); drawPreview(); },
  th() { const p = here(); S.th = { p: [+p[0].toFixed(6), +p[1].toFixed(6)], d: S.cfg.teplo[pick.teplo] || S.cfg.teplo[0] }; save(); render(); drawPreview(); copy(`Začínáme teploměr ${dist(S.th.d)}. Start: ${S.th.p.join(', ')}`, 'Start uložen a zkopírován'); },
  thx() { S.th = null; save(); render(); drawPreview(); },
  send() { const q = draft(); S.pend = q; save(); render(); drawPreview(); copy(qMsg(q), 'Otázka zkopírována, pošlete ji schovávači'); },
  recopy() { copy(qMsg(S.pend), 'Otázka zkopírována'); }, cancel() { S.pend = null; save(); render(); drawPreview(); },
  ans(v) { addAnswer(S.pend || draft(), v); },
  rep(v) { const q = inbox.q, r = reward(q, v); copy(`${qText(q)}\n${aText(q, v)}\n${pack({ t: 'a', q, a: v })}`, r ? `Zkopírováno, ${rewT(r)}` : 'Zkopírováno'); },
  jam(v) { const q = tab === 'reply' ? inbox.q : S.pend; if (+v === 1) delete q.m; else q.m = +v; save(); render(); drawPreview(); },
  flip(v) { const h = S.hist[v]; h.a = h.a === 'y' ? 'n' : 'y'; refresh(); say('Odpověď otočena'); },
  unmy() { S.my = null; save(); render(); drawPreview(); },
  undo() { S.hist.pop(); refresh(); }, del(v) { S.hist.splice(v, 1); refresh(); }, fly(v) { goTo(stopIx[v].p, 14); }, back(v) { delete S.out[v]; refresh(); },
  share() { const { my, lay, pend, th, ...s } = S; copy('Schovka Praha, celá hra:\n' + pack({ t: 's', s }), 'Hra zkopírována'); },
  new() { if (!arm) { arm = 1; render(); return; } arm = 0; S.hist = []; S.out = {}; S.pend = S.th = S.my = null; inbox = null; refresh(); say('Nové kolo začíná'); },
  addp(k) { const n = $('new-' + k).value.trim(); if (!n || places(k, true).some(x => x.n === n)) return say(n ? 'Takové místo už existuje' : 'Napište název'); const p = here(); S.add.push([k, n, +p[0].toFixed(6), +p[1].toFixed(6)]); S.lay[k] = 1; openK = k; drawLayers(); refresh(); },
  rmp(v) { const [k, n] = v.split('|'); S.add = S.add.filter(a => !(a[0] === k && a[1] === n)); drawLayers(); refresh(); },
  reset() { S.cfg = clone(DEF); refresh(); say('Výchozí pravidla obnovena'); },
  gps() {
    const no = () => say('GPS tu není dostupná. Vyhledejte zastávku nebo posuňte mapu.'); if (!navigator.geolocation) return no();
    navigator.geolocation.getCurrentPosition(g => { const p = [g.coords.latitude, g.coords.longitude]; G.gps.clearLayers(); L.marker(p, { icon: L.divIcon({ className: 'gps' }), interactive: false }).addTo(G.gps); goTo(p, live ? 15 : 14); say(`Přesnost ${dist(g.coords.accuracy)}`); }, no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
  },
  go(v) { const [a, b] = v.split(','); goTo([+a, +b], live ? 15 : 14); if ($('find')) $('find').value = ''; if ($('find-s')) $('find-s').innerHTML = ''; }, mine(v) { S.my = v; save(); goTo(stopIx[v].p, live ? 15 : 14); render(); drawPreview(); }
};
function fold() { const s = $('panel').classList.toggle('shut'); $('fold').textContent = s ? 'Otevřít panel' : 'Větší mapa'; $('fold').setAttribute('aria-expanded', !s); map.invalidateSize({ animate: false }); }
function suggest(id, v) {
  const box = $(id + '-s'), c = /^\s*(4[89]|5[01])[.,](\d+)[°N]*[\s,;]+(1[45])[.,](\d+)/.exec(v); if (c && id === 'find') { const p = `${c[1]}.${c[2]},${c[3]}.${c[4]}`; box.innerHTML = chip('go', p, 'Přejít na ' + p); return; }
  const n = norm(v.trim()); if (n.length < 2) { box.innerHTML = ''; return; }
  let r = D.stops.map(s => ({ n: s.o.n, p: s.o.p, k: id === 'mine' && !canHide(s.o) ? 'zakázaná, dlouhý interval' : s.o.lines.slice(0, 5).join(', ') })); if (id === 'find') for (const k of [...PLACES]) r = r.concat(places(k, true).map(x => ({ n: x.n, p: x.p, k: KIND[k][0] })));
  r = r.map(x => ({ ...x, i: norm(x.n).indexOf(n) })).filter(x => x.i >= 0).sort((a, b) => (a.i > 0) - (b.i > 0) || a.n.length - b.n.length).slice(0, 5);
  box.innerHTML = r.map(x => `<button type="button" data-a="${id === 'find' ? 'go' : 'mine'}" data-v="${esc(id === 'find' ? x.p.join(',') : x.n)}">${esc(x.n)} <small>${esc(x.k)}</small></button>`).join('') || '<small>Nic takového tu není.</small>';
}

/* ---------- Události ---------- */
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { e.preventDefault(); ACT[b.dataset.a](b.dataset.v); } });
$('fold').onclick = fold;
$('fit').onclick = () => { const v = D.stops.filter((s, i) => alive[i]).map(s => s.o.p); if (v.length) map.fitBounds(v, { padding: [30, 30], maxZoom: 14 }); };
$('body').addEventListener('toggle', e => { const k = e.target.dataset.k; if (k) openK = e.target.open ? k : openK === k ? '' : openK; }, true);
document.addEventListener('input', e => { const t = e.target; if (t.id === 'find' || t.id === 'mine') suggest(t.id, t.value); if (t.id === 'paste') gotMsg(t.value); if (t.id === 'linka') { pick.linka = t.value.trim().toUpperCase(); clearTimeout(linT); linT = setTimeout(() => { render(); const i = $('linka'); if (i) { i.focus(); i.setSelectionRange(9, 9); } }, 700); } });
let linT;
document.addEventListener('change', e => {
  const t = e.target, c = t.dataset.c, v = t.dataset.v; if (!c) return;
  if (c === 'hon') { S.hist[v].on = t.checked; refresh(); }
  if (c === 'lay') { S.lay[v] = t.checked ? 1 : 0; save(); drawLayers(); drawStops(); }
  if (c === 'poi') { S.off[v] = !t.checked; const [k] = v.split('|'); openK = k; drawLayers(); refresh(); }
  if (c === 'time') { const n = { ...S.cfg, [v]: t.value }; if (!/^\d\d:\d\d$/.test(t.value) || mins(n.start) < 300 || mins(n.end) - mins(n.start) < 240) { say('Den může začít od 5:00 a musí mít aspoň 4 hodiny'); t.value = S.cfg[v]; return; } S.cfg[v] = t.value; refresh(); say(`Hraje se ${playT()}`); }
  if (c === 'day') { S.cfg.day = t.value; refresh(); say('Uloženo'); }
  if (c === 'buf') { S.cfg.buf = t.checked; refresh(); }
  if (c === 'shoda' || c === 'okoli') { S.cfg[c] = t.checked ? [...S.cfg[c], v] : S.cfg[c].filter(x => x !== v); if (!S.cfg[c].length) { S.cfg[c] = [v]; say('Aspoň jedna otázka musí zůstat'); } if (!S.cfg[c].includes(pick[c])) pick[c] = S.cfg[c][0]; refresh(); }
  if (c === 'rew') { const [k, i] = v.split('|'); if (/^\d+\/\d+$/.test(t.value.trim())) { S.cfg.rew[k][i] = t.value.trim(); save(); say('Uloženo'); } else { say('Zapište třeba 4/2'); t.value = S.cfg.rew[k][i]; } }
  if (c === 'cfg') { const k = t.id.slice(2), n = t.value.split(/[,;\s]+/).map(Number).filter(x => x > 0 && x <= 40000); if (!n.length) { say(k === 'gap' ? 'Zadejte počet minut' : 'Zadejte číslo v metrech'); t.value = [].concat(S.cfg[k]).join(', '); return; } S.cfg[k] = Array.isArray(DEF[k]) ? [...new Set(n)].sort((a, b) => a - b) : n[0]; if (k in pick) pick[k] = 0; refresh(); say('Uloženo'); }
});

/* ---------- Start ---------- */
async function getData() {
  const r = await fetch('data.json'); if (!r.ok) throw Error(r.status); const rd = r.body.getReader(), ch = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; ch.push(value); n += value.length; $('prog').textContent = Math.round(n / 1000) + ' kB'; } return JSON.parse(await new Blob(ch).text());
}
async function start(hot) {
  let st = null; try { st = JSON.parse(localStorage.getItem(KEY)); } catch (e) {} load(st || hot);
  try { D = await getData(); } catch (e) { $('load').innerHTML = '<b>Data mapy se nenačetla.</b><span class="mute">Zkuste stránku otevřít znovu.</span>'; return; }
  const R = r => r.map(x => x.map(xy)); AREA = { praha: R(D.praha), obvod: {}, cast: {} }; for (const k of ['obvod', 'cast']) for (const n in D[k]) AREA[k][n] = R(D[k][n]);
  const met = new Set(D.metro.map(m => m[0]));
  D.stops.forEach(s => { const o = s.o = { n: s[0], p: [s[1], s[2]], q: xy([s[1], s[2]]), lines: s[3] ? s[3].split(',') : [], gap: s[4], metro: met.has(s[0]) }; stopIx[o.n] = o; });
  if (S.my && !stopIx[S.my]) S.my = null;
  map = L.map('map', { zoomControl: false, minZoom: 10, maxZoom: 18, maxBounds: [[49.8, 13.95], [50.32, 15.0]], zoomSnap: .5, renderer: L.canvas({ padding: .5 }) }).setView([50.0785, 14.4425], 12);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Přiblížit', zoomOutTitle: 'Oddálit' }).addTo(map); L.control.scale({ imperial: false, position: 'topleft' }).addTo(map); map.attributionControl.setPrefix('').addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
  base = L.imageOverlay('base.jpg', D.base, { pane: 'tilePane' }).addTo(map);
  const im = new Image(); im.onload = () => { live = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map); live.once('load', () => base.remove()); }; im.src = 'https://tile.openstreetmap.org/11/1106/693.png'; // živé dlaždice jen tam, kde je stránka smí načíst
  map.createPane('shade').style.cssText = 'z-index:350;pointer-events:none'; map.createPane('dots').style.zIndex = 420; map.createPane('pre').style.cssText = 'z-index:410;pointer-events:none';
  preR = L.svg({ pane: 'pre', padding: 1 });
  G.shade = new Shade({ pane: 'shade', updateWhenZooming: false }).addTo(map); for (const k of ['obvod', 'cast', 'metro', ...PLACES, 'stops', 'lab', 'gps', 'pre']) G[k] = L.layerGroup().addTo(map);
  const cv = L.canvas({ pane: 'dots', tolerance: 8 });
  D.stops.forEach(s => { const o = s.o; o.mk = L.circleMarker(o.p, { renderer: cv, radius: 4 }).bindPopup(() => `<b>${esc(o.n)}</b><br>${esc(o.lines.join(', '))}<br><small>${gapInfo(o)}</small>${canHide(o) ? '' : '<br><b>Skrýš tu být nesmí.</b>'}<button type="button" data-a="go" data-v="${o.p}">Zaměřit sem</button><button type="button" data-a="${S.out[o.n] ? 'back' : 'kill'}" data-v="${esc(o.n)}">${S.out[o.n] ? 'Vrátit do hry' : 'Vyřadit ze hry'}</button>`); });
  ACT.kill = v => { S.out[v] = 1; map.closePopup(); refresh(); };
  drawLayers(); refresh(); whereAmI(); $('load').remove();
  // Během zoomu zónu zvětšuje sám Leaflet. Překreslit ji smíme až potom, jinak by se měřítko započítalo dvakrát.
  let raf = 0, zooming = false; map.on('zoomstart', () => { zooming = true; G.lab.clearLayers(); }); map.on('zoomend', () => { zooming = false; drawPreview(); });
  // radar drží střed mapy, i když se přibližuje ke kurzoru nebo prstům; ostatní zóny patří k místům na mapě
  map.on('zoomanim', e => { if (tab === 'ask' && !S.pend && !S.th && cat === 'radar') preR._updateTransform(map.getCenter(), e.zoom); });
  map.on('move', () => { if (!raf && !map._animatingZoom) raf = requestAnimationFrame(() => { raf = 0; if (map._animatingZoom) return; if (zooming) preR._reset(); drawPreview(); }); });
  map.on('moveend', () => { whereAmI(); drawStops(); const f = document.activeElement; if ((tab === 'ask' && !S.pend || tab === 'reply') && !(f && /INPUT|TEXTAREA/.test(f.tagName) && f.value)) render(); });
  new ResizeObserver(() => map.invalidateSize({ animate: false })).observe($('map'));
  window.claude?.hot?.snapshot?.(() => S);
  if (!window.claude && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
