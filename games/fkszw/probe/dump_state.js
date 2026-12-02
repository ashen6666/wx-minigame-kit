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

  function findNode(node, name, depth) {
    if (!node || depth > 16) return null;
    if (node.name === name) return node;
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findNode(ch[j], name, depth + 1);
      if (r) return r;
    }
    return null;
  }

  function labelOf(node) {
    if (!node) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      if (cs[i] && typeof cs[i].string === "string") return cs[i].string;
    }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var s = labelOf(ch[j]);
      if (s != null) return s;
    }
    return null;
  }

  function j(v) {
    var seen = [];
    return JSON.stringify(v, function (key, val) {
      if (val == null) return val;
      var t = typeof val;
      if (t === "function") return "[fn]";
      if (t !== "object") return val;
      if (seen.indexOf(val) >= 0) return "[cycle]";
      // Cocos node / component heuristics
      if (val._parent !== undefined && val._children !== undefined) {
        return { __node: String(val.name || ""), active: !!val.active };
      }
      if (val.node && val.__classname__) {
        return { __comp: String(val.__classname__), node: val.node && String(val.node.name || "") };
      }
      if (val.uuid && val.name !== undefined && val.layers !== undefined) {
        return { __node: String(val.name || "") };
      }
      seen.push(val);
      return val;
    });
  }

  try {
    var scene = cc.director.getScene();
    var gl = findComp(scene, "GameLayer", 0);
    if (!gl) return j({ err: "no GameLayer" });

    function primSnap(obj, maxKeys) {
      var o = {};
      if (!obj) return o;
      var keys = Object.keys(obj);
      for (var i = 0; i < keys.length && Object.keys(o).length < (maxKeys || 50); i++) {
        var k = keys[i];
        if (k[0] === "_") continue;
        try {
          var v = obj[k];
          var t = typeof v;
          if (t === "function") continue;
          if (v == null || t === "number" || t === "boolean" || t === "string") o[k] = v;
          else if (Array.isArray(v)) o[k] = "arr:" + v.length;
          else if (v._parent !== undefined && v._children !== undefined) o[k] = "node:" + (v.name || "");
          else if (v.__classname__) o[k] = "comp:" + v.__classname__;
          else o[k] = "obj:" + ((v.constructor && v.constructor.name) || typeof v);
        } catch (e) {
          o[k] = "err";
        }
      }
      return o;
    }

    function dumpMgr(mgr) {
      if (!mgr) return null;
      var type = mgr.__classname__ || (mgr.constructor && mgr.constructor.name);
      var keys = Object.keys(mgr).filter(function (k) {
        return k[0] !== "_" && typeof mgr[k] !== "function";
      });
      var snap = primSnap(mgr, 80);
      var arrays = {};
      keys.forEach(function (k) {
        var v = mgr[k];
        if (!Array.isArray(v)) return;
        arrays[k] = v.slice(0, 20).map(function (it) {
          if (it == null || typeof it !== "object") return it;
          if (it._parent !== undefined) return { node: it.name, active: !!it.active };
          return primSnap(it, 30);
        });
      });
      return { type: type, keys: keys, snap: snap, arrays: arrays };
    }

    var baskets = [];
    for (var bi = 1; bi <= 6; bi++) {
      var bn = findNode(scene, "Part1Item_" + bi, 0);
      if (!bn) continue;
      var ndAd = findNode(bn, "ndAd", 0);
      baskets.push({
        name: bn.name,
        active: !!bn.active,
        labName: labelOf(findNode(bn, "labName", 0)),
        cur: labelOf(findNode(bn, "lab_1", 0)),
        need: labelOf(findNode(bn, "lab_3", 0)),
        index: labelOf(findNode(bn, "labIndex", 0)),
        adActive: !!(ndAd && ndAd.active)
      });
    }

    var holds = [];
    for (var hi = 1; hi <= 8; hi++) {
      var hn = findNode(scene, "Part2Item_" + hi, 0);
      if (!hn) continue;
      var occupied = [];
      var ch = hn.children || [];
      for (var c = 0; c < ch.length; c++) {
        var cn = ch[c] && ch[c].name;
        if (cn && cn !== "ndHint" && cn.indexOf("nd") !== 0) occupied.push(cn);
        else if (cn && /^\d+-\d+/.test(cn)) occupied.push(cn);
      }
      // also list all child names for clarity
      holds.push({
        name: hn.name,
        active: !!hn.active,
        children: ch.map(function (x) {
          return x && x.name;
        }),
        hint: labelOf(findNode(hn, "Label", 0))
      });
    }

    var part3Root = findNode(scene, "ndPart3", 0);
    var items = [];
    function walkItems(node, depth) {
      if (!node || depth > 10 || items.length > 150) return;
      var nm = node.name || "";
      if (/^\d+-\d+$/.test(nm)) {
        var info = {
          id: nm,
          active: !!node.active,
          z: node.getSiblingIndex ? node.getSiblingIndex() : null,
          childNames: (node.children || []).map(function (c) {
            return c && c.name;
          })
        };
        try {
          if (node.worldPosition) {
            info.x = Math.round(node.worldPosition.x);
            info.y = Math.round(node.worldPosition.y);
          }
        } catch (e) {}
        var leaf = (node.children && node.children[0]) || node;
        var cs = leaf._components || [];
        for (var i = 0; i < cs.length; i++) {
          var comp = cs[i];
          if (!comp) continue;
          var cname = comp.__classname__ || (comp.constructor && comp.constructor.name);
          if (!cname || cname.indexOf("cc.") === 0) continue;
          info.compType = cname;
          info.comp = primSnap(comp, 40);
        }
        items.push(info);
      }
      var ch2 = node.children || [];
      for (var j = 0; j < ch2.length; j++) walkItems(ch2[j], depth + 1);
    }
    if (part3Root) walkItems(part3Root, 0);

    // boardServices method names
    var bsMethods = [];
    if (gl.boardServices) {
      var bsk = Object.keys(gl.boardServices);
      for (var bi2 = 0; bi2 < bsk.length; bi2++) {
        var bk = bsk[bi2];
        if (typeof gl.boardServices[bk] === "function") bsMethods.push(bk);
      }
    }

    var glMethods = Object.keys(gl).filter(function (k) {
      return typeof gl[k] === "function" && k[0] !== "_";
    }).slice(0, 80);

    return j({
      err: null,
      levelName: labelOf(findNode(scene, "levelName", 0)),
      round: gl.round,
      flags: {
        bLastPart2Hint: gl.bLastPart2Hint,
        bFirstTouchCover: gl.bFirstTouchCover
      },
      fillBasket: primSnap(gl.fillBasket, 40),
      tProp: primSnap(gl.tProp, 40),
      tSceneData: primSnap(gl.tSceneData, 60),
      tWinSceneData: primSnap(gl.tWinSceneData, 40),
      boardServicesSnap: primSnap(gl.boardServices, 40),
      boardServicesMethods: bsMethods,
      gameLayerMethods: glMethods,
      part1: dumpMgr(gl.part1ItemMgr),
      part2: dumpMgr(gl.part2ItemMgr),
      part3: dumpMgr(gl.part3ItemMgr),
      baskets: baskets,
      holds: holds,
      itemCount: items.length,
      items: items
    });
  } catch (e) {
    return j({ err: String(e.stack || e) });
  }
})();
