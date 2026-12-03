const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

if (process.platform !== 'win32') {
  console.error('The CubeBricks installer can only be built on Windows.');
  process.exit(1);
}

const projectRoot = path.resolve(__dirname, '..');
const baseVersion = require(path.join(projectRoot, 'package.json')).version;
const installerVersion =
  process.env.CUBEBRICKS_INSTALLER_VERSION || (baseVersion.includes('-') ? baseVersion : `${baseVersion}-beta`);
const versionCheck = spawnSync(process.execPath, [path.join(__dirname, './installer-version.cjs'), installerVersion], {
  cwd: projectRoot,
  stdio: 'inherit'
});
if (versionCheck.error || versionCheck.status !== 0) {
  process.exit(versionCheck.status || 1);
}
const art = spawnSync(
  'powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, './generate-installer-art.ps1')],
  { cwd: projectRoot, stdio: 'inherit' }
);
if (art.error || art.status !== 0) {
  console.error(art.error || 'Installer artwork generation failed.');
  process.exit(art.status || 1);
}

const environment = { ...process.env };
let temporaryRceditDirectory;
const localRcedit = path.join(projectRoot, 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe');
if (!environment.ELECTRON_BUILDER_RCEDIT_PATH && fs.existsSync(localRcedit)) {
  temporaryRceditDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cubebricks-rcedit-'));
  for (const name of ['rcedit-x64.exe', 'rcedit-x86.exe']) {
    fs.copyFileSync(localRcedit, path.join(temporaryRceditDirectory, name));
  }
  environment.ELECTRON_BUILDER_RCEDIT_PATH = temporaryRceditDirectory;
}

// Desktop launchers may redirect LOCALAPPDATA. Look in the regular user
// cache as well, and pass explicit tool paths so newer builder versions can
// reuse a legacy bundle without downloading it into a second cache.
const cacheRoots = environment.ELECTRON_BUILDER_CACHE
  ? [environment.ELECTRON_BUILDER_CACHE]
  : [
      environment.LOCALAPPDATA && path.join(environment.LOCALAPPDATA, 'electron-builder', 'Cache'),
      path.join(os.homedir(), 'AppData', 'Local', 'electron-builder', 'Cache')
    ].filter(Boolean);
function cachedBundle(folder, requiredPath) {
  for (const root of new Set(cacheRoots)) {
    const directory = path.join(root, folder);
    if (!fs.existsSync(directory)) continue;
    const candidates = [
      directory,
      ...fs
        .readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(directory, entry.name))
    ];
    for (const candidate of candidates) if (fs.existsSync(path.join(candidate, requiredPath))) return candidate;
  }
  return null;
}
for (const [variable, folder, requiredPath] of [
  ['ELECTRON_BUILDER_7ZIP_PATH', '7zip@1.0.0', 'bin/7za.exe'],
  ['ELECTRON_BUILDER_NSIS_DIR', 'nsis-3.0.4.1', 'Bin/makensis.exe'],
  ['ELECTRON_BUILDER_NSIS_RESOURCES_DIR', 'nsis-resources-3.4.1', 'plugins']
]) {
  if (environment[variable]) continue;
  const bundle = cachedBundle(folder, requiredPath);
  if (!bundle) continue;
  environment[variable] = variable === 'ELECTRON_BUILDER_7ZIP_PATH' ? path.join(bundle, requiredPath) : bundle;
  console.log(`Using cached build tool: ${folder}`);
}

function cleanup() {
  if (!temporaryRceditDirectory) return;
  const target = path.resolve(temporaryRceditDirectory);
  if (path.dirname(target) !== path.resolve(os.tmpdir()) || !path.basename(target).startsWith('cubebricks-rcedit-'))
    return;
  fs.rmSync(target, { recursive: true, force: true });
}

const builder = path.join(projectRoot, 'node_modules', 'electron-builder', 'cli.js');
const child = spawn(
  process.execPath,
  [
    builder,
    '--win',
    'nsis',
    '--x64',
    '--config.win.signExecutable=false',
    `--config.extraMetadata.version=${installerVersion}`
  ],
  {
    cwd: projectRoot,
    env: environment,
    stdio: 'inherit'
  }
);
child.on('error', (error) => {
  console.error(error);
  cleanup();
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  cleanup();
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code || 0;
});
