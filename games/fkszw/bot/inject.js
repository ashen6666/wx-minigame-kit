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
      out.push({
        type: o.nType,
        name: typeName(bs, o.nType),
        cur: o.nCurCount_1 || 0,
        need: o.nTotalCount || 0
      });
    });
    return out;
  }

  function bufferState(p2) {
    var slots = [];
    var free = 0;
    var used = 0;
    (p2._tItems || []).forEach(function (b, idx) {
      if (!b || !b.bOpen) {
        slots.push({ idx: idx, open: false, type: -1, id: "" });
        return;
      }
      var id = b.strID || "";
      var typ = typeof b.nType === "number" ? b.nType : -1;
      var empty = !id && typ < 0;
      if (empty) free++;
      else used++;
      slots.push({ idx: idx, open: true, type: typ, id: id, empty: empty });
    });
    return { free: free, used: used, slots: slots };
  }

  function orderQueue(p1, bs) {
    return (p1._tData || []).map(function (d, idx) {
      return { idx: idx, type: d.type, count: d.count, name: typeName(bs, d.type) };
    });
  }

  function upcomingRank(queue, curIndex, type) {
    for (var i = curIndex; i < queue.length; i++) {
      if (queue[i].type === type) return i;
    }
    return 9999;
  }

  function snapshot(bot) {
    var gl = getGL();
    if (!gl) return { ok: false, err: "no GameLayer" };
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var orders = activeOrders(p1, bs);
    var orderSet = {};
    orders.forEach(function (o) {
      orderSet[o.type] = true;
    });
    var buf = bufferState(p2);
    var items = [];
    var covered = 0;
    var uncovered = 0;
    (p3._tItems || []).forEach(function (it) {
      if (!it) return;
      var c = isCovered(p3, it);
      if (c) covered++;
      else uncovered++;
      items.push({
        id: it.strID,
        type: it.nType,
        name: typeName(bs, it.nType),
        covered: c,
        match: !!orderSet[it.nType],
        state: it.eState,
        sib: it.getSiblingIndex ? it.getSiblingIndex() : -1
      });
    });
    return {
      ok: true,
      level: bs && bs.level,
      roundState: gl.round && gl.round.state,
      itemsLeft: (p3._tItems || []).length,
      covered: covered,
      uncovered: uncovered,
      orders: orders,
      orderIndex: p1._nCurOrderIndex,
      queue: orderQueue(p1, bs),
      buffer: buf,
      flying: !!(p3.existFly && p3.existFly()) || !!(p1.existOrderTransition && p1.existOrderTransition()) || !!(p2.existFly && p2.existFly()),
      pendingBufFly: !!(p2.checkPendingFly && p2.checkPendingFly()),
      win: !!(p1.checkGameWin && p1.checkGameWin()),
      bot: {
        running: !!bot.running,
        steps: bot.steps,
        last: bot.last,
        status: bot.status,
        logs: bot.logs.slice(-30)
      }
    };
  }

  function pick(gl) {
    var p1 = gl.part1ItemMgr;
    var p2 = gl.part2ItemMgr;
    var p3 = gl.part3ItemMgr;
    var bs = gl.boardServices;
    var orders = activeOrders(p1, bs);
    var orderSet = {};
    var needLeft = {};
    orders.forEach(function (o) {
      orderSet[o.type] = true;
      needLeft[o.type] = Math.max(0, (o.need || 0) - (o.cur || 0));
    });
    var buf = bufferState(p2);
    var queue = orderQueue(p1, bs);
    var curIdx = p1._nCurOrderIndex || 0;

    // How many still-on-board pieces are required by current open orders?
    var currentNeedOnBoard = 0;
    (p3._tItems || []).forEach(function (it) {
      if (!it || it.eState) return;
      if (needLeft[it.nType] > 0) {
        currentNeedOnBoard++;
        needLeft[it.nType]--;
      }
    });

    var match = [];
    var other = [];
    (p3._tItems || []).forEach(function (it) {
      if (!it || it.eState) return;
      if (isCovered(p3, it)) return;
      var row = {
        it: it,
        id: it.strID,
        type: it.nType,
        name: typeName(bs, it.nType),
        sib: it.getSiblingIndex(),
        rank: upcomingRank(queue, curIdx, it.nType)
      };
      if (orderSet[it.nType]) match.push(row);
      else other.push(row);
    });

    match.sort(function (a, b) {
      return b.sib - a.sib;
    });
    if (match.length) {
      return { kind: "order", row: match[0], reason: "match-order" };
    }

    if (buf.free <= 0) {
      return { kind: "stuck", row: null, reason: "buffer-full-no-match" };
    }

    // Keep at least one free buffer slot while current orders still have pieces on board.
    // Otherwise greedy "buffer next order type" fills the tray and soft-locks.
    var reserve = currentNeedOnBoard > 0 ? 1 : 0;
    if (buf.free <= reserve) {
      return {
        kind: "stuck",
        row: null,
        reason: "reserve-buffer-for-current-orders"
      };
    }

    // Prefer buffering types that appear sooner in remaining orders; topmost first among same rank.
    other.sort(function (a, b) {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return b.sib - a.sib;
    });
    if (!other.length) {
      return { kind: "done", row: null, reason: "no-items" };
    }
    return { kind: "buffer", row: other[0], reason: "buffer-until-order-" + other[0].rank };
  }

  function step(bot) {
    var gl = getGL();
    if (!gl) {
      bot.status = "no-gamelayer";
      bot.running = false;
      return snapshot(bot);
    }
    var p3 = gl.part3ItemMgr;
    var roundState = gl.round && gl.round.state;
    if (roundState && roundState !== 1) {
      bot.status = "round-ended:" + roundState;
      bot.running = false;
      bot.logs.push("round state=" + roundState + " (not playing)");
      return snapshot(bot);
    }
    if (!p3 || !p3.bCanTouch) {
      bot.status = "cannot-touch";
      // failure popup / ad lock often clears touch; stop if buffer already full
      var bufNow = bufferState(gl.part2ItemMgr);
      if (bufNow.free <= 0) {
        bot.status = "stuck-cannot-touch";
        bot.running = false;
        bot.logs.push("cannot touch and buffer full");
      }
      return snapshot(bot);
    }
    if (
      (p3.existFly && p3.existFly()) ||
      (gl.part1ItemMgr.existOrderTransition && gl.part1ItemMgr.existOrderTransition()) ||
      (gl.part2ItemMgr.existFly && gl.part2ItemMgr.existFly())
    ) {
      bot.status = "waiting-fly";
      return snapshot(bot);
    }
    if (gl.part2ItemMgr.checkPendingFly && gl.part2ItemMgr.checkPendingFly()) {
      bot.status = "waiting-buffer-refill";
      return snapshot(bot);
    }

    if (!(p3._tItems && p3._tItems.length)) {
      bot.status = "cleared";
      bot.running = false;
      bot.logs.push("cleared all items");
      return snapshot(bot);
    }

    var choice = pick(gl);
    if (choice.kind === "stuck") {
      bot.status = "stuck";
      bot.running = false;
      bot.last = choice;
      bot.logs.push("stuck: buffer full and no matching uncovered item");
      return snapshot(bot);
    }
    if (choice.kind === "done") {
      bot.status = "cleared";
      bot.running = false;
      bot.logs.push("done");
      return snapshot(bot);
    }

    var it = choice.row.it;
    var ok = false;
    try {
      ok = !!p3.checkFly(it);
    } catch (e) {
      bot.status = "click-error";
      bot.last = { err: String(e.message || e), choice: { kind: choice.kind, id: choice.row.id, type: choice.row.type } };
      bot.logs.push("click error " + (e.message || e));
      return snapshot(bot);
    }

    bot.steps += 1;
    bot.last = {
      ok: ok,
      kind: choice.kind,
      reason: choice.reason,
      id: choice.row.id,
      type: choice.row.type,
      name: choice.row.name
    };
    bot.logs.push(
      (ok ? "ok" : "fail") +
        " #" +
        bot.steps +
        " " +
        choice.kind +
        " " +
        choice.row.name +
        "(" +
        choice.row.id +
        ")"
    );
    if (bot.logs.length > 200) bot.logs = bot.logs.slice(-150);
    bot.status = ok ? "clicked" : "click-rejected";
    if (!ok) {
      // avoid tight fail loop on same item
      bot.failStreak = (bot.failStreak || 0) + 1;
      if (bot.failStreak >= 8) {
        bot.running = false;
        bot.status = "stuck-click";
      }
    } else {
      bot.failStreak = 0;
    }
    return snapshot(bot);
  }

  var bot = G.__fkszwBot;
  if (!bot) {
    bot = {
      running: false,
      steps: 0,
      failStreak: 0,
      status: "idle",
      last: null,
      logs: [],
      timer: null,
      intervalMs: 450
    };
    G.__fkszwBot = bot;
  }

  bot.snapshot = function () {
    return snapshot(bot);
  };
  bot.step = function () {
    return step(bot);
  };
  bot.stop = function () {
    bot.running = false;
    bot.status = "stopped";
    if (bot.timer) {
      clearInterval(bot.timer);
      bot.timer = null;
    }
    return snapshot(bot);
  };
  bot.start = function (opts) {
    opts = opts || {};
    if (opts.intervalMs) bot.intervalMs = opts.intervalMs;
    bot.running = true;
    bot.status = "running";
    bot.failStreak = 0;
    if (bot.timer) clearInterval(bot.timer);
    bot.timer = setInterval(function () {
      if (!bot.running) {
        clearInterval(bot.timer);
        bot.timer = null;
        return;
      }
      try {
        step(bot);
      } catch (e) {
        bot.logs.push("tick err " + (e.message || e));
        bot.status = "tick-error";
        bot.running = false;
      }
    }, bot.intervalMs);
    return snapshot(bot);
  };

  // default action for eval: install + optional autostart
  var autostart = true;
  try {
    if (typeof __fkszwAutostart !== "undefined") autostart = !!__fkszwAutostart;
  } catch (e) {}
  if (autostart && !bot.running) bot.start({ intervalMs: 450 });
  return JSON.stringify(snapshot(bot));
})();
