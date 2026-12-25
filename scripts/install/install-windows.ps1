<#
.SYNOPSIS
  Indefecator installer / updater / uninstaller for Windows (Chrome, Edge, Brave, Firefox).
.EXAMPLE
  irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1 | iex
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1))) -Browser firefox
  & ([scriptblock]::Create((irm https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-windows.ps1))) -Uninstall
#>
param(
  [ValidateSet("chrome", "firefox")]
  [string]$Browser = "chrome",
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$Repo = "momochisoundpost/indefecator"
$InstallDir = Join-Path $env:LOCALAPPDATA "Indefecator\$Browser"

if ($Uninstall) {
  if (Test-Path $InstallDir) {
    Remove-Item -Recurse -Force $InstallDir
    Write-Host "Removed Indefecator ($Browser) from $InstallDir" -ForegroundColor Yellow
  } else {
    Write-Host "Nothing to remove at $InstallDir"
  }
  Write-Host "Also remove the unpacked extension from chrome://extensions (or about:debugging) if loaded."
  exit 0
}

Write-Host "Fetching latest Indefecator release for $Browser..." -ForegroundColor Cyan
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "Indefecator-Installer" }
$asset = $release.assets | Where-Object { $_.name -like "indefecator-$Browser-*.zip" } | Select-Object -First 1

if (-not $asset) {
  throw "Could not find a $Browser ZIP asset in release $($release.tag_name)."
}

$tmpZip = Join-Path $env:TEMP $asset.name
Write-Host "Downloading $($asset.name) ($($release.tag_name))..." -ForegroundColor Cyan
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tmpZip

if (Test-Path $InstallDir) {
  Remove-Item -Recurse -Force $InstallDir
}
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Expand-Archive -Path $tmpZip -DestinationPath $InstallDir -Force
Remove-Item -Force $tmpZip

try { Set-Clipboard -Value $InstallDir } catch {}

Write-Host ""
Write-Host "Installed Indefecator $($release.tag_name) ($Browser) to:" -ForegroundColor Green
Write-Host "  $InstallDir"
Write-Host ""
if ($Browser -eq "chrome") {
  Write-Host "Next step (path copied to clipboard):"
  Write-Host "  1. Open chrome://extensions (or brave://extensions / edge://extensions)"
  Write-Host "  2. Enable 'Developer mode'"
  Write-Host "  3. Click 'Load unpacked' and paste: $InstallDir"
} else {
  Write-Host "Next step:"
  Write-Host "  1. Open about:debugging#/runtime/this-firefox"
  Write-Host "  2. Click 'Load Temporary Add-on...' and select:"
  Write-Host "     $(Join-Path $InstallDir 'manifest.json')"
}
