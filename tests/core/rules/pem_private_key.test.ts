import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_FINDINGS, DEFAULT_MAX_INPUT_LENGTH, detect } from '../../../src/core/detect';
import { redact } from '../../../src/core/redact';
import { pemPrivateKeyRule } from '../../../src/core/rules/pem_private_key';

const labels = ['PRIVATE KEY', 'ENCRYPTED PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'DSA PRIVATE KEY', 'OPENSSH PRIVATE KEY'];
const body = 'c3ludGhldGljLW5vdC1hLWZ1bmN0aW9uYWwta2V5';
const block = (label: string, eol = '\n') => `-----BEGIN ${label}-----${eol}${body}${eol}-----END ${label}-----`;

describe('PEM private-key detector', () => {
  it('uses fixed secret-free metadata', () => {
    expect(pemPrivateKeyRule).toMatchObject({ id: 'pem_private_key', category: 'pem_private_key', mask: '-----BEGIN •••• KEY-----', replacementText: '[REDACTED_PRIVATE_KEY]' });
  });

  it('detects every supported label and both line endings', () => {
    for (const label of labels) {
      for (const eol of ['\n', '\r\n']) {
        const text = block(label, eol);
        expect(Array.from(pemPrivateKeyRule.detect(text))).toEqual([{ start: 0, end: text.length }]);
      }
    }
  });

  it('preserves fences and surrounding text while redacting the whole block', () => {
    const secretBlock = block('PRIVATE KEY');
    const text = `before 🐈\n\`\`\`pem\n${secretBlock}\n\`\`\`\nafter`;
    const start = text.indexOf(secretBlock);
    const result = detect(text);
    expect(result.status).toBe('findings');
    expect(result.findings[0]?.range).toEqual({ start, end: start + secretBlock.length });
    expect(result.findings[0]).not.toHaveProperty('value');
    const redacted = redact(text, result.findings.map(({ range, replacementText }) => ({ range, replacementText })));
    expect(redacted.success && redacted.text).toBe(`before 🐈\n\`\`\`pem\n[REDACTED_PRIVATE_KEY]\n\`\`\`\nafter`);
  });

  it('detects multiple blocks alongside provider tokens', () => {
    const text = `${block('EC PRIVATE KEY')}\n${block('DSA PRIVATE KEY')}\nghp_syntheticClassicDummyToken1234567890`;
    const findings = detect(text).findings;
    expect(findings.filter((f) => f.category === 'pem_private_key')).toHaveLength(2);
    expect(findings.some((f) => f.category === 'github_pat_classic')).toBe(true);
  });

  it('rejects unsupported, malformed, empty, collapsed, and nested blocks', () => {
    const invalid = [
      block('PUBLIC KEY'), block('CERTIFICATE'), block('CERTIFICATE REQUEST'), block('X509 CRL'), block('PKCS7'),
      '-----BEGIN PRIVATE KEY----\n' + body + '\n-----END PRIVATE KEY-----',
      '------BEGIN PRIVATE KEY-----\n' + body + '\n-----END PRIVATE KEY-----',
      '-----BEGIN PRIVATE KEY-----\n\n-----END PRIVATE KEY-----',
      '-----BEGIN PRIVATE KEY-----\n' + body + '\n-----END RSA PRIVATE KEY-----',
      '-----BEGIN PRIVATE KEY-----' + body + '-----END PRIVATE KEY-----',
      `-----BEGIN PRIVATE KEY-----\n-----BEGIN RSA PRIVATE KEY-----\n${body}\n-----END RSA PRIVATE KEY-----\n-----END PRIVATE KEY-----`,
      'Prose says -----BEGIN PRIVATE KEY----- but contains no complete block.',
    ];
    for (const text of invalid) expect(Array.from(pemPrivateKeyRule.detect(text)), text).toEqual([]);
  });

  it('does not let malformed candidates consume later valid blocks', () => {
    const valid = block('PRIVATE KEY');
    const text = `-----BEGIN PRIVATE KEY-----\nmalformed body!\n-----END PRIVATE KEY-----\n${valid}`;
    const ranges = Array.from(pemPrivateKeyRule.detect(text));
    expect(ranges).toEqual([{ start: text.lastIndexOf(valid), end: text.length }]);
  });

  it.each(['\n', '\r\n'])('recovers valid blocks after truncated, malformed, or mismatched candidates (%s)', (eol) => {
    const valid = block('PRIVATE KEY', eol);
    const malformedCandidates = [
      `-----BEGIN PRIVATE KEY-----${eol}${body}`, // truncated at EOF before following block
      `-----BEGIN PRIVATE KEY-----${eol}bad body!${eol}-----END PRIVATE KEY-----`,
      `-----BEGIN PRIVATE KEY-----${eol}${body}${eol}-----END RSA PRIVATE KEY-----`,
    ];
    for (const malformed of malformedCandidates) {
      const text = `${malformed}${eol}${valid}`;
      const expectedStart = text.lastIndexOf(valid);
      const findings = Array.from(pemPrivateKeyRule.detect(text));
      expect(findings).toEqual([{ start: expectedStart, end: expectedStart + valid.length }]);
      const detected = detect(text);
      expect(detected.findings[0]?.range).toEqual({ start: expectedStart, end: expectedStart + valid.length });
      const result = redact(text, detected.findings.map(({ range, replacementText }) => ({ range, replacementText })));
      expect(result.success && result.text).toBe(`${malformed}${eol}[REDACTED_PRIVATE_KEY]`);
    }
  });

  it.each(['\n', '\r\n'])('recovers after repeated malformed BEGIN boundaries (%s)', (eol) => {
    const valid = block('EC PRIVATE KEY', eol);
    const malformed = `-----BEGIN PRIVATE KEY-----${eol}bad${eol}-----BEGIN RSA PRIVATE KEY-----${eol}also bad${eol}-----END DSA PRIVATE KEY-----${eol}`;
    const text = `${malformed}${valid}`;
    const expectedStart = text.length - valid.length;
    expect(Array.from(pemPrivateKeyRule.detect(text))).toEqual([
      { start: expectedStart, end: text.length },
    ]);
  });

  it('respects input and finding budgets without partial results', () => {
    expect(detect(block('PRIVATE KEY'), { maxInputLength: block('PRIVATE KEY').length - 1 }).status).toBe('limit_exceeded');
    expect(DEFAULT_MAX_INPUT_LENGTH).toBe(102_400);
    const text = `${block('PRIVATE KEY')}\n${block('EC PRIVATE KEY')}`;
    expect(detect(text, { maxFindings: 1 }).status).toBe('limit_exceeded');
    expect(DEFAULT_MAX_FINDINGS).toBe(50);
  });

  it('bounds repeated malformed BEGIN scanning', () => {
    const malformed = '-----BEGIN PRIVATE KEY-----\n' + 'x\n-----BEGIN PRIVATE KEY-----\n'.repeat(2_000);
    const started = Date.now();
    expect(Array.from(pemPrivateKeyRule.detect(malformed))).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
