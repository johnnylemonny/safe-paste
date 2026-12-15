import { describe, expect, it } from 'vitest';
import { detect } from '../../../src/core/detect';
import { redact } from '../../../src/core/redact';
import { databaseUrlRule } from '../../../src/core/rules/database_url';
import { jwtRule } from '../../../src/core/rules/jwt';

// Synthetic values only; no signatures are valid.
const encode = (value: string) => Buffer.from(value).toString('base64url');
const header = encode('{"alg":"HS256","typ":"JWT"}');
const payload = encode('{"sub":"synthetic-user"}');
const signature = 'A'.repeat(32);
const jwt = `${header}.${payload}.${signature}`;
const ranges = (text: string, rule: typeof jwtRule) => Array.from(rule.detect(text));

it('redacts mixed synthetic credentials at exact UTF-16 ranges while preserving surrounding text', () => {
  const installationJwt = `${header}.${encode('{"iss":"ghs-install"}')}.${signature}`;
  const examples = [
    [`ghp_${'A'.repeat(36)}`, '[REDACTED_GITHUB_PAT]'],
    [`github_pat_${'B'.repeat(82)}`, '[REDACTED_GITHUB_PAT]'],
    [`gho_${'O'.repeat(36)}`, '[REDACTED_GITHUB_TOKEN]'],
    [`ghs_99_${installationJwt}`, '[REDACTED_GITHUB_TOKEN]'],
    [`sk-proj-${'C'.repeat(48)}`, '[REDACTED_OPENAI_KEY]'],
    [`AKIA${'D'.repeat(16)}`, '[REDACTED_AWS_KEY]'],
    [jwt, '[REDACTED_JWT]'],
    ['postgres://user:pass@host/db?x=1', '[REDACTED_DATABASE_URL]'],
  ];
  const input = `😺 ${examples.map(([value]) => value).join(' | ')} end`;
  const result = detect(input);
  expect(result.status).toBe('findings');
  expect(result.findings).toHaveLength(examples.length);
  for (const [index, [value]] of examples.entries()) {
    const start = input.indexOf(value!);
    expect(result.findings[index]!.range).toEqual({ start, end: start + value!.length });
  }
  expect(redact(input, result.findings)).toEqual({
    success: true,
    text: `😺 ${examples.map(([, replacement]) => replacement).join(' | ')} end`,
    appliedCount: examples.length,
  });
});

describe('JWT detection', () => {
  it('detects complete tokens with UTF-16 offsets and fixed metadata', () => {
    const text = `😺 Bearer ${jwt}.`;
    const result = detect(text);
    expect(result.status).toBe('findings');
    const finding = result.findings[0]!;
    expect(finding.range).toEqual({ start: text.indexOf(jwt), end: text.indexOf(jwt) + jwt.length });
    expect(finding.category).toBe('jwt');
    expect(finding.mask).toBe('JWT ••••');
    expect(JSON.stringify(result)).not.toContain(jwt);
    expect(redact(text, result.findings)).toEqual({ success: true, text: '😺 Bearer [REDACTED_JWT].', appliedCount: 1 });
  });

  it('accepts UTF-8 JSON claims', () => {
    const token = `${header}.${encode('{"sub":"猫😺"}')}.${signature}`;
    expect(ranges(token, jwtRule)).toEqual([{ start: 0, end: token.length }]);
  });

  it('rejects unsigned, malformed, embedded, oversized, and non-JSON tokens', () => {
    const cases = [
      `${encode('{"alg":"none"}')}.${payload}.${signature}`,
      `${encode('{"typ":"JWT"}')}.${payload}.${signature}`,
      `${encode('{"alg":1}')}.${payload}.${signature}`,
      `${header}.${encode('{"broken":')}.${signature}`,
      `${header}.${payload}.short`,
      `${header}.${payload}.${'A'.repeat(2049)}`,
      `${header}.${payload}.${signature}.extra`,
      `prefix_${jwt}`,
      `${header}.${'A'.repeat(9000)}.${signature}`,
      `${header}.${payload}.${'A'.repeat(17)}`,
      `${header}.${payload}.${'A'.repeat(17)}B`,
      `${header}.eyJ4Ijoi_wIn0.${signature}`,
    ];
    for (const value of cases) expect(ranges(value, jwtRule), value).toEqual([]);
  });

  it('handles many near matches within the input budget', () => {
    expect(detect(`${header}.${payload}.short `.repeat(400)).status).toBe('clean');
    expect(detect(`${'.'.repeat(100_000)}x`).status).toBe('clean');
  });
});

describe('database URL detection', () => {
  it.each(['postgres', 'postgresql', 'mysql', 'mongodb', 'mongodb+srv', 'redis', 'rediss'])('detects %s credentials and the entire URL', (scheme) => {
    const url = `${scheme}://user:p%40ss@db.example:5432/name?key=synthetic`;
    const input = `😺 "${url}"`;
    const result = detect(input);
    expect(result.status).toBe('findings');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]!.range).toEqual({ start: input.indexOf(url), end: input.indexOf(url) + url.length });
    expect(result.findings[0]!.mask).toBe('db://••••@••••');
    expect(JSON.stringify(result)).not.toContain('p%40ss');
    expect(redact(input, result.findings)).toEqual({ success: true, text: '😺 "[REDACTED_DATABASE_URL]"', appliedCount: 1 });
  });

  it.each([
    ['Check (postgres://user:pass@host/db), please.', 'postgres://user:pass@host/db', 'Check ([REDACTED_DATABASE_URL]), please.'],
    ['URL: postgres://user:pass@host/db.', 'postgres://user:pass@host/db', 'URL: [REDACTED_DATABASE_URL].'],
    ['URL: postgres://user:pass@host/db?x=1,2', 'postgres://user:pass@host/db?x=1,2', 'URL: [REDACTED_DATABASE_URL]'],
    ['[database](postgres://user:pass@host/db)', 'postgres://user:pass@host/db', '[database]([REDACTED_DATABASE_URL])'],
    ['[database](postgres://user:pass@host/db?x=(one,two)).', 'postgres://user:pass@host/db?x=(one,two)', '[database]([REDACTED_DATABASE_URL]).'],
    ['See [postgres://user:pass@[::1]:5432/db], please.', 'postgres://user:pass@[::1]:5432/db', 'See [[REDACTED_DATABASE_URL]], please.'],
    ['See {postgres://user:pass@host/db}.', 'postgres://user:pass@host/db', 'See {[REDACTED_DATABASE_URL]}.'],
    ['See "postgres://user:p%40ss@host/db".', 'postgres://user:p%40ss@host/db', 'See "[REDACTED_DATABASE_URL]".'],
    ['See "postgres://user:pass@host/db."', 'postgres://user:pass@host/db.', 'See "[REDACTED_DATABASE_URL]"'],
    ['See <postgres://user:pass@host/db.>', 'postgres://user:pass@host/db.', 'See <[REDACTED_DATABASE_URL]>'],
    ['mongodb://user:pass@db1:27017,db2:27017/test', 'mongodb://user:pass@db1:27017,db2:27017/test', '[REDACTED_DATABASE_URL]'],
    ['URL: postgres://user:pass@host/db?x=a(b),c!&token=secret.', 'postgres://user:pass@host/db?x=a(b),c!&token=secret.', 'URL: [REDACTED_DATABASE_URL]'],
    ['URL: postgres://user:pass@host/db?password=secret,', 'postgres://user:pass@host/db?password=secret,', 'URL: [REDACTED_DATABASE_URL]'],
    ['URL: postgres://user:pass@host/db,', 'postgres://user:pass@host/db,', 'URL: [REDACTED_DATABASE_URL]'],
    ['(postgres://user:pa)ss@host/db), please.', 'postgres://user:pa)ss@host/db),', '([REDACTED_DATABASE_URL] please.'],
    ['(postgres://user:pass@host/db(open), please.', 'postgres://user:pass@host/db(open),', '([REDACTED_DATABASE_URL] please.'],
  ])('redacts the exact URL range in %s', (input, url, expected) => {
    const result = detect(input, { rules: [databaseUrlRule] });
    expect(result.status).toBe('findings');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]!.range).toEqual({ start: input.indexOf(url), end: input.indexOf(url) + url.length });
    expect(redact(input, result.findings)).toEqual({ success: true, text: expected, appliedCount: 1 });
  });

  it('supports IPv6, host lists, and multiple URLs', () => {
    const input = 'redis://user:pass@[::1]:6379 mongodb://user:pass@db1:27017,db2:27017/test';
    expect(ranges(input, databaseUrlRule)).toHaveLength(2);
  });

  it('rejects missing credentials, unknown schemes, malformed encodings and overlong URLs', () => {
    for (const input of [
      'postgres://localhost/db', 'postgres://user@localhost/db', 'postgres://:pass@host/db',
      'postgres://user:@host/db', 'postgres://user:pass@/db', 'https://user:pass@host',
      'postgres://user:p%zz@host/db', 'postgres://user:p@ss@host/db',
      `postgres://user:pass@host/${'x'.repeat(4096)}`,
      'prefix-postgres://user:pass@host/db', 'prefix_postgres://user:pass@host/db',
    ]) expect(ranges(input, databaseUrlRule), input).toEqual([]);
  });

  it('merges overlapping findings without exposing credential fragments', () => {
    const pat = `ghp_${'A'.repeat(36)}`;
    const url = `postgres://user:${pat}@host/db`;
    const result = detect(url);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]!.range).toEqual({ start: 0, end: url.length });
    expect(redact(url, result.findings)).toEqual({ success: true, text: '[REDACTED_DATABASE_URL]', appliedCount: 1 });
  });

  it('honors shared finding and input limits', () => {
    const url = 'postgres://user:pass@host/db';
    expect(detect(`${url} ${url}`, { maxFindings: 1 }).status).toBe('limit_exceeded');
    expect(detect(url, { maxInputLength: 4 }).status).toBe('limit_exceeded');
  });
});
