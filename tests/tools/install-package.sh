#!/usr/bin/env bash
# Download a Foundry package zip and unpack it into a directory, whatever its internal layout.
#
#   install-package.sh <zip url> <destination directory>
#
# Some packages zip their files at the root, others inside a folder named for the package. Either
# way the destination ends up holding the manifest directly, which is where Foundry looks for it.
set -euo pipefail

url="${1:?usage: install-package.sh <zip url> <destination>}"
dest="${2:?usage: install-package.sh <zip url> <destination>}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl --silent --show-error --fail --location --output "$work/package.zip" "$url"
unzip -q "$work/package.zip" -d "$work/unpacked"

manifest="$(find "$work/unpacked" -maxdepth 2 \( -name module.json -o -name system.json \) -print | head -n 1)"
if [ -z "$manifest" ]; then
  echo "No module.json or system.json in $url" >&2
  exit 1
fi

mkdir -p "$dest"
cp -r "$(dirname "$manifest")/." "$dest/"
echo "installed $(jq -r '"\(.id) \(.version)"' "$manifest") into $dest"
