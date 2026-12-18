# Research 0009: Provider-rule evaluation corpus

- **Status:** Research complete; no production rules added
- **Version:** 1.0.0
- **Date:** 2026-12-18
- **Related Issue:** [#55](https://github.com/necoz-oss/safe-paste/issues/55)
- **Research:** [0009 provider token rule evaluation](0009-provider-token-rule-research.md)

This corpus contains only synthetic, non-functional strings. None of the values were issued by a provider, and none were verified over the network. Official documentation placeholders such as `ASIAIOSFODNN7EXAMPLE` appear only where the research cites a public AWS example.

Some DEFER samples are written in split form, such as `sk_` + `live_` + `SYNTHETIC...`, so the research documents can be published without GitHub secret-scanning push protection treating a synthetic placeholder as a live credential. Local evaluation concatenated those pieces before matching.

The corpus is an evaluation aid for research. It is not a production fixture set and is not executed by CI.

## 1. How to read the expectations

| Column | Meaning |
| --- | --- |
| Current Core | Result of `detect()` with today's `defaultRules` |
| Proposed GO rule | Expected result if the research GO specification were implemented later |
| Ordinary content | Whether a match would incorrectly flag common developer text |

GO specifications used for this evaluation:

- Cloudflare: `(cfk_|cfut_|cfat_)` + 40 alphanumeric characters + 8 hex characters, with `[A-Za-z0-9_]` lookaround boundaries. Checksum is **not** verified.
- AWS `ASIA`: `ASIA` + 16 uppercase alphanumeric characters, same boundaries as the existing `AKIA` rule.
- GitLab default prefix: `glpat-` plus either a 20-character body from `[A-Za-z0-9_-]` or the official routable dotted form. The 20-character alphabet is an evaluation assumption, not a fully published GitLab charset. Custom and instance prefixes are excluded. Trailing sentence punctuation such as `.` remains outside the match.
- PEM: a complete `BEGIN`/`END` block whose label is a private-key label. Public keys, certificates, and CSRs are excluded.

DEFER and NO-GO candidates are included so later work can reuse the same negative cases. They are **not** proposed for matching in the next implementation PR.

## 2. Synthetic sample catalog

### 2.1 Cloudflare scannable credentials (GO)

```text
CF_K=cfk_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA11111111
CF_UT=cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd
CF_AT=cfat_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcddeadbeef
```

These strings follow the official scannable shape: prefix, 40 alphanumeric characters, and 8 hex characters. They are not claimed to have a valid Cloudflare CRC32.

Invalid, truncated, and lookalike Cloudflare strings:

```text
cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abc
cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcdZ
cfut_short
cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcg
cfoat_SYNTHETICNOTAREALWRANGLEROAUTHTOKEN
0123456789abcdef0123456789abcdef01234567
abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN
CLOUDFLARE_API_TOKEN
cfut_
```

### 2.2 AWS temporary Access Key IDs (GO) and pairing (DEFER)

```text
ASIA0123456789ABCDEF
ASIAIOSFODNN7EXAMPLE
AKIA0123456789ABCDEF
asia0123456789abcdef
ASIA0123456789ABCDE
ASIA0123456789ABCDEFG
MY_ASIA0123456789ABCDEF
```

`ASIAIOSFODNN7EXAMPLE` is the public AWS documentation example, not a live key. Pairing samples use the same public AWS example secret and a truncated session-token placeholder:

```text
export AWS_ACCESS_KEY_ID=ASIA0123456789ABCDEF
export AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
export AWS_SESSION_TOKEN=SYNTHETICSESSIONTOKENPLACEHOLDER
```

The unprefixed secret-key example is an official AWS documentation placeholder. Matching that 40-character secret by itself remains **NO-GO**.

### 2.3 GitLab default-prefix access tokens (GO)

Legacy / 20-character synthetic body:

```text
glpat-0123456789abcdefghij
glpat-token-string-here123
```

The second value is structurally similar to GitLab's programmatic `set_token` example. It is not a live token. The legacy alphabet remains partly unresolved; the hyphenated form is included to test that uncertainty.

Synthetic routable form generated with the official source algorithm and a dummy routing payload. This value is not registered with GitLab:

```text
glpat-EREREREREREREREREREREW86MQp1OjEH.01.0w09zyvoh
```

Out-of-scope or invalid GitLab strings:

```text
glpat-
glpat-short
glpat-0123456789abcdefghi
example-glpat-0123456789abcdefghij
customprefix-0123456789abcdefghij
gldt-0123456789abcdefghij
glrt-0123456789abcdefghij
```

### 2.4 PEM private-key blocks (GO, separate multiline work)

Synthetic PKCS#8-shaped block with a non-key Base64 body:

```text
-----BEGIN PRIVATE KEY-----
c3ludGhldGljLW5vdC1hLXJlYWwtcHJpdmF0ZS1rZXk=
-----END PRIVATE KEY-----
```

Encrypted and legacy labels:

```text
-----BEGIN ENCRYPTED PRIVATE KEY-----
c3ludGhldGljLWVuY3J5cHRlZC1ibG9jaw==
-----END ENCRYPTED PRIVATE KEY-----

-----BEGIN RSA PRIVATE KEY-----
c3ludGhldGljLXJzYS1ibG9jaw==
-----END RSA PRIVATE KEY-----

-----BEGIN OPENSSH PRIVATE KEY-----
c3ludGhldGljLW9wZW5zc2gtYmxvY2s=
-----END OPENSSH PRIVATE KEY-----
```

Public and non-secret PEM blocks that must not match a private-key rule:

```text
-----BEGIN PUBLIC KEY-----
c3ludGhldGljLXB1YmxpYy1rZXk=
-----END PUBLIC KEY-----

-----BEGIN CERTIFICATE-----
c3ludGhldGljLWNlcnRpZmljYXRl
-----END CERTIFICATE-----

-----BEGIN CERTIFICATE REQUEST-----
c3ludGhldGljLWNzcg==
-----END CERTIFICATE REQUEST-----
```

Truncated or malformed PEM:

```text
-----BEGIN PRIVATE KEY-----
c3ludGhldGljLW5vdC1hLXJlYWwtcHJpdmF0ZS1rZXk=
```

### 2.5 DEFER candidates

These strings are prefix-shaped placeholders. They are not official complete grammars, because those providers do not publish a full body spec.

```text
sk_ + test_ + SYNTHETICNOTAREALSTRIPEKEY0001
sk_ + live_ + SYNTHETICNOTAREALSTRIPEKEY0001
rk_ + test_ + SYNTHETICNOTAREALSTRIPEKEY0001
rk_ + live_ + SYNTHETICNOTAREALSTRIPEKEY0001
sk_ + org_ + SYNTHETICNOTAREALSTRIPEKEY0001
whsec_ + SYNTHETICNOTAREALWEBHOOKSECRET
xoxb- + 0000000000-0000000000-SYNTHETICNOTAREALTOKEN
xoxp- + 111-222-333- + SYNTHETICUSERTOKENBODY000000000000
xapp- + 1-SYNTHETICNOTAREALAPPTOKEN
xoxe. + xoxb- + 1-SYNTHETICROTATINGBOTTOKEN
xoxe- + 1-SYNTHETICREFRESHTOKEN
hf_ + SYNTHETICNOTAREALHUGGINGFACETOKEN00
hf_oauth_ + SYNTHETICNOTAREALOAUTHTOKEN
sk-ant- + api03- + SYNTHETICNOTAREALANTHROPICKEY000000000000
sk-ant- + admin01- + SYNTHETICNOTAREALADMINKEY000000000000
sk-ant- + api01- + SYNTHETICNOTAREALCOMPLIANCEKEY00000000000
npm_ + 0123456789abcdefghijklmnopqrstuvwxyzABCD
```

Slack's published documentation example is cited in the research document by prefix and segment description, not copied here as a contiguous token.

### 2.6 Public identifiers and ordinary developer content (must stay unmatched)

```text
pk_ + test_ + SYNTHETICPUBLICIDENTIFIER0001
pk_ + live_ + SYNTHETICPUBLICIDENTIFIER0001
cus_SYNTHETICCUSTOMERID
acct_SYNTHETICACCOUNTID
CLOUDFLARE_API_TOKEN=replace-me
GITLAB_TOKEN=
STRIPE_SECRET_KEY=
AWS_ACCESS_KEY_ID=
Please paste a glpat- token only after rotating it.
The docs mention xoxb-, hf_, and sk-ant- prefixes.
-----BEGIN PUBLIC KEY----- is not a private key.
sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
550e8400-e29b-41d4-a716-446655440000
```

## 3. Paste-context cases

### 3.1 Markdown

```markdown
Use `cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd` only in local env files.

```bash
export CLOUDFLARE_API_TOKEN=cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd
```
```

### 3.2 JSON

```json
{
  "cloudflare": "cfk_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA11111111",
  "gitlab": "glpat-0123456789abcdefghij",
  "aws": "ASIA0123456789ABCDEF",
  "stripePublishable": "pk_ + test_ + SYNTHETICPUBLICIDENTIFIER0001"
}
```

### 3.3 Shell commands and environment variables

```shell
curl --header "Authorization: Bearer cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd" \
  "https://api.cloudflare.com/client/v4/user/tokens/verify"

export GITLAB_TOKEN=glpat-0123456789abcdefghij
PRIVATE-TOKEN: glpat-EREREREREREREREREREREW86MQp1OjEH.01.0w09zyvoh
```

### 3.4 URLs and punctuation boundaries

```text
https://user:glpat-0123456789abcdefghij@gitlab.example.com/group/project.git
(cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd)
"ASIA0123456789ABCDEF",
glpat-0123456789abcdefghij.
```

### 3.5 Multiple tokens in one paste

```text
primary=cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd
secondary=cfat_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcddeadbeef
gitlab=glpat-0123456789abcdefghij
aws=ASIA0123456789ABCDEF
github=ghp_syntheticClassicDummyToken1234567890
```

### 3.6 Overlapping or neighboring detection candidates

```text
OpenAI stays distinct: sk-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV
Anthropic-shaped deferral: sk-ant- + api03- + SYNTHETICNOTAREALANTHROPICKEY000000000000
Stripe-shaped deferral: sk_ + live_ + SYNTHETICNOTAREALSTRIPEKEY0001
JWT neighbor: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c
```

The JWT above is the well-known public jwt.io example, not a private credential. A GitLab routable token contains `.` but is not a JWT.

## 4. Current Core evaluation

Evaluated on 2026-12-18 against `defaultRules` with a one-off local script. No production rule was added.

| Sample group | Current Core result |
| --- | --- |
| Cloudflare scannable, truncated, legacy, and `cfoat_` samples | No findings |
| AWS `ASIA` IDs, including the official docs example | No findings |
| Existing AWS `AKIA0123456789ABCDEF` | Matches `aws_access_key_id` |
| GitLab `glpat-` legacy and routable samples | No findings |
| PEM private-key and public-key blocks | No findings |
| Stripe, Slack, Hugging Face, Anthropic, and npm placeholders | No findings |
| Stripe `pk_*` public identifiers | No findings |
| Existing GitHub PAT `ghp_syntheticClassicDummyToken1234567890` | Matches `github_pat_classic` |
| Existing OpenAI legacy synthetic key | Matches `openai_api_key` |
| jwt.io public example | Matches `jwt` |
| Ordinary hashes, UUIDs, env-var names, and prefix mentions | No findings |

Current Core therefore does not already cover the researched candidates, and it does not false-positive on the ordinary-content cases in this corpus.

## 5. Proposed GO-rule evaluation

This section records whether each proposed GO specification can detect the intended synthetic secrets without flagging ordinary developer content. The proposed matchers were run locally for research only and were not committed.

### 5.1 Cloudflare scannable credentials

Detected:

- standalone `cfk_`, `cfut_`, and `cfat_` samples
- Markdown, JSON, shell `Authorization: Bearer`, env assignment, and parenthesized paste
- two Cloudflare tokens in one paste

Rejected:

- truncated body or checksum
- extra trailing alphanumeric character
- checksum containing a non-hex character
- `cfoat_`
- unprefixed 40-character strings and 40-character hex
- env-var name `CLOUDFLARE_API_TOKEN`
- Stripe `pk_*` identifiers

Ordinary developer content such as hashes, UUIDs, and prefix mentions stayed unmatched. A 40-character alphanumeric run without a Cloudflare prefix stayed unmatched.

Residual risk: a synthetic string with the documented shape matches even if its checksum is wrong, because this evaluation follows current GitHub practice and does not require offline CRC verification. Cloudflare documents CRC32, so a later implementation may add optional checksum verification without changing the prefix-and-length contract.

### 5.2 AWS `ASIA` Access Key IDs

Detected:

- `ASIA0123456789ABCDEF`
- official docs example `ASIAIOSFODNN7EXAMPLE`
- quoted and env-assignment forms

Rejected:

- lowercase `asia...`
- 19-character and 21-character variants
- underscore-prefixed `MY_ASIA...`
- unprefixed 40-character secret-key placeholder

Ordinary content stayed unmatched. The same identifier-not-secret caveat as `AKIA` applies: detecting `ASIA` does not prove that the secret access key or session token leaked.

Pairing the ID with nearby secret and session-token lines is out of scope for this GO rule.

### 5.3 GitLab default-prefix access tokens

Detected:

- `glpat-` plus 20 alphanumeric characters
- hyphenated 20-character `set_token`-style body
- synthetic routable token
- Git URL, `PRIVATE-TOKEN` header, env assignment, and trailing sentence period

Rejected:

- bare `glpat-` or short bodies
- 19-character body
- instance prefix `example-glpat-...`
- custom prefix without `glpat-`
- other GitLab families such as `gldt-` and `glrt-`

The current JWT rule did not claim the routable GitLab sample. Ordinary prose that merely mentions `glpat-` stayed unmatched.

Residual risk: the legacy alphabet is not fully specified. A later implementation issue must state the accepted 20-character charset explicitly and keep custom prefixes out of the default rule.

### 5.4 PEM private-key blocks

Detected:

- complete `PRIVATE KEY` block
- `ENCRYPTED PRIVATE KEY`
- legacy `RSA PRIVATE KEY` and `OPENSSH PRIVATE KEY` if those labels are included in the later design

Rejected:

- `PUBLIC KEY`
- `CERTIFICATE`
- `CERTIFICATE REQUEST`
- truncated block with no `END` line

A PEM body of Base64 did not match the JWT rule. Multiline detection is a different rule class from prefixed tokens and must remain a separate implementation.

## 6. DEFER and NO-GO corpus results

Proposed GO rules did not match Stripe, Slack, Hugging Face, Anthropic, npm, `cfoat_`, custom GitLab prefixes, unprefixed Cloudflare strings, or Stripe publishable keys.

Those DEFER samples are intentionally prefix-shaped. Matching them now would require inventing unpublished body bounds. Public `pk_*` keys must remain unmatched even if a later Stripe rule is approved.

## 7. Conclusion

The GO specifications can distinguish the intended synthetic secrets from the ordinary developer content in this corpus. Current Core leaves the new candidate samples unmatched. The next implementation PR should add only Cloudflare scannable credentials and reuse this corpus for positive, negative, boundary, and multi-token tests.
