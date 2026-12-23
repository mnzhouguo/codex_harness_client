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
