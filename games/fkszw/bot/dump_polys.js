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

  function ptsFromCollider(col) {
    if (!col) return null;
    // Prefer world points if engine exposes them.
    var wp = null;
    try {
      if (col.worldPoints && col.worldPoints.length) wp = col.worldPoints;
    } catch (e) {}
    try {
      if (!wp && typeof col.getWorldPoints === "function") wp = col.getWorldPoints();
    } catch (e2) {}
    var src = wp;
    if (!src) {
      try {
        src = col.points || col._points;
      } catch (e3) {
        src = null;
      }
    }
    if (!src || !src.length) return null;
    var out = [];
    for (var i = 0; i < src.length; i++) {
      var p = src[i];
      if (p && typeof p.x === "number") out.push([+p.x, +p.y]);
      else if (Array.isArray(p) && p.length >= 2) out.push([+p[0], +p[1]]);
    }
    return out.length ? out : null;
  }

  /** Transform local collider points into the same space as getRect() when needed. */
  function localToWorldPts(col, localPts) {
    if (!col || !localPts || !col.node) return localPts;
    var node = col.node;
    var out = [];
    try {
      for (var i = 0; i < localPts.length; i++) {
        var lp = localPts[i];
        var v = { x: lp[0], y: lp[1] };
        // Cocos 3.x: UI / node space convert
        if (typeof node.getWorldPosition === "function" && cc.Vec3) {
          var mat = node.worldMatrix;
          if (mat && typeof mat.transformPoint === "function") {
            var t = { x: lp[0], y: lp[1], z: 0 };
            mat.transformPoint(t);
            out.push([t.x, t.y]);
            continue;
          }
        }
        if (typeof node.getComponent === "function") {
          var ui = node.getComponent(cc.UITransform);
          if (ui && typeof ui.convertToWorldSpaceAR === "function") {
            var w = ui.convertToWorldSpaceAR({ x: lp[0], y: lp[1], z: 0 });
            out.push([w.x, w.y]);
            continue;
          }
        }
        out.push([lp[0], lp[1]]);
      }
      return out;
    } catch (e) {
      return localPts;
    }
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
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var raw = p3._tItems || [];
    var items = [];
    var polyOk = 0;
    var polyFail = 0;

    for (var idx = 0; idx < raw.length; idx++) {
      var it = raw[idx];
      if (!it) continue;
      var sib = it.getSiblingIndex ? it.getSiblingIndex() : idx;
      var rect = null;
      try {
        var r = it.getRect();
        if (r) rect = { x: r.x, y: r.y, w: r.width, h: r.height };
      } catch (e) {}

      var coveredLive = null;
      try {
        if (rect) {
          var rr = it.getRect();
          coveredLive = !!p3.isCovered(it, rr, sib);
        }
      } catch (e2) {
        coveredLive = null;
      }

      var col = null;
      try {
        col = findPolyCollider(it.ndImg || it.node, 0);
      } catch (e3) {}

      var space = null;
      var poly = null;
      var local = null;
      if (col) {
        var wp = null;
        try {
          if (col.worldPoints && col.worldPoints.length) wp = col.worldPoints;
        } catch (e4) {}
        if (wp && wp.length) {
          poly = [];
          for (var wi = 0; wi < wp.length; wi++) {
            var q = wp[wi];
            poly.push([+q.x, +q.y]);
          }
          space = "worldPoints";
        } else {
          local = ptsFromCollider(col);
          if (local) {
            poly = localToWorldPts(col, local);
            space = poly !== local ? "local->world" : "local";
          }
        }
      }

      if (poly && poly.length >= 3) polyOk++;
      else polyFail++;

      items.push({
        n: items.length,
        i: idx,
        id: it.strID,
        uid: it.strID + "#" + sib,
        type: it.nType,
        name: (function (t) {
          try {
            return bs.itemTypeName(t);
          } catch (e) {
            return String(t);
          }
        })(it.nType),
        sib: sib,
        state: it.eState || 0,
        rect: rect,
        coveredLive: coveredLive,
        poly: poly,
        polyLocal: space === "local" || space === "local->world" ? local : null,
        polySpace: space
      });
    }

    // Quick calib: coveredLive vs any higher-sib poly AABB overlap (sanity only)
    return toJson({
      err: null,
      game: "fkszw",
      level: bs.level,
      roundState: gl.round && gl.round.state,
      orderSlots: bs.initialOrderSlots || 2,
      bufferSlots: bs.initialBufferSlots || 5,
      orderIndex: gl.part1ItemMgr._nCurOrderIndex || 0,
      openOrderSlots: gl.part1ItemMgr._nCurPartCount || 2,
      openBufferSlots: gl.part2ItemMgr._nCurPartCount || 5,
      polyStats: { ok: polyOk, fail: polyFail, total: items.length },
      coverSource: "polygon-collider",
      items: items,
      orders: (gl.part1ItemMgr._tData || []).map(function (d, i) {
        return { idx: i, type: d.type, count: d.count };
      }),
      active: (gl.part1ItemMgr._tItems || [])
        .map(function (o, slot) {
          if (!o) return null;
          return {
            slot: slot,
            open: !!o.bOpen,
            type: o.nType,
            cur: o.nCurCount_1 || 0,
            need: o.nTotalCount || 0
          };
        })
        .filter(Boolean),
      buffer: (gl.part2ItemMgr._tItems || []).map(function (b, slot) {
        if (!b) return { slot: slot, open: false, type: -1, id: "" };
        return {
          slot: slot,
          open: !!b.bOpen,
          type: typeof b.nType === "number" ? b.nType : -1,
          id: b.strID || ""
        };
      })
    });
  } catch (e) {
    return toJson({ err: String(e.stack || e) });
  }
})();
