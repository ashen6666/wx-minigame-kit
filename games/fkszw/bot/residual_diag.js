// residual_diag.js — explain WHY the best residual (33 items) cannot progress.
'use strict';
const fs = require('fs');
const path = require('path');
const file = process.argv[2] || path.join(process.env.TEMP, 'lv30_resid.json');
const r = JSON.parse(fs.readFileSync(file, 'utf8'));

const COVER_THRESH = 0.045;
function rectArea(a) { return Math.max(0, a.w) * Math.max(0, a.h); }
function overlapArea(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (x1 - x0) * (y1 - y0);
}

const items = r.items;
const alive = items.map((it, i) => ({ ...it, _i: i })).filter((it) => it.state === 0);
const byIdx = {};
alive.forEach((it) => { byIdx[it._i] = it; });

// For each alive item, is it covered by another alive item with higher sib?
function covered(it) {
  for (const o of alive) {
    if (o._i === it._i) continue;
    if (!o.rect || !it.rect) continue;
    if (o.sib <= it.sib) continue; // only higher sib covers lower
    const oa = overlapArea(o.rect, it.rect);
    if (oa / rectArea(it.rect) >= COVER_THRESH) return o;
  }
  return null;
}

const need = {};
r.active.forEach((o) => { need[o.type] = (need[o.type] || 0) + o.need; });

console.log('=== residual:', alive.length, 'items, active orders:', JSON.stringify(r.active));
for (const t of Object.keys(need)) {
  const ofT = alive.filter((it) => String(it.type) === t);
  const free = ofT.filter((it) => !covered(it));
  console.log(`type ${t}: need ${need[t]}, on board ${ofT.length}, CLICKABLE(free) ${free.length}` +
    (free.length ? '' : '  <-- ALL COVERED (deadlock)'));
  ofT.forEach((it) => {
    const c = covered(it);
    console.log(`   item#${it._i} type ${t} ${c ? 'covered by #' + c._i + ' (type ' + c.type + ')' : 'FREE'}`);
  });
}
console.log('buffer:', JSON.stringify(r.buffer.map((b) => b.type)));
