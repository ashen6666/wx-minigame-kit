(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
  function findCam(node, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Camera') return cs[i]; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findCam(ch[j], depth + 1); if (r) return r; }
    return null;
  }
  try {
    var scene = cc.director.getScene();
    var cam = findCam(scene, 0);
    var wp = cam.node.worldPosition;
    var H = cc.game.canvas.height;
    var p0 = cam.worldToScreen(new cc.Vec3(wp.x, wp.y, 0));
    var up = cam.worldToScreen(new cc.Vec3(wp.x, wp.y + 100, 0));
    return JSON.stringify({
      err: null,
      canvasH: H,
      camCenterScreen: { x: +p0.x.toFixed(1), y: +p0.y.toFixed(1) },
      worldUp100Screen: { x: +up.x.toFixed(1), y: +up.y.toFixed(1) },
      conclusion: up.y < p0.y ? 'world +Y -> screen -Y (引擎返回 y-up 左下原点)' : 'world +Y -> screen +Y (y-down)'
    });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
