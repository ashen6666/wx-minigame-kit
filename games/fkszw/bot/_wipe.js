(function () {
  var G = document.gameContext;
  ["__fkszwPlanBot", "__fkszwOnlineBot", "__fkszwBot"].forEach(function (k) {
    var b = G[k];
    if (b && b.timer) {
      try {
        clearInterval(b.timer);
      } catch (e) {}
    }
    G[k] = null;
  });
  G.__fkszwForceNew = true;
  return JSON.stringify({ ok: true });
})();
