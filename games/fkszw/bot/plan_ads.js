'use strict';
/**
 * Shared ads metadata for solved plans (tutorial product bookkeeping).
 *
 * Player-perspective baseline is FIXED: every level starts 2 order slots +
 * 5 buffer slots (usable 4 — last open slot is fatal). A plan solved for
 * `orderSlots` orders + `bufferSlots` usable buffer therefore costs:
 *
 *   adsTotal = max(0, orderSlots − 2) + max(0, bufferSlots + 1 − 5)
 *
 * Independent of dump-time open slots (CDP execution only opens the delta;
 * the tutorial counts what a HUMAN must watch from level start).
 *
 * ensureAdsMeta(doc) mutates doc.unlock and returns it.
 */
const NATIVE_ORDERS = 2;
const NATIVE_BUFFER_OPEN = 5; // usable 4

function ensureAdsMeta(doc) {
  const cfg = doc.config || {};
  const u = (doc.unlock = doc.unlock || {});
  let needOrd = u.needOrderAds || 0;
  let needBuf = u.needBufferAds || 0;
  if (cfg.orderSlots != null) needOrd = Math.max(0, cfg.orderSlots - NATIVE_ORDERS);
  if (cfg.bufferSlots != null) needBuf = Math.max(0, cfg.bufferSlots + 1 - NATIVE_BUFFER_OPEN);
  u.needOrderAds = needOrd;
  u.needBufferAds = needBuf;
  u.adsTotal = needOrd + needBuf;
  u.label =
    u.adsTotal === 0
      ? '0 ads (native)'
      : u.adsTotal + ' ad(s): ' + needOrd + ' order + ' + needBuf + ' buffer';
  return u;
}

module.exports = { ensureAdsMeta, NATIVE_ORDERS, NATIVE_BUFFER_OPEN };
