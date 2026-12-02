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
  function findCam(node, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { var cn = cs[i] && (cs[i].__classname__ || (cs[i].constructor && cs[i].constructor.name)); if (cn === 'cc.Camera') return cs[i]; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findCam(ch[j], depth + 1); if (r) return r; }
    return null;
  }
  try {
    var scene = cc.director.getScene();
    var cam = findCam(scene, 0);
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr, bs = glay.boardServices;
    var raw = (p3._tItems || []).slice();
    var CW = cc.game.canvas.width, CH = cc.game.canvas.height;
    var items = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it) continue;
      var lr = null; try { lr = it.getRect(); } catch (e) {}
      if (!lr) continue;
      var covered = false; try { covered = !!p3.isCovered(it, lr, it.getSiblingIndex()); } catch (e) {}
      var nd = it.node;
      var sx = null, sy = null;
      try { var v = cam.worldToScreen(new cc.Vec3(nd.worldPosition.x, nd.worldPosition.y, 0)); sx = +v.x.toFixed(1); sy = +v.y.toFixed(1); } catch (e) {}
      items.push({
        uid: it.strID + '#' + (it.getSiblingIndex ? it.getSiblingIndex() : i),
        type: it.nType,
        name: bs.itemTypeName ? bs.itemTypeName(it.nType) : '',
        sib: it.getSiblingIndex ? it.getSiblingIndex() : i,
        covered: covered,
        cx: sx, cy: sy,
        w: +lr.width.toFixed(1), h: +lr.height.toFixed(1),
        angle: nd.angle != null ? +nd.angle.toFixed(1) : 0
      });
    }
    // also engine screen positions for the order boxes (part1) and buffer (part2) for reference
    var meta = { canvas: { w: CW, h: CH }, level: bs.level, openBuf: p3 ? (glay.part2ItemMgr._nCurPartCount || 5) : 5 };
    return JSON.stringify({ err: null, meta: meta, items: items });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
