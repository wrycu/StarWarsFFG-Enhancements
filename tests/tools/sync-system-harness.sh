#!/usr/bin/env bash
# Copy the StarWarsFFG system's Playwright test support code into tests/system/, at a pinned ref.
#
#   tests/tools/sync-system-harness.sh v2.0.4
#   tests/tools/sync-system-harness.sh <commit-sha>
#
# The system's release zip does not include its tests, so they come from git. Nothing under
# tests/system/ is edited by hand: our own additions live in tests/support/ and build on it.
# The ref must match the system version CI installs (SYSTEM_ZIP in integration.yml) - CI checks.
set -euo pipefail

REPO="https://github.com/StarWarsFoundryVTT/StarWarsFFG.git"

# Parts of the harness for system features this module does not extend. Only files nothing else in
# the harness imports can go here - the typecheck fails if one is still needed.
EXCLUDE=(
    # the character creator is the system's own, and the module adds nothing to it
    tests/support/pages/character-creator.ts
    # reads the system's slot-based tracker UI; encounters themselves come from world.ts and api.ts
    tests/support/pages/combat-tracker.ts
    # documents saved by Foundry v13, for the system's migration tests; the module supports v14 only.
    # world.ts imports legacy.ts, so its legacy() builder is stripped out below.
    tests/support/legacy.ts
)
ref="${1:?usage: $0 <tag-or-commit>}"

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
dest="$root/tests/system"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git -C "$work" init --quiet
git -C "$work" remote add origin "$REPO"
git -C "$work" fetch --quiet --depth 1 origin "$ref"
commit="$(git -C "$work" rev-parse FETCH_HEAD)"

rm -rf "$dest"
mkdir -p "$dest"
# The same layout as the system's tests/, so its relative paths (../fixtures, ../.auth) still hold
git -C "$work" archive FETCH_HEAD tests/support tests/fixtures | tar -x -C "$dest" --strip-components=1
for path in "${EXCLUDE[@]}"; do
    rm -f "$dest/${path#tests/}"
done
rm -rf "$dest/fixtures/legacy-v13"
# Drop world.ts's import of legacy.ts and its legacy() builder, which read the fixtures removed above
perl -0pi -e "s/^import \{ readLegacy[^\n]*\n//m; s/^  \/\*\*\n   \* Recreate a document saved by an older Foundry.*?\n  \}\n\n//ms" "$dest/support/world.ts"
if grep -q "legacy" "$dest/support/world.ts"; then
    echo "world.ts still refers to legacy.ts: update the strip in $0" >&2
    exit 1
fi

cat > "$dest/VERSION" <<EOF
ref=$ref
commit=$commit
EOF

cat > "$dest/README.md" <<EOF
# System test harness (vendored - do not edit)

Copied from [StarWarsFFG]($REPO) at \`$ref\` (\`$commit\`) by \`tests/tools/sync-system-harness.sh\`.

Changes made here are lost on the next sync. Extend it from \`tests/support/\` instead, or send the
change upstream to the system.
EOF

echo "tests/system now at $ref ($commit)"
