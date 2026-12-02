(function () {
  var G = document.gameContext;
  var cc = G.cc;
  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { var c = cs[i]; var cn = c && (c.__classname__ || (c.constructor && c.constructor.name)); if (cn === name) return c; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
    return null;
  }
  function deep(obj) {
    var out = { ctor: String(obj && obj.constructor && obj.constructor.name), keys: [], proto: [], getters: [] };
    if (!obj) return out;
    out.keys = Object.keys(obj).slice(0, 40);
    var p = Object.getPrototypeOf(obj);
    var chain = [];
    while (p && chain.length < 5) {
      chain.push({
        name: String(p.constructor && p.constructor.name),
        props: Object.getOwnPropertyNames(p).slice(0, 60)
      });
      p = Object.getPrototypeOf(p);
    }
    out.protoChain = chain;
    // try to spot WebGLTexture instances among values
    var found = [];
    for (var k in obj) {
      try {
        var v = obj[k];
        if (typeof WebGLTexture !== 'undefined' && v instanceof WebGLTexture) found.push({ key: k, kind: 'WebGLTexture' });
        else if (v && typeof v === 'object' && typeof WebGLTexture !== 'undefined') {
          for (var k2 in v) { try { if (v[k2] instanceof WebGLTexture) found.push({ key: k + '.' + k2, kind: 'WebGLTexture' }); } catch (e) {} }
        }
      } catch (e) {}
    }
    out.glTexFound = found;
    return out;
  }
  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr;
    var raw = (p3._tItems || []).slice();
    var it = raw[0];
    var nd = it.ndImg || it.node;
    var spr = null, cs2 = nd._components || [];
    for (var c = 0; c < cs2.length; c++) { var cn2 = cs2[c] && (cs2[c].__classname__ || (cs2[c].constructor && cs2[c].constructor.name)); if (cn2 === 'cc.Sprite') { spr = cs2[c]; break; } }
    var sf = spr.spriteFrame;
    var tex = sf._texture || (sf.getTexture && sf.getTexture());
    var gt = tex._gfxTexture;
    var res = {
      err: null,
      gfxTexture: deep(gt),
      // cc.game / device access
      device: cc.game && cc.game.container ? 'has-container' : 'no',
      // does gfx texture expose a getter for the GL handle?
      gtGetters: (function () {
        var g = [];
        try {
          var names = Object.getOwnPropertyNames(Object.getPrototypeOf(gt));
          for (var i = 0; i < names.length; i++) {
            var d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(gt), names[i]);
            if (d && d.get) g.push(names[i]);
          }
        } catch (e) {}
        return g;
      })()
    };
    // probe gfxDevice
    if (tex._gfxDevice) res.device = deep(tex._gfxDevice);
    // probe _gfxTextureView
    if (tex._gfxTextureView) res.view = deep(tex._gfxTextureView);
    return JSON.stringify(res, null, 1);
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
