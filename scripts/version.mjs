import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function validVersion(version) {
  return typeof version === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) &&
    version.split('.').every((part) => Number(part) <= 65535);
}

export function verifyVersions(root = '.', tag) {
  const read = (file) => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
  const pkg = read('package.json');
  const lock = read('package-lock.json');
  const manifest = read('public/manifest.json');
  const versions = [pkg.version, lock.version, lock.packages?.['']?.version, manifest.version];
  if (!versions.every(validVersion) || !versions.every((v) => v === versions[0])) {
    throw new Error(`Invalid or mismatched versions: ${versions.join(', ')}`);
  }
  if (tag !== undefined && tag !== `v${versions[0]}`) throw new Error(`Tag ${tag} does not match v${versions[0]}`);
  return versions[0];
}

export function syncManifest(root = '.') {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  if (!validVersion(pkg.version)) throw new Error('Invalid package version');
  const file = resolve(root, 'public/manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  manifest.version = pkg.version;
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  return verifyVersions(root);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [command = 'verify', value] = process.argv.slice(2);
    if (command === 'verify') console.log(verifyVersions('.', value));
    else if (command === 'sync') console.log(syncManifest());
    else throw new Error('Usage: node scripts/version.mjs verify [tag] | sync');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
