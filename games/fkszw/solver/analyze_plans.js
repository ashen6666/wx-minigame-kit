'use strict';
// 重放所有"算法通关" plan，提取行为画像，对比第 30 关失败点。
// 每个 plan 步骤: {id,type,kind:order|buffer|photo}
// 订单队列 = board.orders 全量(2D 快照含整波)。
const fs = require('fs');
const path = require('path');

const PLAN_DIR = path.join(__dirname, '..', 'bot', 'plans');
const args = process.argv.slice(2);
const onlyLv = args.includes('--lv') ? +args[args.indexOf('--lv') + 1] : null;

function replay(plan, board, cfg) {
  const orders = (board.orders || []).map((o) => ({ type: o.type, count: o.count || 1 }));
  const orderSlots = cfg.orderSlots || 2;
  let qi = board.orderIndex || 0;
  let active = [];
  const fill = () => {
    while (active.length < orderSlots && qi < orders.length) { active.push({ ...orders[qi] }); qi++; }
  };
  fill();
  const buf = []; // {type, at}
  const stats = {
    steps: 0, parks: 0, dwells: [], waveDist: [], bufPeak: 0,
    parkWhenFull: 0, // 订单槽全占用时仍囤放
    bufAtPark: []    // 囤放时的缓存水位
  };
  for (const p of plan) {
    stats.steps++;
    if (p.kind === 'buffer') {
      stats.parks++;
      buf.push({ type: p.type, at: stats.steps });
      stats.bufPeak = Math.max(stats.bufPeak, buf.length);
      stats.bufAtPark.push(buf.length);
      if (active.length >= orderSlots) stats.parkWhenFull++;
      // 计算囤放时该 type 的波次距离（几个波次之后到达，0=已在槽）
      let wd = -1;
      for (let k = 0; k < active.length; k++) if (active[k].type === p.type) { wd = -1; break; }
      if (wd === -1) {
        let d = 1;
        for (let k = qi; k < orders.length; k++, d++) if (orders[k].type === p.type) { wd = d; break; }
      }
      if (wd > 0) stats.waveDist.push(wd);
    } else if (p.kind === 'order') {
      let slot = null;
      for (const o of active) if (o.type === p.type && o.left > 0) { slot = o; break; }
      if (slot) {
        slot.left--;
        // 排空一个囤放项（视为满足其需求之一）
        for (let k = 0; k < buf.length; k++) {
          if (buf[k].type === p.type) {
            stats.dwells.push(stats.steps - buf[k].at);
            buf.splice(k, 1);
            break;
          }
        }
        if (slot.left <= 0) { active = active.filter((o) => o.left > 0); fill(); }
      }
    }
  }
  return stats;
}

function agg(arr) {
  if (!arr.length) return { n: 0, avg: 0, max: 0 };
  const sum = arr.reduce((a, b) => a + b, 0);
  const v = arr.slice().sort((a, b) => a - b);
  return { n: v.length, avg: +(sum / v.length).toFixed(1), max: v[v.length - 1] };
}

const byLv = {};
const rows = [];
for (const f of fs.readdirSync(PLAN_DIR)) {
  if (!f.endsWith('.json')) continue;
  let j, b;
  try {
    j = JSON.parse(fs.readFileSync(path.join(PLAN_DIR, f), 'utf8'));
    if (!j.solved || !Array.isArray(j.plan)) continue;
    b = JSON.parse(fs.readFileSync(j.boardFile, 'utf8'));
  } catch (e) { continue; }
  if (onlyLv != null && b.level !== onlyLv) continue;
  const s = replay(j.plan, b, j.config || {});
  const d = agg(s.dwells, 0) ;
  const wd = s.waveDist.slice().sort((a, x) => a - x);
  rows.push({
    lv: b.level, f, items: (b.items || []).length, orders: (b.orders || []).length,
    steps: s.steps, parks: s.parks,
    parkPct: s.steps ? +(100 * s.parks / s.steps).toFixed(1) : 0,
    medDwell: s.dwells.length ? s.dwells.slice().sort((a, x) => a - x)[s.dwells.length >> 1] : 0,
    maxDwell: s.dwells.length ? Math.max(...s.dwells) : 0,
    bufPeak: s.bufPeak,
    farWaves: s.waveDist.filter((x) => x >= 3).length,
    parkWhenFull: s.parkWhenFull
  });
  (byLv[b.level] = byLv[b.level] || []).push(rows[rows.length - 1]);
}

console.log('lv   items ord steps parks %park medD maxD bufPeak far3+ fullParks');
rows.sort((a, b) => (a.lv - b.lv) || (a.items - b.items));
for (const r of rows) {
  console.log(
    String(r.lv).padEnd(4) + String(r.items).padStart(5) + String(r.orders).padStart(4) +
    String(r.steps).padStart(6) + String(r.parks).padStart(6) + String(r.parkPct).padStart(6) +
    String(r.medDwell).padStart(6) + String(r.maxDwell).padStart(5) + String(r.bufPeak).padStart(8) +
    String(r.farWaves).padStart(6) + String(r.parkWhenFull).padStart(10)
  );
}
console.log('\n=== 按关卡画像 (中位数) ===');
const med = (arr) => { const v = arr.slice().sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 0; };
for (const lv of Object.keys(byLv).sort((a, b) => a - b)) {
  const g = byLv[lv];
  console.log(
    `lv${String(lv).padStart(2)} x${String(g.length).padStart(2)}  items~${med(g.map((x) => x.items))}` +
    `  %park ${med(g.map((x) => x.parkPct))}  medDwell ${med(g.map((x) => x.medDwell))}` +
    `  maxDwell ${Math.max(...g.map((x) => x.maxDwell))}  bufPeak ${med(g.map((x) => x.bufPeak))}` +
    `  深度囤(≥3波) ${med(g.map((x) => x.farWaves))}次  槽满仍囤 ${med(g.map((x) => x.parkWhenFull))}次`
  );
}
