(function () {
  var G = document.gameContext;
  var cc = G.cc;
  var canvas = (cc.game && cc.game.canvas) || (document.querySelector && document.querySelector('canvas'));
  var gl = canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));

  function findComp(node, name, depth) {
    if (!node || depth > 16) return null;
    var cs = node._components || [];
    for (var i = 0; i < cs.length; i++) { var c = cs[i]; var cn = c && (c.__classname__ || (c.constructor && c.constructor.name)); if (cn === name) return c; }
    var ch = node.children || [];
    for (var j = 0; j < ch.length; j++) { var r = findComp(ch[j], name, depth + 1); if (r) return r; }
    return null;
  }

  try {
    var scene = cc.director.getScene();
    var glay = findComp(scene, 'GameLayer', 0);
    var p3 = glay.part3ItemMgr, bs = glay.boardServices;
    var raw = (p3._tItems || []).slice();
    var seen = {}, list = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i]; if (!it || seen[it.nType]) continue; seen[it.nType] = 1; list.push(it);
    }
    var fb0 = gl ? gl.getParameter(gl.FRAMEBUFFER_BINDING) : null;
    var out = [];
    for (var k = 0; k < list.length; k++) {
      var it2 = list[k];
      var rec = { type: it2.nType };
      try {
        rec.name = bs.itemTypeName ? bs.itemTypeName(it2.nType) : '';
        var nd = it2.ndImg || it2.node;
        var spr = null, cs2 = nd._components || [];
        for (var c = 0; c < cs2.length; c++) { var cn2 = cs2[c] && (cs2[c].__classname__ || (cs2[c].constructor && cs2[c].constructor.name)); if (cn2 === 'cc.Sprite') { spr = cs2[c]; break; } }
        if (!spr || !spr.spriteFrame) { rec.err = 'no sprite'; out.push(rec); continue; }
        var sf = spr.spriteFrame;
        var tex = sf._texture || (sf.getTexture && sf.getTexture());
        if (!tex) { rec.err = 'no texture'; out.push(rec); continue; }
        rec.rect = sf.rect ? { x: sf.rect.x, y: sf.rect.y, w: sf.rect.width, h: sf.rect.height } : null;
        rec.texW = tex.width; rec.texH = tex.height;
        var gt = tex._gfxTexture;
        var gpu = gt && (gt._gpuTexture || (gt.gpuTexture && gt.gpuTexture()));
        var glTex = gpu && gpu.glTexture;
        if (!(typeof WebGLTexture !== 'undefined' && glTex instanceof WebGLTexture)) { rec.err = 'no glTexture'; rec.gpuKeys = gpu ? Object.keys(gpu).slice(0, 12) : null; out.push(rec); continue; }
        var w = tex.width, h = tex.height;
        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glTex, 0);
        var status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        rec.fboComplete = status === gl.FRAMEBUFFER_COMPLETE;
        if (rec.fboComplete) {
          var px = new Uint8Array(w * h * 4);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          // framebuffer 是预乘 alpha，ImageData 要直通 alpha：反预乘，否则半透明边缘发暗（色差）
          for (var q2 = 0; q2 < px.length; q2 += 4) {
            var aa = px[q2 + 3];
            if (aa > 0 && aa < 255) {
              px[q2] = Math.min(255, Math.round(px[q2] * 255 / aa));
              px[q2 + 1] = Math.min(255, Math.round(px[q2 + 1] * 255 / aa));
              px[q2 + 2] = Math.min(255, Math.round(px[q2 + 2] * 255 / aa));
            }
          }
          var nz = 0, alpha = 0;
          for (var q = 0; q < px.length; q += 4) { if (px[q] || px[q + 1] || px[q + 2]) nz++; if (px[q + 3] > 10) alpha++; }
          rec.nonZeroPx = nz; rec.alphaPx = alpha; rec.totalPx = w * h;
          if (nz > 0) {
            var oc = document.createElement('canvas'); oc.width = w; oc.height = h;
            var octx = oc.getContext('2d');
            var img = octx.createImageData(w, h);
            // Cocos 上传纹理的 flipY 约定与标准 GL 相反：readPixels 首行即图片顶行，
            // 不做行翻转（此前翻转导致贴图上下颠倒）。
            for (var yy = 0; yy < h; yy++) { var srow = yy * w * 4, drow = yy * w * 4; for (var xx = 0; xx < w * 4; xx++) img.data[drow + xx] = px[srow + xx]; }
            octx.putImageData(img, 0, 0);
            rec.png = oc.toDataURL('image/png');
          }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb0);
        gl.deleteFramebuffer(fbo);
      } catch (e) { rec.exc = String((e && e.message) || e); }
      out.push(rec);
    }
    return JSON.stringify({ err: null, count: out.length, sprites: out });
  } catch (e) { return JSON.stringify({ err: String((e && e.stack) || e) }); }
})();
