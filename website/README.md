# CubeBricks 官网与教程维护

网站：<https://lazy-pillow-minecraft.github.io/CubeBricks/>

这是独立的 VitePress 1.6.4 网站，依赖不进入桌面应用的运行目录。首页介绍产品与制作流程，`guide/` 保留完整实机教程；本文件用于维护站点。

## 本地查看

```powershell
npm ci --prefix website
npm run dev --prefix website
```

打开终端显示的本机地址，保留末尾 `/CubeBricks/`。修改 Markdown 后页面自动刷新。

```powershell
npm run build --prefix website
npm run check --prefix website
npm run preview --prefix website
```

`index.md` 是官网首页；`features.md`、`workflow.md`、`download.md`、`changelog.md`、`about.md` 分别介绍功能、BB 流程对比、下载、更新与项目。交互组件位于 `.vitepress/theme/`。

`guide/` 是按流程编写的图解教程；`reference/` 在构建时从仓库现有文档生成，不直接编辑或提交。映射位于 `scripts/sync-reference.mjs`。主题和导航位于 `.vitepress/`。流程对比的 BB 资料使用页面末尾列出的官方来源，核对后再更新，不把插件差异写成绝对功能限制。

## 英语与更新卡片

`en/` 提供英文官网主体和简短入门。完整实机教程仍为中文，英文入口明确标注；已有英文手册链接到仓库原文。导航语言菜单回到对应语言首页，避免生成尚不存在的英文教程路径。共用组件的文案位于 `home-copy.ts`、`workflow-copy.ts`，页面链接通过 `site-language.ts` 区分有无英文对应。

`data/updates.ts` 是中英文更新摘要的共用数据，每次发布追加一张卡片，重新打包可以单列。`added`、`removed`、`changed`、`fixed`、`improved` 分别对应绿色“更新”、红色“删除”、蓝色“更改”、紫色“修复”和棕金色“优化”。不要从文档提交时间推断早期版本发布日期；没有日期就省略。完整内容仍链接到原始发布说明。

## 实机配图与原图

当前配图对应 0.2.4-beta，紫晶深色主题。原图档案另存于：

```text
D:\CubeBricks-Tutorial-Originals\0.2.4-beta-20261130
```

档案中的 `INDEX.md` 按网站图片名列出对应原图；各拍摄批次保留完整 PNG、箭头 SVG／坐标与裁切信息。网站 `public/screenshots/` 只放最终教学配图。裁切或标注出错时，从原图重做，不覆盖原始 PNG。

重拍需要先安装仓库根目录的 Electron 开发依赖：

```powershell
node website/scripts/capture-app.cjs --originals=D:\CubeBricks-Tutorial-Originals\new-session --scenes=modifier-entry,modifier-xyz
node website/scripts/capture-project-flows.cjs
```

脚本从创建窗口时强制隐藏，使用 D 盘独立资料夹，不调用系统鼠标键盘，也不接触正在打开的用户项目。每张先写完整无标注图，再写网站副本；重复拍摄进入新批次，不覆盖旧原图。

普通流程由 `capture-app.cjs` 拍摄；真实历史和 cbuv 使用 `capture-project-flows.cjs`，通过原桌面服务产生记录。`check-site.cjs` 在隐藏浏览器验证网页：

```powershell
$env:CUBEBRICKS_DOCS_URL = 'http://127.0.0.1:5173/CubeBricks/'
node website/scripts/check-site.cjs
```

## 发布

`.github/workflows/docs.yml` 在 master 的网站、源参考文档或相关配置变更时构建，上传静态产物并部署 GitHub Pages，也支持手动运行。Pages 来源为 **GitHub Actions**，不需要提交生成的 HTML。

修改应用版本后，导航会读取根 `package.json`。教程描述和截图版本仍需人工检查并更新，不能只换版本数字。

## 发行文件

`data/release.json` 记录当前实际安装包的版本、日期、字节数、SHA256 与链接，下载组件直接读取它。重新打包后必须同步此文件；版本号不变也不能沿用旧校验值。

仓库根目录的 `scripts/publish-release.cjs` 使用本机已有 GitHub 授权，在版本发行页上传安装包、中英文日志和 `SHA256SUMS.txt`，再替换 `beta` 的同版本兼容文件，保留其他历史安装包。它先上传并校验临时附件，成功后才替换旧附件；过程与原发行元数据记录在忽略的 `build/release-版本/`。凭据不写入文件。

提交并推送对应源码后，先生成本地发布计划，再按计划发布：

```powershell
$releaseCommit = git rev-parse HEAD
node scripts/publish-release.cjs --dry-run --commit=$releaseCommit
node scripts/publish-release.cjs --commit=$releaseCommit
```

脚本会验证安装包和网站校验信息一致；已有版本标签指向其他提交时会停止，不会覆盖固定版本标签。原有 `beta` 下载链接保留，固定版本源码与附件使用 `v版本号` 发行页。
