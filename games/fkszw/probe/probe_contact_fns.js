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
  var gl = findComp(cc.director.getScene(), "GameLayer", 0);
  var p3 = gl && gl.part3ItemMgr;
  if (!p3) return JSON.stringify({ err: "noP3" });

  // Find module that owns getContactOverlapPercent / isPolygonContact
  var hits = [];
  var seen = new Set();
  function scan(o, path, depth) {
    if (!o || depth > 5 || hits.length > 20) return;
    var keys;
    try {
      keys = Object.keys(o);
    } catch (e) {
      return;
    }
    var hasA = typeof o.getContactOverlapPercent === "function";
    var hasB = typeof o.isPolygonContact === "function";
    if (hasA || hasB) {
      var id = path;
      if (!seen.has(id)) {
        seen.add(id);
        hits.push({
          path: path,
          keys: keys.slice(0, 40),
          getContactOverlapPercent: hasA ? Function.prototype.toString.call(o.getContactOverlapPercent) : null,
          isPolygonContact: hasB ? Function.prototype.toString.call(o.isPolygonContact) : null
        });
      }
    }
    if (depth >= 3) return;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v;
      try {
        v = o[k];
      } catch (e2) {
        continue;
      }
      if (v && typeof v === "object") scan(v, path + "." + k, depth + 1);
    }
  }

  // Search common nests
  scan(G, "G", 0);
  scan(p3, "p3", 0);
  scan(gl, "gl", 0);
  try {
    scan(cc, "cc", 0);
  } catch (e3) {}
  try {
    if (typeof require === "function") {
      // try known game util paths by walking __wxRequire cache if present
    }
  } catch (e4) {}

  // Brute: walk require.cache / __wxRequire
  function scanRequire(req, label) {
    if (!req) return;
    var cache = req.cache || req;
    var ids;
    try {
      ids = Object.keys(cache);
    } catch (e) {
      return;
    }
    for (var i = 0; i < ids.length && hits.length < 20; i++) {
      var mod = cache[ids[i]];
      var exp = mod && (mod.exports || mod);
      if (!exp || typeof exp !== "object") continue;
      if (typeof exp.getContactOverlapPercent === "function" || typeof exp.isPolygonContact === "function") {
        hits.push({
          path: label + "[" + ids[i] + "]",
          keys: Object.keys(exp).slice(0, 40),
          getContactOverlapPercent:
            typeof exp.getContactOverlapPercent === "function"
              ? Function.prototype.toString.call(exp.getContactOverlapPercent)
              : null,
          isPolygonContact:
            typeof exp.isPolygonContact === "function" ? Function.prototype.toString.call(exp.isPolygonContact) : null
        });
      }
    }
  }
  try {
    scanRequire(typeof __wxRequire !== "undefined" ? __wxRequire : null, "__wxRequire");
  } catch (e5) {}
  try {
    scanRequire(typeof require !== "undefined" ? require : null, "require");
  } catch (e6) {}

  // Inspect ndImg on a sample item — what geometry does cover use?
  var items = p3._tItems || [];
  var ndInfo = null;
  for (var ii = 0; ii < items.length; ii++) {
    var it = items[ii];
    if (!it || !it.ndImg) continue;
    var nd = it.ndImg;
    var info = {
      type: typeof nd,
      className: nd.__classname__ || (nd.constructor && nd.constructor.name),
      keys: [],
      points: null,
      worldPoints: null,
      pointsLen: null
    };
    try {
      info.keys = Object.keys(nd).slice(0, 40);
    } catch (e7) {}
    try {
      if (nd.points) {
        info.pointsLen = nd.points.length;
        info.points = Array.prototype.slice.call(nd.points, 0, 6);
      }
    } catch (e8) {}
    try {
      if (nd.worldPoints) {
        info.worldPoints = Array.prototype.slice.call(nd.worldPoints, 0, 6).map(function (p) {
          return [p.x, p.y];
        });
      }
    } catch (e9) {}
    // PolygonCollider2D often on child
    try {
      var comps = nd._components || [];
      info.comps = [];
      for (var c = 0; c < comps.length; c++) {
        var cmp = comps[c];
        var cn = cmp && (cmp.__classname__ || (cmp.constructor && cmp.constructor.name));
        info.comps.push(cn);
        if (cn && /Polygon|Collider/i.test(cn)) {
          info.collider = cn;
          if (cmp.worldPoints) {
            info.colliderWorld = Array.prototype.slice.call(cmp.worldPoints, 0, 8).map(function (p) {
              return [p.x, p.y];
            });
          }
          if (cmp.points) {
            info.colliderPoints = Array.prototype.slice.call(cmp.points, 0, 8).map(function (p) {
              return [p.x, p.y];
            });
          }
        }
      }
    } catch (e10) {}
    ndInfo = info;
    break;
  }

  // If helpers not found as named exports, bind via a one-shot trap on isCovered:
  // re-evaluate by searching Function.toString of every function in gl/p3 prototypes for ContactOverlap
  if (!hits.length) {
    var bag = [];
    function addFn(path, fn) {
      if (typeof fn !== "function") return;
      var s = Function.prototype.toString.call(fn);
      if (s.indexOf("getContactOverlapPercent") >= 0 || s.indexOf("ContactOverlap") >= 0 || s.indexOf("isPolygonContact") >= 0) {
        bag.push({ path: path, n: s.length, src: s.slice(0, 500) });
      }
      // body that implements overlap without the name (minified)
      if (/0\.045/.test(s) && s.length > 100 && s.length < 8000) {
        bag.push({ path: path + "#045", n: s.length, src: s.slice(0, 2000) });
      }
    }
    function walkFns(o, path, depth) {
      if (!o || depth > 2) return;
      var ks;
      try {
        ks = Object.getOwnPropertyNames(o);
      } catch (e) {
        return;
      }
      for (var i = 0; i < ks.length; i++) {
        try {
          addFn(path + "." + ks[i], o[ks[i]]);
        } catch (e2) {}
      }
    }
    walkFns(p3, "p3", 0);
    walkFns(Object.getPrototypeOf(p3), "p3proto", 0);
    hits.push({ path: "fnScan", bag: bag.slice(0, 15) });
  }

  return JSON.stringify({
    err: null,
    items: items.length,
    hits: hits,
    ndInfo: ndInfo,
    isCovered: Function.prototype.toString.call(p3.isCovered)
  });
})();
