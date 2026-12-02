/* Iterated-greedy (LAMA-style) search — models the human lv30 corridor:
 * fast greedy execution with randomized tie-breaking + occasional forced digs.
 * Each rollout is ~200 steps (microseconds each); thousands of restarts per
 * second. Tracks best-so-far line and mutates ordering toward it (LAMA twist).
 * Win => emits solve.js-compatible plan JSON.
 * Usage: node greedy_search.js board.json [--time 120] [--buf 6] [--ord 3]
 *        [--look 10] [--out plan.json] [--digP 0.15] */
'use strict';
const fs = require('fs');
const { prepareGeometry, isCoveredPoly } = require('./cover_poly');

const argv = process.argv.slice(2);
const file = argv.find((x) => !x.startsWith('--'));
function flag(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? isNaN(+argv[i + 1]) ? argv[i + 1] : +argv[i + 1] : dflt;
}
const SEC = flag('time', 120);
const BUF = flag('buf', 6);
const ORD = flag('ord', 3);
const LOOK = flag('look', 10);
const DIGP = flag('digP', 0.15); // probability: when no match, dig instead of near-park
const NOISE = flag('noise', 300);
const OUT = flag('out', null);
let seed = flag('seed', 20261129) >>> 0;
function rng() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
}

const board = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = board.items;
const n = items.length;
const geo = prepareGeometry(items);
const types = new Int32Array(n);
const isPhoto = new Uint8Array(n);
for (let i = 0; i < n; i++) {
  types[i] = items[i].type | 0;
  if (String(items[i].id || '').indexOf('photo') === 0) isPhoto[i] = 1;
}
// exact static cover edges (same as beam_solve — O(1) per-state checks)
const covIn = Array.from({ length: n }, () => []);
for (let i = 0; i < n; i++) {
  for (const j of geo.pot[i] || []) {
    if (j === i) continue;
    const a = new Uint8Array(n);
    a[j] = 1;
    if (isCoveredPoly(i, a, geo)) covIn[i].push(j);
  }
}
const covOut = Array.from({ length: n }, () => []);
for (let i = 0; i < n; i++) for (const j of covIn[i]) covOut[j].push(i);
function coveredBy(i, alive) {
  const c = covIn[i];
  for (let k = 0; k < c.length; k++) if (alive[c[k]]) return true;
  return false;
}
const queue = (board.orders || []).map((o) => ({ type: o.type, count: o.count }));
const Q = queue.length;
const deadlineWave = new Map();
for (let w = 0; w < Q; w++) if (!deadlineWave.has(queue[w].type)) deadlineWave.set(queue[w].type, w);

function freshState() {
  const alive = new Uint8Array(n);
  let left = 0;
  for (let i = 0; i < n; i++) if ((items[i].state || 0) === 0) { alive[i] = 1; left++; }
  const orders = [];
  let qi = board.orderIndex || 0;
  while (orders.length < ORD && qi < Q) { orders.push({ type: queue[qi].type, left: queue[qi].count }); qi++; }
  return { alive, orders, qi, buf: [], left, clicks: [] };
}
function drain(s) {
  let ch = true;
  while (ch) {
    ch = false;
    for (let k = 0; k < s.orders.length; k++) {
      const o = s.orders[k];
      if (!o || o.left <= 0) continue;
      for (let bi = 0; bi < s.buf.length; ) {
        if (s.buf[bi] !== o.type) { bi++; continue; }
        s.buf.splice(bi, 1); o.left--; ch = true;
        if (o.left <= 0) {
          if (s.qi < Q) { const w = queue[s.qi++]; s.orders[k] = { type: w.type, left: w.count }; }
          else s.orders[k] = null;
          break;
        }
      }
    }
    s.orders = s.orders.filter((o) => o && o.left > 0);
    while (s.orders.length < ORD && s.qi < Q) { const w = queue[s.qi++]; s.orders.push({ type: w.type, left: w.count }); ch = true; }
  }
}
function waveDist(s, t) {
  for (let k = s.qi; k < Q; k++) if (queue[k].type === t) return k - s.qi;
  return -1;
}
function uncoverGain(i, alive) {
  let g = 0;
  alive[i] = 0;
  for (const v of covOut[i]) if (alive[v] && coveredBy(v, alive)) {
    // would v free up? check if any other alive coverer remains
    let still = false;
    for (const c of covIn[v]) if (c !== i && alive[c]) { still = true; break; }
    if (!still) g++;
  }
  alive[i] = 1;
  return g;
}
// pick next click: tier1 matches, tier2 park-near/dig with noise; returns idx or -1
function pickMove(s, bias) {
  const at = new Set(s.orders.map((o) => o.type));
  let best = -1, bestS = -1e18, bestPark = false;
  const canPark = s.buf.length < BUF;
  // dig check: does parking i free (1-2 layers) an open-order item?
  function digs(i) {
    for (const v of covOut[i]) {
      if (v === i || !s.alive[v] || !coveredBy(v, s.alive)) continue;
      if (at.has(types[v])) return true;
      for (const y of covOut[v]) {
        if (y === i || y === v || !s.alive[y] || !coveredBy(y, s.alive)) continue;
        if (at.has(types[y])) return true;
      }
    }
    return false;
  }
  for (let i = 0; i < n; i++) {
    if (!s.alive[i] || coveredBy(i, s.alive)) continue;
    if (isPhoto[i]) {
      const sc = (bias.photoEarly ? 9500 : 500) + uncoverGain(i, s.alive) * 100 + rng() * NOISE * 0.2;
      if (sc > bestS) { bestS = sc; best = i; bestPark = false; }
      continue;
    }
    const t = types[i];
    if (at.has(t)) {
      let sc = 8000 + uncoverGain(i, s.alive) * 100 + rng() * NOISE;
      const b = bias.first[t];
      if (b != null && b === true) sc += 1500; // LAMA bias: preferred in best line
      if (b === false) sc -= 1500;
      if (sc > bestS) { bestS = sc; best = i; bestPark = false; }
    } else if (canPark) {
      const d = waveDist(s, t);
      let sc;
      if (d >= 0 && d < LOOK) sc = 3000 + (LOOK - d) * 30 + uncoverGain(i, s.alive) * 40 + rng() * NOISE;
      else if (digs(i)) sc = 2600 + rng() * NOISE;
      else sc = 1000 + (d < 0 ? -800 : 0) + rng() * NOISE * 2;
      // near-full rack: strongly avoid non-dig parks (keep the fatal slot AND
      // one working slot free — human avg occupancy was ~3/7)
      if (s.buf.length >= BUF - 1 && !(d >= 0 && d < LOOK) && !digs(i)) continue;
      if (sc > bestS) { bestS = sc; best = i; bestPark = true; }
    }
  }
  return { i: best, park: bestPark };
}
function applyClick(s, i, park) {
  s.alive[i] = 0;
  s.left--;
  const t = types[i];
  if (!park && !isPhoto[i]) {
    for (const o of s.orders) if (o.type === t && o.left > 0) { o.left--; break; }
  } else if (park) {
    if (s.buf.length >= BUF) return false;
    s.buf.push(t);
  }
  s.clicks.push({ i, park });
  drain(s);
  return true;
}
const won = (s) => s.orders.length === 0 && s.qi >= Q;
const stuck = (s) => {
  for (let i = 0; i < n; i++) if (s.alive[i] && !coveredBy(i, s.alive)) {
    if (isPhoto[i]) return false;
    if (s.orders.some((o) => o.type === types[i])) return false;
    if (s.buf.length < BUF) return false;
  }
  return true;
};
function rollout(bias) {
  const s = freshState();
  for (let guard = 0; guard < 400; guard++) {
    const mv = pickMove(s, bias);
    if (mv.i < 0) break;
    if (!applyClick(s, mv.i, mv.park)) break;
    if (won(s) && !s.buf.length) return s;
    if (stuck(s)) break;
  }
  return won(s) && !s.buf.length ? s : null;
}

const deadlineT = Date.now() + SEC * 1000;
let best = null, bestScore = -1; // score: fewer alive, fewer buf, deeper qi
let runs = 0, wins = 0;
let lamaBias = { first: {}, photoEarly: false };
while (Date.now() < deadlineT) {
  runs++;
  // LAMA: ~30% of runs follow bias toward best line's move types first
  const useBias = best && rng() < 0.3;
  const bias = { first: useBias ? lamaBias.first : {}, photoEarly: useBias && lamaBias.photoEarly };
  const s = rollout(bias);
  if (s) { best = s; wins++; break; }
  // evaluate deepest failed rollout
  if (best) {
    // recompute all fresh below; use lightweight score on failed runs too
  }
}
// second pass: track best failed state too (diagnostics)
if (!wins) {
  let bb = null, bs = -1e18;
  while (Date.now() < deadlineT) {
    runs++;
    const s = (() => {
      const st = freshState();
      for (let guard = 0; guard < 400; guard++) {
        const mv = pickMove(st, { first: {} });
        if (mv.i < 0) break;
        if (!applyClick(st, mv.i, mv.park)) break;
        if (won(st) && !st.buf.length) return st;
        if (stuck(st)) break;
      }
      return won(st) && !st.buf.length ? st : st;
    })();
    const sc = -s.left * 1000 + s.qi * 10 - s.buf.length * 50;
    if (sc > bs) { bs = sc; bb = s; if (!s.left) {} }
    if (won(s) && !s.buf.length) { best = s; wins++; break; }
    if (best && won(best)) break;
  }
  if (bb) {
    bestScore = bs;
    if (!wins) best = bb;
  }
}
if (wins && best) {
  // annotate kinds and emit plan
  const sim = freshState();
  const plan = [];
  for (const c of best.clicks) {
    const it = items[c.i];
    let kind;
    if (isPhoto[c.i]) kind = 'photo';
    else if (c.park) kind = 'buffer';
    else kind = 'order';
    plan.push({ n: c.i, hid: it.hid || null, uid: it.uid, id: it.id, type: it.type, name: it.name, kind });
  }
  const out = {
    game: 'fkszw', solved: true, steps: plan.length, plan,
    config: { orderSlots: ORD, bufferSlots: BUF, openBufferSlots: board.openBufferSlots, itemCount: n, coverMode: 'poly-client', greedy: true },
    unlock: {
      label: 'greedy', orderSlots: ORD, bufferSlots: BUF,
      needOrderAds: Math.max(0, ORD - (board.openOrderSlots || 2)),
      needBufferAds: Math.max(0, BUF + 1 - (board.openBufferSlots || 5))
    },
    source: 'greedy_search', runs
  };
  const of = OUT || file.replace(/\.json$/i, '') + '.greedy.json';
  fs.writeFileSync(of, JSON.stringify(out, null, 2));
  console.log(`[greedy] WIN runs=${runs} steps=${plan.length} parks=${plan.filter((p) => p.kind === 'buffer').length} -> ${of}`);
  process.exit(0);
}
console.log(`[greedy] no win. runs=${runs} bestLeft=${best ? best.left : '?'} bestQi=${best ? best.qi : '?'} bestBuf=${best ? best.buf.length : '?'}`);
if (best) console.log('  orders:', best.orders.map((o) => o.type + 'x' + o.left).join(' '), '| buf:', best.buf.join(','));
process.exit(2);
