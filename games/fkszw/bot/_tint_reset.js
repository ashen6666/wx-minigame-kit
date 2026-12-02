(function () {
  var G = document.gameContext;
  var cc = G.cc;
  try {
    var sv = window.__tintSave || [];
    var n = 0;
    for (var s = 0; s < sv.length; s++) {
      try { sv[s].sp.color = new cc.Color(sv[s].r, sv[s].g, sv[s].b, 255); n++; } catch (e) {}
    }
    window.__tintSave = [];
    return JSON.stringify({ restored: n });
  } catch (e) { return JSON.stringify({ err: String(e) }); }
})();
