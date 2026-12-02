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
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var out = [];
    for (var i = 0; i < raw.length && out.length < 12; i++) {
      var it = raw[i]; if (!it) continue;
      var nd = it.ndImg || it.node;
      out.push({
        type: it.nType,
        angle: nd.angle != null ? +nd.angle.toFixed(1) : null,
        eulerAnglesZ: nd.eulerAngles ? +nd.eulerAngles.z.toFixed(1) : null,
        worldAngle: nd.worldAngle != null ? +nd.worldAngle.toFixed(1) : null,
        hasGetAngle: typeof nd.getAngle === 'function' ? +nd.getAngle().toFixed(1) : null
      });
    }
    return JSON.stringify({ err: null, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
