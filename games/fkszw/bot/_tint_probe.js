(function () {
  // Tint two ON-SCREEN extremes pure red / pure blue (colors absent from game art).
  var MODE = 'set';
  var G = document.gameContext;
  var cc = G.cc;
  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { var c = cs[i]; var cn = c && (c.__classname__ || (c.constructor && c.constructor.name)); if (cn === name) return c; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
    return null;
  }
  function getSprite(it) {
    var nd = it.ndImg || it.node;
    var cs = nd._components || [];
    for (var c = 0; c < cs.length; c++) {
      var cn = cs[c] && (cs[c].__classname__ || (cs[c].constructor && cs[c].constructor.name));
      if (cn === 'cc.Sprite') return cs[c];
    }
    return null;
  }
  function uidOf(it, i) { return it.strID + '#' + (it.getSiblingIndex ? it.getSiblingIndex() : i); }
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();

    var want = { '337-4#140': [255, 0, 0, 'RED-wallet-left'], '8-4#117': [0, 40, 255, 'BLUE-bottle-right'] };
    var out = [];
    if (MODE === 'set') {
      window.__tintSave = [];
      for (var i = 0; i < raw.length; i++) {
        var it = raw[i]; if (!it) continue;
        var u = uidOf(it, i);
        if (!want[u]) continue;
        var sp = getSprite(it);
        if (!sp) { out.push({ uid: u, err: 'no sprite' }); continue; }
        window.__tintSave.push({ sp: sp, r: sp.color.r, g: sp.color.g, b: sp.color.b });
        sp.color = new cc.Color(want[u][0], want[u][1], want[u][2], 255);
        var lr = it.getRect ? it.getRect() : null;
        out.push({ uid: u, tag: want[u][3], rect: lr ? { x: +lr.x.toFixed(1), y: +lr.y.toFixed(1), w: lr.width, h: lr.height } : null });
      }
    }
    return JSON.stringify({ err: null, mode: MODE, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
