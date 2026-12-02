(function () {
  // 原子采集：一次 eval 内取全部 207 件的【引擎屏幕坐标】(worldToScreen)，
  // 不经过任何我推导的映射。随后立刻截屏即同帧。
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
  try {
    var scene = cc.director.getScene();
    var cam = findCam(scene, 0);
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var bs = glay.boardServices;
    var raw = (p3._tItems || []).slice();
    // 缩放系数：相机相邻 100 世界像素的屏幕距离
    var cwp = cam.node.worldPosition;
    var a = cam.worldToScreen(new cc.Vec3(cwp.x, cwp.y, 0));
    var b = cam.worldToScreen(new cc.Vec3(cwp.x + 100, cwp.y, 0));
    var S = (b.x - a.x) / 100;
    var items = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i];
      if (!it || !it.getRect) continue;
      var lr = null; try { lr = it.getRect(); } catch (e) {}
      if (!lr) continue;
      var covered = false; try { covered = !!p3.isCovered(it, lr, it.getSiblingIndex()); } catch (e) {}
      var nd = it.node;
      var v = cam.worldToScreen(new cc.Vec3(nd.worldPosition.x, nd.worldPosition.y, 0));
      items.push({
        uid: it.strID + '#' + (it.getSiblingIndex ? it.getSiblingIndex() : i),
        name: bs.itemTypeName ? bs.itemTypeName(it.nType) : '',
        type: it.nType,
        sib: it.getSiblingIndex ? it.getSiblingIndex() : i,
        covered: covered,
        sx: +(v.x - lr.width * S / 2).toFixed(1),
        sy: +(v.y - lr.height * S / 2).toFixed(1),
        sw: +(lr.width * S).toFixed(1),
        sh: +(lr.height * S).toFixed(1)
      });
    }
    return JSON.stringify({ err: null, canvas: { w: cc.game.canvas.width, h: cc.game.canvas.height }, scale: +S.toFixed(5), items: items });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
