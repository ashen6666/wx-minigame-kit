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
  if (!p3 || !p3.isCovered) return JSON.stringify({ err: "noP3" });

  var src = Function.prototype.toString.call(p3.isCovered);

  // Hook: wrap isCovered to capture the helper module `w` by intercepting
  // property access is hard; instead scan all functions for bodies that
  // match sampled-overlap patterns (loop over points / polygons / ratio).
  var found = [];
  var seen = new Set();
  function add(path, fn) {
    if (typeof fn !== "function") return;
    var s;
    try {
      s = Function.prototype.toString.call(fn);
    } catch (e) {
      return;
    }
    if (seen.has(s.slice(0, 120))) return;
    seen.add(s.slice(0, 120));
    var score = 0;
    if (s.indexOf("0.045") >= 0) score += 5;
    if (/\.045/.test(s)) score += 3;
    if (/polygon|Polygon|poly/i.test(s)) score += 1;
    if (/sample|Sample|grid|Grid/i.test(s)) score += 2;
    if (/overlap|Overlap|intersect/i.test(s)) score += 2;
    if (/pointIn|containsPoint|isPoint/i.test(s)) score += 2;
    if (s.length > 80 && score >= 2) {
      found.push({ path: path, score: score, n: s.length, src: s });
    }
  }
  function walk(o, path, depth) {
    if (!o || depth > 4 || found.length > 60) return;
    var keys;
    try {
      keys = Object.getOwnPropertyNames(o);
    } catch (e) {
      return;
    }
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v;
      try {
        v = o[k];
      } catch (e2) {
        continue;
      }
      if (typeof v === "function") add(path + k, v);
      else if (v && typeof v === "object") {
        try {
          add(path + k + "[proto]", Object.getPrototypeOf(v) && Object.getPrototypeOf(v).constructor);
        } catch (e3) {}
        if (depth < 3) walk(v, path + k + ".", depth + 1);
      }
    }
  }

  walk(p3, "p3.", 0);
  walk(gl, "gl.", 0);
  walk(G, "G.", 0);
  try {
    if (typeof ccjs !== "undefined") walk(ccjs, "ccjs.", 0);
  } catch (e4) {}
  try {
    if (G.__require) walk(G.__require, "req.", 0);
  } catch (e5) {}
  // Cocos / game bundles often hang utils on window or globalThis
  try {
    walk(globalThis, "g.", 0);
  } catch (e6) {}

  found.sort(function (a, b) {
    return b.score - a.score || a.n - b.n;
  });

  // Also: resolve hex keys by brute-forcing common obfuscator — try to find
  // function a and array _0x... near isCovered by searching src references.
  var hexKeys = [];
  var re = /a\(\"0x([0-9a-fA-F]+)\"\)/g;
  var m;
  while ((m = re.exec(src))) hexKeys.push("0x" + m[1]);

  // Capture helpers by monkeypatching Array.push during isCovered — no.
  // Better: eval a reconstructed probe that walks __webpack_require__ modules.
  var webpackHits = [];
  try {
    var req =
      (typeof __webpack_require__ !== "undefined" && __webpack_require__) ||
      (G.webpackChunk && null) ||
      null;
    if (req && req.cache) {
      var ids = Object.keys(req.cache);
      for (var wi = 0; wi < ids.length && webpackHits.length < 15; wi++) {
        var mod = req.cache[ids[wi]];
        var exp = mod && mod.exports;
        if (!exp) continue;
        var bag = exp;
        if (typeof exp === "object") {
          for (var ek in exp) {
            if (typeof exp[ek] === "function") {
              var es = Function.prototype.toString.call(exp[ek]);
              if (es.indexOf("0.045") >= 0 || (es.indexOf("sample") >= 0 && es.indexOf("poly") >= 0)) {
                webpackHits.push({ id: ids[wi], key: ek, n: es.length, src: es.slice(0, 3000) });
              }
            }
          }
        }
        if (typeof exp === "function") {
          var es2 = Function.prototype.toString.call(exp);
          if (es2.indexOf("0.045") >= 0) webpackHits.push({ id: ids[wi], key: "module", n: es2.length, src: es2.slice(0, 3000) });
        }
      }
    }
  } catch (e7) {}

  // Direct: call isCovered while replacing Math methods to fingerprint sample count — skip.

  return JSON.stringify({
    err: null,
    items: (p3._tItems || []).length,
    isCovered: src,
    hexKeys: hexKeys,
    top: found.slice(0, 12).map(function (f) {
      return { path: f.path, score: f.score, n: f.n, src: f.src.slice(0, 3500) };
    }),
    webpackHits: webpackHits
  });
})();
