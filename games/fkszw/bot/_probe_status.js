(function () {
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ err: "noG" });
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
  try {
    var gl = findComp(cc.director.getScene(), "GameLayer", 0);
    if (!gl) return JSON.stringify({ err: "noGL" });
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var orders = [];
    (p1._tItems || []).forEach(function (o, i) {
      if (!o || !o.bOpen) return;
      orders.push({
        i: i,
        type: o.nType,
        cur: o.nCurCount_1 || 0,
        need: o.nTotalCount || 0,
        name: bs.itemTypeName(o.nType)
      });
    });
    var buf = [];
    (p2._tItems || []).forEach(function (x) {
      if (x && x.bOpen && x.nType >= 0) buf.push({ type: x.nType, name: bs.itemTypeName(x.nType) });
    });
    var b = G.__fkszwPlanBot;
    return JSON.stringify({
      items: (p3._tItems || []).length,
      orders: orders,
      buf: buf,
      orderIndex: p1._nCurOrderIndex,
      bot: b
        ? { idx: b.idx, status: b.status, running: b.running, last: b.last, logs: b.logs.slice(-8) }
        : null
    });
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
