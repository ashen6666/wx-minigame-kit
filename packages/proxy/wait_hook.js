#!/usr/bin/env node
/**
 * Wait until WMPFDebugger proxy log shows frida hook ready (and optionally miniapp connected).
 *
 *   node wait_hook.js [--log path] [--sec 90] [--miniapp]
 *
 * Default log: packages/proxy/logs/proxy-manual.log
 */
'use strict';

const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
function opt(name, def) {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (v === undefined || v.startsWith('--')) ? true : v;
}

const NEED_MINIAPP = argv.includes('--miniapp');
const SEC = parseInt(opt('sec', '90'), 10) || 90;
const LOG = opt('log', path.join(__dirname, 'logs', 'proxy-manual.log'));

const HOOK_RE = /\[frida\] script loaded.*?pid:\s*(\d+)/i;
const MINIAPP_RE = /\[miniapp\] miniapp client connected/i;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const deadline = Date.now() + SEC * 1000;
  let hookPid = null;
  let miniapp = false;

  while (Date.now() < deadline) {
    if (fs.existsSync(LOG)) {
      const txt = fs.readFileSync(LOG, 'utf8');
      const m = txt.match(HOOK_RE);
      if (m) hookPid = m[1];
      if (MINIAPP_RE.test(txt)) miniapp = true;
      if (hookPid && (!NEED_MINIAPP || miniapp)) {
        console.log(JSON.stringify({ ok: true, hookPid, miniapp, log: LOG }));
        process.exit(0);
      }
    }
    await sleep(1000);
  }

  console.error(JSON.stringify({
    ok: false,
    hookPid,
    miniapp,
    log: LOG,
    error: NEED_MINIAPP
      ? 'timeout waiting for hook and/or miniapp connect'
      : 'timeout waiting for frida script loaded'
  }));
  process.exit(1);
}

main();
