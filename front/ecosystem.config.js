// 前端工程使用 ES 模块。分机部署时仅需将最后一个参数改成后端地址。
export const apps = [{
  name: 'report-front',
  cwd: import.meta.dirname,
  script: './tools/serve.mjs',
  args: ['0.0.0.0', '7002', 'http://127.0.0.1:7001'],
}];
