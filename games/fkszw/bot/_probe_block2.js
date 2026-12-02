(function () {
  var G = document.gameContext;
  var cc = G && G.cc;
  var out = {};
  try {
    var scene = cc.director.getScene();
    // deeper active node scan
    var names = [];
    (function walk(n, d) {
      if (!n || d > 6) return;
      if (n.activeInHierarchy && n.name) names.push(n.name);
      var ch = n.children || [];
      for (var i = 0; i < ch.length; i++) walk(ch[i], d + 1);
    })(scene, 0);
    out.count = names.length;
    out.hasGameLayer = names.indexOf('GameLayer') >= 0;
    out.popups = names.filter(function (x) {
      return /Layer|PopUp|Dialog|Win|Lose|Result|Next|Guide|Settle/i.test(x);
    }).slice(0, 40);
    // engine pause state
    out.paused = cc.director.isPaused ? cc.director.isPaused() : null;
    out.gamePaused = cc.game && cc.game.pause ? undefined : undefined;
    // scheduler time — if frozen, totalFrames stops
    out.totalFrames = cc.director.getTotalFrames ? cc.director.getTotalFrames() : null;
    // debugger paused? (Runtime is paused => canvas frozen)
    out.docHidden = document.hidden;
    out.hasFocus = document.hasFocus();
  } catch (e) {
    out.err = String(e);
  }
  return JSON.stringify(out);
})();
