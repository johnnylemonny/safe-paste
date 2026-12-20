# RFC 0007: OpenAI API Key & AWS Access Key ID Detection Rules

- **Status:** Proposed
- **Author:** johnnylemonny (Webilo)
- **Related Issue:** [#20](https://github.com/necoz-oss/safe-paste/issues/20)
- **Related Core API:** [RFC 0003](0003-core-detection-and-redaction-api.md)
- **Related Initial Rules:** [RFC 0004](0004-initial-detection-rules.md)

---

## 1. Summary

This proposal extends SafePaste's default detection rule set in `src/core/rules/` to cover two high-risk developer credential formats commonly exposed in GitHub discussions, logs, and environment snippets:
1. **OpenAI API Keys** (`openai_api_key`)
2. **AWS Access Key IDs** (`aws_access_key_id`)

Both rules follow the centralized finding metadata contract (#16), return only validated `TextRange` offsets, use linear-time regular expressions without nested quantifiers, and focus heavily on minimizing false positives.

---

## 2. Token Grammars and False-Positive Controls

### 2.1 OpenAI API Key (`openai_api_key`)

- **Category:** `openai_api_key`
- **Mask:** `sk-••••••••`
- **Replacement Text:** `[REDACTED_OPENAI_KEY]`
- **Regular Expression:**
  ```regex
  (?<![A-Za-z0-9_-])sk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{48,200}|[A-Za-z0-9]{48})(?![A-Za-z0-9_-])
  ```
- **False-Positive Rationale:**
  - **Legacy branch (`sk-[A-Za-z0-9]{48}`):** Requires exactly 48 alphanumeric characters with no `-` or `_`. This avoids matching other `sk-` providers (such as Anthropic `sk-ant-...`, OpenRouter `sk-or-...`, or Stripe `sk-live-...`), kebab-case branch/slug names, and prefixed UUIDs.
  - **Scoped branch (`sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{48,200}`):** Matches modern OpenAI project, service account, and admin keys (spanning both early ~56-character and modern ~164-character formats) while rejecting short identifiers.
  - **Boundary guards (`(?<![A-Za-z0-9_-])` / `(?![A-Za-z0-9_-])`):** Prevent partial matches inside longer identifiers or overlength strings.
  - **ReDoS immunity:** Disjoint branches (the scoped branch requires a known prefix + `-`, while the legacy branch forbids `-`) ensure deterministic linear-time scanning.

---

### 2.2 AWS Access Key ID (`aws_access_key_id`)

- **Category:** `aws_access_key_id`
- **Mask:** `AKIA••••••••` (shared fixed mask for both prefixes)
- **Replacement Text:** `[REDACTED_AWS_KEY]`
- **Regular Expression:**
  ```regex
  (?<![A-Za-z0-9_])((?:AKIA|ASIA)[A-Z0-9]{16})(?![A-Za-z0-9_])
  ```
- **False-Positive Rationale:**
  - Targets long-term IAM access key IDs starting with `AKIA` and temporary STS access key IDs starting with `ASIA`, each followed by exactly 16 uppercase alphanumeric characters (20 UTF-16 code units total).
  - Both prefixes reuse one finding type, mask, and replacement. An access key ID is an identifier, not the associated secret access key or session token; detection alone does not establish that the full temporary credential set or key pair was exposed.
  - Unprefixed 40-character AWS Secret Access Keys are intentionally excluded due to high false-positive rates on arbitrary hashes and random tokens.
  - Boundary guards include `_` (`(?<![A-Za-z0-9_])` / `(?![A-Za-z0-9_])`), consistent with `github_pat.ts`, to avoid matching substrings of constant names such as `MY_AKIA...` and `MY_ASIA...`.
  - Unprefixed secret access keys and standalone session tokens remain excluded. If an associated secret may have been exposed, investigate and revoke it with AWS; an ID match by itself is not proof of compromise.

---

## 3. UI Presentation

`src/ui/preview.ts` maps both categories in `CATEGORY_LABELS`:
- `openai_api_key` → `OpenAI API Key`
- `aws_access_key_id` → `AWS Access Key ID`

---

## 4. Synthetic Test Matrix

All tests in `tests/core/rules/openai.test.ts` and `tests/core/rules/aws.test.ts` use strictly synthetic, non-functional test strings in accordance with [Privacy and Safety Requirements](../privacy-and-safety.md#4-synthetic-test-data-policy).
