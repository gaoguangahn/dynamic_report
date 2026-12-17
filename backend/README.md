# 后端

在 backend 目录执行以下命令。环境准备见[部署说明](../README.md)。

```powershell
uv sync --frozen --no-dev
pm2 start
```

[PM2 配置](ecosystem.config.js) 使用项目虚拟环境，监听 7001 端口。默认自动初始化 data/report_platform.sqlite，仅提供 v3 报告接口。数据库路径优先使用 --db，其次为 REPORT_DB_PATH。

## 导入测试数据

新库可通过公开接口导入模拟任务。在仓库根目录另开终端，执行下列任一命令，非默认端口追加 `--url http://127.0.0.1:8007`。

```powershell
backend\.venv\Scripts\python -X utf8 backend/tools/upload_report.py --demo
backend\.venv\Scripts\python -X utf8 backend/tools/upload_report.py --directory "D:\测试输出\一次运行" --task-id run01 --model BVL-AN00 --name "动态模型回归"
```

本地导入读取 task_result.json 及设备目录的 session_result.json、parsed_results.json，可附 main_device_info.json。需要同一型号、各用例时间、会话时长和摘要，支持框架的设备子任务目录。结束后输入冻结，重解析用新任务 ID。接口契约见 [v3](../docs/report_api_contract.md)，计算入口见[规则说明](src/report_platform/domain/excel_rules/README.md)。
