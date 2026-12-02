const WebSocket = require('F:/code/wx-minigame-kit/node_modules/ws');
const ws = new WebSocket('ws://127.0.0.1:62000');
let id = 0;
const pend = {};
function send(method, params) {
  return new Promise((res, rej) => {
    const i = ++id;
    pend[i] = { res, rej };
    ws.send(JSON.stringify({ id: i, method, params: params || {} }));
    setTimeout(() => { if (pend[i]) { delete pend[i]; rej(new Error('timeout ' + method)); } }, 6000);
  });
}
ws.on('message', (m) => {
  try {
    const j = JSON.parse(m);
    if (j.id && pend[j.id]) { pend[j.id].res(j); delete pend[j.id]; }
  } catch (e) {}
});
ws.on('open', async () => {
  try {
    await send('Runtime.enable');
    const expr = 'JSON.stringify({cc:!!(document.gameContext&&document.gameContext.cc),scene:(function(){try{return document.gameContext.cc.director.globals.scene?document.gameContext.cc.director.globals.scene.name:null}catch(e){return null}})()})';
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log('ALIVE:', r.result && r.result.value);
  } catch (e) {
    console.log('DEAD/ERR:', e.message);
  }
  ws.close();
  process.exit(0);
});
ws.on('error', (e) => { console.log('WS ERR', e.message); process.exit(1); });
