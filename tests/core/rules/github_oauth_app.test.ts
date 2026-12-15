import { describe, expect, it } from 'vitest';
import { detect } from '../../../src/core/detect';
import { redact } from '../../../src/core/redact';
import {
  githubAppInstallationTokenRule,
  githubAppRefreshTokenRule,
  githubAppUserTokenRule,
  githubOauthAccessTokenRule,
  githubPatClassicRule,
  githubPatFineGrainedRule,
  defaultMvpRules,
} from '../../../src/core/rules/github_pat';
import { jwtRule } from '../../../src/core/rules/jwt';
import { defaultRules } from '../../../src/core/rules';

const encode = (value: string) => Buffer.from(value).toString('base64url');
const jwtHeader = encode('{"alg":"HS256","typ":"JWT"}');
const jwtPayload = encode('{"iss":"github-installation","sub":"synthetic"}');
const jwtSignature = 'S'.repeat(32);

/** Synthetic opaque tokens: prefix + 36 Base62 (never real credentials). */
const opaque = (prefix: 'gho' | 'ghu' | 'ghs' | 'ghr', fill: string) =>
  `${prefix}_${fill.repeat(36).slice(0, 36)}`;

const syntheticOauth = opaque('gho', 'O');
const syntheticUser = opaque('ghu', 'U');
const syntheticInstallationOpaque = opaque('ghs', 'I');
const syntheticRefresh = opaque('ghr', 'R');
const syntheticInstallationJwt = `ghs_123456_${jwtHeader}.${jwtPayload}.${jwtSignature}`;

const ranges = (rule: { detect(text: string): Iterable<{ start: number; end: number }> }, text: string) =>
  Array.from(rule.detect(text));

describe('GitHub OAuth and App token rules', () => {
  describe('opaque families (gho_/ghu_/ghs_/ghr_)', () => {
    const cases = [
      {
        name: 'OAuth access token',
        rule: githubOauthAccessTokenRule,
        token: syntheticOauth,
        category: 'github_oauth_access_token',
        mask: 'gho_••••••••',
      },
      {
        name: 'App user access token',
        rule: githubAppUserTokenRule,
        token: syntheticUser,
        category: 'github_app_user_token',
        mask: 'ghu_••••••••',
      },
      {
        name: 'App installation opaque token',
        rule: githubAppInstallationTokenRule,
        token: syntheticInstallationOpaque,
        category: 'github_app_installation_token',
        mask: 'ghs_••••••••',
      },
      {
        name: 'App refresh token',
        rule: githubAppRefreshTokenRule,
        token: syntheticRefresh,
        category: 'github_app_refresh_token',
        mask: 'ghr_••••••••',
      },
    ] as const;

    for (const { name, rule, token, category, mask } of cases) {
      describe(name, () => {
        it('defines fixed descriptor metadata', () => {
          expect(rule.id).toBe(category);
          expect(rule.category).toBe(category);
          expect(rule.mask).toBe(mask);
          expect(rule.replacementText).toBe('[REDACTED_GITHUB_TOKEN]');
        });

        it('detects a standalone token at exact UTF-16 range', () => {
          expect(ranges(rule, token)).toEqual([{ start: 0, end: 40 }]);
        });

        it('detects tokens beside punctuation and in assignments', () => {
          const input = `export TOKEN="${token}"; (${token}), '${token}'`;
          const found = ranges(rule, input);
          expect(found).toHaveLength(3);
          for (const range of found) {
            expect(input.slice(range.start, range.end)).toBe(token);
          }
        });

        it('rejects wrong lengths, invalid characters, and prefix-only strings', () => {
          const tooShort = token.slice(0, 39);
          const tooLong = `${token}0`;
          const invalidChar = `${token.slice(0, 20)}-${token.slice(21)}`;
          const prefixOnly = token.slice(0, 4);

          expect(ranges(rule, tooShort)).toEqual([]);
          expect(ranges(rule, tooLong)).toEqual([]);
          expect(ranges(rule, invalidChar)).toEqual([]);
          expect(ranges(rule, prefixOnly)).toEqual([]);
        });

        it('rejects tokens embedded in longer identifiers', () => {
          expect(ranges(rule, `pre_${token}`)).toEqual([]);
          expect(ranges(rule, `${token}_suf`)).toEqual([]);
          expect(ranges(rule, `x${token}y`)).toEqual([]);
        });
      });
    }
  });

  describe('opaque installation token boundaries (ghs_)', () => {
    const token = syntheticInstallationOpaque;

    it('matches an exact opaque installation token', () => {
      expect(ranges(githubAppInstallationTokenRule, token)).toEqual([
        { start: 0, end: 40 },
      ]);
    });

    it('matches tokens beside ordinary punctuation and whitespace', () => {
      const input = `(${token}), "${token}"; ${token}!`;
      const found = ranges(githubAppInstallationTokenRule, input);
      expect(found).toHaveLength(3);
      for (const range of found) {
        expect(input.slice(range.start, range.end)).toBe(token);
      }
    });

    it('rejects hyphenated and dotted suffixes instead of partial redaction', () => {
      const hyphenated = `${token}-extra`;
      const dotted = `${token}.extra`;
      expect(ranges(githubAppInstallationTokenRule, hyphenated)).toEqual([]);
      expect(ranges(githubAppInstallationTokenRule, dotted)).toEqual([]);

      const hyphenResult = detect(hyphenated, {
        rules: [githubAppInstallationTokenRule],
      });
      const dottedResult = detect(dotted, {
        rules: [githubAppInstallationTokenRule],
      });
      expect(hyphenResult.status).toBe('clean');
      expect(dottedResult.status).toBe('clean');
      expect(redact(hyphenated, hyphenResult.findings)).toEqual({
        success: true,
        text: hyphenated,
        appliedCount: 0,
      });
      expect(redact(dotted, dottedResult.findings)).toEqual({
        success: true,
        text: dotted,
        appliedCount: 0,
      });
    });

    it('rejects longer alphanumeric and underscore suffixes', () => {
      expect(ranges(githubAppInstallationTokenRule, `${token}0extra`)).toEqual([]);
      expect(ranges(githubAppInstallationTokenRule, `${token}_extra`)).toEqual([]);
      expect(ranges(githubAppInstallationTokenRule, `${token}abc`)).toEqual([]);
    });

    it('still detects JWT-shaped installation tokens as a full span', () => {
      const found = ranges(githubAppInstallationTokenRule, syntheticInstallationJwt);
      expect(found).toEqual([{ start: 0, end: syntheticInstallationJwt.length }]);
    });

    it('detects multiple adjacent credentials without partial overlap', () => {
      const input = `${token} ${syntheticInstallationJwt} ${syntheticOauth}`;
      const result = detect(input, { rules: defaultMvpRules });
      expect(result.status).toBe('findings');
      expect(result.findings).toHaveLength(3);
      expect(result.findings.map((f) => f.category)).toEqual([
        'github_app_installation_token',
        'github_app_installation_token',
        'github_oauth_access_token',
      ]);
      expect(result.findings[0]!.range).toEqual({ start: 0, end: 40 });
      expect(result.findings[1]!.range).toEqual({
        start: input.indexOf(syntheticInstallationJwt),
        end: input.indexOf(syntheticInstallationJwt) + syntheticInstallationJwt.length,
      });
      const redacted = redact(input, result.findings);
      expect(redacted.success).toBe(true);
      if (redacted.success) {
        expect(redacted.text).toBe(
          '[REDACTED_GITHUB_TOKEN] [REDACTED_GITHUB_TOKEN] [REDACTED_GITHUB_TOKEN]'
        );
        expect(redacted.text).not.toContain(token.slice(4));
        expect(redacted.text).not.toContain(jwtSignature);
      }
    });
  });

  describe('stateless installation token (ghs_APPID_JWT)', () => {
    it('detects the full credential span, not a truncated prefix', () => {
      const found = ranges(githubAppInstallationTokenRule, syntheticInstallationJwt);
      expect(found).toEqual([{ start: 0, end: syntheticInstallationJwt.length }]);
      expect(syntheticInstallationJwt.length).toBeGreaterThan(40);
      expect(syntheticInstallationJwt.includes('.')).toBe(true);
    });

    it('detects JWT-format tokens next to punctuation and Markdown', () => {
      const input = `token=\`${syntheticInstallationJwt}\` — done.`;
      const found = ranges(githubAppInstallationTokenRule, input);
      expect(found).toHaveLength(1);
      expect(input.slice(found[0]!.start, found[0]!.end)).toBe(syntheticInstallationJwt);
    });

    it('rejects incomplete or non-JWT ghs_APPID shapes', () => {
      const cases = [
        'ghs_123_',
        'ghs_123_notajwt',
        `ghs_123_${jwtHeader}.${jwtPayload}`, // missing signature segment
        `ghs_abc_${jwtHeader}.${jwtPayload}.${jwtSignature}`, // non-numeric app id
        `ghs_${jwtHeader}.${jwtPayload}.${jwtSignature}`, // missing app id (must not partially match opaque)
        `ghs_1_${jwtHeader}.${jwtPayload}.short`, // short signature
        `ghs_1_AAAA.${jwtPayload}.${jwtSignature}`, // header not eyJ
        `ghs_${'A'.repeat(36)}.extra`, // opaque-length prefix of a dotted run
      ];
      for (const value of cases) {
        expect(ranges(githubAppInstallationTokenRule, value), value).toEqual([]);
      }
    });

    it('rejects oversized JWT-format installation tokens', () => {
      const hugePayload = encode(`{"data":"${'x'.repeat(9000)}"}`);
      const huge = `ghs_1_${jwtHeader}.${hugePayload}.${jwtSignature}`;
      expect(huge.length).toBeGreaterThan(1024);
      expect(ranges(githubAppInstallationTokenRule, huge)).toEqual([]);
    });

    it('does not double-report with the generic JWT rule', () => {
      const text = `Bearer ${syntheticInstallationJwt}`;
      const result = detect(text, {
        rules: [githubAppInstallationTokenRule, jwtRule],
      });
      expect(result.status).toBe('findings');
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.category).toBe('github_app_installation_token');
      expect(result.findings[0]!.range).toEqual({
        start: text.indexOf(syntheticInstallationJwt),
        end: text.indexOf(syntheticInstallationJwt) + syntheticInstallationJwt.length,
      });
    });

    it('keeps a nearby standalone JWT as a separate finding', () => {
      const standaloneJwt = `${jwtHeader}.${jwtPayload}.${jwtSignature}`;
      const text = `${syntheticInstallationJwt} ${standaloneJwt}`;
      const result = detect(text, {
        rules: [githubAppInstallationTokenRule, jwtRule],
      });
      expect(result.status).toBe('findings');
      expect(result.findings).toHaveLength(2);
      expect(result.findings.map((f) => f.category)).toEqual([
        'github_app_installation_token',
        'jwt',
      ]);
    });
  });

  describe('integration, redaction, and false positives', () => {
    it('detects multiple GitHub token families in one input with Unicode offsets', () => {
      const classic = 'ghp_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const input = `😺 ${syntheticOauth} | ${syntheticInstallationJwt} | ${classic}`;
      const result = detect(input, { rules: defaultMvpRules });

      expect(result.status).toBe('findings');
      expect(result.findings).toHaveLength(3);
      expect(result.findings.map((f) => f.category)).toEqual([
        'github_oauth_access_token',
        'github_app_installation_token',
        'github_pat_classic',
      ]);

      const redacted = redact(input, result.findings);
      expect(redacted).toEqual({
        success: true,
        text: '😺 [REDACTED_GITHUB_TOKEN] | [REDACTED_GITHUB_TOKEN] | [REDACTED_GITHUB_PAT]',
        appliedCount: 3,
      });
      expect(JSON.stringify(result)).not.toContain(syntheticOauth.slice(4));
      expect(JSON.stringify(result)).not.toContain(jwtSignature);
      expect(JSON.stringify(redacted)).not.toContain(syntheticOauth);
      expect(JSON.stringify(redacted)).not.toContain(syntheticInstallationJwt);
    });

    it('avoids false positives in Markdown and source-like prose', () => {
      const corpus = [
        'See docs for gho_ tokens and ghs_APPID_JWT format notes.',
        'const prefix = "ghu_"; // not a token',
        '<!-- ghr_ example placeholder -->',
        '`ghs_` + appId + jwt',
        'https://github.com/settings/tokens',
        'sha1: ghs_deadbeef is not forty chars of body',
      ].join('\n');

      const result = detect(corpus, { rules: defaultMvpRules });
      expect(result.status).toBe('clean');
      expect(result.findings).toHaveLength(0);
    });

    it('preserves existing PAT detection via defaultRules regression', () => {
      const classic = 'ghp_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const fine =
        'github_pat_01234567890123456789AB_01234567890123456789012345678901234567890123456789012345678';
      const result = detect(`${classic} ${fine}`, { rules: defaultRules });
      expect(result.status).toBe('findings');
      expect(result.findings.map((f) => f.category)).toEqual([
        'github_pat_classic',
        'github_pat_fine_grained',
      ]);
      expect(githubPatClassicRule.mask).toBe('ghp_••••••••');
      expect(githubPatFineGrainedRule.mask).toBe('github_pat_••••••••');
    });

    it('findings never retain raw credential values', () => {
      const result = detect(syntheticRefresh, { rules: [githubAppRefreshTokenRule] });
      expect(result.status).toBe('findings');
      const finding = result.findings[0]!;
      expect(Object.keys(finding)).toEqual([
        'id',
        'category',
        'range',
        'mask',
        'replacementText',
      ]);
      expect(JSON.stringify(finding)).not.toContain(syntheticRefresh);
    });
  });
});
