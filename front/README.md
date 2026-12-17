# 构建前端静态文件

构建机使用 Node.js 24 和 pnpm 11.25.0。若未安装 pnpm，先运行 `npm install -g pnpm@11.25.0`。

在 `front` 目录执行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm build
```

构建结果在 `front/dist/`。将整个目录的内容交给现有网站托管，保留 `index.html`、`report-preview.html` 和 `assets/` 等文件的相对位置。无需单独启动前端进程。

页面使用相对路径，可部署在站点根目录或子目录。若页面地址为 `/dynamic-report/`，浏览器会向 `/dynamic-report/api/v3/` 发起接口请求。

前端代码更新后重新构建并替换静态文件即可。
