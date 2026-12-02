# Apply overlays/WMPFDebugger onto vendor/WMPFDebugger (logger MINIAPP_PROXY_LOG patch).
$ErrorActionPreference = 'Stop'
$kitRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$overlay = Join-Path $kitRoot 'overlays\WMPFDebugger'
$vendor = Join-Path $kitRoot 'vendor\WMPFDebugger'

if (-not (Test-Path $vendor)) {
  throw "vendor/WMPFDebugger missing. Run scripts\setup.cmd first."
}
if (-not (Test-Path (Join-Path $overlay 'src\logger.ts'))) {
  throw "overlay logger.ts missing: $overlay\src\logger.ts"
}

$dest = Join-Path $vendor 'src\logger.ts'
Copy-Item (Join-Path $overlay 'src\logger.ts') $dest -Force
Write-Host "[ok] applied overlay logger.ts -> $dest"
if (Test-Path (Join-Path $overlay 'NOTICE.txt')) {
  Copy-Item (Join-Path $overlay 'NOTICE.txt') (Join-Path $vendor 'OVERLAY-NOTICE.txt') -Force
}
