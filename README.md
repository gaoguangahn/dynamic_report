# 动态模型报告平台

用于 Android 动态性能测试。浏览器按型号、任务查看已上传的指标，支持筛选、统计、排除明细、修改数值、另存版本和生成 Excel。测试框架与网页共用同一套 /api/v3 接口。

## Windows 部署

后端服务器需要 Python 3.12、uv 和 Node.js 24。首次使用 PM2 时执行 `npm install -g pm2@6`。前端可以在开发机单独构建。

### 后端 · backend

```powershell
uv sync --frozen --no-dev
pm2 start
```

进程名为 report-backend，监听 0.0.0.0:7001。测试框架直接上传到此端口。健康检查地址为 http://127.0.0.1:7001/health 。

### 前端 · front

在 `front` 目录使用 Node.js 24 和 pnpm 11.25.0 构建静态文件。

```powershell
pnpm install --frozen-lockfile
pnpm build
```

将 `front/dist/` 中的全部文件交给现有网站托管，无需启动前端进程。详见[前端构建说明](front/README.md)。

当前平台没有登录鉴权，请限制网站和后端接口的访问范围。

## 用 DBeaver 查看 SQLite

1. 启动服务后，数据库默认位于仓库下的 `backend\data\report_platform.sqlite`。
2. 在服务器的 DBeaver 中选择「新建数据库连接」→「SQLite」，浏览并选中这个已存在的文件。首次连接如提示下载驱动，按提示安装。
3. 测试连接并完成，展开「表」。如果没有看到下列五张表，先刷新并核对路径，无需手动建表。

| 表 | 内容 |
|---|---|
| tasks | 型号与测试任务 |
| devices | 任务下的测试设备 |
| case_results | 各设备每轮用例的解析结果 |
| round_results | 各设备按轮采集的解析结果 |
| reports | 保存的报告版本与编辑记录 |

建议日常只读查询，修改报告请用网页的排除、编辑和另存为功能。避免在 DBeaver 中长时间保留未提交的写事务。

如需自定义数据库路径，在 [后端配置](backend/ecosystem.config.js) 的 args 数组末尾追加 `'--db', 'D:/ReportData/report_platform.sqlite'`。指定新路径会创建空库。

## 接入测试框架

在 [测试框架](https://github.com/gaoguangahn/test-frame) 的 `src/exfw/models/dynamic/server_config.py` 里修改服务根地址，客户端会追加 /api/v3。

```python
REPORT_SERVER_URL = "http://192.168.1.20:7001"
```

将下面的字段合并到测试项目的 project.yaml，保留实际的 testbeds 和用例配置。每次新测试使用不同的 name，避免覆盖结果目录。

```yaml
execution:
  name: "启动性能测试-001"
  output_dir: outputs
  rounds: 1

test_models:
  dynamic_model:
    analysis:
      enabled: true
    upload:
      enabled: true
```

- 本地 runner 为多个设备分配同一任务 ID。外部调度平台可分别运行 `pytest tests/dynamic --testbed device_a --task-id 10086`，同一次测试使用相同的 ID、任务名和型号，每台设备选择各自的测试床。新任务请换新 ID。
- 网页注册后即可查看任务。上传中点击“刷新数据”查看新结果。“生成报告”按当时已上传的数据和当前编辑生成 Excel，无需结束任务。需要保留排除和编辑操作时使用“保存”或“另存为”。
- 没有设备时可在开发机安装后端依赖后，运行 `backend/.venv/Scripts/python.exe -X utf8 backend/tools/upload_report.py --demo --url http://127.0.0.1:7001`。这会向目标数据库写入合成任务，请只在测试环境使用。

## 删除任务和报告

- 在左侧选中任务，点击右侧任务标题旁的「···」→「删除测试任务」。确认后永久删除该任务的全部设备、用例、轮次结果和所有报告。先停止仍在运行的上传，避免测试端重新登记任务。
- 仅删除另存的报告时，点击报告列表该行的垃圾桶图标。其他版本仍然保留。原始报告不能单独删除。
- 删除不会清除测试机本地结果或已下载的 Excel。平台没有回收站，部署时请限制删除接口的访问权限。

## 更新与备份

首次部署支持删除的版本前，先备份现有 SQLite 文件。启动后端时会自动将现有五表库从 user_version 4 升级到 5，保留历史数据，防止已删除的设备和报告 ID 被重新分配。无需手动执行 SQL。

- 备份时暂停上传，执行 `pm2 stop report-backend` 并断开 DBeaver，复制 SQLite 文件到备份目录。执行 `pm2 restart report-backend` 恢复服务。
- 更新代码后，后端在 backend 目录执行 `uv sync --frozen --no-dev` 和 `pm2 restart report-backend`。
- 前端更新后重新构建并替换网站中的静态文件。

接口字段见[上传与展示契约](docs/report_api_contract.md)，请求示例见[报告流程 JSON](docs/examples/report_flow_requests.json)。docs 中的早期交接和设计稿仅供追溯。
