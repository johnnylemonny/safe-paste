import { describe, expect, it } from 'vitest';
import { detect } from '../../../src/core/detect';
import { openaiApiKeyRule } from '../../../src/core/rules/openai';

describe('OpenAI API Key Detector Rule', () => {
  // Strictly synthetic non-functional test fixtures
  const syntheticLegacyKey = `sk-${'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijkl'}`; // 3 + 48 = 51 chars
  const syntheticEarlyProjKey = `sk-proj-${'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdEfGhIj'}`; // 8 + 48 = 56 chars
  const syntheticModernProjKey = `sk-proj-${'SyntheticProjKeySegment_0123456789-ABCDEFGHIJKLMNO'.repeat(3)}abcdef`; // 8 + 156 = 164 chars
  const syntheticSvcAcctKey = `sk-svcacct-${'SyntheticSvcAcctKey_0123456789-ABCDEFGHIJKLMN'.repeat(2)}`;
  const syntheticAdminKey = `sk-admin-${'SyntheticAdminKey_0123456789-ABCDEFGHIJKLMNO'.repeat(2)}`;

  it('defines fixed descriptor metadata independent of input', () => {
    expect(openaiApiKeyRule.id).toBe('openai_api_key');
    expect(openaiApiKeyRule.category).toBe('openai_api_key');
    expect(openaiApiKeyRule.mask).toBe('sk-••••••••');
    expect(openaiApiKeyRule.replacementText).toBe('[REDACTED_OPENAI_KEY]');
  });

  describe('Positive matches', () => {
    it('detects a standalone legacy sk- key (48 alphanumeric chars)', () => {
      const ranges = Array.from(openaiApiKeyRule.detect(syntheticLegacyKey));
      expect(ranges).toEqual([{ start: 0, end: syntheticLegacyKey.length }]);
    });

    it('detects early (~56-char) and modern (~164-char) sk-proj- keys', () => {
      const input = `early=${syntheticEarlyProjKey}\nmodern=${syntheticModernProjKey}`;
      const ranges = Array.from(openaiApiKeyRule.detect(input));
      expect(ranges.length).toBe(2);
      expect(input.slice(ranges[0]!.start, ranges[0]!.end)).toBe(syntheticEarlyProjKey);
      expect(input.slice(ranges[1]!.start, ranges[1]!.end)).toBe(syntheticModernProjKey);
    });

    it('detects sk-svcacct- and sk-admin- keys', () => {
      const input = `svc: "${syntheticSvcAcctKey}" admin: "${syntheticAdminKey}"`;
      const ranges = Array.from(openaiApiKeyRule.detect(input));
      expect(ranges.length).toBe(2);
      expect(input.slice(ranges[0]!.start, ranges[0]!.end)).toBe(syntheticSvcAcctKey);
      expect(input.slice(ranges[1]!.start, ranges[1]!.end)).toBe(syntheticAdminKey);
    });

    it('detects OpenAI keys in .env lines, JSON payloads, and Authorization headers', () => {
      const envInput = `OPENAI_API_KEY="${syntheticLegacyKey}"`;
      const jsonInput = `{"apiKey": "${syntheticModernProjKey}"}`;
      const authInput = `Authorization: Bearer ${syntheticLegacyKey}`;

      expect(Array.from(openaiApiKeyRule.detect(envInput))).toEqual([
        {
          start: envInput.indexOf(syntheticLegacyKey),
          end: envInput.indexOf(syntheticLegacyKey) + syntheticLegacyKey.length,
        },
      ]);
      expect(Array.from(openaiApiKeyRule.detect(jsonInput))).toEqual([
        {
          start: jsonInput.indexOf(syntheticModernProjKey),
          end: jsonInput.indexOf(syntheticModernProjKey) + syntheticModernProjKey.length,
        },
      ]);
      expect(Array.from(openaiApiKeyRule.detect(authInput))).toEqual([
        {
          start: authInput.indexOf(syntheticLegacyKey),
          end: authInput.indexOf(syntheticLegacyKey) + syntheticLegacyKey.length,
        },
      ]);
    });

    it('detects keys surrounded by punctuation or trailing period', () => {
      const input = `Check (${syntheticLegacyKey}), or ${syntheticEarlyProjKey}.`;
      const ranges = Array.from(openaiApiKeyRule.detect(input));
      expect(ranges.length).toBe(2);
      expect(input.slice(ranges[0]!.start, ranges[0]!.end)).toBe(syntheticLegacyKey);
      expect(input.slice(ranges[1]!.start, ranges[1]!.end)).toBe(syntheticEarlyProjKey);
    });
  });

  describe('False-positive prevention and boundary rejections', () => {
    it('rejects other sk- vendor formats (Anthropic, OpenRouter, Stripe)', () => {
      const anthropicMock = `sk-ant-api03-${'A'.repeat(90)}`;
      const openRouterMock = `sk-or-v1-${'a1b2c3d4'.repeat(8)}`;
      const stripeLiveMock = `sk-live-${'1234567890abcdef'.repeat(3)}`;
      const stripeUnderscoreMock = `sk_live_${'1234567890abcdef'.repeat(3)}`;

      expect(Array.from(openaiApiKeyRule.detect(anthropicMock))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(openRouterMock))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(stripeLiveMock))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(stripeUnderscoreMock))).toEqual([]);
    });

    it('rejects kebab-case slugs, branch names, and prefixed UUIDs', () => {
      const slug = 'sk-this-is-a-long-kebab-case-branch-or-article-slug-name';
      const prefixedUuid = 'sk-12345678-1234-1234-1234-1234567890ab-extra-segment';
      const shortProj = 'sk-proj-example-config-name-for-testing-purposes';

      expect(Array.from(openaiApiKeyRule.detect(slug))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(prefixedUuid))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(shortProj))).toEqual([]);
    });

    it('rejects too-short or overlength legacy and scoped keys', () => {
      const tooShortLegacy = `sk-${'A'.repeat(47)}`;
      const tooLongLegacy = `sk-${'A'.repeat(49)}`;
      const tooShortProj = `sk-proj-${'A'.repeat(47)}`;
      const tooLongProj = `sk-proj-${'A'.repeat(201)}`;

      expect(Array.from(openaiApiKeyRule.detect(tooShortLegacy))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(tooLongLegacy))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(tooShortProj))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(tooLongProj))).toEqual([]);
    });

    it('rejects keys embedded inside larger identifiers', () => {
      expect(Array.from(openaiApiKeyRule.detect(`my_${syntheticLegacyKey}`))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(`my-${syntheticLegacyKey}`))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(`${syntheticLegacyKey}_extra`))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(`${syntheticLegacyKey}-extra`))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(`my_${syntheticEarlyProjKey}`))).toEqual([]);
      expect(Array.from(openaiApiKeyRule.detect(`my-${syntheticEarlyProjKey}`))).toEqual([]);
    });
  });

  describe('Security & performance guarantees', () => {
    it('is immune to catastrophic backtracking (ReDoS)', () => {
      const nearMatch = `sk-proj-${'A'.repeat(40)}!`;
      const evilInput = nearMatch.repeat(100);

      const startTime = performance.now();
      const ranges = Array.from(openaiApiKeyRule.detect(evilInput));
      const duration = performance.now() - startTime;

      expect(ranges.length).toBe(0);
      expect(duration).toBeLessThan(50);
    });

    it('produces secret-free Finding metadata via detect()', () => {
      const result = detect(`key=${syntheticModernProjKey}`, {
        rules: [openaiApiKeyRule],
      });

      expect(result.status).toBe('findings');
      expect(result.findings.length).toBe(1);
      const finding = result.findings[0]!;
      expect(finding.category).toBe('openai_api_key');
      expect(finding.mask).toBe('sk-••••••••');
      expect(finding.replacementText).toBe('[REDACTED_OPENAI_KEY]');
      expect(JSON.stringify(result)).not.toContain(syntheticModernProjKey);
    });
  });
});
