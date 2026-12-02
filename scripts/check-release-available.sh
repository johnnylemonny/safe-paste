#!/usr/bin/env bash
set -euo pipefail
version=$1
refs=$(git ls-remote --refs origin "refs/heads/release/$version" "refs/tags/v$version")
if [[ -n "$refs" ]]; then
  echo "Release branch or tag already exists for $version" >&2
  exit 1
fi
releases=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases" --jq ".[] | select(.tag_name == \"v$version\") | .tag_name")
if [[ -n "$releases" ]]; then
  echo "Release already exists for v$version" >&2
  exit 1
fi
prs=$(gh pr list --state all --head "release/$version" --json number --jq '.[].number')
if [[ -n "$prs" ]]; then
  echo "A release PR already exists for $version" >&2
  exit 1
fi
