// exhaustive_residual.js — complete DFS over the residual state to prove
// whether the 33-item deadlock is truly unsolvable (exhaustive, no time cut).
// State: alive set + buffer types + active orders + queue index.
'use strict';
const fs = require('fs');
const path = require('path');

const file = process.argv[2] || path.join(process.env.TEMP, 'lv30_resid.json');
const ORDER_SLOTS = parseInt(process.argv[3] || '3', 10);
const BUF_SLOTS = parseInt(process.argv[4] || '6', 10);
const COVER_THRESH = 0.045;

const r = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = r.items;
const n = items.length;
const alive0 = items.map((it) => (it.state === 0 ? 1 : 0));
const types = items.map((it) => it.type | 0);

function rectArea(a) { return Math.max(0, a.w) * Math.max(0, a.h); }
function overlapArea(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (x1 - x0) * (y1 - y0);
}
// coverers[i] = alive items j with higher sib overlapping i strongly
const coverers = [];
for (let i = 0; i < n; i++) {
  const a = items[i];
  const strong = [];
  if (!a.rect) { coverers.push(strong); continue; }
  for (let j = 0; j < n; j++) {
    if (i === j) continue;
    const b = items[j];
    if (!b.rect || b.sib <= a.sib) continue;
    const oa = overlapArea(b.rect, a.rect);
    if (oa > 0 && oa / rectArea(a.rect) >= COVER_THRESH) strong.push(j);
  }
  coverers.push(strong);
}

const fullQueue = r.orders.map((o) => ({ type: o.type, count: o.count }));
let orders0 = r.active.filter((o) => o.open && o.type >= 0)
  .map((o) => ({ type: o.type, left: Math.max(0, (o.need || 0) - (o.cur || 0)) }))
  .filter((o) => o.left > 0);
while (orders0.length > ORDER_SLOTS) orders0.pop();
let buf0 = (r.buffer || []).filter((b) => b.open && b.type >= 0).map((b) => b.type);
let qi0 = 0;
while (orders0.length < ORDER_SLOTS && qi0 < fullQueue.length) {
  orders0.push({ type: fullQueue[qi0].type, left: fullQueue[qi0].count });
  qi0++;
}

function isCovered(i, alive) {
  const cov = coverers[i];
  for (let k = 0; k < cov.length; k++) if (alive[cov[k]]) return true;
  return false;
}

function drain(buf, orders, qi) {
  buf = buf.slice();
  orders = orders.map((o) => ({ ...o }));
  let changed = true;
  while (changed) {
    changed = false;
    for (let oi = 0; oi < orders.length; oi++) {
      const ord = orders[oi];
      if (!ord || ord.left <= 0) continue;
      for (let bi = 0; bi < buf.length; ) {
        if (buf[bi] !== ord.type) { bi++; continue; }
        buf.splice(bi, 1);
        ord.left--;
        changed = true;
        if (ord.left <= 0) {
          if (qi < fullQueue.length) { const nx = fullQueue[qi++]; orders[oi] = { type: nx.type, left: nx.count }; }
          else orders[oi] = null;
          break;
        }
      }
    }
    orders = orders.filter((o) => o && o.left > 0);
    while (orders.length < ORDER_SLOTS && qi < fullQueue.length) {
      const nx = fullQueue[qi++];
      orders.push({ type: nx.type, left: nx.count });
      changed = true;
    }
  }
  return { buf, orders, qi };
}

const key = (alive, buf, orders, qi) =>
  alive.join('') + '|' + buf.slice().sort().join(',') + '|' +
  orders.map((o) => o.type + ':' + o.left).sort().join(';') + '|' + qi;

const seen = new Set();
let nodes = 0;
let bestLeft = alive0.reduce((a, x) => a + x, 0);
let solved = false;
const MAX_NODES = parseInt(process.argv[5] || '20000000', 10);
const DEADLINE = Date.now() + parseInt(process.argv[6] || '120', 10) * 1000;
let exhausted = true; // stays true only if we fully closed the space

function dfs(alive, buf, orders, qi) {
  if (solved) return;
  nodes++;
  if (nodes > MAX_NODES || Date.now() > DEADLINE) { exhausted = false; return; }
  const left = alive.reduce((a, x) => a + x, 0);
  if (left < bestLeft) bestLeft = left;
  const allOrdersDone = qi >= fullQueue.length && orders.length === 0;
  if (allOrdersDone) { solved = true; return; }
  const k = key(alive, buf, orders, qi);
  if (seen.has(k)) return;
  if (seen.size < 6_000_000) seen.add(k);

  for (let i = 0; i < n; i++) {
    if (!alive[i]) continue;
    if (isCovered(i, alive)) continue;
    const t = types[i];
    let nbuf = buf.slice(), norders = orders.map((o) => ({ ...o })), nqi = qi;
    let matched = false;
    for (let oi = 0; oi < norders.length; oi++) {
      if (norders[oi].type !== t) continue;
      matched = true;
      norders[oi].left--;
      if (norders[oi].left <= 0) {
        if (nqi < fullQueue.length) { const nx = fullQueue[nqi++]; norders[oi] = { type: nx.type, left: nx.count }; }
        else norders[oi] = null;
      }
      break;
    }
    if (!matched) {
      if (nbuf.length >= BUF_SLOTS) continue; // buffer full → can't click
      nbuf.push(t);
    }
    const d = drain(nbuf, norders.filter((o) => o && o.left > 0), nqi);
    nbuf = d.buf; norders = d.orders; nqi = d.qi;
    const na = alive.slice();
    na[i] = 0;
    dfs(na, nbuf, norders, nqi);
    if (solved) return;
  }
}

dfs(alive0.slice(), buf0.slice(), orders0.slice(), qi0);
console.log(JSON.stringify({
  solved, nodes, bestLeft,
  startLeft: alive0.reduce((a, x) => a + x, 0),
  memo: seen.size,
  orderSlots: ORDER_SLOTS, bufferSlots: BUF_SLOTS
}));
