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
    var out = [];
    var seen = {};
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it) continue;
      var key = it.strID;
      if (seen[key]) continue; seen[key] = 1;
      if (out.length >= 15) break;
      var lr = it.getRect();
      var sn = findSpriteNode(it.node, 0);
      if (!sn) continue;
      out.push({
        uid: it.strID, type: it.nType,
        physWH: [Math.round(lr.width), Math.round(lr.height)],
        imgAngle: +sn.angle.toFixed(1),
        imgScale: [+sn.scale.x.toFixed(2), +sn.scale.y.toFixed(2)],
        imgUT: (function () { var u = null; (sn._components || []).forEach(function (c) { if (cname(c) === 'cc.UITransform') u = c; }); return u ? [Math.round(u.width), Math.round(u.height)] : null; })()
      });
    }
    return JSON.stringify({ err: null, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
