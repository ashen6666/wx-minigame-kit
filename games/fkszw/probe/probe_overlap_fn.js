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
  var isCovered = Function.prototype.toString.call(p3.isCovered);
  var acc = [];
  function consider(path, fn) {
    if (typeof fn !== "function") return;
    var s;
    try {
      s = Function.prototype.toString.call(fn);
    } catch (e) {
      return;
    }
    if (
      s.indexOf("0.045") >= 0 ||
      s.indexOf(".045") >= 0 ||
      /[Oo]verlap|[Ss]ample|[Pp]olygon|[Pp]oly/.test(s.slice(0, 200))
    ) {
      if (s.length < 40) return;
      acc.push({ path: path, n: s.length, slice: s.slice(0, 2500) });
    }
  }
  function walk(o, path, depth) {
    if (!o || depth > 3 || acc.length > 40) return;
    var names;
    try {
      names = Object.getOwnPropertyNames(o);
    } catch (e) {
      return;
    }
    for (var i = 0; i < names.length; i++) {
      var k = names[i];
      var v;
      try {
        v = o[k];
      } catch (e2) {
        continue;
      }
      if (typeof v === "function") consider(path + k, v);
      else if (v && typeof v === "object" && depth < 2) walk(v, path + k + ".", depth + 1);
    }
  }
  walk(G, "G.", 0);
  walk(p3, "p3.", 0);
  try {
    walk(Object.getPrototypeOf(p3), "p3proto.", 0);
  } catch (e3) {}
  // Closures on isCovered: try Function.toString of bound helpers via Error stack trick — instead
  // call isCovered and look for w by scanning require cache if any.
  try {
    if (typeof __require !== "undefined") walk(__require.cache || {}, "req.", 0);
  } catch (e4) {}
  try {
    if (G.wx && G.wx.require) {
      /* noop */
    }
  } catch (e5) {}
  // Brute: find any global function whose source contains getSampled / 0.045
  var roots = [G, p3, gl];
  try {
    roots.push(window);
  } catch (e6) {}
  for (var ri = 0; ri < roots.length; ri++) walk(roots[ri], "r" + ri + ".", 0);

  return JSON.stringify({
    err: null,
    items: (p3._tItems || []).length,
    isCovered: isCovered,
    hits: acc.slice(0, 20),
    nHits: acc.length
  });
})();
