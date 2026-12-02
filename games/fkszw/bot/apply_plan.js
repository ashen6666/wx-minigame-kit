#!/usr/bin/env node
/**
 * Install plan bot (held) and setPlan from a plan.json, optionally --start.
 *
 *   node apply_plan.js plan.json
 *   node apply_plan.js plan.json --start
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');
const INJECT = path.join(__dirname, 'inject_plan.js');

const planFile = process.argv[2];
const doStart = process.argv.includes('--start');
if (!planFile) {
  console.error('usage: node apply_plan.js plan.json [--start]');
  process.exit(1);
}

const planDoc = JSON.parse(fs.readFileSync(planFile, 'utf8'));

function evalFile(file) {
  const r = spawnSync(process.execPath, [EVAL, '--file', file], {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, { EVAL_WAIT_MS: '25000' })
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  return { status: r.status, out };
}

const wipe = path.join(__dirname, '_wipe_tmp.js');
fs.writeFileSync(
  wipe,
  '(function(){var G=document.gameContext;G.__fkszwForceNew=true;if(G.__fkszwPlanBot&&G.__fkszwPlanBot.timer)try{clearInterval(G.__fkszwPlanBot.timer)}catch(e){}G.__fkszwPlanBot=null;return JSON.stringify({ok:true});})()'
);
evalFile(wipe);
try {
  fs.unlinkSync(wipe);
} catch (e) {}

const inj = evalFile(INJECT);
console.log(inj.out.split(/\r?\n/).pop());
if (inj.status) process.exit(inj.status);

const tmp = path.join(__dirname, '_set_plan_tmp.js');
const body =
  '(function(){\n' +
  '  var bot = document.gameContext.__fkszwPlanBot;\n' +
  '  if (!bot) return JSON.stringify({ ok:false, err:"no plan bot" });\n' +
  '  var payload = ' +
  JSON.stringify({
    plan: planDoc.plan || [],
    meta: { steps: planDoc.steps, unlock: planDoc.unlock || null, config: planDoc.config || null }
  }) +
  ';\n' +
  '  var r = bot.setPlan(payload.plan, payload.meta);\n' +
  (doStart ? '  r = bot.start();\n' : '') +
  '  return JSON.stringify(r);\n' +
  '})()\n';
fs.writeFileSync(tmp, body);
const set = evalFile(tmp);
try {
  fs.unlinkSync(tmp);
} catch (e) {}
console.log(set.out.split(/\r?\n/).pop());
process.exit(set.status || 0);
