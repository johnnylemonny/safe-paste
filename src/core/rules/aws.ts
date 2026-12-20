import type { DetectorRule, TextRange } from '../types';

/**
 * Regular expression for AWS Access Key IDs (long-term `AKIA` and temporary `ASIA`).
 *
 * Structure:
 * - Prefix: 'AKIA' or 'ASIA' (4 characters)
 * - Payload: 16 uppercase alphanumeric characters (`[A-Z0-9]{16}`)
 * - Total length: 20 UTF-16 code units
 *
 * Boundaries:
 * - Negative lookbehind and lookahead on `[A-Za-z0-9_]` prevent matching inside
 *   longer identifiers (e.g., `MY_AKIA...` or `AKIA..._TEST`).
 */
export const AWS_ACCESS_KEY_ID_REGEX =
  /(?<![A-Za-z0-9_])((?:AKIA|ASIA)[A-Z0-9]{16})(?![A-Za-z0-9_])/g;

/**
 * Detector rule for AWS Access Key IDs (`AKIA...` and `ASIA...`).
 * Yields matched UTF-16 code unit intervals without constructing Finding objects.
 */
export const awsAccessKeyIdRule: DetectorRule = {
  id: 'aws_access_key_id',
  category: 'aws_access_key_id',
  mask: 'AKIA••••••••',
  replacementText: '[REDACTED_AWS_KEY]',
  *detect(text: string): Iterable<TextRange> {
    const regex = new RegExp(AWS_ACCESS_KEY_ID_REGEX.source, 'g');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      yield {
        start: match.index,
        end: match.index + match[0].length,
      };
    }
  },
};
