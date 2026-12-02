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

  function toJson(v) {
    var seen = [];
    return JSON.stringify(v, function (key, val) {
      if (val == null || typeof val !== "object") return typeof val === "function" ? "[fn]" : val;
      if (seen.indexOf(val) >= 0) return "[cycle]";
      if (val._parent !== undefined && val._children !== undefined) return { __node: String(val.name || "") };
      seen.push(val);
      return val;
    });
  }

  try {
    var scene = cc.director.getScene();
    var gl = findComp(scene, "GameLayer", 0);
    if (!gl) return toJson({ err: "no GameLayer" });
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;

    function tname(t) {
      try {
        return bs.itemTypeName(t);
      } catch (e) {
        return String(t);
      }
    }

    function findPolyCollider(node, depth) {
      if (!node || depth > 6) return null;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
        if (cn === "cc.PolygonCollider2D" || (cn && /PolygonCollider/.test(cn))) return c;
      }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) {
        var r = findPolyCollider(ch[j], depth + 1);
        if (r) return r;
      }
      return null;
    }

    function readPoly(it) {
      try {
        var col = findPolyCollider(it.ndImg || it.node, 0);
        if (!col) return null;
        var wp = null;
        try {
          if (col.worldPoints && col.worldPoints.length) wp = col.worldPoints;
        } catch (e0) {}
        if (!wp || !wp.length) return null;
        var out = [];
        for (var i = 0; i < wp.length; i++) out.push([+wp[i].x, +wp[i].y]);
        return out.length >= 3 ? out : null;
      } catch (e1) {
        return null;
      }
    }

    var raw = (p3._tItems || []).slice();
    var items = [];
    var liveRects = [];
    for (var idx = 0; idx < raw.length; idx++) {
      var it = raw[idx];
      if (!it) continue;
      var rect = null;
      var liveRect = null;
      try {
        liveRect = it.getRect();
        if (liveRect) rect = { x: liveRect.x, y: liveRect.y, w: liveRect.width, h: liveRect.height };
      } catch (e) {}
      var sib = it.getSiblingIndex ? it.getSiblingIndex() : idx;
      var coveredLive = null;
      try {
        if (liveRect) coveredLive = !!p3.isCovered(it, liveRect, sib);
      } catch (e2) {
        coveredLive = null;
      }
      liveRects.push(liveRect);
      items.push({
        i: idx,
        id: it.strID,
        // strID is NOT unique (many duplicates). hid is the component _id — stable match key.
        hid: it._id || (it.node && it.node._id) || it.strID + "#" + sib,
        uid: it.strID + "#" + sib,
        type: it.nType,
        name: tname(it.nType),
        sib: sib,
        state: it.eState || 0,
        rect: rect,
        coveredLive: coveredLive,
        poly: readPoly(it),
        coverers: []
      });
    }

    // Unique index for solver (duplicate strIDs exist)
    items.forEach(function (it, n) {
      it.n = n;
    });

    // Cover edges are only needed when polys are missing (AABB fallback).
    // With full poly dumps the solver samples polys directly — skip the slow
    // per-item isCovered minimization (saves many seconds of VM time).
    function rectOverlap(r1, r2) {
      if (!r1 || !r2) return true;
      return r1.x + r1.w > r2.x && r2.x + r2.w > r1.x && r1.y + r1.h > r2.y && r2.y + r2.h > r1.y;
    }
    var withPoly = 0;
    for (var pi = 0; pi < items.length; pi++) if (items[pi].poly && items[pi].poly.length >= 3) withPoly++;
    var needCoverers = withPoly < Math.floor(items.length * 0.8);
    var savedItems = p3._tItems;
    try {
      for (var i = 0; i < items.length; i++) {
        var a = items[i];
        if (a.coveredLive !== true || !liveRects[i] || !needCoverers) {
          a.coverers = [];
          continue;
        }
        var cands = [];
        for (var j = 0; j < items.length; j++) {
          if (i === j || items[j].sib <= a.sib) continue;
          if (!rectOverlap(a.rect, items[j].rect)) continue;
          cands.push(j);
        }
        // Drop candidates that are not necessary for coverage.
        var keep = cands.slice();
        for (var t = 0; t < cands.length; t++) {
          var drop = cands[t];
          var trial = [];
          for (var u = 0; u < keep.length; u++) if (keep[u] !== drop) trial.push(raw[keep[u]]);
          var still = true;
          try {
            p3._tItems = trial;
            still = !!p3.isCovered(raw[i], liveRects[i], a.sib);
          } catch (e3) {
            still = true;
          }
          if (still) {
            var next = [];
            for (var v = 0; v < keep.length; v++) if (keep[v] !== drop) next.push(keep[v]);
            keep = next;
          }
        }
        a.coverers = keep;
      }
    } finally {
      p3._tItems = savedItems;
    }

    var orders = (p1._tData || []).map(function (d, idx) {
      return { idx: idx, type: d.type, count: d.count, name: tname(d.type) };
    });

    var active = (p1._tItems || [])
      .map(function (o, slot) {
        if (!o) return null;
        return {
          slot: slot,
          open: !!o.bOpen,
          type: o.nType,
          name: tname(o.nType),
          cur: o.nCurCount_1 || 0,
          need: o.nTotalCount || 0
        };
      })
      .filter(Boolean);

    var buffer = (p2._tItems || []).map(function (b, slot) {
      if (!b) return { slot: slot, open: false, type: -1, id: "" };
      return {
        slot: slot,
        open: !!b.bOpen,
        type: typeof b.nType === "number" ? b.nType : -1,
        id: b.strID || ""
      };
    });

    return toJson({
      err: null,
      game: "fkszw",
      level: bs.level,
      levelName: null,
      roundState: gl.round && gl.round.state,
      orderSlots: bs.initialOrderSlots || 2,
      bufferSlots: bs.initialBufferSlots || 5,
      orderIndex: p1._nCurOrderIndex || 0,
      openOrderSlots: p1._nCurPartCount || 2,
      openBufferSlots: p2._nCurPartCount || 5,
      coverSource: "live-isCovered",
      orders: orders,
      active: active,
      buffer: buffer,
      items: items
    });
  } catch (e) {
    return toJson({ err: String(e.stack || e) });
  }
})();
