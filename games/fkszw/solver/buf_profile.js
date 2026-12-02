// 计算一份 plan 执行过程中的缓存水位曲线（峰值、各水位步数）
const fs = require('fs');
const board = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const doc = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const plan = doc.plan;
const ORD = doc.config.orderSlots != null ? doc.config.orderSlots : 3;
const BUF = doc.config.bufferSlots != null ? doc.config.bufferSlots : 6;
const queue = (board.orders || []).map((o) => ({ type: o.type, left: o.count }));
let qi = board.orderIndex || 0;
let orders = [];
while (orders.length < ORD && qi < queue.length) { orders.push({ ...queue[qi] }); qi++; }
let buf = [];
let peak = 0;
const occ = [];
const hist = {};
function drain() {
  let ch = true;
  while (ch) {
    ch = false;
    for (let k = 0; k < orders.length; k++) {
      const o = orders[k];
      if (!o) continue;
      for (let bi = 0; bi < buf.length; ) {
        if (buf[bi] !== o.type) { bi++; continue; }
        buf.splice(bi, 1); o.left--; ch = true;
        if (o.left <= 0) {
          if (qi < queue.length) { const nx = queue[qi++]; orders[k] = { type: nx.type, left: nx.count }; }
          else orders[k] = null;
          break;
        }
      }
    }
    orders = orders.filter((o) => o && o.left > 0);
    while (orders.length < ORD && qi < queue.length) { orders.push({ ...queue[qi] }); qi++; ch = true; }
  }
}
for (const p of plan) {
  let matched = false;
  for (const o of orders) if (o.type === p.type && o.left > 0) { o.left--; matched = true; break; }
  if (!matched && p.kind !== 'photo') {
    if (buf.length >= BUF) { console.log('BUF-OVERFLOW at step', occ.length, 'type', p.type); process.exit(1); }
    buf.push(p.type);
  }
  drain();
  occ.push(buf.length);
  hist[buf.length] = (hist[buf.length] || 0) + 1;
  peak = Math.max(peak, buf.length);
}
console.log('BUF used:', BUF, 'peak:', peak, 'stepsAt(>=6):', occ.filter((x) => x >= 6).length, 'hist:', JSON.stringify(hist));
