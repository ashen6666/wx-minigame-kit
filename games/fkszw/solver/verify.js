#!/usr/bin/env node
/**
 * Independent plan replay.
 * Prefers poly-sampled cover (same as solve.js); falls back to dump/AABB coverers.
 *
 *   node verify.js board.json plan.json
 */
'use strict';

const fs = require('fs');
const { prepareGeometry, isCoveredPoly } = require('./cover_poly');

const COVER_THRESH = 0.20;

function rectArea(r) {
  return Math.max(0, r.w) * Math.max(0, r.h);
}
function overlapArea(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

function buildCoverersAABB(items) {
  const n = items.length;
  const coverers = Array.from({ length: n }, () => []);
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
    const strong = [];
    const weak = [];
    for (let j = 0; j < n; j++) {
      if (i === j || !items[j].rect || items[j].sib <= a.sib) continue;
      const oa = overlapArea(items[j].rect, a.rect);
      if (oa <= 0) continue;
      weak.push(j);
      if (oa / rectArea(a.rect) >= COVER_THRESH) strong.push(j);
    }
    coverers[i] = strong.length ? strong : weak;
  }
  return coverers;
}

function drain(buf, orders, Q, qi, orderSlots) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let oi = 0; oi < orders.length; oi++) {
      const ord = orders[oi];
      if (!ord || ord.left <= 0) continue;
      for (let bi = 0; bi < buf.length; ) {
        if (buf[bi] !== ord.type) {
          bi++;
          continue;
        }
        buf.splice(bi, 1);
        ord.left--;
        changed = true;
        if (ord.left <= 0) {
          if (qi < Q.length) {
            orders[oi] = { type: Q[qi].type, left: Q[qi].count };
            qi++;
          } else orders[oi] = null;
          break;
        }
      }
    }
    orders = orders.filter((o) => o && o.left > 0);
    while (orders.length < orderSlots && qi < Q.length) {
      orders.push({ type: Q[qi].type, left: Q[qi].count });
      qi++;
      changed = true;
    }
  }
  return { buf, orders, qi };
}

function main() {
  const board = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const planDoc = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const items = board.items;
  const n = items.length;
  const geo = prepareGeometry(items);
  const usePoly = geo.polyCount >= Math.floor(n * 0.8);
  const coverers = usePoly ? null : buildCoverersAABB(items);

  const orderSlots = (planDoc.config && planDoc.config.orderSlots) || board.openOrderSlots || 2;
  // usable slots already in plan config
  const bufferSlots =
    (planDoc.config && planDoc.config.bufferSlots) != null
      ? planDoc.config.bufferSlots
      : Math.max(0, (board.openBufferSlots || 5) - 1);
  const Q = (board.orders || []).map((o) => ({ type: o.type, count: o.count }));
  let qi = board.orderIndex || 0;
  let orders = (board.active || [])
    .filter((o) => o.open && o.type >= 0)
    .map((o) => ({ type: o.type, left: Math.max(0, o.need - o.cur) }))
    .filter((o) => o.left > 0);
  while (orders.length > orderSlots) orders.pop();
  while (orders.length < orderSlots && qi < Q.length) {
    orders.push({ type: Q[qi].type, left: Q[qi].count });
    qi++;
  }
  let buf = [];
  for (const b of board.buffer || []) {
    if (!b.open) continue;
    if (buf.length >= bufferSlots) break;
    if (b.type >= 0) buf.push(b.type);
  }
  ({ buf, orders, qi } = drain(buf, orders, Q, qi, orderSlots));

  const alive = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (!items[i].state) alive[i] = 1;

  const plan = planDoc.plan || [];
  for (let step = 0; step < plan.length; step++) {
    const p = plan[step];
    const m = p.n;
    if (!alive[m]) {
      console.error('FAIL step', step, 'item already gone', p);
      process.exit(1);
    }
    if (usePoly) {
      if (isCoveredPoly(m, alive, geo)) {
        console.error('FAIL step', step, 'covered(poly)', p);
        process.exit(1);
      }
    } else {
      for (const c of coverers[m]) {
        if (alive[c]) {
          console.error('FAIL step', step, 'covered', p, 'by', items[c].uid);
          process.exit(1);
        }
      }
    }
    alive[m] = 0;
    let matched = false;
    for (let oi = 0; oi < orders.length; oi++) {
      if (orders[oi].type !== items[m].type) continue;
      matched = true;
      orders[oi].left--;
      if (orders[oi].left <= 0) {
        if (qi < Q.length) {
          orders[oi] = { type: Q[qi].type, left: Q[qi].count };
          qi++;
        } else orders[oi] = null;
      }
      break;
    }
    if (!matched) {
      if (buf.length >= bufferSlots) {
        console.error('FAIL step', step, 'buffer full', p);
        process.exit(1);
      }
      buf.push(items[m].type);
    }
    ({ buf, orders, qi } = drain(buf, orders.filter((o) => o && o.left > 0), Q, qi, orderSlots));
  }

  let left = 0;
  for (let i = 0; i < n; i++) if (alive[i]) left++;
  console.log(
    JSON.stringify({
      result: left === 0 ? 'WIN' : 'LEFT',
      steps: plan.length,
      left,
      buf: buf.length,
      coverMode: usePoly ? 'poly-sample' : 'aabb',
      orders
    })
  );
  process.exit(left === 0 ? 0 : 2);
}

main();
