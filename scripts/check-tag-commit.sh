#!/usr/bin/env bash
set -euo pipefail
tag=$1
expected=$(git rev-parse HEAD)
refs=$(git ls-remote origin "refs/tags/$tag" "refs/tags/$tag^{}")
actual=$(printf '%s\n' "$refs" | awk -v ref="refs/tags/$tag" '$2 == ref {tag = $1} $2 == ref "^{}" {peeled = $1} END {print peeled ? peeled : tag}')
if [[ -z "$actual" || "$actual" != "$expected" ]]; then
  echo "Remote tag $tag no longer points to the checked-out commit" >&2
  exit 1
fi
