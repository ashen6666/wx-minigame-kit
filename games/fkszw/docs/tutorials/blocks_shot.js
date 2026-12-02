/*
 * blocks_shot.js — headless 渲染 blocks_*.html 并截成 PNG（不依赖 IDE 浏览器）
 * 用法: node blocks_shot.js [html文件] [输出png] [宽] [高]
 */
const path = require('path');
const fs = require('fs');
const CDP = require(path.resolve(__dirname, '..', '..', '..', 'node_modules', 'chrome-remote-interface'));

(async () => {
  const html = process.argv[2] || path.join(__dirname, 'blocks_105.html');
  const out = process.argv[3] || path.join(__dirname, 'blocks_105.png');
  const W = +(process.argv[4] || 1404), H = +(process.argv[5] || 1360);
  const client = await CDP({ port: 9223 });
  const { Page, Runtime, Emulation } = client;
  await Page.enable();
  await Emulation.setDeviceMetricsOverride({ width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await Page.navigate({ url: 'file:///' + html.replace(/\\/g, '/') });
  await Page.loadEventFired();
  await Runtime.evaluate({ expression: 'new Promise(r=>setTimeout(r,300))', awaitPromise: true });
  const { data } = await Page.captureScreenshot({ format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  await client.close();
  console.log('shot ->', out, W + 'x' + H);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
