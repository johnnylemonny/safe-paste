import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { verifyVersions, syncManifest, validVersion } from './version.mjs';

function fixture(t, version = '0.0.0') {
  const dir = mkdtempSync(join(tmpdir(), 'safe-paste-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'public'));
  mkdirSync(join(dir, 'scripts'));
  for (const f of ['version.mjs', 'verify-dist.mjs', 'package-release.sh', 'check-release-available.sh', 'check-release-absent.sh', 'check-tag-commit.sh', 'recover-release-asset.sh']) cpSync(resolve('scripts', f), join(dir, 'scripts', f));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'safe-paste', version }));
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'safe-paste', version, lockfileVersion: 3, packages: { '': { name: 'safe-paste', version } } }));
  writeFileSync(join(dir, 'public/manifest.json'), JSON.stringify({ manifest_version: 3, version, content_scripts: [{ js: ['content-script.js'] }] }));
  return dir;
}
function run(dir, command, args, env = {}) {
  return spawnSync(command, args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
}

test('validates versions and tag strictly', (t) => {
  const dir = fixture(t);
  assert.equal(verifyVersions(dir, 'v0.0.0'), '0.0.0');
  for (const v of ['v0.1.0', '01.2.3', '1.2', '1.2.3-beta', '65536.0.0', '', undefined]) assert.equal(validVersion(v), false);
  assert.throws(() => verifyVersions(dir, 'v0.1.0'), /Tag/);
  const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json')));
  lock.packages[''].version = '0.1.0';
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
  assert.throws(() => verifyVersions(dir), /mismatched/);
  lock.packages[''].version = '0.0.0'; lock.version = '0.1.0';
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
  assert.throws(() => verifyVersions(dir), /mismatched/);
});

test('npm explicit first release synchronizes all files', (t) => {
  const dir = fixture(t);
  const result = run(dir, 'npm', ['version', '0.1.0', '--no-git-tag-version', '--ignore-scripts']);
  assert.equal(result.status, 0, result.stderr);
  assert.throws(() => verifyVersions(dir), /mismatched/);
  assert.equal(syncManifest(dir), '0.1.0');
  assert.equal(verifyVersions(dir, 'v0.1.0'), '0.1.0');
});

test('packages only a valid built extension with root manifest', (t) => {
  const dir = fixture(t, '0.1.0');
  assert.notEqual(run(dir, 'bash', ['scripts/package-release.sh', 'v0.1.0']).status, 0);
  mkdirSync(join(dir, 'dist'));
  cpSync(join(dir, 'public/manifest.json'), join(dir, 'dist/manifest.json'));
  assert.notEqual(run(dir, 'bash', ['scripts/package-release.sh', 'v0.1.0']).status, 0);
  writeFileSync(join(dir, 'dist/content-script.js'), 'console.log(1);');
  assert.notEqual(run(dir, 'bash', ['scripts/package-release.sh', 'v0.2.0']).status, 0);
  const result = run(dir, 'bash', ['scripts/package-release.sh', 'v0.1.0']);
  assert.equal(result.status, 0, result.stderr);
  const entries = run(dir, 'unzip', ['-Z1', 'safe-paste-v0.1.0.zip']).stdout.trim().split('\n');
  assert.deepEqual(entries.sort(), ['content-script.js', 'manifest.json']);
  assert.notEqual(run(dir, 'bash', ['scripts/package-release.sh', 'v0.1.0']).status, 0);
});

test('existing remote refs, releases, PRs and API failures stop automation', (t) => {
  const dir = fixture(t);
  const bin = join(dir, 'bin'); mkdirSync(bin);
  for (const [name, content] of Object.entries({ git: '#!/bin/sh\n[ "$REF_FAILURE" != 1 ] || exit 1\nprintf "%s" "$REF_RESULT"\n', gh: '#!/bin/sh\n[ "$GH_FAILURE" != 1 ] || exit 1\ncase "$1" in pr) printf "%s" "$PR_RESULT" ;; *) printf "%s" "$RELEASE_RESULT" ;; esac\n' })) {
    writeFileSync(join(bin, name), content); chmodSync(join(bin, name), 0o755);
  }
  const env = { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/repo' };
  const bump = (extra = {}) => run(dir, 'bash', ['scripts/check-release-available.sh', '0.1.0'], { ...env, ...extra }).status;
  const publish = (extra = {}) => run(dir, 'bash', ['scripts/check-release-absent.sh', 'v0.1.0'], { ...env, ...extra }).status;
  assert.equal(bump(), 0); assert.equal(publish(), 0);
  for (const extra of [{ REF_RESULT: 'tag or branch' }, { RELEASE_RESULT: 'v0.1.0' }, { PR_RESULT: '42' }, { REF_FAILURE: '1' }, { GH_FAILURE: '1' }]) assert.notEqual(bump(extra), 0);
  for (const extra of [{ RELEASE_RESULT: 'v0.1.0' }, { GH_FAILURE: '1' }]) assert.notEqual(publish(extra), 0);
});


test('remote tag must still point to the checked-out commit', (t) => {
  const dir = fixture(t);
  const bin = join(dir, 'bin'); mkdirSync(bin);
  const git = join(bin, 'git');
  writeFileSync(git, '#!/bin/sh\ncase "$1" in rev-parse) echo abc ;; ls-remote) printf "%b" "$TAG_REFS" ;; esac\n');
  chmodSync(git, 0o755);
  const check = (refs) => run(dir, 'bash', ['scripts/check-tag-commit.sh', 'v0.1.0'], { PATH: `${bin}:${process.env.PATH}`, TAG_REFS: refs }).status;
  assert.equal(check('abc\trefs/tags/v0.1.0\n'), 0);
  assert.equal(check('object\trefs/tags/v0.1.0\nabc\trefs/tags/v0.1.0^{}\n'), 0);
  assert.notEqual(check('other\trefs/tags/v0.1.0\n'), 0);
  assert.notEqual(check(''), 0);
});

test('recover-release-asset.sh enforces fail-safe guards, dry-run default, and no-clobber upload', (t) => {
  const dir = fixture(t, '0.1.0');
  const bin = join(dir, 'bin'); mkdirSync(bin);
  const logFile = join(dir, 'gh-calls.log');
  writeFileSync(join(bin, 'git'), `#!/bin/sh
case "$1" in
  status) printf "%s" "$GIT_STATUS" ;;
  rev-parse) echo abc ;;
  ls-remote) printf "%b" "$TAG_REFS" ;;
  *) exit 1 ;;
esac
`);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh
printf "%s\\n" "$*" >> "$GH_LOG"
if [ "$1" = "release" ] && [ "$2" = "view" ]; then
  [ "$GH_VIEW_FAIL" != 1 ] || exit 1
  printf "%s" "$GH_VIEW_JSON"
  exit 0
fi
if [ "$1" = "release" ] && [ "$2" = "upload" ]; then
  [ "$GH_UPLOAD_FAIL" != 1 ] || exit 1
  exit 0
fi
exit 1
`);
  chmodSync(join(bin, 'git'), 0o755);
  chmodSync(join(bin, 'gh'), 0o755);

  const baseEnv = {
    PATH: `${bin}:${process.env.PATH}`,
    GITHUB_REPOSITORY: 'owner/repo',
    GIT_STATUS: '',
    TAG_REFS: 'abc\trefs/tags/v0.1.0\n',
    GH_LOG: logFile,
    GH_VIEW_JSON: JSON.stringify({ tagName: 'v0.1.0', isDraft: false, assets: [] }),
  };

  const recover = (args, extra = {}) =>
    run(dir, 'bash', ['scripts/recover-release-asset.sh', ...args], { ...baseEnv, ...extra });

  // Refuses missing GITHUB_REPOSITORY, invalid args, version mismatch, dirty tree, and wrong tag SHA.
  assert.notEqual(recover(['v0.1.0'], { GITHUB_REPOSITORY: '' }).status, 0);
  assert.notEqual(recover(['v0.1.0', '--clobber']).status, 0);
  assert.notEqual(recover(['v0.2.0']).status, 0);
  assert.notEqual(recover(['v0.1.0'], { GIT_STATUS: ' M README.md\n' }).status, 0);
  assert.notEqual(recover(['v0.1.0'], { TAG_REFS: 'other\trefs/tags/v0.1.0\n' }).status, 0);

  // Refuses when the release does not exist / API fails, or when the asset name already exists.
  assert.notEqual(recover(['v0.1.0'], { GH_VIEW_FAIL: '1' }).status, 0);
  assert.notEqual(
    recover(['v0.1.0'], {
      GH_VIEW_JSON: JSON.stringify({ tagName: 'v0.1.0', isDraft: false, assets: [{ name: 'safe-paste-v0.1.0.zip' }] }),
    }).status,
    0,
  );

  // Refuses missing/unverified dist/.
  assert.notEqual(recover(['v0.1.0']).status, 0);

  // Prepare valid built extension.
  mkdirSync(join(dir, 'dist'));
  cpSync(join(dir, 'public/manifest.json'), join(dir, 'dist/manifest.json'));
  writeFileSync(join(dir, 'dist/content-script.js'), 'console.log(1);');

  // Dry-run packages and prints SHA-256 without calling gh release upload.
  const dryRun = recover(['v0.1.0']);
  assert.equal(dryRun.status, 0, dryRun.stderr);
  assert.match(dryRun.stdout, /sha256:[0-9a-f]{64}/);
  assert.match(dryRun.stdout, /Dry run complete/);
  const dryCalls = readFileSync(logFile, 'utf8');
  assert.doesNotMatch(dryCalls, /release upload/);

  // Remove archive created by dry-run so --upload exercises packaging + upload end-to-end.
  rmSync(join(dir, 'safe-paste-v0.1.0.zip'));
  writeFileSync(logFile, '');

  const upload = recover(['v0.1.0', '--upload']);
  assert.equal(upload.status, 0, upload.stderr);
  const uploadCalls = readFileSync(logFile, 'utf8');
  assert.match(uploadCalls, /release upload v0\.1\.0 safe-paste-v0\.1\.0\.zip -R owner\/repo/);
  assert.doesNotMatch(uploadCalls, /--clobber/);
});
