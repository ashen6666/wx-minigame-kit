#!/usr/bin/env node
/*
 * grab_screen.js — capture the real game screen via CDP Page.captureScreenshot
 * Usage: node games/fkszw/bot/grab_screen.js [out.png]
 */
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || path.join(__dirname, 'logs', 'screen_' + Date.now() + '.png');
const WS_URL = process.env.CDP_WS || 'ws://127.0.0.1:62000';
const ws = new WebSocket(WS_URL);
let seq = 0;
const waiters = new Map();
ws.onmessage = (ev) => {
  let m;
  try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.id != null) {
    const w = waiters.get(m.id);
    if (w) { waiters.delete(m.id); w(m); }
  }
};
function call(method, params, ms) {
  return new Promise((res, rej) => {
    const id = ++seq;
    const t = setTimeout(() => { waiters.delete(id); rej(new Error('timeout ' + method)); }, ms || 15000);
    waiters.set(id, (m) => { clearTimeout(t); res(m); });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
ws.onopen = async () => {
  try {
    await call('Page.enable', {});
    const r = await call('Page.captureScreenshot', { format: 'png' }, 20000);
    if (!r.result || !r.result.data) throw new Error(JSON.stringify(r.error || r).slice(0, 300));
    fs.writeFileSync(OUT, Buffer.from(r.result.data, 'base64'));
    console.log('saved', OUT, fs.statSync(OUT).size, 'bytes');
  } catch (e) {
    console.error('FAIL', e.message);
    process.exitCode = 1;
  }
  try { ws.close(); } catch (e) {}
  setTimeout(() => process.exit(process.exitCode || 0), 100);
};
ws.onerror = (e) => { console.error('ws error', e.message || e); process.exit(1); };
