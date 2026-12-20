import { describe, expect, it } from 'vitest';
import { detect } from '../../../src/core/detect';
import { redact } from '../../../src/core/redact';
import { awsAccessKeyIdRule } from '../../../src/core/rules/aws';

describe('AWS Access Key ID Detector Rule', () => {
  // Strictly synthetic non-functional test fixtures
  const syntheticAwsKey = 'AKIA0123456789ABCDEF'; // 4 + 16 = 20 chars
  const syntheticAwsKey2 = 'AKIAZYXWVUTSRQPONM98';
  const syntheticTemporaryAwsKey = 'ASIA0123456789ABCDEF';
  const documentedAwsTemporaryKey = 'ASIAIOSFODNN7EXAMPLE';

  it('defines fixed descriptor metadata independent of input', () => {
    expect(awsAccessKeyIdRule.id).toBe('aws_access_key_id');
    expect(awsAccessKeyIdRule.category).toBe('aws_access_key_id');
    expect(awsAccessKeyIdRule.mask).toBe('AKIA••••••••');
    expect(awsAccessKeyIdRule.replacementText).toBe('[REDACTED_AWS_KEY]');
  });

  describe('Positive matches', () => {
    it('detects a standalone 20-char AKIA access key ID', () => {
      const ranges = Array.from(awsAccessKeyIdRule.detect(syntheticAwsKey));
      expect(ranges).toEqual([{ start: 0, end: 20 }]);
    });

    it('detects temporary ASIA IDs including the AWS documentation example', () => {
      expect(Array.from(awsAccessKeyIdRule.detect(syntheticTemporaryAwsKey))).toEqual([
        { start: 0, end: 20 },
      ]);
      expect(Array.from(awsAccessKeyIdRule.detect(documentedAwsTemporaryKey))).toEqual([
        { start: 0, end: 20 },
      ]);
    });

    it('detects AWS Access Key ID in env vars, AWS credentials INI, and JSON', () => {
      const iniInput = `[default]\naws_access_key_id = ${syntheticAwsKey}\n`;
      const envInput = `export AWS_ACCESS_KEY_ID="${syntheticAwsKey2}"`;
      const jsonInput = `{"accessKeyId":"${syntheticAwsKey}"}`;

      expect(Array.from(awsAccessKeyIdRule.detect(iniInput))).toEqual([
        {
          start: iniInput.indexOf(syntheticAwsKey),
          end: iniInput.indexOf(syntheticAwsKey) + 20,
        },
      ]);
      expect(Array.from(awsAccessKeyIdRule.detect(envInput))).toEqual([
        {
          start: envInput.indexOf(syntheticAwsKey2),
          end: envInput.indexOf(syntheticAwsKey2) + 20,
        },
      ]);
      expect(Array.from(awsAccessKeyIdRule.detect(jsonInput))).toEqual([
        {
          start: jsonInput.indexOf(syntheticAwsKey),
          end: jsonInput.indexOf(syntheticAwsKey) + 20,
        },
      ]);
    });

    it('detects multiple AWS Access Key IDs in the same text', () => {
      const input = `primary=${syntheticAwsKey}, temporary=${syntheticTemporaryAwsKey}, secondary=${syntheticAwsKey2}`;
      const ranges = Array.from(awsAccessKeyIdRule.detect(input));
      expect(ranges.length).toBe(3);
      expect(input.slice(ranges[0]!.start, ranges[0]!.end)).toBe(syntheticAwsKey);
      expect(input.slice(ranges[1]!.start, ranges[1]!.end)).toBe(syntheticTemporaryAwsKey);
      expect(input.slice(ranges[2]!.start, ranges[2]!.end)).toBe(syntheticAwsKey2);
    });

    it('detects ASIA IDs in environment assignments, quoted JSON, and comma-delimited values', () => {
      const input = `AWS_ACCESS_KEY_ID=${syntheticTemporaryAwsKey}, {"key":"${documentedAwsTemporaryKey}"}`;
      expect(Array.from(awsAccessKeyIdRule.detect(input))).toEqual([
        { start: input.indexOf(syntheticTemporaryAwsKey), end: input.indexOf(syntheticTemporaryAwsKey) + 20 },
        { start: input.indexOf(documentedAwsTemporaryKey), end: input.indexOf(documentedAwsTemporaryKey) + 20 },
      ]);
    });
  });

  describe('False-positive prevention and boundary rejections', () => {
    it('rejects lowercase characters in prefix or payload', () => {
      expect(Array.from(awsAccessKeyIdRule.detect('akia0123456789ABCDEF'))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('AKIA0123456789abcdef'))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('AKIAiosfodnn7example'))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('asia0123456789abcdef'))).toEqual([]);
    });

    it('rejects incorrect lengths (19 or 21 chars)', () => {
      const tooShort = 'AKIA0123456789ABCDE'; // 19 chars
      const tooLong = 'AKIA0123456789ABCDEFG'; // 21 chars

      expect(Array.from(awsAccessKeyIdRule.detect(tooShort))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect(tooLong))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('ASIA0123456789ABCDE'))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('ASIA0123456789ABCDEFG'))).toEqual([]);
    });

    it('rejects underscores or hyphens inside the key', () => {
      expect(Array.from(awsAccessKeyIdRule.detect('AKIA0123_56789ABCDEF'))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('AKIA0123-56789ABCDEF'))).toEqual([]);
    });

    it('rejects keys embedded inside larger identifiers', () => {
      expect(Array.from(awsAccessKeyIdRule.detect(`MY_${syntheticAwsKey}`))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect(`MY_${syntheticTemporaryAwsKey}`))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect(`${syntheticAwsKey}_TEST`))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect(`X${syntheticAwsKey}`))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect(`${syntheticAwsKey}Z`))).toEqual([]);
    });
  });

  describe('Security & performance guarantees', () => {
    it('is immune to catastrophic backtracking (ReDoS)', () => {
      const nearMatch = 'AKIA0123456789ABCDE!';
      const evilInput = nearMatch.repeat(200);

      const startTime = performance.now();
      const ranges = Array.from(awsAccessKeyIdRule.detect(evilInput));
      const duration = performance.now() - startTime;

      expect(ranges.length).toBe(0);
      expect(duration).toBeLessThan(50);
    });

    it('produces secret-free Finding metadata via detect()', () => {
      const result = detect(`AWS_KEY=${syntheticAwsKey}`, {
        rules: [awsAccessKeyIdRule],
      });

      expect(result.status).toBe('findings');
      expect(result.findings.length).toBe(1);
      const finding = result.findings[0]!;
      expect(finding.category).toBe('aws_access_key_id');
      expect(finding.mask).toBe('AKIA••••••••');
      expect(finding.replacementText).toBe('[REDACTED_AWS_KEY]');
      expect(JSON.stringify(result)).not.toContain(syntheticAwsKey);
    });

    it('keeps ASIA findings masked and metadata free of the matched identifier', () => {
      const input = `Temporary ID: ${syntheticTemporaryAwsKey}`;
      const result = detect(input, { rules: [awsAccessKeyIdRule] });
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]).toMatchObject({ mask: 'AKIA••••••••', replacementText: '[REDACTED_AWS_KEY]' });
      expect(JSON.stringify(result)).not.toContain(syntheticTemporaryAwsKey);
      const redaction = redact(input, result.findings);
      expect(redaction).toEqual({ success: true, text: 'Temporary ID: [REDACTED_AWS_KEY]', appliedCount: 1 });
    });

    it('does not detect unprefixed secret keys or standalone session tokens', () => {
      expect(Array.from(awsAccessKeyIdRule.detect('wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'))).toEqual([]);
      expect(Array.from(awsAccessKeyIdRule.detect('SYNTHETICSESSIONTOKENPLACEHOLDER'))).toEqual([]);
    });
  });
});
