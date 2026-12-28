# SafePaste

A small, local-first browser extension to help developers notice potential sensitive information pasted into GitHub issues, pull requests, discussions, and release notes. 😺🔎

SafePaste detects potential **GitHub authentication tokens** (Classic PAT `ghp_`, Fine-grained PAT `github_pat_`, OAuth `gho_`, App user `ghu_`, App installation `ghs_`, App refresh `ghr_`), **GitLab default-prefix access tokens** (`glpat-`), **OpenAI API Keys** (`sk-...`, `sk-proj-...`, `sk-svcacct-...`, `sk-admin-...`), **AWS Access Key IDs** (`AKIA...`, `ASIA...`), **Cloudflare scannable API credentials** (`cfk_`, `cfut_`, `cfat_`), **JWT-like tokens**, **database URLs containing credentials**, and complete multiline **PEM private-key blocks** (`PRIVATE KEY`, `ENCRYPTED PRIVATE KEY`, `RSA PRIVATE KEY`, `EC PRIVATE KEY`, `DSA PRIVATE KEY`, and `OPENSSH PRIVATE KEY`) in pasted plaintext, displays a non-blocking warning banner with masked previews, and lets you explicitly **Redact** or **Dismiss**.

Read the [MVP scope and architecture](docs/design.md) and [Privacy and Safety Requirements](docs/privacy-and-safety.md).

A Necoz community project: **Small. Simple. Useful.**

## Supported scope & limitations

Repository routes are relative to `https://github.com/:owner/:repo`. The Organization Discussion row shows the full path on `https://github.com`.

| Route | Recognized editors | Browser verification |
| --- | --- | --- |
| `/issues/*`, `/pull/*` | Classic body and comment textareas, plus React/Primer `CommentBox` textareas | Live synthetic PAT checks in Chrome on Issue and PR bodies and in Edge on Issue bodies. [Issue #29](https://github.com/necoz-oss/safe-paste/issues/29) |
| `/issues/*`, `/pull/*` | Title inputs with known IDs or names, the React New Issue title, and the React title edit form on `/pull/:number` | Automated title tests and Chrome fixtures. Live paste and React state synchronization still need manual verification. |
| `/compare/:base...:head` | New PR creation hybrid `form#new_pull_request.new-pr-form`: React/Primer title input (`name="pull_request[title]"`) and classic description textarea (`#pull_request_body[name="pull_request[body]"]`) | DOM inspected in a signed-in GitHub session (same-repo, slash branch names, and cross-fork). Automated fixture/coordinator tests and manual live smoke test passed in Edge **159.0.4402.72**. |
| `/discussions/new` | Standard title input and Markdown body textarea | Chrome fixtures using hooks from GitHub’s Discussions bundle. Signed-in verification pending. |
| `/discussions/:number` | Classic comment and reply textareas and the textarea referenced by GitHub’s inline edit container for a discussion body or comment | Chrome fixtures using hooks from GitHub’s bundles. Signed-in verification pending. |
| `/orgs/:org/discussions/new` | Standard title input (`#js-discussion-title`) and Markdown body textarea (`#js-discussion-body`) inside `form#new_discussion` (after selecting a category via `?category=<slug>`) | Live selector, negative-route (`/new/choose`), and state-sync/Preview smoke checks passed in a signed-in GitHub session (Chrome **152.0.7977.167**), plus automated fixture/coordinator tests. Unpacked-extension native-paste smoke test pending. |
| `/orgs/:org/discussions/:number` | Existing discussion title and body edits, the top-level comment textarea, and nested reply textareas inside `data-parent-comment-id` reply forms | Existing title/body/comment verified in PR #50. Reply selector isolation (distinct from `#new_comment_field`) and state-sync/Preview checks passed in a signed-in GitHub session (Chrome **152.0.7977.167**), plus automated fixture/coordinator tests. Unpacked-extension native-paste smoke test for replies pending. |
| `/releases/new`, `/releases/edit/:tag` | Markdown description textarea in the Release form | Chrome fixtures using hooks from GitHub’s Repositories bundle. Signed-in verification pending. |

- **Excluded surfaces** include Discussion lists, category selection, Organization Discussion creation chooser (`/orgs/:org/discussions/new/choose`) and unverified category variants (such as polls or custom fields), custom category form fields, poll controls, repository Discussion title edits, Release listings and published Release pages, Release titles and tag controls, bare `/compare` and non-creation/malformed compare views (including two-dot `base..head` comparisons), commit comments, settings, and non-GitHub sites.
- **Editor limits** for Discussions and Releases include a single URL segment for Release edit tags (including percent-encoded slashes) and native text inputs or textareas with the allowlisted hooks. Rich-text and `contenteditable` variants are outside this scope. Live GitHub can serve different editor variants, so signed-in verification still needs to check paste, Preview/Write, and form state after Redact.
- **Supported formats:** The six PEM private-key labels listed above require complete multiline blocks, exact five-hyphen boundaries, and matching labels. RFC 7468 informs encapsulation but the legacy labels are explicit textual support, not all RFC 7468 formats. No cryptographic parsing or functional-key check is performed; PPK and collapsed single-line forms are unsupported. Other token rules use structural matching only (no signature/authenticity checks, and SafePaste never contacts providers). GitLab custom prefixes and other token families remain unsupported. This credential detection does not add GitLab website support.
- **GitHub token limits:** Prefix-only strings, wrong lengths, non-Base62 opaque bodies, and non-JWT `ghs_...` shapes are not flagged. CRC32 checksums are not verified. Fabricated token-shaped strings may still match; unsupported or future GitHub formats may be missed. GitHub’s broad suggested pattern `ghs_[A-Za-z0-9._-]{36,}` is intentionally not used. For opaque installation tokens, a trailing `.` or `-` is treated as an ambiguous longer run: SafePaste leaves the whole value unchanged rather than redacting only the first 40 characters (other opaque families keep their existing `[A-Za-z0-9_]` boundaries). Pre-prefix hex tokens and undocumented user-to-server format changes are unsupported. Docs snippets that mention `gho_` / `ghs_APPID_JWT` without a complete credential should not warn.
- **Cloudflare token limits:** Detection uses the documented scannable format only: a case-sensitive `cfk_`, `cfut_`, or `cfat_` prefix, 40 alphanumeric characters, and an 8-character hexadecimal checksum suffix. SafePaste does not verify checksum validity or credential authenticity. Legacy unprefixed Global API Keys, pre-2026 40-character user/account tokens, truncated values, and Wrangler OAuth tokens (`cfoat_...`) are unsupported. This is not comprehensive Cloudflare credential protection. See the [provider-rule research](docs/proposals/0009-provider-token-rule-research.md).
- **GitLab token limits:** The legacy body alphabet `[A-Za-z0-9_-]` is the documented research corpus assumption; GitLab specifies 20 characters but does not publish the complete alphabet. Routable matching enforces a 27–300 character Base64URL payload and documented suffix lengths/character sets; it does not decode payloads or verify CRC32. Custom or instance-specific prefixes, other token families (such as `gldt-` and `glrt-`), truncated tokens, and longer identifiers are unsupported. This is credential detection in GitHub paste fields, not GitLab website integration. If exposed, revoke or rotate the token in GitLab and replace it in every consumer.
- **Potential secrets:** Any matching value may be an example or false positive; JWTs and database URLs may also be public or expired. SafePaste cannot verify whether credentials are sensitive or active, and unsupported formats may be missed. AWS `AKIA` and `ASIA` values are access key IDs (identifiers), not secret access keys. Detecting an ID does not establish that its associated secret access key or session token was exposed. Those AWS secret values are not detected.
- **Processing limits:** Pasted text over 102,400 UTF-16 code units or yielding more than 50 candidate findings is not scanned successfully; review it manually. See the [format-specific limits](docs/proposals/0008-jwt-and-database-url-detection.md).
- **Best-effort & non-blocking:** Native paste lands in the editor immediately without blocking typing or submission. Subsequent manual edits are not scanned.
- **Native undo/redo after redaction:** Synthetic PAT tests on comment/body textareas in [issue #29](https://github.com/necoz-oss/safe-paste/issues/29) observed the pre-redaction undo/redo history reset in Chrome and Edge. Title inputs and other browser versions have not been verified; undo behavior may differ and could restore a secret. Review the field before submitting.
- **Browser validation details** for [Issue #29](https://github.com/necoz-oss/safe-paste/issues/29) record Chrome **158.0.8127.108 (64-bit)** and Edge **158.0.4370.45 (64-bit)**. Edge PR verification was reported without a version or per-step evidence. Chrome **156.0.8078.47** fixture checks used trusted paste and button clicks on reconstructed HTML.
- **Single-line paste:** Text-input matching assumes pasted CR and LF characters are removed. If the browser or page transforms the paste differently, the insertion check rejects it and no warning or redaction is offered.
- **Redaction is not revocation:** Redacting a token in a text box does **not** revoke it. If a real credential was exposed or submitted, revoke or rotate it with the provider that issued it:
  - **GitHub PAT (`ghp_`, `github_pat_`):** delete the token in GitHub Settings > Developer settings > Personal access tokens, then create a new one if you still need it.
  - **GitHub OAuth / App tokens (`gho_`, `ghu_`, `ghs_`, `ghr_`):** revoke or rotate via the OAuth App or GitHub App that issued the token (application settings / installation management). Installation tokens expire quickly; still treat exposure as a signal to review app permissions and rotate long-lived credentials. SafePaste cannot tell whether a token is still valid.
  - **OpenAI API key (`sk-...`):** revoke the key on the OpenAI [API keys page](https://platform.openai.com/api-keys) and create a new one.
  - **AWS Access Key IDs (`AKIA...` or temporary `ASIA...`):** these are identifiers, not the associated secret access key or session token. Detecting an ID alone does not establish credential compromise. If the associated secret or session token may also have been exposed, follow your incident process: for `AKIA`, make the key inactive in IAM, replace it, and review CloudTrail; for temporary `ASIA` credentials, revoke the issuing role session where supported and review CloudTrail. Temporary credentials also expire.
  - **Cloudflare credentials (`cfk_`, `cfut_`, `cfat_`):** roll or delete the credential in the Cloudflare dashboard, then update Wrangler or CI secrets. Redacting pasted text does not revoke the credential.
  - **GitLab access tokens (`glpat-`):** revoke or rotate the token in the relevant GitLab user, project, or group access-token settings, then replace it in every consumer.
  - **PEM private keys:** replace the compromised key pair, remove the old public key from trusted locations, and revoke associated certificates where applicable. Detection checks textual structure only; it does not validate cryptographic contents or key functionality. Collapsed single-line blocks, unsupported labels, and non-PEM formats such as PPK are not detected.
  - **JWTs and database credentials:** revoke or rotate the affected token or account credentials with the issuer or database operator.

## Development

Use Node.js 22.12 or newer (Node 22 is used in CI; `.nvmrc` selects that line) and npm.

```sh
npm ci
npm run check
```

`npm ci` installs the committed lockfile. Keep `package-lock.json` in version control when changing development dependencies. There are no runtime dependencies; TypeScript checks types, Vite bundles the content script, and Vitest runs tests.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict checks, including a Core check without DOM or Node ambient types |
| `npm test` | Run tests once |
| `npm run test:watch` | Rerun tests during development |
| `npm run build` | Produce the unpacked extension in `dist/` |
| `npm run dev` | Rebuild on source changes; no server or hot reload client |
| `npm run check` | Run type checks, tests, and build, as in CI |

## Load in Chrome or Edge

1. Run `npm run build`, or download and unzip `safe-paste-v<version>.zip` from the GitHub Release.
2. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, and choose **Load unpacked**.
3. Select the local `dist/` directory, or the extracted directory containing `manifest.json` from the release ZIP. Confirm SafePaste loads without errors.
4. Open an editor listed in the [support table](#supported-scope--limitations) and paste a **synthetic** test token (e.g., `ghp_` followed by 36 alphanumeric characters).
5. Use **Redact** to replace the token in place or **Dismiss** (or `Escape`) to close the banner.
6. Click the SafePaste toolbar icon to see the local protection status, privacy guarantees, and links to the repository and docs.
7. After rebuilding locally, click **Reload** on SafePaste's extension card and refresh the GitHub tab.

Only `https://github.com/*` is matched. The manifest requests no additional API permissions and has no background worker. A site-access notice for GitHub is expected. See Chrome's [unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).

## Privacy and safety

SafePaste is designed around strict privacy and safety requirements:
- **No Network Requests:** SafePaste initiates zero outbound network traffic, telemetry, analytics, or external API calls.
- **No Persistent Storage:** No storage permissions, cookies, `localStorage`, or `chrome.storage`. All operations run in transient memory with a 60-second session TTL.
- **Zero Secret Retention:** Downstream finding data structures and UI never retain or render raw secrets in the DOM, using fixed-width masks (`ghp_••••••••`).
- **Best-Effort & Non-Blocking:** Native paste is unhindered; detection is best-effort. Redacting text in a form field does not revoke a compromised credential; revoke it with the provider that issued it (see Supported scope & limitations).

Read the complete [Privacy and Safety Requirements](docs/privacy-and-safety.md) and release verification checklist before contributing or releasing.

## Source boundaries

- `src/core/`: pure TypeScript; no browser, GitHub, UI, network, or storage dependencies. API design remains in [Issue #3](https://github.com/necoz-oss/safe-paste/issues/3).
- `src/adapter/content-script.ts`: GitHub entry point for paste/session coordination; no detection rules.
- `src/ui/`: native-DOM warnings; no detection or direct editor writes.
- `public/manifest.json`: copied into `dist/` alongside the bundled `content-script.js`.
- `tests/`: Vitest tests; initial tests guard the manifest's restricted execution and permission surface.

The extra Core type check removes ambient DOM/Node types; review must also enforce module boundaries and the ban on network/storage access. Use only synthetic, non-functional credentials in tests. Automated tests complement the manual browser evidence and remaining checks described above.
