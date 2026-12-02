(function () {
  // select_level.js — stateless step machine for opening a DESIGNATED level
  // from the home level list (btnMoreLevel → LevelLayer → showPage → ndItem).
  // Host sets document.gameContext.__fkszwWantLv = N, then polls this file.
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ ok: false, err: 'noG' });
  var cc = G.cc;
  var target = parseInt(G.__fkszwWantLv, 10);
  if (!target || target < 1) return JSON.stringify({ ok: false, err: 'no-want-lv' });

  function fn(n, name, d) {
    if (!n || d > 14) return null;
    if ((n.name || "") === name) return n;
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = fn(ch[j], name, d + 1); if (r) return r; }
    return null;
  }
  function fcomp(n, name, d) {
    if (!n || d > 14) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i], cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = fcomp(ch[j], name, d + 1); if (r) return r; }
    return null;
  }
  function labStr(node) {
    if (!node) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) if (cs[i] && typeof cs[i].string === "string") return cs[i].string;
    return null;
  }
  function clickNode(node) {
    if (!node) return false;
    try {
      var ET = cc.Node.EventType;
      node.emit(ET.TOUCH_END, {
        type: ET.TOUCH_END, target: node, currentTarget: node,
        getUILocation: function () { return { x: 0, y: 0 }; },
        getLocation: function () { return { x: 0, y: 0 }; }
      });
      return true;
    } catch (e) { return false; }
  }

  var scene = cc.director.getScene();

  // Already in the target level → done.
  var gl = fcomp(scene, "GameLayer", 0);
  if (gl && gl.boardServices && gl.boardServices.level === target) {
    var n = gl.part3ItemMgr && gl.part3ItemMgr._tItems ? gl.part3ItemMgr._tItems.length : 0;
    return JSON.stringify({ ok: true, done: true, where: "game", level: target, items: n });
  }

  var lv = fn(scene, "LevelLayer", 0);
  if (lv && lv.activeInHierarchy !== false) {
    var comp = fcomp(lv, "LevelLayer", 0);
    if (!comp) return JSON.stringify({ ok: false, err: "no-LevelLayer-comp" });
    var pageSize = comp._pageSize || 12;
    var wantPage = Math.floor((target - 1) / pageSize);
    if (comp._pageIndex !== wantPage) {
      try { comp.showPage(wantPage); return JSON.stringify({ ok: true, action: "show-page", page: wantPage }); }
      catch (e) { return JSON.stringify({ ok: false, err: "showPage:" + String(e && e.message || e) }); }
    }
    // Find the active list cell whose labLevel is exactly 「第target关」.
    var listv = fn(lv, "ndListView", 0);
    var mv = null;
    (listv && listv._components || []).forEach(function (c) { if (c && c.__classname__ === "MListView") mv = c; });
    var hit = null;
    var re = new RegExp("^第\\s*" + target + "\\s*关$");
    ((mv && mv._tItemObj) || []).forEach(function (it) {
      var node = (it && it.node) || it;
      if (!node || hit || node.activeInHierarchy === false) return;
      var lab = (labStr(fn(node, "labLevel", 0)) || "").trim();
      if (re.test(lab)) hit = node;
    });
    if (!hit) return JSON.stringify({ ok: false, err: "item-not-visible", page: comp._pageIndex });
    if (clickNode(hit)) return JSON.stringify({ ok: true, action: "click-item", level: target });
    return JSON.stringify({ ok: false, err: "click-failed" });
  }

  // Home → open the level list first.
  var home = fcomp(scene, "HomeLayer", 0);
  if (home) {
    var btn = fn(home.node, "btnMoreLevel", 0);
    if (btn && clickNode(btn)) return JSON.stringify({ ok: true, action: "open-list" });
    return JSON.stringify({ ok: false, err: "no-btnMoreLevel" });
  }

  // In some other GameLayer: let the host use startNextLevel instead.
  return JSON.stringify({ ok: false, err: gl ? "in-other-game" : "no-home-no-list", where: gl ? "game" : "unknown" });
})();
