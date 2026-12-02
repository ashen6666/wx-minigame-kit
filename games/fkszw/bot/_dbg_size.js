(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === name) return cs[i]; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
    return null;
  }
  function findSpriteNode(n, d) {
    if (!n || d > 6) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Sprite') return n; }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findSpriteNode(ch[j], d + 1); if (r) return r; }
    return null;
  }
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var want = { 40: 2, 39: 2, 5: 2, 79: 1 };
    var cnt = {};
    var out = [];
    for (var i = 0; i < raw.length && out.length < 8; i++) {
      var it = raw[i]; if (!it || !want[it.nType]) continue;
      cnt[it.nType] = (cnt[it.nType] || 0) + 1;
      if (cnt[it.nType] > want[it.nType]) continue;
      var lr = it.getRect();
      var rec = { type: it.nType, uid: it.strID, phys: [Math.round(lr.width), Math.round(lr.height)] };
      var nd = it.ndImg || it.node;
      rec.ndName = nd.name;
      var ut = null;
      (nd._components || []).forEach(function (c) { if (cname(c) === 'cc.UITransform') ut = c; });
      rec.ndUT = ut ? [ut.width, ut.height] : null;
      rec.ndHasBBW = !!(ut && ut.getBoundingBoxToWorld);
      var sn = findSpriteNode(it.node, 0);
      if (sn) {
        var sut = null;
        (sn._components || []).forEach(function (c) { if (cname(c) === 'cc.UITransform') sut = c; });
        rec.spriteNode = sn.name;
        rec.spriteUT = sut ? [Math.round(sut.width), Math.round(sut.height)] : null;
        rec.spriteWorldScale = [ +sn.worldScale.x.toFixed(2), +sn.worldScale.y.toFixed(2) ];
        if (sut && sut.getBoundingBoxToWorld) {
          try { var bb = sut.getBoundingBoxToWorld(); rec.spriteBBW = [Math.round(bb.width), Math.round(bb.height)]; } catch (e) { rec.bbwErr = String(e); }
        }
      }
      out.push(rec);
    }
    return JSON.stringify({ err: null, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
