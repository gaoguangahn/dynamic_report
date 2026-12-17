# 前端

推荐使用[根目录的 Compose 部署](../README.md)。容器构建会安装依赖、运行类型检查并生成静态文件。

## 单独构建

在 front 目录使用 Node.js 24 和 pnpm 11.25.0。

```bash
pnpm install --frozen-lockfile
pnpm build
```

复制 dist 下的全部文件到服务器，例如 /srv/dynamic-report。保留 index.html、report-preview.html 和 assets 目录。浏览器通过相对路径 /api/v3 访问后端。Excel 预览页内置合成工作簿，用户手动选择的文件在浏览器内解析。

## 单机 Nginx 示例

后端按[后端说明](../backend/README.md)监听本机 8000 端口。以下配置放入 Nginx 的 http 配置段内，替换监听地址和网站目录，运行 nginx -t 通过后重载。生产环境请在内网网关配置访问限制。

```nginx
server {
    listen 127.0.0.1:7001;
    root /srv/dynamic-report;
    index index.html;
    client_max_body_size 100m;
    location ~ ^/(api/|health$) {
        proxy_pass http://127.0.0.1:8000;
        proxy_read_timeout 120s;
    }
    location / { try_files $uri $uri/ =404; }
}
```

## 开发

运行 `pnpm dev`，默认代理到 http://127.0.0.1:8000。可复制 .env.example 为 .env.local 修改 REPORT_API_TARGET。也可在仓库根目录运行 `node front/tools/dev.mjs` 一起启动前后端。
