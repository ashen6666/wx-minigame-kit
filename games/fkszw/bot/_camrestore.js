(function () {
  try {
    var G = document.gameContext;
    var cc = G.cc;
    var scene = cc.director.getScene();
    function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
    function findCam(node, depth) {
      if (!node || depth > 16) return null;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Camera') return cs[i]; }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) { var r = findCam(ch[j], depth + 1); if (r) return r; }
      return null;
    }
    var sv = window.__camSave;
    if (!sv) return JSON.stringify({ err: 'no saved state' });
    var cam = findCam(scene, 0);
    cam.orthoHeight = sv.orthoHeight;
    cam.node.setPosition(sv.pos.x, sv.pos.y, sv.pos.z);
    if (sv.maskComp) sv.maskComp.enabled = sv.maskEnabled;
    window.__camSave = null;
    return JSON.stringify({ err: null, restoredOrtho: cam.orthoHeight, camPos: { x: cam.node.position.x, y: cam.node.position.y }, maskBack: sv.maskComp ? sv.maskComp.enabled : null });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
