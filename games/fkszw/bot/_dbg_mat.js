(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
  function findSpriteNode(n, d) {
    if (!n || d > 6) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Sprite') return n; }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findSpriteNode(ch[j], d + 1); if (r) return r; }
    return null;
  }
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
    var raw = (glay.part3ItemMgr._tItems || []).slice();
    var it = null;
    for (var i = 0; i < raw.length; i++) { if (raw[i] && raw[i].strID === '40-3') { it = raw[i]; break; } }
    if (!it) return JSON.stringify({ err: 'no 40-3' });
    var sn = findSpriteNode(it.node, 0);
    var wm = sn.worldMatrix;
    var out = {
      wmType: typeof wm,
      wmCtor: wm && wm.constructor && wm.constructor.name,
      wmKeys: wm ? Object.keys(wm).slice(0, 8) : null,
      wmIsArray: Array.isArray(wm),
      wmLen: wm && wm.length,
      wm0: wm && wm[0], wm12: wm && wm[12], wm13: wm && wm[13],
      hasM: !!(wm && wm.m),
      mM0: wm && wm.m && wm.m[0],
      worldPos: { x: +sn.worldPosition.x.toFixed(1), y: +sn.worldPosition.y.toFixed(1) },
      // try transformPoint API
      tp: (function () {
        try {
          var v = new cc.Vec3();
          cc.Vec3.transformMat4(v, new cc.Vec3(0, 0, 0), wm && wm.m ? wm.m : wm);
          return { x: +v.x.toFixed(1), y: +v.y.toFixed(1) };
        } catch (e) { return 'ERR ' + e.message; }
      })()
    };
    return JSON.stringify({ err: null, dbg: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
