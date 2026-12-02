#!/usr/bin/env bash
set -euo pipefail
tag=$1
node scripts/verify-dist.mjs "$tag"
archive="safe-paste-$tag.zip"
if [[ -e "$archive" ]]; then
  echo "Archive already exists: $archive" >&2
  exit 1
fi
(cd dist && zip -qr "../$archive" .)
unzip -tq "$archive"
unzip -Z1 "$archive" | grep -Fx 'manifest.json' >/dev/null
unzip -Z1 "$archive" | grep -Fx 'content-script.js' >/dev/null
