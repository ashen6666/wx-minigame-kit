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
    var m = findNode(scene, 'ndPart3', 0);
    var mc = null;
    (m._components || []).forEach(function (c) { if (cname(c) === 'cc.Mask') mc = c; });
    var st = { enabled: mc.enabled, _enabled: mc._enabled, useStencil: mc._useStencil !== undefined ? mc._useStencil : null };
    // force-enable back
    mc.enabled = true;
    st.afterForce = mc.enabled;
    // camera state too
    function findCam(node, depth) {
      if (!node || depth > 16) return null;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Camera') return cs[i]; }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) { var r = findCam(ch[j], depth + 1); if (r) return r; }
      return null;
    }
    var cam = findCam(scene, 0);
    st.cam = { ortho: +cam.orthoHeight.toFixed(1), x: +cam.node.position.x.toFixed(1), y: +cam.node.position.y.toFixed(1) };
    return JSON.stringify({ err: null, mask: st });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
