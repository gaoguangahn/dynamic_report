/** 一键启动前端和演示后端；只管理本次创建的进程，退出时一并关闭。 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const front = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backend = path.resolve(front, '..', 'backend');
const python = path.join(backend, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const vite = path.join(front, 'node_modules', 'vite', 'bin', 'vite.js');
const database = process.env.REPORT_DB_PATH ? path.resolve(process.env.REPORT_DB_PATH) : path.join(backend, 'data', 'demo-two-tasks.v3.sqlite');
const backendPort = Number(process.env.REPORT_BACKEND_PORT || 8000);
const frontPort = Number(process.env.REPORT_FRONT_PORT || 5173);

for (const [file, message] of [[python, '请先在 backend 执行 uv sync。'], [vite, '请先在 front 安装依赖。']]) {
  if (!existsSync(file)) { console.error(message); process.exit(1); }
}
if (![backendPort, frontPort].every(port => Number.isInteger(port) && port > 0 && port <= 65535) || backendPort === frontPort) {
  console.error('前后端端口必须为两个不同的有效端口。'); process.exit(1);
}
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) if (child.exitCode === null) child.kill();
}
function start(name, executable, args, cwd, extraEnv = {}) {
  const child = spawn(executable, args, {
    cwd, windowsHide: true, stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONUTF8: '1', ...extraEnv },
  });
  children.push(child);
  child.stdout.on('data', data => process.stdout.write(`[${name}] ${data}`));
  child.stderr.on('data', data => process.stderr.write(`[${name}] ${data}`));
  child.on('error', error => { console.error(`${name} 启动失败：${error.message}`); stop(1); });
  child.on('exit', code => { if (!stopping) { console.error(`${name} 已退出，请检查端口或日志。`); stop(code || 1); } });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
start('backend', python, ['-B', '-m', 'report_platform', '--port', String(backendPort), '--db', database], backend);
start('front', process.execPath, [vite, '--host', '127.0.0.1', '--port', String(frontPort), '--strictPort'], front,
  { REPORT_API_TARGET: `http://127.0.0.1:${backendPort}` });
console.log(`\n报告工作台：http://127.0.0.1:${frontPort}\n后端接口：http://127.0.0.1:${backendPort}/docs\nCtrl+C 关闭本次启动的前后端服务。\n`);
