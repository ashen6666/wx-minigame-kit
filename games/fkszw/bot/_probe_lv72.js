(function () {
  // Forensics on lv72 stuck board: why did 11 order clicks NOT increment cur?
  var G = document.gameContext;
  var cc = G && G.cc;
  if (!cc) return JSON.stringify({ err: "noCC" });
  function f(n, name, d) {
    if (!n || d > 14) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i], cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = f(ch[j], name, d + 1); if (r) return r; }
    return null;
  }
  var gl = f(cc.director.getScene(), "GameLayer", 0);
  if (!gl) return JSON.stringify({ err: "noGameLayer (where are we?)" });
  var p1 = gl.part1ItemMgr, p2 = gl.part2ItemMgr, p3 = gl.part3ItemMgr;
  var out = {
    roundState: gl.round && gl.round.state,
    orderIdx: p1 && p1._nCurOrderIndex,
    openN: p1 && p1._nCurPartCount,
    slots: (p1._tItems || []).map(function (o, i) {
      return o ? { i: i, t: o.nType, c1: o.nCurCount_1, c2: o.nCurCount_2, tot: o.nTotalCount, open: !!o.bOpen, rev: o.orderRevision, trans: o.bOrderTransitioning } : null;
    }),
    bufUsed: (p2._tItems || []).map(function (b) { return b && b.bOpen ? (b.nType >= 0 ? b.nType : (b.strID || '-')) : null; }).filter(Boolean),
    p3: p3._tItems ? p3._tItems.length : -1,
    dataHead: (p1._tData || []).slice(0, 6).map(function (d) { return d.type + 'x' + d.count; }),
    dataLen: (p1._tData || []).length
  };
  // free-item census: what types are actually clickable right now?
  var free = {};
  (p3._tItems || []).forEach(function (it) {
    if (!it || it.eState) return;
    var r = null; try { r = it.getRect(); } catch (e) { return; }
    if (!r) return;
    var cov; try { cov = !!p3.isCovered(it, r, it.getSiblingIndex ? it.getSiblingIndex() : 0); } catch (e) { return; }
    if (!cov) free[it.nType] = (free[it.nType] || 0) + 1;
  });
  out.freeTypes = free;
  return JSON.stringify(out);
})();
