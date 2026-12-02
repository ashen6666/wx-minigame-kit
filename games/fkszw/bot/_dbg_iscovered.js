(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === name) return cs[i]; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
    return null;
  }
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var src = p3.isCovered.toString();
    // 找饮水杯(type628?) 和压它的拉面：从当前盘面找 covered 的杯
    var raw = (p3._tItems || []).slice();
    var cups = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it) continue;
      var nm = ''; try { nm = glay.boardServices.itemTypeName(it.nType); } catch (e) {}
      if (nm !== '饮水杯') continue;
      var lr = it.getRect();
      var cov = p3.isCovered(it, lr, it.getSiblingIndex());
      cups.push({ uid: it.strID + '#' + it.getSiblingIndex(), sib: it.getSiblingIndex(), covered: !!cov, rect: [Math.round(lr.x), Math.round(lr.y), Math.round(lr.width), Math.round(lr.height)] });
    }
    return JSON.stringify({ err: null, isCoveredSrc: src.slice(0, 1500), cups: cups });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
