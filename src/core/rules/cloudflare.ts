import type { DetectorRule, TextRange } from '../types';

/**
 * Regular expression for Cloudflare scannable API credentials.
 *
 * Supported formats (format-only; checksum is not verified):
 * - Global API Key: `cfk_` + 40 alphanumeric characters + 8 hex checksum
 * - User API Token: `cfut_` + 40 alphanumeric characters + 8 hex checksum
 * - Account API Token: `cfat_` + 40 alphanumeric characters + 8 hex checksum
 *
 * Prefixes are case-sensitive. Official Cloudflare pages document this
 * scannable shape and name a CRC32 checksum, but they do not publish the
 * algorithm parameters, hashed input, or checksum encoding. Matching therefore
 * checks only the documented prefix, body, and checksum *shape*.
 *
 * Unsupported:
 * - Legacy unprefixed Global API Keys and 40-character user/account tokens
 * - Wrangler OAuth tokens starting with `cfoat_`
 * - Truncated, overlong, or otherwise invalid body/checksum characters
 *
 * Boundaries:
 * - Negative lookbehind and lookahead on `[A-Za-z0-9_]` prevent matching inside
 *   longer identifiers or overlength strings, following existing Core
 *   conventions for prefixed tokens.
 */
export const CLOUDFLARE_SCANNABLE_TOKEN_REGEX =
  /(?<![A-Za-z0-9_])((?:cfk_|cfut_|cfat_)[A-Za-z0-9]{40}[A-Fa-f0-9]{8})(?![A-Za-z0-9_])/g;

/**
 * Detector rule for Cloudflare scannable API credentials (`cfk_`, `cfut_`, `cfat_`).
 * Yields matched UTF-16 code unit intervals without constructing Finding objects.
 */
export const cloudflareApiTokenRule: DetectorRule = {
  id: 'cloudflare_api_token',
  category: 'cloudflare_api_token',
  mask: 'cf*_••••••••',
  replacementText: '[REDACTED_CLOUDFLARE_TOKEN]',
  *detect(text: string): Iterable<TextRange> {
    const regex = new RegExp(CLOUDFLARE_SCANNABLE_TOKEN_REGEX.source, 'g');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      yield {
        start: match.index,
        end: match.index + match[0].length,
      };
    }
  },
};
