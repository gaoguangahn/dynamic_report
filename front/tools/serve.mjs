/** 提供独立的报告静态站点，仅将报告 API 转发到启动时指定的后端。 */
import { createServer, request } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { extname } from 'node:path';
import { pipeline } from 'node:stream';

const host = process.argv[2] || '127.0.0.1';
const port = Number(process.argv[3] || 7002);
const api = new URL(process.argv[4] || 'http://' + host + ':7001');
if (api.protocol !== 'http:' || api.pathname !== '/') throw Error('请填写 HTTP 后端根地址');
const dist = new URL('../dist/', import.meta.url);
if (!existsSync(new URL('index.html', dist))) throw Error('请先在 front 目录运行 pnpm build');

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function proxy(req, res) {
  // 保留用例名的 URL 编码，流式传输上传内容和导出的工作簿。
  const upstream = request(api, {
    method: req.method, path: req.url,
    headers: { ...req.headers, host: api.host, connection: 'close' },
  }, response => {
    res.writeHead(response.statusCode, response.headers);
    pipeline(response, res, () => {});
  });
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502).end('Report API unavailable');
    else res.destroy();
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path.startsWith('/api/v3/')) return proxy(req, res);
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  const file = path === '/' ? 'index.html' : path.slice(1);
  // 只发布构建生成的入口和资源，避免通过路径穿越读取源码。
  if (!/^(index\.html|report-preview\.html|favicon\.svg|assets\/[\w.-]+\.[a-z0-9]+)$/.test(file)) {
    return res.writeHead(404).end();
  }
  const stream = createReadStream(new URL(file, dist));
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(404).end();
    else res.destroy();
  });
  res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
  stream.pipe(res);
}).listen(port, host, () => console.log('网页 http://' + host + ':' + port + '/  后端 ' + api.origin));
