(function () {
  var G = document.gameContext;
  if (!G) return JSON.stringify({ err: "no gameContext" });
  var cc = G.cc;
  try {
    var scene = cc.director.getScene();
    var names = [];
    function walk(n, d) {
      if (!n || d > 4) return;
      if (n.activeInHierarchy && n.name) names.push(n.name);
      var ch = n.children || [];
      for (var i = 0; i < ch.length; i++) walk(ch[i], d + 1);
    }
    walk(scene, 0);
    var ud = null;
    try {
      var raw = G.wx && G.wx.getStorageSync ? G.wx.getStorageSync("USER_DATA") : null;
      ud = raw && raw.lv != null ? raw.lv : raw;
    } catch (e) {}
    return JSON.stringify({ scene: scene && scene.name, top: names.slice(0, 40), udLv: ud });
  } catch (e) {
    return JSON.stringify({ err: String(e) });
  }
})();
