(function () {
  // Read-only introspection: what fields do live order-slot objects expose?
  // Dump is guessing nCurCount_1 / nTotalCount; lv42 shows cur=0 though 5 纸袋
  // were consumed from the board → progress must live elsewhere.
  var G = document.gameContext;
  var cc = G && G.cc;
  if (!cc) return JSON.stringify({ err: "noCC" });
  function f(n, name, d) {
    if (!n || d > 14) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i], cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = f(ch[j], name, d + 1); if (r) return r; }
    return null;
  }
  var gl = f(cc.director.getScene(), "GameLayer", 0);
  if (!gl) return JSON.stringify({ err: "noGameLayer" });
  var p1 = gl.part1ItemMgr;
  var out = {
    orderIdx: p1 && p1._nCurOrderIndex,
    p3left: gl.part3ItemMgr && gl.part3ItemMgr._tItems ? gl.part3ItemMgr._tItems.length : -1
  };
  // every non-function own prop of the first 3 slots, plus prototype props
  out.slots = (p1._tItems || []).slice(0, 3).map(function (o) {
    if (!o) return null;
    var p = {};
    for (var k in o) {
      var v;
      try { v = o[k]; } catch (e) { continue; }
      if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") p[k] = v;
    }
    return p;
  });
  out.dataHead = (p1._tData || []).slice(0, 4);
  return JSON.stringify(out);
})();
