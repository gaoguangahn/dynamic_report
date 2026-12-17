# 前端

在 front 目录构建网页。环境准备见[部署说明](../README.md)。

```powershell
pnpm install --frozen-lockfile
pnpm build
```

## 已有 Nginx 时推荐直接托管 dist

1. 在 backend 目录按[后端说明](../backend/README.md)运行后端。前端无需启动 Node.js 服务。
2. 把 [nginx-report.conf](nginx-report.conf) 的内容放入网站已有的 server 块，或在该块中使用 `include D:/sites/dynamic_report/front/nginx-report.conf;`。两种方式选一种。修改 alias 为服务器上 dist 的绝对路径，保留末尾斜杠。后端在另一台电脑时，将两处 127.0.0.1:7001 改成其内网地址。
3. 在 Nginx 安装目录执行 `.\nginx.exe -t`，成功后执行 `.\nginx.exe -s reload`。访问 `http://服务器IP/dynamic-report/`。健康检查为 `/dynamic-report/health`。
4. 测试框架的 REPORT_SERVER_URL 填 `http://服务器IP/dynamic-report`，无需附加 /api/v3。仅通过 Nginx 访问时，限制后端端口只允许 Nginx 连接，并在网关配置访问控制。

切换站点前缀只需统一替换配置中的 /dynamic-report 和上传地址中的对应部分。页面入口、资源、任务导航和 Excel 下载都使用相对路径。不要把未知请求全部重写到 index.html，报告详情使用单独的 report-preview.html。

## 独立运行 7002

需要独立网页服务时，在 front 目录执行 `pm2 start`。[PM2 配置](ecosystem.config.js) 默认监听 7002，直连该端口时由 Node.js 转发请求到 127.0.0.1:7001。若通过 Nginx 接入，按示例末尾注释把 alias 和 index 换成 proxy_pass，API 仍由 Nginx 直接转给后端。

## 交付其他网站

交付整个 dist 目录及 Nginx 示例即可。构建可在开发机完成，静态服务器无需安装 Node.js。需要二次开发时交付 front 源码和锁文件，不含 node_modules、.env.local 和本地测试文件。
