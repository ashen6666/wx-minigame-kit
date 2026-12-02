// Close the reward/photo popup(s) blocking the board. Synthetic TOUCH_END
// does NOT fire these (clickEvents=0 — the game binds them internally), so
// call the popup component's own close() like ensure_level.autoClosePopups.
// NEVER close WinPopup: it holds the 「下一关」 button.
(function () {
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ ok: false, err: "noCC" });
  var cc = G.cc;
  function findNode(n, name, d) {
    if (!n || d > 14) return null;
    if ((n.name || "") === name) return n;
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findNode(ch[j], name, d + 1); if (r) return r; }
    return null;
  }
  var scene = cc.director.getScene();
  var closed = [];
  ["PhotoPopup", "RewardPopup", "GainPopup"].forEach(function (nm) {
    var p = findNode(scene, nm, 0);
    if (!p || p.active === false) return;
    var cs = p._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn && /^[A-Z]/.test(cn) && cn.indexOf("cc.") !== 0 && typeof c.close === "function") {
        try { c.close(); closed.push(nm + "." + cn); } catch (e) {}
        break;
      }
    }
  });
  var still = findNode(scene, "PhotoPopup", 0);
  return JSON.stringify({ ok: !still || still.active === false, closed: closed });
})();
