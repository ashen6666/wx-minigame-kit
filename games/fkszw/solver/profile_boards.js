'use strict';
// 盘面结构画像：区分"算法易解"与"30关型死锁"的结构特征
const fs = require('fs');
const path = require('path');
const PLAN_DIR = path.join(__dirname, '..', 'bot', 'plans');

const seen = new Map(); // lv -> best board (by items desc)
for (const f of fs.readdirSync(PLAN_DIR)) {
  if (!f.endsWith('.json')) continue;
  let j, b;
  try {
    j = JSON.parse(fs.readFileSync(path.join(PLAN_DIR, f), 'utf8'));
    if (!j.solved) continue;
    b = JSON.parse(fs.readFileSync(j.boardFile, 'utf8'));
  } catch (e) { continue; }
  const key = b.level;
  if (!seen.has(key) || (b.items || []).length > (seen.get(key).items || []).length) seen.set(key, b);
}
// 追加失败板面
for (const bf of process.argv.slice(2)) {
  try {
    const b = JSON.parse(fs.readFileSync(bf, 'utf8'));
    b.__fail = true;
    seen.set('FAIL-' + b.level, b);
  } catch (e) {}
}

function profile(b) {
  const items = b.items || [];
  const orders = b.orders || [];
  const types = new Set(items.map((i) => i.type));
  const ot = new Set(orders.map((o) => o.type));
  const needByType = {};
  orders.forEach((o) => (needByType[o.type] = (needByType[o.type] || 0) + (o.count || 1)));
  const supplyByType = {};
  items.forEach((i) => (supplyByType[i.type] = (supplyByType[i.type] || 0) + 1));
  // 重复波次（同一 type 分成多波到达 => 中间必须靠缓存腾挪）
  const waveCount = {};
  orders.forEach((o) => (waveCount[o.type] = (waveCount[o.type] || 0) + 1));
  const dupWaves = Object.values(waveCount).filter((c) => c > 1).length;
  // 囤放压力：在任意前缀里，"已揭示但未开始消费的订单需求量" vs 缓存容量
  const n = orders.length;
  // 交错度：同 type 两次出现的波次索引差的中位数（小=集中，大=分散需长期囤）
  const gaps = [];
  const lastIdx = {};
  orders.forEach((o, i) => {
    if (lastIdx[o.type] != null) gaps.push(i - lastIdx[o.type]);
    lastIdx[o.type] = i;
  });
  gaps.sort((a, x) => a - x);
  // 类型间隔：同一类型相邻波次跨越的平均步长 / 总波次
  const spanRatio = gaps.length ? gaps.reduce((a, x) => a + x, 0) / gaps.length / n : 0;
  return {
    lv: b.level, items: items.length, waves: n,
    types: types.size, ot: ot.size,
    itemsPerType: +(items.length / Math.max(1, types.size)).toFixed(1),
    wavesPerType: +(n / Math.max(1, ot.size)).toFixed(2),
    dupWaves,
    gapMed: gaps.length ? gaps[gaps.length >> 1] : 0,
    gapMax: gaps.length ? gaps[gaps.length - 1] : 0,
    spanRatio: +spanRatio.toFixed(2),
    supplyMismatch: Object.keys(needByType).filter((t) => supplyByType[t] !== needByType[t]).length,
    unsupplied: Object.keys(needByType).filter((t) => !supplyByType[t]).length,
    fail: !!b.__fail
  };
}

const rows = [...seen.entries()]
  .map(([k, b]) => profile(b))
  .sort((a, b) => (b.fail ? 1 : 0) - (a.fail ? 1 : 0) || a.lv - b.lv);
console.log('lv    items waves types n/T w/T dup gapMed gapMax span mismatch');
for (const r of rows) {
  console.log(
    (r.fail ? '*' + r.lv : String(r.lv)).padEnd(6) + String(r.items).padStart(5) + String(r.waves).padStart(6) +
    String(r.types).padStart(6) + String(r.itemsPerType).padStart(6) + String(r.wavesPerType).padStart(6) +
    String(r.dupWaves).padStart(5) + String(r.gapMed).padStart(8) + String(r.gapMax).padStart(7) +
    String(r.spanRatio).padStart(7) + String(r.supplyMismatch).padStart(10)
  );
}
console.log('\n* = 失败盘面');
