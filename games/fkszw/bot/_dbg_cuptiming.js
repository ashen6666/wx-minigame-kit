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
    var p2 = glay.part2ItemMgr;
    var bs = glay.boardServices;
    var raw = (p3._tItems || []).slice();
    // 当前盘中：饮水杯 + 拉面
    var cups = [], ramen = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it) continue;
      var nm = ''; try { nm = bs.itemTypeName(it.nType); } catch (e) {}
      var lr = it.getRect(); if (!lr) continue;
      var cov = false; try { cov = !!p3.isCovered(it, lr, it.getSiblingIndex()); } catch (e) {}
      var rec = { uid: it.strID + '#' + it.getSiblingIndex(), sib: it.getSiblingIndex(), covered: cov, rect: [Math.round(lr.x), Math.round(lr.y), Math.round(lr.width), Math.round(lr.height)] };
      if (nm === '饮水杯') cups.push(rec);
      if (nm === '拉面') ramen.push(rec);
    }
    // 缓存区（part2）内容
    var buf = [];
    try {
      var bl = p2._tItems || p2._items || [];
      for (var k = 0; k < bl.length; k++) {
        var b = bl[k]; if (!b) continue;
        var bn = ''; try { bn = bs.itemTypeName(b.nType); } catch (e) {}
        buf.push(bn || String(b.nType));
      }
    } catch (e) { buf = ['ERR ' + e.message]; }
    return JSON.stringify({ err: null, cupsNow: cups, ramenCountNow: ramen.length, ramenCoveredNow: ramen.filter(function (r) { return !r.covered; }).length, bufferNow: buf, pileTotal: raw.length });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
