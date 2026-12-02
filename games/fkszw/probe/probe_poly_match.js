(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function findComp(node, name, depth) {
    if (!node || depth > 14) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (cn === name) return c;
    }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findComp(ch[j], name, depth + 1);
      if (r) return r;
    }
    return null;
  }
  var gl = findComp(cc.director.getScene(), "GameLayer", 0);
  var p3 = gl.part3ItemMgr;
  // Find PolygonHitUtil w via isCovered scopes — call getWorldPoints if exposed on a known util.
  // Instead: compare collider.worldPoints vs manual transform of points+offset.
  var items = p3._tItems || [];
  var diffs = [];
  var checked = 0;
  for (var i = 0; i < items.length && checked < 12; i++) {
    var it = items[i];
    if (!it || !it.ndImg) continue;
    var nd = it.ndImg;
    var col = nd.getComponent && nd.getComponent(cc.PolygonCollider2D);
    if (!col && nd._components) {
      for (var c = 0; c < nd._components.length; c++) {
        var cn = nd._components[c] && (nd._components[c].__classname__ || "");
        if (cn.indexOf("PolygonCollider") >= 0) {
          col = nd._components[c];
          break;
        }
      }
    }
    if (!col || !col.points || col.points.length < 3) continue;
    checked++;
    var wp = col.worldPoints || [];
    var off = col.offset || { x: 0, y: 0 };
    var mat = nd.worldMatrix;
    var rebuilt = [];
    for (var p = 0; p < col.points.length; p++) {
      var pt = col.points[p];
      var local = { x: pt.x + off.x, y: pt.y + off.y, z: 0 };
      // mat4 transform if available
      var out = { x: local.x, y: local.y };
      try {
        if (cc.math && cc.math.Vec3 && cc.math.Vec3.transformMat4) {
          var v = new cc.math.Vec3(local.x, local.y, 0);
          var d = new cc.math.Vec3();
          cc.math.Vec3.transformMat4(d, v, mat);
          out = { x: d.x, y: d.y };
        } else if (nd.getWorldPosition) {
          // fallback: use worldPoints only
          out = null;
        }
      } catch (e) {
        out = null;
      }
      if (out) rebuilt.push([out.x, out.y]);
    }
    var dumpLike = [];
    for (var w = 0; w < wp.length; w++) dumpLike.push([wp[w].x, wp[w].y]);
    var maxD = 0;
    if (rebuilt.length === dumpLike.length) {
      for (var k = 0; k < rebuilt.length; k++) {
        var dx = rebuilt[k][0] - dumpLike[k][0];
        var dy = rebuilt[k][1] - dumpLike[k][1];
        var dd = Math.sqrt(dx * dx + dy * dy);
        if (dd > maxD) maxD = dd;
      }
    }
    diffs.push({
      id: it.strID,
      nDump: dumpLike.length,
      nReb: rebuilt.length,
      maxD: maxD,
      dump0: dumpLike[0],
      reb0: rebuilt[0]
    });
  }

  // Also: after removing first N plan items conceptually — compare offline contact vs live
  // for a known covered target using dumped polys from board file is done offline.

  return JSON.stringify({ checked: checked, diffs: diffs });
})();
