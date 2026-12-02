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
    var p3 = gl.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var seen = {};
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i];
      if (!it || seen[it.nType]) continue;
      seen[it.nType] = 1;
      var nd = it.ndImg || it.node;
      var rec = { type: it.nType };
      var cs = nd._components || [];
      for (var c = 0; c < cs.length; c++) {
        var cn = cs[c] && (cs[c].__classname__ || (cs[c].constructor && cs[c].constructor.name));
        if (cn !== 'cc.Sprite') continue;
        var sf = cs[c].spriteFrame;
        if (!sf) continue;
        rec.sfName = sf._name;
        rec.sfNative = sf._native;
        rec.sfNativeUrl = sf._nativeUrl;
        rec.atlasUuid = sf._atlasUuid;
        var tex = sf._texture || (sf.getTexture && sf.getTexture());
        if (tex) {
          rec.texName = tex._name;
          rec.texNative = tex._native;
          rec.texNativeUrl = tex._nativeUrl;
          rec.texW = tex.width; rec.texH = tex.height;
          rec.rect = { x: sf.rect.x, y: sf.rect.y, w: sf.rect.width, h: sf.rect.height };
          rec.rotated = sf._rotated;
        }
        break;
      }
      out.push(rec);
      if (out.length >= 6) break;
    }
    var fsok = typeof wx !== 'undefined' && wx.getFileSystemManager ? 'yes' : 'no';
    return JSON.stringify({ err: null, fs: fsok, doc: typeof document !== 'undefined', samples: out }, null, 1);
  } catch (e) {
    return JSON.stringify({ err: String(e.stack || e) });
  }
})();
