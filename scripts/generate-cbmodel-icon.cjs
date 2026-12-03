// Rasterize the supplied vector at each Windows icon size without changing
// its gradients or text. Small frames use a 32-bit DIB; 256px uses lossless PNG.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const profile = path.resolve(
  process.env.CUBEBRICKS_FILE_ICON_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-file-icon-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cubebricks-file-icon-'))
  throw Error('Invalid icon profile');

function dib(size, rgba) {
  const stride = Math.ceil(size / 32) * 4;
  const pixels = size * size * 4;
  const result = Buffer.alloc(40 + pixels + stride * size);
  result.writeUInt32LE(40, 0);
  result.writeInt32LE(size, 4);
  result.writeInt32LE(size * 2, 8);
  result.writeUInt16LE(1, 12);
  result.writeUInt16LE(32, 14);
  result.writeUInt32LE(pixels, 20);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const source = (y * size + x) * 4;
      const target = 40 + ((size - 1 - y) * size + x) * 4;
      result[target] = rgba[source + 2];
      result[target + 1] = rgba[source + 1];
      result[target + 2] = rgba[source];
      result[target + 3] = rgba[source + 3];
      if (rgba[source + 3] === 0) result[40 + pixels + (size - 1 - y) * stride + (x >> 3)] |= 128 >> (x & 7);
    }
  return result;
}

function ico(frames) {
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach(({ size, bytes }, index) => {
    const entry = 6 + index * 16;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(bytes.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += bytes.length;
  });
  return Buffer.concat([header, ...frames.map((frame) => frame.bytes)]);
}

if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_FILE_ICON_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.once('error', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  child.once('exit', async (code) => {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.on('window-all-closed', () => {});
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
      await win.loadURL('about:blank');
      const source = await fs.readFile(path.join(root, 'src/assets/cbmodel.svg'), 'utf8');
      const rendered = await win.webContents.executeJavaScript(`(async () => {
      const image = new Image();
      image.src = ${JSON.stringify('data:image/svg+xml;base64,' + Buffer.from(source).toString('base64'))};
      await image.decode();
      return ${JSON.stringify(sizes)}.map(size => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0, size, size);
        let rgba = '';
        if (size < 256) for (const byte of context.getImageData(0, 0, size, size).data) rgba += String.fromCharCode(byte);
        return {size, rgba:btoa(rgba), png:canvas.toDataURL('image/png').split(',')[1]};
      });
    })()`);
      const frames = rendered.map((frame) => ({
        size: frame.size,
        bytes:
          frame.size === 256 ? Buffer.from(frame.png, 'base64') : dib(frame.size, Buffer.from(frame.rgba, 'base64'))
      }));
      const output = path.join(root, 'src/assets/cbmodel.ico');
      const bytes = ico(frames);
      const versionedName = `cbmodel-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.ico`;
      await fs.writeFile(output, bytes);
      // Explorer caches icon locations. Give changed artwork a new location in
      // both development registrations and the installer's file association.
      await fs.writeFile(path.join(root, 'src/assets', versionedName), bytes);
      const manifestPath = path.join(root, 'package.json');
      const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
      const association = manifest.build.fileAssociations.find((item) => item.ext === 'cbmodel');
      if (association.icon !== versionedName) {
        association.icon = versionedName;
        await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
      }
      await fs.mkdir(path.join(root, 'build'), { recursive: true });
      await fs.writeFile(path.join(root, 'build/cbmodel-icon.png'), Buffer.from(rendered.at(-1).png, 'base64'));
      win.destroy();
      console.log(`Created ${output} (${sizes.join(', ')}px)`);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
