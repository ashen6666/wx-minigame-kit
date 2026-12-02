(function () {
  // Click up to N free items of type __probeType (edit T/N before eval).
  var T = 713;
  var N = 6;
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
  var p3 = gl.part3ItemMgr;
  var clicked = [];
  var its = (p3._tItems || []).slice();
  for (var i = 0; i < its.length && clicked.length < N; i++) {
    var it = its[i];
    if (!it || it.eState || it.nType !== T) continue;
    var r = null;
    try { r = it.getRect(); } catch (e) { continue; }
    if (!r) continue;
    var cov;
    try { cov = !!p3.isCovered(it, r, it.getSiblingIndex ? it.getSiblingIndex() : 0); } catch (e) { continue; }
    if (cov) continue;
    try { if (p3.checkFly(it)) clicked.push(it.strID); } catch (e) {}
  }
  return JSON.stringify({ clickedType: T, n: clicked.length, ids: clicked });
})();
