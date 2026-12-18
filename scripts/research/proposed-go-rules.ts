import type { DetectorRule, TextRange } from '../../src/core/types';

/**
 * Research-only GO matchers for issue #55.
 * These rules are not registered in defaultRules and are not bundled.
 *
 * When a candidate is implemented in production Core, keep its historical
 * research matcher for the isolated proposed-GO evaluation, and move it out of
 * `remainingExperimentalGoRules`. Combined evaluation then uses production
 * `defaultRules` plus only the still-unimplemented matchers, so an implemented
 * provider is not registered twice.
 */

function regexRule(
  id: string,
  category: string,
  mask: string,
  replacementText: string,
  regex: RegExp,
): DetectorRule {
  return {
    id,
    category,
    mask,
    replacementText,
    *detect(text: string): Iterable<TextRange> {
      const scanner = new RegExp(regex.source, 'g');
      let match: RegExpExecArray | null;
      while ((match = scanner.exec(text)) !== null) {
        yield { start: match.index, end: match.index + match[0].length };
      }
    },
  };
}

export const cloudflareScannableRule = regexRule(
  'research_cloudflare_scannable',
  'cloudflare_scannable',
  'cf*_••••••••',
  '[REDACTED_CLOUDFLARE_TOKEN]',
  /(?<![A-Za-z0-9_])((?:cfk_|cfut_|cfat_)[A-Za-z0-9]{40}[A-Fa-f0-9]{8})(?![A-Za-z0-9_])/g,
);

export const awsAsiaAccessKeyIdRule = regexRule(
  'research_aws_asia_access_key_id',
  'aws_asia_access_key_id',
  'ASIA••••••••',
  '[REDACTED_AWS_KEY]',
  /(?<![A-Za-z0-9_])(ASIA[A-Z0-9]{16})(?![A-Za-z0-9_])/g,
);

export const gitlabAccessTokenRule = regexRule(
  'research_gitlab_access_token',
  'gitlab_access_token',
  'glpat-••••••••',
  '[REDACTED_GITLAB_TOKEN]',
  /(?<![A-Za-z0-9_-])(glpat-(?:[A-Za-z0-9_-]{20}|[A-Za-z0-9_-]{27,300}\.[0-9a-z]{2}\.[0-9a-z]{9}))(?![A-Za-z0-9_-])/g,
);

const PEM_PRIVATE_LABELS = [
  'ENCRYPTED PRIVATE KEY',
  'OPENSSH PRIVATE KEY',
  'RSA PRIVATE KEY',
  'EC PRIVATE KEY',
  'DSA PRIVATE KEY',
  'PRIVATE KEY',
] as const;

export const pemPrivateKeyRule: DetectorRule = {
  id: 'research_pem_private_key',
  category: 'pem_private_key',
  mask: '-----BEGIN •••• KEY-----',
  replacementText: '[REDACTED_PRIVATE_KEY]',
  *detect(text: string): Iterable<TextRange> {
    for (const label of PEM_PRIVATE_LABELS) {
      const begin = `-----BEGIN ${label}-----`;
      const end = `-----END ${label}-----`;
      let from = 0;
      while (from < text.length) {
        const start = text.indexOf(begin, from);
        if (start < 0) {
          break;
        }
        const endStart = text.indexOf(end, start + begin.length);
        if (endStart < 0) {
          break;
        }
        const rangeEnd = endStart + end.length;
        yield { start, end: rangeEnd };
        from = rangeEnd;
      }
    }
  },
};

/** Historical research matchers whose production rules now live in defaultRules. */
export const implementedResearchGoRules: readonly DetectorRule[] = [
  cloudflareScannableRule,
];

/** Remaining research-only GO matchers that are not yet production rules. */
export const remainingExperimentalGoRules: readonly DetectorRule[] = [
  awsAsiaAccessKeyIdRule,
  gitlabAccessTokenRule,
  pemPrivateKeyRule,
];

export const proposedGoRules: readonly DetectorRule[] = [
  ...implementedResearchGoRules,
  ...remainingExperimentalGoRules,
];
