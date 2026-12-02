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

  function j(v) {
    var seen = [];
    return JSON.stringify(v, function (key, val) {
      if (val == null || typeof val !== "object") return typeof val === "function" ? "[fn]" : val;
      if (seen.indexOf(val) >= 0) return "[cycle]";
      if (val._parent !== undefined && val._children !== undefined) return { __node: String(val.name || "") };
      seen.push(val);
      return val;
    });
  }

  try {
    var scene = cc.director.getScene();
    var gl = findComp(scene, "GameLayer", 0);
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;

    function isCovered(it) {
      try {
        return !!p3.isCovered(it, it.getRect(), it.getSiblingIndex());
      } catch (e) {
        return null;
      }
    }

    var orderTypes = {};
    (p1._tItems || []).forEach(function (o) {
      if (o && o.bOpen && o.nType >= 0) orderTypes[o.nType] = true;
    });

    var freeBuf = 0;
    (p2._tItems || []).forEach(function (b) {
      if (b && b.bOpen && (!b.strID || b.strID === "") && b.nType < 0) freeBuf++;
    });

    var uncovered = [];
    var covered = 0;
    var unknown = 0;
    (p3._tItems || []).forEach(function (it) {
      if (!it || it.eState) return;
      var c = isCovered(it);
      if (c === true) covered++;
      else if (c === false) {
        uncovered.push({
          id: it.strID,
          type: it.nType,
          typeName: bs.itemTypeName(it.nType),
          match: !!orderTypes[it.nType],
          sib: it.getSiblingIndex()
        });
      } else unknown++;
    });

    // pick a matching uncovered item with highest sibling (topmost) first
    uncovered.sort(function (a, b) {
      if (a.match !== b.match) return a.match ? -1 : 1;
      return b.sib - a.sib;
    });

    var picked = uncovered[0] || null;
    var clickResult = null;
    if (picked) {
      var target = null;
      for (var i = 0; i < p3._tItems.length; i++) {
        if (p3._tItems[i] && p3._tItems[i].strID === picked.id && p3._tItems[i].nType === picked.type) {
          // prefer exact sibling match
          if (p3._tItems[i].getSiblingIndex() === picked.sib) {
            target = p3._tItems[i];
            break;
          }
          if (!target) target = p3._tItems[i];
        }
      }
      if (target) {
        try {
          clickResult = { id: target.strID, type: target.nType, ok: !!target.fly() };
        } catch (e) {
          clickResult = { err: String(e.message || e) };
        }
      }
    }

    return j({
      covered: covered,
      uncovered: uncovered.length,
      unknown: unknown,
      freeBuf: freeBuf,
      orderTypes: Object.keys(orderTypes),
      topUncovered: uncovered.slice(0, 15),
      picked: picked,
      clickResult: clickResult,
      afterOrders: (p1._tItems || []).filter(function (o) {
        return o && o.bOpen;
      }).map(function (o) {
        return { type: o.nType, name: bs.itemTypeName(o.nType), cur: o.nCurCount_1, need: o.nTotalCount };
      }),
      afterItems: (p3._tItems || []).length,
      afterBuf: (p2._tItems || []).map(function (b) {
        return { open: b && b.bOpen, type: b && b.nType, id: b && b.strID };
      })
    });
  } catch (e) {
    return j({ err: String(e.stack || e) });
  }
})();
