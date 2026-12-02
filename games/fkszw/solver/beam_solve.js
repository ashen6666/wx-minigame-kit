/* Beam search over human-plausible lines. At each step keeps top-K states by
 * heuristic (items cleared + safe buffer + order progress), expands all legal
 * clicks from each. Finds lines DFS cannot reach (lv30/lv38 class).
 * Usage: node beam_solve.js board.json [--beam 1500] [--buf 6] [--ord 3]
 *        [--sec 60] [--look 8] [--out plan.json] */
'use strict';
const fs = require('fs');
const { prepareGeometry, isCoveredPoly } = require('./cover_poly');

const argv = process.argv.slice(2);
const file = argv.find((x) => !x.startsWith('--'));
function flag(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? isNaN(+argv[i + 1]) ? argv[i + 1] : +argv[i + 1] : dflt;
}
const K = flag('beam', 1500);
const BUF = flag('buf', 6);
const ORD = flag('ord', 3);
const LOOK = flag('look', 8);
const SEC = flag('sec', 60);
const OUT = flag('out', null);
const DIG = flag('dig', 1); // 1 = allow digging (park far-type if it uncovers order items)
const DIG_DEPTH = flag('digdepth', 3); // layers down a park must reach an active-order item
const HEADROOM = flag('headroom', 0); // keep N buffer slots FREE for digging (user: low water line)
const BUF_PEN = flag('bufpen', 15); // per-item buffer pressure penalty (higher = hoard less)
const QUOTA = flag('quota', 0); // max copies of ONE type parked (0=off; stops 43,43,43,43 hoards)
const DIGLOOK = flag('diglook', 0); // wave-window for DIG targets (0 = same as look)
const NOISE = flag('noise', 0); // score jitter (e.g. 60-120) to break the greedy attractor
const TAILK = flag('tailk', 0); // beam width at the very tail (0 = off/no narrowing)
const TAILFROM = flag('tailfrom', 60); // start narrowing once bestLeft <= this
// Seeded PRNG (mulberry32): --seed N makes a run reproducible; different seeds
// walk different noise paths → parallel workers genuinely explore different lines.
let __seed = flag('seed', 0) || ((Date.now() ^ (process.pid << 16)) >>> 0);
let __s = __seed >>> 0;
Math.random = function () {
  __s = (__s + 0x6d2b79f5) >>> 0;
  let t = __s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
if (flag('seed', 0)) console.log('[beam] seed=' + __seed);
const board = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = board.items;
const n = items.length;
const geo = prepareGeometry(items);
// Build EXACT static cover edges once: geo.pot[i] is only the candidate list
// (AABB+sib filter); true coverage needs the polygon sample test. Precompute
// pair-level truth so per-state checks stay O(1) AND correct.
const covIn = Array.from({ length: n }, () => []);
for (let i = 0; i < n; i++) {
  const cand = geo.pot[i] || [];
  for (let c = 0; c < cand.length; c++) {
    const j = cand[c];
    if (j === i || j < 0 || j >= n) continue;
    const a = new Uint8Array(n);
    a[j] = 1;
    if (isCoveredPoly(i, a, geo)) covIn[i].push(j);
  }
}
const covOut = Array.from({ length: n }, () => []);
for (let i = 0; i < n; i++) for (const j of covIn[i]) covOut[j].push(i);
// CRITICAL: static pairwise covIn only flags coverage by a SINGLE coverer, so it
// mis-marks jointly-covered items as free → beam "solutions" that die on replay
// (lv38 failAt covered). Use the exact polygon union test (same as solve.js +
// replay_plan.js) so the beam's plan is executable by the live client.
function coveredBy(i, alive) {
  // Fast reject: if any single static coverer is alive, definitely covered.
  const c = covIn[i];
  for (let k = 0; k < c.length; k++) if (alive[c[k]]) return true;
  // No single coverer alive, but a UNION of partially-alive candidates can
  // still jointly cover i. Re-run the exact poly test over live candidates.
  const cand = geo.pot[i] || [];
  let anyAlive = false;
  for (let k = 0; k < cand.length; k++) if (alive[cand[k]]) { anyAlive = true; break; }
  if (!anyAlive) return false;
  return isCoveredPoly(i, alive, geo);
}
const types = new Int32Array(n);
const isPhoto = new Uint8Array(n);
for (let i = 0; i < n; i++) {
  types[i] = items[i].type | 0;
  if (String(items[i].id || '').indexOf('photo') === 0) isPhoto[i] = 1;
}
const queue = (board.orders || []).map((o) => ({ type: o.type, count: o.count }));
const Q = queue.length;
const deadlineWave = new Map();
for (let w = 0; w < Q; w++) deadlineWave.set(queue[w].type, w);

// ---- state: { alive: Uint8Array, buf: Int32Array-ish, orders, qi, clicks } ----
function initState() {
  const alive = new Uint8Array(n);
  let left = 0;
  for (let i = 0; i < n; i++) if ((items[i].state || 0) === 0) { alive[i] = 1; left++; }
  const orders = [];
  let qi = 0;
  while (orders.length < ORD && qi < Q) { const w = queue[qi++]; orders.push({ type: w.type, left: w.count }); }
  return { alive, buf: [], orders, qi, left, score: 0, prev: null, mv: -1 };
}
function cloneState(s) {
  return {
    alive: s.alive.slice(),
    buf: s.buf.slice(),
    orders: s.orders.map((o) => ({ type: o.type, left: o.left })),
    qi: s.qi, left: s.left, score: 0, prev: s.prev, mv: s.mv
  };
}
function setMove(s, i) { s.prev = { prev: s.prev, mv: s.mv }; s.mv = i; }
function reconstruct(s) {
  const out = [];
  let cur = s;
  while (cur && cur.mv >= 0) { out.push(cur.mv); cur = cur.prev; }
  return out.reverse();
}
function keyOf(s) {
  // FNV rolling hash over alive/buf/orders/qi (cheap + stable for dedup)
  let h = 2166136261 >>> 0;
  const A = s.alive;
  for (let i = 0; i < A.length; i++) if (A[i]) { h ^= i + 1; h = Math.imul(h, 16777619) >>> 0; }
  const bs = s.buf.slice().sort((x, y) => x - y);
  for (let k = 0; k < bs.length; k++) { h ^= bs[k] + 1; h = Math.imul(h, 16777619) >>> 0; }
  for (let k = 0; k < s.orders.length; k++) { h ^= (s.orders[k].type << 4) | (s.orders[k].left & 15); h = Math.imul(h, 16777619) >>> 0; }
  h = Math.imul(h ^ (s.qi + 1), 16777619) >>> 0;
  return h;
}
function drain(s) {
  let ch = true;
  while (ch) {
    ch = false;
    for (let k = s.orders.length - 1; k >= 0; k--) {
      const o = s.orders[k];
      for (let bi = s.buf.length - 1; bi >= 0; bi--) if (s.buf[bi] === o.type) { s.buf.splice(bi, 1); o.left--; ch = true; }
      if (o.left <= 0) {
        s.orders.splice(k, 1);
        if (s.qi < Q) { const w = queue[s.qi++]; s.orders.push({ type: w.type, left: w.count }); }
        ch = true;
      }
    }
  }
}
function applyClick(s, i) {
  if (!s.alive[i] || coveredBy(i, s.alive)) return false;
  s.alive[i] = 0;
  s.left--;
  const t = types[i];
  if (isPhoto[i]) { setMove(s, i); drain(s); return true; }
  let matched = false;
  for (const o of s.orders) if (o.type === t && o.left > 0) { o.left--; matched = true; break; }
  if (!matched) {
    if (s.buf.length >= BUF) return false;
    s.buf.push(t);
  }
  setMove(s, i);
  drain(s);
  return true;
}
function nearDist(s, t) {
  if (s.orders.some((o) => o.type === t && o.left > 0)) return 0;
  for (let k = s.qi; k < Q; k++) if (queue[k].type === t) return k - s.qi + 1;
  return 999;
}
function scoreState(s) {
  // cleared primary; punish parked dead weight and buffer pressure
  let v = -s.left * 100;
  // BUGFIX: was `v -= -sum` (rewarded outstanding order debt!). Penalize the
  // total remaining order demand so lines that actually fulfil waves rank up.
  v -= s.orders.reduce((a, o) => a + o.left, 0) * 40;
  for (const t of s.buf) {
    const d = nearDist(s, t);
    if (d > LOOK) v -= 120; else v -= d * 8;
  }
  // Buffer water-line pressure: near-linear cost per parked item, PLUS a steep
  // super-linear kick as the rack approaches BUF-HEADROOM (the fatal ceiling).
  // Keeps the line low so dig chains always retain a free slot (user rule #4).
  v -= s.buf.length * BUF_PEN;
  const water = s.buf.length / Math.max(1, BUF - HEADROOM);
  if (water > 0.66) v -= Math.round((water - 0.66) * 500);
  // reward free order-matching items available (mobility)
  let mob = 0;
  for (let i = 0; i < n; i++) if (s.alive[i] && !coveredBy(i, s.alive) && s.orders.some((o) => o.type === types[i] && o.left > 0)) mob++;
  v += Math.min(mob, 8) * 10;
  // EXPOSURE credit (lv38): buried wanted-type items (active OR within LOOK
  // future waves) that are only ONE coverer away from free — peeling lines that
  // are about to expose them outrank idle clicks, breaking the step-62 wall.
  let exposed = 0;
  const wt = new Set();
  for (const o of s.orders) if (o.left > 0) wt.add(o.type);
  for (let k = s.qi; k < Math.min(Q, s.qi + LOOK); k++) wt.add(queue[k].type);
  for (let i = 0; i < n; i++) {
    if (!s.alive[i] || !wt.has(types[i])) continue;
    const cin = covIn[i];
    let live = 0;
    for (let k = 0; k < cin.length; k++) if (s.alive[cin[k]]) live++;
    if (live === 1) exposed++;
  }
  v += Math.min(exposed, 12) * 12;
  return v;
}
function legalClicks(s) {
  const out = [];
  // Precompute the active-need test once per state.
  const needT = (x) => s.orders.some((o) => o.type === types[x] && o.left > 0);
  // IMMEDIATE-wave set: only waves within DIGLOOK slots count as dig targets.
  // A near-future item that is FREE stays on the board (no-spoil) and is
  // clicked directly when its wave opens → it matches the ORDER, never the
  // buffer. Parking anything that digs nothing is a pure water-line loss
  // (lv38 racks: 43,43,7,7,86 of parked "near" junk that dug nothing).
  const queueT = new Set();
  const digLook = DIGLOOK || LOOK;
  for (let k = s.qi; k < Math.min(Q, s.qi + digLook); k++) queueT.add(queue[k].type);
  const waveT = (x) => needT(x) || queueT.has(types[x]);
  // Does removing `start` (and peeling its cover-tree) expose an active-order
  // (or imminent-wave) item within DIG_DEPTH layers?
  const digsWithin = (start) => {
    const seen = new Uint8Array(n);
    let frontier = [start];
    seen[start] = 1;
    for (let d = 1; d <= DIG_DEPTH; d++) {
      const nf = [];
      for (const u of frontier) {
        const outs = covOut[u];
        for (let k = 0; k < outs.length; k++) {
          const w = outs[k];
          if (w === start || seen[w] || !s.alive[w] || !coveredBy(w, s.alive)) continue;
          if (waveT(w)) return true;
          seen[w] = 1;
          nf.push(w);
        }
      }
      frontier = nf;
      if (!frontier.length) break;
    }
    return false;
  };
  for (let i = 0; i < n; i++) {
    if (!s.alive[i] || coveredBy(i, s.alive)) continue;
    const t = types[i];
    if (isPhoto[i]) { out.push(i); continue; }
    if (needT(i)) { out.push(i); continue; } // matches an active order → always click
    // mismatch → PARK. Ceiling keeps HEADROOM slots free (low water).
    if (s.buf.length >= BUF - HEADROOM || s.buf.length >= BUF) continue;
    // Per-type park quota: stop hoarding one type (43,43,43,43). 0 = unlimited.
    if (QUOTA > 0) {
      let same = 0;
      for (let b = 0; b < s.buf.length; b++) if (s.buf[b] === t) same++;
      if (same >= QUOTA) continue;
    }
    // Park ONLY when it peels toward active/immediate demand (user rule #3).
    if (!DIG || !digsWithin(i)) continue;
    out.push(i);
  }
  return out;
}

const deadlineT = Date.now() + SEC * 1000;
const TRIES = flag('tries', 3); // independent random restarts: the rack wall is
// seed-sensitive (lv38: one dump solved with noise=50 but the byte-identical
// re-dump hit the wall — same geometry, different draws). Restarting the beam
// on fresh noise multiplies coverage of the (huge) plausible-line space.
const CAP = Math.max(4 * K, 6000); // hard bound on candidates held per round
let beam = [], steps = 0, bestLeft = 0;
for (let attempt = 1; attempt <= TRIES; attempt++) {
  beam = [initState()];
  beam[0].score = scoreState(beam[0]);
  steps = 0;
  bestLeft = beam[0].left;
  const done = () => {
    for (const s of beam) {
      if (!s.orders.length && s.qi >= Q && !s.buf.length) return s;
    }
    return null;
  };
  if (TRIES > 1) console.log(`[beam] attempt ${attempt}/${TRIES}`);
 while (Date.now() < deadlineT) {
  const nextMap = new Map();
  for (const s of beam) {
    const moves = legalClicks(s);
    if (!moves.length) continue;
    for (const i of moves) {
      const ns = cloneState(s);
      if (!applyClick(ns, i)) continue;
      const k = keyOf(ns);
      ns.score = scoreState(ns) + (NOISE ? Math.round((Math.random() * 2 - 1) * NOISE) : 0);
      const old = nextMap.get(k);
      if (!old || old.score < ns.score) nextMap.set(k, ns);
      if (ns.left < bestLeft) bestLeft = ns.left;
    }
    // bound memory: prune to best CAP by score when frontier explodes
    if (nextMap.size > CAP) {
      const trim = [...nextMap.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, K);
      nextMap.clear();
      for (const [k, v] of trim) nextMap.set(k, v);
    }
  }
  const arr = [...nextMap.values()];
  if (!arr.length) break;
  // TAIL NARROWING: near the end the frontier is mostly noise around a handful
  // of winning lines. Dropping K once bestLeft is small makes each step ~Nx
  // faster (fewer clones/scores) — converts leftover WALL-CLOCK into extra
  // digging DEPTH exactly where the last few buried items live. Gated by
  // --tailk (0=off); ramps K→tailk as bestLeft goes tailfrom→0.
  let effK = K;
  if (TAILK > 0 && TAILK < K && bestLeft <= TAILFROM) {
    const frac = bestLeft / TAILFROM; // 1 at threshold → 0 near solved
    effK = Math.max(TAILK, Math.round(TAILK + (K - TAILK) * frac));
  }
  // Diversity: keep best 2 per (qi|orders|buffer) signature first, then fill
  // remaining K by score — prevents the beam collapsing onto one line that
  // deadlocks at the same step for all states.
  arr.sort((a, b) => b.score - a.score);
  const sigCount = new Map();
  const picked = [];
  for (const s of arr) {
    const sig = s.qi + '|' + s.orders.map((o) => o.type + ':' + o.left).join(';') + '|' + s.buf.slice().sort((x, y) => x - y).join('.');
    const c = sigCount.get(sig) || 0;
    if (c < 2) { picked.push(s); sigCount.set(sig, c + 1); }
    if (picked.length >= effK) break;
  }
  if (picked.length < effK) {
    const taken = new Set(picked);
    for (const s of arr) { if (taken.size >= effK) break; if (!taken.has(s)) picked.push(s); }
  }
  beam = picked;
  steps++;
  const w = done();
  if (w) {
    const wpath = reconstruct(w);
    console.log(`[beam] SOLVED steps=${wpath.length} lv=${board.level} in ${steps} beam rounds, K=${K}`);
    const plan = wpath.map((idx) => ({
      n: idx, hid: items[idx].hid || null, uid: items[idx].uid, id: items[idx].id,
      // rect center — the ONLY identity key stable across restarts (hid/uid
      // both drift; layout coords are fixed per level).
      cx: items[idx].rect ? items[idx].rect.x + (items[idx].rect.w || 0) / 2 : null,
      cy: items[idx].rect ? items[idx].rect.y + (items[idx].rect.h || 0) / 2 : null,
      type: types[idx], name: items[idx].name, kind: isPhoto[idx] ? 'photo' : 'order'
    }));
    // re-annotate kinds by replay order-match logic
    {
      const sim = initState();
      for (const p of plan) {
        const matched = sim.orders.some((o) => o.type === p.type && o.left > 0);
        p.kind = isPhoto[p.n] ? 'photo' : matched ? 'order' : 'buffer';
        applyClick(sim, p.n);
      }
    }
    const out = {
      game: 'fkszw', solved: true, steps: plan.length, plan,
      config: { orderSlots: ORD, bufferSlots: BUF, openBufferSlots: board.openBufferSlots, itemCount: n, coverMode: 'poly-client', beam: K },
      unlock: (function () {
        const o0 = Math.min(3, board.openOrderSlots || 2);
        const b0 = board.openBufferSlots || 5;
        const no = Math.max(0, ORD - o0);
        const nb = Math.max(0, BUF + 1 - b0);
        return {
          label: no + nb === 0 ? 'beam (0 ads)' : no + nb + ' ad(s): ' + no + ' order + ' + nb + ' buffer',
          orderSlots: ORD, bufferSlots: BUF,
          needOrderAds: no, needBufferAds: nb, adsTotal: no + nb
        };
      })(),
      source: 'beam_solve'
    };
    const of = OUT || file.replace(/\.json$/i, '') + '.beam.json';
    fs.writeFileSync(of, JSON.stringify(out, null, 2));
    console.log('[beam] -> ' + of);
    process.exit(0);
  }
  if (steps % 20 === 0) console.log(`[beam] step=${steps} front=${beam.length} bestLeft=${bestLeft} t=${((Date.now() - (deadlineT - SEC * 1000)) / 1000).toFixed(0)}s`);
 }
  if (Date.now() >= deadlineT) break; // out of time — no more restarts
  console.log(`[beam] attempt ${attempt} hit wall steps=${steps} bestLeft=${bestLeft} → restart`);
}
console.log(`[beam] FAILED steps=${steps} bestLeft=${bestLeft}`);
// dump the best surviving state to diagnose the wall
{
  let bs = null;
  for (const s of beam) if (!bs || s.left < bs.left) bs = s;
  if (bs) {
    console.log('  orders:', bs.orders.map((o) => o.type + 'x' + o.left).join(' '), '| next:', queue.slice(bs.qi, bs.qi + 5).map((w) => w.type).join(','));
    console.log('  buffer:', bs.buf.join(','));
    const fr = [];
    for (let i = 0; i < n; i++) if (bs.alive[i] && !coveredBy(i, bs.alive)) fr.push(types[i]);
    console.log('  free types:', [...new Set(fr)].map((t) => t + '+w' + nearDist(bs, t)).join(' '));
  }
  // RESIDUAL EXPORT (--residual-out): rebuild the full click path of the best
  // state and emit a board JSON holding ONLY surviving items — feed that to an
  // exact DFS (solve.js) to finish the tail exactly. Two-phase attack for
  // boards where beam digs to ~40 left but cannot cross the last wall.
  const RP = flag('residual-out', null);
  if (RP && typeof RP === 'string' && bs) {
    const pathIdx = reconstruct(bs);
    const alive = new Uint8Array(n).fill(1);
    for (const idx of pathIdx) alive[idx] = 0;
    // exact residual demand: active slot lefts + not-yet-pulled queue tail
    const need = new Map();
    for (const o of bs.orders) if (o.left > 0) need.set(o.type, (need.get(o.type) || 0) + o.left);
    for (let w = bs.qi; w < Q; w++) {
      const t = queue[w].type;
      need.set(t, (need.get(t) || 0) + queue[w].count);
    }
    // buffer items will drain into the earliest matching wave without a click
    for (const t of bs.buf) if (need.has(t)) need.set(t, need.get(t) - 1);
    const orders = [];
    // emit in queue order (active first, then future), trimmed by `need`
    const seen = new Set();
    for (const o of bs.orders) {
      if (o.left > 0 && !seen.has(o.type)) {
        const l = need.get(o.type) || 0;
        if (l > 0) { orders.push({ type: o.type, count: l }); seen.add(o.type); need.set(o.type, 0); }
      }
    }
    for (let w = bs.qi; w < Q; w++) {
      const t = queue[w].type;
      const l = need.get(t) || 0;
      if (l > 0) { orders.push({ type: t, count: l }); need.set(t, 0); }
    }
    const itemsOut = [];
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      itemsOut.push({
        i: itemsOut.length, uid: items[i].uid, id: items[i].id, hid: items[i].hid || null,
        type: types[i], name: items[i].name, rect: items[i].rect, poly: items[i].poly,
        isPhoto: !!isPhoto[i]
      });
    }
    const res = {
      game: 'fkszw', level: board.level, residual: true,
      itemCount: itemsOut.length, clicksDone: pathIdx.length,
      openBufferSlots: board.openBufferSlots, openOrderSlots: board.openOrderSlots,
      orderIndex: 0, orderSlots: ORD, bufferSlots: BUF,
      orders, items: itemsOut,
      clickPath: pathIdx.map((x) => items[x].uid)
    };
    fs.writeFileSync(RP, JSON.stringify(res, null, 2));
    const demandSum = orders.reduce((a, o) => a + o.count, 0);
    console.log('[beam] residual -> ' + RP + ' (' + itemsOut.length + ' items, demand ' + demandSum + ', buf at wall: [' + bs.buf.join(',') + '])');
  }
}
process.exit(2);
