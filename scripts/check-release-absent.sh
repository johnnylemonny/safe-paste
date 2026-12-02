#!/usr/bin/env bash
set -euo pipefail
tag=$1
releases=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases" --jq ".[] | select(.tag_name == \"$tag\") | .tag_name")
if [[ -n "$releases" ]]; then
  echo "Release already exists for $tag; refusing to overwrite" >&2
  exit 1
fi
