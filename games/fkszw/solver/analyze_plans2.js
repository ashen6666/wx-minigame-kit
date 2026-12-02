'use strict';
// 简化重放：直接从 plan 序列提取每个囤放的滞留与波次距离（不依赖引擎模拟）
// park(t) → 找 plan 中下一次 kind=order&type=t 的步 = 排空；
// 波次距离 = 从当前订单消费进度起，orders 数组里 t 首次出现是第几波之后。
const fs = require('fs');
const path = require('path');
const PLAN_DIR = path.join(__dirname, '..', 'bot', 'plans');

const rows = [];
for (const f of fs.readdirSync(PLAN_DIR)) {
  if (!f.endsWith('.json')) continue;
  let j, b;
  try {
    j = JSON.parse(fs.readFileSync(path.join(PLAN_DIR, f), 'utf8'));
    if (!j.solved || !Array.isArray(j.plan)) continue;
    b = JSON.parse(fs.readFileSync(j.boardFile, 'utf8'));
  } catch (e) { continue; }
  const plan = j.plan;
  const orders = b.orders || [];
  const orderSlots = (j.config || {}).orderSlots || 2;
  let qi = b.orderIndex || 0;
  let avail = orderSlots; // 可用订单槽
  const clicksByType = {}; // type -> queue of plan idx (order clicks)
  plan.forEach((p, i) => { if (p.kind === 'order') (clicksByType[p.type] = clicksByType[p.type] || []).push(i); });
  const consumed = {}; // type -> count of clicks consumed to advance waves
  // 按 plan 顺序推进订单队列
  let parks = 0;
  const dwells = [];
  const waveDists = [];
  const bufAt = [];
  let buf = [];
  let orderWaveOpen = 0; // 已开启波次数
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i];
    if (p.kind === 'buffer') {
      parks++;
      buf.push({ type: p.type, at: i });
      bufAt.push(buf.length);
      // 波次距离：qi 之后 t 首次出现
      let wd = 0;
      for (let k = qi; k < orders.length; k++) {
        if (orders[k].type === p.type) { wd = k - qi + 1; break; }
      }
      waveDists.push(wd); // 0 = 已无此波次（照片类?）
    } else if (p.kind === 'order') {
      // 排空同 type 最早囤放? 策略未知——记录最近一次同 type 囤放作为滞留样本
      // 找 plan 里此前最近的同 type buffer
      for (let k = buf.length - 1; k >= 0; k--) {
        if (buf[k].type === p.type) { dwells.push(i - buf[k].at); buf.splice(k, 1); break; }
      }
      // 推进订单队列: 一次点击=完成一单? 用 orders count 近似: 每次order点击消费当前队列头一个"未完成"波
      // 简化: 每完成 orderSlots 个点击推进 qi（观察值）
      consumed[p.type] = (consumed[p.type] || 0) + 1;
    }
  }
  const sortN = (a) => a.slice().sort((x, y) => x - y);
  const med = (a) => (a.length ? sortN(a)[a.length >> 1] : 0);
  rows.push({
    lv: b.level, f, items: (b.items || []).length, steps: plan.length,
    parks, parkPct: +(100 * parks / plan.length).toFixed(1),
    medDwell: med(dwells), maxDwell: dwells.length ? Math.max(...dwells) : 0,
    p90Dwell: dwells.length ? sortN(dwells)[Math.floor(dwells.length * 0.9)] : 0,
    far3: waveDists.filter((x) => x >= 3).length,
    far5: waveDists.filter((x) => x >= 5).length,
    maxBuf: bufAt.length ? Math.max(...bufAt) : 0,
    bufSlots: (j.config || {}).bufferSlots, openBuf: (j.config || {}).openBufferSlots
  });
}
rows.sort((a, b) => (a.lv - b.lv) || (a.items - b.items));
console.log('lv  items steps parks %park dwellMed p90 max far3 far5 bufMax slots');
for (const r of rows) {
  console.log(
    String(r.lv).padStart(3) + String(r.items).padStart(6) + String(r.steps).padStart(6) + String(r.parks).padStart(6) +
    String(r.parkPct).padStart(6) + String(r.medDwell).padStart(9) + String(r.p90Dwell).padStart(4) + String(r.maxDwell).padStart(4) +
    String(r.far3).padStart(5) + String(r.far5).padStart(5) + String(r.maxBuf).padStart(7) + `   ${r.bufSlots}/${r.openBuf}`
  );
}
console.log('\n=== 关卡画像 ===');
const byLv = {};
for (const r of rows) (byLv[r.lv] = byLv[r.lv] || []).push(r);
const med2 = (a) => { const v = a.slice().sort((x, y) => x - y); return v.length ? v[v.length >> 1] : 0; };
for (const lv of Object.keys(byLv).sort((a, b) => a - b)) {
  const g = byLv[lv];
  console.log(
    `lv${String(lv).padStart(2)} x${String(g.length).padStart(2)} %park ${med2(g.map((x) => x.parkPct))}` +
    `  dwell中位 ${med2(g.map((x) => x.medDwell))} dwell_p90 ${med2(g.map((x) => x.p90Dwell))}` +
    `  far3 ${med2(g.map((x) => x.far3))} far5 ${med2(g.map((x) => x.far5))}` +
    `  bufMax ${Math.max(...g.map((x) => x.maxBuf))}`
  );
}
