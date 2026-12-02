#!/usr/bin/env node
'use strict';
/**
 * tutorial_sim.js — Phase A: 离线重放 plan → 每步棋盘状态帧序列
 *
 * 状态语义与 solver/solve.js clickItem + solver/replay_plan.js 完全一致：
 *   - 点击未压件：type 匹配 active 订单 → 扣进度；不匹配 → 进缓存
 *     （缓存封顶 usable=openBuf-1，第 openBuf 格致命格永不占）；
 *     照片件(id 以 photo 开头) → 图鉴直收，永不匹配订单、不进缓存。
 *   - 订单完成 → 队列补下一波；缓存自动 drain 回箱。
 *   - 覆盖 = cover_poly.isCoveredPoly（与客户端同模型的离线近似）。
 * 胜利 = 全部波次消耗完且无未完成 active 订单（允许场上剩杂物）。
 *
 * 输出 sims/lv<N>_sim.json：
 *   items[]  静态表（index 即位图位序：name/type/sib/cx/cy/poly?）
 *   frames[] 每步：{ step, target(index), kind, a:base64(alive位图),
 *            c:base64(该步点击前 covered位图), o:orders, q, b:buffer,
 *            ev:[事件] }  —— 位图为点击前状态，点击后=下一帧的 a。
 *
 * 用法: node tutorial_sim.js <plan.json> [out.json]
 */
const fs = require('fs');
const path = require('path');
const { prepareGeometry, isCoveredPoly } = require('../../solver/cover_poly');

function b64bits(arr, n) {
  const buf = Buffer.alloc(Math.ceil(n / 8));
  for (let i = 0; i < n; i++) if (arr[i]) buf[i >> 3] |= 1 << (i & 7);
  return buf.toString('base64');
}
function parseArgs() {
  const a = process.argv.slice(2);
  if (!a[0]) {
    console.error('用法: node tutorial_sim.js <plan.json> [out.json]');
    process.exit(1);
  }
  return a;
}

const [planFile, outFileArg] = parseArgs();
const doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
const plan = doc.plan || [];
const boardPath = doc.boardFile;
if (!boardPath || !fs.existsSync(boardPath)) {
  console.error('plan.boardFile 缺失或不存在: ' + boardPath);
  process.exit(1);
}
const board = JSON.parse(fs.readFileSync(boardPath, 'utf8'));
const items = board.items;
const n = items.length;
const level = board.level || parseInt(String(doc.game || '').replace(/\D/g, ''), 10) || 0;

// ---- 静态物品表（index = board.items 顺序）----
const tbl = items.map((it, i) => ({
  i,
  uid: it.uid || it.id || String(i),
  id: it.id,
  name: it.name || '',
  type: it.type | 0,
  sib: it.sib != null ? it.sib : i,
  cx: it.rect ? +(it.rect.x + it.rect.w / 2).toFixed(1) : null,
  cy: it.rect ? +(it.rect.y + it.rect.h / 2).toFixed(1) : null,
  photo: String(it.id || '').indexOf('photo') === 0 ? 1 : 0,
}));

// ---- plan step → board index（uid 主键 + 坐标容差辅键，同 inject_plan 思路）----
const byUid = new Map();
items.forEach((it, i) => {
  const k = it.uid || it.id;
  if (k && !byUid.has(k)) byUid.set(k, i);
});
const byId = new Map();
items.forEach((it, i) => {
  if (!byId.has(it.id)) byId.set(it.id, []);
  byId.get(it.id).push(i);
});
function matchIdx(p) {
  if (p.uid != null && byUid.has(p.uid)) return byUid.get(p.uid);
  if (p.id != null && p.cx != null && byId.has(p.id)) {
    let best = -1, bd = 100; // ≤10px 容差
    for (const i of byId.get(p.id)) {
      const it = items[i];
      if (!it.rect) continue;
      const d = Math.hypot(it.rect.x + it.rect.w / 2 - p.cx, it.rect.y + it.rect.h / 2 - p.cy);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) return best;
    const list = byId.get(p.id);
    if (list.length === 1) return list[0]; // 无坐标旧 plan：唯一实例
  }
  return null;
}

// ---- 初始状态（与 solve.js/replay_plan.js 相同构造）----
const types = items.map((x) => x.type | 0);
const isPhoto = items.map((x) => (String(x.id || '').indexOf('photo') === 0 ? 1 : 0));
const orderSlots = doc.config && doc.config.orderSlots != null
  ? doc.config.orderSlots : (board.openOrderSlots || board.orderSlots || 2);
const bufferSlots = doc.config && doc.config.bufferSlots != null
  ? doc.config.bufferSlots : Math.max(0, (board.openBufferSlots || board.bufferSlots || 5) - 1);
// 显示用格子数：dump 是解锁前的原生值，plan 实际按解锁后的 usable 执行——
// 打开格数至少 usable+1（最后一格致命），否则缓存/订单显示比实战少一格
const openBuf = Math.max(board.openBufferSlots || board.bufferSlots || 5, bufferSlots + 1);
const fullQueue = (board.orders || []).map((o) => ({ type: o.type, count: o.count, name: o.name || '' }));
let qCur = board.orderIndex || 0;
let ordersCur = (board.active || [])
  .filter((o) => o.open && o.type >= 0)
  .map((o) => ({ type: o.type, left: Math.max(0, (o.need || 0) - (o.cur || 0)), need: o.need || 0 }))
  .filter((o) => o.left > 0);
while (ordersCur.length > orderSlots) ordersCur.pop();
while (ordersCur.length < orderSlots && qCur < fullQueue.length) {
  ordersCur.push({ type: fullQueue[qCur].type, left: fullQueue[qCur].count, need: fullQueue[qCur].count });
  qCur++;
}
let bufCur = (board.buffer || []).map((b) => b.type).filter((t) => t >= 0);

const alive = new Uint8Array(n).fill(1);
items.forEach((x, i) => { if ((x.state || 0) !== 0) alive[i] = 0; });
let left = 0;
alive.forEach((a) => { if (a) left++; });

// poly 覆盖率 ≥80% 用客户端同模型；否则用 solve.js 同款 AABB coverers（含 live 边/weak 回退）
const COVER_THRESH = 0.20;
const polyCount = items.filter((it) => it.poly && it.poly.length >= 3).length;
const usePoly = polyCount >= Math.floor(n * 0.8);
const geo = usePoly ? prepareGeometry(items) : null;
function rectArea(r) { return Math.max(0, r.w) * Math.max(0, r.h); }
function overlapArea(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return (x2 <= x1 || y2 <= y1) ? 0 : (x2 - x1) * (y2 - y1);
}
// 与 solve.js buildCoverers 逐行等价
const coverers = Array.from({ length: n }, () => []);
if (!usePoly) {
  for (let i = 0; i < n; i++) {
    const a = items[i];
    if (Array.isArray(a.coverers) && a.coveredLive != null) {
      coverers[i] = a.coverers.filter((j) => j !== i && j >= 0 && j < n);
      continue;
    }
    if (a.coveredLive === false) continue;
    if (!a.rect || rectArea(a.rect) <= 0) {
      for (let j = 0; j < n; j++) if (j !== i && items[j].sib > a.sib) coverers[i].push(j);
      continue;
    }
    const strong = [], weak = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const b = items[j];
      if (!b.rect || b.sib <= a.sib) continue;
      const oa = overlapArea(b.rect, a.rect);
      if (oa <= 0) continue;
      weak.push(j);
      if (oa / rectArea(a.rect) >= COVER_THRESH) strong.push(j);
    }
    coverers[i] = strong.length ? strong : weak;
  }
}
function coveredNow(k) {
  if (!alive[k]) return 1;
  if (usePoly) return isCoveredPoly(k, alive, geo) ? 1 : 0;
  const cov = coverers[k];
  for (let t = 0; t < cov.length; t++) if (alive[cov[t]]) return 1;
  return 0;
}
const orderName = new Map(fullQueue.map((o) => [o.type, o.name]));

function drain(events) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let oi = 0; oi < ordersCur.length; oi++) {
      const ord = ordersCur[oi];
      if (!ord || ord.left <= 0) continue;
      for (let bi = 0; bi < bufCur.length; ) {
        if (bufCur[bi] !== ord.type) { bi++; continue; }
        bufCur.splice(bi, 1);
        ord.left--;
        changed = true;
        if (ord.left <= 0) {
          events.push('drain-complete:' + ord.type);
          if (qCur < fullQueue.length) {
            const nx = fullQueue[qCur++];
            ordersCur[oi] = { type: nx.type, left: nx.count, need: nx.count };
          } else ordersCur[oi] = null;
          break;
        }
      }
    }
    ordersCur = ordersCur.filter((o) => o && o.left > 0);
    while (ordersCur.length < orderSlots && qCur < fullQueue.length) {
      const nx = fullQueue[qCur++];
      ordersCur.push({ type: nx.type, left: nx.count, need: nx.count });
      changed = true;
    }
  }
}

// ---- 逐步重放，记录帧 ----
const frames = [];
let failAt = -1, failWhy = '', skipped = 0, bufPeak = bufCur.length;
for (let step = 0; step < plan.length && failAt < 0; step++) {
  const p = plan[step];
  const i = matchIdx(p);
  // 点击前 covered 位图（全部存活件）
  const cov = new Uint8Array(n);
  for (let k = 0; k < n; k++) cov[k] = coveredNow(k);
  // 点击前存活位图快照（帧要显示"点这一件"，故目标必须在场）
  const aPre = b64bits(alive, n);
  if (i == null || !alive[i]) { // 照片件跨局缺失 → 跳过（同执行器语义）
    skipped++;
    frames.push({ step, target: null, skip: i == null ? 'missing' : 'dead', kind: p.kind || '', a: aPre, c: b64bits(cov, n), o: ordersCur.map((o) => ({ t: o.type, l: o.left, n: o.need })), q: qCur, b: bufCur.slice(), ev: [] });
    continue;
  }
  if (cov[i]) { failAt = step; failWhy = 'covered:' + tbl[i].uid; break; }

  const ev = [];
  const t = types[i];
  let matched = false;
  if (!isPhoto[i]) {
    for (const o of ordersCur) {
      if (o.type === t && o.left > 0) { o.left--; matched = true; break; }
    }
  }
  alive[i] = 0;
  left--;
  const kind = isPhoto[i] ? 'photo' : matched ? 'order' : 'buffer';
  if (kind === 'photo') ev.push('photo:' + t);
  if (!matched && !isPhoto[i]) {
    if (bufCur.length >= bufferSlots) { failAt = step; failWhy = 'buf-full:' + tbl[i].uid; break; }
    bufCur.push(t);
    ev.push('park:' + t);
  }
  if (bufCur.length > bufPeak) bufPeak = bufCur.length;
  // 订单完成 → 补位
  for (let oi = 0; oi < ordersCur.length; oi++) {
    if (ordersCur[oi].left <= 0) {
      const doneT = ordersCur[oi].type;
      ev.push('order-done:' + doneT + ':' + (orderName.get(doneT) || ''));
      if (qCur < fullQueue.length) {
        const nx = fullQueue[qCur++];
        ordersCur[oi] = { type: nx.type, left: nx.count, need: nx.count };
        ev.push('wave-fill:' + nx.type + ':' + (nx.name || ''));
      } else ordersCur[oi] = { type: -1, left: 0 };
    }
  }
  ordersCur = ordersCur.filter((o) => o.type >= 0 && o.left > 0);
  while (ordersCur.length < orderSlots && qCur < fullQueue.length) {
    const nx = fullQueue[qCur++];
    ordersCur.push({ type: nx.type, left: nx.count, need: nx.count });
    ev.push('wave-fill:' + nx.type + ':' + (nx.name || ''));
  }
  drain(ev);
  frames.push({
    step, target: i, kind,
    a: aPre, c: b64bits(cov, n),
    o: ordersCur.map((o) => ({ t: o.type, l: o.left, n: o.need })),
    q: qCur, b: bufCur.slice(), ev,
  });
}

const win = failAt < 0 && qCur >= fullQueue.length && ordersCur.length === 0;
const out = outFileArg || path.join(__dirname, 'sims', 'lv' + level + '_sim.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({
  game: doc.game,
  level,
  planFile: path.resolve(planFile),
  boardFile: boardPath,
  config: { orderSlots, bufferSlots, openBuf, totalWaves: fullQueue.length },
  queue: fullQueue,
  items: tbl,
  frames,
  summary: {
    steps: plan.length, executed: frames.length, skipped,
    failAt, failWhy: failWhy || null, win,
    leftAtEnd: left, bufPeak,
  },
}));
console.log('[sim] level=' + level + ' steps=' + plan.length + ' skipped=' + skipped +
  ' failAt=' + failAt + (failWhy ? '(' + failWhy + ')' : '') +
  ' left=' + left + ' bufPeak=' + bufPeak + ' WIN=' + win);
console.log('[sim] -> ' + out);
process.exit(win ? 0 : 2);
