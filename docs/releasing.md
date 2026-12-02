# Releasing SafePaste

Releases are GitHub-only ZIPs. The version-bump workflow must run from `main` and requires Actions to be allowed to create pull requests; branch protections must permit the bot to push `release/*`. Its `GITHUB_TOKEN` has contents and pull-request write access. GitHub normally does not run other workflows for PRs created by `GITHUB_TOKEN`: run required checks using an approved workflow or GitHub App token if branch protection requires automatic PR checks. Review and merge the version PR normally.

Configure `OPENAI_API_KEY` and, as in is-kit, `TYPESAFE_API_KEY` as Actions secrets. The reusable workflow accepts both as optional; provider fallback and Jev service behavior depend on changelog-bot. The reusable workflow also downloads its own npm tool at runtime; SafePaste is never published to npm. Actions must allow the referenced external reusable workflow and actions. Protect release tags from deletion and force updates: the workflow checks the remote tag before publishing, but cannot make that check and release creation atomic. Its default output is a separate changelog PR, not the Release body; the reusable workflow does not expose release notes as a workflow output. Review and merge that PR separately. The GitHub Release uses GitHub-generated notes; edit those notes manually after reviewing the changelog if desired.

For the first release:

1. Merge release-readiness work from PR #35 without its `0.1.0` version edits (including its README version claim if premature). Keep all versions at `0.0.0` until the bump PR. Resolve any conflicts without dropping version checks.
2. Run **Version Bump** on `main`, entering explicit version `0.1.0` (the choice is ignored). Review its PR and check all four version fields and CI, then merge it.
3. Tag the merged `main` commit `v0.1.0` and push that tag. This triggers the Release workflow; it validates, builds, runs checks, opens the changelog PR, and creates the GitHub Release with `safe-paste-v0.1.0.zip`. Users unzip it and load the extracted directory as an unpacked Chrome extension.
4. Review the changelog PR and Release notes. The tag and archive do not include the later changelog PR.

For later releases, select patch, minor, or major, or enter an explicit three-part version. Versions must increase and use Chrome-compatible numeric components (0–65535). Existing release branches, tags, PRs, and releases are refused. If a run fails after pushing its branch or creating a PR, inspect and resolve it manually; reruns deliberately do not overwrite existing work. If release creation partially succeeds, inspect the existing release and asset manually before retrying; automation will not overwrite it. A failed changelog job blocks release creation.
