#!/usr/bin/env bash
# Renders scripts/og/card.html to public/og-image.png with headless Chrome.
# The card uses the site's own fonts, colour tokens and sky painter, so a
# design change shows up after a re-run. Set CHROME to override the path.
set -euo pipefail
cd "$(dirname "$0")/../.."

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cp scripts/og/card.html public/fonts/*.woff2 src/styles/tokens.css "$work/"
npx esbuild src/lib/tokyo-sky.ts --bundle --format=iife --global-name=Sky \
  --outfile="$work/sky.js" --log-level=warning

"$CHROME" --headless=new --hide-scrollbars --allow-file-access-from-files \
  --window-size=1200,630 --virtual-time-budget=4000 \
  --screenshot="$work/og-image.png" "file://$work/card.html" 2>/dev/null
cp "$work/og-image.png" public/og-image.png
echo "wrote public/og-image.png"
