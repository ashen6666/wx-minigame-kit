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
    var targets = { '40-3': 1, '39-3': 1, '5-5': 1 };
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it || !targets[it.strID]) continue;
      var lr = it.getRect();
      var rec = { uid: it.strID, phys: [Math.round(lr.width), Math.round(lr.height)], chain: [] };
      var sn = findSpriteNode(it.node, 0) || it.node;
      var n = sn;
      while (n && rec.chain.length < 6) {
        var ut = null;
        (n._components || []).forEach(function (c) { if (cname(c) === 'cc.UITransform') ut = c; });
        rec.chain.push({
          name: n.name,
          angle: +n.angle.toFixed(1),
          eul: n.eulerAngles ? [+n.eulerAngles.x.toFixed(1), +n.eulerAngles.y.toFixed(1), +n.eulerAngles.z.toFixed(1)] : null,
          scale: [+n.scale.x.toFixed(2), +n.scale.y.toFixed(2)],
          ut: ut ? [Math.round(ut.width), Math.round(ut.height)] : null
        });
        n = n.parent;
      }
      // collider world points
      (function findPoly(node, d) {
        if (!node || d > 6 || rec.poly) return;
        var cs = node._components || [];
        for (var k = 0; k < cs.length; k++) {
          var cn = cname(cs[k]);
          if (cn && /PolygonCollider/.test(cn)) {
            try {
              var wp = cs[k].worldPoints;
              if (wp && wp.length) rec.poly = Array.prototype.map.call(wp, function (p) { return [Math.round(p.x), Math.round(p.y)]; });
            } catch (e) {}
            return;
          }
        }
        var ch = node.children || [];
        for (var j = 0; j < ch.length; j++) findPoly(ch[j], d + 1);
      })(it.node, 0);
      out.push(rec);
    }
    return JSON.stringify({ err: null, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
