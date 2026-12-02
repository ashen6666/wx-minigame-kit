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

    var orders = (p1._tData || []).map(function (d, idx) {
      var o = { idx: idx };
      try {
        Object.keys(d).forEach(function (k) {
          var v = d[k];
          var t = typeof v;
          if (v == null || t === "number" || t === "boolean" || t === "string") o[k] = v;
          else if (Array.isArray(v)) o[k] = v.slice(0, 20);
          else o[k] = typeof v;
        });
      } catch (e) {}
      try {
        if (typeof d.nType === "number") o.typeName = bs.itemTypeName(d.nType);
      } catch (e2) {}
      return o;
    });

    var activeOrders = (p1._tItems || []).map(function (it, idx) {
      var o = { slot: idx, name: it && it.node && it.node.name };
      if (!it) return o;
      Object.keys(it).forEach(function (k) {
        if (k[0] === "_") return;
        var v = it[k];
        var t = typeof v;
        if (v == null || t === "number" || t === "boolean" || t === "string") o[k] = v;
      });
      Object.getOwnPropertyNames(it).forEach(function (k) {
        if (k[0] !== "_") return;
        try {
          var v = it[k];
          var t = typeof v;
          if (v == null || t === "number" || t === "boolean" || t === "string") o[k] = v;
          else if (Array.isArray(v)) o[k] = "arr:" + v.length;
        } catch (e) {}
      });
      try {
        if (typeof it.nType === "number") o.typeName = bs.itemTypeName(it.nType);
      } catch (e2) {}
      return o;
    });

    var buffers = (p2._tItems || []).map(function (it, idx) {
      var o = { slot: idx, name: it && it.node && it.node.name };
      if (!it) return o;
      Object.getOwnPropertyNames(it).forEach(function (k) {
        try {
          var v = it[k];
          var t = typeof v;
          if (v == null || t === "number" || t === "boolean" || t === "string") o[k] = v;
          else if (v && v.strID) o[k] = v.strID;
          else if (v && v.name) o[k] = "node:" + v.name;
        } catch (e) {}
      });
      return o;
    });

    var items = [];
    var covered = 0;
    var open = 0;
    (p3._tItems || []).forEach(function (it) {
      if (!it) return;
      var info = {
        id: it.strID,
        type: it.nType,
        open: !!it.bOpen,
        state: it.eState,
        index: it.nIndex
      };
      try {
        info.typeName = bs.itemTypeName(it.nType);
      } catch (e) {}
      try {
        info.covered = !!p3.isCovered(it);
      } catch (e2) {
        try {
          info.covered = !!p3.isCovered(it.node);
        } catch (e3) {
          info.coveredErr = true;
        }
      }
      if (info.covered) covered++;
      else open++;
      try {
        if (it.node && it.node.worldPosition) {
          info.x = Math.round(it.node.worldPosition.x);
          info.y = Math.round(it.node.worldPosition.y);
        }
      } catch (e4) {}
      items.push(info);
    });

    var progress = null;
    try {
      progress = p1.getProgress();
    } catch (e) {
      progress = String(e.message || e);
    }
    var progress2 = null;
    try {
      progress2 = p2.getProgress();
    } catch (e) {
      progress2 = String(e.message || e);
    }

    return j({
      level: bs.level,
      orderSlots: bs.initialOrderSlots,
      bufferSlots: bs.initialBufferSlots,
      curOrderIndex: p1._nCurOrderIndex,
      curPart1Count: p1._nCurPartCount,
      curPart2Count: p2._nCurPartCount,
      orders: orders,
      activeOrders: activeOrders,
      buffers: buffers,
      progress1: progress,
      progress2: progress2,
      itemStats: { total: items.length, covered: covered, uncoverableOrOpen: open },
      items: items
    });
  } catch (e) {
    return j({ err: String(e.stack || e) });
  }
})();
