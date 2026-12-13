// Publish the locally built installer with Git's existing GitHub credential.
// Credentials stay in process memory; --dry-run writes a reviewable local plan.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const repository = 'Lazy-Pillow-Minecraft/CubeBricks';
const version = require(path.join(root, 'package.json')).version;
const tag = `v${version}`,
  rollingTag = 'beta';
const base = `https://api.github.com/repos/${repository}`;
const argument = (name) => process.argv.find((value) => value.startsWith(`${name}=`))?.slice(name.length + 1);
const commit = argument('--commit');
const dryRun = process.argv.includes('--dry-run');
const build = path.join(root, 'build', `release-${version}`);
const dist = path.join(root, 'dist');
const name = `CubeBricks-v${version}-win-x64-setup.exe`;
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const journal = [];
let token;

function credential() {
  const result = spawnSync('git', ['credential', 'fill'], {
    cwd: root,
    input: 'protocol=https\nhost=github.com\n\n',
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' }
  });
  const fields = Object.fromEntries(
    (result.stdout || '')
      .trim()
      .split('\n')
      .map((line) => {
        const index = line.indexOf('=');
        return [line.slice(0, index), line.slice(index + 1)];
      })
  );
  if (result.status !== 0 || !fields.password)
    throw Error('No existing GitHub credential is available. No release was changed.');
  return fields.password;
}

async function request(url, { method = 'GET', body, file, missing = false } = {}) {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    !['api.github.com', 'uploads.github.com'].includes(target.hostname) ||
    !target.pathname.startsWith(`/repos/${repository}/`)
  )
    throw Error('Unexpected GitHub API destination');
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'CubeBricks-release'
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (file) {
    headers['Content-Type'] =
      path.extname(file) === '.exe' ? 'application/vnd.microsoft.portable-executable' : 'application/octet-stream';
    headers['Content-Length'] = String(fs.statSync(file).size);
  }
  const response = await fetch(url, {
    method,
    headers,
    body: file ? fs.createReadStream(file) : body === undefined ? undefined : JSON.stringify(body),
    ...(file ? { duplex: 'half' } : {}),
    signal: AbortSignal.timeout(file ? 300000 : 45000)
  });
  if (missing && response.status === 404) return null;
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Error(`GitHub ${method} ${target.pathname}: ${response.status} ${error.message || response.statusText}`);
  }
  return response.status === 204 ? null : response.json();
}

function record(action, details) {
  journal.push({ at: new Date().toISOString(), action, ...details });
  fs.writeFileSync(path.join(build, 'journal.json'), JSON.stringify(journal, null, 2));
}

async function verify(asset, entry) {
  if (asset.size !== entry.bytes) throw Error(`Uploaded size differs: ${entry.name}`);
  if (asset.digest) {
    if (asset.digest !== `sha256:${entry.sha256}`) throw Error(`Uploaded checksum differs: ${entry.name}`);
  } else {
    const response = await fetch(`${base}/releases/assets/${asset.id}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'CubeBricks-release'
      },
      signal: AbortSignal.timeout(300000)
    });
    if (!response.ok) throw Error(`Could not verify download: ${entry.name}`);
    const digest = crypto.createHash('sha256');
    for await (const chunk of response.body) digest.update(chunk);
    if (digest.digest('hex') !== entry.sha256) throw Error(`Downloaded checksum differs: ${entry.name}`);
  }
}

async function upload(release, entry, uploadName = entry.name) {
  console.log(`Uploading ${uploadName} (${entry.bytes} bytes)`);
  const url = `${release.upload_url.split('{')[0]}?name=${encodeURIComponent(uploadName)}`;
  const asset = await request(url, { method: 'POST', file: entry.file });
  await verify(asset, entry);
  record('uploaded', { release: release.id, asset: asset.id, name: asset.name, sha256: entry.sha256 });
  return asset;
}

async function replace(release, entry) {
  const assets = await request(`${base}/releases/${release.id}/assets?per_page=100`);
  const current = assets.find((asset) => asset.name === entry.name);
  if (current?.digest === `sha256:${entry.sha256}`) {
    await verify(current, entry);
    return;
  }
  const temporary = `${entry.name}.pending-${entry.sha256.slice(0, 12)}`;
  let staged = assets.find((asset) => asset.name === temporary);
  if (staged) await verify(staged, entry);
  else staged = await upload(release, entry, temporary);
  if (current)
    await request(`${base}/releases/assets/${current.id}`, {
      method: 'PATCH',
      body: { name: `${entry.name}.previous-${current.id}` }
    });
  try {
    await request(`${base}/releases/assets/${staged.id}`, { method: 'PATCH', body: { name: entry.name } });
  } catch (error) {
    if (current)
      await request(`${base}/releases/assets/${current.id}`, { method: 'PATCH', body: { name: entry.name } });
    throw error;
  }
  if (current) await request(`${base}/releases/assets/${current.id}`, { method: 'DELETE' });
  record('replaced', { release: release.id, name: entry.name, oldAsset: current?.id, newAsset: staged.id });
}

async function main() {
  if (!commit || !/^[a-f\d]{40}$/.test(commit))
    throw Error('Pass the exact source commit with --commit=<40-character SHA>.');
  fs.mkdirSync(build, { recursive: true });
  for (const [suffix, source] of [
    ['md', `docs/RELEASE_${version}.md`],
    ['en.md', `docs/RELEASE_${version}.en.md`]
  ])
    fs.copyFileSync(path.join(root, source), path.join(dist, `CubeBricks-v${version}-CHANGELOG.${suffix}`));
  const files = [name, `CubeBricks-v${version}-CHANGELOG.md`, `CubeBricks-v${version}-CHANGELOG.en.md`];
  const sums = files.map((filename) => `${hash(path.join(dist, filename))}  ${filename}`).join('\n') + '\n';
  fs.writeFileSync(path.join(dist, 'SHA256SUMS.txt'), sums);
  files.push('SHA256SUMS.txt');
  const entries = files.map((filename) => ({
    name: filename,
    file: path.join(dist, filename),
    bytes: fs.statSync(path.join(dist, filename)).size,
    sha256: hash(path.join(dist, filename))
  }));
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'website/data/release.json')));
  if (metadata.sha256 !== entries[0].sha256 || metadata.bytes !== entries[0].bytes || metadata.version !== version)
    throw Error('The website download metadata does not match this installer.');
  const source = `https://github.com/${repository}/blob/${commit}/`;
  let notes = fs.readFileSync(path.join(root, `docs/RELEASE_${version}.md`), 'utf8');
  notes = notes
    .replace(/\]\(RELEASE_[^)]+\.en\.md\)/g, `](${source}docs/RELEASE_${version}.en.md)`)
    .replace(/\]\(\.\.\/(README\.md|android\/README\.md)\)/g, `](${source}$1)`);
  const heading =
    `Windows x64 安装包：**[${name}](https://github.com/${repository}/releases/download/${tag}/${name})**\n\n` +
    `构建来源：\`${commit}\`。SHA256：\`${entries[0].sha256}\`。\n\n` +
    `[官网与教程](https://lazy-pillow-minecraft.github.io/CubeBricks/) · [下载与校验](https://lazy-pillow-minecraft.github.io/CubeBricks/download)\n\n`;
  const plan = {
    repository,
    tag,
    rollingTag,
    commit,
    version,
    entries: entries.map(({ file, ...rest }) => rest),
    preserveHistoricalAssets: true,
    versionReleaseBody: heading + notes
  };
  fs.writeFileSync(path.join(build, 'plan.json'), JSON.stringify(plan, null, 2));
  if (dryRun) {
    console.log(JSON.stringify(plan.entries, null, 2));
    console.log(`Plan saved: ${path.join(build, 'plan.json')}`);
    return;
  }
  token = credential();
  const rolling = await request(`${base}/releases/tags/${rollingTag}`);
  const ref = await request(`${base}/git/ref/tags/${tag}`, { missing: true });
  if (ref && ref.object.sha !== commit)
    throw Error(`Version tag ${tag} already points elsewhere; refusing to retag it.`);
  let release = await request(`${base}/releases/tags/${tag}`, { missing: true });
  if (!release)
    release = await request(`${base}/releases`, {
      method: 'POST',
      body: {
        tag_name: tag,
        target_commitish: commit,
        name: `CubeBricks ${version.replace('-beta', ' Beta')}`,
        body: plan.versionReleaseBody,
        draft: true,
        prerelease: true,
        make_latest: 'false'
      }
    });
  fs.writeFileSync(path.join(build, 'previous-rolling-release.json'), JSON.stringify(rolling, null, 2));
  for (const entry of entries) await replace(release, entry);
  release = await request(`${base}/releases/${release.id}`, {
    method: 'PATCH',
    body: {
      name: `CubeBricks ${version.replace('-beta', ' Beta')}`,
      body: plan.versionReleaseBody,
      draft: false,
      prerelease: true,
      make_latest: 'false'
    }
  });
  record('published', { id: release.id, url: release.html_url });
  for (const entry of entries) await replace(rolling, entry);
  const historical = rolling.assets.filter((asset) => asset.name.endsWith('-setup.exe') && asset.name !== name);
  const history = historical
    .map(
      (asset) =>
        `| ${asset.name.replace(/^CubeBricks-v/, '').replace(/-win-x64-setup.exe$/, '')} | [Windows x64](${asset.browser_download_url}) |`
    )
    .join('\n');
  const body =
    `# 当前版本：CubeBricks ${version.replace('-beta', ' Beta')}\n\n` +
    `[下载 Windows x64 安装包](https://github.com/${repository}/releases/download/beta/${name}) · [完整版本页](${release.html_url}) · [官网](https://lazy-pillow-minecraft.github.io/CubeBricks/)\n\n` +
    `${metadata.date} 发布。完整改动与校验信息见上方版本页。\n\n` +
    `SHA256：\`${entries[0].sha256}\`\n\n` +
    `详细更新与当前版本源码见 [${tag}](${release.html_url})。此 beta 页保留兼容下载地址及历史安装文件。\n\n` +
    `<details>\n<summary>历史 Beta 安装包</summary>\n\n| 版本 | 安装文件 |\n| --- | --- |\n${history}\n\n</details>\n`;
  await request(`${base}/releases/${rolling.id}`, {
    method: 'PATCH',
    body: {
      name: `CubeBricks ${version.replace('-beta', ' Beta')} · 当前与历史下载`,
      body
    }
  });
  const final = await request(`${base}/releases/tags/${rollingTag}`);
  for (const old of historical)
    if (!final.assets.some((asset) => asset.id === old.id)) throw Error(`Historical asset disappeared: ${old.name}`);
  for (const entry of entries)
    await verify(
      final.assets.find((asset) => asset.name === entry.name),
      entry
    );
  console.log(
    JSON.stringify({
      release: release.html_url,
      compatibility: final.html_url,
      historicalAssetsPreserved: historical.length,
      files: entries.length,
      installerSha256: entries[0].sha256
    })
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
