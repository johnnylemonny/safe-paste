import type { DetectorRule, TextRange } from '../types';

/**
 * Regular expression for OpenAI API Keys.
 *
 * Supported formats:
 * - Legacy user keys: `sk-` followed by 48 alphanumeric characters (`[A-Za-z0-9]{48}`).
 *   Disallowing `-` and `_` in legacy keys prevents false positives on other `sk-`
 *   providers (e.g., Anthropic `sk-ant-`, OpenRouter `sk-or-`), kebab-case slugs,
 *   and prefixed UUIDs.
 * - Scoped keys: `sk-proj-`, `sk-svcacct-`, or `sk-admin-` followed by 48-200
 *   URL-safe base64/alphanumeric characters (`[A-Za-z0-9_-]{48,200}`), covering
 *   both early (~56-char) and modern (~164-char) OpenAI keys.
 *
 * Boundaries:
 * - Negative lookbehind and lookahead on `[A-Za-z0-9_-]` prevent matching inside
 *   longer identifiers or overlength strings.
 */
export const OPENAI_API_KEY_REGEX =
  /(?<![A-Za-z0-9_-])sk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{48,200}|[A-Za-z0-9]{48})(?![A-Za-z0-9_-])/g;

/**
 * Detector rule for OpenAI API Keys (`sk-...`, `sk-proj-...`, `sk-svcacct-...`, `sk-admin-...`).
 * Yields matched UTF-16 code unit intervals without constructing Finding objects.
 */
export const openaiApiKeyRule: DetectorRule = {
  id: 'openai_api_key',
  category: 'openai_api_key',
  mask: 'sk-••••••••',
  replacementText: '[REDACTED_OPENAI_KEY]',
  *detect(text: string): Iterable<TextRange> {
    const regex = new RegExp(OPENAI_API_KEY_REGEX.source, 'g');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      yield {
        start: match.index,
        end: match.index + match[0].length,
      };
    }
  },
};
