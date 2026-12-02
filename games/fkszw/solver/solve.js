#!/usr/bin/env node
/**
 * Offline solver for 疯狂收杂物.
 *
 *   node solve.js board.json [--sec 30] [--seed N] [--out plan.json]
 *   node solve.js board.json --search-unlocks
 *
 * Model:
 *   - click uncovered item → matching open order else buffer
 *   - completing an order pulls next from queue; buffer auto-drains into matching orders
 *   - cover: higher-sib remaining item with AABB overlap ratio >= THRESH covers lower item
 *
 * Engine (sheep-style):
 *   - precomputed CSR cover graph (coverer → coverees)
 *   - incremental coverCount + clickable frontier
 *   - mutable DFS with undo (no per-node full scan / BigInt mask scans)
 *
 * Exit: 0 solved, 2 unsolvable under budget/config, 1 error
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {
  prepareGeometry,
  precomputeCoverCache,
  isCoveredPoly,
  calibrateAgainstLive
} = require('./cover_poly');

// AABB fallback only when board has no polygons.
const COVER_THRESH = 0.20;

function parseArgs(argv) {
  const a = {
    board: null,
    sec: 30,
    seed: 910000,
    out: null,
    searchUnlocks: false,
    bufferSlots: null,
    orderSlots: null
  };
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const x = args[i];
    if (x === '--sec') a.sec = parseInt(args[++i], 10) || 30;
    else if (x === '--seed') a.seed = parseInt(args[++i], 10) || 910000;
    else if (x === '--out') a.out = args[++i];
    else if (x === '--search-unlocks') a.searchUnlocks = true;
    else if (x === '--match-only') a.matchOnly = true;
    else if (x === '--buffer-slots') a.bufferSlots = parseInt(args[++i], 10);
    else if (x === '--order-slots') a.orderSlots = parseInt(args[++i], 10);
    else if (x === '--residual-out') a.residualOut = args[++i];
    else if (x === '--lookahead') a.lookahead = parseInt(args[++i], 10);
    else if (x === '--maxbuf') a.maxBuf = parseInt(args[++i], 10);
    else if (x === '--reserve') a.reserve = parseInt(args[++i], 10);
    else if (x === '--parkcap') a.parkcap = parseInt(args[++i], 10);
    else if (x === '--quota') a.quota = parseInt(args[++i], 10);
    else if (x === '--noise') a.noise = parseFloat(args[++i]);
    else if (x === '--restarts') a.restarts = parseInt(args[++i], 10);
    else if (x === '--digonly') a.digOnly = true;
    else if (x === '--rounds') a.rounds = parseInt(args[++i], 10) || 2;
    else if (x === '--digdepth') a.digDepth = parseInt(args[++i], 10) || 2;
    else if (x === '--focusw') a.focusW = parseFloat(args[++i]) || 140;
    else if (!x.startsWith('-') && !a.board) a.board = x;
  }
  return a;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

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

/** coverers[i] = indices that cover i. Prefer live edges from dump. */
function buildCoverers(items) {
  const n = items.length;
  const coverers = Array.from({ length: n }, () => []);
  let usedLive = 0;
  for (let i = 0; i < n; i++) {
    const a = items[i];
    if (Array.isArray(a.coverers) && a.coveredLive != null) {
      // Dump-time live graph (indices into items[]).
      coverers[i] = a.coverers.filter((j) => j !== i && j >= 0 && j < n);
      usedLive++;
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
  coverers._usedLive = usedLive;
  return coverers;
}

function calibrateCover(items, coverers) {
  let ok = 0;
  let bad = 0;
  let unknown = 0;
  for (let i = 0; i < items.length; i++) {
    const live = items[i].coveredLive;
    if (live == null) {
      unknown++;
      continue;
    }
    const approx = coverers[i].length > 0;
    if (approx === live) ok++;
    else bad++;
  }
  return { ok, bad, unknown };
}

/** Invert coverers → CSR: from coverer j, list of coverees. */
function buildCSR(coverers) {
  const n = coverers.length;
  const outs = Array.from({ length: n }, () => []);
  let edges = 0;
  for (let i = 0; i < n; i++) {
    const cov = coverers[i];
    for (let k = 0; k < cov.length; k++) {
      outs[cov[k]].push(i);
      edges++;
    }
  }
  const invStart = new Int32Array(n + 1);
  const invList = new Int32Array(edges);
  let p = 0;
  for (let j = 0; j < n; j++) {
    invStart[j] = p;
    const o = outs[j];
    for (let k = 0; k < o.length; k++) invList[p++] = o[k];
  }
  invStart[n] = p;
  return { invStart, invList, edges };
}

function betterBuffer(buffer, openBufferSlots) {
  const types = [];
  let seenOpen = 0;
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    if (!b.open) continue;
    if (seenOpen >= openBufferSlots) break;
    seenOpen++;
    if (b.type >= 0) types.push(b.type);
    else if (b.id) types.push(-1);
  }
  return { slots: openBufferSlots, types: types.slice() };
}

function drainBuffer(bufTypes, orders, queue, qIdx, orderSlots) {
  let changed = true;
  while (changed) {
    changed = false;
    for (let oi = 0; oi < orders.length; oi++) {
      const ord = orders[oi];
      if (!ord || ord.left <= 0) continue;
      for (let bi = 0; bi < bufTypes.length; ) {
        if (bufTypes[bi] !== ord.type) {
          bi++;
          continue;
        }
        bufTypes.splice(bi, 1);
        ord.left--;
        changed = true;
        if (ord.left <= 0) {
          if (qIdx < queue.length) {
            const nxt = queue[qIdx++];
            orders[oi] = { type: nxt.type, left: nxt.count };
          } else {
            orders[oi] = null;
          }
          changed = true;
          break;
        }
      }
    }
    orders = orders.filter((o) => o && o.left > 0);
    while (orders.length < orderSlots && qIdx < queue.length) {
      const nxt = queue[qIdx++];
      orders.push({ type: nxt.type, left: nxt.count });
      changed = true;
    }
  }
  return { bufTypes, orders, qIdx };
}

function solveBoard(board, opts) {
  const items = board.items || [];
  const n = items.length;
  if (n > 280) throw new Error('too many items: ' + n);

  const geo = prepareGeometry(items);
  const usePoly = geo.polyCount >= Math.floor(n * 0.8);
  if (usePoly) {
    const tPre = Date.now();
    const filled = precomputeCoverCache(geo, 30);
    geo.cachePrefilledMs = Date.now() - tPre;
    geo.cachePrefilled = filled;
  }

  // Fallback AABB coverers only if polys missing.
  const coverers = usePoly ? null : buildCoverers(items);
  let invStart = null;
  let invList = null;
  if (!usePoly) {
    const csr = buildCSR(coverers);
    invStart = csr.invStart;
    invList = csr.invList;
  }

  const types = new Int32Array(n);
  const sibs = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    types[i] = items[i].type | 0;
    sibs[i] = items[i].sib | 0;
  }

  // Dead types: NO order wave ever wants this type (e.g. collectible photo
  // items). Clicking one parks it in the buffer permanently. Win = all order
  // waves fulfilled; dead/extra items may stay untouched on the board.
  const waveTypes = new Set();
  for (const o of board.orders || []) waveTypes.add(o.type | 0);
  // Photo collectibles (strID "photo-*"): clicking removes them from the board
  // into the gallery — NOT the buffer, NOT an order. Free removal actions
  // (only ever a popup afterwards, which closePopups handles).
  const isPhoto = new Uint8Array(n);
  let photoCount = 0;
  for (let i = 0; i < n; i++) {
    if ((items[i].state || 0) !== 0) continue;
    if (String(items[i].id || '').indexOf('photo') === 0) {
      isPhoto[i] = 1;
      photoCount++;
    }
  }

  const orderSlots = opts.orderSlots != null ? opts.orderSlots : board.openOrderSlots || board.orderSlots || 2;
  const openBuf = board.openBufferSlots || board.bufferSlots || 5;
  const bufferSlots =
    opts.bufferSlots != null ? opts.bufferSlots : Math.max(0, openBuf - 1);

  const fullQueue = (board.orders || []).map((o) => ({ type: o.type, count: o.count }));
  const qIdx0 = board.orderIndex || 0;
  let orders0 = (board.active || [])
    .filter((o) => o.open && o.type >= 0)
    .map((o) => ({ type: o.type, left: Math.max(0, (o.need || 0) - (o.cur || 0)) }))
    .filter((o) => o.left > 0);
  while (orders0.length > orderSlots) orders0.pop();

  const bufInit = betterBuffer(board.buffer || [], board.openBufferSlots || bufferSlots);
  let buf0 = bufInit.types.filter((t) => t >= 0);
  const effectiveBufferSlots = bufferSlots;
  let qi0 = qIdx0;
  while (orders0.length < orderSlots && qi0 < fullQueue.length) {
    orders0.push({ type: fullQueue[qi0].type, left: fullQueue[qi0].count });
    qi0++;
  }
  {
    const d = drainBuffer(buf0.slice(), orders0.map((o) => ({ ...o })), fullQueue, qi0, orderSlots);
    buf0 = d.bufTypes;
    orders0 = d.orders;
    qi0 = d.qIdx;
  }

  const alive0 = new Uint8Array(n);
  let left0 = 0;
  for (let i = 0; i < n; i++) {
    if ((items[i].state || 0) === 0) {
      alive0[i] = 1;
      left0++;
    }
  }

  const coveredInit = new Uint8Array(n);
  if (usePoly) {
    for (let i = 0; i < n; i++) {
      if (!alive0[i]) {
        coveredInit[i] = 1;
        continue;
      }
      coveredInit[i] = isCoveredPoly(i, alive0, geo) ? 1 : 0;
    }
  } else {
    for (let i = 0; i < n; i++) {
      if (!alive0[i]) {
        coveredInit[i] = 1;
        continue;
      }
      let c = 0;
      const cov = coverers[i];
      for (let k = 0; k < cov.length; k++) if (alive0[cov[k]]) c++;
      coveredInit[i] = c > 0 ? 1 : 0;
    }
  }

  const calib = usePoly
    ? calibrateAgainstLive(items, geo, alive0)
    : calibrateCover(items, coverers);

  let rng = mulberry32(opts.seed >>> 0);
  const deadline = Date.now() + (opts.sec || 30) * 1000;
  const t0 = Date.now();
  let seedCur = opts.seed >>> 0;

  // ---- mutable search state ----
  const alive = new Uint8Array(n);
  const covered = new Uint8Array(n); // 1 = blocked
  const cnt = new Uint8Array(n); // AABB fallback cover-count only
  const clist = new Int32Array(n);
  const cpos = new Int32Array(n);
  let clen = 0;
  let left = 0;

  function clAdd(i) {
    if (cpos[i] >= 0) return;
    cpos[i] = clen;
    clist[clen++] = i;
  }
  function clDel(i) {
    const p = cpos[i];
    if (p < 0) return;
    const last = clist[--clen];
    clist[p] = last;
    cpos[last] = p;
    cpos[i] = -1;
  }

  // undo: for poly mode store (v, oldCovered); AABB mode stores (v, oldCnt)
  const undoCover = new Int32Array(Math.max(64, n * n * 2));
  const undoCoverTop = new Int32Array(n + 2);
  const undoClAdd = new Int32Array(Math.max(64, n * n));
  const undoClAddTop = new Int32Array(n + 2);
  const undoClDel = new Int32Array(Math.max(64, n * n));
  const undoClDelTop = new Int32Array(n + 2);
  let pathLen = 0;

  // buffer / orders undo via snapshots (small)
  let bufCur = [];
  let ordersCur = [];
  let qCur = 0;
  const snapBuf = new Array(n + 2);
  const snapOrd = new Array(n + 2);
  const snapQ = new Int32Array(n + 2);
  const isParkStep = new Uint8Array(n + 2);
  const pathItems = new Int32Array(n);

  // memo: string keys still ok at 10M+/s frontier; cap size
  const seen = new Set();
  const MEMO_CAP = 4_000_000;

  let nodes = 0;
  let bestLeft = left0;
  let solution = null;
  // Best-node snapshot for residual diagnosis (only when --residual-out given).
  let bestSnap = null;
  const wantResidual = !!opts.residualOut || !!opts.focus || !!opts.wantSnapshot;

  // candidate buffer per depth (avoid clobber)
  const candBuf = new Int32Array(n * (n + 2));
  const candScore = new Float64Array(n);

  // NOTE: item/order types are NOT bounded by 256 (lv30 has waves 302/306).
  // A bit-mask previously misclassified every type>=256 as "no order match",
  // forcing those items through the buffer as junk → false deadlock plateau.
  function orderTypeMask(orders) {
    const list = orderTypeMask._list || (orderTypeMask._list = []);
    list.length = 0;
    for (let i = 0; i < orders.length; i++) {
      const t = orders[i].type | 0;
      if (t >= 0 && list.indexOf(t) === -1) list.push(t);
    }
    return list;
  }
  function typeInMask(t, mask) {
    for (let i = 0; i < mask.length; i++) if (mask[i] === t) return true;
    return false;
  }
  // How many queue waves ahead does type t first appear? -1 = never (dead type).
  function waveDist(t) {
    for (let i = qCur; i < fullQueue.length; i++) {
      if (fullQueue[i].type === t) return i - qCur;
    }
    return -1;
  }

  // Park budget (learned from lv30 human route: only ~28 parks in a 200-move
  // game, avg occupancy 2-4/7). Count buffer pushes along the current path.
  let parkCount = 0;
  function parkBudgetHit() {
    return opts.maxBuf != null && parkCount >= opts.maxBuf;
  }
  // No-good check: does bufCur + type t (a multiset of buffer types) dominate
  // any stored dead-end rack? Dominated = "contains at least the same counts
  // of every type" → same or worse rack → prune.
  function dominatesAnyNogood(bufCur, t, nogoods) {
    for (let g = 0; g < nogoods.length; g++) {
      const ng = nogoods[g];
      if (ng.length > bufCur.length + 1) continue;
      let ok = true;
      for (const [ty, need] of ng) {
        let have = 0;
        for (let b = 0; b < bufCur.length; b++) if (bufCur[b] === ty) have++;
        if (ty === t) have++;
        if (have < need) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }
  // Directed dig: would clicking i (a PARK) open a path within 2 layers to an
  // item whose type matches an OPEN order? i covers v (v frees) or i→v→y where
  // v covers y and v itself only needs i removed. Junk parks without key value
  // are what polluted the buffer in the 33-item residual.
  // --digdepth extends the chain search (lv30 key is 15→302→24 = 3 deep).
  const DIG_DEPTH = opts.digDepth != null ? opts.digDepth : 2;
  function digsForOrderType(i, om, _depth, _extra) {
    const depth0 = _depth || 1;
    if (depth0 > DIG_DEPTH) return false;
    alive[i] = 0;
    let hit = false;
    if (usePoly) {
      const outs = geo.potOut[i];
      for (let k = 0; k < outs.length && !hit; k++) {
        const v = outs[k];
        if (v === i || !alive[v] || !covered[v]) continue;
        if (!isCoveredPoly(v, alive, geo)) {
          if (typeInMask(types[v], om)) { hit = true; break; }
          // v frees but isn't wanted — its own outs may hide a key
          if (DIG_DEPTH >= 3 && digsForOrderType(v, om, depth0 + 1)) { hit = true; break; }
          continue;
        }
        // v still covered; does removing v too free a wanted y? (i covers v)
        const outs2 = geo.potOut[v];
        for (let k2 = 0; k2 < outs2.length; k2++) {
          const y = outs2[k2];
          if (y === i || y === v || !alive[y] || !covered[y]) continue;
          alive[v] = 0;
          const frees = !isCoveredPoly(y, alive, geo);
          alive[v] = 1;
          if (frees && typeInMask(types[y], om)) { hit = true; break; }
        }
      }
    } else {
      for (let p = invStart[i]; p < invStart[i + 1] && !hit; p++) {
        const v = invList[p];
        if (v === i || !alive[v] || cnt[v] === 0 || cnt[v] === 255) continue;
        if (cnt[v] === 1) {
          if (typeInMask(types[v], om)) { hit = true; break; }
          continue;
        }
        const cov = coverers[v];
        for (let k2 = 0; k2 < cov.length; k2++) {
          const y = cov[k2];
          if (y === i || !alive[y] || cnt[y] !== 1) continue;
          if (typeInMask(types[y], om)) { hit = true; break; }
        }
      }
    }
    alive[i] = 1;
    return hit;
  }

  function stateKey() {
    // hash alive bits + buf + orders + q
    let h = 2166136261 >>> 0;
    for (let i = 0; i < n; i++) {
      if (alive[i]) {
        h ^= i + 1;
        h = Math.imul(h, 16777619);
      }
    }
    const bt = bufCur.slice().sort((a, b) => a - b);
    for (let i = 0; i < bt.length; i++) {
      h ^= bt[i] + 0x9e3779b9;
      h = Math.imul(h, 16777619);
    }
    for (let i = 0; i < ordersCur.length; i++) {
      const o = ordersCur[i];
      h ^= (o.type << 16) ^ o.left;
      h = Math.imul(h, 16777619);
    }
    h ^= qCur;
    h = Math.imul(h, 16777619);
    return (h >>> 0) + ':' + left + ':' + bufCur.length + ':' + ordersCur.map((o) => o.type + ':' + o.left).join(',');
  }

  function resetState() {
    alive.set(alive0);
    covered.set(coveredInit);
    if (!usePoly) {
      for (let i = 0; i < n; i++) {
        if (!alive0[i]) {
          cnt[i] = 255;
          continue;
        }
        let c = 0;
        const cov = coverers[i];
        for (let k = 0; k < cov.length; k++) if (alive0[cov[k]]) c++;
        cnt[i] = c > 255 ? 255 : c;
      }
    }
    left = left0;
    clen = 0;
    cpos.fill(-1);
    for (let i = 0; i < n; i++) if (alive[i] && !covered[i]) clAdd(i);
    bufCur = buf0.slice();
    ordersCur = orders0.map((o) => ({ type: o.type, left: o.left }));
    qCur = qi0;
    pathLen = 0;
    parkCount = buf0.length;
  }

  function applyNeighborCover(i, coverP, addP, delP) {
    if (usePoly) {
      const outs = geo.potOut[i];
      for (let k = 0; k < outs.length; k++) {
        const v = outs[k];
        if (!alive[v]) continue;
        const oldC = covered[v];
        const neu = isCoveredPoly(v, alive, geo) ? 1 : 0;
        if (neu === oldC) continue;
        undoCover[coverP++] = v;
        undoCover[coverP++] = oldC;
        covered[v] = neu;
        if (oldC && !neu) {
          clAdd(v);
          undoClAdd[addP++] = v;
        } else if (!oldC && neu) {
          clDel(v);
          undoClDel[delP++] = v;
        }
      }
    } else {
      for (let p = invStart[i]; p < invStart[i + 1]; p++) {
        const v = invList[p];
        if (!alive[v] || cnt[v] === 255) continue;
        undoCover[coverP++] = v;
        undoCover[coverP++] = cnt[v];
        cnt[v]--;
        const oldC = covered[v];
        const neu = cnt[v] > 0 ? 1 : 0;
        covered[v] = neu;
        if (oldC && !neu) {
          clAdd(v);
          undoClAdd[addP++] = v;
        }
      }
    }
    return { coverP, addP, delP };
  }

  function clickItem(i) {
    if (covered[i]) return false;
    alive[i] = 0;
    left--;
    clDel(i);
    covered[i] = 1;
    if (!usePoly) cnt[i] = 255;

    const coverBase = undoCoverTop[pathLen];
    const addBase = undoClAddTop[pathLen];
    const delBase = undoClDelTop[pathLen];
    let coverP = coverBase;
    let addP = addBase;
    let delP = delBase;

    const upd = applyNeighborCover(i, coverP, addP, delP);
    coverP = upd.coverP;
    addP = upd.addP;
    delP = upd.delP;
    undoCoverTop[pathLen + 1] = coverP;
    undoClAddTop[pathLen + 1] = addP;
    undoClDelTop[pathLen + 1] = delP;

    snapBuf[pathLen] = bufCur;
    snapOrd[pathLen] = ordersCur;
    snapQ[pathLen] = qCur;
    pathItems[pathLen] = i;

    const t = types[i];
    let matched = false;
    const nextOrders = ordersCur.map((o) => ({ type: o.type, left: o.left }));
    let nextBuf = bufCur.slice();
    let nextQ = qCur;
    // BUGFIX: photo collectibles carry a real item type (nType=1 "长裤").
    // In the live game clicking a photo goes to the GALLERY and never
    // decrements an order. The old order-type match ran first, so a photo
    // whose type matched an active order was booked as an order fulfilment —
    // inflating orders by 1 and forcing a spare item into the buffer.
    // Photos must never match.
    if (!isPhoto[i]) {
      for (let oi = 0; oi < nextOrders.length; oi++) {
        if (nextOrders[oi].type !== t) continue;
        matched = true;
        nextOrders[oi].left--;
        if (nextOrders[oi].left <= 0) {
          if (nextQ < fullQueue.length) {
            const nxt = fullQueue[nextQ++];
            nextOrders[oi] = { type: nxt.type, left: nxt.count };
          } else {
            nextOrders[oi] = null;
          }
        }
        break;
      }
      if (!matched) {
        if (nextBuf.length >= effectiveBufferSlots) {
          // rollback cover/frontier
          for (let p = delP - 1; p >= delBase; p--) clAdd(undoClDel[p]);
          for (let p = addP - 1; p >= addBase; p--) clDel(undoClAdd[p]);
          for (let p = coverP - 2; p >= coverBase; p -= 2) {
            const v = undoCover[p];
            const old = undoCover[p + 1];
            if (usePoly) covered[v] = old;
            else {
              cnt[v] = old;
              covered[v] = old > 0 ? 1 : 0;
            }
          }
          alive[i] = 1;
          left++;
          covered[i] = 0;
          if (!usePoly) cnt[i] = 0;
          clAdd(i);
          return false;
        }
        nextBuf.push(t);
      }
    }
    const drained = drainBuffer(nextBuf, nextOrders.filter(Boolean), fullQueue, nextQ, orderSlots);
    isParkStep[pathLen] = !matched && !isPhoto[i] ? 1 : 0;
    if (isParkStep[pathLen]) parkCount++;
    bufCur = drained.bufTypes;
    ordersCur = drained.orders;
    qCur = drained.qIdx;
    pathLen++;
    return true;
  }

  function undoClick() {
    pathLen--;
    const i = pathItems[pathLen];
    bufCur = snapBuf[pathLen];
    ordersCur = snapOrd[pathLen];
    qCur = snapQ[pathLen];

    const coverBase = undoCoverTop[pathLen];
    const coverEnd = undoCoverTop[pathLen + 1];
    const addBase = undoClAddTop[pathLen];
    const addEnd = undoClAddTop[pathLen + 1];
    const delBase = undoClDelTop[pathLen];
    const delEnd = undoClDelTop[pathLen + 1];

    for (let p = addEnd - 1; p >= addBase; p--) clDel(undoClAdd[p]);
    for (let p = delEnd - 1; p >= delBase; p--) clAdd(undoClDel[p]);
    for (let p = coverEnd - 2; p >= coverBase; p -= 2) {
      const v = undoCover[p];
      const old = undoCover[p + 1];
      if (usePoly) covered[v] = old;
      else {
        cnt[v] = old;
        covered[v] = old > 0 ? 1 : 0;
      }
    }

    alive[i] = 1;
    left++;
    covered[i] = 0;
    if (!usePoly) cnt[i] = 0;
    clAdd(i);
    if (isParkStep[pathLen]) { parkCount--; isParkStep[pathLen] = 0; }
  }

  function uncoverGain(i) {
    if (usePoly) {
      let g = 0;
      alive[i] = 0;
      const outs = geo.potOut[i];
      for (let k = 0; k < outs.length; k++) {
        const v = outs[k];
        if (alive[v] && covered[v] && !isCoveredPoly(v, alive, geo)) g++;
      }
      alive[i] = 1;
      return g;
    }
    let g = 0;
    for (let p = invStart[i]; p < invStart[i + 1]; p++) {
      const v = invList[p];
      if (alive[v] && cnt[v] === 1) g++;
    }
    return g;
  }

  function candidates(depth) {
    const base = depth * n;
    const om = orderTypeMask(ordersCur);
    let m = 0;
    const bufFull = bufCur.length >= effectiveBufferSlots;
    // USER RULES 2026-11-30 (manual lv30 play, 4th attempt WIN):
    //  same_type_group — free items of a type are collected together (avoids
    //    re-digging the same spot later);
    //  delay_wave — completing a wave NOW pulls the next queue wave into the
    //    slot; if that next type is entirely buried, prefer serving OTHER
    //    active orders first and dig that area open meanwhile;
    //  multi-round memory — opts.focus[i] weights items whose dig failed a
    //    previous round (the stuck spot gets priority next round).
    let tfree = null;
    if (!opts.matchOnly) {
      tfree = Object.create(null);
      for (let c = 0; c < clen; c++) {
        const i = clist[c];
        if (!isPhoto[i]) tfree[types[i]] = (tfree[types[i]] || 0) + 1;
      }
    }
    for (let c = 0; c < clen; c++) {
      const i = clist[c];
      const match = typeInMask(types[i], om);
      if (isPhoto[i]) {
        // Photo: free board-removal (gallery), never touches buffer. Very
        // valuable as an uncover tool — strongly preferred when it frees items.
        // Human play defers photos to the very end (they pop a dialog), so in
        // matchOnly mode we skip them unless nothing else moves.
        if (opts.matchOnly) continue;
        let sc = 9000 + uncoverGain(i) * 100 + rng() * 8;
        let q = m++;
        while (q > 0 && candScore[q - 1] < sc) {
          candScore[q] = candScore[q - 1];
          candBuf[base + q] = candBuf[base + q - 1];
          q--;
        }
        candScore[q] = sc;
        candBuf[base + q] = i;
        continue;
      }
      // Human strategy (lv30 manual replay): click order-MATCHING items first;
      // park a mismatch ONLY when (a) a buffer slot is free and (b) the type is
      // wanted by a NEAR future queue wave, so the park self-drains. Parking
      // dead types or far-future types is what previously plateaued the search.
      // Directed dig set for THIS node: active types + next 2 queue waves.
      let omN = om;
      if (opts.digOnly || opts.focus) {
        omN = om.slice();
        for (let wI = 0; wI < 2 && qCur + wI < fullQueue.length; wI++) {
          const t = fullQueue[qCur + wI].type | 0;
          if (omN.indexOf(t) === -1) omN.push(t);
        }
      }
      let dist = -1;
      if (opts.matchOnly) {
        if (!match) {
          if (bufFull) continue;
          if (parkBudgetHit()) continue;
          dist = waveDist(types[i]);
          const la = opts.lookahead != null ? opts.lookahead : 6;
          if (dist < 0 || dist > la) continue;
        }
      } else if (!match && bufFull) continue;
      // Park-budget mode: cap total parks; only near-waves and order-directed
      // digs are allowed. Mirrors the human lv30 route (low avg buffer
      // occupancy, self-draining parks) and kills the junk-pollution plateau.
      if (opts.maxBuf != null && !match) {
        if (parkBudgetHit()) continue;
        // Dig reserve: keep N slots free for key-type parks. The 33-item lv30
        // wall is a FULL buffer of junk when a 3-layer dig chain needs 2+ park
        // slots at once (15→302→24). Humans never saturate the rack.
        const reserve = opts.reserve != null ? opts.reserve : 1;
        if (bufCur.length >= effectiveBufferSlots - reserve) continue;
        const d3 = waveDist(types[i]);
        if (d3 < 0 && !digsForOrderType(i, om)) continue; // dead junk, no dig value
        if (d3 > (opts.lookahead != null ? opts.lookahead : 24) && !digsForOrderType(i, om)) continue;
      }
      // Occupancy-capped parking (targets the 33-item lv30 junk wall): when the
      // rack already holds `parkcap` items, ONLY directed digs (parking i frees
      // an item matching an OPEN order) may enter. Ordinary self-draining parks
      // at high occupancy are what pollutes the rack so the final dig chains
      // (15→302→24) have nowhere to go. Human lv30 kept occupancy ~2-4/7.
      if (!match && !opts.matchOnly && opts.parkcap != null && bufCur.length >= opts.parkcap) {
        if (!digsForOrderType(i, om)) continue;
      }
      // Same-type park quota: greedy lines saturate the rack with copies of one
      // near-wave junk type ([6,6,6,6,6,6] kill in sim_human). A near wave can
      // still be blocked behind unfilled actives, so repeated junk is not
      // self-draining. Humans cap repeats (~2) and reserve rack variety for
      // dig keys. Dig-qualified parks bypass the quota.
      if (!match && !opts.matchOnly && opts.quota != null && bufCur.length > 0) {
        let same = 0;
        for (let k = 0; k < bufCur.length; k++) if (bufCur[k] === types[i]) same++;
        if (same >= opts.quota && !digsForOrderType(i, om)) continue;
      }
      let sc = match ? 10000 : 0;
      if (opts.matchOnly && !match) sc = 7000 - dist * 300;
      // Full-DFS mode: park moves now mirror the human lv30 route — park a
      // blocker only if a NEAR future wave wants that type (self-draining),
      // avoid parking dead types unless nothing else uncovers.
      if (!match && !opts.matchOnly) {
        // NO-SPOILAGE RULE (lv30 audit 2026-11-30): every type's item count
        // equals total order demand, so a non-matching item can sit on the
        // board FOREVER at zero cost — it becomes a match when its wave
        // opens. Parking is therefore ONLY justified by dig value: clicking i
        // must uncover (within --digdepth layers) an item matching an active
        // order. The old self-draining bonus (1500-200d) rewarded parking
        // "because its future wave will drain it" — that is exactly what
        // saturated the rack ([26,6,5,5,15,26] residual). --digonly enforces
        // it as a hard filter.
        const key = digsForOrderType(i, omN);
        // focus-weighted spot from a previous failed round → always allowed
        // (user rule: dig HERE first even if it isn't a 2-layer direct dig).
        if (opts.digOnly && !key && !(opts.focus && opts.focus[i] > 0)) continue;
        const la = opts.lookahead != null ? opts.lookahead : (opts.maxBuf != null ? 24 : 6);
        const d2 = waveDist(types[i]);
        if (key) sc += 1600; // shovel value first (user rule: park = dig)
        else if (d2 >= 0 && d2 <= la) sc += 400 - d2 * 100; // mild near-wave tilt
        else if (d2 < 0) sc -= 1500;
        else if (d2 > la) sc -= 400;
      }
      // URGENCY-WEIGHTED RELEASE (user rule: "点a既完成订单又释放近期所需"):
      // count freed items by how soon their type is wanted, not just how many.
      {
        const omR = orderTypeMask(ordersCur);
        let rel = 0;
        if (usePoly) {
          const outs = geo.potOut[i];
          for (let k = 0; k < outs.length; k++) {
            const v = outs[k];
            if (v === i || !alive[v]) continue;
            alive[v] = 1;
            const wasCov = covered[v];
            alive[i] = 0;
            const frees = !isCoveredPoly(v, alive, geo);
            alive[i] = 1;
            if (!frees || !wasCov) continue;
            if (typeInMask(types[v], omR)) rel += 300; // frees an ACTIVE-order item
            else {
              const dv = waveDist(types[v]);
              if (dv === 0) rel += 150; else if (dv > 0 && dv <= 3) rel += 80; else if (dv > 3) rel += 10;
            }
          }
        } else {
          for (let p = invStart[i]; p < invStart[i + 1]; p++) {
            const v = invList[p];
            if (v === i || !alive[v] || cnt[v] !== 1) continue;
            if (typeInMask(types[v], omR)) rel += 300;
            else {
              const dv = waveDist(types[v]);
              if (dv === 0) rel += 150; else if (dv > 0 && dv <= 3) rel += 80; else if (dv > 3) rel += 10;
            }
          }
        }
        sc += rel;
      }
      sc += uncoverGain(i) * 60;
      sc += sibs[i] * 0.01;
      sc += rng() * (opts.noise != null ? opts.noise : 8);
      // prefer matching when buffer tight
      if (!match && bufCur.length >= effectiveBufferSlots - 1) sc -= 500;
      if (tfree) {
        // same_type_group (user rule): several free copies of this type exist
        // → collect them in one batch instead of re-digging the spot later.
        if (match && tfree[types[i]] >= 2) sc += 250;
        // delay_wave (user rule): finishing THIS wave right now pulls the next
        // queue wave into the slot; if that next type has no free item on the
        // board, the slot stalls → serve other orders meanwhile instead.
        if (match && ordersCur.length) {
          for (let oi = 0; oi < ordersCur.length; oi++) {
            const oo = ordersCur[oi];
            if (!oo || oo.type !== types[i] || oo.left !== 1) continue;
            if (qCur < fullQueue.length) {
              const nt = fullQueue[qCur].type | 0;
              if (!tfree[nt]) sc -= 380;
            }
            break;
          }
        }
      }
      // multi-round memory (user rule): last round(s) dead-ended around these
      // positions — weight them so the search digs there EARLIER this round.
      if (opts.focus) {
        const fw = opts.focus[i];
        if (fw) sc += fw * (opts.focusW != null ? opts.focusW : 140);
      }
      // NO-GOOD learning (user rule made hard): a previous round reached a dead
      // end with THIS rack composition. Never rebuild a rack that already lost —
      // reject a park whose resulting multiset dominates any stored nogood.
      if (!match && opts.nogoods && opts.nogoods.length) {
        if (dominatesAnyNogood(bufCur, types[i], opts.nogoods)) continue;
      }
      let q = m++;
      while (q > 0 && candScore[q - 1] < sc) {
        candScore[q] = candScore[q - 1];
        candBuf[base + q] = candBuf[base + q - 1];
        q--;
      }
      candScore[q] = sc;
      candBuf[base + q] = i;
    }
    // matchOnly tier-2: nothing matches → photos (free removal) may uncover.
    if (opts.matchOnly && m === 0) {
      for (let c = 0; c < clen; c++) {
        const i = clist[c];
        if (!isPhoto[i]) continue;
        let sc = 5000 + uncoverGain(i) * 100 + rng() * 8;
        let q = m++;
        while (q > 0 && candScore[q - 1] < sc) {
          candScore[q] = candScore[q - 1];
          candBuf[base + q] = candBuf[base + q - 1];
          q--;
        }
        candScore[q] = sc;
        candBuf[base + q] = i;
      }
    }
    return m;
  }

  function ordersDone() {
    // Game win = every order wave fulfilled (queue exhausted, none active).
    // Leftover (junk) items on the board are irrelevant — lv5 proves it.
    return ordersCur.length === 0 && qCur >= fullQueue.length;
  }

  function dfs() {
    if (solution) return true;
    if (Date.now() > deadline) return false;
    nodes++;
    if (left < bestLeft) {
      bestLeft = left;
      if (wantResidual) {
        bestSnap = {
          alive: alive.slice(),
          covered: covered.slice(),
          bufCur: bufCur.slice(),
          ordersCur: ordersCur.map((o) => (o ? { type: o.type, left: o.left } : null)),
          qCur,
          path: pathItems.slice(0, pathLen)
        };
      }
    }
    if (left === 0 || ordersDone()) {
      solution = [];
      for (let i = 0; i < pathLen; i++) {
        const idx = pathItems[i];
        solution.push({
          n: idx,
          hid: items[idx].hid || null,
          uid: items[idx].uid,
          id: items[idx].id,
          // rect center — stable identity across restarts (hid/uid drift, coords fixed)
          cx: items[idx].rect ? items[idx].rect.x + (items[idx].rect.w || 0) / 2 : null,
          cy: items[idx].rect ? items[idx].rect.y + (items[idx].rect.h || 0) / 2 : null,
          type: items[idx].type,
          name: items[idx].name,
          kind: 'step'
        });
      }
      return true;
    }

    if (seen.size < MEMO_CAP) {
      const key = stateKey();
      if (seen.has(key)) return false;
      seen.add(key);
    }

    const depth = pathLen;
    const m = candidates(depth);
    if (!m) return false;

    const base = depth * n;
    for (let k = 0; k < m; k++) {
      const i = candBuf[base + k];
      if (!alive[i] || covered[i]) continue;
      if (!clickItem(i)) continue;
      // annotate kind after click using whether type was in prior orders — approximate via plan rebuild later
      if (dfs()) return true;
      undoClick();
      if (Date.now() > deadline) return false;
    }
    return false;
  }

  // annotate kind properly by replaying once if solved
  function annotateKinds(plan) {
    // rebuild with apply simulation
    let buf = buf0.slice();
    let orders = orders0.map((o) => ({ type: o.type, left: o.left }));
    let qi = qi0;
    const rem = new Uint8Array(alive0);
    for (const step of plan) {
      const it = items[step.n];
      let matched = false;
      for (let oi = 0; oi < orders.length; oi++) {
        if (orders[oi].type !== it.type) continue;
        matched = true;
        orders[oi].left--;
        if (orders[oi].left <= 0) {
          if (qi < fullQueue.length) {
            const nxt = fullQueue[qi++];
            orders[oi] = { type: nxt.type, left: nxt.count };
          } else {
            orders[oi] = null;
          }
        }
        break;
      }
      const isPhotoStep = String(it.id || '').indexOf('photo') === 0;
      step.kind = matched ? 'order' : isPhotoStep ? 'photo' : 'buffer';
      if (!matched && !isPhotoStep) buf.push(it.type);
      rem[step.n] = 0;
      const d = drainBuffer(buf, orders.filter(Boolean), fullQueue, qi, orderSlots);
      buf = d.bufTypes;
      orders = d.orders;
      qi = d.qIdx;
    }
    return plan;
  }

  // multi-restart within budget
  resetState();
  undoCoverTop[0] = 0;
  undoClAddTop[0] = 0;
  undoClDelTop[0] = 0;
  dfs();

  let restart = 1;
  while (!solution && Date.now() < deadline) {
    seen.clear();
    seedCur = (seedCur + 9973 + restart * 131) >>> 0;
    rng = mulberry32(seedCur);
    resetState();
    undoCoverTop[0] = 0;
    undoClAddTop[0] = 0;
    undoClDelTop[0] = 0;
    dfs();
    restart++;
    if (restart > (opts.restarts != null ? opts.restarts : 64)) break;
  }

  if (solution) annotateKinds(solution);

  // USER multi-round memory (2026-11-30): from the deepest dead-end, find the
  // buried items we still NEEDED but could not free, and weight their
  // blockers (the covering items) so the NEXT round digs there FIRST.
  function buildFocus() {
    if (!bestSnap) return null;
    const needT = new Set();
    for (const o of bestSnap.ordersCur) if (o && o.left > 0) needT.add(o.type | 0);
    for (let i = bestSnap.qCur; i < fullQueue.length; i++) needT.add(fullQueue[i].type | 0);
    const w = new Array(n).fill(0);
    let targets = 0;
    for (let t = 0; t < n; t++) {
      if (!bestSnap.alive[t] || isPhoto[t]) continue;
      if (!needT.has(types[t] | 0)) continue;
      // a needed item that is still buried in the dead-end = stuck target
      if (!bestSnap.covered[t]) continue;
      targets++;
      const blockers = geo.pot[t] || [];
      for (const b of blockers) {
        if (b === t || !bestSnap.alive[b]) continue;
        w[b] += 1;
        // second-layer blockers too (dig chain)
        const b2 = geo.pot[b] || [];
        for (const c of b2) if (c !== t && bestSnap.alive[c]) w[c] += 0.5;
      }
    }
    return { w, targets };
  }
  const focus = buildFocus();

  // Dead-end rack composition (nogood): multiset of buffer types at the
  // deepest failure. Next rounds must never rebuild a dominating rack.
  let nogood = null;
  if (!solution && bestSnap && bestSnap.bufCur.length) {
    const cnt = new Map();
    for (const b of bestSnap.bufCur) cnt.set(b, (cnt.get(b) || 0) + 1);
    nogood = [...cnt.entries()];
  }

  // Build a re-solvable residual board from the deepest node reached.
  function buildResidual() {
    if (!bestSnap) return null;
    const outItems = items.map((it, i) => {
      const c = Object.assign({}, it);
      c.state = bestSnap.alive[i] ? 0 : 1; // force exactly the snapshot's alive set
      return c;
    });
    const remQueue = fullQueue.slice(bestSnap.qCur);
    const active = bestSnap.ordersCur
      .filter(Boolean)
      .map((o) => ({ open: true, type: o.type, need: o.left, cur: 0 }));
    const buffer = bestSnap.bufCur.map((t) => ({ open: true, type: t }));
    return {
      items: outItems,
      orders: remQueue,
      orderIndex: 0,
      active,
      buffer,
      openBufferSlots: openBuf,
      openOrderSlots: orderSlots,
      _meta: {
        fromBestLeft: bestLeft,
        clicked: bestSnap.path.length,
        remainingItems: bestSnap.alive.reduce((a, x) => a + (x ? 1 : 0), 0),
        remainingOrders: active.length,
        remainingQueue: remQueue.length
      }
    };
  }

  return {
    solved: !!solution,
    steps: solution ? solution.length : 0,
    plan: solution || [],
    nodes,
    bestLeft,
    residual: buildResidual(),
    focus: focus ? focus.w : null,
    focusTargets: focus ? focus.targets : 0,
    nogood: nogood,
    junk: photoCount,
    sec: (opts.sec || 30),
    elapsedMs: Date.now() - t0,
    coverCalib: calib,
    config: {
      orderSlots,
      bufferSlots: effectiveBufferSlots,
      openBufferSlots: openBuf,
      seed: seedCur,
      itemCount: n,
      coverEdges: usePoly
        ? geo.pot.reduce((a, x) => a + x.length, 0)
        : invStart[n],
      coverMode: usePoly ? 'poly-sample' : 'aabb'
    }
  };
}

function searchUnlocks(board, baseOpts) {
  // HARD device caps (measured): order pool 3 nodes, buffer pool 7 nodes.
  // Usable buffer = open-1 (last open slot fatal) → max usable 6.
  // Anything beyond is math-only but NOT executable — never propose it.
  const open0 = Math.min(7, board.openBufferSlots || board.bufferSlots || 5);
  const order0 = Math.min(3, board.openOrderSlots || 2);
  const tries = [
    { orderSlots: order0, openBuf: open0 + 1, label: '+1 buffer' },
    { orderSlots: order0, openBuf: open0 + 2, label: '+2 buffer' },
    { orderSlots: Math.min(3, order0 + 1), openBuf: open0, label: '+1 order' },
    { orderSlots: Math.min(3, order0 + 1), openBuf: open0 + 1, label: '+1 order +1 buffer' },
    { orderSlots: Math.min(3, order0 + 1), openBuf: open0 + 2, label: '+1 order +2 buffer' }
  ];
  const uniq = [];
  const seen = new Set();
  for (const t of tries) {
    t.orderSlots = Math.min(3, t.orderSlots);
    t.openBuf = Math.min(7, t.openBuf);
    t.bufferSlots = Math.max(0, t.openBuf - 1); // usable
    const k = t.orderSlots + ':' + t.bufferSlots;
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(t);
  }

  const results = [];
  for (const t of uniq) {
    const r = solveBoard(board, Object.assign({}, baseOpts, {
      sec: Math.min(30, baseOpts.sec || 30),
      orderSlots: t.orderSlots,
      bufferSlots: t.bufferSlots
    }));
    results.push(Object.assign({ label: t.label }, r, { config: r.config }));
    console.log('[unlock] ' + t.label + ' → ' + (r.solved ? 'OK/' + r.steps : 'FAIL/' + r.bestLeft) + ' (' + ((r.elapsedMs || 0) / 1000).toFixed(1) + 's)');
    if (r.solved) return { solved: true, best: results[results.length - 1], results };
  }
  return { solved: false, best: null, results };
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.board) {
    console.error('usage: node solve.js board.json [--sec 30] [--seed N] [--out plan.json] [--search-unlocks]');
    process.exit(1);
  }
  const board = JSON.parse(fs.readFileSync(args.board, 'utf8'));
  if (board.err) {
    console.error('board error:', board.err);
    process.exit(1);
  }

  const baseOpts = {
    sec: args.sec,
    seed: args.seed,
    orderSlots: args.orderSlots,
    bufferSlots: args.bufferSlots,
    matchOnly: !!args.matchOnly,
    lookahead: args.lookahead,
    maxBufMoves: args.maxBuf,
    maxBuf: args.maxBuf,
    reserve: args.reserve,
    parkcap: args.parkcap,
    noise: args.noise,
    restarts: args.restarts,
    digDepth: args.digDepth,
    quota: args.quota,
    digOnly: !!args.digOnly,
    residualOut: args.residualOut || null
  };

  // Human strategy first: click only order-matching items (+ photos to uncover).
  // Run native config, then small buffer/order bumps, each with matchOnly.
  if (args.matchOnly) {
    const open0 = board.openOrderSlots || 2;
    const openBuf0 = board.openBufferSlots || 5;
    const cfgs = [];
    // Explicit config from CLI (e.g. unlocked 3 orders + 6 usable buffer) is
    // tried FIRST — this mirrors how a human plays after watching ads.
    if (args.orderSlots != null || args.bufferSlots != null) {
      cfgs.push({
        o: args.orderSlots != null ? args.orderSlots : open0,
        b: args.bufferSlots != null ? args.bufferSlots : Math.max(0, openBuf0 - 1),
        label: 'explicit'
      });
    }
    cfgs.push({ o: open0, b: Math.max(0, openBuf0 - 1), label: 'native' });
    for (let b = Math.max(0, openBuf0 - 1) + 1; b <= Math.min(8, openBuf0 + 2); b++) {
      cfgs.push({ o: open0, b, label: 'buf' + b });
    }
    for (let o = open0 + 1; o <= Math.min(4, open0 + 2); o++) {
      cfgs.push({ o, b: Math.max(0, openBuf0 - 1), label: 'ord' + o });
    }
    // Combined bump last: more orders AND more buffer.
    for (let o = open0 + 1; o <= Math.min(4, open0 + 2); o++) {
      for (let b = openBuf0; b <= Math.min(8, openBuf0 + 2); b++) {
        cfgs.push({ o, b, label: 'ord' + o + 'buf' + b });
      }
    }
    for (const cf of cfgs) {
      const r = solveBoard(board, Object.assign({}, baseOpts, { orderSlots: cf.o, bufferSlots: cf.b }));
      console.log('[match-only]', cf.label, 'o=' + cf.o, 'b=' + cf.b, '→', r.solved ? 'OK/' + r.steps : 'FAIL/' + r.bestLeft, '(' + ((r.elapsedMs || 0) / 1000).toFixed(1) + 's)');
      if (r.solved) {
        const out = {
          game: 'fkszw',
          solved: true,
          steps: r.steps,
          plan: r.plan,
          config: r.config,
          unlock: {
            label: 'matchOnly:' + cf.label,
            orderSlots: cf.o,
            bufferSlots: cf.b,
            needOrderAds: Math.max(0, cf.o - open0),
            needBufferAds: Math.max(0, cf.b + 1 - openBuf0)
          },
          coverCalib: r.coverCalib,
          nodes: r.nodes,
          matchOnly: true,
          boardFile: path.resolve(args.board)
        };
        out.unlock.adsTotal = out.unlock.needOrderAds + out.unlock.needBufferAds;
        const outFile = args.out || args.board.replace(/\.json$/i, '') + '.plan.json';
        fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
        console.log('[solve] OK matchOnly/' + cf.label, 'steps=' + r.steps, '->', outFile);
        process.exit(0);
      }
    }
    console.log('[solve] matchOnly all configs failed → fall through to full DFS');
  }

  let result;
  if (args.searchUnlocks) {
    result = searchUnlocks(board, baseOpts);
    const summary = result.results
      .map((r) => `${r.label}:${r.solved ? 'OK/' + r.steps : 'FAIL/' + r.bestLeft}`)
      .join(' ');
    console.log('[unlock-search]', summary);
    if (result.solved) {
      const best = result.best;
      const out = {
        game: 'fkszw',
        solved: true,
        steps: best.steps,
        plan: best.plan,
        config: best.config,
        unlock: {
          label: best.label,
          orderSlots: best.config.orderSlots,
          bufferSlots: best.config.bufferSlots,
          needOrderAds: Math.max(0, best.config.orderSlots - (board.openOrderSlots || 2)),
          // usable=open-1 ⇒ required open = usable+1
          needBufferAds: Math.max(0, best.config.bufferSlots + 1 - (board.openBufferSlots || 5))
        },
        coverCalib: best.coverCalib,
        nodes: best.nodes,
        boardFile: path.resolve(args.board)
      };
      out.unlock.adsTotal = out.unlock.needOrderAds + out.unlock.needBufferAds;
      const outFile = args.out || args.board.replace(/\.json$/i, '') + '.plan.json';
      fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
      console.log('[solve] OK', best.label, 'steps=' + best.steps, '->', outFile);
      process.exit(0);
    }
    console.log('[solve] FAIL no config worked under budget');
    process.exit(2);
  }

  // USER multi-round memory loop (2026-11-30): like manual lv30 — "I know the
  // last route died at THAT spot with the next order buried UNDER it, so this
  // round I dig there first". Each failed round contributes weights on the
  // blockers of its stuck buried targets; the next round starts with them
  // already prioritized. --sec applies per round.
  const nRounds = Math.max(1, args.rounds || 1);
  let focusAcc = null;
  let nogoodAcc = [];
  result = null;
  for (let round = 1; round <= nRounds; round++) {
    const opts = Object.assign({}, baseOpts, {
      wantSnapshot: true,
      focus: focusAcc,
      nogoods: (args.nogood && nogoodAcc.length) ? nogoodAcc : null,
      seed: (baseOpts.seed + round * 7919) >>> 0
    });
    result = solveBoard(board, opts);
    console.log(
      `[round ${round}/${nRounds}] ${result.solved ? 'SOLVED steps=' + result.steps : 'FAIL bestLeft=' + result.bestLeft} targets=${result.focusTargets || 0} nogoods=${nogoodAcc.length + (result.nogood ? 1 : 0)} nodes=${result.nodes} ${(result.elapsedMs / 1000).toFixed(1)}s`
    );
    if (result.solved) break;
    if (result.nogood && nogoodAcc.length < 32) nogoodAcc.push(result.nogood);
    if (!result.focus) break;
    // accumulate: repeated failures on the same spot compound the priority
    if (!focusAcc) focusAcc = result.focus.slice();
    else for (let i = 0; i < focusAcc.length; i++) focusAcc[i] = (focusAcc[i] || 0) + result.focus[i];
  }
  if (args.residualOut && result.residual) {
    try {
      fs.writeFileSync(args.residualOut, JSON.stringify(result.residual, null, 2));
      console.log('[residual] wrote ' + args.residualOut + ' ' + JSON.stringify(result.residual._meta));
    } catch (e) {
      console.log('[residual] write failed: ' + e);
    }
  }
  console.log(
    JSON.stringify({
      solved: result.solved,
      steps: result.steps,
      nodes: result.nodes,
      bestLeft: result.bestLeft,
      coverCalib: result.coverCalib,
      config: result.config,
      elapsedMs: result.elapsedMs
    })
  );
  if (result.solved) {
    const out = {
      game: 'fkszw',
      solved: true,
      steps: result.steps,
      plan: result.plan,
      config: result.config,
      unlock: (function () {
        const o0 = Math.min(3, board.openOrderSlots || 2);
        const b0 = board.openBufferSlots || board.bufferSlots || 5;
        const no = Math.max(0, result.config.orderSlots - o0);
        const nb = Math.max(0, result.config.bufferSlots + 1 - b0);
        return {
          label: no + nb === 0 ? 'base (0 ads)' : no + nb + ' ad(s): ' + no + ' order + ' + nb + ' buffer',
          orderSlots: result.config.orderSlots,
          bufferSlots: result.config.bufferSlots,
          needOrderAds: no,
          needBufferAds: nb,
          adsTotal: no + nb
        };
      })(),
      coverCalib: result.coverCalib,
      nodes: result.nodes,
      boardFile: path.resolve(args.board)
    };
    const outFile = args.out || args.board.replace(/\.json$/i, '') + '.plan.json';
    fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
    console.log('[solve] OK steps=' + result.steps, '->', outFile);
    process.exit(0);
  }
  process.exit(2);
}

if (require.main === module) main();
module.exports = { solveBoard, prepareGeometry, parseArgs };
