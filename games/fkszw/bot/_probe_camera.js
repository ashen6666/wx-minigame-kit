(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function cname(o) { return o && (o.__classname__ || (o.constructor && o.constructor.name)); }
  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === name) return cs[i]; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
    return null;
  }
  function findAll(node, name, acc, depth) {
    if (!node || depth > 16) return acc;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { if (cname(cs[i]) === name) acc.push({ comp: cs[i], node: node }); }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) findAll(ch[j], name, acc, depth + 1);
    return acc;
  }
  try {
    var scene = cc.director.getScene();
    var cams = findAll(scene, 'cc.Camera', [], 0);
    var camInfo = cams.map(function (c) {
      var cam = c.comp, nd = c.node;
      return {
        node: nd.name,
        projection: cam.projection, // 0=ORTHO? in cocos: CameraProjectionType.ORGO=0? report raw
        priority: cam.priority,
        zoom: cam.zoom,
        orthoHeight: cam.orthoHeight,
        rect: cam.rect ? { x: cam.rect.x, y: cam.rect.y, w: cam.rect.width, h: cam.rect.height } : null,
        clearFlags: cam.clearFlags,
        visibility: cam.visibility,
        worldPos: { x: +nd.worldPosition.x.toFixed(1), y: +nd.worldPosition.y.toFixed(1), z: +nd.worldPosition.z.toFixed(1) },
        worldScale: { x: +nd.worldScale.x.toFixed(2), y: +nd.worldScale.y.toFixed(2), z: +nd.worldScale.z.toFixed(2) }
      };
    });
    // masks anywhere
    var masks = findAll(scene, 'cc.Mask', [], 0).map(function (m) {
      return { node: m.node.name, type: m.comp.type, alphaThreshold: m.comp.alphaThreshold, invert: m.comp.inverted };
    });
    // item manager ancestor chain + any Graphics/Stencil near it
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay && glay.part3ItemMgr;
    var chain = [];
    var n = p3 && p3.node;
    while (n) {
      var cs = (n._components || []).map(cname).filter(Boolean);
      chain.push({ name: n.name, comps: cs, pos: { x: +n.position.x.toFixed(1), y: +n.position.y.toFixed(1) }, scale: { x: n.scale.x, y: n.scale.y } });
      n = n.parent;
    }
    return JSON.stringify({ err: null, cameras: camInfo, masks: masks, itemChain: chain, canvas: { w: cc.game.canvas.width, h: cc.game.canvas.height } });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
