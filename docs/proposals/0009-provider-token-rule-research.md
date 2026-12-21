# Research 0009: Provider token rule evaluation

- **Status:** Research complete. Historical baseline; Cloudflare production detection was added later in issue #58. This document remains the research record and is not rewritten to match later Core results.
- **Version:** 1.1.0
- **Date:** 2026-12-18
- **Related Issue:** [#55](https://github.com/necoz-oss/safe-paste/issues/55)
- **Related Core docs:** [RFC 0004](0004-initial-detection-rules.md), [RFC 0007](0007-openai-and-aws-detection-rules.md), [JWT and database URL detection](0008-jwt-and-database-url-detection.md)
- **Corpus:** [0009 provider-rule evaluation corpus](0009-provider-rule-evaluation-corpus.md)
- **Reproducible evaluation:** `scripts/research/corpus.json`

This document records a research-only evaluation of additional secret-detection candidates. It does not add production rules, change manifests or permissions, introduce network checks, or alter the package version.

SafePaste remains a paste-only, local, best-effort helper. A structural match is not proof that a value is genuine, active, or private. Third-party scanners are treated as non-authoritative. Facts below are labeled **verified**, **assumption**, or **unresolved**.

## 1. Current Core review

### 1.1 Architecture

Core is a pure TypeScript detector:

- `detect()` enforces a 102,400 UTF-16 input budget and a 50-finding cap, validates ranges, constructs secret-free `Finding` metadata, then resolves overlaps.
- Each `DetectorRule` returns UTF-16 ranges only. Replacement labels and masks are static.
- Overlap resolution sorts by start, prefers the longer match, and merges overlapping ranges so coverage is not lost. Adjacent non-overlapping findings stay separate.
- Existing rules are independent modules registered in `src/core/rules/index.ts`. New prefixed-token rules can be added the same way. No architectural change is required for a bounded, single-line token rule.
- UI category labels live in `src/ui/preview.ts`. Unknown categories already fall back to Title Case, but an implementation PR should still add an explicit label.

Current default rules and replacement labels:

| Rule | Category | Replacement |
| --- | --- | --- |
| GitHub Classic / Fine-grained PAT | `github_pat_*` | `[REDACTED_GITHUB_PAT]` |
| GitHub OAuth / App tokens | `github_*_token` | `[REDACTED_GITHUB_TOKEN]` |
| OpenAI API key | `openai_api_key` | `[REDACTED_OPENAI_KEY]` |
| AWS long-term and temporary Access Key IDs (`AKIA` / `ASIA`) | `aws_access_key_id` | `[REDACTED_AWS_KEY]` |
| JWT-like token | `jwt` | `[REDACTED_JWT]` |
| Database URL with credentials | `database_url` | `[REDACTED_DATABASE_URL]` |

### 1.2 Matching conventions that new rules must respect

- Prefer distinctive prefixes plus bounded bodies. Do not add generic high-entropy or unprefixed secret regexes.
- Use linear, bounded patterns. Avoid nested quantifiers.
- Use lookaround boundaries so a match is not taken from inside a longer identifier.
- Do not verify credentials over the network. Optional offline checksums are allowed only when the provider documents them; existing GitHub rules currently do **not** verify CRC32.
- Keep public identifiers out of secret rules. Stripe publishable keys are the explicit example in #55.
- Finding metadata must stay secret-free. Masks remain fixed-width.

### 1.3 Current limitations that affect new providers

- OpenAI matching already rejects hyphenated `sk-` vendors, including Anthropic `sk-ant-...`. A future Anthropic rule would not collide with the current OpenAI rule.
- Stripe keys use underscores (`sk_live_`), so they also miss the OpenAI rule. The synthetic OpenAI tests already treat Stripe-shaped strings as non-matches.
- AWS detection covers long-term `AKIA` and temporary `ASIA` access key IDs. Unprefixed secret access keys and session tokens remain excluded.
- JWT detection can match a JWT-shaped substring. A prefixed token whose body is itself a JWT needs an explicit overlap note if both rules can fire.
- Database URL detection is independent of token prefixes.
- PEM private keys, multiline blocks, and AWS credential pairing are outside current Core.
- Reproducible evaluation of `scripts/research/corpus.json` against current `defaultRules` found **no findings** for the researched candidate samples. Existing GitHub, OpenAI, AWS `AKIA`, and JWT samples in that corpus still match. That result is a synthetic shape check, not proof that live credentials would be detected.

### 1.4 Can new rules be added independently?

Yes, for straightforward prefixed tokens. A new rule file, registration in `defaultRules`, category label, and tests are sufficient.

Keep these separate from simple prefixed-token rules:

- AWS temporary-credential **pairing** with secret keys or session tokens
- Multiline PEM block detection
- Any design that needs surrounding-context proof rather than a distinctive token shape

## 2. Evidence standard

| Label | Meaning |
| --- | --- |
| Verified | Stated by current official provider documentation, an official standard, or official provider source |
| Assumption | Reasonable implementation inference that is not fully specified by the provider |
| Unresolved | Needed for a high-confidence rule, but not established by official evidence |

GitHub secret-scanning partner listings show that a provider participates in scanning. They do **not** publish a normative grammar and are not used here as format authority.

## 3. Candidate research

### 3.1 GitLab access tokens

**Official references**

- [GitLab token overview](https://docs.gitlab.com/security/tokens/)
- [Personal access tokens](https://docs.gitlab.com/user/profile/personal_access_tokens/)
- [Fine-grained personal access tokens](https://docs.gitlab.com/auth/tokens/fine_grained_access_tokens/)
- [Account and limit settings: token prefixes](https://docs.gitlab.com/administration/settings/account_and_limit_settings/)
- [Detected secrets](https://docs.gitlab.com/user/application_security/secret_detection/detected_secrets/)
- [Cells: Routable Tokens](https://handbook.gitlab.com/handbook/engineering/architecture/design-documents/cells/routable_tokens/)
- Official source: [`personal_access_token.rb`](https://gitlab.com/gitlab-org/gitlab/-/blob/master/app/models/personal_access_token.rb), [`routable_token.rb`](https://gitlab.com/gitlab-org/gitlab/-/raw/master/lib/authn/token_field/generator/routable_token.rb)

**Verified**

- Default prefix for personal, project, group, and impersonation access tokens is `glpat-`.
- Administrators can replace the personal-access-token prefix. Project and group tokens inherit that prefix.
- An instance token prefix can be prepended, for example `example-glpat-`. When set, new personal/project/group tokens ignore the personal-access-token prefix setting.
- Other GitLab token types use different prefixes, including `gldt-`, `glrt-` / `glrtr-`, `glcbt-`, `gloas-`, and others.
- GitLab secret detection describes a personal access token as `glpat-` plus a 20-character string. The programmatic-creation docs say the token body must be 20 characters. A docs tutorial uses `glpat-` plus 20 digits.
- Current official PAT source enables `routable_token` with organization and user routing payload. Routable tokens follow `<prefix><base64-payload>.<token-version>.<base64-payload-length><crc32>`.
- Routable-token constraints from the official design doc: Base64URL payload, `.` separators, 2-character token version, 2-character payload length, 7-character CRC32; unprefixed length 40–313; prefix max 20.
- Official source generates the CRC with `Zlib.crc32(...).to_s(36)` padded to 7 characters.

**Legacy and current formats**

- Legacy / non-routable: `glpat-` + 20-character body.
- Current routable: longer dotted form. Official source no longer shows a feature-flag `if:` on the PAT `routable_token` block.
- Fine-grained PATs are documented as personal access tokens; no separate public prefix was found.

**Configurable or undocumented variations**

- Custom PAT prefixes and instance prefixes are verified and instance-specific.
- Legacy body charset is not fully specified in user docs. A GitLab merge-request example included `-` in a non-routable body. Treat the exact legacy alphabet as **unresolved**.
- Whether every self-managed instance currently issues routable PATs is **unresolved**. Both shapes should be assumed live until an implementation issue proves otherwise.

**False-positive / false-negative risks**

- FP: docs placeholders such as `glpat-` plus a short example; custom prefixes that happen to look like other identifiers if matching is broadened.
- FN: custom prefixes, instance prefixes, other GitLab token families, truncated pastes, and a rule that only accepts the 20-character legacy body.

**Overlaps**

- No overlap with current GitHub, OpenAI, AWS `AKIA`, or database URL rules.
- A routable token contains `.` but is not a JWT. JWT detection should not claim a `glpat-` token.

**Practical value:** High for GitLab users. SafePaste currently runs only on GitHub, but developers still paste GitLab tokens into GitHub issues.

**Recommended replacement label:** `[REDACTED_GITLAB_TOKEN]`
**Mask:** `glpat-••••••••`

**Revocation:** Revoke or rotate the token in GitLab user, project, or group access-token settings, then replace it in every consumer. See the [personal access token docs](https://docs.gitlab.com/user/profile/personal_access_tokens/).

**Decision:** **GO** for default-prefix `glpat-` personal/project/group/impersonation tokens, covering both the documented 20-character legacy body and the official routable form. Custom prefixes, instance prefixes, and other GitLab token families are out of scope for the first implementation. The later implementation issue must state the accepted 20-character charset. Corpus evaluation used `[A-Za-z0-9_-]` as an **assumption**, because GitLab's programmatic `set_token` example includes `-`.

**Issue #60 implementation:** Core accepts the documented 20-character legacy body using the corpus assumption `[A-Za-z0-9_-]`, and routable tokens with a 27–300 character Base64URL payload, two lowercase base36 version characters, a dot, and a two-character base36 payload length followed by seven base36 CRC characters. It does not decode payloads or verify CRC32. Token boundaries reject partial matches in longer identifier runs. The rule covers credentials pasted into supported GitHub fields; it does not add GitLab website integration. Exposed tokens should be revoked or rotated in the relevant GitLab user, project, or group settings and replaced in every consumer.

### 3.2 Stripe secret and restricted keys

**Official references**

- [API keys](https://docs.stripe.com/keys)
- [Authentication](https://docs.stripe.com/api/authentication)
- [Restricted API keys](https://docs.stripe.com/keys/restricted-api-keys)
- [Organization API keys](https://docs.stripe.com/keys/organization-api-keys)
- [Webhooks](https://docs.stripe.com/webhooks)

**Verified**

- Publishable keys start with `pk_` and are documented as safe to expose.
- Secret / restricted keys start with `sk_` or `rk_` and must stay confidential.
- Sandbox keys use `*_test_`; live keys use `*_live_`. Documented secret prefixes include `sk_test_`, `sk_live_`, `rk_test_`, and `rk_live_`.
- Organization secret keys use `sk_org_`. Organizations do not have publishable keys. There is no `rk_org_` prefix.
- Webhook signing secrets are separate and start with `whsec_`.
- Test keys still authenticate API calls against sandbox data and are treated as confidential by Stripe.

**Unresolved**

- Stripe does not publish secret-key body length or a normative charset.
- Third-party scanners disagree on body length. Those disagreements are not evidence of Stripe’s format.
- Historical 24-character bodies are **not** treated as current official fact.

**False-positive / false-negative risks**

- FP: publishable `pk_*` keys if a rule is too broad; docs placeholders such as `sk_test_...`; object IDs are different prefixes and should not match.
- FN: future body-length changes; organization keys if omitted; webhook secrets if someone expects API-key coverage.

**Overlaps**

- No overlap with the current OpenAI rule, which requires `sk-` with a hyphen.
- `pk_*` must remain unmatched.

**Practical value:** High. Payment credentials are severe if pasted.

**Recommended replacement label:** `[REDACTED_STRIPE_KEY]`
**Mask:** `sk_live_••••••••` or a family mask such as `stripe_••••••••`

**Revocation:** Expire or rotate the key in the Stripe Dashboard API keys page. Rotation can keep the old key valid for a grace period of up to 7 days. See [API keys](https://docs.stripe.com/keys).

**Decision:** **DEFER**. Prefixes are distinctive and verified, but the undocumented body makes a bounded high-confidence rule an invention unless maintainers later accept an explicit prefix-plus-conservative-body policy. Do not match `pk_*`. Keep `whsec_` out of an API-key rule.

### 3.3 Slack bot, user, and app tokens

**Official references**

- [Tokens](https://docs.slack.dev/authentication/tokens/)
- [Using token rotation](https://docs.slack.dev/authentication/using-token-rotation/)

**Verified**

- Bot tokens begin with `xoxb-`.
- User tokens begin with `xoxp-`.
- App-level tokens begin with `xapp-`.
- Workflow tokens begin with `xwfp-`.
- Rotating bot/user access tokens use an `xoxe.` prefix, with official examples `xoxe.xoxb-...` and `xoxe.xoxp-...`.
- Rotating app-level tokens begin with `xoxe.xapp-`.
- Refresh tokens begin with `xoxe-`.
- User tokens are hyphen-separated; the last segment is the secret. Pre-August-2016 user tokens may have 6- or 10-character secrets; later examples use a 32-character secret. Slack publishes a documentation example with the `xoxp-` prefix and a 32-character final secret segment.
- Configuration tokens and service tokens exist, but official docs reviewed here do not publish their string prefixes.

**Unresolved**

- Slack does not publish a complete grammar: segment counts, ID lengths, secret lengths, or charset for bot and app tokens.
- ID segment lengths appear to vary. Scanner assumptions about 10–13 digit IDs are not official.

**False-positive / false-negative risks**

- FP: matching any `xoxb-` prefix without a bounded body; docs samples with short numeric placeholders.
- FN: rotation variants, workflow tokens, undocumented configuration/service tokens, and evolving ID lengths.

**Overlaps:** None with current Core rules.

**Practical value:** High. Slack tokens often appear in bot and CI snippets.

**Recommended replacement label:** `[REDACTED_SLACK_TOKEN]`

**Revocation:** Revoke with `auth.revoke`, uninstall the app, or rotate credentials in the Slack app settings. Rotation cannot be turned off once enabled.

**Decision:** **DEFER**. Prefixes are verified, but the missing official grammar would force a broad prefix regex. Revisit when Slack publishes a stable format or a dedicated Slack design issue defines conservative bounds from official examples only.

### 3.4 Cloudflare API tokens

**Official references**

- [Token formats](https://developers.cloudflare.com/fundamentals/api/get-started/token-formats/)
- [Cloudflare One predefined DLP profiles](https://developers.cloudflare.com/cloudflare-one/data-loss-prevention/dlp-profiles/predefined-profiles/)
- [Detect Cloudflare API tokens with DLP](https://developers.cloudflare.com/changelog/post/2026-04-14-cloudflare-api-token-detections/)
- [Wrangler commands](https://developers.cloudflare.com/workers/wrangler/commands/general/#auth-token)

**Verified**

- New Global API Keys: `cfk_` + 40 characters + checksum.
- New User API Tokens: `cfut_` + 40 characters + checksum.
- New Account API Tokens: `cfat_` + 40 characters + checksum.
- Existing unprefixed tokens continue to work.
- Pre-2026 Global API Keys: 37–45 character lowercase hex. Pre-2026 user/account tokens: 40-character alphanumeric strings.
- Cloudflare One DLP docs specify the scannable form as prefix + 40 alphanumeric characters + 8-character hex checksum, and say those credentials are validated algorithmically using a checksum.
- The 2026-04-14 DLP changelog says the new credential format uses a structured prefix and a CRC32 checksum suffix.
- The token-formats page says GitHub Secret Scanning verifies a leaked public-repository token using the checksum before notifying Cloudflare.
- Wrangler OAuth access tokens start with `cfoat_`. Official docs do not specify the remainder of that string.
- Every newly created or rolled API key/token uses the scannable format.

**Unresolved**

- The token-formats page says “40 characters” and “checksum” without repeating the DLP charset and checksum width. The DLP page is still official Cloudflare documentation and is used here for those details.
- Official pages reviewed here do **not** publish the CRC32 variant, the exact input bytes, or the checksum encoding. See the checksum comparison below.
- `cfoat_` body, length, charset, and whether it uses the same 40+checksum shape are unresolved. Do not assume the scannable API-token grammar.

**False-positive / false-negative risks**

- FP: matching unprefixed 40-character strings or 37–45 hex strings would hit ordinary hashes and IDs.
- FN: tokens created before the format change; `cfoat_` tokens; truncated pastes.

**Overlaps:** None with current Core rules.

**Practical value:** High for current tokens. Cloudflare designed the new format for scanning.

**Recommended replacement label:** `[REDACTED_CLOUDFLARE_TOKEN]`
**Mask:** `cfut_••••••••` or a family mask `cf*_••••••••`

**Revocation:** Roll or delete the credential in the Cloudflare dashboard, then update Wrangler or CI secrets. Compromised scannable tokens may also be revoked through Cloudflare’s leaked-token program; SafePaste itself never contacts Cloudflare.

**Decision:** **GO** for `cfk_`, `cfut_`, and `cfat_` scannable credentials. **NO-GO** for unprefixed legacy Cloudflare strings. **DEFER** `cfoat_`.

The first implementation should use format-only detection. Offline checksum verification remains a later option only after the algorithm, input, and encoding are established. This research PR does not implement checksum verification.

#### Checksum comparison

| Approach | What it checks | False positives | False negatives | Compatibility / evolution | Complexity and cost |
| --- | --- | --- | --- | --- | --- |
| Format-only | Prefix + documented body/checksum **shape** | Shape-matching placeholders or wrong-checksum lookalikes can match | Misses truncated pastes, pre-2026 unprefixed credentials, and any live token that does not match the chosen shape | Survives unpublished checksum-algorithm details; a later format change can still break the shape | Small regex rule; one linear scan |
| Offline CRC32, if later specified | Format plus a local checksum | Can reject some wrong-checksum lookalikes | A wrong algorithm, input, or encoding would reject genuine tokens | A checksum-width or algorithm change would require a rule update | Extra work per candidate; cheap for paste-sized input, but only if the spec is complete |
| Network or live verification | Whether Cloudflare accepts the credential | Out of scope for SafePaste | Out of scope | Requires contacting Cloudflare | Forbidden by current privacy constraints |

**Verified**

- Official docs publish a checksum suffix and, in the DLP changelog, name CRC32.
- DLP docs publish an 8-character hex checksum after 40 alphanumeric characters.
- Official docs reviewed for this research do not publish the CRC32 polynomial, initialization, reflection, or final XOR; whether the hashed input is the 40-character body, the prefix plus body, or another span; or whether the hex suffix is uppercase, lowercase, or mixed.

**Assumption**

- Format-only matching of the DLP shape is sufficient for a first SafePaste rule, consistent with current GitHub rules that also do not verify CRC32.
- A generic CRC32 helper is **not** assumed sufficient. IEEE / zlib CRC32 is a common default, but Cloudflare has not published enough detail to treat that choice as verified.

**Unresolved**

- Exact checksum algorithm parameters.
- Exact checksum input.
- Exact checksum encoding, including hex case.
- Whether every currently issued scannable credential still uses the same CRC32 suffix described in the 2026-04-14 changelog.

Third-party scanners are non-authoritative and are not used here to invent the missing checksum specification. If a later implementation wants checksum verification, it must first establish those details from official Cloudflare documentation or source.

### 3.5 Hugging Face access tokens

**Official references**

- [User access tokens](https://huggingface.co/docs/hub/security-tokens)
- Official client source: [`huggingface.js` `checkAccessToken`](https://github.com/huggingface/huggingface.js/blob/main/packages/hub/src/utils/checkCredentials.ts)
- Official client docs: [`AccessToken` is `hf_${string}`](https://huggingface.co/docs/huggingface.js/hub/modules)

**Verified**

- User-facing docs show the placeholder `hf_...`.
- Official JS client code requires a token to start with `hf_`.
- Official docs also mention OAuth access tokens `hf_oauth_...` and organization tokens in client redaction notes (`api_org_...`).
- Fine-grained, read, and write user tokens share the user-access-token flow.

**Unresolved**

- Official docs and client source do not publish body length or charset.
- Third-party claims of `hf_` + 34 letters are not official evidence.

**False-positive / false-negative risks**

- FP: any unbounded `hf_` matcher; identifiers that merely start with `hf_`.
- FN: if the real body is longer or uses a different alphabet than a guessed rule.

**Overlaps:** None with current Core rules.

**Practical value:** Medium to high for ML discussions.

**Recommended replacement label:** `[REDACTED_HUGGINGFACE_TOKEN]`

**Revocation:** Delete or refresh the token at Hugging Face Access Tokens settings. Anyone can also submit a leaked token to Hugging Face’s revoke endpoint; SafePaste must not do that.

**Decision:** **DEFER**. Prefix-only matching is too weak for SafePaste’s false-positive bar.

### 3.6 Anthropic API keys

**Official references**

- [Get your Claude API key](https://platform.claude.com/docs/en/get-api-key)
- [Developer API keys](https://platform.claude.com/docs/en/manage-claude/api-keys)
- [Admin API keys](https://platform.claude.com/docs/en/manage-claude/admin-api-keys)
- [Compliance API access](https://platform.claude.com/docs/en/manage-claude/compliance-api-access)
- [CLI authentication](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/authentication)

**Verified**

- Docs use placeholders `sk-ant-...`.
- Claude API keys start with `sk-ant-api03-`.
- Console Admin API keys start with `sk-ant-admin01-`.
- Enterprise / Compliance Access Keys start with `sk-ant-api01-`.
- Keys are shown once and sent as `x-api-key` or `Authorization: Bearer`.

**Unresolved**

- Official docs do not publish body length, charset, or a required suffix.
- Third-party claims such as 93 body characters ending in `AA` are not official evidence.
- Additional key types listed by GitHub scanning (service-account, user, session) are not fully specified in the Anthropic pages reviewed here.

**False-positive / false-negative risks**

- FP: matching `sk-ant-` plus a short placeholder.
- FN: undocumented sibling prefixes or future body changes.

**Overlaps**

- Current OpenAI rule already excludes `sk-ant-...`. A later Anthropic rule should keep that separation.

**Practical value:** High for current developer workflows.

**Recommended replacement label:** `[REDACTED_ANTHROPIC_KEY]`

**Revocation:** Delete the key in Claude Console or claude.ai organization settings, then issue a replacement. Admin and compliance keys are deleted from their own key pages.

**Decision:** **DEFER**. Versioned prefixes are verified, but body grammar is not.

### 3.7 npm granular access tokens

**Official references**

- [About access tokens](https://docs.npmjs.com/about-access-tokens/)
- [Creating and viewing access tokens](https://docs.npmjs.com/creating-and-viewing-access-tokens/)
- [Announcing npm’s new access token format](https://blog.github.com/security/announcing-npms-new-access-token-format/)
- [Behind GitHub’s new authentication token formats](https://github.blog/engineering/platform-security/behind-githubs-new-authentication-token-formats/)

**Verified**

- As of November 2025, only granular access tokens are supported. Legacy tokens were removed.
- Current npm docs still describe an access token as “a hexadecimal string.”
- The 2021 GitHub/npm announcement says new npm tokens start with `npm`, use `_` as the delimiter, follow GitHub’s token format, and end with a 6-character Base62 CRC32 checksum.
- Older CLI docs displayed abbreviated values such as `npm_1f…`.
- UUID-format npm tokens were the previous format.

**Unresolved**

- Current npm docs do not restate the `npm_` grammar, body length, or charset.
- “Follow GitHub’s token format” strongly suggests a 36-character Base62 body, but npm has not published that length as a current normative rule.
- Whether any still-valid tokens exist outside the `npm_` form after the November 2025 removal is unresolved. Do not match bare UUIDs.

**False-positive / false-negative risks**

- FP: package names or identifiers containing `npm_`; UUID strings if legacy matching is added.
- FN: if current tokens no longer use the 2021 body length.

**Overlaps:** None with current Core rules. Distinct from `github_pat_`.

**Practical value:** High for package-publish accidents.

**Recommended replacement label:** `[REDACTED_NPM_TOKEN]`

**Revocation:** Delete the token on the npm Access Tokens page or with `npm token revoke`, then update `.npmrc` / CI secrets.

**Decision:** **DEFER** until npm’s current docs or official source reconfirm the live string format. The 2021 announcement is useful history, not a complete current spec.

### 3.8 AWS temporary credentials

**Implementation status:** `ASIA` access key ID detection was implemented in Core for Issue #59. The original research decision and format analysis below remain the rationale; the current production rule shares the existing AWS finding type, mask, redaction, and `[A-Za-z0-9_]` boundaries.

**Official references**

- [Programmatic access](https://docs.aws.amazon.com/IAM/latest/UserGuide/security-creds-programmatic-access.html)
- [Secure access keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/securing_access-keys.html)
- [GetAccessKeyInfo](https://docs.aws.amazon.com/STS/latest/APIReference/API_GetAccessKeyInfo.html)
- [Request temporary credentials](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_temp_request.html)
- Existing SafePaste AWS rule: [RFC 0007](0007-openai-and-aws-detection-rules.md)

**Verified**

- Access Key IDs beginning with `AKIA` are long-term credentials.
- Access Key IDs beginning with `ASIA` are temporary STS credentials.
- Official examples use 20-character IDs such as `AKIAIOSFODNN7EXAMPLE` and `ASIAIOSFODNN7EXAMPLE`.
- Temporary credentials include an access key ID, a secret access key, and a session token.
- An access key ID is an identifier, not the secret. Existing SafePaste docs already say detecting an `AKIA` ID does not prove the secret leaked.
- IAM API length constraints of 16–128 are validation bounds, not the issued ID format.

**Assumption, consistent with the existing `AKIA` rule**

- Issued IDs are `ASIA` plus 16 uppercase alphanumeric characters. Official narrative docs reviewed in this pass identify the `ASIA` prefix and 20-character examples; they do not add a separate charset paragraph beyond those examples and the existing `AKIA` rule’s uppercase alphanumeric body.

**Unresolved / out of first-rule scope**

- Pairing an `ASIA` ID with a nearby secret or session token.
- Detecting unprefixed 40-character secret access keys.
- Detecting session tokens, which are long, variable, and not distinctively prefixed in a paste-safe way.

**False-positive / false-negative risks**

- FP: same class as current `AKIA` detection; example IDs in AWS docs can match.
- FN: secret-only pastes; expired temporary credentials still look like IDs.

**Overlaps:** Same family as the existing AWS `AKIA` rule. No overlap with `AKIA` itself.

**Practical value:** Medium to high. Temporary keys appear in CLI output, but expire. The ID-only caveat remains.

**Recommended replacement label:** `[REDACTED_AWS_KEY]` to stay consistent with the existing AWS ID rule, or `[REDACTED_AWS_TEMP_KEY]` if the UI should distinguish temporary IDs.

**Revocation:** Temporary credentials expire. If exposure is possible, revoke the issuing role session where supported, rotate any long-term keys that minted them, and review CloudTrail.

**Decision:** **GO** for `ASIA` access key IDs, using the same identifier-not-secret warning as `AKIA`. **DEFER** credential pairing. **NO-GO** for unprefixed secret access keys.

### 3.9 PEM private-key blocks

**Official references**

- [RFC 7468](https://www.rfc-editor.org/rfc/rfc7468.html)
- Existing design note: PEM was listed as a later P0 candidate in [`docs/design.md`](../design.md)

**Verified**

- A PEM block starts with `-----BEGIN `, a label, and `-----`, and ends with `-----END `, the same label, and `-----`.
- Encapsulation uses exactly five hyphens. Labels are case-sensitive and uppercase in the RFC.
- `PRIVATE KEY` is the PKCS#8 / OneAsymmetricKey label. `ENCRYPTED PRIVATE KEY` is the encrypted form.
- Public labels such as `CERTIFICATE` and public-key blocks are not private keys.
- Legacy OpenSSL labels such as `RSA PRIVATE KEY`, `EC PRIVATE KEY`, and `DSA PRIVATE KEY` remain in common use. OpenSSH uses `OPENSSH PRIVATE KEY`.
- Blocks are usually multiline Base64, but RFC parsers must handle other wrapping.

**Unresolved / design work**

- Which legacy labels to include in v1.
- Whether to require a matching END label.
- How to treat truncated blocks, CRLF, Markdown fences, and keys split across paste transformations.
- SafePaste’s 102,400 input budget is usually enough for one key, but a large paste of logs plus a key can hit the limit and skip detection.

**Issue #61 implementation:** Production Core supports exactly `PRIVATE KEY`, `ENCRYPTED PRIVATE KEY`, `RSA PRIVATE KEY`, `EC PRIVATE KEY`, `DSA PRIVATE KEY`, and `OPENSSH PRIVATE KEY`. Boundaries require exactly five hyphens and matching labels. Complete multiline blocks with a non-empty structurally plausible body are detected with LF or CRLF line endings, including inside Markdown fences. Legacy labels are explicit textual support, not claims that RFC 7468 standardizes them. Matching is bounded and structural; no cryptographic parsing or functional-key check is performed. Nested, malformed, truncated, collapsed one-line and unsupported labels remain out of scope. Exposed material should prompt replacement of the key pair, removal of the old public key from trusted locations, and certificate revocation where applicable.

**False-positive / false-negative risks**

- FP: documentation that pastes a complete example private key; public keys if labels are too broad.
- FN: one-line collapsed PEM, missing END lines, PPK or other non-PEM private-key formats.

**Overlaps:** None with current token rules. A PEM body is not a JWT.

**Practical value:** High. Private keys are frequently pasted into issues.

**Recommended replacement label:** `[REDACTED_PRIVATE_KEY]`
**Mask:** `-----BEGIN •••• KEY-----`

**Revocation:** Replace the key pair, revoke the old public key or certificate everywhere it is trusted, and rotate dependent credentials.

**Decision:** **GO** as a separate multiline implementation, not as a prefixed-token rule. Public keys, certificates, and CSRs must not match.

## 4. Evaluation matrix

Scoring: 5 is best for confidence, impact, and low FP risk; 5 is worst for complexity and maintenance. Provider count is not a ranking goal. The scores below are unchanged from the original research pass.

Research priority and implementation order are separate:

- **Research priority** uses detection confidence, then security impact, then false-positive risk.
- **Implementation order** uses incremental delivery, implementation complexity, regression risk, and maintenance cost.

| Candidate | Decision | Confidence | Impact | FP risk | Complexity | Maintenance | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cloudflare `cfk_` / `cfut_` / `cfat_` | **GO** | 5 | 4 | 5 | 2 | 2 | Best documented new token format |
| AWS `ASIA` Access Key ID | **GO** | 4 | 3 | 4 | 1 | 1 | Same family as existing `AKIA`; ID is not the secret |
| GitLab default `glpat-` access tokens | **GO** | 4 | 4 | 4 | 3 | 3 | Must cover legacy and routable forms |
| PEM private-key blocks | **GO** | 4 | 5 | 4 | 4 | 3 | Multiline; separate design and tests |
| Stripe `sk_` / `rk_` secret keys | **DEFER** | 3 | 5 | 4 | 3 | 3 | Prefixes verified; body unpublished |
| Anthropic `sk-ant-...` keys | **DEFER** | 3 | 5 | 4 | 3 | 3 | Prefixes verified; body unpublished |
| Slack `xoxb-` / `xoxp-` / `xapp-` | **DEFER** | 2 | 5 | 3 | 4 | 4 | Prefixes verified; grammar unpublished |
| npm granular tokens | **DEFER** | 2 | 4 | 3 | 2 | 3 | Current npm docs conflict with 2021 format post |
| Hugging Face `hf_` tokens | **DEFER** | 2 | 4 | 3 | 2 | 3 | Official docs publish only the prefix |
| Cloudflare `cfoat_` | **DEFER** | 2 | 3 | 3 | 3 | 3 | Prefix only |
| AWS credential pairing | **DEFER** | 2 | 4 | 2 | 5 | 4 | Needs proximity semantics |
| AWS unprefixed secret keys | **NO-GO** | 1 | 4 | 1 | 2 | 3 | 40-character secrets collide with ordinary strings |
| Cloudflare legacy unprefixed keys | **NO-GO** | 1 | 3 | 1 | 2 | 3 | Hex / 40-character strings are not distinctive |
| GitLab custom / instance prefixes | **NO-GO** as a default rule | 1 | 2 | 1 | 4 | 5 | Prefix is administrator-defined |
| Stripe `pk_*` publishable keys | **NO-GO** | 5 | 1 | 1 if warned | 1 | 1 | Public identifiers; must not warn |

### GO research priority

Using the unchanged scores, confidence first, then impact, then FP risk:

1. **Cloudflare scannable credentials** — confidence 5, impact 4, FP risk 5. Highest new-provider detection confidence.
2. **PEM private keys** — confidence 4, impact 5, FP risk 4. Highest remaining security impact among GO items.
3. **GitLab default-prefix access tokens** — confidence 4, impact 4, FP risk 4.
4. **AWS `ASIA` IDs** — confidence 4, impact 3, FP risk 4. An ID is weaker evidence of a leaked secret than a private key or token.

Complexity and maintenance are recorded in the matrix, but they are not research-priority keys.

### Implementation order

The recommended implementation order is intentionally different from research priority:

1. [#58](https://github.com/necoz-oss/safe-paste/issues/58) — Cloudflare scannable credentials. Highest research priority and still a small prefixed-token change.
2. [#59](https://github.com/necoz-oss/safe-paste/issues/59) — AWS `ASIA` Access Key IDs. Lowest complexity and maintenance; same family as the existing `AKIA` rule.
3. [#60](https://github.com/necoz-oss/safe-paste/issues/60) — GitLab default-prefix access tokens. Still a prefixed-token rule, but two live shapes raise implementation and maintenance cost.
4. [#61](https://github.com/necoz-oss/safe-paste/issues/61) — PEM private-key blocks. Highest remaining research impact, but multiline detection is a different rule class with higher complexity and regression risk.

AWS `ASIA` is implemented before PEM and GitLab because it is the smallest incremental delivery after Cloudflare, not because its research-priority score is higher. PEM stays last because it needs separate multiline semantics, not because its impact score was reduced.

## 5. Recommended next implementation PR

Implement **Cloudflare scannable API credentials only**:

- Detect `cfk_`, `cfut_`, and `cfat_` plus 40 alphanumeric characters and an 8-character hex checksum.
- Use format-only matching. Do not add production checksum verification until the CRC32 algorithm, input, and encoding are established.
- Do not detect unprefixed legacy keys.
- Do not detect `cfoat_` until Cloudflare documents that format.
- Do not add network verification.
- Reuse existing Core registration, overlap handling, and secret-free findings.
- Reuse `scripts/research/corpus.json` for positive, negative, boundary, overlap, and multi-token cases.

Follow with AWS `ASIA` IDs as a separate small AWS-family PR. Keep GitLab, PEM, pairing, and all DEFER candidates out of that first PR.

## 5.1 Reproducing the research evaluation

```sh
npx vitest run --config scripts/research/vitest.config.ts
```

That command loads `scripts/research/corpus.json`, evaluates current Core and the isolated research GO matchers, checks categories and UTF-16 ranges, prints a pass/fail summary, and exits non-zero on expectation failure. The command is optional and is not part of `npm run check` or CI. Research matchers live under `scripts/research/` and are not registered in `defaultRules` or included in the extension bundle.

The synthetic evaluation shows whether the documented shapes match the corpus. It does not prove that a matched string is a live credential, and it does not verify Cloudflare checksums.

## 6. Follow-up implementation issues

Existing issues were checked before these were opened. None already covered these Core provider rules. Issue #56 is adapter/site support, not Core token rules.

The table below is implementation order, not research priority.

| Implementation order | Issue | Scope |
| --- | --- | --- |
| 1 | [#58](https://github.com/necoz-oss/safe-paste/issues/58) | Cloudflare scannable `cfk_` / `cfut_` / `cfat_` credentials |
| 2 | [#59](https://github.com/necoz-oss/safe-paste/issues/59) | AWS temporary `ASIA` Access Key IDs |
| 3 | [#60](https://github.com/necoz-oss/safe-paste/issues/60) | GitLab default-prefix `glpat-` access tokens |
| 4 | [#61](https://github.com/necoz-oss/safe-paste/issues/61) | PEM private-key blocks |

AWS credential pairing remains deferred and is not included in #59. PEM detection remains separate from the prefixed-token issues.

## 7. Constraints preserved

- No production detection rules in this research change
- No manifest or permission changes
- No network, telemetry, clipboard polling, or secret storage
- No live credential verification
- Synthetic examples only
- No generic secret regexes
- No runtime dependencies
- No package-version change
- No new supported websites or editors
