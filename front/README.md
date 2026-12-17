# 前端

## Windows 构建

在 front 目录使用 Node.js 24 和 pnpm 11.25.0。

```powershell
pnpm install --frozen-lockfile
pnpm build
```

按[部署说明](../README.md)启动服务，后端直接提供 front/dist 中的页面。部署到另一台电脑时完整复制 dist，包括 index.html、report-preview.html 和 assets 目录。前端代码更新后需重新构建。浏览器通过同源路径 /api/v3 访问后端。Excel 预览页内置合成工作簿，用户手动选择的文件在浏览器内解析。

## 开发

运行 `pnpm dev`，默认代理到 http://127.0.0.1:8000。可复制 .env.example 为 .env.local 修改 REPORT_API_TARGET。也可在仓库根目录运行 `node front/tools/dev.mjs` 一起启动前后端。
