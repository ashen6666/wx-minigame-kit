/* Chain solver: human-style backward chaining with forced parking.
 * For each order wave, collect its items; if an item is buried, recursively
 * clear its blockers first — blockers whose own wave hasn't come get PARKED
 * (buffer slot required). Emits a full click plan (same JSON as solve.js).
 * Usage: node chain_plan.js board.json [--buf 6] [--ord 3] [--out plan.json] */
'use strict';
const fs = require('fs');
const path = require('path');
const { prepareGeometry, isCoveredPoly } = require('./cover_poly');

const argv = process.argv.slice(2);
const file = argv.find((x) => !x.startsWith('--'));
function flag(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? parseInt(argv[i + 1], 10) : dflt;
}
const BUF = flag('buf', 6);
const ORD = flag('ord', 3);
const PARK_LOOK = flag('look', 10); // only park types wanted within N waves
const OUT = (() => { const i = argv.indexOf('--out'); return i >= 0 ? argv[i + 1] : null; })();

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
const queue = board.orders.map((o) => ({ type: o.type, count: o.count }));

// deadline[type] = last wave index wanting this type (∞ if none → dead type)
const deadline = new Map();
for (let w = 0; w < queue.length; w++) deadline.set(queue[w].type, w);

// cover graph (poly) computed live per state; potOut = who this item covers
function makeState() {
  return {
    alive: new Uint8Array(n),
    buf: [],          // parked types (FIFO not needed; drain matches any)
    orders: [],       // active {type,left}
    qi: 0,
    clicks: []        // item indices in order
  };
}
const st = makeState();
for (let i = 0; i < n; i++) st.alive[i] = (items[i].state || 0) === 0 ? 1 : 0;
while (st.orders.length < ORD && st.qi < queue.length) {
  const w = queue[st.qi++];
  st.orders.push({ type: w.type, left: w.count });
}

function covered(i, alive) {
  return isCoveredPoly(i, alive, geo);
}
function isFree(i, alive) {
  return alive[i] && !covered(i, alive);
}
function drain(s) {
  let ch = true;
  while (ch) {
    ch = false;
    for (let k = s.orders.length - 1; k >= 0; k--) {
      const o = s.orders[k];
      for (let bi = s.buf.length - 1; bi >= 0; bi--) {
        if (s.buf[bi] === o.type) { s.buf.splice(bi, 1); o.left--; ch = true; }
      }
      if (o.left <= 0) {
        s.orders.splice(k, 1);
        if (s.qi < queue.length) { const w = queue[s.qi++]; s.orders.push({ type: w.type, left: w.count }); }
        ch = true;
      }
    }
  }
}
function click(s, i) {
  if (!s.alive[i]) return false;
  s.alive[i] = 0;
  s.clicks.push(i);
  const t = types[i];
  if (isPhoto[i]) { drain(s); return true; }
  let matched = false;
  for (const o of s.orders) if (o.type === t && o.left > 0) { o.left--; matched = true; break; }
  if (!matched) {
    if (s.buf.length >= BUF) return false; // park failed
    s.buf.push(t);
  }
  drain(s);
  return true;
}

// want: collect `count` items of type t (for active order). Depth-guarded.
const visiting = new Uint8Array(n);
function wantType(s, t, count, depth) {
  if (count <= 0) return true;
  // free items of type t first
  const freeT = [];
  const buriedT = [];
  for (let i = 0; i < n; i++) {
    if (!s.alive[i] || types[i] !== t) continue;
    if (isFree(i, s.alive)) freeT.push(i); else buriedT.push(i);
  }
  for (const i of freeT) {
    if (count <= 0) break;
    if (!click(s, i)) return false;
    count--;
  }
  if (count <= 0) return true;
  if (depth > 6) return false;
  // dig buried ones: shortest blocker chain first
  const cand = [];
  for (const i of buriedT) {
    if (visiting[i]) continue;
    const blockers = [];
    for (let j = 0; j < n; j++) if (s.alive[j] && j !== i && polyCovers(j, i)) blockers.push(j);
    // prefer blockers that are free (1-click dig), then near-deadline blockers
    let score = 0;
    let anyFree = false;
    for (const b of blockers) if (isFree(b, s.alive)) { anyFree = true; break; }
    if (!anyFree) continue; // deeper dig handled by recursion via that blocker's want
    score = -blockers.length * 10 + deadlineBoost(blockers, s);
    cand.push({ i, blockers, score });
  }
  cand.sort((a, b) => b.score - a.score);
  for (const c of cand) {
    // clear all blockers of c.i (park if needed), then click c.i
    const bs = c.blockers.filter((b) => s.alive[b]);
    // order blockers: free first; parked type with nearer deadline last? free-first simple
    bs.sort((x, y) => (isFree(x, s.alive) ? 0 : 1) - (isFree(y, s.alive) ? 0 : 1));
    let ok = true;
    visiting[c.i] = 1;
    for (const b of bs) {
      if (!s.alive[b]) continue;
      if (isFree(b, s.alive)) {
        if (!clearItem(s, b, depth + 1)) { ok = false; break; }
      } else {
        // b itself buried → recursively free b by clearing ITS blockers
        if (!clearItem(s, b, depth + 1)) { ok = false; break; }
      }
      if (!s.alive[c.i]) { ok = false; break; } // sanity (shouldn't happen)
    }
    if (ok && s.alive[c.i] && isFree(c.i, s.alive)) {
      if (click(s, c.i)) { count--; visiting[c.i] = 0; if (count <= 0) return true; continue; }
      ok = false;
    }
    visiting[c.i] = 0;
    if (!ok) continue;
  }
  return count <= 0;
}
function deadlineBoost(bs, s) {
  // HUMAN RULE (lv30 replay): park only types that drain SOON. A blocker whose
  // wave is far away becomes dead weight and is what previously deadlocked.
  let v = 0;
  for (const b of bs) {
    const t = types[b];
    if (s.orders.some((o) => o.type === t && o.left > 0)) { v += 30; continue; }
    const d = deadline.has(t) ? deadline.get(t) - s.qi : -99;
    if (d < 0 || d > PARK_LOOK) v -= 40; else v += 20 - d * 2;
  }
  return v;
}
function polyCovers(j, i) {
  // j covers i if in geo graph: potOut[j] includes i
  const outs = geo.potOut[j];
  if (!outs) return false;
  for (let k = 0; k < outs.length; k++) if (outs[k] === i) return true;
  return false;
}
// Click item b (free it path): if it matches an active order just click;
// else park it — but parking a DEAD-type item is forbidden unless it uncovers
// an active-order item (use uncoverGain check).
function clearItem(s, b, depth) {
  if (!s.alive[b]) return true;
  if (!isFree(s.alive[b], s.alive) && !isFree(b, s.alive)) {
    // buried: clear its blockers first
    const bs = [];
    for (let j = 0; j < n; j++) if (s.alive[j] && j !== b && polyCovers(j, b)) bs.push(j);
    const freeBs = bs.filter((x) => isFree(x, s.alive));
    if (!freeBs.length) return false;
    visiting[b] = 1;
    for (const x of freeBs) { if (!clearItem(s, x, depth + 1)) { visiting[b] = 0; return false; } }
    visiting[b] = 0;
  }
  if (!s.alive[b] || !isFree(b, s.alive)) return s.alive[b] && isFree(b, s.alive) ? click(s, b) : false;
  const t = types[b];
  const activeHas = s.orders.some((o) => o.type === t && o.left > 0);
  if (activeHas || isPhoto[b]) return click(s, b);
  // parking candidate: only if its wave is coming soon (drain-able park)
  if (s.buf.length >= BUF) return false;
  if (!deadline.has(t)) {
    // dead type: park only if it uncovers something needed now
    if (!uncoversNeeded(s, b)) return false;
  } else if (deadline.get(t) - s.qi > PARK_LOOK) {
    // far-future type: parking it risks dead weight; refuse
    return false;
  }
  return click(s, b);
}
function uncoversNeeded(s, i) {
  const outs = geo.potOut[i] || [];
  for (const v of outs) {
    if (v === i || !s.alive[v]) continue;
    if (!isFree(v, s.alive)) continue;
    if (s.orders.some((o) => o.type === types[v] && o.left > 0)) return true;
  }
  return false;
}

// ---- main loop: serve waves until done or stuck ----
let guard = 0;
while ((st.orders.length || st.qi < queue.length || st.buf.length) && guard++ < 500) {
  // click any photo top layer? photos skipped until end (human rule)
  let progressed = false;
  const snapshotLen = st.clicks.length;
  for (const o of st.orders.slice()) {
    if (o.left <= 0) continue;
    const ok = wantType(st, o.type, o.left, 0);
    if (ok && o.left <= 0) progressed = true;
  }
  drain(st);
  if (!progressed && st.clicks.length === snapshotLen) break;
  if (!st.orders.length && st.qi >= queue.length && !st.buf.length) break;
  if (!st.orders.length && st.qi < queue.length) {
    const w = queue[st.qi++];
    st.orders.push({ type: w.type, left: w.count });
    drain(st);
  }
}

const remaining = st.orders.length + (queue.length - st.qi) + st.buf.length;
const aliveLeft = st.alive.reduce((a, x) => a + x, 0);
console.log(`[chain] clicks=${st.clicks.length} aliveLeft=${aliveLeft} ordersLeft=${st.orders.length} queueLeft=${queue.length - st.qi} bufLeft=${st.buf.length} parks=${st.buf.length + 0}`);
if (remaining === 0) {
  // annotate kinds by replaying
  let buf = [], orders = queue.map((w) => ({ ...w })), qi2 = 0;
  const plan = [];
  const sim = { alive: new Uint8Array(n), buf: [], orders: [], qi: 0, clicks: [] };
  for (let i = 0; i < n; i++) sim.alive[i] = (items[i].state || 0) === 0 ? 1 : 0;
  while (sim.orders.length < ORD && sim.qi < queue.length) { const w = queue[sim.qi++]; sim.orders.push({ type: w.type, left: w.count }); }
  for (const idx of st.clicks) {
    let kind = 'buffer';
    for (const o of sim.orders) if (o.type === types[idx] && o.left > 0) { kind = 'order'; o.left--; break; }
    if (isPhoto[idx]) kind = 'photo';
    plan.push({ n: idx, hid: items[idx].hid || null, uid: items[idx].uid, id: items[idx].id, type: types[idx], name: items[idx].name, kind });
    sim.alive[idx] = 0;
    if (kind === 'buffer' && !isPhoto[idx]) sim.buf.push(types[idx]);
    drain(sim);
  }
  const out = {
    game: 'fkszw', solved: true, steps: plan.length, plan,
    config: { orderSlots: ORD, bufferSlots: BUF, openBufferSlots: board.openBufferSlots, itemCount: n, coverMode: 'poly-client' },
    unlock: { label: 'chain', orderSlots: ORD, bufferSlots: BUF, needOrderAds: Math.max(0, ORD - (board.openOrderSlots || 2)), needBufferAds: Math.max(0, BUF + 1 - (board.openBufferSlots || 5)) },
    source: 'chain_plan'
  };
  const of = OUT || file.replace(/\.json$/i, '') + '.chain.json';
  fs.writeFileSync(of, JSON.stringify(out, null, 2));
  console.log('[chain] SOLVED steps=' + plan.length + ' -> ' + of);
  process.exit(0);
} else {
  console.log('[chain] stuck: orders=' + st.orders.map((o) => o.type + 'x' + o.left).join(' ') +
    ' next=' + queue.slice(st.qi, st.qi + 4).map((w) => w.type).join(',') +
    ' buf=' + st.buf.join(','));
  process.exit(2);
}
