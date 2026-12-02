(function () {
  // 采集每件物品的【视觉】屏幕坐标：UITransform 世界包围盒 × 相机缩放，
  // 而不是 getRect() 的物理命中框（部分物品命中框远大于贴图，导致画框偏大）。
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
  function getUT(it) {
    var nd = it.ndImg || it.node;
    var cs = nd._components || [];
    for (var c = 0; c < cs.length; c++) { if (cname(cs[c]) === 'cc.UITransform') return cs[c]; }
    return null;
  }
  try {
    var scene = cc.director.getScene();
    var cam = findCam(scene, 0);
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var bs = glay.boardServices;
    var raw = (p3._tItems || []).slice();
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
      var nd = it.ndImg || it.node;
      var ut = getUT(it);
      // 视觉世界包围盒：优先 getBoundingBoxToWorld，退化为 size×worldScale
      var bb = null;
      if (ut && ut.getBoundingBoxToWorld) { try { bb = ut.getBoundingBoxToWorld(); } catch (e) {} }
      if ((!bb || !bb.width) && ut) {
        var ws = nd.worldScale, wp = nd.worldPosition;
        var hw = ut.width * Math.abs(ws.x) / 2, hh = ut.height * Math.abs(ws.y) / 2;
        bb = { x: wp.x - hw, y: wp.y - hh, width: hw * 2, height: hh * 2 };
      }
      if (!bb || !bb.width) {
        // 最后兜底：物理 rect（原逻辑）
        bb = { x: lr.x, y: lr.y, width: lr.width, height: lr.height };
      }
      var v1 = cam.worldToScreen(new cc.Vec3(bb.x, bb.y, 0));
      var v2 = cam.worldToScreen(new cc.Vec3(bb.x + bb.width, bb.y + bb.height, 0));
      items.push({
        uid: it.strID + '#' + (it.getSiblingIndex ? it.getSiblingIndex() : i),
        name: bs.itemTypeName ? bs.itemTypeName(it.nType) : '',
        type: it.nType,
        sib: it.getSiblingIndex ? it.getSiblingIndex() : i,
        covered: covered,
        sx: +Math.min(v1.x, v2.x).toFixed(1),
        sy: +Math.min(v1.y, v2.y).toFixed(1),
        sw: +Math.abs(v2.x - v1.x).toFixed(1),
        sh: +Math.abs(v2.y - v1.y).toFixed(1),
        mfx: nd.worldScale.x < 0 ? 1 : 0,
        mfy: nd.worldScale.y < 0 ? 1 : 0,
        hx: +lr.x.toFixed(1), hy: +lr.y.toFixed(1), hw: +lr.width.toFixed(1), hh: +lr.height.toFixed(1)
      });
    }
    return JSON.stringify({ err: null, canvas: { w: cc.game.canvas.width, h: cc.game.canvas.height }, scale: +S.toFixed(5), items: items });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
