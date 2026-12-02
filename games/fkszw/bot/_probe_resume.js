(function () {
  var G = document.gameContext, cc = G.cc;
  var out = {};
  try {
    if (cc.game && cc.game.resume) cc.game.resume();
    cc.director.resume();
    out.resumed = true;
    out.f1 = cc.director.getTotalFrames();
  } catch (e) { out.err = String(e); }
  return JSON.stringify(out);
})();
