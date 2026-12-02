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
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var items = p3._tItems || [];

    function coverTests(it) {
      var r = { id: it.strID, type: it.nType, bOpen: it.bOpen, eState: it.eState };
      try { r.typeName = bs.itemTypeName(it.nType); } catch (e) {}
      var trials = [
        ["it", function () { return p3.isCovered(it); }],
        ["node", function () { return p3.isCovered(it.node); }],
        ["strID", function () { return p3.isCovered(it.strID); }],
        ["nIndex", function () { return p3.isCovered(it.nIndex); }],
        ["it.node.name", function () { return p3.isCovered(it.node && it.node.name); }]
      ];
      r.cover = {};
      trials.forEach(function (t) {
        try { r.cover[t[0]] = t[1](); } catch (e) { r.cover[t[0]] = "err:" + (e && e.message); }
      });
      try {
        var rect = it.getRect && it.getRect();
        if (rect) r.rect = { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
      } catch (e2) { r.rectErr = String(e2.message || e2); }
      try {
        r.sibling = it.getSiblingIndex && it.getSiblingIndex();
      } catch (e3) {}
      try {
        if (it.node && it.node.worldPosition) {
          r.x = Math.round(it.node.worldPosition.x);
          r.y = Math.round(it.node.worldPosition.y);
        }
      } catch (e4) {}
      return r;
    }

    // sample first 12 + last 8
    var samples = [];
    for (var i = 0; i < Math.min(12, items.length); i++) samples.push(coverTests(items[i]));
    for (var k = Math.max(12, items.length - 8); k < items.length; k++) samples.push(coverTests(items[k]));

    // count by cover(it)
    var stats = { total: items.length, coveredTrue: 0, coveredFalse: 0, coveredErr: 0 };
    items.forEach(function (it) {
      try {
        if (p3.isCovered(it)) stats.coveredTrue++;
        else stats.coveredFalse++;
      } catch (e) { stats.coveredErr++; }
    });

    // inspect isCovered toString
    var isCoveredSrc = null;
    try { isCoveredSrc = Function.prototype.toString.call(p3.isCovered).slice(0, 1500); } catch (e) {}

    // inspect fly methods
    var flySrc = {};
    ["flyToPart1", "flyToPart2", "checkFly", "delItem"].forEach(function (m) {
      try { flySrc[m] = Function.prototype.toString.call(p3[m]).slice(0, 800); } catch (e) { flySrc[m] = String(e); }
    });

    // item.fly / flyToPart1 arity test without executing destructive? just toString
    var itemFly = null;
    if (items[0]) {
      itemFly = {};
      ["fly", "flyToPart1", "flyToPart2", "init", "remove"].forEach(function (m) {
        try { itemFly[m] = Function.prototype.toString.call(items[0][m]).slice(0, 600); } catch (e) {}
      });
    }

    // active orders types
    var orderTypes = (gl.part1ItemMgr._tItems || []).filter(function (x) {
      return x && x.bOpen && x.nType >= 0;
    }).map(function (x) {
      return { type: x.nType, name: bs.itemTypeName(x.nType), cur: x.nCurCount_1, need: x.nTotalCount };
    });

    return j({
      stats: stats,
      orderTypes: orderTypes,
      samples: samples,
      isCoveredSrc: isCoveredSrc,
      flySrc: flySrc,
      itemFly: itemFly
    });
  } catch (e) {
    return j({ err: String(e.stack || e) });
  }
})();
