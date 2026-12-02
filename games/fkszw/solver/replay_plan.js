'use strict';
// 离线重放：把 11-28 解出的 plan 执行到 11-29 失败板面（同一底板平移）
// 跨局匹配：同 id 实例按 (x 升序,y 升序) 排序对齐（布局为水平平移）
const fs = require('fs');
const { prepareGeometry, isCoveredPoly } = require('./cover_poly');

const [boardFile, planFile, refFile] = process.argv.slice(2);
const board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
const refBoard = JSON.parse(fs.readFileSync(refFile, 'utf8'));
const doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const plan = doc.plan;
const items = board.items;
const refItems = refBoard.items;
const n = items.length;
const geo = prepareGeometry(items);

// 建立 ref-index → target-index 映射：按 id 分组，各组内按 (x,y) 排序对齐
const group = (arr) => {
  const m = new Map();
  arr.forEach((x, i) => {
    const r = x.rect || { x: 0, y: 0 };
    if (!m.has(x.id)) m.set(x.id, []);
    m.get(x.id).push({ i, r });
  });
  for (const g of m.values()) g.sort((a, b) => a.r.x - b.r.x || a.r.y - b.r.y);
  return m;
};
const gmRef = group(refItems);
const gmTgt = group(items);
const refToTgt = new Map(); // refIndex -> targetIndex
for (const [id, refList] of gmRef) {
  const tgtList = gmTgt.get(id) || [];
  refList.forEach((r, k) => {
    if (tgtList[k]) refToTgt.set(r.i, tgtList[k].i);
  });
}
// ref uid（id#refIndex）→ target index
const refUidIdx = new Map();
refItems.forEach((x, i) => refUidIdx.set(x.uid || x.id, i));

const uidIdx = new Map();
items.forEach((it, i) => {
  if (!uidIdx.has(it.uid || it.id)) uidIdx.set(it.uid || it.id, i);
});
const tidx = (p) => {
  const ri = refUidIdx.get(p.uid || p.id);
  if (ri != null && refToTgt.has(ri)) return refToTgt.get(ri);
  return uidIdx.get(p.uid || p.id);
};
console.log(`[xmap] matched ${refToTgt.size}/${refItems.length} items across boards`);

const types = items.map((x) => x.type | 0);
const isPhoto = items.map((x) => (String(x.id || '').indexOf('photo') === 0 ? 1 : 0));
const orderSlots = doc.config && doc.config.orderSlots != null ? doc.config.orderSlots : (board.openOrderSlots || board.orderSlots || 2);
const openBuf = board.openBufferSlots || board.bufferSlots || 5;
const bufferSlots = doc.config && doc.config.bufferSlots != null ? doc.config.bufferSlots : Math.max(0, openBuf - 1);
const fullQueue = (board.orders || []).map((o) => ({ type: o.type, count: o.count }));
let qCur = board.orderIndex || 0;
let ordersCur = (board.active || [])
  .filter((o) => o.open && o.type >= 0)
  .map((o) => ({ type: o.type, left: Math.max(0, (o.need || 0) - (o.cur || 0)) }))
  .filter((o) => o.left > 0);
while (ordersCur.length > orderSlots) ordersCur.pop();
while (ordersCur.length < orderSlots && qCur < fullQueue.length) {
  ordersCur.push({ type: fullQueue[qCur].type, left: fullQueue[qCur].count });
  qCur++;
}
let bufCur = (board.buffer || []).map((b) => b.type).filter((t) => t >= 0);

const alive = new Uint8Array(n).fill(1);
items.forEach((x, i) => { if ((x.state || 0) !== 0) alive[i] = 0; });
function coveredNow(i) { return isCoveredPoly(i, alive, geo); }
function drain() {
  let changed = true;
  while (changed) {
    changed = false;
    for (let oi = 0; oi < ordersCur.length; oi++) {
      const ord = ordersCur[oi];
      if (!ord || ord.left <= 0) continue;
      for (let bi = 0; bi < bufCur.length; ) {
        if (bufCur[bi] !== ord.type) { bi++; continue; }
        bufCur.splice(bi, 1); ord.left--; changed = true;
        if (ord.left <= 0) {
          if (qCur < fullQueue.length) { const nx = fullQueue[qCur++]; ordersCur[oi] = { type: nx.type, left: nx.count }; }
          else ordersCur[oi] = null;
          break;
        }
      }
    }
    ordersCur = ordersCur.filter((o) => o && o.left > 0);
    while (ordersCur.length < orderSlots && qCur < fullQueue.length) {
      const nx = fullQueue[qCur++]; ordersCur.push({ type: nx.type, left: nx.count }); changed = true;
    }
  }
}
let left = 0; alive.forEach((a) => { if (a) left++; });
let failAt = -1, failWhy = '', skipped = 0;
let bufPeak = 0; const bufHist = {};
for (let step = 0; step < plan.length; step++) {
  const p = plan[step];
  const i = tidx(p);
  if (i == null || !alive[i]) { skipped++; continue; }
  if (coveredNow(i)) { failAt = step; failWhy = 'covered:' + p.uid + '->' + items[i].uid; break; }
  const t = types[i];
  let matched = false;
  // BUGFIX: photos never fulfill orders (gallery removal). Match the solver's
  // corrected semantics or replays mis-count type-1 ("长裤") orders.
  if (!isPhoto[i]) for (const o of ordersCur) if (o.type === t && o.left > 0) { o.left--; matched = true; break; }
  alive[i] = 0; left--;
  if (!matched && !isPhoto[i]) {
    if (bufCur.length >= bufferSlots) { failAt = step; failWhy = `buf-full:${p.uid} t${t} step${step}`; break; }
    bufCur.push(t);
  }
  if (bufCur.length > bufPeak) bufPeak = bufCur.length;
  bufHist[bufCur.length] = (bufHist[bufCur.length] || 0) + 1;
  for (let oi = 0; oi < ordersCur.length; oi++) {
    if (ordersCur[oi].left <= 0) {
      if (qCur < fullQueue.length) { const nx = fullQueue[qCur++]; ordersCur[oi] = { type: nx.type, left: nx.count }; }
      else ordersCur[oi] = { type: -1, left: 0 };
    }
  }
  ordersCur = ordersCur.filter((o) => o.type >= 0 && o.left > 0);
  while (ordersCur.length < orderSlots && qCur < fullQueue.length) {
    const nx = fullQueue[qCur++]; ordersCur.push({ type: nx.type, left: nx.count });
  }
  drain();
}
console.log(`\n[replay] plan=${plan.length} failAt=${failAt}(${failWhy || 'none'}) left=${left} skipped=${skipped}`);
console.log(`[replay] q=${qCur}/${fullQueue.length} active=${ordersCur.length} buf=${bufCur.length} bufPeak=${bufPeak} hist=${JSON.stringify(bufHist)}`);
const win = failAt < 0 && qCur >= fullQueue.length && ordersCur.length === 0;
console.log('[replay] WIN:', win);
process.exit(win ? 0 : 2);
