/**
 * full_capture.js — 从 GPU 内存截取"整局真机原画"（无需左右拖动）
 *
 * 原理：屏幕外的物品没有被光栅化，内存里没有现成全景。因此
 *   1) 临时禁用 ndPart3 的 cc.Mask（滚动裁剪）
 *   2) 把唯一正交相机移到盘面 bbox 中心并拉大 orthoHeight（zoom out）
 *   3) 等一帧渲染 → CDP Page.captureScreenshot 拿到整局画面
 *   4) 还原相机参数 + 强制恢复 Mask（防中途异常留在坏状态）
 *
 * 用法: node full_capture.js [out.png]
 * 输出分辨率 = 画布 561x996：可见世界宽 ~1400 时物品约为原始的 0.4 倍（远景略糊）。
 */
const { execFileSync } = require('child_process');
const path = require('path');

const BOT = __dirname;
const OUT = process.argv[2] || path.join(BOT, 'logs', 'full_board.png');
const step = (f) => execFileSync('node', [path.join(BOT, '..', '..', '..', 'packages', 'cdp', 'eval_cdp.js'), '--file', path.join(BOT, f)], { encoding: 'utf8', timeout: 30000 });

let ok = false;
try {
  const z = step('_zoomout.js');
  console.log('[zoom]', z.trim().slice(0, 200));
  ok = true;
  execFileSync('node', [path.join(BOT, 'grab_screen.js'), OUT], { encoding: 'utf8', timeout: 30000 });
  console.log('[shot]', OUT);
} finally {
  try { step('_camrestore.js'); } catch (e) { console.error('[restore warn]', String(e).slice(0, 120)); }
  try { step('_checkmask.js'); } catch (e) { console.error('[mask warn]', String(e).slice(0, 120)); }
  console.log('[restore] camera + mask done');
}
if (!ok) process.exit(1);
