// probe: does the WMPF CDP endpoint support Page.* (screenshot)?
const WS_URL = process.env.CDP_WS || 'ws://127.0.0.1:62000';
const ws = new WebSocket(WS_URL);
let seq = 0;
function send(id, method, params) {
  ws.send(JSON.stringify({ id, method, params: params || {} }));
}
const waiters = new Map();
ws.onmessage = (ev) => {
  let m;
  try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.id != null) {
    const w = waiters.get(m.id);
    if (w) { waiters.delete(m.id); w(m); }
  } else if (m.method) {
    console.log('event:', m.method, JSON.stringify(m.params).slice(0, 120));
  }
};
function call(method, params, ms) {
  return new Promise((res) => {
    const id = ++seq;
    const t = setTimeout(() => { waiters.delete(id); res({ timeout: true }); }, ms || 8000);
    waiters.set(id, (m) => { clearTimeout(t); res(m); });
    send(id, method, params);
  });
}
ws.onopen = async () => {
  console.log('--- capabilities probe ---');
  for (const m of ['Runtime.enable', 'Page.enable', 'DOM.enable', 'Emulation.enable', 'Overlay.enable', 'Log.enable']) {
    const r = await call(m, {}, 5000);
    console.log(m, '=>', r.error ? 'ERR ' + r.error.message : 'OK');
  }
  const sc = await call('Page.captureScreenshot', { format: 'png' }, 10000);
  if (sc.result && sc.result.data) {
    console.log('Page.captureScreenshot => OK, bytes b64:', sc.result.data.length);
    require('fs').writeFileSync(__dirname + '/page_shot_probe.png.b64', sc.result.data);
  } else {
    console.log('Page.captureScreenshot =>', sc.error ? sc.error.message : JSON.stringify(sc).slice(0, 200), sc.timeout ? '(timeout)' : '');
  }
  ws.close();
  process.exit(0);
};
ws.onerror = (e) => { console.log('ws error', e.message || e); process.exit(1); };
