(function () {
  try {
    var G = document.gameContext;
    var cc = G && G.cc;
    var sceneName = null;
    if (cc) {
      var gl = cc.director && cc.director.globals;
      sceneName = gl && gl.scene ? gl.scene.name : null;
    }
    return JSON.stringify({ cc: !!cc, scene: sceneName });
  } catch (e) { return JSON.stringify({ err: String(e) }); }
})();
