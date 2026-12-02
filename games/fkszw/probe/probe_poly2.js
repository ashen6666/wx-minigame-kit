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

  function compInfo(c) {
    var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
    var keys = [];
    try {
      for (var k in c) {
        if (typeof c[k] === "function") continue;
        keys.push(k);
      }
    } catch (e) {}
    var points = null;
    try {
      if (c.points) points = c.points;
      else if (c._points) points = c._points;
      else if (c.worldPoints) points = c.worldPoints;
    } catch (e2) {}
    var pts = null;
    if (points && points.length != null) {
      pts = [];
      for (var i = 0; i < Math.min(points.length, 12); i++) {
        var p = points[i];
        if (p && typeof p.x === "number") pts.push([p.x, p.y]);
        else if (Array.isArray(p)) pts.push(p);
        else pts.push(p);
      }
    }
    return { cn: cn, keys: keys.slice(0, 40), pointsN: points && points.length, pts: pts };
  }

  function walkComps(node, depth, acc) {
    if (!node || depth > 5 || acc.length > 40) return;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) acc.push({ path: node.name || "", c: compInfo(cs[i]) });
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) walkComps(ch[j], depth + 1, acc);
  }

  try {
    var gl = findComp(cc.director.getScene(), "GameLayer", 0);
    var p3 = gl.part3ItemMgr;
    var it = null;
    for (var i = 0; i < (p3._tItems || []).length; i++) {
      if (p3._tItems[i] && !p3._tItems[i].eState) {
        it = p3._tItems[i];
        break;
      }
    }
    if (!it) return JSON.stringify({ err: "noItem" });

    // Enumerate ALL properties including non-enumerable
    var descs = Object.getOwnPropertyNames(it);
    var proto = Object.getPrototypeOf(it);
    var protoNames = proto ? Object.getOwnPropertyNames(proto) : [];
    var interesting = [];
    function poke(obj, key, where) {
      try {
        var v = obj[key];
        if (v == null || typeof v === "function") return;
        if (typeof v !== "object") {
          if (/poly|point|mask|hit|collider|shape|path/i.test(key)) {
            interesting.push({ where: where, key: key, t: typeof v, v: v });
          }
          return;
        }
        var len = v.length;
        var keys = [];
        try {
          keys = Object.keys(v).slice(0, 15);
        } catch (e) {}
        if (
          /poly|point|mask|hit|collider|shape|path|rect/i.test(key) ||
          (typeof len === "number" && len > 2) ||
          (keys.indexOf("points") >= 0)
        ) {
          interesting.push({
            where: where,
            key: key,
            ctor: v.constructor && v.constructor.name,
            len: len,
            keys: keys,
            sample: Array.isArray(v)
              ? v.slice(0, 3)
              : v.points
                ? "points:" + v.points.length
                : null
          });
        }
      } catch (e3) {}
    }
    for (var d = 0; d < descs.length; d++) poke(it, descs[d], "own");
    for (var p = 0; p < protoNames.length; p++) poke(it, protoNames[p], "proto");

    // Resolve obfuscated string a("0x779") by scanning isCovered closure — brute:
    // read property values that look like polygons after calling getRect.
    var rect = null;
    try {
      rect = it.getRect();
    } catch (e4) {}

    var nodeComps = [];
    walkComps(it.node, 0, nodeComps);
    if (it.ndImg) walkComps(it.ndImg, 0, nodeComps);

    // Try methods that might return poly
    var methodHits = [];
    for (var mi = 0; mi < protoNames.length; mi++) {
      var mk = protoNames[mi];
      if (!/^get|^calc|^build|^create|Poly|Point|Shape|Mask|Collider|Hit/i.test(mk)) continue;
      try {
        if (typeof it[mk] !== "function") continue;
        if (it[mk].length > 1) continue;
        var out = it[mk.length === 0 ? mk : mk]();
        // only no-arg
      } catch (e5) {}
    }
    for (mi = 0; mi < protoNames.length; mi++) {
      mk = protoNames[mi];
      if (typeof it[mk] !== "function") continue;
      if (!/poly|point|shape|mask|collider|hit|path/i.test(mk)) continue;
      try {
        if (it[mk].length === 0) {
          var r0 = it[mk]();
          methodHits.push({
            mk: mk,
            ctor: r0 && r0.constructor && r0.constructor.name,
            len: r0 && r0.length,
            keys: r0 && typeof r0 === "object" ? Object.keys(r0).slice(0, 12) : null
          });
        }
      } catch (e6) {
        methodHits.push({ mk: mk, err: String(e6.message || e6) });
      }
    }

    return JSON.stringify({
      err: null,
      id: it.strID,
      type: it.nType,
      descs: descs,
      protoNames: protoNames.filter(function (n) {
        return !n.startsWith("_") || /poly|point|rect|mask|hit/i.test(n);
      }),
      interesting: interesting,
      methodHits: methodHits,
      nodeComps: nodeComps,
      rect: rect
        ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
        : null
    });
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
