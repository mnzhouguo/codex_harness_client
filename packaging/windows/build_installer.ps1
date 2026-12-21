#Requires -Version 5.1
<#
.SYNOPSIS
  调用 pc_client 的 npm run dist，生成 Windows NSIS 安装包。
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File packaging/windows/build_installer.ps1
#>
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$pc = Join-Path $root 'pc_client'
$distDir = Join-Path $root 'dist\windows'
$codexHarness = Join-Path $root '..\codex_harness\codex-rs'
if (-not (Test-Path $codexHarness)) {
  $codexHarness = 'D:\code\codex_harness\codex-rs'
}

function Resolve-CodexExe {
  $release = Join-Path $codexHarness 'target\release\codex.exe'
  $debug = Join-Path $codexHarness 'target\debug\codex.exe'
  if (Test-Path $release) { return (Resolve-Path $release).Path }
  if (Test-Path $debug) { return (Resolve-Path $debug).Path }
  return $null
}

Write-Host "==> 仓库根: $root"
$codexSrc = Resolve-CodexExe
if (-not $codexSrc) {
  throw "找不到自编译 codex.exe（请先在 $codexHarness 执行 cargo build）"
}
Write-Host "==> 使用 Codex: $codexSrc"

Push-Location $pc
try {
  & npm run dist
  if ($LASTEXITCODE -ne 0) { throw "npm run dist failed: $LASTEXITCODE" }
} finally {
  Pop-Location
}

$setup = Get-ChildItem $distDir -Filter '企业AI空间-Setup-*.exe' -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1
if (-not $setup) { throw "安装包未生成于 $distDir" }

Write-Host ''
Write-Host "安装包已生成: $($setup.FullName)"
Write-Host ("大小: {0:N1} MB" -f ($setup.Length / 1MB))
Write-Output $setup.FullName
