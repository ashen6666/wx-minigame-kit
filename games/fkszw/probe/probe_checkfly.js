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

  function j(v) {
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
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;

    function covered(it) {
      return !!p3.isCovered(it, it.getRect(), it.getSiblingIndex());
    }

    var before = {
      items: (p3._tItems || []).length,
      orders: (p1._tItems || []).filter(function (o) { return o && o.bOpen && o.nType >= 0; }).map(function (o) {
        return { type: o.nType, name: bs.itemTypeName(o.nType), cur: o.nCurCount_1, need: o.nTotalCount };
      }),
      buf: (p2._tItems || []).filter(function (b) { return b && b.bOpen; }).map(function (b) {
        return { type: b.nType, id: b.strID || "" };
      })
    };

    // find topmost uncovered matching order
    var orderTypes = {};
    before.orders.forEach(function (o) { orderTypes[o.type] = true; });

    var cand = null;
    var list = (p3._tItems || []).slice().sort(function (a, b) {
      return b.getSiblingIndex() - a.getSiblingIndex();
    });
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || it.eState) continue;
      if (covered(it)) continue;
      if (!orderTypes[it.nType]) continue;
      cand = it;
      break;
    }
    if (!cand) {
      for (var i2 = 0; i2 < list.length; i2++) {
        var it2 = list[i2];
        if (!it2 || it2.eState) continue;
        if (covered(it2)) continue;
        cand = it2;
        break;
      }
    }

    var diag = null;
    var result = null;
    if (cand) {
      diag = {
        id: cand.strID,
        type: cand.nType,
        typeName: bs.itemTypeName(cand.nType),
        eState: cand.eState,
        bOpen: cand.bOpen,
        sib: cand.getSiblingIndex(),
        covered: covered(cand),
        inList: (p3._tItems || []).indexOf(cand) >= 0
      };
      try { diag.matchP1 = p1.matchesProgress(cand); } catch (e) { diag.matchP1 = "err:" + e.message; }
      try { diag.matchP2 = p2.matchesProgress(cand); } catch (e) { diag.matchP2 = "err:" + e.message; }
      try { diag.canTouch = p3.bCanTouch; } catch (e) {}
      try { diag.roundState = gl.round && gl.round.state; } catch (e) {}

      // try checkFly
      try {
        result = { via: "checkFly", ret: p3.checkFly(cand) };
      } catch (e) {
        result = { via: "checkFly", err: String(e.stack || e) };
      }
    }

    var after = {
      items: (p3._tItems || []).length,
      orders: (p1._tItems || []).filter(function (o) { return o && o.bOpen && o.nType >= 0; }).map(function (o) {
        return { type: o.nType, name: bs.itemTypeName(o.nType), cur: o.nCurCount_1, need: o.nTotalCount };
      }),
      buf: (p2._tItems || []).filter(function (b) { return b && b.bOpen; }).map(function (b) {
        return { type: b.nType, id: b.strID || "" };
      })
    };

    return j({ before: before, cand: diag, result: result, after: after });
  } catch (e) {
    return j({ err: String(e.stack || e) });
  }
})();
