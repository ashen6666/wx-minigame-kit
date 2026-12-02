/* Parse monitor_manual watch log: split into runs (reset when items jumps back to 190),
 * then compute buffer stats, park events (buf +1) and how long a parked type stayed,
 * plus whether parked types appear in upcoming orders within N clicks.
 * Usage: node analyze_manual.js <logfile> */
const fs = require("fs");
const file = process.argv[2];
if (!file) { console.log("usage: node analyze_manual.js <log>"); process.exit(1); }
const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

const recs = [];
for (const ln of lines) {
  const m = ln.match(/\[watch\] lv=30 items=(\d+) buf=(\d+)\/(\d+)(?: \[([0-9,]+)\])? orders=(.*)/);
  if (m) {
    recs.push({
      items: +m[1],
      used: +m[2],
      cap: +m[3],
      buf: m[4] ? m[4].split(",").map(Number) : [],
      orders: m[5].trim().split(" ").filter(Boolean).map((s) => {
        const p = s.split("x"); return { type: +p[0], left: +p[1] };
      })
    });
    continue;
  }
  const lose = ln.match(/LOSE popup lv=30 items=(\d+)/);
  if (lose) recs.push({ items: +lose[1], lose: true });
  const win = ln.match(/cleared lv=30 items=0/);
  if (win) recs.push({ items: 0, win: true });
}

// split into runs: new run starts when items >= 185 and buf=0
const runs = [];
let cur = null;
for (const r of recs) {
  if (r.items >= 185 && (r.buf || []).length === 0) {
    cur = { rows: [r] };
    runs.push(cur);
    continue;
  }
  if (cur) cur.rows.push(r);
}

for (let i = 0; i < runs.length; i++) {
  const rows = runs[i].rows.filter((x) => !x.lose && !x.win);
  const last = runs[i].rows[runs[i].rows.length - 1];
  const outcome = last.win ? "WIN" : last.lose ? "LOSE@" + last.items : "END@" + (rows.length ? rows[rows.length - 1].items : "?");
  let maxUsed = 0, sumUsed = 0, parks = 0, frees = 0;
  let riskRows = 0, full6 = 0;
  // track each parked item: when count of type increases vs previous row -> park
  let prev = null;
  const parkAge = {}; // type -> clickDelta since parked (approx by items decrease)
  for (const r of rows) {
    maxUsed = Math.max(maxUsed, r.used);
    sumUsed += r.used;
    if (prev) {
      const before = countMap(prev.buf), after = countMap(r.buf);
      for (const t of Object.keys(after)) {
        if ((after[t] || 0) > (before[t] || 0)) {
          parks++;
          parkAge[t] = r.items;
        }
      }
      for (const t of Object.keys(before)) {
        if ((after[t] || 0) < (before[t] || 0)) frees++;
      }
    }
    if (r.cap >= 7 && r.used >= 6) full6++;
    prev = r;
  }
  const n = rows.length || 1;
  // endgame check: buffer usage in last 30 records before win/lose
  const tail = rows.slice(-30);
  const tailMax = tail.reduce((a, r) => Math.max(a, r.used), 0);
  console.log(`run#${i + 1} ${outcome}  samples=${rows.length} maxBuf=${maxUsed} avgBuf=${(sumUsed / n).toFixed(2)} parks=${parks} frees=${frees} full6rows=${full6} tail30maxBuf=${tailMax}`);
}

function countMap(arr) {
  const m = {};
  for (const t of arr) m[t] = (m[t] || 0) + 1;
  return m;
}
