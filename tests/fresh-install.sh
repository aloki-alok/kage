#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
ref="$(git -C "$repo" rev-parse HEAD)"
engine="$(command -v docker || command -v podman)" || { echo "docker or podman is required." >&2; exit 1; }
tarball="$(mktemp -d)"
trap 'rm -rf "$tarball"' EXIT
git -C "$repo" archive --format=tar.gz --prefix=kage/ -o "$tarball/kage.tar.gz" "$ref"
git -C "$repo" show "$ref:install.sh" > "$tarball/install.sh"
chmod -R a+rX "$tarball"

"$engine" run --rm -i -v "$tarball:/new:ro" "docker.io/library/node:$(cut -d. -f1 "$repo/.node-version")-bookworm" bash -s <<'IN'
set -euo pipefail
printf '#!/bin/sh\necho 2.0.0\n' > /usr/local/bin/claude && chmod +x /usr/local/bin/claude
for shell in /bin/bash /bin/sh; do
  user="new-$(basename "$shell")"
  useradd -m -s "$shell" "$user"
  rm "/home/$user/.profile"
  as() { su - "$user" -c "$1" </dev/null 2>&1; }
  as "export PATH=/usr/local/bin:\$PATH KAGE_TARBALL=/new/kage.tar.gz; bash /new/install.sh"
  home="/home/$user"
  if [[ $shell == /bin/bash ]]; then found="$(as "bash -ic 'command -v kage'" | tail -1 || true)"; else found="$(as 'command -v kage' | tail -1 || true)"; fi
  [[ $found == "$home/.local/bin/kage" ]] || { echo "$shell: a new terminal does not find kage ($found)" >&2; exit 1; }
  said="$(as "PATH=/usr/local/bin:\$PATH $home/.local/bin/kage app" || true)"
  [[ $said == *"kage setup"* ]] || { echo "$shell: kage app before the setup said: $said" >&2; exit 1; }
  echo "ok $shell: installed, found in a new terminal, and it points to the setup"
done
IN
