import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { detect } from '../../src/core/detect';
import { defaultRules } from '../../src/core/rules';
import type { DetectorRule, Finding } from '../../src/core/types';
import {
  implementedResearchGoRules,
  proposedGoRules,
  remainingExperimentalGoRules,
} from './proposed-go-rules';

interface ExpectedMatch {
  readonly category: string;
  readonly value: string;
}

interface CorpusCase {
  readonly id: string;
  readonly kind: 'positive' | 'negative' | 'boundary' | 'overlap' | 'multiple';
  readonly text?: string;
  readonly parts?: readonly string[];
  readonly currentCore: readonly ExpectedMatch[];
  readonly proposedGo: readonly ExpectedMatch[];
  readonly combined?: readonly ExpectedMatch[];
}

interface CorpusFile {
  readonly version: string;
  readonly cases: readonly CorpusCase[];
}

const researchDir = dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  readFileSync(resolve(researchDir, 'corpus.json'), 'utf8'),
) as CorpusFile;

function caseText(entry: CorpusCase): string {
  if (entry.parts) {
    return entry.parts.join('');
  }
  if (typeof entry.text === 'string') {
    return entry.text;
  }
  throw new Error(`${entry.id}: case must provide text or parts`);
}

function locate(text: string, value: string, used: Set<string>): { start: number; end: number } {
  let from = 0;
  while (from <= text.length) {
    const start = text.indexOf(value, from);
    if (start < 0) {
      throw new Error(`value not found in case text: ${value}`);
    }
    const key = `${start}:${start + value.length}`;
    if (!used.has(key)) {
      used.add(key);
      return { start, end: start + value.length };
    }
    from = start + 1;
  }
  throw new Error(`value not found in case text: ${value}`);
}

function actualMatches(findings: readonly Finding[], text: string): ExpectedMatch[] {
  return findings.map((finding) => ({
    category: finding.category,
    value: text.slice(finding.range.start, finding.range.end),
  }));
}

function expectedRanges(
  text: string,
  expected: readonly ExpectedMatch[],
): Array<ExpectedMatch & { start: number; end: number }> {
  const used = new Set<string>();
  return expected.map((item) => ({
    ...item,
    ...locate(text, item.value, used),
  }));
}

function assertFindings(
  caseId: string,
  mode: string,
  text: string,
  findings: readonly Finding[],
  expected: readonly ExpectedMatch[],
): void {
  const actual = actualMatches(findings, text);
  expect(actual, `${caseId} ${mode} values`).toEqual(
    expected.map((item) => ({ category: item.category, value: item.value })),
  );

  const ranges = expectedRanges(text, expected);
  expect(
    findings.map((finding) => ({
      category: finding.category,
      start: finding.range.start,
      end: finding.range.end,
    })),
    `${caseId} ${mode} ranges`,
  ).toEqual(
    ranges.map((item) => ({
      category: item.category,
      start: item.start,
      end: item.end,
    })),
  );
}

function run(text: string, rules?: readonly DetectorRule[]) {
  const result = rules ? detect(text, { rules }) : detect(text);
  if (result.status === 'failed' || result.status === 'limit_exceeded') {
    throw new Error(`detect status ${result.status}`);
  }
  return result;
}

describe('issue 55 research evaluation', () => {
  it('keeps research matchers out of production defaultRules', () => {
    const productionIds = new Set(defaultRules.map((rule) => rule.id));
    for (const rule of proposedGoRules) {
      expect(productionIds.has(rule.id)).toBe(false);
    }
  });

  it('keeps implemented research matchers out of the combined experimental run', () => {
    const remainingIds = new Set(remainingExperimentalGoRules.map((rule) => rule.id));
    for (const rule of implementedResearchGoRules) {
      expect(remainingIds.has(rule.id)).toBe(false);
    }
    expect(defaultRules.some((rule) => rule.id === 'cloudflare_api_token')).toBe(true);
  });

  it('evaluates current Core, proposed GO rules, and combined research findings', () => {
    const failures: string[] = [];
    let currentPass = 0;
    let proposedPass = 0;
    let combinedPass = 0;
    let combinedTotal = 0;

    for (const entry of corpus.cases) {
      const text = caseText(entry);
      try {
        const current = run(text);
        assertFindings(entry.id, 'currentCore', text, current.findings, entry.currentCore);
        currentPass += 1;
      } catch (error) {
        failures.push(`${entry.id} currentCore: ${error instanceof Error ? error.message : String(error)}`);
      }

      try {
        const proposed = run(text, proposedGoRules);
        assertFindings(entry.id, 'proposedGo', text, proposed.findings, entry.proposedGo);
        proposedPass += 1;
      } catch (error) {
        failures.push(`${entry.id} proposedGo: ${error instanceof Error ? error.message : String(error)}`);
      }

      if (entry.combined) {
        combinedTotal += 1;
        try {
          const combined = run(text, [...defaultRules, ...remainingExperimentalGoRules]);
          assertFindings(entry.id, 'combined', text, combined.findings, entry.combined);
          combinedPass += 1;
        } catch (error) {
          failures.push(`${entry.id} combined: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }

    const total = corpus.cases.length;
    console.log(
      [
        'SafePaste research evaluation',
        `corpus: scripts/research/corpus.json v${corpus.version}`,
        `cases: ${total}`,
        `${currentPass === total ? 'PASS' : 'FAIL'} current Core: ${currentPass}/${total}`,
        `${proposedPass === total ? 'PASS' : 'FAIL'} proposed GO: ${proposedPass}/${total}`,
        `${combinedPass === combinedTotal ? 'PASS' : 'FAIL'} combined research run: ${combinedPass}/${combinedTotal}`,
      ].join('\n'),
    );

    if (failures.length > 0) {
      console.log(failures.join('\n'));
    }

    expect(failures, failures.join('\n')).toEqual([]);
  });
});
