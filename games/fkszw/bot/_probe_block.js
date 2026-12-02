(function () {
  var G = document.gameContext;
  if (!G) return JSON.stringify({ err: 'no gameContext' });
  var out = {};
  ['__fkszwPlanBot', '__fkszwOnlineBot', '__fkszwBot'].forEach(function (k) {
    var b = G[k];
    out[k] = b ? { running: !!b.running, status: b.status || null, idx: b.idx, timer: !!b.timer } : null;
  });
  var cc = G.cc;
  try {
    var scene = cc.director.getScene();
    out.scene = scene && scene.name;
    var layers = [];
    (function walk(n, d) {
      if (!n || d > 3) return;
      if (n.activeInHierarchy && /Layer|PopUp|Dialog|Win|Lose|Guide|Mask/i.test(n.name || '')) {
        layers.push(n.name + (n.opacity != null ? '/op' + n.opacity : ''));
      }
      var ch = n.children || [];
      for (var i = 0; i < ch.length; i++) walk(ch[i], d + 1);
    })(scene, 0);
    out.layers = layers.slice(0, 30);
    function f(n, name, d) {
      if (!n || d > 14) return null;
      var cs = n._components || [];
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i], cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
        if (cn === name) return c;
      }
      var ch = n.children || [];
      for (var j = 0; j < ch.length; j++) { var r = f(ch[j], name, d + 1); if (r) return r; }
      return null;
    }
    var gl = f(scene, 'GameLayer', 0);
    if (gl) {
      out.gameRound = gl.round ? { state: gl.round.state } : null;
      out.items = gl.part3ItemMgr && gl.part3ItemMgr._tItems ? gl.part3ItemMgr._tItems.length : null;
    }
    out.noRestart = G.__fkszwNoRestart || null;
    out.forceNew = G.__fkszwForceNew || null;
  } catch (e) {
    out.err = String(e);
  }
  return JSON.stringify(out);
})();
