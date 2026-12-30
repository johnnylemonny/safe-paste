# Research 0010: Opt-in multi-site support and permission boundaries

- **Status:** Research complete (docs-only decision memo; no runtime, manifest, permission, or scanner changes).
- **Date:** 2026-12-30
- **Related Issue:** [#56](https://github.com/necoz-oss/safe-paste/issues/56)
- **Related work:** [#22](https://github.com/necoz-oss/safe-paste/issues/22) / PR #69 (action popup), [#52](https://github.com/necoz-oss/safe-paste/issues/52) / PR #71 (GitHub compare PR creation), [#53](https://github.com/necoz-oss/safe-paste/issues/53) / PR #72 (Organization Discussion creation & reply), [#66](https://github.com/necoz-oss/safe-paste/issues/66) (Firefox & AMO exploration), [Research 0009](0009-provider-token-rule-research.md) (evidence standard)

This memo evaluates whether SafePaste should expand beyond `https://github.com/*`—starting with **GitLab Issues and Merge Requests**—and how to do so without broad permissions or weakening the privacy and trust guarantees of the GitHub-only build.

## Evidence standard

Following [Research 0009](0009-provider-token-rule-research.md), claims are labeled:

- **Verified:** supported by current official documentation, repository files, or observed behavior.
- **Assumption:** reasonable inference not yet established by direct evidence.
- **Unresolved:** required before implementation, not verified in this research pass.

No live GitLab, Jira, Linear, or forum session was inspected for this memo. No host-specific DOM selectors are invented or assumed.

## 1. Current baseline

**Verified** (`public/manifest.json`, `tests/manifest.test.ts`, `tests/security/boundaries.test.ts`, `src/core/`, `src/adapter/`):

- Manifest V3 extension with **zero API permissions**, no `optional_permissions`, no `host_permissions`, no `optional_host_permissions`, no `background` service worker, no `web_accessible_resources`, and no `externally_connectable`.
- Static content script restricted to `https://github.com/*` running in `"world": "ISOLATED"` at `"document_idle"`.
- Lightweight toolbar status popup (`action.default_popup: "popup.html"`) added in PR #69 (#22).
- `src/core/` is pure TypeScript and already **provider-independent** (no DOM, GitHub, browser, network, or storage dependencies).
- SafePaste's adapter (`src/adapter/editor.ts`, `coordinator.ts`, `replacement.ts`, `session.ts`) assumes:
  - strict, route-scoped allowlists for native `<input>` / `<textarea>` controls (no blanket `textarea` matching and no `contenteditable` editors),
  - non-blocking trusted `paste` events,
  - exact single-macrotask insertion verification (`editor.value === expectedValue`),
  - explicit user-initiated `Redact` / `Dismiss` with 60-second session TTL.

Even on GitHub alone, maintaining accurate route and editor allowlists required live authenticated DOM inspection (PR #49, PR #50, PR #71, PR #72).

## 2. Candidate site ranking

Ranked by expected secret-paste risk, workflow similarity, editor compatibility risk, user demand signal, security/trust impact, and maintenance burden:

| Rank | Site / surface | Secret-paste risk | Editor model & DOM stability | Maintenance / trust cost | Current status & recommendation |
| --- | --- | --- | --- | --- | --- |
| 1 | **GitLab Issues & Merge Requests** (`gitlab.com`) | High (same code-review workflow: logs, CI output, tokens, config snippets) | **Verified** (official GitLab docs): offers both a **Plain text editor** (Markdown textarea) and a **Rich text editor** (WYSIWYG compatible with GitLab Flavored Markdown); users can switch modes and set a default preference. **Unresolved:** exact live DOM selectors, SPA/navigation lifecycle, self-managed domains, and paste transformation behavior. | Medium–high (two editor modes; self-managed instances run varying GitLab versions; no GitLab contributor session currently available in this repo). | **Top candidate if expanding beyond GitHub**, strictly scoped to **Plain text editor** first after live DOM evidence. |
| 2 | **Other Git forges** (e.g., Bitbucket, Codeberg/Gitea) | Medium–high (similar PR/issue workflows) | **Unresolved:** editor markup and self-hosted hostnames vary; smaller shared user base than GitLab (**Assumption**). | Medium–high per host; self-hosted domains complicate host patterns. | **Defer** until GitLab viability is settled. |
| 3 | **Jira / Linear** | Medium–high (incident tickets, stack traces) | **Assumption:** predominantly rich-text / WYSIWYG editors and frequent UI updates that conflict with `editor.value` + `selectionStart`/`selectionEnd` exact-insertion verification. | High (complex editors, dynamic apps, distinct workspace domains). | **Defer** (requires a separate `contenteditable` editing design). |
| 4 | **Developer forums / chat** (e.g., Discourse, Discord, Slack) | Medium (mixed public/private channels) | **Assumption:** mostly custom/rich-text editors, rapid message sending, and higher false-positive noise or user-friction risk. | High (broad trust surface, low fit for paste-only GitHub-style workflow). | **No-go** under the current architecture. |
| — | **Baseline: Remain GitHub-only** | Already covers GitHub Issues, PRs, compare creation, repo/org Discussions, and Releases | **Verified** and actively tested with live DOM evidence. | Lowest (zero new permissions, zero cross-site maintenance). | **Recommended default right now** until demand and live GitLab DOM evidence exist. |

### Official references (GitLab editor model)

- GitLab Rich Text Editor docs (documents switching between **Switch to rich text editing** and **Switch to plain text editing** across Issues, Merge Requests, Epics, Wikis, and Designs): https://docs.gitlab.com/user/rich_text_editor/

## 3. Browser permission & distribution options

Comparing how an additional host (e.g., `https://gitlab.com/*`) could be enabled without `<all_urls>`, global clipboard monitoring, or unrelated cross-site scanning:

| Option | Manifest / permission impact | UX & trust trade-off | Cross-browser / repo impact | Assessment |
| --- | --- | --- | --- | --- |
| **Option A — Separate per-host extension package** (e.g., `SafePaste for GitLab`) | **Zero change** to GitHub SafePaste's `public/manifest.json` (stays permission-free, `https://github.com/*` only). New package declares only its own host match (e.g., `https://gitlab.com/*`), `ISOLATED` world, no API permissions. | Users install only the host they want; clearest install-time disclosure; failure or DOM breakage on one site cannot affect the GitHub build. | Preserves `tests/manifest.test.ts` and `tests/security/boundaries.test.ts` unchanged. Shares pure `src/core/` without complicating release automation for GitHub SafePaste. | **Preferred starting option** if a verified GitLab plain-text prototype is justified. |
| **Option B — Single extension with `optional_host_permissions` + `chrome.scripting.registerContentScripts`** | Requires adding `permissions: ["scripting"]`, `optional_host_permissions` (explicit host list, **not** `<all_urls>`), and opt-in UI/logic (and likely `runtime.onInstalled` re-registration handling after extension updates). | Clean install-time prompt for GitHub-only users, runtime prompt only when opting in. However, introduces broader MV3 API permissions (`scripting`) and a larger trust/review surface. | **Verified** (MDN / Chrome MV3 docs): `registerContentScripts` supports `world: "ISOLATED"` and `persistAcrossSessions: true` (cleared on extension updates); existing tabs need `executeScript`. Requires updating `manifest.test.ts`, `boundaries.test.ts`, and `docs/privacy-and-safety.md`. Also interacts with Firefox/AMO exploration (#66) and popup UI (#22). | **Defer** until a concrete multi-host demand exists and security/privacy boundaries are explicitly reviewed. |
| **Option C — `activeTab` + on-demand injection** | No install-time host warning. | Requires the user to click the extension icon **before** pasting on each tab/navigation; expires on navigation. Poor fit for catching an accidental first paste. | Does not protect the core paste-first workflow automatically. | **No-go** as the primary mechanism. |
| **Baseline — Remain GitHub-only** | None. | Strongest simplicity and trust story; zero extra permission prompts or maintenance overhead. | Zero changes required. | **Recommended default today.** |

### Official references (MV3 permissions & registration)

- Chrome Extensions `optional_host_permissions` / permissions warnings: https://developer.chrome.com/docs/extensions/reference/api/permissions
- MDN `scripting.registerContentScripts()` & `RegisteredContentScript.persistAcrossSessions`: https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/scripting/registerContentScripts
- MDN `optional_host_permissions` (Firefox / Safari MV3): https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/optional_host_permissions

## 4. Proposed architecture (if a second host is approved later)

Keep `src/core/` completely unchanged and split site-specific logic behind explicit, fail-closed host boundaries:

- `src/core/` — **unchanged**; pure TypeScript token detection, range validation, overlap resolution, and secret-free `Finding` metadata.
- `src/adapter/session.ts`, `src/adapter/coordinator.ts`, `src/adapter/replacement.ts` — reusable **only** for hosts/editors verified to use native `<input>` / `<textarea>` with exact post-paste insertion checks and safe value/event sync.
- `src/adapter/hosts/github/` — existing GitHub route classification and editor allowlist (no behavior change).
- `src/adapter/hosts/<host>/` — separate host-specific route classifier and allowlist for each approved site (fail-closed: unknown hosts or routes always return `null` / `false`).
- **User disclosure requirement:** before enabling any non-GitHub host, clearly state that SafePaste reads **plaintext from trusted paste events locally in memory** on that explicitly enabled site only, sends no data over the network, stores nothing persistently, and remains best-effort (redaction ≠ revocation).

## 5. Unresolved GitLab live DOM checklist (prerequisite before any code)

Because no GitLab account/session was inspected for this memo, the following items are **Unresolved** and must be verified on an authenticated `gitlab.com` session before writing any adapter code:

1. **Routes & navigation:** exact `pathname` shapes for creating/viewing/editing Issues and Merge Requests (including nested groups/subgroups and any SPA/Turbo/Vue navigation transitions).
2. **Plain text editor markup:** exact `tagName`, stable `id`/`name`/`data-*` attributes, enclosing `<form>`/container context, and whether title and description are native `<input>`/`<textarea>` elements.
3. **Rich text editor behavior:** confirm that switching to the WYSIWYG editor is cleanly detectable and **excluded** (fail-closed) rather than matched by a generic container selector.
4. **Paste & state synchronization:** confirm trusted `paste` event delivery, newline normalization (`\n` / `\r\n`), exact insertion match against `expectedValue`, and whether `editor.value = ...` + bubbling `input` event updates GitLab's preview/draft/Vue state reliably.
5. **Negative controls:** search/filter bars, branch/label/milestone/assignee pickers, quick-action dropdowns, unrelated forms, and non-Issue/MR routes.
6. **Self-managed scope:** confirm whether v1 targets `https://gitlab.com/*` only (recommended) and leaves self-managed instances out of scope.

## 6. Explicit non-goals & privacy/safety regression checks

Non-goals:
- No `<all_urls>` or wildcard cross-site host permissions.
- No global clipboard reading (`clipboardRead` / `clipboardWrite`), background monitoring, or continuous input scanning.
- No `MAIN` world injection, network requests, telemetry, analytics, or persistent secret storage.
- No generic cross-site `textarea` or `contenteditable` selectors.
- No changes to SafePaste's existing GitHub-only build or `src/core/` rules as part of this research task.

Regression checks required if any future multi-site proposal proceeds:
- The default GitHub SafePaste build continues to pass `tests/manifest.test.ts` and `tests/security/boundaries.test.ts` with zero unauthorized permissions or network/storage APIs.
- Synthetic credentials only in all tests and manual browser checks; no real secrets or unpublished user content recorded.
- Live authenticated browser verification (Warning → Redact, Dismiss, stale-session protection, Preview/Write sync, negative controls) recorded before claiming support.

## 7. Draft follow-on implementation issue (do not open until justified)

Open only if maintainers confirm user demand **and** a contributor with a signed-in GitLab session completes the Section 5 DOM checklist:

- **Title:** `feat(gitlab): prototype standalone SafePaste adapter for GitLab plain-text Issue/MR editors`
- **Scope:**
  - Confirm **Option A** (separate package/manifest scoped to `https://gitlab.com/*`, `world: "ISOLATED"`, zero API permissions) reusing pure `src/core/`.
  - Record live authenticated GitLab DOM metadata for plain-text Issue and Merge Request creation/comment editors and confirm rich-text mode stays excluded.
  - Add reconstructed DOM fixtures, route/selector/negative-control tests, and full coordinator lifecycle tests.
  - Complete a live browser smoke test on `gitlab.com` with synthetic credentials (nothing submitted) and document exact limitations and revocation guidance.
- **Out of scope:** rich-text/WYSIWYG editor support, self-managed GitLab domains, `optional_host_permissions` changes to the GitHub build, and other sites.

## Decision summary

- **Now:** **Keep SafePaste GitHub-only by default.** Do not alter `public/manifest.json`, permissions, or `src/`.
- **If expanding later:** Start with **GitLab plain-text Issues/Merge Requests** using **Option A (separate per-host extension package)** sharing pure `src/core/`, gated on real user demand and completing the live GitLab DOM checklist in Section 5.
- **Re-evaluate Option B** (`optional_host_permissions` + `scripting.registerContentScripts`) only if multiple verified hosts ship and justify a coordinated permission/security-boundary update alongside Firefox/AMO work (#66).
