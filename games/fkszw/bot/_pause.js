(function () {
  try {
    var G = document.gameContext;
    var cc = G.cc;
    cc.director.pause();
    return JSON.stringify({ paused: true });
  } catch (e) { return JSON.stringify({ err: String(e) }); }
})();
