(function () {
  var G = document.gameContext;
  var out = {};
  var gg = G.GameGlobal;
  if (!gg) return JSON.stringify({ err: 'noGameGlobal' });
  out.ggKeys = Object.keys(gg).slice(0, 120);
  // look for user/data managers with an lv field
  var hits = [];
  Object.keys(gg).forEach(function (k) {
    try {
      var v = gg[k];
      if (v && typeof v === 'object') {
        var ks = Object.keys(v);
        if (ks.indexOf('lv') !== -1 || ks.some(function (x) { return /^(_?curLevel|level|maxLevel)$/.test(x); })) {
          hits.push({ key: k, sample: ks.slice(0, 30) });
        }
        // one level deeper for common managers
        ks.forEach(function (k2) {
          try {
            var v2 = v[k2];
            if (v2 && typeof v2 === 'object' && Object.keys(v2).indexOf('lv') !== -1) {
              hits.push({ key: k + '.' + k2, sample: Object.keys(v2).slice(0, 20) });
            }
          } catch (e) {}
        });
      }
    } catch (e) {}
  });
  out.hits = hits.slice(0, 20);
  return JSON.stringify(out);
})();
