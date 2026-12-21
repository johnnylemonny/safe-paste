import type { DetectorRule } from '../types';
import { awsAccessKeyIdRule } from './aws';
import { cloudflareApiTokenRule } from './cloudflare';
import { databaseUrlRule } from './database_url';
import { jwtRule } from './jwt';
import { gitlabAccessTokenRule } from './gitlab';
import { pemPrivateKeyRule } from './pem_private_key';
import {
  defaultMvpRules,
  githubAppInstallationTokenRule,
  githubAppRefreshTokenRule,
  githubAppUserTokenRule,
  githubOauthAccessTokenRule,
  githubPatClassicRule,
  githubPatFineGrainedRule,
} from './github_pat';
import { openaiApiKeyRule } from './openai';

export * from './aws';
export * from './cloudflare';
export * from './database_url';
export * from './jwt';
export * from './gitlab';
export * from './github_pat';
export * from './openai';
export * from './pem_private_key';

/**
 * Default built-in rule set covering supported credentials and credential-bearing database URLs.
 */
export const defaultRules: readonly DetectorRule[] = [
  ...defaultMvpRules,
  openaiApiKeyRule,
  awsAccessKeyIdRule,
  cloudflareApiTokenRule,
  jwtRule,
  databaseUrlRule,
  gitlabAccessTokenRule,
  pemPrivateKeyRule,
];

export {
  githubPatClassicRule,
  githubPatFineGrainedRule,
  githubOauthAccessTokenRule,
  githubAppUserTokenRule,
  githubAppInstallationTokenRule,
  githubAppRefreshTokenRule,
  openaiApiKeyRule,
  awsAccessKeyIdRule,
  cloudflareApiTokenRule,
  gitlabAccessTokenRule,
  pemPrivateKeyRule,
};
