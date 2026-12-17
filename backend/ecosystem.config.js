// PM2 直接运行项目虚拟环境中的 Python，SQLite 路径沿用后端默认配置。
module.exports = {
  apps: [{
    name: 'report-backend',
    cwd: __dirname,
    script: './.venv/Scripts/python.exe',
    interpreter: 'none',
    args: ['-X', 'utf8', '-m', 'report_platform', '--host', '0.0.0.0', '--port', '7001'],
  }],
};
