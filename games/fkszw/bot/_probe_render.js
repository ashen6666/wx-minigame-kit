(function () {
  var G = document.gameContext;
  var cc = G.cc;

  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findComp(ch[j], name, depth + 1);
      if (r) return r;
    }
    return null;
  }
  function findAllCameras(node, out, depth) {
    if (!node || depth > 16) return;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === 'cc.Camera') out.push(c);
    }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) findAllCameras(ch[j], out, depth + 1);
  }

  var res = { err: null };
  try {
    // canvas / view info
    var cv = document.querySelector && document.querySelector('canvas');
    res.canvas = cv ? {
      width: cv.width, height: cv.height,
      styleW: cv.style && cv.style.width, styleH: cv.style && cv.style.height,
      rect: cv.getBoundingClientRect ? (function (r) { return { x: r.x, y: r.y, w: r.width, h: r.height }; })(cv.getBoundingClientRect()) : null
    } : 'no-canvas';
    res.win = { dpr: window.devicePixelRatio, innerW: window.innerWidth, innerH: window.innerHeight };
    try {
      res.view = {
        design: cc.view.getDesignResolutionSize && (function (d) { return { w: d.width, h: d.height }; })(cc.view.getDesignResolutionSize()),
        visible: cc.view.getVisibleSize && (function (d) { return { w: d.width, h: d.height }; })(cc.view.getVisibleSize()),
        canvasSize: cc.view.getCanvasSize && (function (d) { return { w: d.width, h: d.height }; })(cc.view.getCanvasSize()),
        scaleX: cc.view.getScaleX && cc.view.getScaleX(),
        scaleY: cc.view.getScaleY && cc.view.getScaleY(),
        translateX: cc.view.getTranslateX && cc.view.getTranslateX(),
        translateY: cc.view.getTranslateY && cc.view.getTranslateY(),
        viewport: cc.view.getViewportRect && (function (r) { return { x: r.x, y: r.y, w: r.width, h: r.height }; })(cc.view.getViewportRect())
      };
    } catch (e0) { res.viewErr = String(e0); }
    res.winSize = cc.winSize ? { w: cc.winSize.width, h: cc.winSize.height } : null;

    var scene = cc.director.getScene();
    var gl = findComp(scene, 'GameLayer', 0);
    var p3 = gl && gl.part3ItemMgr;
    var raw = p3 && (p3._tItems || []).slice();
    res.itemCount = raw ? raw.length : 0;
    res.roundState = gl && gl.round && gl.round.state;

    var cams = [];
    findAllCameras(scene, cams, 0);
    res.camCount = cams.length;
    res.cams = cams.map(function (c) {
      var o = {
        name: c.node && c.node.name,
        projection: c.projection,
        orthoHeight: c._orthoHeight != null ? c._orthoHeight : (c.orthoHeight || null),
        visibility: c.visibility,
        clearFlags: c.clearFlags,
        rect: c.rect ? { x: c.rect.x, y: c.rect.y, w: c.rect.width, h: c.rect.height } : null,
        viewport: c.viewport ? { x: c.viewport.x, y: c.viewport.y, w: c.viewport.width, h: c.viewport.height } : null,
        camWorld: c.node && c.node.worldPosition ? { x: c.node.worldPosition.x, y: c.node.worldPosition.y, z: c.node.worldPosition.z } : null
      };
      return o;
    });

    // sample items: world pos, rect, and worldToScreen via each camera
    var samples = [];
    if (raw && cams.length) {
      for (var i = 0; i < raw.length && samples.length < 6; i++) {
        var it = raw[i];
        if (!it) continue;
        var nd = it.node;
        var wp = nd && nd.worldPosition ? { x: nd.worldPosition.x, y: nd.worldPosition.y, z: nd.worldPosition.z } : null;
        var rect = null;
        try { var lr = it.getRect(); rect = lr ? { x: lr.x, y: lr.y, w: lr.width, h: lr.height } : null; } catch (e) {}
        var scr = [];
        for (var ci = 0; ci < cams.length; ci++) {
          var out = {};
          try {
            if (cams[ci].worldToScreen3D && wp) {
              var p = cams[ci].worldToScreen3D(new cc.Vec3(wp.x, wp.y, wp.z));
              out.w2s = { x: p.x, y: p.y, z: p.z };
            }
          } catch (e1) { out.e1 = String(e1); }
          try {
            if (cams[ci].worldToScreen && wp) {
              var q = cams[ci].worldToScreen(new cc.Vec3(wp.x, wp.y, wp.z));
              out.w2sOld = { x: q.x, y: q.y };
            }
          } catch (e2) { out.e2 = String(e2); }
          scr.push(out);
        }
        samples.push({ type: it.nType, uid: it.strID + '#' + (it.getSiblingIndex ? it.getSiblingIndex() : i), wp: wp, rect: rect, scr: scr });
      }
    }
    res.samples = samples;
    return JSON.stringify(res, null, 1);
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
