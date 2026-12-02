# SafePaste

A small, local-first browser extension to help developers notice potential sensitive information pasted into GitHub issues and pull requests. 😺🔎

SafePaste detects potential **GitHub Personal Access Tokens** (Classic `ghp_` and Fine-grained `github_pat_`), **OpenAI API Keys** (`sk-...`, `sk-proj-...`, `sk-svcacct-...`, `sk-admin-...`), and **AWS Access Key IDs** (`AKIA...`) in pasted plaintext, displays a non-blocking warning banner with masked previews, and lets you explicitly **Redact** or **Dismiss**.

Read the [MVP scope and architecture](docs/design.md) and [Privacy and Safety Requirements](docs/privacy-and-safety.md).

A Necoz community project: **Small. Simple. Useful.**

## Supported scope & limitations

- **Supported surfaces:** `https://github.com/*` on Issue and Pull Request pages (`/:owner/:repo/issues/*` and `/:owner/:repo/pull/*`), covering classic GitHub comment/body textareas and modern React/Primer `CommentBox` editors.
- **Excluded surfaces:** Issue/PR title inputs, Discussions, Releases, Commit comments, Settings, and non-GitHub sites are intentionally ignored.
- **Supported tokens:** GitHub Classic PATs (`ghp_...`), GitHub Fine-grained PATs (`github_pat_...`), OpenAI API Keys (`sk-...`, `sk-proj-...`, `sk-svcacct-...`, `sk-admin-...`), and AWS Access Key IDs (`AKIA...`).
- **Best-effort & non-blocking:** Native paste lands in the editor immediately without blocking typing or submission. Subsequent manual edits are not scanned.
- **Native undo/redo after redaction:** Replacing text via **Redact** (e.g., `[REDACTED_GITHUB_PAT]`, `[REDACTED_OPENAI_KEY]`, `[REDACTED_AWS_KEY]`) resets the textarea's native undo/redo stack in tested Chromium/Edge behavior (`Ctrl+Z` / `Ctrl+Y` do not revert redaction or restore the pasted token).
- **Browser validation status:** Manually verified on **Microsoft Edge `158.0.4370.45` (64-bit)** on a live GitHub Issue editor. Google Chrome and other browsers have not yet been manually validated.
- **Redaction is not revocation:** Redacting a token in a text box does **not** revoke it on GitHub. If a real token was exposed or submitted, revoke and rotate it immediately in GitHub Settings.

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

1. Run `npm run build` (or download and unzip the release archive).
2. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, and choose **Load unpacked**.
3. Select the `dist/` directory. Confirm SafePaste loads without errors.
4. Open a GitHub Issue or Pull Request page (`https://github.com/<owner>/<repo>/issues/...` or `/pull/...`) and paste a **synthetic** test token (e.g., `ghp_` followed by 36 alphanumeric characters).
5. Use **Redact** to replace the token in place or **Dismiss** (or `Escape`) to close the banner.
6. After rebuilding locally, click **Reload** on SafePaste's extension card and refresh the GitHub tab.

Only `https://github.com/*` is matched. The manifest requests no additional API permissions and has no background worker. A site-access notice for GitHub is expected. See Chrome's [unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).

## Privacy and safety

SafePaste is designed around strict privacy and safety requirements:
- **No Network Requests:** SafePaste initiates zero outbound network traffic, telemetry, analytics, or external API calls.
- **No Persistent Storage:** No storage permissions, cookies, `localStorage`, or `chrome.storage`. All operations run in transient memory with a 60-second session TTL.
- **Zero Secret Retention:** Downstream finding data structures and UI never retain or render raw secrets in the DOM, using fixed-width masks (`ghp_••••••••`).
- **Best-Effort & Non-Blocking:** Native paste is unhindered; detection is best-effort. Redacting text in a form field does not revoke a compromised credential on GitHub.

Read the complete [Privacy and Safety Requirements](docs/privacy-and-safety.md) and release verification checklist before contributing or releasing.

## Source boundaries

- `src/core/`: pure TypeScript; no browser, GitHub, UI, network, or storage dependencies. API design remains in [Issue #3](https://github.com/necoz-oss/safe-paste/issues/3).
- `src/adapter/content-script.ts`: GitHub entry point and future paste/session coordination; no detection rules.
- `src/ui/`: future native-DOM warnings; no detection or direct editor writes.
- `public/manifest.json`: copied into `dist/` alongside the bundled `content-script.js`.
- `tests/`: Vitest tests; initial tests guard the manifest's restricted execution and permission surface.

The extra Core type check removes ambient DOM/Node types; review must also enforce module boundaries and the ban on network/storage access. Use only synthetic, non-functional credentials in future tests. CI checks this scaffold; real GitHub editor behavior and the design's product acceptance criteria require later integration tests.
