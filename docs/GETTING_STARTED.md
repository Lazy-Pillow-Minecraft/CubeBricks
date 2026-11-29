# 启动与构建 / Getting Started

[文档中心](README.md) · [English](GETTING_STARTED.en.md) · [返回 README](../README.md) · [操作教程](USER_GUIDE.md) · [架构概述](../ARCHITECTURE.md)

## 从仓库启动

本文对应 **0.2.4-beta**。拿到 Windows x64 的 `CubeBricks-v0.2.4-beta-win-x64-setup.exe` 后直接安装，不需要 Node.js 或开发依赖。已上传的产物见 [GitHub Releases](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases)，`dist/` 不随源码提交。

从源码开发或自行构建时才需要安装 Node.js，并在仓库根目录执行一次 `npm install`。随后可运行 `npm start` 或双击 **`CubeBricksStart.exe`**。该 EXE 是使用 `node_modules/electron/dist/electron.exe` 的开发版启动器，与完整安装包、便携版不同。

```powershell
git clone https://github.com/Lazy-Pillow-Minecraft/CubeBricks.git
cd CubeBricks
npm install
```

也可以把 `.cbmodel` 拖到 `CubeBricksStart.exe` 上打开。若要查看启动日志，使用 `CubeBricksStart.bat` 或在终端执行 `npm start`。远程桌面或虚拟机的 GPU 不可用时，可试 `npm run start:safe`。

启动器源代码在 [`launcher/CubeBricksStart.cs`](../launcher/CubeBricksStart.cs)；需要重新编译启动器时执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-launcher.ps1
```

## 浏览器预览

执行 `npm run preview`，再打开 `http://127.0.0.1:8765/`。这仅供预览界面；桌面文件、工作日志及资源包功能请使用 Electron 版。

## 检查与测试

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

按改动选择验证，见[贡献指南](../CONTRIBUTING.md)和 [`package.json`](../package.json)。语言检查使用 `npm run test:i18n`，构建内置译文使用 `npm run i18n:build`；纯文档修改检查内容与链接即可。

## 打包 Windows 单文件版

`build-portable.bat` 先检查源码并运行模型、Shape 包、渲染、配置、操作与历史测试，再生成 `dist/CubeBricks-<version>-portable.exe`。`npm run dist:portable` 则直接打包，不额外运行测试。首次可能下载打包资源；便携版与根目录开发版启动器不同。

## 打包 Windows 安装版

BAT 入口先运行源码、模型、渲染和动画检查。`build-installer.bat --non-interactive` 使用当前版本，不询问、不自动打开输出目录；`npm run dist:installer` 直接打包，不会额外运行这些检查。

双击根目录的 [`build-hotfix.bat`](../build-hotfix.bat) 可直接打包热修版，无需输入版本。它读取 `package.json` 的当前版本，追加 `-hotfix-YYYYMMDD`（北京时间日期），例如 `CubeBricks-v0.2.4-beta-hotfix-20261130-win-x64-setup.exe`；已有的热修后缀会替换为当天日期，不会重复追加，也不会改写基础版本号。打包前仍会运行源代码检查和模型、渲染、动画测试。命令行可使用 `build-hotfix.bat --non-interactive`，完成后不会暂停或自动打开文件夹。

双击根目录的 `build-installer.bat`，可在打包前输入版本号（例如 `0.2.4-beta`，直接按回车则使用当前项目版本）；也可执行 `npm run dist:installer`，或通过环境变量 `CUBEBRICKS_INSTALLER_VERSION` 指定版本。输入的版本只用于本次打包，不会改写 `package.json`。脚本会生成深棕／金色的 CubeBricks 安装器图像，并在 `dist/` 生成 `CubeBricks-v<version>-win-x64-setup.exe`。安装向导使用现有软件图标与标题，可选择安装目录，并建立桌面及开始菜单快捷方式。这是安装版，不是 `build-portable.bat` 的单文件便携版。首次构建可能需要下载打包资源；产物未进行代码签名。
