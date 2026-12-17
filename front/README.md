# 前端

在 front 目录执行以下命令。环境准备见[部署说明](../README.md)。

```powershell
pnpm install --frozen-lockfile
pnpm build
pm2 start
```

[PM2 配置](ecosystem.config.js) 默认监听 7002 端口，后端地址为 http://127.0.0.1:7001 。

## 交付其他网站

交给其他网站时，可以只交付 dist 的全部内容。对方在独立站点根路径托管页面和 assets，并把同源 /api/v3/ 下的所有请求转发到后端，保留路径、查询参数、请求体和下载响应头。无需运行本项目的前端脚本。若挂在子路径下，需调整 Vite 的 base 和站点路由，接口仍使用根路径 /api/v3/。需要二次开发时交付 front 源码和锁文件，不含 node_modules、.env.local 和本地测试文件。
