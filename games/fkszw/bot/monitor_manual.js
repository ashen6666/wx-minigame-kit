#!/usr/bin/env node
/**
 * monitor_manual.js — READ-ONLY watcher for manual play.
 * Polls game state via CDP (Runtime.evaluate, never Debugger.pause) every 5s
 * and prints a line when the state changes. Emits clear events:
 *   [watch] WIN popup lv=N     — level cleared, win screen shown
 *   [watch] NEXT level=N       — advanced to a new level
 *   [watch] LOSE popup lv=N    — failed round
 *   [watch] cleared lv=N       — board empty (items=0)
 * Usage: node games/fkszw/bot/monitor_manual.js
 */
'use strict';

const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');

const EXPR =
  '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({err:"noCC"});' +
  'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}' +
  'function fn(n,name,d){if(!n||d>14)return null;if((n.name||"")===name)return n;var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=fn(ch[j],name,d+1);if(r)return r;}return null;}' +
  'var sc=cc.director.getScene();var gl=f(sc,"GameLayer",0);' +
  'var win=fn(sc,"WinPopup",0);var winOn=!!(win&&win.activeInHierarchy!==false);' +
  'var lose=fn(sc,"LosePopup",0)||fn(sc,"FailPopup",0);var loseOn=!!(lose&&lose.activeInHierarchy!==false);' +
  'var level=gl&&gl.boardServices?gl.boardServices.level:null;' +
  'var items=gl&&gl.part3ItemMgr&&gl.part3ItemMgr._tItems?gl.part3ItemMgr._tItems.length:null;' +
  'var round=gl&&gl.round?gl.round.state:null;' +
  'var p2=gl&&gl.part2ItemMgr;var bufUsed=0,bufOpen=0,bufTypes=[];' +
  'if(p2&&p2._tItems){p2._tItems.forEach(function(b){if(!b||!b.bOpen)return;bufOpen++;if(b.nType>=0){bufUsed++;bufTypes.push(b.nType);}});}' +
  'var p1=gl&&gl.part1ItemMgr;var ordTypes=[];' +
  'if(p1&&p1._tItems){p1._tItems.forEach(function(o){if(o&&o.bOpen&&o.nType>=0){var l=(o.nTotalCount||0)-(o.nCurCount_1||0);if(l>0)ordTypes.push(o.nType+"x"+l);}});}' +
  'var home=f(sc,"HomeLayer",0);' +
  'return JSON.stringify({level:level,items:items,round:round,win:winOn,lose:loseOn,bufUsed:bufUsed,bufOpen:bufOpen,bufTypes:bufTypes,ordTypes:ordTypes,where:gl?"game":(home?"home":"?")});})()';

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function poll() {
  const r = spawnSync(process.execPath, [EVAL, EXPR], {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      EVAL_WAIT_MS: '12000',
      EVAL_FRAME_MS: '10000',
      EVAL_NO_PAUSE: '1' // NEVER pause the game while a human is playing
    })
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const lines = out.split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i][0] === '{') {
      try {
        return JSON.parse(lines[i]);
      } catch (e) {}
    }
  }
  return { err: 'no-data', raw: out.slice(0, 120) };
}

let lastKey = '';
let failStreak = 0;
console.log('[watch] monitoring (read-only, 5s poll) — play manually');
for (;;) {
  const d = poll();
  if (d.err) {
    failStreak++;
    if (failStreak === 1 || failStreak % 12 === 0) {
      console.log(`[watch] cdp-fail x${failStreak} ${d.raw || d.err}`);
    }
    sleep(5000);
    continue;
  }
  failStreak = 0;
  const key = `${d.level}|${d.items}|${d.round}|${d.win}|${d.lose}|${d.where}|${(d.bufTypes || []).join(',')}|${(d.ordTypes || []).join(',')}`;
  if (key !== lastKey) {
    lastKey = key;
    if (d.win) {
      console.log(`[watch] WIN popup lv=${d.level} items=${d.items} — 通关弹框`);
    } else if (d.lose) {
      console.log(`[watch] LOSE popup lv=${d.level} items=${d.items} — 失败弹框`);
    } else if (d.where === 'game' && d.items === 0) {
      console.log(`[watch] cleared lv=${d.level} items=0 round=${d.round}`);
    } else if (d.where === 'game') {
      const buf = (d.bufTypes || []).join(',');
      const ord = (d.ordTypes || []).join(' ');
      console.log(`[watch] lv=${d.level} items=${d.items} buf=${d.bufUsed}/${d.bufOpen}${buf ? ' [' + buf + ']' : ''} orders=${ord}`);
      // Deadlock warning: buffer at last usable slot AND no buffer item
      // matches an open order → buffer cannot be drained.
      if (d.bufUsed >= d.bufOpen - 1 && d.bufTypes && d.ordTypes) {
        const need = new Set(d.ordTypes.map((s) => String(s).split('x')[0]));
        if (!d.bufTypes.some((t) => need.has(String(t)))) {
          console.log(`[watch] !! DEADLOCK RISK buf=[${d.bufTypes.join(',')}] 与订单(${ord})无匹配 — 缓存排不空，别再点非订单物品`);
        }
      }
    } else {
      console.log(`[watch] where=${d.where} lv=${d.level} items=${d.items}`);
    }
  }
  sleep(3000);
}
