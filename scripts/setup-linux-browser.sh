#!/usr/bin/env bash
# Idempotent, root-free setup of headless Microsoft Edge for Playwright on Ubuntu/Debian servers.
#
# Installs (all under $HOME/.local, never touching system paths, no sudo, no desktop environment):
#   ~/.local/edge        Microsoft Edge extracted from the official .deb
#   ~/.local/edge-libs   shared libraries Edge needs that the server lacks (via `apt-get download`)
#   ~/.local/edge-fonts  DejaVu/Liberation fonts + fonts.conf (Chromium aborts without fonts)
#
# playwright.config.ts auto-detects these locations. Re-running only fetches what is still missing.
# Usage: bash scripts/setup-linux-browser.sh [--check]
set -euo pipefail

EDGE_DIR="$HOME/.local/edge"
LIBS_DIR="$HOME/.local/edge-libs"
FONTS_DIR="$HOME/.local/edge-fonts"
EDGE_BIN="$EDGE_DIR/opt/microsoft/msedge/msedge"
LIB_PATH="$LIBS_DIR/usr/lib/x86_64-linux-gnu"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

if [ "$(uname -s)" != "Linux" ] || [ "$(uname -m)" != "x86_64" ]; then
  echo "Only Linux x86_64 is supported by this script (current: $(uname -s) $(uname -m))." >&2
  exit 1
fi

missing_libs() {
  LD_LIBRARY_PATH="$LIB_PATH:${LD_LIBRARY_PATH:-}" ldd "$EDGE_BIN" 2>/dev/null | grep "not found" || true
}

fonts_ready() { [ -f "$FONTS_DIR/fonts.conf" ] && ls "$FONTS_DIR"/usr/share/fonts/*/*/*.ttf >/dev/null 2>&1; }

download_debs() { # <package...>: download and extract into $2 dir given as first arg
  local target="$1"; shift
  (cd "$WORK_DIR" && for pkg in "$@"; do
    apt-get download "$pkg" >/dev/null 2>&1 || echo "warn: could not download $pkg" >&2
  done)
  for deb in "$WORK_DIR"/*.deb; do [ -e "$deb" ] && dpkg -x "$deb" "$target"; done
  rm -f "$WORK_DIR"/*.deb
}

# 1. Edge ---------------------------------------------------------------------------------------
if [ ! -x "$EDGE_BIN" ]; then
  echo "Installing Microsoft Edge into $EDGE_DIR ..."
  REPO="https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable/"
  DEB_NAME="$(curl -fsS "$REPO" | grep -o 'microsoft-edge-stable_[0-9.]*-1_amd64.deb' | sort -uV | tail -1)"
  curl -fsSL -o "$WORK_DIR/edge.deb" "$REPO$DEB_NAME"
  mkdir -p "$EDGE_DIR" && dpkg -x "$WORK_DIR/edge.deb" "$EDGE_DIR"
else
  echo "Edge already installed: $("$EDGE_BIN" --version 2>/dev/null || echo "$EDGE_BIN")"
fi

# 2. Shared libraries (only when ldd reports unresolved ones) ------------------------------------
if [ -n "$(missing_libs)" ]; then
  echo "Installing missing shared libraries into $LIBS_DIR ..."
  mkdir -p "$LIBS_DIR"
  download_debs "$LIBS_DIR" \
    libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libasound2t64 libgbm1 libcairo2 \
    libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libxcomposite1 libxdamage1 libxfixes3 \
    libxrandr2 libatspi2.0-0t64 libxkbcommon0 libdrm2 libwayland-server0 libxshmfence1 \
    libpixman-1-0 libthai0 libdatrie1 libharfbuzz0b libfribidi0 libavahi-client3 libavahi-common3 \
    libfontconfig1 libxrender1 libxcb-render0 libxcb-shm0 libxi6 libxres1 libgraphite2-3
else
  echo "Shared libraries already satisfied."
fi

# 3. Fonts + fontconfig ---------------------------------------------------------------------------
if ! fonts_ready; then
  echo "Installing fonts into $FONTS_DIR ..."
  mkdir -p "$FONTS_DIR"
  download_debs "$FONTS_DIR" fonts-dejavu-core fonts-liberation
  cat > "$FONTS_DIR/fonts.conf" <<EOF
<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>$FONTS_DIR/usr/share/fonts</dir>
  <cachedir>$HOME/.cache/edge-fontconfig</cachedir>
</fontconfig>
EOF
else
  echo "Fonts already installed."
fi

# 4. Verify ---------------------------------------------------------------------------------------
REMAINING="$(missing_libs)"
if [ -n "$REMAINING" ]; then
  echo "Unresolved libraries remain:" >&2; echo "$REMAINING" >&2; exit 1
fi
echo "OK: $(LD_LIBRARY_PATH="$LIB_PATH" FONTCONFIG_FILE="$FONTS_DIR/fonts.conf" "$EDGE_BIN" --version)"
