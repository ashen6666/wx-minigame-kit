#!/usr/bin/env node
/**
 * ad_skip.js — 手动跳广告开槽（走客户端自身 partMgr.unlock()，只看逻辑不看广告）。
 *
 * 用途：游戏已在某一关（round=1）时，把「订单池 / 暂存池」开到指定格数。
 * unlock() 是客户端广告奖励回调里调用的同一个函数——我们跳过广告，不跳游戏逻辑，
 * 与 oneclick 实机开槽完全等价，可安全用于直播盘面。
 *
 *   node bot/ad_skip.js                 :: 全开（订单→3，缓存→7）
 *   node bot/ad_skip.js --order 3       :: 只把订单池开到 3，缓存不动
 *   node bot/ad_skip.js --buffer 6      :: 只把缓存池开到 6（原生是 5，+1）
 *   node bot/ad_skip.js --order 3 --buffer 7
 *   node bot/ad_skip.js --show          :: 只查当前开槽数，不改
 *
 * 前置：微信小游戏调试端口在跑（默认 ws://127.0.0.1:62000，可用 CDP_WS 覆盖），
 * 且当前处于关卡内（不在关卡会报 not-in-level）。
 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { order: null, buffer: null, show: false };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--order' || a[i] === '--ord' || a[i] === '-o') o.order = parseInt(a[++i], 10);
    else if (a[i] === '--buffer' || a[i] === '--buf' || a[i] === '-b') o.buffer = parseInt(a[++i], 10);
    else if (a[i] === '--show') o.show = true;
  }
  // no explicit target and not --show ⇒ full open (back-compat with unlock_slots.js)
  if (!o.show && o.order == null && o.buffer == null) {
    o.order = 3;
    o.buffer = 7;
  }
  return o;
}

// Runs INSIDE the appservice: reports orderOpen/bufferOpen, and if targets are
// given, calls part1/part2ItemMgr.unlock() until the open count reaches target.
function buildExpr(orderTarget, bufferTarget) {
  return (
    '(function(){' +
    'var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({ok:false,err:"noCC"});' +
    'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}' +
    'var gl=f(cc.director.getScene(),"GameLayer",0);if(!gl)return JSON.stringify({ok:false,err:"not-in-level"});' +
    'function oc(m){var n=0;(m&&m._tItems||[]).forEach(function(x){if(x&&x.bOpen)n++});return n;}' +
    'var p1=gl.part1ItemMgr,p2=gl.part2ItemMgr;' +
    'var o0=oc(p1),b0=oc(p2);' +
    'var OT=' + (orderTarget == null ? 'o0' : orderTarget) + ',BT=' + (bufferTarget == null ? 'b0' : bufferTarget) + ';' +
    'var didO=0,didB=0;' +
    'for(var i=0;i<8&&oc(p2)<BT;i++){try{p2.unlock();didB++}catch(e){break}}' +
    'for(var k=0;k<4&&oc(p1)<OT;k++){try{p1.unlock();didO++}catch(e){break}}' +
    'return JSON.stringify({ok:true,orderOpenBefore:o0,orderOpenAfter:oc(p1),orderUnlocks:didO,bufferOpenBefore:b0,bufferOpenAfter:oc(p2),bufferUnlocks:didB,round:gl.round&&gl.round.state});' +
    '})()'
  );
}

const o = parseArgs();
const expr = buildExpr(o.show ? null : o.order, o.show ? null : o.buffer);
const r = spawnSync(process.execPath, [EVAL, expr], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
const out = ((r.stdout || '') + (r.stderr || '')).trim();
let data = null;
for (const line of out.split(/\r?\n/)) {
  const s = line.trim();
  if (s[0] === '{') {
    try {
      data = JSON.parse(s);
    } catch (e) {}
  }
}
if (!data) {
  console.error('[ad_skip] CDP 无响应，请确认小游戏调试端口在跑：\n' + (out || r.error || 'no output'));
  process.exit(1);
}
if (!data.ok) {
  console.error('[ad_skip] 失败: ' + data.err);
  process.exit(2);
}
if (o.show) {
  console.log(`[ad_skip] 当前  订单池 ${data.orderOpenBefore}/3   缓存池 ${data.bufferOpenBefore}/7   round=${data.round}（未改动）`);
} else {
  console.log(
    `[ad_skip] 订单池 ${data.orderOpenBefore}→${data.orderOpenAfter} (unlock×${data.orderUnlocks})  ` +
      `缓存池 ${data.bufferOpenBefore}→${data.bufferOpenAfter} (unlock×${data.bufferUnlocks})  已跳广告`
  );
}
process.exit(0);
