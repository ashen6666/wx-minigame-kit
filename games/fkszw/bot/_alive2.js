(function () {
  try {
    var G = document.gameContext;
    var cc = G.cc;
    var scene = cc.director.getScene();
    var out = { scene: scene ? scene.name : null };
    function findComp(node, name, depth) {
      if (!node || depth > 16) return null;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) { var c = cs[i]; var cn = c && (c.__classname__ || (c.constructor && c.constructor.name)); if (cn === name) return c; }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
      return null;
    }
    var glay = scene ? findComp(scene, 'GameLayer', 0) : null;
    out.hasGameLayer = !!glay;
    if (glay && glay.boardServices) {
      var bs = glay.boardServices;
      out.level = bs.level;
      try { out.roundState = glay.part3ItemMgr._nRoundState; } catch (e) {}
      try { out.items = (glay.part3ItemMgr._tItems || []).length; } catch (e) {}
    }
    return JSON.stringify(out);
  } catch (e) { return JSON.stringify({ err: String(e) }); }
})();
