(function () {
  try {
    var G = document.gameContext;
    var cc = G.cc;
    var scene = cc.director.getScene();
    function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
    function findNode(node, name, depth) {
      if (!node || depth > 16) return null;
      if (node.name === name) return node;
      var ch = node.children || [];
      for (var i = 0; i < ch.length; i++) { var r = findNode(ch[i], name, depth + 1); if (r) return r; }
      return null;
    }
    var nd3 = findNode(scene, 'ndPart3', 0);
    if (!nd3) return JSON.stringify({ err: 'no ndPart3' });
    function desc(n, d) {
      var o = {
        name: n.name,
        pos: { x: +n.position.x.toFixed(1), y: +n.position.y.toFixed(1) },
        scale: { x: n.scale.x, y: n.scale.y },
        size: n._contentSize ? { w: n._contentSize.width, h: n._contentSize.height } : null,
        comps: (n._components || []).map(cname).filter(Boolean)
      };
      if (d < 2) { o.children = (n.children || []).slice(0, 8).map(function (c) { return desc(c, d + 1); }); }
      else { o.childCount = (n.children || []).length; }
      return o;
    }
    // mask comps in subtree
    var masks = [];
    (function walk(n, d) {
      var cs = n._components || [];
      for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Mask') { masks.push({ node: n.name, type: cs[i].type, rect: n._contentSize ? { w: n._contentSize.width, h: n._contentSize.height } : null }); } }
      var ch = n.children || [];
      for (var j = 0; j < ch.length; j++) walk(ch[j], d + 1);
    })(nd3, 0);
    var parent = nd3.parent;
    return JSON.stringify({ err: null, nd3: desc(nd3, 0), parentName: parent ? parent.name : null, masksInSubtree: masks });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
