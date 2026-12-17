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

## Windows 部署

按[部署说明](../README.md)准备依赖和前端构建文件。在仓库根目录执行 `.\backend\tools\start_windows.cmd`。脚本固定使用项目虚拟环境，依次接受监听地址、端口和 SQLite 路径，默认值为 127.0.0.1、7001 和 backend/data/report_platform.sqlite。脚本显式传入 --db，优先于 REPORT_DB_PATH。

启动模块通过 --web-dir 指向 front/dist，先注册 API 和 /health，再挂载静态文件。只指定编译产物目录，避免公开源码或数据文件。省略 --web-dir 时仅启动 API。
