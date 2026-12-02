import type { DetectorRule } from '../types';
import { awsAccessKeyIdRule } from './aws';
import {
  defaultMvpRules,
  githubPatClassicRule,
  githubPatFineGrainedRule,
} from './github_pat';
import { openaiApiKeyRule } from './openai';

export * from './aws';
export * from './github_pat';
export * from './openai';

/**
 * Default built-in rule set covering GitHub PATs, OpenAI API keys, and AWS Access Key IDs.
 */
export const defaultRules: readonly DetectorRule[] = [
  ...defaultMvpRules,
  openaiApiKeyRule,
  awsAccessKeyIdRule,
];

export { githubPatClassicRule, githubPatFineGrainedRule, openaiApiKeyRule, awsAccessKeyIdRule };
