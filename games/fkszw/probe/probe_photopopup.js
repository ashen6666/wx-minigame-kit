(function () {
  var G = document.gameContext;
  var cc = G.cc;
  var scene = cc.director.getScene();
  function findByPath(seg) {
    var node = scene;
    for (var i = 0; i < seg.length; i++) {
      var ch = node.children || [];
      var found = null;
      for (var j = 0; j < ch.length; j++) if (String(ch[j].name) === seg[i]) { found = ch[j]; break; }
      if (!found) return null;
      node = found;
    }
    return node;
  }
  var pop = findByPath(["root", "gide", "UI", "LayerPopUp", "PhotoPopup"]);
  if (!pop) return JSON.stringify({ err: "no PhotoPopup node" });
  var out = { active: pop.activeInHierarchy !== false && pop.active !== false };
  var comps = [];
  (pop._components || []).forEach(function (c) {
    var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
    var methods = [];
    try {
      var proto = Object.getPrototypeOf(c);
      while (proto && proto !== Object.prototype) {
        Object.getOwnPropertyNames(proto).forEach(function (k) {
          if (k !== "constructor" && typeof c[k] === "function") methods.push(k);
        });
        proto = Object.getPrototypeOf(proto);
      }
    } catch (e) {}
    comps.push({ cn: cn, methods: methods.slice(0, 30) });
  });
  out.comps = comps;
  // Confirm button component + click events
  var confirm = findByPath(["root", "gide", "UI", "LayerPopUp", "PhotoPopup", "Acquisition", "Confirm"]);
  if (confirm) {
    var btn = null;
    (confirm._components || []).forEach(function (c) {
      var cn = c && (c.__classname__ || "");
      if (/Button/.test(cn)) btn = c;
    });
    out.confirmBtn = btn
      ? {
          cn: btn.__classname__ || btn.constructor.name,
          hasClickEvents: !!(btn.clickEvents && btn.clickEvents.length),
          interactable: btn.interactable
        }
      : null;
  }
  return JSON.stringify(out);
})();
