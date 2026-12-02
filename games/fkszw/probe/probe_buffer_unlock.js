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
  var gl = findComp(cc.director.getScene(), "GameLayer", 0);
  if (!gl) return JSON.stringify({ err: "noGL" });
  var p2 = gl.part2ItemMgr;
  var out = {
    unlockSrc: p2.unlock ? String(p2.unlock) : null,
    nCur: p2._nCurPartCount,
    slots: (p2._tItems || []).map(function (b, i) {
      return { slot: i, open: !!(b && b.bOpen), type: b ? b.nType : -1 };
    })
  };
  // Also check GameLayer-level ad hooks
  var names = [];
  for (var k in gl) {
    if (/unlock|ad|expand|extra/i.test(k)) names.push(k);
  }
  out.glHints = names.slice(0, 40);
  return JSON.stringify(out);
})();
