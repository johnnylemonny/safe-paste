import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { verifyVersions } from './version.mjs';

try {
  const version = verifyVersions('.', process.argv[2]);
  const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8'));
  const sourceManifest = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
  if (!isDeepStrictEqual(manifest, sourceManifest) || manifest.manifest_version !== 3 || manifest.version !== version ||
      !manifest.content_scripts?.some((script) => script.js?.includes('content-script.js'))) {
    throw new Error('Built manifest is not the expected versioned MV3 content-script manifest');
  }
  if (!statSync(resolve('dist/content-script.js')).isFile() || !statSync(resolve('dist/content-script.js')).size) {
    throw new Error('Built content script is missing or empty');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
