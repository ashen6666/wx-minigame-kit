(function () {
  /**
   * Online player: every tick re-read live board, score moves by
   *  1) match current orders
   *  2) uncover value (how many needed items become clickable after this click)
   *  3) sibling depth (higher sib first as tie-break)
   * No long precomputed plan — avoids drift. Unlock only when buffer full
   * and no matching uncovered move for a while.
   */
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

  function getGL() {
    return findComp(cc.director.getScene(), "GameLayer", 0);
  }

  function typeName(bs, t) {
    try {
      return bs.itemTypeName(t);
    } catch (e) {
      return String(t);
    }
  }

  function isCovered(p3, it) {
    try {
      return !!p3.isCovered(it, it.getRect(), it.getSiblingIndex());
    } catch (e) {
      return true;
    }
  }

  function activeOrders(p1, bs) {
    var out = [];
    (p1._tItems || []).forEach(function (o) {
      if (!o || !o.bOpen || o.nType < 0) return;
      var need = o.nTotalCount || 0;
      var cur = o.nCurCount_1 || 0;
      var left = need - cur;
      if (left > 0) out.push({ type: o.nType, left: left, cur: cur, need: need, name: typeName(bs, o.nType) });
    });
    return out;
  }

  function orderLeftMap(orders) {
    var m = {};
    for (var i = 0; i < orders.length; i++) m[orders[i].type] = orders[i].left;
    return m;
  }

  function rectOverlap(a, b) {
    if (!a || !b) return true;
    return a.x + a.width > b.x && b.x + b.width > a.x && a.y + a.height > b.y && b.y + b.height > a.y;
  }

  /**
   * Cheap uncover: only check current-order items that AABB-overlap `it`
   * and sit below it. Enough to catch "move rabbit → free last thermos".
   */
  function uncoverNeededCheap(p3, it, orderTypes) {
    var all = p3._tItems || [];
    var rect;
    var sib;
    try {
      rect = it.getRect();
      sib = it.getSiblingIndex();
    } catch (e) {
      return 0;
    }
    var targets = [];
    var i;
    for (i = 0; i < all.length; i++) {
      var a = all[i];
      if (!a || a === it || a.eState) continue;
      if (!orderTypes[a.nType]) continue;
      try {
        if (a.getSiblingIndex() >= sib) continue;
        if (!rectOverlap(rect, a.getRect())) continue;
        if (!isCovered(p3, a)) continue;
        targets.push(a);
      } catch (e2) {}
    }
    if (!targets.length) return 0;
    var backup = p3._tItems;
    var rem = [];
    for (i = 0; i < all.length; i++) if (all[i] !== it) rem.push(all[i]);
    var gained = 0;
    try {
      p3._tItems = rem;
      for (i = 0; i < targets.length; i++) {
        if (!isCovered(p3, targets[i])) gained++;
      }
    } finally {
      p3._tItems = backup;
    }
    return gained;
  }

  /** Auto-close mid-run popups that block input (cc.BlockInputEvents). */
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
      if (node.activeInHierarchy === false || node.active === false) return;
      var cs = node._components || [];
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        if (!c) continue;
        var cn = String(c.__classname__ || (c.constructor && c.constructor.name) || "");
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

  function bufferInfo(p2) {
    var free = 0;
    var used = 0;
    var types = [];
    (p2._tItems || []).forEach(function (b) {
      if (!b || !b.bOpen) return;
      if (b.nType >= 0 || (b.strID && b.strID !== "")) {
        used++;
        if (b.nType >= 0) types.push(b.nType);
      } else free++;
    });
    var slots = used + free;
    // Occupying the last open slot ends the run — usable default 4 of 5.
    var maxUse = Math.max(0, slots - 1);
    return {
      free: free,
      used: used,
      types: types,
      slots: slots,
      maxUse: maxUse,
      canBuffer: used < maxUse
    };
  }

  function upcomingRank(p1, type) {
    var data = p1._tData || [];
    var idx = p1._nCurOrderIndex || 0;
    for (var i = idx; i < data.length; i++) {
      if (data[i].type === type) return i - idx;
    }
    return 999;
  }

  /**
   * Uncover value: temporarily pretend `it` is gone, count how many
   * current-order items become newly clickable. Uses real isCovered.
   */
  function uncoverNeeded(p3, it, orderTypes) {
    var all = (p3._tItems || []).slice();
    var backup = p3._tItems;
    var before = {};
    var after = {};
    var i;
    try {
      p3._tItems = all;
      for (i = 0; i < all.length; i++) {
        var a = all[i];
        if (!a || a === it || a.eState) continue;
        if (!orderTypes[a.nType]) continue;
        if (!isCovered(p3, a)) before[a.strID + "#" + a.getSiblingIndex()] = 1;
      }
      var rem = [];
      for (i = 0; i < all.length; i++) if (all[i] !== it) rem.push(all[i]);
      p3._tItems = rem;
      for (i = 0; i < rem.length; i++) {
        var b = rem[i];
        if (!b || b.eState) continue;
        if (!orderTypes[b.nType]) continue;
        if (!isCovered(p3, b)) after[b.strID + "#" + b.getSiblingIndex()] = 1;
      }
    } finally {
      p3._tItems = backup;
    }
    var gained = 0;
    for (var k in after) if (after.hasOwnProperty(k) && !before[k]) gained++;
    return gained;
  }

  function pickMove(gl) {
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var orders = activeOrders(p1, bs);
    var orderTypes = {};
    orders.forEach(function (o) {
      orderTypes[o.type] = true;
    });
    var leftOf = orderLeftMap(orders);
    var buf = bufferInfo(p2);
    var items = p3._tItems || [];
    // Full uncover only on small boards; lv3 uses cheap AABB-local uncover.
    var useFullUncover = items.length <= 100;
    var cands = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.eState) continue;
      if (isCovered(p3, it)) continue;
      var match = !!orderTypes[it.nType];
      var uncover = useFullUncover
        ? uncoverNeeded(p3, it, orderTypes)
        : uncoverNeededCheap(p3, it, orderTypes);
      var rank = upcomingRank(p1, it.nType);
      var sib = it.getSiblingIndex();
      var left = match ? leftOf[it.nType] || 99 : 99;
      // Score: match first, finish-almost-done orders, then uncover, then future rank / sib.
      var score = 0;
      if (match) {
        score += 100000;
        // 4/5 thermos beats 0/5 snack bag when both are clickable.
        if (left === 1) score += 50000;
        else if (left === 2) score += 20000;
        else score += Math.max(0, 10000 - left * 500);
      }
      // Uncovering a last-needed order item is almost as good as matching.
      score += uncover * (match ? 500 : 8000);
      if (!match) score += Math.max(0, 200 - rank * 10);
      score += sib;
      cands.push({
        it: it,
        match: match,
        uncover: uncover,
        rank: rank,
        left: left,
        sib: sib,
        score: score,
        type: it.nType,
        name: typeName(bs, it.nType),
        id: it.strID
      });
    }
    if (!cands.length) return { kind: "none", reason: "no-clickable" };

    cands.sort(function (a, b) {
      return b.score - a.score;
    });

    // If we can match, take best match (finish-near-done preferred via score).
    var bestMatch = null;
    for (var m = 0; m < cands.length; m++) if (cands[m].match) { bestMatch = cands[m]; break; }
    if (bestMatch) {
      return {
        kind: "order",
        cand: bestMatch,
        reason: "match left=" + bestMatch.left + " uncover=" + bestMatch.uncover
      };
    }

    // Only use maxUse slots (default 4 of 5). The 5th open slot is fatal.
    // RACE GUARD: an item flies into the buffer over several frames — reading
    // used=5 twice lets TWO buffer clicks land → 7/7 fatal (lv42 round-ended:2).
    // Track our own not-yet-landed buffer clicks: each increases expected used
    // by 1; observed increases retire them; an age cap clears stragglers
    // (e.g. land+drain within one tick leaves `used` unchanged).
    var seen = bot.lastBufUsed;
    if (seen == null) seen = buf.used;
    if (buf.used > seen) bot.pendingBuf = Math.max(0, (bot.pendingBuf || 0) - (buf.used - seen));
    else if (buf.used < seen) bot.pendingBuf = 0;
    bot.lastBufUsed = buf.used;
    if (bot.pendingAge != null) {
      if (++bot.pendingAge > 8) bot.pendingBuf = 0; // ~4s: flights have landed
    }
    if ((bot.pendingBuf || 0) > 0 && bot.pendingAge == null) bot.pendingAge = 0;
    else if ((bot.pendingBuf || 0) === 0) bot.pendingAge = null;
    var inflight = bot.pendingBuf || 0;
    if (buf.used + inflight >= buf.maxUse) {
      if (inflight > 0) return { kind: "wait", reason: "buffer-inflight=" + inflight };
      return { kind: "stuck", reason: "buffer-4cap-no-match", cands: cands.slice(0, 5) };
    }

    // Prefer buffer clicks that uncover a current order (e.g. rabbit → last thermos).
    var bufCands = [];
    for (var bi = 0; bi < cands.length; bi++) {
      var c = cands[bi];
      if (c.match) continue;
      if (c.uncover > 0) {
        bufCands.push(c);
        continue;
      }
      var rankLimit =
        buf.used <= 0 ? 5 : buf.used === 1 ? 3 : buf.used === 2 ? 1 : 0;
      if (rankLimit >= 0 && c.rank <= rankLimit) bufCands.push(c);
    }
    if (!bufCands.length) {
      return { kind: "stuck", reason: "buffer-no-useful", cands: cands.slice(0, 5) };
    }
    bufCands.sort(function (a, b) {
      return b.score - a.score;
    });
    var bestBuf = bufCands[0];
    return {
      kind: "buffer",
      cand: bestBuf,
      reason: "buffer uncover=" + bestBuf.uncover + " rank=" + bestBuf.rank + " sib=" + bestBuf.sib
    };
  }

  function snap(bot) {
    var gl = getGL();
    if (!gl) return { ok: false, err: "no GameLayer", bot: botMeta(bot) };
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    return {
      ok: true,
      itemsLeft: (p3._tItems || []).length,
      orders: activeOrders(p1, bs),
      buffer: bufferInfo(p2),
      roundState: gl.round && gl.round.state,
      flying: !!(p3.existFly && p3.existFly()),
      bot: botMeta(bot)
    };
  }

  function botMeta(bot) {
    return {
      running: !!bot.running,
      status: bot.status,
      steps: bot.steps,
      stuckStreak: bot.stuckStreak,
      last: bot.last,
      logs: bot.logs.slice(-25)
    };
  }

  try {
    if (G.__fkszwForceNew && G.__fkszwOnlineBot) {
      try {
        if (G.__fkszwOnlineBot.timer) clearInterval(G.__fkszwOnlineBot.timer);
      } catch (e0) {}
      G.__fkszwOnlineBot = null;
    }
  } catch (e1) {}

  var bot = G.__fkszwOnlineBot;
  if (!bot) {
    bot = {
      running: false,
      status: "idle",
      steps: 0,
      stuckStreak: 0,
      last: null,
      logs: [],
      timer: null,
      intervalMs: 480,
      pendingBuf: 0,
      lastBufUsed: null,
      pendingAge: null
    };
    G.__fkszwOnlineBot = bot;
  }

  bot.snapshot = function () {
    bot.hostSeen = Date.now(); // host-alive beacon for the watchdog
    return snap(bot);
  };

  bot.stop = function () {
    bot.running = false;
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
      // Win popup flips round.state too — board empty means CLEARED.
      var leftN = p3 && p3._tItems ? p3._tItems.length : -1;
      if (leftN === 0) {
        bot.status = "cleared";
        bot.running = false;
        bot.logs.push("cleared round=" + gl.round.state);
        return;
      }
      bot.status = "round-ended:" + gl.round.state;
      bot.running = false;
      return;
    }
    if (!p3 || !p3.bCanTouch) {
      var nClosed = closePopups();
      if (nClosed > 0) {
        bot.logs.push("closed popup x" + nClosed);
        bot.status = "popup-closed";
        return;
      }
      bot.status = "cannot-touch";
      return;
    }
    if ((p3.existFly && p3.existFly()) || (p1.existOrderTransition && p1.existOrderTransition()) || (p2.existFly && p2.existFly())) {
      bot.status = "waiting-fly";
      return;
    }
    if (p2.checkPendingFly && p2.checkPendingFly()) {
      bot.status = "waiting-buffer-refill";
      return;
    }
    if (!(p3._tItems && p3._tItems.length)) {
      bot.status = "cleared";
      bot.running = false;
      bot.logs.push("cleared");
      return;
    }

    var choice = pickMove(gl);
    if (choice.kind === "wait") {
      // in-flight buffer clicks may seal the ceiling — do NOT click, do not
      // count as stuck; give the flights time to land.
      bot.status = "waiting-buffer-land";
      return;
    }
    if (choice.kind === "stuck" || choice.kind === "none") {
      bot.stuckStreak++;
      bot.last = { ok: false, reason: choice.reason };
      bot.status = choice.reason;
      bot.logs.push("stuck " + choice.reason + " #" + bot.stuckStreak);
      // Not proof of impossible — human may still find a line; wait a bit then stop for host to unlock/search.
      if (bot.stuckStreak >= 6) {
        bot.running = false;
        bot.status = "stuck-need-review";
      }
      return;
    }

    var it = choice.cand.it;
    var ok = false;
    try {
      ok = !!p3.checkFly(it);
    } catch (e) {
      bot.status = "click-error";
      bot.last = { err: String(e.message || e) };
      bot.running = false;
      return;
    }
    bot.last = {
      ok: ok,
      kind: choice.kind,
      reason: choice.reason,
      id: choice.cand.id,
      type: choice.cand.type,
      name: choice.cand.name,
      sib: choice.cand.sib,
      uncover: choice.cand.uncover
    };
    if (ok) {
      // Buffer slot only lands after the fly animation — reserve it NOW so a
      // next-tick click cannot double-book into the fatal slot (lv42 7/7 race).
      if (choice.kind === "buffer") bot.pendingBuf = (bot.pendingBuf || 0) + 1;
      bot.steps++;
      bot.stuckStreak = 0;
      bot.status = "clicked";
      bot.logs.push("ok #" + bot.steps + " " + choice.kind + " " + choice.cand.name + " sib=" + choice.cand.sib + " uncover=" + choice.cand.uncover);
    } else {
      bot.stuckStreak++;
      bot.status = "click-rejected";
      bot.logs.push("reject " + choice.cand.id);
      if (bot.stuckStreak >= 8) {
        bot.running = false;
        bot.status = "stuck-reject";
      }
    }
    if (bot.logs.length > 200) bot.logs = bot.logs.slice(-150);
  };

  bot.start = function (opts) {
    opts = opts || {};
    if (opts.intervalMs) bot.intervalMs = opts.intervalMs;
    bot.running = true;
    bot.status = "running";
    bot.stuckStreak = 0;
    bot.hostSeen = Date.now();
    if (bot.timer) clearInterval(bot.timer);
    bot.timer = setInterval(function () {
      // Watchdog: host (oneclick poll) gone 15min → self-stop. Closing the
      // cmd window kills oneclick but not this in-VM interval.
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

  // default: install + start
  var autostart = true;
  try {
    if (typeof __fkszwOnlineAutostart !== "undefined") autostart = !!__fkszwOnlineAutostart;
  } catch (e) {}
  if (autostart) bot.start({ intervalMs: 480 });
  return JSON.stringify(snap(bot));
})();
