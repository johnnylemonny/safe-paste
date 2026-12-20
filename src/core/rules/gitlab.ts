import type { DetectorRule, TextRange } from '../types';

const BASE64URL_LENGTH_MODULUS = 4;
const INVALID_BASE64URL_LENGTH_REMAINDER = 1;

/**
 * Detects default-prefix GitLab access tokens. The legacy body alphabet is
 * conservatively limited to ASCII letters, digits, hyphens, and underscores.
 * Routable tokens use the documented Base64URL/version/length/CRC shape;
 * checksum values are not verified.
 */
export const GITLAB_ACCESS_TOKEN_REGEX =
  /(?<![A-Za-z0-9_-])(glpat-(?:[A-Za-z0-9_-]{27,300}\.[0-9a-z]{2}\.[0-9a-z]{9}|[A-Za-z0-9_-]{20}(?![A-Za-z0-9_-]|\.[0-9a-z]{2}\.)))(?![A-Za-z0-9_-]|\.(?=[A-Za-z0-9_-]))/g;

export const gitlabAccessTokenRule: DetectorRule = {
  id: 'gitlab_access_token',
  category: 'gitlab_access_token',
  mask: 'glpat-••••••••',
  replacementText: '[REDACTED_GITLAB_TOKEN]',
  *detect(text: string): Iterable<TextRange> {
    const regex = new RegExp(GITLAB_ACCESS_TOKEN_REGEX.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const body = match[0].slice('glpat-'.length);
      const payload = body.split('.', 1)[0]!;
      if (
        body.includes('.') &&
        payload.length % BASE64URL_LENGTH_MODULUS === INVALID_BASE64URL_LENGTH_REMAINDER
      ) continue;
      yield { start: match.index, end: match.index + match[0].length };
    }
  },
};
