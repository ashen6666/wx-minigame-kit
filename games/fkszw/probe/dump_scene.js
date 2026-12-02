(function () {
  var G = document.gameContext;
  var cc = G.cc;
  var out = {
    engine: null,
    scene: null,
    labels: {},
    compTypes: [],
    gameNodes: [],
    customComps: [],
    err: null
  };
  try {
    out.engine = cc.ENGINE_VERSION || G.CocosEngine;
    var scene = cc.director.getScene();
    if (!scene) {
      out.err = "no scene";
      return JSON.stringify(out);
    }
    out.scene = { name: scene.name, childCount: (scene.children || []).length };

    var comps = {};
    var custom = [];
    var gameNodes = [];

    function walk(node, depth, path) {
      if (!node || depth > 14) return;
      var name = node.name || "?";
      var p = path + "/" + name;
      var cs = node._components || [];
      if (/LayerGame|GameLayer|Play|Board|Shelf|Slot|Box|Item|Goods|Level|Bag|Grid|Tile|Cell|Tray|Rack/i.test(p) || depth <= 5) {
        if (gameNodes.length < 250) {
          gameNodes.push({
            path: p,
            active: !!node.active,
            nComp: cs.length
          });
        }
      }
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        if (!c) continue;
        var cn = c.__classname__ || (c.constructor && c.constructor.name) || "?";
        comps[cn] = (comps[cn] || 0) + 1;
        if (cn.indexOf("cc.") !== 0 && custom.length < 80) {
          var keys = [];
          try {
            keys = Object.keys(c)
              .filter(function (k) {
                return k[0] !== "_" && typeof c[k] !== "function";
              })
              .slice(0, 40);
          } catch (e) {}
          custom.push({ path: p, type: cn, keys: keys });
        }
        if (typeof c.string === "string" && Object.keys(out.labels).length < 40) {
          out.labels[p] = c.string;
        }
      }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) walk(ch[j], depth + 1, p);
    }
    walk(scene, 0, "");
    out.compTypes = Object.keys(comps)
      .sort()
      .map(function (k) {
        return k + ":" + comps[k];
      });
    out.gameNodes = gameNodes;
    out.customComps = custom;
  } catch (e) {
    out.err = String(e.stack || e);
  }
  return JSON.stringify(out);
})();
