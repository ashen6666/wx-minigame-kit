/* beam_race.js — parallel beam restarts. Spawns N workers on the same board
 * with different --seed values; the first worker to solve wins and the rest
 * are killed. Random-noise paths are seed-sensitive (see SKILL lv38), so
 * parallel seeds ≈ independent lottery tickets: near-linear speedup on wall
 * depth. Usage:
 *   node beam_race.js board.json [--workers 6] [--beam 5000] [--sec 1800] [any beam_solve flag]
 * Output: --out plan.json (default <board>.race.json) written by the winner.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const argv = process.argv.slice(2);
const board = argv.find((x) => !x.startsWith('--'));
if (!board) {
  console.log('usage: node beam_race.js board.json [--workers N] [--beam K] [--sec S] ...');
  process.exit(1);
}
function flag(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? (isNaN(+argv[i + 1]) ? argv[i + 1] : +argv[i + 1]) : dflt;
}
const WORKERS = flag('workers', Math.max(2, Math.min(8, require('os').cpus().length - 2)));
// Workers spawn with cwd=games/fkszw — resolve caller-relative paths NOW,
// against the CALLER's cwd, or they double-anchor (games/fkszw/games/fkszw/…).
const OUT = path.resolve(flag('out', board.replace(/\.json$/i, '') + '.race.json'));
const BOARD = path.resolve(board);
const HERE = __dirname;

// pass-through flags (minus the race-only ones)
const SKIP = new Set(['--workers', '--out']);
const pass = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === board) continue;
  if (SKIP.has(a)) { i++; continue; }
  pass.push(a);
}

const baseSeed = flag('seed', 0) || ((Date.now() ^ 0x9e3779b9) >>> 0);
console.log(`[race] ${WORKERS} workers × (${pass.join(' ')}) seed-base=${baseSeed} -> ${OUT}`);

const kids = [];
let winner = null;
let finished = 0;
const t0 = Date.now();

function killAll() {
  for (const k of kids) {
    try { k.proc.kill(); } catch (e) {}
    if (k !== winner && k.tmpOut) { try { fs.unlinkSync(k.tmpOut); } catch (e) {} }
  }
}

function tag(w, line) {
  const txt = line.trim();
  if (!txt) return;
  // strip each worker's own [beam] banner noise; keep progress + verdicts
  console.log(`[w${w}] ${txt}`);
}

for (let w = 0; w < WORKERS; w++) {
  const seed = (baseSeed + w * 2654435761) >>> 0;
  const tmpOut = OUT + '.w' + w;
  // strip any caller --out/--residual-out: each worker writes its own temps;
  // ALL residuals survive (phase-2 bait for exact DFS / second beam pass)
  const passW = [];
  for (let i = 0; i < pass.length; i++) {
    if (pass[i] === '--out' || pass[i] === '--residual-out') { i++; continue; }
    passW.push(pass[i]);
  }
  const args = [
    path.join(HERE, 'beam_solve.js'), BOARD, '--seed', String(seed),
    '--out', tmpOut, '--residual-out', tmpOut + '.residual.json', ...passW
  ];
  const proc = spawn(process.execPath, args, { cwd: path.resolve(HERE, '..') });
  const kid = { proc, seed, tmpOut };
  kids.push(kid);
  let buf = '';
  proc.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      tag(w, line);
    }
  });
  proc.stderr.on('data', (d) => tag(w, '[err] ' + d.toString().slice(0, 300)));
  proc.on('exit', (code) => {
    finished++;
    if (code === 0 && !winner) {
      winner = kid;
      try { fs.copyFileSync(kid.tmpOut, OUT); } catch (e) {}
      console.log(`[race] WIN by worker ${w} (seed=${seed}) in ${((Date.now() - t0) / 1000).toFixed(0)}s -> ${OUT}`);
      killAll();
      // Exit IMMEDIATELY. Without this the parent idles until the watchdog
      // (sec+60) — a caller blocked on spawnSync (oneclick) would wait ~26min
      // after a 74s win.
      process.exit(0);
    }
    if (finished === WORKERS && !winner) {
      console.log(`[race] all ${WORKERS} workers exhausted — no solution`);
      process.exit(2);
    }
  });
}

// watchdog: never outlive the per-worker budget by more than 60s
const sec = flag('sec', 60);
setTimeout(() => {
  console.log('[race] watchdog — killing stragglers');
  killAll();
  process.exit(winner ? 0 : 2);
}, (sec + 60) * 1000);

process.on('SIGINT', () => { killAll(); process.exit(130); });
