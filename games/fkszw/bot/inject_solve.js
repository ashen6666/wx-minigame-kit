(function () {
  var G = document.gameContext;
  var cc = G.cc;

  function findComp(node, name, depth) {
    if (!node || depth > 14) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findComp(ch[j], name, depth + 1);
      if (r) return r;
    }
    return null;
  }

  function getGL() {
    return findComp(cc.director.getScene(), "GameLayer", 0);
  }

  function typeName(bs, t) {
    try {
      return bs.itemTypeName(t);
    } catch (e) {
      return String(t);
    }
  }

  /**
   * Solve inside the game VM using real part3.isCovered by temporarily
   * filtering _tItems (same list the client cover test walks).
   */
  function solveLive(opts) {
    opts = opts || {};
    var sec = opts.sec || 8;
    var gl = getGL();
    if (!gl) return { solved: false, err: "no GameLayer" };
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;

    var orderSlots = opts.orderSlots != null ? opts.orderSlots : p1._nCurPartCount || 2;
    // Open buffer slots from game (default 5). Real client fails as soon as the
    // last open slot is occupied — search must only use openSlots-1 (default 4).
    var openBufferSlots = opts.bufferSlots != null ? opts.bufferSlots : p2._nCurPartCount || 5;
    var bufferSlots = Math.max(0, openBufferSlots - 1);
    var deadline = Date.now() + sec * 1000;

    var items = (p3._tItems || []).slice();
    if (items.length > 260) {
      return { solved: false, err: "too-many-items:" + items.length, steps: 0, plan: [], nodes: 0, bestLeft: items.length };
    }
    var idOf = function (it) {
      return it.strID + "#" + it.getSiblingIndex();
    };
    // Large boards: skip expensive uncover scoring (keep match + sib only).
    var useUncover = items.length <= 100;

    var orders = [];
    (p1._tItems || []).forEach(function (o) {
      if (!o || !o.bOpen || o.nType < 0) return;
      var left = (o.nTotalCount || 0) - (o.nCurCount_1 || 0);
      if (left > 0) orders.push({ type: o.nType, left: left });
    });
    while (orders.length > orderSlots) orders.pop();

    var queue = (p1._tData || []).slice(p1._nCurOrderIndex || 0).map(function (d) {
      return { type: d.type, count: d.count };
    });
    var qi = 0;
    while (orders.length < orderSlots && qi < queue.length) {
      orders.push({ type: queue[qi].type, left: queue[qi].count });
      qi++;
    }

    var buf = [];
    (p2._tItems || []).forEach(function (b) {
      if (!b || !b.bOpen) return;
      if (buf.length >= bufferSlots) return;
      if (b.nType >= 0) buf.push(b.nType);
    });

    function drain(bufTypes, ords, qIndex) {
      var changed = true;
      var Q = queue;
      var q = qIndex;
      var orders2 = ords.map(function (o) {
        return { type: o.type, left: o.left };
      });
      var buf2 = bufTypes.slice();
      while (changed) {
        changed = false;
        for (var oi = 0; oi < orders2.length; oi++) {
          var ord = orders2[oi];
          if (!ord || ord.left <= 0) continue;
          for (var bi = 0; bi < buf2.length; ) {
            if (buf2[bi] !== ord.type) {
              bi++;
              continue;
            }
            buf2.splice(bi, 1);
            ord.left--;
            changed = true;
            if (ord.left <= 0) {
              if (q < Q.length) {
                orders2[oi] = { type: Q[q].type, left: Q[q].count };
                q++;
              } else orders2[oi] = null;
              break;
            }
          }
        }
        orders2 = orders2.filter(function (o) {
          return o && o.left > 0;
        });
        while (orders2.length < orderSlots && q < Q.length) {
          orders2.push({ type: Q[q].type, left: Q[q].count });
          q++;
          changed = true;
        }
      }
      return { buf: buf2, orders: orders2, qi: q };
    }

    var d0 = drain(buf, orders, qi);
    buf = d0.buf;
    orders = d0.orders;
    qi = d0.qi;

    var backupItems = p3._tItems;
    var seen = {};
    var nodes = 0;
    var bestLeft = items.length;
    var solution = null;

    // Cache geometry once — repeated getRect/isCovered on 200+ items is too slow for DFS.
    var meta = [];
    var metaOf = {};
    for (var mi0 = 0; mi0 < items.length; mi0++) {
      var it0 = items[mi0];
      var rect0 = null;
      var sib0 = 0;
      try {
        rect0 = it0.getRect();
        sib0 = it0.getSiblingIndex();
      } catch (eM) {}
      var m0 = { it: it0, rect: rect0, sib: sib0, id: idOf(it0), idx: mi0 };
      meta.push(m0);
      metaOf[m0.id] = m0;
    }

    function aabbOverlap(a, b) {
      if (!a || !b) return true;
      return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    }

    function remKey(rem) {
      // Compact presence mask by original index — much cheaper than sorting uid strings.
      var bits = new Array(items.length);
      for (var i = 0; i < items.length; i++) bits[i] = "0";
      for (var j = 0; j < rem.length; j++) {
        var id = idOf(rem[j]);
        var m = metaOf[id];
        if (m) bits[m.idx] = "1";
      }
      return bits.join("");
    }

    function keyOf(rem, bufTypes, ords, qIndex) {
      var bk = bufTypes.slice().sort(function (a, b) {
        return a - b;
      }).join(",");
      var ok = ords
        .map(function (o) {
          return o.type + ":" + o.left;
        })
        .join(",");
      return remKey(rem) + "|" + bk + "|" + ok + "|" + qIndex;
    }

    function buildClickable(rem) {
      p3._tItems = rem;
      var out = [];
      for (var i = 0; i < rem.length; i++) {
        var it = rem[i];
        var m = metaOf[idOf(it)];
        try {
          if (!p3.isCovered(it, m.rect, m.sib)) out.push(it);
        } catch (e) {}
      }
      return out;
    }

    // Removing an item can only uncover others. Keep prior clickables; recheck only
    // AABB-neighbors that the removed item could have been covering (lower/equal sib).
    function updateClickable(rem, removed, prevMoves) {
      p3._tItems = rem;
      var rm = metaOf[idOf(removed)];
      var out = [];
      var have = {};
      for (var i = 0; i < prevMoves.length; i++) {
        var keep = prevMoves[i];
        if (keep === removed) continue;
        out.push(keep);
        have[idOf(keep)] = 1;
      }
      if (!rm) return out;
      for (var j = 0; j < rem.length; j++) {
        var it = rem[j];
        var id = idOf(it);
        if (have[id]) continue;
        var m = metaOf[id];
        if (!m || m.sib > rm.sib) continue;
        if (!aabbOverlap(m.rect, rm.rect)) continue;
        try {
          if (!p3.isCovered(it, m.rect, m.sib)) {
            out.push(it);
            have[id] = 1;
          }
        } catch (e2) {}
      }
      return out;
    }

    function orderSet(ords) {
      var s = {};
      for (var i = 0; i < ords.length; i++) s[ords[i].type] = true;
      return s;
    }

    // Depth/uncover: after removing `it`, how many current-order items become clickable.
    function uncoverCount(rem, it, os, prevMoves) {
      if (!useUncover) return 0;
      var before = 0;
      var i;
      for (i = 0; i < prevMoves.length; i++) {
        var a = prevMoves[i];
        if (!a || a === it || !os[a.nType]) continue;
        before++;
      }
      var next = [];
      for (i = 0; i < rem.length; i++) if (rem[i] !== it) next.push(rem[i]);
      var afterMoves = updateClickable(next, it, prevMoves);
      var after = 0;
      for (i = 0; i < afterMoves.length; i++) {
        if (os[afterMoves[i].nType]) after++;
      }
      return Math.max(0, after - before);
    }

    function rankMove(rem, it, os, prevMoves) {
      var match = os[it.nType] ? 1 : 0;
      var unc = uncoverCount(rem, it, os, prevMoves);
      var sib = 0;
      var m = metaOf[idOf(it)];
      if (m) sib = m.sib;
      // Prefer match, then uncover (depth utility), then higher sib.
      return match * 100000 + unc * 1000 + sib;
    }

    function dfs(rem, bufTypes, ords, qIndex, plan, moves) {
      if (solution) return true;
      if (Date.now() > deadline) return false;
      nodes++;
      if (rem.length < bestLeft) bestLeft = rem.length;
      if (!rem.length) {
        solution = plan.slice();
        return true;
      }
      var k = keyOf(rem, bufTypes, ords, qIndex);
      if (seen[k]) return false;
      seen[k] = 1;

      if (!moves || !moves.length) return false;
      var os = orderSet(ords);
      // bufferSlots already = open-1 (e.g. 4). Never plan a 5th buffer fill.
      if (!moves.some(function (m) { return os[m.nType]; }) && bufTypes.length >= bufferSlots) return false;

      var ranked = moves.slice();
      ranked.sort(function (a, b) {
        return rankMove(rem, b, os, moves) - rankMove(rem, a, os, moves);
      });

      // Large boards: keep match moves; limit pure-buffer branching.
      var branch = [];
      var bufBranch = 0;
      var bufBranchLimit = items.length > 120 ? 6 : 12;
      for (var ri = 0; ri < ranked.length; ri++) {
        if (os[ranked[ri].nType]) branch.push(ranked[ri]);
        else if (bufBranch < bufBranchLimit) {
          branch.push(ranked[ri]);
          bufBranch++;
        }
      }

      for (var mi = 0; mi < branch.length; mi++) {
        var it = branch[mi];
        var isMatch = !!os[it.nType];
        if (!isMatch && bufTypes.length >= bufferSlots) continue;

        var nextRem = [];
        for (var r = 0; r < rem.length; r++) if (rem[r] !== it) nextRem.push(rem[r]);
        var nextBuf = bufTypes.slice();
        var nextOrd = ords.map(function (o) {
          return { type: o.type, left: o.left };
        });
        var nextQ = qIndex;
        if (isMatch) {
          for (var oi = 0; oi < nextOrd.length; oi++) {
            if (nextOrd[oi].type !== it.nType) continue;
            nextOrd[oi].left--;
            if (nextOrd[oi].left <= 0) {
              if (nextQ < queue.length) {
                nextOrd[oi] = { type: queue[nextQ].type, left: queue[nextQ].count };
                nextQ++;
              } else nextOrd[oi] = null;
            }
            break;
          }
        } else nextBuf.push(it.nType);

        nextOrd = nextOrd.filter(function (o) {
          return o && o.left > 0;
        });
        var drained = drain(nextBuf, nextOrd, nextQ);
        var nextMoves = updateClickable(nextRem, it, moves);
        var sib = metaOf[idOf(it)] ? metaOf[idOf(it)].sib : 0;
        plan.push({
          uid: idOf(it),
          id: it.strID,
          type: it.nType,
          name: typeName(bs, it.nType),
          kind: isMatch ? "order" : "buffer",
          sib: sib
        });
        if (dfs(nextRem, drained.buf, drained.orders, drained.qi, plan, nextMoves)) {
          p3._tItems = backupItems;
          return true;
        }
        plan.pop();
      }
      return false;
    }

    var ok = false;
    try {
      var startMoves = buildClickable(items);
      ok = dfs(items, buf, orders, qi, [], startMoves);
    } finally {
      p3._tItems = backupItems;
    }

    return {
      solved: ok,
      steps: ok ? solution.length : 0,
      plan: ok ? solution : [],
      nodes: nodes,
      bestLeft: bestLeft,
      config: {
        orderSlots: orderSlots,
        bufferSlots: bufferSlots,
        openBufferSlots: openBufferSlots,
        reserveLastBuffer: 1
      },
      unlock: {
        label: "live",
        orderSlots: orderSlots,
        bufferSlots: bufferSlots,
        openBufferSlots: openBufferSlots,
        needOrderAds: 0,
        needBufferAds: 0
      }
    };
  }

  function searchUnlocks(sec) {
    var gl = getGL();
    var baseOrder = gl.part1ItemMgr._nCurPartCount || 2;
    var baseBuf = gl.part2ItemMgr._nCurPartCount || 5;
    var tries = [
      { orderSlots: baseOrder, bufferSlots: baseBuf, label: "base" },
      { orderSlots: baseOrder, bufferSlots: Math.min(7, baseBuf + 1), label: "+1 buffer" },
      { orderSlots: baseOrder, bufferSlots: Math.min(7, baseBuf + 2), label: "+2 buffer" },
      { orderSlots: Math.min(3, baseOrder + 1), bufferSlots: baseBuf, label: "+1 order" },
      { orderSlots: Math.min(3, baseOrder + 1), bufferSlots: Math.min(7, baseBuf + 1), label: "+1 order +1 buffer" }
    ];
    var results = [];
    for (var i = 0; i < tries.length; i++) {
      var t = tries[i];
      var r = solveLive({ sec: sec || 6, orderSlots: t.orderSlots, bufferSlots: t.bufferSlots });
      r.label = t.label;
      r.unlock = {
        label: t.label,
        orderSlots: t.orderSlots,
        bufferSlots: t.bufferSlots,
        needOrderAds: Math.max(0, t.orderSlots - baseOrder),
        needBufferAds: Math.max(0, t.bufferSlots - baseBuf)
      };
      results.push(r);
      if (r.solved) return { solved: true, best: r, results: results };
    }
    return { solved: false, best: null, results: results };
  }

  // install helpers for host
  G.__fkszwSolve = {
    solveLive: solveLive,
    searchUnlocks: searchUnlocks
  };

  var mode = "solve";
  try {
    if (typeof __fkszwSolveMode !== "undefined") mode = String(__fkszwSolveMode);
  } catch (e) {}

  // Run heavy DFS AFTER the CDP pause resumes so the game screen is not frozen.
  // Host polls document.gameContext.__fkszwSolveJob until status=done|error.
  function runAsync(jobFn) {
    G.__fkszwSolveJob = { status: "queued", t0: Date.now() };
    setTimeout(function () {
      G.__fkszwSolveJob.status = "running";
      try {
        var out = jobFn();
        out.status = "done";
        out.ms = Date.now() - (G.__fkszwSolveJob.t0 || Date.now());
        G.__fkszwSolveJob = out;
      } catch (err) {
        G.__fkszwSolveJob = {
          status: "error",
          err: String(err && err.message ? err.message : err),
          ms: Date.now() - (G.__fkszwSolveJob.t0 || Date.now())
        };
      }
    }, 30);
    return JSON.stringify({ ok: true, async: true, status: "queued" });
  }

  if (mode === "sync-unlocks") {
    return JSON.stringify(searchUnlocks(12));
  }
  if (mode === "sync-base") {
    return JSON.stringify(solveLive({ sec: 90 }));
  }
  if (mode === "unlocks") {
    return runAsync(function () {
      return searchUnlocks(12);
    });
  }
  if (mode === "base") {
    return runAsync(function () {
      return solveLive({ sec: 90 });
    });
  }
  // Default: async full clear, then unlock search if needed.
  return runAsync(function () {
    var one = solveLive({ sec: 90 });
    if (one.solved) return one;
    return searchUnlocks(12);
  });
})();
