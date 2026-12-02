(function () {
  var G = document.gameContext, cc = G && G.cc;
  if (!cc) return JSON.stringify({ err: 'noCC' });
  function f(n, name, d) { if (!n || d > 14) return null; var cs = n._components || []; for (var i = 0; i < cs.length; i++) { var c = cs[i], cn = c && (c.__classname__ || (c.constructor && c.constructor.name)); if (cn === name) return c; } var ch = n.children || []; for (var j = 0; j < ch.length; j++) { var r = f(ch[j], name, d + 1); if (r) return r; } return null; }
  function fn(n, name, d) { if (!n || d > 14) return null; if ((n.name || '') === name) return n; var ch = n.children || []; for (var j = 0; j < ch.length; j++) { var r = fn(ch[j], name, d + 1); if (r) return r; } return null; }
  var sc = cc.director.getScene();
  var gl = f(sc, 'GameLayer', 0);
  var win = fn(sc, 'WinPopup', 0); var winOn = !!(win && win.activeInHierarchy !== false);
  var lose = fn(sc, 'LosePopup', 0) || fn(sc, 'FailPopup', 0); var loseOn = !!(lose && lose.activeInHierarchy !== false);
  var level = gl && gl.boardServices ? gl.boardServices.level : null;
  var items = gl && gl.part3ItemMgr && gl.part3ItemMgr._tItems ? gl.part3ItemMgr._tItems.length : null;
  var p2 = gl && gl.part2ItemMgr; var bufUsed = 0, bufOpen = 0;
  if (p2 && p2._tItems) { p2._tItems.forEach(function (b) { if (!b || !b.bOpen) return; bufOpen++; if (b.nType >= 0) bufUsed++; }); }
  var home = f(sc, 'HomeLayer', 0);
  return JSON.stringify({ level: level, items: items, win: winOn, lose: loseOn, buf: bufUsed + '/' + bufOpen, where: gl ? 'game' : (home ? 'home' : '?') });
})();
