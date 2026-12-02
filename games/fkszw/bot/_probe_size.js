(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function cname(o) { return o && (o.__classname__ || (o.constructor && c.constructor && c.constructor.name)); }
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
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var seen = {}, out = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it || seen[it.nType]) continue;
      seen[it.nType] = 1;
      var rec = { type: it.nType, name: it.strID };
      try {
        var lr = it.getRect();
        rec.rectWH = [Math.round(lr.width), Math.round(lr.height)];
      } catch (e) { rec.rectErr = String(e); }
      var nd = it.ndImg || it.node;
      var ut = null;
      (nd._components || []).forEach(function (c) { if ((c.__classname__ || '') === 'cc.UITransform') ut = c; });
      if (ut) rec.utWH = [Math.round(ut.width), Math.round(ut.height)];
      rec.scale = [ +nd.scale.x.toFixed(3), +nd.scale.y.toFixed(3) ];
      rec.wScale = [ +nd.worldScale.x.toFixed(3), +nd.worldScale.y.toFixed(3) ];
      rec.angle = nd.angle;
      var sp = getSprite(it);
      if (sp && sp.spriteFrame) {
        try {
          var os = sp.spriteFrame.originalSize || sp.spriteFrame._originalSize;
          rec.texWH = [Math.round(os.width), Math.round(os.height)];
        } catch (e) {}
        try { rec.sfSize = [Math.round(sp.spriteFrame.width), Math.round(sp.spriteFrame.height)]; } catch (e) {}
        rec.trim = sp.type; // sprite type (SIMPLE/FILLED/SLICED)
      }
      // parent chain scales
      var pcs = [];
      var pn = nd.parent;
      while (pn && pcs.length < 5) { pcs.push([+pn.scale.x.toFixed(3), +pn.scale.y.toFixed(3), pn.name]); pn = pn.parent; }
      rec.parents = pcs;
      out.push(rec);
    }
    return JSON.stringify({ err: null, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
