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
  var p3 = gl.part3ItemMgr, p1 = gl.part1ItemMgr;
  var its = p3._tItems || [];
  var free = [];
  var coveredErr = 0;
  its.forEach(function (it) {
    if (!it || it.eState) return;
    var cov;
    try { cov = p3.isCovered(it); } catch (e) { coveredErr++; return; }
    if (!cov) free.push({ id: it.strID, t: it.nType });
  });
  var types = {};
  free.forEach(function (x) { types[x.t] = (types[x.t] || 0) + 1; });
  var active = {};
  (p1._tItems || []).forEach(function (o) { if (o && o.bOpen && o.nType >= 0 && (o.nTotalCount || 0) - (o.nCurCount_1 || 0) > 0) active[o.nType] = true; });
  return JSON.stringify({
    total: its.length, freeN: free.length, coveredErr: coveredErr,
    freeTypeCounts: types, activeTypes: Object.keys(active),
    freeSample: free.slice(0, 12),
    orderIdx: p1._nCurOrderIndex
  });
})();
