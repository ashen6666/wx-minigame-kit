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
  function snap() {
    return (p1._tItems || []).slice(0, 3).map(function (o) {
      return o ? { t: o.nType, c1: o.nCurCount_1, c2: o.nCurCount_2, tot: o.nTotalCount, open: !!o.bOpen } : null;
    });
  }
  var active = {};
  (p1._tItems || []).forEach(function (o) { if (o && o.bOpen && o.nType >= 0 && (o.nTotalCount || 0) - (o.nCurCount_1 || 0) > 0) active[o.nType] = true; });
  var target = null;
  (p3._tItems || []).forEach(function (it) {
    if (!it || it.eState || target) return;
    var r = null;
    try { r = it.getRect(); } catch (e) { return; }
    if (!r) return;
    var cov;
    try { cov = !!p3.isCovered(it, r, it.getSiblingIndex ? it.getSiblingIndex() : 0); } catch (e) { return; }
    if (!cov && active[it.nType]) target = it;
  });
  var res = { before: snap(), activeTypes: Object.keys(active) };
  if (target) {
    res.target = { id: target.strID, t: target.nType };
    try { res.clickOk = !!p3.checkFly(target); } catch (e) { res.clickErr = String(e); }
  }
  return JSON.stringify(res);
})();
