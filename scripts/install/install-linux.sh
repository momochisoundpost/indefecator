#!/usr/bin/env bash
# Indefecator installer / updater / uninstaller for Linux (Chromium & Firefox)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash -s -- --browser firefox
#   curl -fsSL https://raw.githubusercontent.com/momochisoundpost/indefecator/main/scripts/install/install-linux.sh | bash -s -- --uninstall
set -euo pipefail

REPO="momochisoundpost/indefecator"
BROWSER="chrome"
UNINSTALL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --browser) BROWSER="${2:-chrome}"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

if [[ "$BROWSER" != "chrome" && "$BROWSER" != "firefox" ]]; then
  echo "Invalid --browser value: $BROWSER (use chrome or firefox)" >&2
  exit 1
fi

INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/indefecator/$BROWSER"

if [[ "$UNINSTALL" -eq 1 ]]; then
  rm -rf "$INSTALL_DIR"
  echo "Removed Indefecator ($BROWSER) from $INSTALL_DIR"
  exit 0
fi

command -v curl >/dev/null || { echo "curl is required" >&2; exit 1; }
command -v unzip >/dev/null || { echo "unzip is required" >&2; exit 1; }

echo "Fetching latest Indefecator release for $BROWSER..."
API_JSON="$(curl -fsSL -H "User-Agent: Indefecator-Installer" "https://api.github.com/repos/$REPO/releases/latest")"
DL_URL="$(printf '%s' "$API_JSON" | grep -oE "https://[^\"]*/indefecator-${BROWSER}-[^\"]*\.zip" | head -n1)"

if [[ -z "$DL_URL" ]]; then
  echo "Could not locate $BROWSER ZIP in latest GitHub release." >&2
  exit 1
fi

TMP_ZIP="$(mktemp /tmp/indefecator-XXXXXX.zip)"
trap 'rm -f "$TMP_ZIP"' EXIT

echo "Downloading $DL_URL..."
curl -fsSL "$DL_URL" -o "$TMP_ZIP"

rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"
unzip -qo "$TMP_ZIP" -d "$INSTALL_DIR"

echo ""
echo "Installed Indefecator ($BROWSER) to:"
echo "  $INSTALL_DIR"
echo ""
if [[ "$BROWSER" == "chrome" ]]; then
  echo "Next step:"
  echo "  1. Open chrome://extensions (or brave://extensions / chromium://extensions)"
  echo "  2. Enable 'Developer mode'"
  echo "  3. Click 'Load unpacked' and select: $INSTALL_DIR"
else
  echo "Next step:"
  echo "  1. Open about:debugging#/runtime/this-firefox"
  echo "  2. Click 'Load Temporary Add-on...' and select: $INSTALL_DIR/manifest.json"
fi
