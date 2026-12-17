# 前端

## Windows 构建

在 front 目录使用 Node.js 24 和 pnpm 11.25.0。

```powershell
pnpm install --frozen-lockfile
pnpm build
```

## 独立部署与交付

在 front 目录运行 `.\tools\start_windows.cmd`，访问 http://127.0.0.1:7002/ 。脚本依次接受监听 IP、网页端口和后端 HTTP 根地址。默认转发到相同 IP 的 7001 端口。内网部署见[根目录说明](../README.md)。后端地址在启动时指定，修改时无需重新构建。

交给其他网站时，可以只交付 dist 的全部内容。对方在独立站点根路径托管页面和 assets，并把同源 /api/v3/ 下的所有请求转发到后端，保留路径、查询参数、请求体和下载响应头。无需运行本项目的前端脚本。若挂在子路径下，需调整 Vite 的 base 和站点路由，接口仍使用根路径 /api/v3/。需要二次开发时交付 front 源码和锁文件，不含 node_modules、.env.local 和本地测试文件。

## 开发

运行 `pnpm dev`，默认代理到 http://127.0.0.1:8000。可复制 .env.example 为 .env.local 修改 REPORT_API_TARGET。也可在仓库根目录运行 `node front/tools/dev.mjs` 一起启动前后端。
