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
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var CW = cc.game.canvas.width, CH = cc.game.canvas.height;
    var out = [];
    // sample clickable items spread across world.x
    var cand = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it || !it.getRect) continue;
      var lr = it.getRect(); if (!lr) continue;
      var covered = false; try { covered = !!p3.isCovered(it, lr, it.getSiblingIndex()); } catch (e) {}
      if (covered) continue;
      var nd = it.node;
      cand.push({ it: it, cx: lr.x + lr.width / 2, cy: lr.y + lr.height / 2, w: lr.width, h: lr.height, rx: lr.x, ry: lr.y,
        wx: nd.worldPosition.x, wy: nd.worldPosition.y });
    }
    cand.sort(function (a, b) { return a.cx - b.cx; });
    var step = Math.max(1, Math.floor(cand.length / 8));
    for (var k = 0; k < cand.length && out.length < 8; k += step) {
      var c = cand[k];
      var s = null;
      try { var v = cam.worldToScreen(new cc.Vec3(c.wx, c.wy, 0)); s = { x: +v.x.toFixed(1), y: +v.y.toFixed(1) }; } catch (e) { s = { err: String(e) }; }
      out.push({
        name: c.it.strID, type: c.it.nType,
        rect: { x: +c.rx.toFixed(1), y: +c.ry.toFixed(1), w: c.w, h: c.h },
        world: { x: +c.wx.toFixed(1), y: +c.wy.toFixed(1) },
        w2s: s
      });
    }
    return JSON.stringify({ err: null, canvas: { w: CW, h: CH }, items: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
