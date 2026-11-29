#!/usr/bin/env bash
set -euo pipefail

NODE_VERSION=v26.13.1
NODE_SHA256=aec2514ea1ceb2ba52455e9ec65986f6749a06dd759e5db2a72e6889668c9735
TAURI_CLI=@tauri-apps/cli@2.12.4

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$HERE")"
STAGE="$HERE/stage"
CACHE="$HERE/cache"
NODE_TAR="node-$NODE_VERSION-darwin-arm64.tar.gz"

[[ "$(uname -s)-$(uname -m)" == Darwin-arm64 ]] || { echo "Build the Mac app on an Apple silicon Mac." >&2; exit 1; }
for tool in cargo npm; do
  command -v "$tool" >/dev/null || { echo "$tool is missing. Install it, then run desktop/build.sh again." >&2; exit 1; }
done

rm -rf "$STAGE"
mkdir -p "$STAGE/kage" "$STAGE/node/bin" "$STAGE/ui" "$CACHE"
cp "$HERE/ui/index.html" "$ROOT/docs/brand/icon-dark.png" "$ROOT/docs/brand/icon-light.png" "$STAGE/ui/"

echo "Building the app page"
npm --prefix "$ROOT/app" ci --no-audit --no-fund --loglevel=error
npm --prefix "$ROOT/app" run build --silent

echo "Copying Kage"
(cd "$ROOT" && git ls-files -z --cached --others --exclude-standard -- . ':!desktop' ':!app/*' ':!app/.*' | xargs -0 tar -cf - | tar -xf - -C "$STAGE/kage")
mkdir -p "$STAGE/kage/app"
cp -R "$ROOT/app/dist" "$STAGE/kage/app/dist"
(cd "$STAGE/kage" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)

echo "Adding Node $NODE_VERSION"
[[ -f "$CACHE/$NODE_TAR" ]] || curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/$NODE_TAR" -o "$CACHE/$NODE_TAR"
echo "$NODE_SHA256  $CACHE/$NODE_TAR" | shasum -a 256 -c --status || { rm -f "$CACHE/$NODE_TAR"; echo "The Node download does not match its checksum." >&2; exit 1; }
tar -xzf "$CACHE/$NODE_TAR" -C "$STAGE/node" --strip-components=1 "node-$NODE_VERSION-darwin-arm64/bin/node" "node-$NODE_VERSION-darwin-arm64/LICENSE"

echo "Making the icons"
(cd "$HERE" && npx --yes "$TAURI_CLI" icon "$ROOT/docs/brand/icon-mac.png" -o icons >/dev/null)

echo "Building Kage.app"
(cd "$HERE" && npx --yes "$TAURI_CLI" build)
echo "Done: $HERE/target/release/bundle/macos/Kage.app and the dmg in $HERE/target/release/bundle/dmg"
