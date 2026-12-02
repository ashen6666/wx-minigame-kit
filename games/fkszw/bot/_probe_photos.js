(function () {
  var G = document.gameContext;
  if (!G) return JSON.stringify({ err: "no gameContext" });
  var cc = G.cc;
  function findC(n, d) {
    if (!n || d > 14) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === "GameLayer") return c;
    }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findC(ch[j], d + 1);
      if (r) return r;
    }
    return null;
  }
  try {
    var gl = findC(cc.director.getScene(), 0);
    if (!gl) return JSON.stringify({ err: "no GameLayer" });
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var raw = (p3 && p3._tItems) || [];
    var photos = [];
    var byType = {};
    for (var k = 0; k < raw.length; k++) {
      var it = raw[k];
      if (!it) continue;
      byType[it.nType] = (byType[it.nType] || 0) + 1;
      if (String(it.strID).indexOf("photo") === 0) {
        photos.push({ id: it.strID, type: it.nType, sib: it.getSiblingIndex(), state: it.eState });
      }
    }
    var orders = ((gl.part1ItemMgr && gl.part1ItemMgr._tData) || []).map(function (d) { return d.type; });
    return JSON.stringify({
      level: bs && bs.level,
      items: raw.length,
      photos: photos,
      orderTypesContaining1: orders.filter(function (t) { return t === 1; }).length,
      type1Count: byType[1] || 0,
      round: gl.round && gl.round.state
    });
  } catch (e) {
    return JSON.stringify({ err: String(e) });
  }
})();
