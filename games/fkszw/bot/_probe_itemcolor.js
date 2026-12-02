(function () {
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
    for (var c = 0; c < cs.length; c++) { var cn = cs[c] && (cs[c].__classname__ || (cs[c].constructor && cs[c].constructor.name)); if (cn === 'cc.Sprite') return cs[c]; }
    return null;
  }
  function effColor(node) {
    // walk up multiplying node.color (Cocos UI tint)
    var r = 255, g = 255, b = 255;
    var n = node;
    while (n) {
      if (n.color) { r = r * n.color.r / 255; g = g * n.color.g / 255; b = b * n.color.b / 255; }
      n = n.parent;
    }
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
  }
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var seen = {}, out = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it || seen[it.nType]) continue; seen[it.nType] = 1;
      var sp = getSprite(it);
      var rec = { type: it.nType };
      if (sp) rec.spriteColor = { r: sp.color.r, g: sp.color.g, b: sp.color.b };
      var nd = it.ndImg || it.node;
      rec.nodeColor = nd.color ? { r: nd.color.r, g: nd.color.g, b: nd.color.b } : null;
      rec.eff = effColor(nd);
      out.push(rec);
    }
    return JSON.stringify({ err: null, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
