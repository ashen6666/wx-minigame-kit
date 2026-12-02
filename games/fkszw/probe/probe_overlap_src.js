(function () {
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ err: "noG" });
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
  try {
    var gl = findComp(cc.director.getScene(), "GameLayer", 0);
    var p3 = gl && gl.part3ItemMgr;
    var src = Function.prototype.toString.call(p3.isCovered);
    // Walk globals / p3 for helper names seen in stack
    var names = [
      "getSampledOverlapPercent",
      "getContactOverlapPercent",
      "isPointInPolygon",
      "isPointInAnyPolygon"
    ];
    var hits = {};
    function scan(obj, prefix, depth) {
      if (!obj || depth > 2) return;
      for (var i = 0; i < names.length; i++) {
        var n = names[i];
        try {
          if (typeof obj[n] === "function" && !hits[n]) {
            hits[n] = Function.prototype.toString.call(obj[n]).slice(0, 1200);
          }
        } catch (e) {}
      }
      if (depth === 0) {
        try {
          var keys = Object.getOwnPropertyNames(obj);
          for (var k = 0; k < keys.length; k++) {
            var v = obj[keys[k]];
            if (v && typeof v === "object") scan(v, prefix + keys[k] + ".", depth + 1);
          }
        } catch (e2) {}
      }
    }
    scan(p3, "p3.", 0);
    // Also search in gameContext
    try {
      for (var gk in G) {
        if (typeof G[gk] === "object" && G[gk]) scan(G[gk], "G." + gk + ".", 0);
      }
    } catch (e3) {}
    return JSON.stringify({ err: null, isCovered: src.slice(0, 900), hits: hits, hitKeys: Object.keys(hits) });
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
