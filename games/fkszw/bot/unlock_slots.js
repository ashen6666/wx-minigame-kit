(function () {
  // unlock_slots.js — open order pool to 3 and buffer pool to 7 via the
  // client's own partMgr.unlock() (same call the ad reward uses, ad skipped).
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ ok: false, err: "noG" });
  var cc = G.cc;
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
  if (!gl) return JSON.stringify({ ok: false, err: "no GameLayer (not in level?)" });

  function openCount(m) {
    var n = 0;
    (m._tItems || []).forEach(function (x) { if (x && x.bOpen) n++; });
    return n;
  }
  var out = { ok: true };
  var p2 = gl.part2ItemMgr, p1 = gl.part1ItemMgr;
  out.bufferBefore = p2 ? openCount(p2) : null;
  out.orderBefore = p1 ? openCount(p1) : null;
  for (var i = 0; i < 5; i++) {
    if (!p2 || openCount(p2) >= 7) break;
    try { p2.unlock(); } catch (e) { break; }
  }
  for (var k = 0; k < 3; k++) {
    if (!p1 || openCount(p1) >= 3) break;
    try { p1.unlock(); } catch (e) { break; }
  }
  out.bufferAfter = p2 ? openCount(p2) : null;
  out.orderAfter = p1 ? openCount(p1) : null;
  out.itemsLeft = gl.part3ItemMgr && gl.part3ItemMgr._tItems ? gl.part3ItemMgr._tItems.length : null;
  return JSON.stringify(out);
})();
