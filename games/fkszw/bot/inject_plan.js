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

  // Full-scene walk each tick is costly — cache the GameLayer component and
  // only re-walk when the cached ref goes stale (scene reload).
  var cachedGL = null;
  function getGL() {
    if (cachedGL && cachedGL.part3ItemMgr && cachedGL.isValid !== false) return cachedGL;
    cachedGL = findComp(cc.director.getScene(), "GameLayer", 0);
    return cachedGL;
  }

  function liveCovered(p3, it) {
    try {
      return !!p3.isCovered(it, it.getRect(), it.getSiblingIndex());
    } catch (e) {
      return true;
    }
  }

  function activeOrderTypes(p1) {
    // Slot objects are the source of truth (probed 2026-11-30 lv42: clicking
    // 708 raises nCurCount_1 one-by-one 0→5, slot then rotates to the next
    // wave with orderRevision+1; nCurCount_2 mirrors nCurCount_1).
    var s = {};
    (p1._tItems || []).forEach(function (o) {
      if (!o || !o.bOpen || o.nType < 0) return;
      var left = (o.nTotalCount || 0) - (o.nCurCount_1 || 0);
      if (left > 0) s[o.nType] = true;
    });
    return s;
  }

  /** All order waves fulfilled ⇒ win popup appears (junk items may remain). */
  function ordersAllDone(p1) {
    var data = p1._tData || [];
    if ((p1._nCurOrderIndex || 0) < data.length) return false;
    var leftActive = 0;
    (p1._tItems || []).forEach(function (o) {
      if (o && o.bOpen && o.nType >= 0 && (o.nTotalCount || 0) - (o.nCurCount_1 || 0) > 0) leftActive++;
    });
    return leftActive === 0;
  }

  function bufferFree(p2) {
    var free = 0;
    var used = 0;
    (p2._tItems || []).forEach(function (b) {
      if (!b || !b.bOpen) return;
      if (b.nType >= 0 || (b.strID && b.strID !== "")) used++;
      else free++;
    });
    var slots = free + used;
    // Last open slot is fatal if occupied — usable = slots-1 (default 5→4).
    var maxUse = Math.max(0, slots - 1);
    return {
      free: free,
      used: used,
      slots: slots,
      maxUse: maxUse,
      canBuffer: used < maxUse
    };
  }

  function itemHid(it) {
    return it._id || (it.node && it.node._id) || null;
  }

  /**
   * Mid-run popups (e.g. PhotoPopup) add cc.BlockInputEvents ⇒ bCanTouch
   * stays false and the bot deadlocks on "cannot-touch". Close any active
   * popup whose component exposes close()/hide(). Returns count closed.
   */
  function closePopups() {
    var scene;
    try {
      scene = cc.director.getScene();
    } catch (e) {
      return 0;
    }
    if (!scene) return 0;
    var closed = 0;
    function walk(node, depth) {
      if (!node || depth > 8) return;
      var active = node.activeInHierarchy !== false && node.active !== false;
      if (!active) return;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        if (!c) continue;
        var cn = String(c.__classname__ || (c.constructor && c.constructor.name) || "");
        // Custom popup components (not plain cc.*) that expose close()
        if (/^[A-Z]/.test(cn) && cn.indexOf("cc.") !== 0 && /Popup|Dialog|Panel|Reward/i.test(cn) && typeof c.close === "function") {
          try {
            c.close();
            closed++;
          } catch (e2) {}
        }
      }
      var ch = node.children || [];
      for (var j = 0; j < ch.length; j++) walk(ch[j], depth + 1);
    }
    // LayerPopUp / LayerDialog containers first (cheap, targeted)
    function findChild(root, name) {
      var ch = root.children || [];
      for (var i = 0; i < ch.length; i++) if (String(ch[i].name) === name) return ch[i];
      return null;
    }
    var ui = findChild(findChild(findChild(scene, "root") || scene, "gide") || scene, "UI");
    if (ui) {
      ["LayerPopUp", "LayerDialog"].forEach(function (ln) {
        var layer = findChild(ui, ln);
        if (layer) {
          var kids = layer.children || [];
          for (var k = 0; k < kids.length; k++) walk(kids[k], 0);
        }
      });
    } else {
      walk(scene, 0);
    }
    return closed;
  }

  function findItem(p3, step, exclude) {
    exclude = exclude || {};
    var items = p3._tItems || [];
    // PRIMARY key: rect-center within 8px AND strID equal. Layout coords are
    // fixed per level (byte-identical across restarts) and survive node
    // removals, while hid (Cocos _id) recycles and uid (strID#sib) shifts once
    // earlier plan steps remove items (lv38: 40/40 hid drift + sib shift →
    // waiting-missing at step 1). Same-strID centers are ≥19px apart; sub-6px
    // pairs have different strIDs → the dual key is unambiguous.
    var usePos = step.cx != null && step.cy != null;
    if (usePos) {
      var bestPos = null, bestD = 1e9;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || it.eState) continue;
        if (step.id && it.strID !== step.id) continue;
        try {
          var r = it.getRect();
          if (!r) continue;
          var dx = r.x + r.width / 2 - step.cx;
          var dy = r.y + r.height / 2 - step.cy;
          var d = dx * dx + dy * dy;
          if (d <= 64 && d < bestD) { bestD = d; bestPos = it; }
        } catch (ePos) {}
      }
      if (!bestPos) return null;
      return { it: bestPos, covered: liveCovered(p3, bestPos) };
    }
    var byHidCovered = null;
    var exactUid = null;
    var sameIdUncovered = null;
    var sameIdCovered = null;
    var sameIdCount = 0;
    // Only run the heavy client isCovered on candidates matching the step —
    // probing all ~200 items every tick starves the render loop (jitter).
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.eState) continue;
      var hid = itemHid(it);
      var uid = it.strID + "#" + it.getSiblingIndex();
      // hid fallback ONLY when strID agrees (stale hid after a restart).
      var matchHid = step.hid && hid && hid === step.hid && (!step.id || it.strID === step.id);
      var uidMatch = step.uid && uid === step.uid;
      var idMatch = step.id && it.strID === step.id;
      if (!matchHid && !uidMatch && !idMatch) continue;
      if (idMatch) sameIdCount++;
      var exKey = hid || uid;
      if (exclude[exKey]) continue;
      var covered = liveCovered(p3, it);
      if (matchHid) {
        // hid is unique — uncovered target can return immediately.
        if (!covered) return { it: it, covered: false };
        if (!byHidCovered) byHidCovered = it;
      }
      if (uidMatch && !covered && !exactUid) exactUid = it;
      if (idMatch) {
        if (!covered) sameIdUncovered = sameIdUncovered || it;
        else sameIdCovered = sameIdCovered || it;
      }
    }
    if (byHidCovered) return { it: byHidCovered, covered: true };
    if (exactUid) return { it: exactUid, covered: false };
    // Last resort: unique strID only. Duplicate strIDs must not substitute.
    if ((sameIdUncovered || sameIdCovered) && sameIdCount === 1) {
      if (sameIdUncovered) return { it: sameIdUncovered, covered: false };
      return { it: sameIdCovered, covered: true };
    }
    return null;
  }

  /** Stop for oneclick mid dump+re-solve. Brief waits use waiting-* first. */
  function requestHeal(bot, status, msg) {
    bot.status = status || "need-heal";
    bot.running = false;
    if (msg) bot.logs.push(msg);
  }

  function snap(bot) {
    // Any host read = "driver still alive" beacon for the watchdog below.
    bot.hostSeen = Date.now();
    var gl = getGL();
    var p3 = gl && gl.part3ItemMgr;
    return {
      ok: true,
      running: !!bot.running,
      held: !!bot.held,
      status: bot.status,
      idx: bot.idx,
      steps: bot.plan ? bot.plan.length : 0,
      itemsLeft: p3 && p3._tItems ? p3._tItems.length : null,
      last: bot.last,
      logs: bot.logs.slice(-20)
    };
  }

  // Always rebuild methods; optionally wipe prior instance when __fkszwForceNew is set.
  try {
    if (G.__fkszwForceNew && G.__fkszwPlanBot) {
      try {
        if (G.__fkszwPlanBot.timer) clearInterval(G.__fkszwPlanBot.timer);
      } catch (e0) {}
      G.__fkszwPlanBot = null;
    }
  } catch (e1) {}

  var bot = G.__fkszwPlanBot;
  if (!bot) {
    bot = {
      running: false,
      held: true,
      status: "idle",
      plan: [],
      idx: 0,
      last: null,
      logs: [],
      timer: null,
      intervalMs: 320,
      failStreak: 0
    };
    G.__fkszwPlanBot = bot;
  }
  // Always refresh tempo (old bot instances may still carry 640ms).
  bot.intervalMs = 320;

  bot.setPlan = function (plan, meta) {
    bot.plan = plan || [];
    bot.meta = meta || {};
    bot.idx = 0;
    bot.failStreak = 0;
    bot.status = "plan-ready";
    bot.logs.push("plan set steps=" + bot.plan.length);
    return snap(bot);
  };

  bot.start = function () {
    bot.held = false;
    bot.running = true;
    bot.status = "running";
    bot.hostSeen = Date.now();
    bot.intervalMs = bot.intervalMs || 320;
    if (bot.timer) clearInterval(bot.timer);
    bot.timer = setInterval(function () {
      // Watchdog: if no host (oneclick poll / --status) touched the bot for
      // 15min the driver died — e.g. user closed the run.cmd window, which
      // kills oneclick but NOT this in-VM executor. Auto-stop so the bot
      // doesn't keep clicking unsupervised (no heal, no unlock, no advance).
      // 15min >> the 600ms poll cadence, yet < offline-solve budgets: during a
      // legit heal the bot is already stopped (need-heal), so silence here
      // means the host is truly gone.
      if (bot.running && bot.hostSeen && Date.now() - bot.hostSeen > 900000) {
        bot.running = false;
        bot.status = "orphan-stopped";
        bot.logs.push("watchdog: host gone 15min → self-stop");
        clearInterval(bot.timer);
        bot.timer = null;
        return;
      }
      if (!bot.running) {
        clearInterval(bot.timer);
        bot.timer = null;
        return;
      }
      try {
        bot.tick();
      } catch (e) {
        bot.logs.push("tick err " + (e.message || e));
        bot.status = "tick-error";
        bot.running = false;
      }
    }, bot.intervalMs);
    return snap(bot);
  };

  bot.stop = function () {
    bot.running = false;
    bot.held = true;
    bot.status = "stopped";
    if (bot.timer) {
      clearInterval(bot.timer);
      bot.timer = null;
    }
    return snap(bot);
  };

  bot.tick = function () {
    var gl = getGL();
    if (!gl) {
      bot.status = "no-gamelayer";
      bot.running = false;
      return;
    }
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    if (gl.round && gl.round.state && gl.round.state !== 1) {
      // round.state: 2 = failed (buffer overflow), 3 = won (WinPopup).
      // Win popup also appears while junk items remain — orders decide.
      var leftN = p3 && p3._tItems ? p3._tItems.length : -1;
      var won = gl.round.state === 3 || ordersAllDone(p1) ||
        (bot.idx >= (bot.plan || []).length && leftN >= 0);
      if (won) {
        bot.status = "cleared";
        bot.running = false;
        bot.logs.push("cleared round=" + gl.round.state + " itemsLeft=" + leftN);
        return;
      }
      bot.status = "round-ended:" + gl.round.state;
      bot.running = false;
      return;
    }
    if (!p3 || !p3.bCanTouch) {
      // Mid-run popup (reward photo etc.) blocks input — auto-close it.
      var nClosed = closePopups();
      if (nClosed > 0) {
        bot.logs.push("closed popup x" + nClosed);
        bot.status = "popup-closed";
        return;
      }
      bot.popupStreak = (bot.popupStreak || 0) + 1;
      bot.status = "cannot-touch";
      if (bot.popupStreak >= 25) {
        requestHeal(bot, "need-heal", "need-heal cannot-touch stuck at #" + bot.idx);
      }
      return;
    }
    bot.popupStreak = 0;
    if ((p3.existFly && p3.existFly()) || (p1.existOrderTransition && p1.existOrderTransition()) || (p2.existFly && p2.existFly())) {
      bot.status = "waiting-fly";
      return;
    }
    if (p2.checkPendingFly && p2.checkPendingFly()) {
      bot.status = "waiting-buffer-refill";
      return;
    }
    if (bot.idx >= bot.plan.length) {
      var doneAll = !(p3._tItems && p3._tItems.length) || ordersAllDone(p1);
      bot.status = doneAll ? "cleared" : "plan-done";
      bot.running = false;
      bot.logs.push(bot.status + " itemsLeft=" + (p3._tItems || []).length);
      return;
    }

    var step = bot.plan[bot.idx];
    var orderTypes = activeOrderTypes(p1);
    var buf = bufferFree(p2);

    // Plan says order match, but that type is not open yet — wait, do not buffer.
    if (step && step.kind === "order" && step.type >= 0 && !orderTypes[step.type]) {
      bot.status = "waiting-order";
      bot.orderStreak = (bot.orderStreak || 0) + 1;
      bot.last = { ok: false, reason: "order-not-open", step: step, orderTypes: orderTypes };
      // Model/live order-slot drift: waiting forever deadlocks the strict replay.
      // ~12s of waiting means the plan's order state is stale → heal (re-dump+re-solve).
      if (bot.orderStreak >= 24) {
        requestHeal(bot, "need-heal", "need-heal order-not-open type=" + step.type + " at #" + bot.idx);
      }
      return;
    }
    bot.orderStreak = 0;

    var found = findItem(p3, step, {});
    if (!found) {
      // Photo collectibles are excluded from the fingerprint, so a reused plan
      // may reference a photo the live board no longer has. Safe to skip:
      // photos never fulfill orders and never uncover anything above them
      // (they sit on the bottom layer). Non-photo misses go to heal.
      if (step.kind === "photo" || String(step.id || "").indexOf("photo") === 0) {
        bot.idx++;
        bot.logs.push("skip-absent-photo " + step.id + " at #" + (bot.idx - 1));
        return;
      }
      bot.failStreak++;
      bot.last = { ok: false, reason: "missing", step: step };
      bot.status = "waiting-missing";
      bot.logs.push("missing type=" + step.type + " " + (step.name || step.id));
      // Brief lag tolerance, then heal (re-dump + re-solve). No off-plan substitute.
      if (bot.failStreak >= 3) {
        requestHeal(bot, "need-heal", "need-heal missing " + (step.name || step.id) + " at #" + bot.idx);
      }
      return;
    }

    if (found.covered) {
      bot.failStreak++;
      bot.last = { ok: false, reason: "covered", step: step, id: found.it.strID };
      bot.status = "waiting-uncover";
      // Do NOT click blockers off-plan — that drifts the board vs the solved path.
      if (bot.failStreak >= 3) {
        requestHeal(
          bot,
          "need-heal",
          "need-heal covered " + (step.name || step.id) + " at #" + bot.idx + " itemsLeft=" + (p3._tItems || []).length
        );
      }
      return;
    }

    var it = found.it;
    var liveMatch = !!orderTypes[it.nType];

    // Plan expected order but live would buffer — wait for order, do not click.
    if (step.kind === "order" && !liveMatch) {
      bot.status = "waiting-order";
      bot.last = { ok: false, reason: "would-buffer", step: step, id: it.strID, type: it.nType };
      return;
    }

    // Photo steps: gallery removal, never uses the buffer — skip guard.
    var isPhotoStep = step && (step.kind === "photo" || String(step.id || "").indexOf("photo") === 0);

    // Never occupy the fatal last buffer slot; stop for heal instead of improvising.
    if (!liveMatch && !isPhotoStep && !buf.canBuffer) {
      bot.last = {
        ok: false,
        reason: "buffer-guard",
        step: step,
        id: it.strID,
        type: it.nType,
        buf: buf
      };
      requestHeal(
        bot,
        "need-heal",
        "need-heal buffer-4cap type=" + it.nType + " used=" + buf.used + "/" + buf.maxUse + " at #" + bot.idx
      );
      return;
    }

    // Best-effort bring item into view (lv3 is wider than the screen).
    try {
      if (typeof p3.updateScrollAxes === "function" && it.node && it.node.worldPosition) {
        p3.updateScrollAxes(it.node.worldPosition.x, it.node.worldPosition.y);
      }
    } catch (eScroll) {}

    var ok = false;
    try {
      ok = !!p3.checkFly(it);
    } catch (e) {
      bot.last = { ok: false, err: String(e.message || e), step: step };
      bot.status = "click-error";
      bot.running = false;
      return;
    }

    bot.last = {
      ok: ok,
      step: step,
      id: it.strID,
      type: it.nType,
      offPlan: false
    };

    if (ok) {
      bot.idx++;
      bot.failStreak = 0;
      bot.status = "clicked";
      // Forensics (lv42c): order clicks vanished from board yet slot cur=0.
      // Log the live slot counters with every accepted click.
      var cs = [];
      (p1._tItems || []).forEach(function (o) {
        if (o && o.bOpen && o.nType >= 0) cs.push(o.nType + ":" + (o.nCurCount_1 || 0) + "/" + (o.nTotalCount || 0));
      });
      bot.logs.push("ok #" + bot.idx + " " + (step.name || step.id) + " slots[" + cs.join(" ") + "]");
      return;
    }

    bot.failStreak++;
    bot.status = "click-rejected";
    bot.logs.push("reject type=" + step.type + " " + it.strID);
    if (bot.failStreak >= 5) {
      requestHeal(bot, "need-heal", "need-heal reject " + (step.name || step.id) + " at #" + bot.idx);
    }
  };

  bot.snapshot = function () {
    return snap(bot);
  };

  // Install only; host sets plan then start.
  bot.held = true;
  bot.running = false;
  bot.status = "installed-held";
  return JSON.stringify(snap(bot));
})();
