# Releasing SafePaste

Releases are GitHub-only ZIPs. The version-bump workflow must run from `main` and requires Actions to be allowed to create pull requests; branch protections must permit the bot to push `release/*`. Its `GITHUB_TOKEN` has contents and pull-request write access. GitHub normally does not run other workflows for PRs created by `GITHUB_TOKEN`: run required checks using an approved workflow or GitHub App token if branch protection requires automatic PR checks. Review and merge the version PR normally.

Configure `OPENAI_API_KEY` and, as in is-kit, `TYPESAFE_API_KEY` as Actions secrets. The reusable workflow accepts both as optional; provider fallback and Jev service behavior depend on changelog-bot. The reusable workflow also downloads its own npm tool at runtime; SafePaste is never published to npm. Actions must allow the referenced external reusable workflow and actions. Protect release tags from deletion and force updates: the workflow checks the remote tag before publishing, but cannot make that check and release creation atomic. Its default output is a separate changelog PR, not the Release body; the reusable workflow does not expose release notes as a workflow output. Review and merge that PR separately. The GitHub Release uses GitHub-generated notes; edit those notes manually after reviewing the changelog if desired.

> [!WARNING]
> **Maintainers and AI agents: never create a GitHub Release manually before the Release workflow finishes.**
> Pushing a version tag (`vX.Y.Z`) triggers `.github/workflows/release.yaml`, which checks that no Release already exists, builds and tests the extension, opens a changelog PR, and creates the Release with `safe-paste-vX.Y.Z.zip`. Pre-creating a Release causes `scripts/check-release-absent.sh` to abort the run and skip both changelog generation and publishing. Never run `gh release upload --clobber`, delete an existing release, or force-push/retag a release tag as a shortcut.

## Canonical tag-first release sequence

1. Complete pre-release checks and merge the **Version Bump** PR into `main` (run **Version Bump** from `main` with `patch`, `minor`, `major`, or an explicit three-part Chrome-compatible version).
2. Check out the resulting `main` commit and verify:
   - Synchronized versions across `package.json`, `package-lock.json`, and `public/manifest.json`: `node scripts/version.mjs verify`
   - Full CI-equivalent checks: `npm ci`, `node --test scripts/release-checks.mjs`, and `npm run check`
   - No conflicting remote tag, release branch, or Release already exists for `vX.Y.Z`.
3. Create the tag on that verified commit and push **the tag only**:
   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
4. Let the **Release** workflow run to completion: it verifies the tag, refuses any pre-existing Release, builds/tests/packages `safe-paste-vX.Y.Z.zip`, runs `changelog-bot` to open a separate changelog PR, and creates the GitHub Release with the verified ZIP attached.
5. Inspect the completed workflow run, download and unzip the published asset, load the extracted directory in Chrome and Edge to confirm it matches the tested build, and review/merge the separate changelog PR. The tag and archive do not include the later changelog PR.

Existing release branches, tags, PRs, and releases are refused by design. If a version-bump run fails after pushing its branch or creating a PR, inspect and resolve it manually; reruns deliberately do not overwrite existing work.

## Incident recovery for pre-created or partially failed releases

If a GitHub Release already exists before the Release workflow finishes (or if `publish` fails after `build` and `changelog` succeed), **do not disable `scripts/check-release-absent.sh`, retag, delete the Release, or use `--clobber`**. Follow this auditable recovery flow:

1. **Inspect the current state first:**
   - Check the remote tag commit SHA: `git ls-remote origin "refs/tags/vX.Y.Z" "refs/tags/vX.Y.Z^{}"`
   - Check the existing Release and assets: `gh release view vX.Y.Z -R necoz-oss/safe-paste --json tagName,isDraft,assets`
   - Check the Release workflow run and each job conclusion (`build`, `changelog`, `publish`): `gh run list -R necoz-oss/safe-paste --workflow release.yaml` and `gh run view <run-id> -R necoz-oss/safe-paste`
2. **Choose the matching path:**
   - **Missing asset (`safe-paste-vX.Y.Z.zip` is not attached):**
     1. Check out the exact tagged commit with a clean working tree.
     2. Run `npm ci` and `npm run check` (so `dist/` is built and audited).
     3. Run the opt-in recovery helper in **dry-run** mode (default):
        ```sh
        GITHUB_REPOSITORY=necoz-oss/safe-paste bash scripts/recover-release-asset.sh vX.Y.Z
        ```
        This verifies tag/version match, clean working tree, remote tag SHA, existing Release, absence of a conflicting asset name, packages and validates `dist/` via `scripts/package-release.sh`, and prints the archive size and SHA-256 without uploading anything.
     4. Only after **explicit maintainer approval**, upload the missing asset (without `--clobber`):
        ```sh
        GITHUB_REPOSITORY=necoz-oss/safe-paste bash scripts/recover-release-asset.sh vX.Y.Z --upload
        ```
   - **Asset already exists:** Do **not** overwrite it. Download the published asset separately, verify its SHA-256 and contents against a clean build from the tagged commit, and record whether independent verification passed or remains pending.
3. **Record an auditable note** on the release issue/PR with the tagged commit SHA, workflow run ID, archive size and SHA-256, and maintainer approval.

## Changelog workflow failure modes

In `.github/workflows/release.yaml`:
- `changelog` declares `needs: build`.
- `publish` declares `needs: [build, changelog]`.

Because of these dependencies:
- If **`build` fails** (for example, `scripts/check-release-absent.sh` refuses a pre-created Release), both `changelog` and `publish` are **skipped** — no changelog PR is created.
- If **`changelog` fails on its own** (for example, missing/invalid `OPENAI_API_KEY` or `TYPESAFE_API_KEY`, or an external reusable-workflow/npm error), `publish` is blocked until resolved.
- **Never claim the changelog bot ran when the job was skipped or failed.** If a Release already exists without a changelog PR, open and review a manual changelog PR (`chore/changelog-vX.Y.Z`, following the format of PR #39 for `v0.1.0`) or explicitly record the gap in the release tracking issue.

### Historical workflow records

- **`v0.1.0` (run `46947623777`):** `build` succeeded and `changelog / run` succeeded (PR #39, `docs(changelog): 0.1.0`), while `publish` failed.
- **`v0.2.0` (run `48593070871`):** the GitHub Release was published at `2026-12-10T16:27:58Z` before the tag-triggered workflow started at `16:28:00Z`. `build` failed in `scripts/check-release-absent.sh`, and both `changelog` and `publish` were skipped. Asset `safe-paste-v0.2.0.zip` (8,534 bytes, `sha256:10b509c3a27a07bc0ffb92fcc632368ae493fd67e4b8d20d74088a1555fb86e9`) was attached separately on tag `ad4c7b10b3143647e820e116d533a1719ac8649e`. **No `v0.2.0` changelog PR exists.**

## v0.2.0 QA record and historical checks

- Supported: GitHub classic and fine-grained PATs, OpenAI API keys, AWS `AKIA` access key IDs, signed JWT-like tokens, and database URLs with explicit credentials. Detection is best-effort; see the [README](../README.md#supported-scope--limitations) for exclusions, limits, and false positives. Redaction does not revoke credentials.
- [Issue #29](https://github.com/necoz-oss/safe-paste/issues/29) records synthetic PAT checks in Chrome 158.0.8127.108 Issue/PR editors and Edge 158.0.4370.45 Issue editor. Edge PR verification was reported without version or per-step evidence. Chrome PR Preview/Write, draft reload, and stale redaction were checked; focus and native history limitations are documented there.
- Automated release-preparation results are recorded in the PR. Before tagging, rerun `npm ci`, `npm run check`, `node --test scripts/release-checks.mjs`, and `node scripts/version.mjs verify` on the release commit. `npm run check` builds before running the production bundle security audit.
- Still required: test the final production build on live GitHub Issue/PR editors using synthetic values for every category, including URL punctuation, Redact and Dismiss, surrounding text, stale/expired sessions, Preview/Write and drafts. Record browser versions, classic/React editor surfaces and any untested combinations. Verify unsupported surfaces stay inactive, and inspect UI/logs and network activity for leaks. Do not submit the synthetic examples.
- Confirm the release ZIP contains the intended manifest and content script, has minimal permissions, and installs from the extracted directory. The local packaging check validates version and archive structure; final tagged-artifact and browser installation verification remain release tasks.
