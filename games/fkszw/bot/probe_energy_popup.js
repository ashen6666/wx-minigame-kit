(function () {
  // Read-only probe: dump HomeLayer energy + AddEnergyPopup node/label tree.
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ ok: false, err: "noG" });
  var cc = G.cc;

  function findNode(node, name, depth) {
    if (!node || depth > 14) return null;
    if ((node.name || "") === name) return node;
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) {
      var r = findNode(ch[j], name, depth + 1);
      if (r) return r;
    }
    return null;
  }

  function labStr(node) {
    if (!node) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      if (cs[i] && typeof cs[i].string === "string") return cs[i].string;
    }
    return null;
  }

  function dumpTree(node, depth, acc) {
    if (!node || depth > 8 || acc.length > 120) return;
    var labels = [];
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
      if (c && typeof c.string === "string") labels.push(cn + ":" + c.string);
      if (cn && /Button|Btn/i.test(cn)) labels.push(cn);
    }
    acc.push({
      n: node.name,
      act: node.activeInHierarchy !== false,
      info: labels.join("|") || null
    });
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) dumpTree(ch[j], depth + 1, acc);
  }

  var scene = cc.director.getScene();
  var out = { ok: true, popups: {} };

  var home = findNode(scene, "HomeLayer", 0);
  var lab = home && findNode(home, "labEnergy", 0);
  out.energy = labStr(lab);

  ["AddEnergyPopup", "EnergyPopup", "GetEnergyPopup", "WatchAdPopup", "AdPopup"].forEach(function (nm) {
    var p = findNode(scene, nm, 0);
    if (p && p.activeInHierarchy !== false) {
      var acc = [];
      dumpTree(p, 0, acc);
      out.popups[nm] = acc;
    }
  });

  // Also list any active popup under UI/LayerPopUp in case the name differs.
  var ui = findNode(scene, "UI", 0);
  var lp = ui && (findNode(ui, "LayerPopUp", 0) || findNode(ui, "LayerDialog", 0));
  if (lp) {
    out.activePops = (lp.children || [])
      .filter(function (c) { return c && c.activeInHierarchy !== false; })
      .map(function (c) { return c.name; });
  }
  if (!out.activePops && !Object.keys(out.popups).length) {
    // No popup open: force one by clicking start on home (client pops AddEnergyPopup at 0 energy).
    var bs = home && (findNode(home, "btnStart", 0) || findNode(home, "btnGameStart", 0));
    if (bs) {
      try {
        var ET = cc.Node.EventType;
        bs.emit(ET.TOUCH_END, { type: ET.TOUCH_END, target: bs, currentTarget: bs, getUILocation: function(){return{x:0,y:0}}, getLocation: function(){return{x:0,y:0}} });
        out.clickedStart = true;
      } catch (e) { out.clickErr = String(e); }
    }
  }
  return JSON.stringify(out);
})();
