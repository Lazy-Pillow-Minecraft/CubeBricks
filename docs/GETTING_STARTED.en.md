# Getting Started and Building

[Documentation](README.en.md) · [简体中文](GETTING_STARTED.md) · [README](../README.md) · [User guide](USER_GUIDE.en.md) · [Architecture](../ARCHITECTURE.en.md)

## Run from the repository

This guide describes **0.2.4-beta**. Run the Windows x64 `CubeBricks-v0.2.4-beta-win-x64-setup.exe` directly when available; installed builds need neither Node.js nor development dependencies. Uploaded builds appear in [GitHub Releases](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases); `dist/` is not committed with source.

For development or local builds, install Node.js and run `npm install` in the repository root. Then use `npm start` or **`CubeBricksStart.exe`**, the development launcher that uses `node_modules/electron/dist/electron.exe`. It differs from the complete installer and portable build.

```powershell
git clone https://github.com/Lazy-Pillow-Minecraft/CubeBricks.git
cd CubeBricks
npm install
```

You can also drop a `.cbmodel` file onto `CubeBricksStart.exe` to open it. To see startup logs, double-click `CubeBricksStart.bat` or run `npm start` in a terminal. If GPU rendering is unavailable in a remote desktop session or virtual machine, try `npm run start:safe`.

The launcher source is [`launcher/CubeBricksStart.cs`](../launcher/CubeBricksStart.cs). To rebuild it:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-launcher.ps1
```

## Browser preview

Run `npm run preview`, then open `http://127.0.0.1:8765/`. This previews the interface only. Use the Electron app for desktop file access, working journals, and resource packs.

## Checks and tests

```powershell
npm run check
npm run test:modules
npm run test:model
npm run test:render
npm run test:animation
npm run test:layer-tone-map
npm run test:color-space
npm run test:journal
```

Choose validation by change scope using [Contributing](../CONTRIBUTING.md#english) and [`package.json`](../package.json). Use `npm run test:i18n` for languages and `npm run i18n:build` to compile translations. Documentation-only changes need content/link checks.

## Build a single-file Windows executable

`build-portable.bat` checks source and runs model, Shape pack, render, config, operation and journal tests before producing `dist/CubeBricks-<version>-portable.exe`. `npm run dist:portable` packages directly without running those tests. Initial builds may download tools. The output differs from the repository's development launcher.

## Build a Windows installer

The BAT entry runs source, model, render and animation checks before building. `build-installer.bat --non-interactive` uses the current version without prompts or opening the output folder. `npm run dist:installer` packages directly; it does not run those checks.

Double-click [`build-hotfix.bat`](../build-hotfix.bat) in the repository root for an automatic hotfix build. It reads the current `package.json` version and appends `-hotfix-YYYYMMDD` using the date in Beijing, for example `CubeBricks-v0.2.4-beta-hotfix-20261130-win-x64-setup.exe`. An existing hotfix suffix is replaced, and the base version is left unchanged. Source checks and model, render and animation tests still run before packaging. Use `build-hotfix.bat --non-interactive` from the command line to finish without pausing or opening the output folder.

Double-click `build-installer.bat` in the repository root to enter a version before packaging (for example, `0.2.4-beta`; pressing Enter uses the current project version). You can also run `npm run dist:installer`, setting `CUBEBRICKS_INSTALLER_VERSION` to override the version. An entered version changes only the current build, not `package.json`. The script generates dark-brown and gold CubeBricks installer artwork and produces `dist/CubeBricks-v<version>-win-x64-setup.exe`. The wizard carries the existing app icon and title, offers an installation-directory choice, and creates desktop and Start Menu shortcuts. This installer is separate from the single-file portable build. A first build may need to download packaging resources; the output is not code-signed.
