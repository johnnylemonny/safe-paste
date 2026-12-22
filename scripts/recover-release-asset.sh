#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "Usage: bash scripts/recover-release-asset.sh <tag> [--upload]" >&2
  exit 1
}

if [[ $# -lt 1 || $# -gt 2 ]]; then
  usage
fi

tag=$1
mode="dry-run"
if [[ $# -eq 2 ]]; then
  if [[ "$2" == "--upload" ]]; then
    mode="upload"
  else
    usage
  fi
fi

if [[ -z "${GITHUB_REPOSITORY:-}" ]]; then
  echo "GITHUB_REPOSITORY must be set explicitly (for example: necoz-oss/safe-paste)" >&2
  exit 1
fi

# 1. Verify tag format and synchronized versions across package.json, package-lock.json, and manifest.json.
node scripts/version.mjs verify "$tag" >/dev/null

# 2. Refuse dirty working trees so packaged output matches the tagged commit.
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Working tree is not clean; refusing to package or upload a recovery asset" >&2
  exit 1
fi

# 3. Verify the remote tag still points to the checked-out commit.
bash scripts/check-tag-commit.sh "$tag"

archive="safe-paste-$tag.zip"

# 4. Require an existing GitHub Release and refuse any conflicting asset name (never use --clobber).
release_json=$(gh release view "$tag" -R "$GITHUB_REPOSITORY" --json tagName,isDraft,assets) || {
  echo "Release $tag does not exist in $GITHUB_REPOSITORY (or GitHub API failed); use the tag-first Release workflow instead" >&2
  exit 1
}

node --input-type=module -e '
const [rawJson, expectedTag, expectedAsset] = process.argv.slice(1);
const release = JSON.parse(rawJson);
if (release.tagName !== expectedTag) {
  console.error(`Release tag mismatch: expected ${expectedTag}, got ${release.tagName}`);
  process.exit(1);
}
const assets = Array.isArray(release.assets) ? release.assets : [];
const existing = assets.find((asset) => asset && asset.name === expectedAsset);
if (existing) {
  console.error(`Asset already exists on ${expectedTag}: ${expectedAsset}; refusing to overwrite`);
  process.exit(1);
}
' "$release_json" "$tag" "$archive"

# 5. Reuse standard dist verification and archive packaging checks.
bash scripts/package-release.sh "$tag"

# 6. Print auditable size and SHA-256 checksum for the verified archive.
node --input-type=module -e '
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
const archive = process.argv[1];
const size = statSync(archive).size;
const sha256 = createHash("sha256").update(readFileSync(archive)).digest("hex");
console.log(`Verified ${archive} (${size} bytes, sha256:${sha256})`);
' "$archive"

if [[ "$mode" == "dry-run" ]]; then
  echo "Dry run complete; no asset uploaded."
  echo "After explicit maintainer approval, run:"
  echo "  GITHUB_REPOSITORY=$GITHUB_REPOSITORY bash scripts/recover-release-asset.sh $tag --upload"
  exit 0
fi

# 7. Upload only the missing asset without --clobber.
gh release upload "$tag" "$archive" -R "$GITHUB_REPOSITORY"
echo "Uploaded missing asset $archive to $GITHUB_REPOSITORY release $tag."
