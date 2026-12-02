(function () {
  var G = document.gameContext;
  if (!G) return JSON.stringify({ err: "no gameContext" });
  var cc = G.cc;
  try {
    var scene = cc.director.getScene();
    var out = [];
    function walk(node, depth) {
      if (!node || depth > 10) return;
      try {
        if (node.activeInHierarchy && node.name) {
          var label = "";
          var cs = node._components || [];
          for (var i = 0; i < cs.length; i++) {
            var c = cs[i];
            var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
            if (cn === "cc.Label" && c.string) label = " label=" + String(c.string).slice(0, 24);
          }
          if (/btn|Button|panel|Popup|win|lose|result|next|revive|sett/i.test(node.name) || label) {
            out.push(node.name + label);
          }
        }
      } catch (e) {}
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) walk(ch[j], depth + 1);
    }
    walk(scene._children ? scene : scene, 0);
    return JSON.stringify({ top: out.slice(0, 60) });
  } catch (e) {
    return JSON.stringify({ err: String(e) });
  }
})();
