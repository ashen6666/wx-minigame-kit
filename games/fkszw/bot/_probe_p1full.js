(function () {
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
  // FULL _tItems scan (not just first 3) — completed slots may linger.
  var slots = (p1._tItems || []).map(function (o, i) {
    if (!o) return { i: i, null: true };
    return { i: i, t: o.nType, c1: o.nCurCount_1, c2: o.nCurCount_2, tot: o.nTotalCount, open: !!o.bOpen, rev: o.orderRevision };
  });
  // any other numeric-ish tracking fields on the manager itself
  var mgr = {};
  for (var k in p1) {
    try {
      var v = p1[k];
      if (typeof v === "number" && /n[A-Z]|cur|index|order|Order|Index/.test(k)) mgr[k] = v;
    } catch (e) {}
  }
  // do _tData entries carry per-wave progress?
  var data = (p1._tData || []).slice(0, 8).map(function (d) {
    var o = {};
    for (var kk in d) {
      var v = d[kk];
      if (typeof v !== "object" && typeof v !== "function") o[kk] = v;
    }
    return o;
  });
  return JSON.stringify({ orderIdx: p1._nCurOrderIndex, openN: p1._nCurPartCount, slots: slots, mgr: mgr, data: data });
})();
