(function () {
  try {
    var G = document.gameContext;
    var cc = G.cc;
    cc.director.resume();
    return JSON.stringify({ resumed: true });
  } catch (e) { return JSON.stringify({ err: String(e) }); }
})();
