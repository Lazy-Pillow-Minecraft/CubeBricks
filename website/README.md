# CubeBricks 教程站维护

网站：<https://lazy-pillow-minecraft.github.io/CubeBricks/>

这是独立的 VitePress 1.6.4 网站，依赖不进入桌面应用的运行目录。普通用户从在线教程进入；本文件用于维护站点。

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

`guide/` 是按流程编写的图解教程；`reference/` 在构建时从仓库现有文档生成，不直接编辑或提交。映射位于 `scripts/sync-reference.mjs`。主题和导航位于 `.vitepress/`。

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
