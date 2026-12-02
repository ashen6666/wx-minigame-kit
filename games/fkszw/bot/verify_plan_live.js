/**
 * Walk a plan against live isCovered by temporarily filtering _tItems.
 * Returns first diverge step or ok.
 *
 * Injected via CDP; expects plan array in G.__fkszwVerifyPlan.
 */
(function () {
  var G = document.gameContext;
  if (!G || !G.cc) return JSON.stringify({ err: "noG" });
  var plan = G.__fkszwVerifyPlan;
  if (!plan || !plan.length) return JSON.stringify({ err: "noPlan" });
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
  var gl = findComp(cc.director.getScene(), "GameLayer", 0);
  var p3 = gl && gl.part3ItemMgr;
  if (!p3) return JSON.stringify({ err: "noP3" });

  var backup = p3._tItems.slice();
  var alive = backup.slice();
  var removed = {};
  var maxCheck = Math.min(plan.length, G.__fkszwVerifyMax || 80);

  function findStep(step) {
    var byHid = null;
    var byUid = null;
    var byId = null;
    var idCount = 0;
    // PRIMARY: rect-center ≤8px + strID — stable across restarts and node
    // removals (hid recycles, uid sib-shifts). Must mirror inject_plan.js.
    var usePos = step.cx != null && step.cy != null;
    var bestPos = null, bestD = 1e9;
    for (var i = 0; i < alive.length; i++) {
      var it = alive[i];
      if (!it || it.eState) continue;
      if (usePos) {
        if (step.id && it.strID !== step.id) continue;
        try {
          var r = it.getRect();
          if (!r) continue;
          var dx = r.x + r.width / 2 - step.cx;
          var dy = r.y + r.height / 2 - step.cy;
          var d = dx * dx + dy * dy;
          if (d <= 64 && d < bestD) { bestD = d; bestPos = it; }
        } catch (ePos) {}
        continue;
      }
      var hid = it._id || (it.node && it.node._id) || null;
      var uid = it.strID + "#" + it.getSiblingIndex();
      // hid fallback only when strID agrees (stale hid after a restart).
      if (step.hid && hid && hid === step.hid && (!step.id || it.strID === step.id)) byHid = it;
      if (step.uid && uid === step.uid) byUid = it;
      if (step.id && it.strID === step.id) {
        idCount++;
        byId = it;
      }
    }
    if (usePos) return bestPos;
    if (byHid) return byHid;
    if (byUid) return byUid;
    if (idCount === 1) return byId;
    return null;
  }

  try {
    for (var s = 0; s < maxCheck; s++) {
      var step = plan[s];
      var it = findStep(step);
      if (!it && (step.kind === "photo" || String(step.id || "").indexOf("photo") === 0)) {
        // Photo collectibles are excluded from the board fingerprint (they
        // randomly appear/vanish per run). A stored plan may contain photo
        // steps the live board no longer has — skip them, keep verifying.
        continue;
      }
      if (!it) {
        return JSON.stringify({
          ok: false,
          reason: "missing",
          step: s,
          id: step.id,
          hid: step.hid,
          name: step.name,
          left: alive.length
        });
      }
      var covered = true;
      try {
        covered = !!p3.isCovered(it, it.getRect(), it.getSiblingIndex());
      } catch (e) {
        return JSON.stringify({ ok: false, reason: "isCovered-err", step: s, err: String(e.message || e) });
      }
      if (covered) {
        return JSON.stringify({
          ok: false,
          reason: "covered",
          step: s,
          id: step.id,
          name: step.name,
          type: step.type,
          left: alive.length
        });
      }
      var next = [];
      for (var k = 0; k < alive.length; k++) {
        if (alive[k] !== it) next.push(alive[k]);
      }
      alive = next;
      p3._tItems = alive;
    }
    return JSON.stringify({ ok: true, checked: maxCheck, left: alive.length, planLen: plan.length });
  } finally {
    p3._tItems = backup;
  }
})();
