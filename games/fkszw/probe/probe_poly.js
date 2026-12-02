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

  function summarize(v, depth) {
    if (v == null) return { t: String(v) };
    if (depth > 2) return { t: typeof v };
    var t = typeof v;
    if (t !== "object") return { t: t, v: v };
    if (Array.isArray(v)) {
      return {
        t: "array",
        len: v.length,
        head: v.slice(0, 4).map(function (x) {
          return summarize(x, depth + 1);
        })
      };
    }
    if (v._parent !== undefined && v._children !== undefined) {
      return { t: "node", name: String(v.name || "") };
    }
    var keys = [];
    try {
      keys = Object.keys(v).slice(0, 20);
    } catch (e) {
      return { t: "object", err: String(e.message || e) };
    }
    return { t: "object", ctor: v.constructor && v.constructor.name, keys: keys };
  }

  try {
    var gl = findComp(cc.director.getScene(), "GameLayer", 0);
    if (!gl) return JSON.stringify({ err: "noGL" });
    var p3 = gl.part3ItemMgr;
    var items = p3._tItems || [];
    var it = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i] && !items[i].eState) {
        it = items[i];
        break;
      }
    }
    if (!it) return JSON.stringify({ err: "noItem", n: items.length });

    var own = [];
    for (var k in it) {
      if (!Object.prototype.hasOwnProperty.call(it, k)) continue;
      try {
        var v = it[k];
        if (typeof v === "function") continue;
        own.push({ k: k, info: summarize(v, 0) });
      } catch (e1) {
        own.push({ k: k, err: String(e1.message || e1) });
      }
    }

    var src = "";
    try {
      src = Function.prototype.toString.call(p3.isCovered);
    } catch (e2) {}

    // Try common poly field names / getters
    var tries = {};
    [
      "polygon",
      "poly",
      "points",
      "collider",
      "mask",
      "hitPoly",
      "tPolygon",
      "_polygon",
      "objPolygon",
      "ndPolygon"
    ].forEach(function (name) {
      try {
        tries[name] = summarize(it[name], 0);
      } catch (e3) {
        tries[name] = { err: String(e3.message || e3) };
      }
    });

    return JSON.stringify({
      err: null,
      n: items.length,
      sampleId: it.strID,
      sampleType: it.nType,
      own: own,
      tries: tries,
      isCoveredSrc: src.slice(0, 2000)
    });
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
