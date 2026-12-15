import type { DetectorRule, TextRange } from '../types';

/**
 * GitHub authentication token detection.
 *
 * Evidence (official docs / changelogs; not live validation):
 * - Prefix table: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github#githubs-token-formats
 * - Opaque 40-char family (`ghp_`/`gho_`/`ghu_`/`ghs_`/`ghr_` + 36 Base62):
 *   https://github.blog/engineering/platform-security/behind-githubs-new-authentication-token-formats/
 * - Stateless installation tokens `ghs_APPID_JWT` (~520 chars, two dots):
 *   https://github.blog/changelog/2026-04-24-notice-about-upcoming-new-format-for-github-app-installation-tokens/
 *   https://github.blog/changelog/2026-05-15-github-app-installation-tokens-per-request-override-header/
 *
 * Uncertainties / unsupported here:
 * - CRC32 checksum in the last 6 opaque characters is not verified offline.
 * - GitHub’s permissive suggested matcher `ghs_[A-Za-z0-9.\\-_]{36,}` is not used
 *   (too broad for paste warning UX).
 * - Opaque bodies use `[A-Za-z0-9]` (Base62) to match existing `ghp_` rules; the
 *   2021 changelog also mentioned `_`, but the engineering post specifies Base62.
 * - Planned future user-to-server format changes (e.g. Copilot flows) are out of scope.
 * - SafePaste never checks whether a token is active or revoked.
 */

/**
 * Regular expression for GitHub Classic Personal Access Tokens.
 *
 * Structure:
 * - Prefix: 'ghp_'
 * - Payload: 36 alphanumeric characters (Base62: [A-Za-z0-9])
 * - Total length: 40 UTF-16 code units
 *
 * Boundaries:
 * - Negative lookbehind and lookahead on [A-Za-z0-9_] prevent matching inside
 *   longer identifiers (e.g. `commit_ghp_...` or 45-character strings).
 */
export const GITHUB_PAT_CLASSIC_REGEX =
  /(?<![A-Za-z0-9_])(ghp_[A-Za-z0-9]{36})(?![A-Za-z0-9_])/g;

/**
 * Regular expression for GitHub Fine-grained Personal Access Tokens.
 *
 * Structure:
 * - Prefix: 'github_pat_'
 * - Payload: 82 characters (typically 22 alnum + '_' + 59 alnum, or [A-Za-z0-9_]{82})
 * - Total length: 93 UTF-16 code units
 *
 * Boundaries:
 * - Negative lookbehind and lookahead on [A-Za-z0-9_] prevent matching inside
 *   longer identifiers or trailing garbage.
 */
export const GITHUB_PAT_FINE_GRAINED_REGEX =
  /(?<![A-Za-z0-9_])(github_pat_[A-Za-z0-9_]{82})(?![A-Za-z0-9_])/g;

/** OAuth access token: gho_ + 36 Base62 (40 total). */
export const GITHUB_OAUTH_ACCESS_TOKEN_REGEX =
  /(?<![A-Za-z0-9_])(gho_[A-Za-z0-9]{36})(?![A-Za-z0-9_])/g;

/** GitHub App user access token: ghu_ + 36 Base62 (40 total). */
export const GITHUB_APP_USER_TOKEN_REGEX =
  /(?<![A-Za-z0-9_])(ghu_[A-Za-z0-9]{36})(?![A-Za-z0-9_])/g;

/**
 * Legacy opaque GitHub App installation token: ghs_ + 36 Base62 (40 total).
 *
 * Trailing boundary is stricter than other opaque GitHub families (`gho_`/`ghu_`/`ghr_`):
 * reject continuation with `.` or `-` as well as `[A-Za-z0-9_]`.
 *
 * Rationale: GitHub documents both opaque `ghs_` tokens and `ghs_APPID_JWT`, and its
 * own suggested installation matcher includes `.` / `-` in the body charset. Matching
 * only the first 40 characters of `ghs_` + 36 alnum + `-extra` / `.extra` would
 * partially redact an ambiguous longer run. Prefer leaving the whole value unchanged.
 * Ordinary delimiters (quotes, brackets, commas, whitespace, `!`, `=`) still allow a match.
 */
export const GITHUB_APP_INSTALLATION_TOKEN_OPAQUE_REGEX =
  /(?<![A-Za-z0-9_])(ghs_[A-Za-z0-9]{36})(?![A-Za-z0-9_.-])/g;

/**
 * Stateless GitHub App installation token: ghs_APPID_JWT.
 *
 * Shape: ghs_ + decimal app id + _ + three Base64URL JWT segments (exactly two dots).
 * Length varies (~520); bounded here to keep matching high-confidence and linear.
 * Trailing boundary includes `.` / `-` so a longer JWT-shaped run is not partially matched.
 */
export const GITHUB_APP_INSTALLATION_TOKEN_JWT_REGEX =
  /(?<![A-Za-z0-9_])(ghs_\d{1,16}_([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+))(?![A-Za-z0-9_.-])/g;

/** GitHub App refresh token: ghr_ + 36 Base62 (40 total). */
export const GITHUB_APP_REFRESH_TOKEN_REGEX =
  /(?<![A-Za-z0-9_])(ghr_[A-Za-z0-9]{36})(?![A-Za-z0-9_])/g;

/** Soft upper bound for `ghs_APPID_JWT` (GitHub cites ~520; allow headroom). */
export const GITHUB_APP_INSTALLATION_JWT_MAX_LENGTH = 1024;

const INSTALLATION_JWT_HEADER_MAX = 512;
const INSTALLATION_JWT_PAYLOAD_MAX = 8192;
const INSTALLATION_JWT_SIGNATURE_MIN = 16;
const INSTALLATION_JWT_SIGNATURE_MAX = 2048;

function* detectRegexRanges(
  text: string,
  pattern: RegExp
): Iterable<TextRange> {
  const regex = new RegExp(pattern.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    yield {
      start: match.index,
      end: match.index + match[0].length,
    };
  }
}

function isPlausibleInstallationJwtToken(token: string): boolean {
  if (token.length > GITHUB_APP_INSTALLATION_JWT_MAX_LENGTH) return false;

  // ghs_<appId>_<header>.<payload>.<signature>
  const body = token.slice('ghs_'.length);
  const firstUnderscore = body.indexOf('_');
  if (firstUnderscore <= 0) return false;

  const jwt = body.slice(firstUnderscore + 1);
  const parts = jwt.split('.');
  if (parts.length !== 3) return false;

  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return false;
  // JSON object JWTs encode to a header starting with eyJ; reject empty-looking segments.
  if (!header.startsWith('eyJ') || !payload.startsWith('eyJ')) return false;
  if (header.length > INSTALLATION_JWT_HEADER_MAX) return false;
  if (payload.length > INSTALLATION_JWT_PAYLOAD_MAX) return false;
  if (
    signature.length < INSTALLATION_JWT_SIGNATURE_MIN ||
    signature.length > INSTALLATION_JWT_SIGNATURE_MAX
  ) {
    return false;
  }

  return true;
}

/**
 * Detector rule for GitHub Classic Personal Access Tokens (ghp_...).
 * Yields matched UTF-16 code unit intervals without constructing Finding objects.
 */
export const githubPatClassicRule: DetectorRule = {
  id: 'github_pat_classic',
  category: 'github_pat_classic',
  mask: 'ghp_••••••••',
  replacementText: '[REDACTED_GITHUB_PAT]',
  *detect(text: string): Iterable<TextRange> {
    yield* detectRegexRanges(text, GITHUB_PAT_CLASSIC_REGEX);
  },
};

/**
 * Detector rule for GitHub Fine-grained Personal Access Tokens (github_pat_...).
 * Yields matched UTF-16 code unit intervals without constructing Finding objects.
 */
export const githubPatFineGrainedRule: DetectorRule = {
  id: 'github_pat_fine_grained',
  category: 'github_pat_fine_grained',
  mask: 'github_pat_••••••••',
  replacementText: '[REDACTED_GITHUB_PAT]',
  *detect(text: string): Iterable<TextRange> {
    yield* detectRegexRanges(text, GITHUB_PAT_FINE_GRAINED_REGEX);
  },
};

/**
 * Detector rule for GitHub OAuth access tokens (gho_...).
 */
export const githubOauthAccessTokenRule: DetectorRule = {
  id: 'github_oauth_access_token',
  category: 'github_oauth_access_token',
  mask: 'gho_••••••••',
  replacementText: '[REDACTED_GITHUB_TOKEN]',
  *detect(text: string): Iterable<TextRange> {
    yield* detectRegexRanges(text, GITHUB_OAUTH_ACCESS_TOKEN_REGEX);
  },
};

/**
 * Detector rule for GitHub App user access tokens (ghu_...).
 */
export const githubAppUserTokenRule: DetectorRule = {
  id: 'github_app_user_token',
  category: 'github_app_user_token',
  mask: 'ghu_••••••••',
  replacementText: '[REDACTED_GITHUB_TOKEN]',
  *detect(text: string): Iterable<TextRange> {
    yield* detectRegexRanges(text, GITHUB_APP_USER_TOKEN_REGEX);
  },
};

/**
 * Detector rule for GitHub App installation access tokens (ghs_...).
 *
 * Supports:
 * - Legacy opaque 40-character tokens
 * - Stateless `ghs_APPID_JWT` tokens (full credential span; not JWT-only)
 *
 * Detection is structural shape matching only: no JWT decode, signature check,
 * claims validation, or network call to GitHub. A match does not prove the value
 * is genuine or active; some fabricated token-shaped strings may still match.
 */
export const githubAppInstallationTokenRule: DetectorRule = {
  id: 'github_app_installation_token',
  category: 'github_app_installation_token',
  mask: 'ghs_••••••••',
  replacementText: '[REDACTED_GITHUB_TOKEN]',
  *detect(text: string): Iterable<TextRange> {
    const jwtRegex = new RegExp(GITHUB_APP_INSTALLATION_TOKEN_JWT_REGEX.source, 'g');
    let match: RegExpExecArray | null;

    while ((match = jwtRegex.exec(text)) !== null) {
      const token = match[0];
      if (!isPlausibleInstallationJwtToken(token)) continue;
      yield {
        start: match.index,
        end: match.index + token.length,
      };
    }

    yield* detectRegexRanges(text, GITHUB_APP_INSTALLATION_TOKEN_OPAQUE_REGEX);
  },
};

/**
 * Detector rule for GitHub App refresh tokens (ghr_...).
 */
export const githubAppRefreshTokenRule: DetectorRule = {
  id: 'github_app_refresh_token',
  category: 'github_app_refresh_token',
  mask: 'ghr_••••••••',
  replacementText: '[REDACTED_GITHUB_TOKEN]',
  *detect(text: string): Iterable<TextRange> {
    yield* detectRegexRanges(text, GITHUB_APP_REFRESH_TOKEN_REGEX);
  },
};

/**
 * GitHub authentication token rules (PATs, OAuth, and App tokens).
 */
export const defaultMvpRules: readonly DetectorRule[] = [
  githubPatClassicRule,
  githubPatFineGrainedRule,
  githubOauthAccessTokenRule,
  githubAppUserTokenRule,
  githubAppInstallationTokenRule,
  githubAppRefreshTokenRule,
];
