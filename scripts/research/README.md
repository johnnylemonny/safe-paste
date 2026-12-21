# Research evaluation

Reproduce the issue #55 corpus evaluation:

```sh
npx vitest run --config scripts/research/vitest.config.ts
```

This command is optional. It is not part of `npm run check` or CI.

The evaluator loads `scripts/research/corpus.json`, concatenates any split `parts`, then:

1. runs current Core `defaultRules`
2. runs the historical research-only GO matchers in `proposed-go-rules.ts`
3. runs `defaultRules` plus only the remaining unimplemented GO matchers for combined overlap and multi-token cases

It checks expected categories, matched text, and UTF-16 ranges, prints a pass/fail summary, and exits non-zero when an expectation fails. Research matchers are not registered in `defaultRules` and are not included in the extension bundle.

## Transition after a GO candidate is implemented

Issue #55 recorded Current Core as unmatched for the researched candidates. Implemented matchers remain in the isolated proposed-GO pass as historical references and move out of the combined experimental set.

- Keep the original research write-up as the historical baseline.
- Update `currentCore` expectations to the new production Core result. Do not drop cases or weaken negative assertions.
- Keep evaluating the historical research matcher in the isolated proposed-GO pass.
- Move the implemented matcher from `remainingExperimentalGoRules` into `implementedResearchGoRules`. Combined evaluation must not register both the experimental matcher and the production rule.
- PEM private-key detection is now implemented in Core (`pem_private_key`); its historical research matcher remains in `implementedResearchGoRules` and is not duplicated in the combined run.

Cloudflare `cfk_` / `cfut_` / `cfat_` is the first implemented candidate. Its production category is `cloudflare_api_token`. The historical research matcher still reports `cloudflare_scannable`.
