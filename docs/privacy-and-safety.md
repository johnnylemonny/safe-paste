# Privacy and Safety Requirements (MVP)

This document defines the trust boundaries, data lifecycle, security constraints, and release verification checklist for **SafePaste**, addressing [Issue #7](https://github.com/necoz-oss/safe-paste/issues/7).

SafePaste is designed around a simple, transparent principle:
> **SafePaste is a local-first, privacy-respecting client helper. It never phones home, never persists your text, and never stores secrets.**

---

## 1. Trust Boundaries & Platform Constraints

### 1.1 Strict Manifest & Permission Boundaries
- **Minimal Manifest Execution:** SafePaste requests **zero** API permissions in its Manifest V3 configuration (`public/manifest.json`).
  - No `storage` or `unlimitedStorage`
  - No `clipboardRead` or `clipboardWrite`
  - No `webRequest`, `declarativeNetRequest`, or broad network permissions
  - No `nativeMessaging`, `identity`, or background service workers
- **Restricted Host Surface:** Content scripts are strictly restricted to `https://github.com/*`.
- **Isolated World Execution:** Content scripts run in Chrome's `ISOLATED` world (`"world": "ISOLATED"`), preventing direct interference from page scripts or third-party web code.
- **Zero Remote Code:** In strict adherence to Chrome MV3 guidelines, all code is statically bundled and shipped with the extension. Dynamic evaluation (`eval`, `new Function`, external script injection) is prohibited.

### 1.2 Zero Network & External Telemetry
- SafePaste initiates **zero** network requests:
  - No `fetch()`, `XMLHttpRequest`, or `WebSocket` connections
  - No analytics, metrics, tracking beacons (`navigator.sendBeacon`), or telemetry SDKs
  - No external crash reporting or remote API calls
- All scanning and redaction logic runs purely in-memory on the user's local machine.

---

## 2. In-Memory Data Lifecycle & Zero Secret Retention

### 2.1 Transient In-Memory Lifecycle
- SafePaste operates strictly in transient volatile memory with **no persistent secret storage**:
  - SafePaste never writes to `localStorage`, `sessionStorage`, `indexedDB`, browser cookies, or `chrome.storage`.
- **What is captured before/after paste:**
  - During the `paste` event, the Adapter briefly captures `pastedText` (from `clipboardData.getData('text/plain')`), `prePasteValue`, and selection offsets inside a single macrotask (`setTimeout(..., 0)`) to verify native browser insertion.
  - Once verified, if detection returns no findings or insertion does not match, those temporary captures are immediately released.
- **What is retained in an active `PasteSession` and why:**
  - When findings exist, an active `PasteSession` retains only a single `snapshotValue` string (the verified post-paste editor value) and `targetRange` (`[start, end)`), eliminating any duplicate `pastedText` copy.
  - Retaining `snapshotValue` is an explicit trade-off to enforce **synchronous exact-match stale-editor protection** (`editor.value === session.snapshotValue`) and Unicode-safe range slicing immediately before redaction without introducing an asynchronous gap (such as Web Crypto hashing) or weakening integrity checks.
- **Session Expiration & Reference Release:** A `PasteSession` exists only while the user reviews the finding:
  - **Fixed TTL:** Automatically expires and becomes inactive after 60 seconds (default TTL).
  - **Superseding Paste:** Any subsequent paste into the same editor immediately cancels pending captures and disposes the prior session.
  - **Explicit Dismissal or Redaction:** Clicking `[Dismiss]`, pressing `Escape`, or completing `[Redact]` (success or stale/failure) immediately unmounts the UI and clears `session.snapshotValue = ''`.
  - **Editor Detachment, Navigation, or Teardown:** Same-document GitHub navigation (`turbo:visit`, `turbo:before-cache`, `pjax:start`, `popstate`, `pagehide`), detached editors, and coordinator teardown immediately cancel pending captures and dispose active sessions.
  - **JavaScript Memory Note:** Clearing references (`''` / `null`) makes temporary strings eligible for garbage collection immediately, but JavaScript does not guarantee immediate physical memory erasure.

### 2.2 Zero Secret Retention in Findings & UI
- Raw matched secret strings are **never** retained in downstream finding metadata, UI nodes, or logs:
  - `Finding` objects only store rule categories (`category`), numeric offsets (`range: [start, end)`), safe presentation masks (`mask: "ghp_••••••••"`), and replacement text (`replacementText`).
  - `PasteSessionInfo` exposed to the UI contains only `sessionId`, `editor`, and `findings`—never `snapshotValue`.
  - The Native UI layer renders only category badges and fixed-width masked strings. Raw secret characters are never duplicated or rendered in the DOM.
- **Zero Secret-Bearing Logs:** Internal debug or operational logs never log raw clipboard text, editor snapshots, or matched substrings.

---

## 3. Real-World Security Guarantees & User Responsibilities

SafePaste provides assistive safety checks; it does not claim to offer guaranteed security or replace standard operational security practices:

### 3.1 Pasted Text Still Reaches GitHub's Editor
- SafePaste uses a **non-intrusive, capture-phase listener** that does *not* prevent or block native browser pasting.
- Consequently, pasted text lands in GitHub's `<textarea>` natively before redaction is applied:
  - GitHub's local editor listeners (such as draft autosave or local history) receive the pasted text upon paste.
  - Applying redaction safely substitutes the text in the editor via direct `.value` assignment (`editor.value = newValue`) and dispatches an `input` event to re-sync GitHub's preview and draft state.
  - **Observed browser history behavior:** In the synthetic PAT tests recorded in [#29](https://github.com/necoz-oss/safe-paste/issues/29), Chrome `158.0.8127.108` and Edge `158.0.4370.45` reset the pre-redaction native undo/redo history; `Ctrl+Z` / `Ctrl+Y` did not restore the pasted token. Behavior may differ elsewhere.
  - If a secret is pasted, it must still be redacted *before* the issue, pull request, or comment is published or submitted.

### 3.2 Detection is Best-Effort
- Regex and heuristic scanners are inherently best-effort:
  - Tokens split across lines, obfuscated, encoded (e.g. Base64), or novel token formats may not be flagged.
  - GitHub PATs, GitLab default-prefix access tokens (`glpat-`), OpenAI keys, AWS `AKIA` and temporary `ASIA` access key IDs, Cloudflare scannable `cfk_` / `cfut_` / `cfat_` credentials, signed JWT-like tokens, and credential-bearing database URLs are supported within their format constraints. GitLab legacy bodies are assumed to use `[A-Za-z0-9_-]`; routable shapes are matched structurally without checksum verification. Custom and instance-specific GitLab prefixes and other GitLab token families are excluded. AWS secret access keys and session tokens, legacy unprefixed Cloudflare credentials, and Cloudflare `cfoat_` OAuth tokens are excluded. AWS access key IDs are identifiers; detection alone does not establish that the associated secret access key or session token was exposed. Cloudflare matching is format-only and does not verify checksums or authenticity. See the [JWT/database detection notes](proposals/0008-jwt-and-database-url-detection.md) and [provider-rule research](proposals/0009-provider-token-rule-research.md).
  - Examples and other non-sensitive values can match. Pasted input over 102,400 UTF-16 code units or more than 50 candidate findings exceeds processing limits. Users must manually review pasted text prior to publishing.

### 3.3 Redaction ≠ Credential Revocation
- **Important:** Redacting a token from a text box does **not** revoke the credential:
  - If a live secret was accidentally submitted, posted, or committed, editing the comment or running redaction does not secure the account.
  - Any exposed credential must be immediately revoked or rotated with the provider that issued it:
    - **GitHub PAT (`ghp_`, `github_pat_`):** delete it in [GitHub Settings > Personal Access Tokens](https://github.com/settings/tokens) (classic) or [Fine-grained tokens](https://github.com/settings/personal-access-tokens), then create a new one if needed.
    - **OpenAI API key (`sk-...`):** revoke it on the OpenAI [API keys page](https://platform.openai.com/api-keys) and create a new one.
    - **AWS Access Key IDs (`AKIA...` or temporary `ASIA...`):** an Access Key ID is an identifier, not the associated secret access key or session token; detecting an ID alone does not establish credential compromise. If the associated secret or session token may also have been exposed, deactivate and replace an `AKIA` key in IAM, or revoke the issuing role session for `ASIA` credentials where supported. Review CloudTrail for activity you do not recognize. Temporary credentials also expire.
    - **Cloudflare credential (`cfk_`, `cfut_`, `cfat_`):** roll or delete it in the Cloudflare dashboard, then update Wrangler or CI secrets.
    - **GitLab access token (`glpat-`):** revoke or rotate it in GitLab user, project, or group token settings, then replace it in every consumer.
    - **JWT or database credential:** revoke or rotate it with the token issuer or database operator.

---

## 4. Synthetic Test Data Policy

To prevent credential leakage in source code, CI logs, or public repositories:
- **Strict Prohibition:** Real, active, expired, or revoked production credentials are strictly banned from all test fixtures, mock data, unit tests, and documentation.
- **Synthetic Format Compliance:** All test fixtures must use synthetic, non-functional tokens matching the structural format (e.g. `ghp_` followed by randomly generated alphanumeric characters or `github_pat_` followed by mock characters).

---

## 5. Lightweight Release Verification Checklist

Maintainers and contributors must verify each item before tagging or publishing any release:

- [ ] **Manifest Permissions:**
  - Verify `public/manifest.json` specifies `"manifest_version": 3`.
  - Verify `"matches"` is strictly limited to `["https://github.com/*"]`.
  - Verify no `permissions`, `optional_permissions`, `host_permissions`, or `background` fields exist.
- [ ] **Network & Storage Surface:**
  - Run static checks confirming zero references to `fetch`, `XMLHttpRequest`, `WebSocket`, `navigator.sendBeacon`, `localStorage`, `sessionStorage`, `indexedDB`, or `chrome.storage`.
- [ ] **DOM & Injection Safety:**
  - Verify zero usage of `.innerHTML` or `.insertAdjacentHTML` with unescaped variables.
  - Verify content script runs in `"world": "ISOLATED"`.
- [ ] **Secret Disclosure & Logging:**
  - Confirm `console.log` / `console.info` calls do not output pasted text or detected secret substrings.
  - Confirm UI rendering only uses masked strings (`ghp_••••••••`).
- [ ] **Synthetic Test Verification:**
  - Confirm all test suites pass (`npm run check`) and no real credentials exist in `tests/`.
- [ ] **Bundle Audit:**
  - Inspect `dist/content-script.js` to ensure Vite did not introduce external network polyfills, telemetry, or unvetted third-party runtime code.
