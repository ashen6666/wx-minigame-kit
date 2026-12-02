#!/usr/bin/env node
/**
 * Thin wrapper → packages/cdp/eval_cdp.js (shared CDP helper).
 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');

const target = path.resolve(__dirname, '..', '..', '..', 'packages', 'cdp', 'eval_cdp.js');
const r = spawnSync(process.execPath, [target, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env
});
process.exit(r.status === null ? 1 : r.status);
