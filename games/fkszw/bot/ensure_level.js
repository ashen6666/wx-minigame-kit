(function () {
  /**
   * Ensure we are inside a playable level:
   *  - Home → click/start 「开始游戏」
   *  - Failed round → click 「重新开始」 (or API fallback)
   * Returns a JSON snapshot for the host poller.
   */
  var G = document.gameContext;
  if (!G || !G.cc) {
    return JSON.stringify({ ok: false, err: !G ? "noG" : "noCc" });
  }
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

  function clickNode(node) {
    if (!node) return false;
    try {
      var EventType = cc.Node.EventType;
      var ev = {
        type: EventType.TOUCH_END,
        target: node,
        currentTarget: node,
        getUILocation: function () {
          return { x: 0, y: 0 };
        },
        getLocation: function () {
          return { x: 0, y: 0 };
        }
      };
      node.emit(EventType.TOUCH_END, ev);
      return true;
    } catch (e) {
      return false;
    }
  }

  function findLabelNode(root, re, depth, acc) {
    if (!root || depth > 12) return;
    var cs = root._components || [];
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c && typeof c.string === "string" && re.test(c.string) && root.active !== false) {
        acc.push({ node: root, text: c.string });
      }
    }
    var ch = root.children || [];
    for (var j = 0; j < ch.length; j++) findLabelNode(ch[j], re, depth + 1, acc);
  }

  function clickByLabel(re) {
    var hits = [];
    findLabelNode(cc.director.getScene(), re, 0, hits);
    for (var i = 0; i < hits.length; i++) {
      var n = hits[i].node;
      // Prefer a clickable ancestor (btn*).
      var cur = n;
      for (var up = 0; up < 5 && cur; up++) {
        if (/^btn/i.test(cur.name || "") || /Button/i.test(cur.name || "")) {
          if (clickNode(cur)) return { ok: true, text: hits[i].text, via: cur.name };
        }
        cur = cur.parent;
      }
      if (clickNode(n)) return { ok: true, text: hits[i].text, via: n.name };
      if (n.parent && clickNode(n.parent)) return { ok: true, text: hits[i].text, via: n.parent.name };
    }
    return { ok: false };
  }

  // Close blocking reward popups (PhotoPopup etc.) — NEVER WinPopup: it has
  // no close() and holds the 「下一关」 button we need to click.
  function autoClosePopups() {
    var scene2 = cc.director.getScene();
    var root = findNode(scene2, "root", 0);
    var gide = root && findNode(root, "gide", 0);
    var ui = gide && findNode(gide, "UI", 0);
    if (!ui) return 0;
    var closed = 0;
    ["LayerPopUp", "LayerDialog"].forEach(function (ln) {
      var layer = findNode(ui, ln, 0);
      if (!layer) return;
      (layer.children || []).forEach(function (pop) {
        if (!pop || pop.active === false || pop.activeInHierarchy === false) return;
        if (/Win|Lose|Fail|Settle/i.test(String(pop.name))) return;
        (pop._components || []).forEach(function (c) {
          var cn = c && (c.__classname__ || (c.constructor && c.constructor.name));
          if (cn && /^[A-Z]/.test(cn) && cn.indexOf("cc.") !== 0 && typeof c.close === "function") {
            try {
              c.close();
              closed++;
            } catch (e) {}
          }
        });
      });
    });
    return closed;
  }

  function snapPlayable(gl, action) {
    var p3 = gl && gl.part3ItemMgr;
    var items = p3 && p3._tItems ? p3._tItems.length : 0;
    var round = gl && gl.round ? gl.round.state : null;
    var canTouch = !!(p3 && p3.bCanTouch);
    var playable = !!gl && round === 1 && canTouch && items > 0;
    return {
      ok: true,
      action: action || null,
      where: gl ? "game" : "other",
      playable: playable,
      level: gl && gl.boardServices ? gl.boardServices.level : null,
      round: round,
      items: items,
      canTouch: canTouch
    };
  }

  var scene = cc.director.getScene();
  var gl = findComp(scene, "GameLayer", 0);
  var home = findComp(scene, "HomeLayer", 0);

  // Clear blocking reward popups first (they set bCanTouch=false mid-run).
  var clearedN = autoClosePopups();

  // Already playable.
  if (gl && gl.round && gl.round.state === 1 && gl.part3ItemMgr && gl.part3ItemMgr.bCanTouch) {
    var n = (gl.part3ItemMgr._tItems || []).length;
    if (n > 0) return JSON.stringify(snapPlayable(gl, clearedN ? "popup-cleared" : "already"));
  }

  // Win screen → 「下一关」 (advance). WinPopup presence is authoritative:
  // never offer restart on it. Reward popups over it were cleared above.
  var winPopup = findNode(scene, "WinPopup", 0);
  var winActive = winPopup && winPopup.activeInHierarchy !== false && winPopup.active !== false;
  if (winActive) {
    var won = clickByLabel(/下一关|下一节|继续闯关/);
    if (!won.ok) {
      var bn = findNode(winPopup, "btnNext", 0) || findNode(scene, "btnNext", 0);
      if (bn && clickNode(bn)) won = { ok: true, text: "下一关", via: "btnNext" };
    }
    if (won.ok) {
      return JSON.stringify({
        ok: true,
        action: "click-next",
        text: won.text,
        via: won.via,
        playable: false,
        where: "win"
      });
    }
    return JSON.stringify({
      ok: false,
      err: "win-no-next-btn",
      round: gl && gl.round && gl.round.state,
      playable: false,
      where: "win"
    });
  }

  // Failed / ended round → 「重新开始」
  if (gl && gl.round && gl.round.state && gl.round.state !== 1) {
    // Auto-restart disabled mode (oneclick sets __fkszwNoRestart unless --restart):
    // replaying the same board with the same algorithm fails identically —
    // report and let the operator decide.
    if (G.__fkszwNoRestart) {
      return JSON.stringify({
        ok: false,
        err: "round-failed",
        round: gl.round.state,
        playable: false,
        where: "game"
      });
    }
    var restarted = clickByLabel(/重新开始|再来一次|再试一次|重新挑战/);
    if (restarted.ok) {
      return JSON.stringify({
        ok: true,
        action: "click-restart",
        text: restarted.text,
        via: restarted.via,
        playable: false,
        where: "game"
      });
    }
    try {
      if (typeof gl.restartGame === "function") {
        gl.restartGame();
        return JSON.stringify({
          ok: true,
          action: "api-restartGame",
          playable: false,
          where: "game"
        });
      }
    } catch (e1) {}
    try {
      if (typeof gl.resumeAfterFailure === "function") {
        gl.resumeAfterFailure();
        return JSON.stringify({
          ok: true,
          action: "api-resumeAfterFailure",
          playable: false,
          where: "game"
        });
      }
    } catch (e2) {}
    return JSON.stringify({
      ok: false,
      err: "fail-no-restart",
      round: gl.round.state,
      playable: false,
      where: "game"
    });
  }

  // Home → 「开始游戏」
  if (home) {
    var energyStr = labStr(findNode(home.node, "labEnergy", 0));
    var eNum = energyStr != null ? parseInt(String(energyStr).replace(/[^0-9]/g, ""), 10) : NaN;
    // Out of energy: start clicks are no-ops (client pops AddEnergyPopup).
    // LEAVE the popup open so a human can tap 观看广告 (the ad overlay is a
    // native WeChat layer — CDP cannot read or close it). Meanwhile report
    // no-energy so the runner waits for natural refill (~10 min/pt).
    if (eNum === 0) {
      var aep = findNode(scene, "AddEnergyPopup", 0);
      if (!aep || aep.activeInHierarchy === false) {
        // Nudge the client to open it via a real start click.
        clickByLabel(/开始游戏|开始挑战|开始/);
      }
      return JSON.stringify({
        ok: false,
        err: "no-energy",
        energy: energyStr,
        playable: false,
        where: "home"
      });
    }
    var started = clickByLabel(/开始游戏|开始挑战|开始/);
    if (started.ok) {
      return JSON.stringify({
        ok: true,
        action: "click-start",
        text: started.text,
        via: started.via,
        playable: false,
        where: "home"
      });
    }
    var btn = findNode(home.node, "btnStart", 0);
    if (btn && clickNode(btn)) {
      return JSON.stringify({
        ok: true,
        action: "click-btnStart",
        playable: false,
        where: "home"
      });
    }
    try {
      home.startGame();
      return JSON.stringify({
        ok: true,
        action: "api-startGame",
        playable: false,
        where: "home",
        energy: labStr(findNode(home.node, "labEnergy", 0))
      });
    } catch (e3) {
      return JSON.stringify({
        ok: false,
        err: "start-failed:" + String(e3.message || e3),
        playable: false,
        where: "home",
        energy: labStr(findNode(home.node, "labEnergy", 0))
      });
    }
  }

  return JSON.stringify({
    ok: false,
    err: "no-home-no-game",
    playable: false,
    where: "unknown"
  });
})();
