const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { hotfixVersion } = require('../../hotfix-version.cjs');

const date = new Date('2026-11-24T16:05:00Z');
for (const [base, expected] of [
  ['0.2.3-beta', '0.2.3-beta-hotfix-20261125'],
  ['0.2.3-beta-hotfix', '0.2.3-beta-hotfix-20261125'],
  ['0.2.3-beta-hotfix-20261120', '0.2.3-beta-hotfix-20261125'],
  ['0.3.0-rc.1', '0.3.0-rc.1-hotfix-20261125'],
  ['1.0.0', '1.0.0-hotfix-20261125']
]) {
  const version = hotfixVersion(base, date);
  assert.equal(version, expected);
  const validation = spawnSync(process.execPath, [require.resolve('../../installer-version.cjs'), version], {
    encoding: 'utf8'
  });
  assert.equal(validation.status, 0, validation.stderr);
  assert(validation.stdout.includes(`CubeBricks-v${expected}-win-x64-setup.exe`));
}
assert.equal(hotfixVersion('0.2.3-beta', new Date('2026-11-24T15:59:59Z')), '0.2.3-beta-hotfix-20261124');
console.log('Hotfix versions: base release, existing hotfix, installer names and release-date boundary passed.');
