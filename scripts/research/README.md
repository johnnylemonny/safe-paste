# Research evaluation

Reproduce the issue #55 corpus evaluation:

```sh
npx vitest run --config scripts/research/vitest.config.ts
```

This command is optional. It is not part of `npm run check` or CI.

The evaluator loads `scripts/research/corpus.json`, concatenates any split `parts`, then:

1. runs current Core `defaultRules`
2. runs the research-only GO matchers in `proposed-go-rules.ts`
3. runs `defaultRules` plus those GO matchers for combined overlap and multi-token cases

It checks expected categories, matched text, and UTF-16 ranges, prints a pass/fail summary, and exits non-zero when an expectation fails. The GO matchers are not registered in `defaultRules` and are not included in the extension bundle.
