const path = require('node:path');

// Keep package.json as the base release version. Rebuilding an existing
// hotfix replaces its suffix rather than accumulating hotfix/date segments.
function hotfixVersion(version, date = new Date()) {
  const base = version.replace(/-hotfix(?:-\d{8})?$/i, '');
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const part = (type) => parts.find((value) => value.type === type).value;
  return `${base}-hotfix-${part('year')}${part('month')}${part('day')}`;
}

module.exports = { hotfixVersion };
if (require.main === module) {
  const { version } = require(path.resolve(__dirname, '../package.json'));
  console.log(hotfixVersion(version));
}
