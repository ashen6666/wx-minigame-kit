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
    function findCam(node, depth) {
      if (!node || depth > 16) return null;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Camera') return cs[i]; }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) { var r = findCam(ch[j], depth + 1); if (r) return r; }
      return null;
    }
    var glay = (function f(n, d) {
      if (!n || d > 16) return null;
      var cs = n._components || [];
      for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'GameLayer') return cs[i]; }
      var ch = n.children || [];
      for (var j = 0; j < ch.length; j++) { var r = f(ch[j], d + 1); if (r) return r; }
      return null;
    })(scene, 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it) continue;
      var nd = it.node; if (!nd) continue;
      var wp = nd.worldPosition;
      var w = 0, h = 0;
      try { var lr = it.getRect(); w = lr.width; h = lr.height; } catch (e) {}
      var a = nd.angle || 0, rad = a * Math.PI / 180;
      // rotated half-extent (conservative)
      var he = (Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad))) / 2;
      var ve = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2;
      if (wp.x - he < x0) x0 = wp.x - he;
      if (wp.x + he > x1) x1 = wp.x + he;
      if (wp.y - ve < y0) y0 = wp.y - ve;
      if (wp.y + ve > y1) y1 = wp.y + ve;
    }
    var spanX = x1 - x0, spanY = y1 - y0;
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    var CW = cc.game.canvas.width, CH = cc.game.canvas.height;
    var aspect = CW / CH;
    var PADW = 40, PADH = 40;
    var need = Math.max((spanY + PADH) / 2, (spanX + PADW) / (2 * aspect));
    var cam = findCam(scene, 0);
    var camNode = cam.node;
    window.__camSave = {
      orthoHeight: cam.orthoHeight,
      pos: { x: camNode.position.x, y: camNode.position.y, z: camNode.position.z },
      mask: findNode(scene, 'ndPart3', 0)
    };
    var mnode = window.__camSave.mask;
    var maskComp = null;
    (mnode._components || []).forEach(function (c) { if (cname(c) === 'cc.Mask') maskComp = c; });
    window.__camSave.maskComp = maskComp;
    window.__camSave.maskEnabled = maskComp ? maskComp.enabled : null;
    if (maskComp) maskComp.enabled = false;
    cam.orthoHeight = need;
    camNode.setPosition(cx, cy, camNode.position.z);
    return JSON.stringify({
      err: null,
      bbox: { x0: +x0.toFixed(1), y0: +y0.toFixed(1), x1: +x1.toFixed(1), y1: +y1.toFixed(1) },
      span: { x: +spanX.toFixed(1), y: +spanY.toFixed(1) },
      center: { x: +cx.toFixed(1), y: +cy.toFixed(1) },
      oldOrtho: window.__camSave.orthoHeight,
      newOrtho: +need.toFixed(1),
      visibleWorld: { w: +(2 * need * aspect).toFixed(1), h: +(2 * need).toFixed(1) },
      canvas: { w: CW, h: CH },
      maskDisabled: !!maskComp
    });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
