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

  try {
    var scene = cc.director.getScene();
    var gl = findComp(scene, 'GameLayer', 0);
    if (!gl) return JSON.stringify({ err: 'no GameLayer' });
    var p3 = gl.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var seen = {};
    var out = [];
    for (var i = 0; i < raw.length && out.length < 3; i++) {
      var it = raw[i];
      if (!it || seen[it.nType]) continue;
      seen[it.nType] = 1;
      var rec = { type: it.nType, nodeKeys: [], sprites: [] };
      var nd = it.ndImg || it.node;
      rec.ndImg = !!it.ndImg;
      if (nd) {
        rec.nodeName = nd.name;
        rec.nodeKeys = Object.keys(nd).filter(function (k) { return /child|comp|sprite/i.test(k); });
        // collect all Sprites under this node tree
        var stack = [[nd, 0]];
        while (stack.length) {
          var pair = stack.pop();
          var n = pair[0], d = pair[1];
          if (d > 5) continue;
          var cs = n._children ? [] : [];
          var comps = n._components || [];
          for (var c = 0; c < comps.length; c++) {
            var cn = comps[c] && (comps[c].__classname__ || (comps[c].constructor && comps[c].constructor.name));
            if (cn === 'cc.Sprite') {
              var sf = comps[c].spriteFrame;
              var s = { path: comps[c].node && comps[c].node.name };
              if (sf) {
                s.sfKeys = Object.keys(sf).slice(0, 30);
                try {
                  s.rect = sf.rect && { x: sf.rect.x, y: sf.rect.y, w: sf.rect.width, h: sf.rect.height };
                  s.offset = sf.offset && { x: sf.offset.x, y: sf.offset.y };
                  s.original = sf.original && { w: sf.original.width, h: sf.original.height };
                  s.uv = sf.uv && Array.prototype.slice.call(sf.uv, 0, 8);
                  var tex = sf.texture || (sf.getTexture && sf.getTexture());
                  if (tex) {
                    s.texKeys = Object.keys(tex).slice(0, 30);
                    var img = tex.image;
                    if (img) {
                      s.imgCtor = img.constructor && img.constructor.name;
                      s.imgSize = { w: img.width, h: img.height };
                      s.imgHasSource = !!img.source;
                      s.imgHasData = !!img.data;
                      s.imgProto = Object.getOwnPropertyNames(Object.getPrototypeOf(img)).slice(0, 20);
                    }
                    s.texSize = tex.width != null ? { w: tex.width, h: tex.height } : null;
                  }
                } catch (e1) { s.e = String(e1); }
              }
              rec.sprites.push(s);
            }
          }
          var ch = n.children || [];
          for (var k = 0; k < ch.length; k++) stack.push([ch[k], d + 1]);
        }
      }
      out.push(rec);
    }
    return JSON.stringify({ err: null, count: raw.length, samples: out }, null, 1);
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
