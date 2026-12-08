#!/usr/bin/env bash
# Builds the release tarball that the YunoHost package installs.
# Usage: tools/release.sh <version>      (for example: tools/release.sh 0.1.0)
# Output: release/miteinander-<version>.tar.gz and release/SHA256
set -euo pipefail

VERSION="${1:?usage: tools/release.sh <version>}"
cd "$(dirname "$0")/.."

npm ci
npm run build

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# The tarball holds the built app only. Production dependencies are installed
# on the server by scripts/install (npm ci --omit=dev).
cp -r dist "$STAGE/dist"
cp -r content "$STAGE/content"
cp package.json package-lock.json "$STAGE/"

# Keep package.json in the tarball in sync with the release version.
python3 - "$STAGE/package.json" "$VERSION" <<'EOF'
import json, sys
path, version = sys.argv[1], sys.argv[2]
data = json.load(open(path, encoding="utf-8"))
data["version"] = version
json.dump(data, open(path, "w", encoding="utf-8"), indent=2)
EOF

mkdir -p release
OUT="release/miteinander-${VERSION}.tar.gz"
tar -czf "$OUT" -C "$STAGE" .

SHA="$(sha256sum "$OUT" | cut -d' ' -f1)"
echo "$SHA" > release/SHA256
echo "built $OUT"
echo "sha256 $SHA"
