import type { DetectorRule, TextRange } from '../types';

const PRIVATE_LABELS = new Set([
  'PRIVATE KEY',
  'ENCRYPTED PRIVATE KEY',
  'RSA PRIVATE KEY',
  'EC PRIVATE KEY',
  'DSA PRIVATE KEY',
  'OPENSSH PRIVATE KEY',
]);
const BEGIN_PREFIX = '-----BEGIN ';
const END_PREFIX = '-----END ';
const BOUNDARY_SUFFIX = '-----';
const BODY_LINE = /^[A-Za-z0-9+/=_-]+$/;
const MAX_BLOCK_SCAN_CODE_UNITS = 32_768;
const MAX_BODY_LINE_CODE_UNITS = 1_024;

/** Detect complete, structurally plausible PEM private-key blocks. This is not
 * cryptographic parsing or validation; legacy labels are explicit textual support. */
export const pemPrivateKeyRule: DetectorRule = {
  id: 'pem_private_key',
  category: 'pem_private_key',
  mask: '-----BEGIN •••• KEY-----',
  replacementText: '[REDACTED_PRIVATE_KEY]',
  *detect(text: string): Iterable<TextRange> {
    let lineStart = 0;
    while (lineStart < text.length) {
      let lineEnd = text.indexOf('\n', lineStart);
      if (lineEnd < 0) lineEnd = text.length;
      const lineStop = lineEnd > lineStart && text.charCodeAt(lineEnd - 1) === 13 ? lineEnd - 1 : lineEnd;
      const line = text.slice(lineStart, lineStop);
      if (line.startsWith(BEGIN_PREFIX) && line.endsWith(BOUNDARY_SUFFIX)) {
        const label = line.slice(BEGIN_PREFIX.length, -BOUNDARY_SUFFIX.length);
        if (PRIVATE_LABELS.has(label)) {
          const blockEnd = findBlockEnd(text, lineEnd < text.length ? lineEnd + 1 : lineEnd, label);
          if (blockEnd !== null) {
            yield { start: lineStart, end: blockEnd };
            lineStart = blockEnd;
            continue;
          }
          const nestedBoundary = findNestedBoundary(text, lineEnd < text.length ? lineEnd + 1 : lineEnd);
          if (nestedBoundary !== null) {
            if (nestedBoundary === lineStart) {
              lineStart = lineEnd < text.length ? lineEnd + 1 : text.length;
              continue;
            }
            lineStart = nestedBoundary;
            continue;
          }
        }
        lineStart = lineEnd < text.length ? lineEnd + 1 : text.length;
        continue;
      }
      if (line.startsWith(BEGIN_PREFIX) || line.startsWith(END_PREFIX)) {
        lineStart = lineEnd < text.length ? lineEnd + 1 : text.length;
        continue;
      }
      lineStart = lineEnd < text.length ? lineEnd + 1 : text.length;
    }
  },
};

function findBlockEnd(text: string, from: number, label: string): number | null {
  let cursor = from;
  let bodyLines = 0;
  let bodyChars = 0;
  let plausible = true;
  while (cursor <= text.length && cursor - from <= MAX_BLOCK_SCAN_CODE_UNITS) {
    let lineEnd = text.indexOf('\n', cursor);
    if (lineEnd < 0) lineEnd = text.length;
    const stop = lineEnd > cursor && text.charCodeAt(lineEnd - 1) === 13 ? lineEnd - 1 : lineEnd;
    const line = text.slice(cursor, stop);
    if (line.startsWith(BEGIN_PREFIX)) return null;
    if (line.startsWith(END_PREFIX)) {
      if (
        line === `${END_PREFIX}${label}${BOUNDARY_SUFFIX}` &&
        bodyLines > 0 &&
        bodyChars > 0 &&
        plausible
      ) return lineEnd;
      return null;
    }
    if (line.length === 0 || line.length > MAX_BODY_LINE_CODE_UNITS || !BODY_LINE.test(line)) plausible = false;
    bodyLines += 1;
    bodyChars += line.length;
    if (bodyChars > 16_384 || bodyLines > 256) return null;
    if (lineEnd === text.length) return null;
    cursor = lineEnd + 1;
  }
  return null;
}

/** Return the start of the next boundary line so the outer scanner can inspect it. */
function findNestedBoundary(text: string, from: number): number | null {
  let cursor = from;
  const limit = Math.min(text.length, from + MAX_BLOCK_SCAN_CODE_UNITS);
  while (cursor < limit) {
    let end = text.indexOf('\n', cursor);
    if (end < 0 || end > limit) end = limit;
    const stop = end > cursor && text.charCodeAt(end - 1) === 13 ? end - 1 : end;
    const line = text.slice(cursor, stop);
    if (line.startsWith(BEGIN_PREFIX)) {
      // An immediate BEGIN is nested inside the rejected candidate; skip that
      // boundary. A later BEGIN starts an independent candidate and is retained.
      return cursor === from ? (end < text.length ? end + 1 : end) : cursor;
    }
    if (line.startsWith(END_PREFIX)) return end < text.length ? end + 1 : end;
    if (end === text.length) return null;
    cursor = end + 1;
  }
  return null;
}
