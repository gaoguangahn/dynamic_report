# 后端

## 五表服务 v3

仓库根目录运行 `node front/tools/dev.mjs`。默认联调库为 backend/data/demo-two-tasks.v3.sqlite。后端直接使用 --db 或 REPORT_DB_PATH 指定的文件。首次启动自动建表，仅开放 v3 报告接口，不迁移旧库。

新库可通过公开接口导入模拟任务。在仓库根目录另开终端，执行下列任一命令，非默认端口追加 `--url http://127.0.0.1:8007`。

```powershell
backend\.venv\Scripts\python -X utf8 backend/tools/upload_report.py --demo
backend\.venv\Scripts\python -X utf8 backend/tools/upload_report.py --directory "D:\测试输出\一次运行" --task-id run01 --model BVL-AN00 --name "动态模型回归"
```

本地导入读取 task_result.json 及设备目录的 session_result.json、parsed_results.json，可附 main_device_info.json。需要同一型号、各用例时间、会话时长和摘要，支持框架的设备子任务目录。结束后输入冻结，重解析用新任务 ID。接口契约见 [v3](../docs/report_api_contract.md)，计算入口见[规则说明](src/report_platform/domain/excel_rules/README.md)。

## 单独启动与验收

在 backend 目录执行 `uv sync` 安装依赖。

```powershell
.venv/Scripts/python -m report_platform --db data/demo-two-tasks.v3.sqlite
.venv/Scripts/python -m unittest discover -s tests/acceptance -v
```

## Linux 单独部署

从 backend 目录运行，使用有权写入数据目录的普通服务账号。下面以 /srv/dynamic-report-data 为例，目录应预先授予服务账号写权限。

```bash
uv sync --frozen --no-dev
.venv/bin/python -m report_platform --db /srv/dynamic-report-data/report.sqlite --port 8000
```

本地入口只绑定回环地址。用 [Nginx](../front/README.md) 转发请求，使用进程管理器托管上面的启动命令。首次启动自动建表，同一实例始终使用同一数据库文件。通过 `curl -fsS http://127.0.0.1:8000/health` 检查启动状态。

## 校验

在 backend 目录运行 `.venv/bin/python -m unittest discover -s tests/acceptance -v`。测试启动临时服务，使用独立数据库。在 Windows 上将 .venv/bin/python 换成 .venv/Scripts/python.exe。
