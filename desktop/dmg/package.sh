#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
APP=target/release/bundle/macos/Kage.app
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")
OUT="target/release/bundle/dmg/Kage_${VERSION}_aarch64.dmg"
codesign --verify --deep --strict "$APP"
mkdir -p "$(dirname "$OUT")"
python3 -m venv cache/dmg-tools
cache/dmg-tools/bin/python -m pip install --disable-pip-version-check --quiet dmgbuild==1.6.5 ds-store==1.3.1 mac-alias==2.2.2
cache/dmg-tools/bin/dmgbuild -s dmg/layout.py Kage "$OUT"
hdiutil verify "$OUT"
MOUNT=$(mktemp -d)
trap 'hdiutil detach "$MOUNT" >/dev/null && rmdir "$MOUNT"' EXIT
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$OUT" >/dev/null
codesign --verify --deep --strict "$MOUNT/Kage.app"
test "$(readlink "$MOUNT/Applications")" = /Applications
echo "Done: $APP and $OUT"
