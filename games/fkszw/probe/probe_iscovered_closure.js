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

  // Empirical: for a covered item, binary-compare our understanding vs live by
  // stripping coverers one-by-one using client isCovered (ground truth oracle).
  var items = p3._tItems || [];
  var sample = [];
  for (var i = 0; i < items.length && sample.length < 8; i++) {
    var it = items[i];
    if (!it || it.eState) continue;
    var rect, sib, cov;
    try {
      rect = it.getRect();
      sib = it.getSiblingIndex();
      cov = !!p3.isCovered(it, rect, sib);
    } catch (e) {
      continue;
    }
    if (!cov) continue;
    sample.push({ id: it.strID, type: it.nType, sib: sib, name: (gl.boardServices && gl.boardServices.itemTypeName(it.nType)) || "" });
  }

  // Resolve obfuscated helper by probing: call isCovered and also try to read
  // function's toString for a("0x...") string table if a is global.
  var decoded = {};
  var aFn = null;
  try {
    // Search for decoder function used as a("0x...")
    var src = Function.prototype.toString.call(p3.isCovered);
    decoded.isCoveredSrc = src;
  } catch (e2) {}

  // Find w by: temporarily replace Array.push on poly arrays — too invasive.
  // Instead expose oracle: simulate remove set and ask isCovered.
  function liveCoveredWithRemoved(target, removeSet) {
    var backup = p3._tItems;
    var rem = [];
    for (var j = 0; j < backup.length; j++) {
      if (removeSet[backup[j].strID]) continue;
      rem.push(backup[j]);
    }
    var out;
    try {
      p3._tItems = rem;
      out = !!p3.isCovered(target, target.getRect(), target.getSiblingIndex());
    } finally {
      p3._tItems = backup;
    }
    return out;
  }

  // For first covered sample: how many higher items must remain for still covered?
  var detail = null;
  if (sample.length) {
    var tid = sample[0].id;
    var target = null;
    for (var k = 0; k < items.length; k++) if (items[k] && items[k].strID === tid) target = items[k];
    if (target) {
      var higher = [];
      var ts = target.getSiblingIndex();
      for (var h = 0; h < items.length; h++) {
        var o = items[h];
        if (!o || o === target || o.eState) continue;
        if (o.getSiblingIndex() <= ts) continue;
        higher.push(o.strID);
      }
      // Remove all higher → should be free
      var remAll = {};
      for (var u = 0; u < higher.length; u++) remAll[higher[u]] = 1;
      detail = {
        id: tid,
        higher: higher.length,
        coveredFull: liveCoveredWithRemoved(target, {}),
        coveredNoneHigher: liveCoveredWithRemoved(target, remAll)
      };
    }
  }

  return JSON.stringify({
    err: null,
    items: items.length,
    coveredSamples: sample,
    detail: detail,
    isCovered: decoded.isCoveredSrc || null
  });
})();
