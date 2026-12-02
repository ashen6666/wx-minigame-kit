(function () {
  // 精确采集：贴图节点 4 角 → node.worldMatrix 变换到世界 → camera.worldToScreen 到屏幕。
  // 输出：tight(4角屏幕AABB) + rot(中心/宽高/角度/镜像) 两种画法。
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
  function findCam(node, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Camera') return cs[i]; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findCam(ch[j], depth + 1); if (r) return r; }
    return null;
  }
  function findSpriteNode(n, d) {
    if (!n || d > 6) return null;
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.Sprite') return n; }
    var ch = n.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findSpriteNode(ch[j], d + 1); if (r) return r; }
    return null;
  }
  function getUT(n) {
    var cs = n._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === 'cc.UITransform') return cs[i]; }
    return null;
  }
  try {
    var scene = cc.director.getScene();
    var cam = findCam(scene, 0);
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var bs = glay.boardServices;
    var raw = (p3._tItems || []).slice();
    var items = [];
    var M = new cc.Mat4();
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i];
      if (!it || !it.getRect) continue;
      var lr = null; try { lr = it.getRect(); } catch (e) {}
      if (!lr) continue;
      var covered = false; try { covered = !!p3.isCovered(it, lr, it.getSiblingIndex()); } catch (e) {}
      var sn = findSpriteNode(it.node, 0);
      var ut = sn ? getUT(sn) : null;
      if (!sn || !ut || !ut.width) continue;
      // 4 corners local (center anchor) -> world -> screen
      var w = ut.width, h = ut.height;
      var m = sn.worldMatrix;
      var cornersL = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
      var cs2 = [];
      for (var c = 0; c < 4; c++) {
        var wp = new cc.Vec3();
        cc.Vec3.transformMat4(wp, new cc.Vec3(cornersL[c][0], cornersL[c][1], 0), m);
        var v = cam.worldToScreen(new cc.Vec3(wp.x, wp.y, 0));
        cs2.push([v.x, v.y]);
      }
      var xs = cs2.map(function (p) { return p[0]; }), ys = cs2.map(function (p) { return p[1]; });
      var tight = { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys), w: Math.max.apply(null, xs) - Math.min.apply(null, xs), h: Math.max.apply(null, ys) - Math.min.apply(null, ys) };
      // rot params: edge0 = c0->c1 (local bottom edge), edge3 = c0->c3 (local left edge)
      var cx = (cs2[0][0] + cs2[1][0] + cs2[2][0] + cs2[3][0]) / 4;
      var cy = (cs2[0][1] + cs2[1][1] + cs2[2][1] + cs2[3][1]) / 4;
      var e0x = cs2[1][0] - cs2[0][0], e0y = cs2[1][1] - cs2[0][1];
      var e3x = cs2[3][0] - cs2[0][0], e3y = cs2[3][1] - cs2[0][1];
      var W = Math.sqrt(e0x * e0x + e0y * e0y), H = Math.sqrt(e3x * e3x + e3y * e3y);
      var ang = Math.atan2(e0y, e0x) * 180 / Math.PI;
      // mirror: signed area of (e0,e3); normal CCW-in-screen local bottom->left should be negative cross? compute both, pick convention empirically
      var cross = e0x * e3y - e0y * e3x;
      items.push({
        uid: it.strID + '#' + (it.getSiblingIndex ? it.getSiblingIndex() : i),
        name: bs.itemTypeName ? bs.itemTypeName(it.nType) : '',
        type: it.nType,
        sib: it.getSiblingIndex ? it.getSiblingIndex() : i,
        covered: covered,
        sx: +tight.x.toFixed(1), sy: +tight.y.toFixed(1), sw: +tight.w.toFixed(1), sh: +tight.h.toFixed(1),
        rcx: +cx.toFixed(1), rcy: +cy.toFixed(1), rw: +W.toFixed(1), rh: +H.toFixed(1),
        rang: +ang.toFixed(1), rmir: cross < 0 ? 1 : 0
      });
    }
    return JSON.stringify({ err: null, canvas: { w: cc.game.canvas.width, h: cc.game.canvas.height }, items: items });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
