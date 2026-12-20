import { describe, expect, it } from 'vitest';
import { detect } from '../../../src/core/detect';
import { redact } from '../../../src/core/redact';
import { defaultRules, gitlabAccessTokenRule, jwtRule } from '../../../src/core/rules';

const legacy = 'glpat-0123456789abcdefghij';
const legacyPunctuation = 'glpat-token-string-here123';
const routable = 'glpat-EREREREREREREREREREREW86MQp1OjEH.01.0w09zyvoh';

describe('GitLab access token detector', () => {
  it('uses fixed centralized finding metadata', () => {
    expect(gitlabAccessTokenRule).toMatchObject({
      id: 'gitlab_access_token',
      category: 'gitlab_access_token',
      mask: 'glpat-••••••••',
      replacementText: '[REDACTED_GITLAB_TOKEN]',
    });
  });

  it('detects legacy and routable tokens with complete ranges', () => {
    for (const token of [legacy, legacyPunctuation, routable]) {
      expect(Array.from(gitlabAccessTokenRule.detect(token))).toEqual([
        { start: 0, end: token.length },
      ]);
    }
  });

  it('detects assignments, Git URLs, headers, multiple tokens, and punctuation', () => {
    const text = `GITLAB_TOKEN=${legacy}\nhttps://user:${routable}@gitlab.example/group/repo.git\nPRIVATE-TOKEN: ${legacyPunctuation}.`;
    const findings = Array.from(gitlabAccessTokenRule.detect(text));
    expect(findings.map(({ start, end }) => text.slice(start, end))).toEqual([
      legacy,
      routable,
      legacyPunctuation,
    ]);
  });

  it('rejects extended dotted routable runs without partially redacting them', () => {
    const extended = [
      `${routable}.bad`,
      `${routable}.bad.more`,
      `${routable}.01.0w09zyvoh`,
      `${routable}-suffix`,
      `${routable}_suffix`,
    ];
    for (const token of extended) {
      expect(Array.from(gitlabAccessTokenRule.detect(token)), token).toEqual([]);
      const result = detect(token, { rules: [gitlabAccessTokenRule] });
      expect(result.status, token).toBe('clean');
    }
  });

  it('rejects malformed routable suffixes and does not fall back to a legacy prefix', () => {
    const malformed = [
      `glpat-${'A'.repeat(20)}.01.0w09zyvoh`,
      `glpat-${'A'.repeat(27)}.01.0w09zyvo!`,
      `${routable}.01.0w09zyvo!`,
    ];
    for (const token of malformed) {
      expect(Array.from(gitlabAccessTokenRule.detect(token)), token).toEqual([]);
    }
  });

  it('preserves a terminal sentence period while rejecting dotted continuations', () => {
    const sentence = `${routable}.`;
    const range = Array.from(gitlabAccessTokenRule.detect(sentence));
    expect(range).toEqual([{ start: 0, end: routable.length }]);
    expect(sentence.slice(range[0]!.start, range[0]!.end)).toBe(routable);
  });

  it('rejects malformed, custom-prefixed, and other GitLab token strings', () => {
    const values = [
      'glpat-', 'glpat-short', 'glpat-0123456789abcdefghi',
      'glpat-0123456789abcdefghijk', 'example-glpat-0123456789abcdefghij',
      'custom-glpat-0123456789abcdefghij', 'gldt-0123456789abcdefghij',
      'glrt-0123456789abcdefghij', 'glrtr-0123456789abcdefghij',
      `glpat-${'A'.repeat(26)}.01.0w09zyvoh`,
      `glpat-${'A'.repeat(20)}.01.0w09zyvoh`,
      `glpat-${'A'.repeat(301)}.01.0w09zyvoh`,
      `glpat-${'A'.repeat(27)}.0!.0w09zyvoh`,
      `glpat-${'A'.repeat(27)}.01.0w09zyvo!`,
      `${legacy}x`,
      `x${legacy}`,
      'glpat-',
    ];
    for (const value of values) expect(Array.from(gitlabAccessTokenRule.detect(value))).toEqual([]);
  });

  it('does not flag prose that only mentions the prefix', () => {
    expect(Array.from(gitlabAccessTokenRule.detect('Set the glpat- prefix in your docs.'))).toEqual([]);
  });

  it('does not classify routable tokens as JWTs', () => {
    expect(Array.from(jwtRule.detect(routable))).toEqual([]);
  });

  it('redacts complete tokens and preserves UTF-16 offsets', () => {
    const text = `😸 ${legacy}. ${routable}`;
    const result = detect(text);
    expect(result.status).toBe('findings');
    if (result.status !== 'findings') return;
    expect(result.findings.map((item) => item.category)).toEqual([
      'gitlab_access_token', 'gitlab_access_token',
    ]);
    expect(result.findings.every((item) => item.mask === 'glpat-••••••••')).toBe(true);
    const redacted = redact(text, result.findings);
    expect(redacted.success).toBe(true);
    if (redacted.success) expect(redacted.text).toBe(
      `😸 [REDACTED_GITLAB_TOKEN]. [REDACTED_GITLAB_TOKEN]`,
    );
  });

  it('combines with provider and JWT findings without raw metadata', () => {
    const github = 'ghp_syntheticClassicDummyToken1234567890';
    const aws = 'ASIA0123456789ABCDEF';
    const cloudflare = `cfk_${'A'.repeat(40)}11111111`;
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6y';
    const text = `${legacy} ${github} ${aws} ${cloudflare} ${jwt}`;
    const result = detect(text, { rules: defaultRules });
    expect(result.status).toBe('findings');
    if (result.status !== 'findings') return;
    expect(result.findings.map((item) => item.category)).toContain('gitlab_access_token');
    expect(result.findings.map((item) => item.category)).toContain('jwt');
    expect(result.findings.map((item) => item.category)).toContain('aws_access_key_id');
    expect(result.findings.map((item) => item.category)).toContain('cloudflare_api_token');
    expect(JSON.stringify(result.findings)).not.toContain(legacy);
  });
});
