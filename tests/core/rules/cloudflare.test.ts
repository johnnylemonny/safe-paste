import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_FINDINGS,
  DEFAULT_MAX_INPUT_LENGTH,
  detect,
} from '../../../src/core/detect';
import { redact } from '../../../src/core/redact';
import { cloudflareApiTokenRule, defaultRules } from '../../../src/core/rules';

// Strictly synthetic, non-functional fixtures reused from the issue #55 corpus.
const syntheticCfk = 'cfk_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA11111111';
const syntheticCfut = 'cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcd';
const syntheticCfat = 'cfat_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcddeadbeef';
const syntheticGithub = 'ghp_syntheticClassicDummyToken1234567890';
const syntheticOpenAi = 'sk-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV';
const syntheticAws = 'AKIA0123456789ABCDEF';
const syntheticJwt =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const syntheticDatabaseUrl = 'postgres://user:pass@host/db';

describe('Cloudflare scannable API credential detector rule', () => {
  it('defines fixed descriptor metadata independent of input', () => {
    expect(cloudflareApiTokenRule.id).toBe('cloudflare_api_token');
    expect(cloudflareApiTokenRule.category).toBe('cloudflare_api_token');
    expect(cloudflareApiTokenRule.mask).toBe('cf*_••••••••');
    expect(cloudflareApiTokenRule.replacementText).toBe('[REDACTED_CLOUDFLARE_TOKEN]');
  });

  describe('Positive matches', () => {
    it('detects standalone cfk_, cfut_, and cfat_ credentials', () => {
      expect(Array.from(cloudflareApiTokenRule.detect(syntheticCfk))).toEqual([
        { start: 0, end: syntheticCfk.length },
      ]);
      expect(Array.from(cloudflareApiTokenRule.detect(syntheticCfut))).toEqual([
        { start: 0, end: syntheticCfut.length },
      ]);
      expect(Array.from(cloudflareApiTokenRule.detect(syntheticCfat))).toEqual([
        { start: 0, end: syntheticCfat.length },
      ]);
      expect(syntheticCfk.length).toBe(4 + 40 + 8);
      expect(syntheticCfut.length).toBe(5 + 40 + 8);
      expect(syntheticCfat.length).toBe(5 + 40 + 8);
    });

    it('accepts uppercase and lowercase hexadecimal checksum characters', () => {
      const upper = `cfut_${'A'.repeat(40)}DEADBEEF`;
      const lower = `cfat_${'b'.repeat(40)}cafebabe`;
      const mixed = `cfk_${'C'.repeat(40)}AbCdEf01`;

      expect(Array.from(cloudflareApiTokenRule.detect(upper))).toEqual([
        { start: 0, end: upper.length },
      ]);
      expect(Array.from(cloudflareApiTokenRule.detect(lower))).toEqual([
        { start: 0, end: lower.length },
      ]);
      expect(Array.from(cloudflareApiTokenRule.detect(mixed))).toEqual([
        { start: 0, end: mixed.length },
      ]);
    });

    it('detects credentials in Markdown, JSON, shell, URL, and env assignments', () => {
      const markdown = `Use \`${syntheticCfut}\` only in local env files.\n\n\`\`\`bash\nexport CLOUDFLARE_API_TOKEN=${syntheticCfut}\n\`\`\``;
      const json = `{\n  "cloudflare": "${syntheticCfk}"\n}`;
      const shell = `curl --header "Authorization: Bearer ${syntheticCfut}" \\\n  "https://api.cloudflare.com/client/v4/user/tokens/verify"`;
      const url = `https://example.test/callback?token=${syntheticCfat}&next=/`;
      const env = `CLOUDFLARE_API_TOKEN=${syntheticCfk}`;

      const cases = [markdown, json, shell, url, env];
      for (const input of cases) {
        const ranges = Array.from(cloudflareApiTokenRule.detect(input));
        expect(ranges.length).toBeGreaterThan(0);
        for (const range of ranges) {
          const value = input.slice(range.start, range.end);
          expect([syntheticCfk, syntheticCfut, syntheticCfat]).toContain(value);
        }
      }

      expect(Array.from(cloudflareApiTokenRule.detect(markdown))).toHaveLength(2);
      expect(Array.from(cloudflareApiTokenRule.detect(json))[0]).toEqual({
        start: json.indexOf(syntheticCfk),
        end: json.indexOf(syntheticCfk) + syntheticCfk.length,
      });
    });

    it('preserves surrounding punctuation', () => {
      const input = `(${syntheticCfut}), "${syntheticCfk}". ${syntheticCfat}!`;
      const ranges = Array.from(cloudflareApiTokenRule.detect(input));
      expect(ranges).toHaveLength(3);
      expect(input.slice(ranges[0]!.start, ranges[0]!.end)).toBe(syntheticCfut);
      expect(input.slice(ranges[1]!.start, ranges[1]!.end)).toBe(syntheticCfk);
      expect(input.slice(ranges[2]!.start, ranges[2]!.end)).toBe(syntheticCfat);
    });

    it('detects multiple Cloudflare credentials in one paste', () => {
      const input = `primary=${syntheticCfut}\nsecondary=${syntheticCfat}`;
      const ranges = Array.from(cloudflareApiTokenRule.detect(input));
      expect(ranges).toHaveLength(2);
      expect(input.slice(ranges[0]!.start, ranges[0]!.end)).toBe(syntheticCfut);
      expect(input.slice(ranges[1]!.start, ranges[1]!.end)).toBe(syntheticCfat);
    });
  });

  describe('False-positive prevention and boundary rejections', () => {
    it('rejects invalid prefixes and OAuth tokens', () => {
      const bodyAndChecksum = `${'A'.repeat(40)}11111111`;
      expect(Array.from(cloudflareApiTokenRule.detect(`CFK_${bodyAndChecksum}`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`Cfut_${bodyAndChecksum}`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut-${bodyAndChecksum}`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`cfoat_${bodyAndChecksum}`))).toEqual([]);
      expect(
        Array.from(cloudflareApiTokenRule.detect('cfoat_SYNTHETICNOTAREALWRANGLEROAUTHTOKEN')),
      ).toEqual([]);
    });

    it('rejects truncated, overlong, and invalid body or checksum characters', () => {
      expect(
        Array.from(
          cloudflareApiTokenRule.detect('cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abc'),
        ),
      ).toEqual([]);
      expect(
        Array.from(
          cloudflareApiTokenRule.detect('cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcdZ'),
        ),
      ).toEqual([]);
      expect(
        Array.from(
          cloudflareApiTokenRule.detect('cfut_BbCcDdEeFfGgHhIiJjKkLlMmNnOoPpQqRrSsTtUu1234abcg'),
        ),
      ).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut_${'A'.repeat(39)}11111111`))).toEqual(
        [],
      );
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut_${'A'.repeat(41)}11111111`))).toEqual(
        [],
      );
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut_${'A'.repeat(40)}1111111`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut_${'A'.repeat(40)}111111111`))).toEqual(
        [],
      );
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut_${'A'.repeat(39)}_${'11111111'}`))).toEqual(
        [],
      );
      expect(Array.from(cloudflareApiTokenRule.detect(`cfut_${'A'.repeat(39)}-11111111`))).toEqual(
        [],
      );
      expect(Array.from(cloudflareApiTokenRule.detect('cfut_short'))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect('cfut_'))).toEqual([]);
    });

    it('rejects partial matches inside longer identifiers', () => {
      expect(Array.from(cloudflareApiTokenRule.detect(`MY_${syntheticCfut}`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`X${syntheticCfk}`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`${syntheticCfat}_TEST`))).toEqual([]);
      expect(Array.from(cloudflareApiTokenRule.detect(`${syntheticCfut}Z`))).toEqual([]);
    });

    it('does not detect legacy unprefixed credentials, hashes, or generic strings', () => {
      const corpus = [
        '0123456789abcdef0123456789abcdef01234567',
        'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN',
        'CLOUDFLARE_API_TOKEN',
        'CLOUDFLARE_API_TOKEN=replace-me',
        'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        '550e8400-e29b-41d4-a716-446655440000',
        'Please mention the cfut_ prefix only after rotating it.',
        'pk_test_SYNTHETICPUBLICIDENTIFIER0001',
      ].join('\n');

      expect(Array.from(cloudflareApiTokenRule.detect(corpus))).toEqual([]);
      expect(detect(corpus, { rules: [cloudflareApiTokenRule] }).status).toBe('clean');
    });
  });

  describe('Default-rule integration, redaction, and limits', () => {
    it('detects Cloudflare credentials alongside existing GitHub, OpenAI, AWS, JWT, and database findings', () => {
      const input = [
        `github=${syntheticGithub}`,
        `openai=${syntheticOpenAi}`,
        `aws=${syntheticAws}`,
        `cloudflare=${syntheticCfut}`,
        `jwt=${syntheticJwt}`,
        `db=${syntheticDatabaseUrl}`,
      ].join('\n');

      const result = detect(input);
      expect(result.status).toBe('findings');
      expect(result.findings.map((finding) => finding.category)).toEqual([
        'github_pat_classic',
        'openai_api_key',
        'aws_access_key_id',
        'cloudflare_api_token',
        'jwt',
        'database_url',
      ]);

      const cloudflareFinding = result.findings[3]!;
      expect(cloudflareFinding.range).toEqual({
        start: input.indexOf(syntheticCfut),
        end: input.indexOf(syntheticCfut) + syntheticCfut.length,
      });
      expect(cloudflareFinding.mask).toBe('cf*_••••••••');
      expect(cloudflareFinding.replacementText).toBe('[REDACTED_CLOUDFLARE_TOKEN]');
      expect(JSON.stringify(result)).not.toContain(syntheticCfut);

      const redaction = redact(input, result.findings);
      expect(redaction.success).toBe(true);
      if (redaction.success) {
        expect(redaction.text).toBe(
          [
            'github=[REDACTED_GITHUB_PAT]',
            'openai=[REDACTED_OPENAI_KEY]',
            'aws=[REDACTED_AWS_KEY]',
            'cloudflare=[REDACTED_CLOUDFLARE_TOKEN]',
            'jwt=[REDACTED_JWT]',
            'db=[REDACTED_DATABASE_URL]',
          ].join('\n'),
        );
      }
    });

    it('registers the production Cloudflare rule in defaultRules', () => {
      expect(defaultRules.some((rule) => rule.id === 'cloudflare_api_token')).toBe(true);
      const result = detect(`token=${syntheticCfk}`);
      expect(result.status).toBe('findings');
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]!.category).toBe('cloudflare_api_token');
    });

    it('enforces existing input length and finding-count limits', () => {
      const oversized = `${'a'.repeat(DEFAULT_MAX_INPUT_LENGTH)}${syntheticCfut}`;
      const oversizedResult = detect(oversized);
      expect(oversizedResult.status).toBe('limit_exceeded');
      expect(oversizedResult.findings).toEqual([]);
      expect(oversizedResult.limitDetails).toEqual({
        reason: 'input_too_large',
        limit: DEFAULT_MAX_INPUT_LENGTH,
        actual: oversized.length,
      });

      const tokens = Array.from({ length: DEFAULT_MAX_FINDINGS + 1 }, (_, index) => {
        const suffix = index.toString(16).padStart(8, '0');
        return `cfut_${'A'.repeat(40)}${suffix}`;
      });
      const many = tokens.join('\n');
      const manyResult = detect(many);
      expect(manyResult.status).toBe('limit_exceeded');
      expect(manyResult.findings).toEqual([]);
      expect(manyResult.limitDetails?.reason).toBe('too_many_findings');
    });

    it('is immune to catastrophic backtracking and stays within the input budget', () => {
      const nearMatch = `cfut_${'A'.repeat(40)}1111111!`;
      const evilInput = nearMatch.repeat(200);

      const startTime = performance.now();
      const ranges = Array.from(cloudflareApiTokenRule.detect(evilInput));
      const duration = performance.now() - startTime;

      expect(ranges).toEqual([]);
      expect(duration).toBeLessThan(50);

      const budgeted = `${syntheticCfut} `.repeat(20);
      expect(detect(budgeted).status).toBe('findings');
      expect(detect(`${'.'.repeat(DEFAULT_MAX_INPUT_LENGTH - 1)}x`).status).toBe('clean');
    });

    it('produces secret-free Finding metadata via detect()', () => {
      const result = detect(`token=${syntheticCfat}`, {
        rules: [cloudflareApiTokenRule],
      });

      expect(result.status).toBe('findings');
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0]!;
      expect(finding.category).toBe('cloudflare_api_token');
      expect(finding.mask).toBe('cf*_••••••••');
      expect(finding.replacementText).toBe('[REDACTED_CLOUDFLARE_TOKEN]');
      expect(Object.keys(finding).sort()).toEqual([
        'category',
        'id',
        'mask',
        'range',
        'replacementText',
      ]);
      expect(JSON.stringify(result)).not.toContain(syntheticCfat);
    });
  });
});
