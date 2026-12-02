(function () {
  var G = document.gameContext;
  var cc = G.cc;
  var scene = cc.director.getScene();
  if (!scene) return JSON.stringify({ err: "noScene" });
  var hits = [];
  var touchBlockers = [];
  function walk(node, pathStr, depth) {
    if (!node || depth > 16) return;
    var name = String(node.name || "");
    var active = node.activeInHierarchy !== false && node.active !== false;
    var p = pathStr + "/" + name;
    // Popup-ish names
    if (active && /popup|dialog|panel|reward|got|fail|win|settle|ad|gift|sign|login|notice|tip|box/i.test(name)) {
      var comps = [];
      (node._components || []).forEach(function (c) {
        comps.push((c && (c.__classname__ || (c.constructor && c.constructor.name))) || "?");
      });
      hits.push({ path: p, comps: comps.slice(0, 6) });
    }
    // Close buttons anywhere visible
    if (active && /close|btnClose|btn_c|sure|confirm|ok|know/i.test(name) && /Button|btn/i.test(name + JSON.stringify((node._components || []).map(function (c) { return c && (c.__classname__ || ""); })))) {
      touchBlockers.push({ path: p });
    }
    var ch = node.children || [];
    for (var i = 0; i < ch.length; i++) walk(ch[i], p, depth + 1);
  }
  walk(scene._children && scene._children.length ? { name: "Scene", children: scene._children, _components: [], active: true } : scene, "", 0);

  // Also report GameLayer state: why cannot-touch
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
  var gl = findComp(scene, "GameLayer", 0);
  var state = null;
  if (gl) {
    var p3 = gl.part3ItemMgr;
    state = {
      level: gl.boardServices && gl.boardServices.level,
      items: p3 && p3._tItems ? p3._tItems.length : null,
      canTouch: p3 ? !!p3.bCanTouch : null,
      round: gl.round && gl.round.state
    };
  }
  // Top-most active layer children of the game canvas (likely UI overlays)
  var topLayers = [];
  function layerScan(node, depth) {
    if (!node || depth > 4) return;
    var ch = node.children || [];
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i];
      if (c.activeInHierarchy !== false && c.active !== false) {
        var cnt = (c._components || []).length;
        topLayers.push(node.name + "/" + c.name + " (kids=" + (c.children || []).length + ", comps=" + cnt + ")");
        if ((c.children || []).length && depth < 2) layerScan(c, depth + 1);
      }
    }
  }
  if (gl && gl.node) layerScan(gl.node, 0);

  return JSON.stringify({
    state: state,
    popupHits: hits.slice(0, 30),
    closeButtons: touchBlockers.slice(0, 20),
    layers: topLayers.slice(0, 60)
  });
})();
